'use strict'
// Processes service: scan, end, freeze and resume, with the programs it froze remembered on disk so none is ever left suspended.
//   deps: { runPS(script, ms)->{ok,out}, isPremium(), isGameRunning(), ownPids()->[pid], state:{ read()->obj|null, write(obj)->bool },
//           emit?(event, payload), log?(msg, level), now?() }
// Rules:
//   - a freeze is written to disk BEFORE it is made; if that write fails nothing is frozen
//   - frozen programs are resumed when the game ends, when Jylli Tool closes, and at the next start after a crash
//   - resuming is never gated (not by Premium, not by the protected list)
//   - ending a process is free; freezing is Premium
const probe = require('./probe')
const actions = require('./actions')
const protect = require('./protect')
const model = require('./model')

const MIN_AGE = 1500            // ms: two callers within this share one probe
const GAME_AGE = 6000           // ms: while a game runs the PC is read at most this often
const SCAN_TIMEOUT = 25000
const ACTION_TIMEOUT = 30000
const RECHECK_AFTER = 1000      // ms: a record younger than this when a probe started is not judged by that probe

function create(deps) {
  const now = deps.now || (() => Date.now())
  const log = (m, l) => { try { deps.log && deps.log(m, l) } catch { /* logging is optional */ } }
  const emit = (e, p) => { try { deps.emit && deps.emit(e, p) } catch { /* the window may be gone */ } }
  const own = () => { try { return (deps.ownPids && deps.ownPids()) || [] } catch { return [] } }
  const premium = () => { try { return !!deps.isPremium() } catch { return false } }
  const gaming = () => { try { return !!(deps.isGameRunning && deps.isGameRunning()) } catch { return false } }

  let frozen = null             // Map pid -> { pid, name, st, at }
  function records() {
    if (frozen) return frozen
    frozen = new Map()
    let s = null
    try { s = deps.state.read() } catch { s = null }
    for (const r of (s && Array.isArray(s.frozen) ? s.frozen : [])) {
      if (r && Number.isInteger(r.pid) && r.pid > 4 && typeof r.name === 'string') frozen.set(r.pid, { pid: r.pid, name: r.name, st: String(r.st || ''), at: Number(r.at) || now() })
    }
    return frozen
  }
  const save = () => { try { return deps.state.write({ v: 1, frozen: [...records().values()] }) !== false } catch { return false } }
  const changed = () => emit('proc2-changed', { frozen: records().size })

  // one change at a time: the record list and the PC must not move under each other
  let queue = Promise.resolve()
  const serial = fn => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p }

  let last = null, inflight = null

  function reconcile(procs, startedAt) {
    const byPid = new Map(procs.map(p => [p.pid, p]))
    let dirty = false
    for (const r of [...records().values()]) {
      if (r.at > startedAt - RECHECK_AFTER) continue
      const p = byPid.get(r.pid)
      const same = p && p.name.toLowerCase() === r.name.toLowerCase() && (!r.st || !p.st || p.st === r.st)
      if (!same || p.sus === 0) { records().delete(r.pid); dirty = true }     // closed, replaced, or resumed by something else
    }
    if (dirty) save()
  }

  function decorate(read) {
    const mine = records(), ids = own()
    const procs = read.procs.map(p => {
      const r = mine.get(p.pid)
      return { ...p, prot: protect.reasonFor(p.name, p.pid, ids), frozen: r ? 'jylli' : p.sus === 2 ? 'other' : null, frozenAt: r ? r.at : null }
    })
    return { ok: true, at: read.at, cores: read.cores, totalMB: read.totalMB, usedMB: read.usedMB, cpu: read.cpu, cpuOk: read.cpuOk, admin: read.admin, game: gaming(), premium: premium(), frozen: mine.size, procs }
  }

  /** One probe shared by everyone who asks; the answer is reused while it is fresh enough. force = after a change or the Refresh button. */
  async function scan({ force = false } = {}) {
    const maxAge = force ? 0 : gaming() ? GAME_AGE : MIN_AGE
    if (last && now() - last.at < maxAge) return decorate(last)
    if (!inflight) {
      inflight = (async () => {
        const startedAt = now()
        let r = null
        try { r = await deps.runPS(probe.buildScript(), SCAN_TIMEOUT) } catch { r = null }
        const read = r && r.ok !== false ? probe.parse(r.out) : null
        if (!read) return null
        read.at = now()
        reconcile(read.procs, startedAt)
        last = read
        return read
      })().finally(() => { inflight = null })
    }
    const read = await inflight
    return read ? decorate(read) : { ok: false, reason: 'read-failed', frozen: records().size }
  }

  const clean = targets => {
    const seen = new Map()
    for (const t of Array.isArray(targets) ? targets : []) {
      const pid = Number(t && t.pid)
      if (!Number.isInteger(pid) || pid <= 0) continue
      seen.set(pid, { pid, name: typeof t.name === 'string' ? t.name.slice(0, 260) : '', st: /^\d{1,20}$/.test(String(t.st || '')) ? String(t.st) : '' })
    }
    return [...seen.values()].slice(0, actions.MAX_ITEMS)
  }

  async function runAction(mode, items) {
    let r = null
    try { r = await deps.runPS(actions.actionScript(mode, items), ACTION_TIMEOUT) } catch { r = null }
    return { ran: !!(r && r.ok !== false), map: actions.parse(r && r.out) }
  }

  function summary(results, doneStates) {
    const done = results.filter(r => doneStates.includes(r.status)).length
    const failed = results.filter(r => !doneStates.includes(r.status))
    return { ok: results.length > 0 && failed.length === 0, done, total: results.length, results, reason: failed.length ? failed[0].status : null }
  }
  const refused = reason => ({ ok: false, done: 0, total: 0, results: [], reason })

  /** targets: [{ pid, name?, st? }]. Free. Protected processes are never sent to Windows. */
  function kill(targets) {
    return serial(async () => {
      const list = clean(targets)
      if (!list.length) return refused('invalid')
      const ids = own(), results = [], run = []
      for (const t of list) {
        const why = protect.reasonFor(t.name, t.pid, ids)
        if (why) results.push({ pid: t.pid, name: t.name, status: 'protected', why })
        else run.push(t)
      }
      if (run.length) {
        const { map } = await runAction('kill', run)
        for (const t of run) {
          const a = map.get(t.pid)
          results.push({ pid: t.pid, name: (a && a.name) || t.name, status: a ? a.status : 'failed' })
        }
      }
      let dirty = false
      for (const r of results) if ((r.status === 'killed' || r.status === 'gone') && records().delete(r.pid)) dirty = true
      if (dirty) { save(); changed() }
      last = null
      const out = summary(results, ['killed', 'gone'])
      if (out.done) log(`Ended ${out.done} process(es): ${[...new Set(results.filter(r => r.status === 'killed').map(r => r.name))].join(', ')}`, 'warn')
      return out
    })
  }

  function freeze(targets) {
    return serial(async () => {
      if (!premium()) return refused('premium_required')
      const list = clean(targets)
      if (!list.length) return refused('invalid')
      const ids = own(), results = [], run = [], at = now()
      for (const t of list) {
        const why = protect.reasonFor(t.name, t.pid, ids)
        if (why) results.push({ pid: t.pid, name: t.name, status: 'protected', why })
        else if (records().has(t.pid)) results.push({ pid: t.pid, name: t.name, status: 'frozen' })
        else run.push(t)
      }
      if (run.length) {
        // Written first: if Jylli Tool dies half way, the next start still knows what to resume.
        for (const t of run) records().set(t.pid, { pid: t.pid, name: t.name, st: t.st, at })
        if (!save()) { for (const t of run) records().delete(t.pid); return refused('state-write-failed') }
        const { ran, map } = await runAction('freeze', run)
        for (const t of run) {
          const a = map.get(t.pid)
          const status = a ? a.status : 'failed'
          results.push({ pid: t.pid, name: (a && a.name) || t.name, status })
          if (status === 'frozen') records().set(t.pid, { pid: t.pid, name: a.name || t.name, st: a.st || t.st, at: now() })
          // no answer (timeout) keeps the record: it may be suspended, and resuming something that is not is harmless
          else if (a || ran) records().delete(t.pid)
        }
        save(); changed()
      }
      last = null
      const out = summary(results, ['frozen'])
      if (out.done) log(`Froze ${out.done} process(es): ${[...new Set(results.filter(r => r.status === 'frozen').map(r => r.name))].join(', ')}`, 'info')
      return out
    })
  }

  async function resume(list) {
    if (!list.length) return { ok: true, done: 0, total: 0, results: [], reason: null, savedMs: 0 }
    const { map } = await runAction('thaw', list)
    const results = []
    let savedMs = 0
    for (const r of list) {
      const a = map.get(r.pid)
      const status = a ? a.status : 'failed'
      results.push({ pid: r.pid, name: r.name, status })
      if (status === 'thawed' || status === 'gone' || status === 'mismatch') {
        if (status === 'thawed') savedMs = Math.max(savedMs, now() - r.at)
        records().delete(r.pid)
      }
    }
    save(); changed(); last = null
    const out = summary(results, ['thawed', 'gone', 'mismatch'])
    if (results.some(r => r.status === 'thawed')) log(`Resumed ${results.filter(r => r.status === 'thawed').length} frozen process(es)`, 'ok')
    if (!out.ok) log(`Could not resume: ${results.filter(r => !['thawed', 'gone', 'mismatch'].includes(r.status)).map(r => r.name).join(', ')}`, 'warn')
    return { ...out, savedMs }
  }

  /** Resume what Jylli froze: the given pids, or everything when none are given. */
  function thaw(pids) {
    return serial(() => {
      const want = Array.isArray(pids) ? pids.map(Number) : null
      return resume([...records().values()].filter(r => !want || want.includes(r.pid)))
    })
  }
  const thawAll = () => thaw(null)

  return {
    scan, kill, freeze, thaw,
    recover: thawAll,
    resumeAll: thawAll,
    gameEnded: () => (records().size ? thawAll() : Promise.resolve({ ok: true, done: 0, total: 0, results: [], reason: null, savedMs: 0 })),
    frozenList: () => [...records().values()].map(r => ({ ...r })),
    legacyList: async () => { const s = await scan(); return s.ok ? model.legacy(s.procs) : [] },
  }
}

module.exports = { create, MIN_AGE, GAME_AGE }
