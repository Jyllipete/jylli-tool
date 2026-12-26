'use strict'
// Detailed usage and error logging (opt-in), sent to the Jylli bot's POST /v2/tool/telemetry. The bot's list of accepted
// events and fields is lib/toollog/schema.js in jylli-bot: anything not on it is dropped there.
//  - Nothing leaves unless the person has said yes to the text that lists this data (detailOn).
//  - Events wait in a queue on disk and go out in small batches, one request at a time (the bot drops a sequence number
//    lower than one it has seen). What could not be sent goes on the next start, so crashes and offline use still arrive.
//  - Free text is scrubbed of account names, paths and addresses before it is queued.
//  - Nothing here ever throws into the app or makes it wait (quit() waits briefly, with a limit).
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const CONSENT_VERSION = 2          // raise when the permission text starts to list more
const QUEUE_CAP = 500
const BATCH_EVENTS = 50
const BATCH_BYTES = 60000
const FLUSH_MS = 15000
const URGENT_MS = 300
const SAVE_MS = 1000
const TIMEOUT_MS = 8000
const HEARTBEAT_MS = 5 * 60 * 1000
const CRUMBS = 30
const SESSION_CAP = 3000           // events in one run: a loop gone wrong must not fill the log channel
const REPEAT_CAP = 5               // the same error message in one run
const WITH_TRAIL = new Set(['crash', 'unhandled_rejection', 'renderer_gone', 'child_gone', 'renderer_error', 'ipc_error'])
const URGENT = new Set(['app_installed', 'app_start', 'app_quit', 'crash', 'unhandled_rejection', 'renderer_gone', 'telemetry_off'])
const REPEATS = new Set(['renderer_error', 'ipc_error', 'unhandled_rejection', 'child_gone', 'update_error', 'lhm_unavailable', 'metrics_error'])
// Names the app itself made up (tweak ids, page names, versions): the scrubber must not rewrite them
const OWN_NAMES = new Set(['id', 'page', 'tab', 'view', 'lastView', 'version', 'prevVersion', 'from', 'to', 'via', 'preset', 'key', 'game', 'handler', 'kind'])
const KEPT_WHEN_FULL = ['app_installed', 'crash', 'unclean_exit']

const hex = () => crypto.randomBytes(8).toString('hex')
const ID = /^[0-9a-f]{16}$/

const detailOn = s => !!s && s.analyticsConsent === true && s.analyticsVersion === CONSENT_VERSION

function createUsage({
  dir, url, version, userAgent = 'jylli-tool/' + version, context = () => ({}), redact = s => s,
  fetchImpl = (...a) => fetch(...a), now = Date.now, flushMs = FLUSH_MS, urgentMs = URGENT_MS, timeoutMs = TIMEOUT_MS, log = () => {},
}) {
  const idFile = path.join(dir, 'jt_usage.json'), queueFile = path.join(dir, 'jt_usage_queue.json')
  let id = null, queue = [], on = false
  let session = null, startedAt = 0
  let sendTimer = null, sendAt = 0, saveTimer = null, beat = null
  let sending = null, blockedUntil = 0, backoff = 0, quitting = null, count = 0
  const counts = {}, repeats = new Map()

  const read = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }
  function write(file, value) {
    try {
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(file + '.tmp', JSON.stringify(value))
      fs.renameSync(file + '.tmp', file)
    } catch (e) { log('usage not saved: ' + e.message) }
  }
  function save(immediately) {
    if (immediately) {
      clearTimeout(saveTimer); saveTimer = null
      if (id) write(idFile, id)
      write(queueFile, queue)
      return
    }
    if (saveTimer) return
    saveTimer = setTimeout(() => { saveTimer = null; save(true) }, SAVE_MS)
    saveTimer.unref?.()
  }
  function schedule(ms) {
    const at = now() + ms
    if (sendTimer && sendAt <= at) return
    clearTimeout(sendTimer)
    sendAt = at
    sendTimer = setTimeout(() => { sendTimer = null; flush() }, ms)
    sendTimer.unref?.()
  }

  const text = (key, v) => (OWN_NAMES.has(key) ? String(v).slice(0, 64) : String(redact(String(v))).slice(0, 2000))
  function clean(props) {
    const out = {}
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === '' || k === 'name' || k === 't' || k === 'seq' || k === 'trail') continue
      if (typeof v === 'number') { if (Number.isFinite(v)) out[k] = Math.round(v * 100) / 100 }
      else if (typeof v === 'boolean') out[k] = v
      else if (typeof v === 'string') out[k] = text(k, v)
    }
    return out
  }

  const crumb = (name, data) => {
    const detail = Object.entries(data).filter(([k]) => k !== 'stack').map(([k, v]) => `${k}=${String(v).replace(/\s+/g, ' ').slice(0, 50)}`).join(' ')
    return `${new Date(now()).toISOString().slice(11, 19)} ${name}${detail ? ' ' + detail : ''}`.slice(0, 140)
  }

  function enqueue(sid, v, event) {
    queue.push({ sid, v, e: event })
    while (queue.length > QUEUE_CAP) {
      const i = queue.findIndex(q => !KEPT_WHEN_FULL.includes(q.e.name))
      queue.splice(i < 0 ? 0 : i, 1)
    }
  }

  function add(name, props) {
    const data = clean(props)
    const event = { name, t: now(), seq: ++session.seq, ...data }
    if (WITH_TRAIL.has(name) && session.crumbs.length) event.trail = session.crumbs.slice()
    enqueue(session.id, version, event)
    if (name !== 'heartbeat') {
      session.crumbs.push(crumb(name, data))
      if (session.crumbs.length > CRUMBS) session.crumbs.shift()
    }
    session.lastAt = now()
    if (name === 'view' && data.page) session.view = data.tab || data.page
    const fast = URGENT.has(name)
    save(fast)
    schedule(fast ? urgentMs : flushMs)
  }

  // what app_quit reports
  function tally(name, props) {
    const up = k => { counts[k] = (counts[k] || 0) + 1 }
    if (name === 'view') up('views')
    if (name === 'game_start') up('games')
    if (name === 'tweak_apply') up(props.ok === false ? 'fails' : 'tweaks')
    if (name === 'fix_run' && props.ok === false) up('fails')
    if (name === 'crash' || name === 'unhandled_rejection' || name === 'renderer_error' || name === 'ipc_error') up('errors')
  }

  /** -> true when the event was taken */
  function track(name, props = {}) {
    try {
      if (!on || !session || typeof name !== 'string') return false
      if (REPEATS.has(name)) {
        const key = `${name}|${props.message || props.code || props.proc || ''}`
        const n = (repeats.get(key) || 0) + 1
        repeats.set(key, n)
        if (n > REPEAT_CAP) return false
      }
      if (name !== 'app_quit' && ++count > SESSION_CAP) return false
      if (name === 'heartbeat') queue = queue.filter(q => !(q.sid === session.id && q.e.name === 'heartbeat'))
      tally(name, props)
      add(name, props)
      return true
    } catch (e) { log('usage event lost: ' + e.message); return false }
  }

  /**
   * The person has said yes: once per run, at the start or the moment they say it.
   * installId: the anonymous id the app already has. existing: the app was in use on this PC before today.
   * -> true when this call started the run
   */
  function start({ installId = null, existing = false } = {}) {
    try {
      if (on) return false
      const saved = read(idFile)
      const known = saved && ID.test(saved.installId) ? saved : null
      const t = now(), prev = known && known.session
      if (!session) {
        const stored = read(queueFile)
        queue = Array.isArray(stored) ? stored.filter(q => q && q.e && typeof q.sid === 'string').slice(-QUEUE_CAP) : []
      }
      id = known || { installId: ID.test(installId || '') ? installId : hex(), firstSeen: t }
      const updatedFrom = id.lastVersion && id.lastVersion !== version ? id.lastVersion : null
      on = true
      startedAt = startedAt || t
      // said no and then yes again in the same run: the same session goes on
      const again = !!session
      session = session || { id: hex(), startedAt: t, lastAt: t, seq: 0, view: null, crumbs: [] }
      session.clean = false
      session.version = version
      // the run before this one never said goodbye: it crashed, was killed or the PC went down
      if (!again && prev && prev.clean === false && ID.test(prev.id)) {
        enqueue(prev.id, prev.version || version, { name: 'unclean_exit', t, seq: (prev.seq || 0) + 1, ...(prev.version ? { prevVersion: prev.version } : {}),
          uptimeMs: Math.max(0, (prev.lastAt || 0) - (prev.startedAt || 0)), endedAt: prev.lastAt || t, ...(prev.view ? { lastView: prev.view } : {}), ...(prev.crumbs && prev.crumbs.length ? { trail: prev.crumbs } : {}) })
      }
      const wasOff = id.off === true
      id.off = false
      id.session = session
      id.lastVersion = version
      if (!id.announced) { id.announced = true; add('app_installed', { existing: known ? true : !!existing }) }
      else if (wasOff) add('telemetry_on', {})
      else if (updatedFrom) add('app_updated', { from: updatedFrom, to: version })
      save(true)
      schedule(urgentMs)
      return true
    } catch (e) { log('usage not started: ' + e.message); return false }
  }

  /** The person said no: one last word, then silence. */
  function off() {
    if (!on) return
    try {
      queue = []
      add('telemetry_off', {})
      on = false
      session.clean = true
      id.off = true
      save(true)
      flush({ force: true })
    } catch (e) { on = false; log('usage not stopped: ' + e.message) }
  }

  // The next events of one run of the same version, as many as fit in one request
  function nextBatch() {
    const head = queue[0]
    const group = []
    let size = 0
    for (const q of queue) {
      if (q.sid !== head.sid || q.v !== head.v || group.length >= BATCH_EVENTS) break
      const bytes = Buffer.byteLength(JSON.stringify(q.e))
      if (group.length && size + bytes > BATCH_BYTES) break
      size += bytes
      group.push(q)
    }
    return group
  }

  function wait(ms) { blockedUntil = now() + ms; schedule(ms) }
  const later = () => { backoff = Math.min(10 * 60000, Math.max(60000, backoff * 2)); wait(backoff) }

  const post = group => fetchImpl(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
    headers: { 'Content-Type': 'application/json', 'User-Agent': userAgent },
    body: JSON.stringify({ installId: id.installId, sessionId: group[0].sid, version: group[0].v, context: context(), events: group.map(q => q.e) }),
  })

  /** Sends what is waiting. -> true when nothing is left */
  function flush({ force = false } = {}) {
    if (sending) return sending.then(() => (queue.length ? flush({ force }) : true))
    if (!id || !url) return Promise.resolve(!queue.length)
    if (!force && now() < blockedUntil) { schedule(blockedUntil - now()); return Promise.resolve(false) }
    sending = (async () => {
      try {
        while (queue.length) {
          const group = nextBatch()
          const res = await post(group)
          // 400 / 413: the bot will never take this batch, so it must not block the ones behind it
          if (res.ok || res.status === 400 || res.status === 413) {
            const done = new Set(group)
            queue = queue.filter(q => !done.has(q))
            backoff = 0; blockedUntil = 0
            continue
          }
          if (res.status === 429) wait(5 * 60000)
          else later()
          break
        }
      } catch { later() }
      save(true)
      return !queue.length
    })().finally(() => { sending = null })
    return sending
  }

  /** provider() -> the values of a "still running" report */
  function startHeartbeat(provider = () => ({}), ms = HEARTBEAT_MS) {
    clearInterval(beat)
    beat = setInterval(() => { try { if (on) track('heartbeat', { uptimeMs: now() - startedAt, view: session && session.view, ...provider() }) } catch { /* never the app's problem */ } }, ms)
    beat.unref?.()
  }

  /** The end of this run: says goodbye, marks the run as ended properly and tries to send, waiting at most limitMs. */
  function quit(reason, limitMs = 1500) {
    if (quitting) return quitting
    clearInterval(beat)
    if (!on || !session) return Promise.resolve()
    track('app_quit', { reason, durationMs: now() - startedAt, ...counts })
    session.clean = true
    save(true)
    let timer = null
    quitting = Promise.race([flush({ force: true }), new Promise(r => { timer = setTimeout(r, limitMs) })]).then(() => { clearTimeout(timer); save(true) })
    return quitting
  }

  /** Written to disk now (a crash may take the process). */
  const persist = () => { if (session) save(true) }
  function stop() { clearTimeout(sendTimer); clearTimeout(saveTimer); clearInterval(beat); sendTimer = saveTimer = null }

  return { start, off, track, flush, quit, persist, stop, startHeartbeat, isActive: () => on, pending: () => queue.length, uptime: () => (startedAt ? now() - startedAt : 0) }
}

module.exports = { createUsage, detailOn, CONSENT_VERSION, QUEUE_CAP }
