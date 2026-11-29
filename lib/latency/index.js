'use strict'
// Latency service: one sampler process shared by the open tab ("view") and a recording ("capture"), saved recordings, the
// before/after comparison and the timer report. It changes nothing on the PC. Every side effect comes in through `deps`, so tests
// drive it with fakes.
//   deps: { spawnLive({script,env,session,onData,onExit})->{kill()}, runPS(script, ms)->{ok,out}, energyReport()->xml|null,
//           refreshHz()->number|null, state:{read(),write(obj)}, files:{read(id),write(id,obj)->bool,remove(id)},
//           saveDialog(name)->path|null, writeFile(path, text), isPremium()->bool, emit?(channel, payload), now?(), pid? }
const sampler = require('./sampler')
const session = require('./session')
const timer = require('./timer')
const driverfile = require('./driverfile')
const F = require('./findings')

const HEARTBEAT_TIMEOUT_MS = 45000
const WATCHDOG_MS = 15000
const DURATIONS = [2, 10, 30, 60, null]   // minutes; null = until stopped (never longer than MAX_MINUTES)
const MAX_MINUTES = 60
const MAX_SESSIONS = 30
const MIN_KEEP_SECONDS = 10
const WINDOW_SECONDS = 180
const ID_RE = /^lat-\d{1,16}$/

function create(deps) {
  const now = deps.now || Date.now
  const pid = deps.pid || process.pid
  const emit = (ch, p) => { try { deps.emit && deps.emit(ch, p) } catch { /* events are best effort */ } }
  let proc = null, spawned = 0, watchdog = null, view = false, beat = 0, capture = null, fatal = null
  let timerBusy = null, timerLast = null, hzRead = null
  const driverFacts = new Map()
  const win = sampler.createWindow(WINDOW_SECONDS)

  const load = () => { const s = deps.state.read() || {}; return { autoCapture: s.autoCapture === true, hz: Number(s.hz) > 0 ? Number(s.hz) : 0, sessions: Array.isArray(s.sessions) ? s.sessions : [] } }
  const save = s => { try { return deps.state.write(s) !== false } catch { return false } }
  const premium = () => { try { return deps.isPremium ? deps.isPremium() === true : false } catch { return false } }
  const denied = () => ({ ok: false, error: 'premium_required' })
  let hzNow = null
  const hz = () => (hzNow == null ? (hzNow = load().hz) : hzNow)

  /** The refresh rate of the main display, read once per run and remembered. Unread = 0, and the page says the 60 Hz it assumes. */
  function readHz() {
    if (!hzRead) hzRead = Promise.resolve().then(() => (deps.refreshHz ? deps.refreshHz() : null)).then(v => {
      const n = Number(v)
      if (n >= 24 && n <= 1000) { const s = load(); s.hz = hzNow = Math.round(n); save(s) }
      return hz()
    }).catch(() => { hzRead = null; return hz() })
    return hzRead
  }

  // ── the sampler process ──
  function spawn() {
    fatal = null
    const name = sampler.sessionName(pid, ++spawned)
    const split = sampler.createLineSplitter(onLine)
    let me = null
    try {
      me = deps.spawnLive({
        script: sampler.buildScript({ parentPid: pid, session: name, spikeDpcUs: F.T.DPC_WARN_US, spikeIsrUs: F.T.ISR_WARN_US }),
        env: sampler.env(), session: name,
        onData: chunk => { if (proc === me) split(chunk) },
        onExit: () => onExit(me),
      })
    } catch (e) { fatal = String((e && e.message) || e).slice(0, 300); emit('latency2-live', { ended: true, fatal }); return }
    proc = me
  }
  function onLine(line) {
    const f = sampler.parseLine(line)
    if (!f) return
    if (f.fatal) { fatal = f.fatal; emit('latency2-live', { fatal }); return }
    win.push(f)
    if (capture) capture.acc.add(f)
    emit('latency2-live', { frame: f, capture: captureView(), hz: hz() })
    if (capture && now() >= capture.until) captureStop('done')
  }
  function onExit(who) {
    if (!proc || proc !== who) return
    proc = null
    if (capture) captureStop('interrupted')
    if (view) emit('latency2-live', { ended: true, fatal })
  }
  function killProc() { const p = proc; proc = null; try { p && p.kill() } catch { /* already gone */ } }
  function release() {
    if (view || capture) return
    killProc(); win.clear(); fatal = null
    if (watchdog) { clearInterval(watchdog); watchdog = null }
  }
  function watch() {
    if (watchdog) return
    watchdog = setInterval(() => {
      // frames stop the capture on time; this is the backstop for a sampler that went quiet
      if (capture && now() >= capture.until + 5000) captureStop('done')
      if (view && now() - beat > HEARTBEAT_TIMEOUT_MS) { view = false; release() }
    }, WATCHDOG_MS)
    if (watchdog.unref) watchdog.unref()
  }

  // ── the open tab ──
  function liveStart() {
    if (!premium()) return denied()
    if (!deps.spawnLive) return { ok: false, error: 'unavailable' }
    view = true; beat = now(); watch(); readHz()
    if (!proc) spawn()
    return { ok: !!proc, error: proc ? null : 'spawn-failed', frames: win.frames(), capture: captureView(), hz: hz() }
  }
  const heartbeat = () => { beat = now(); return { ok: true, running: !!proc, capture: captureView(), hz: hz() } }
  function liveStop() { view = false; release(); return { ok: true } }
  /** Starts the sampler again, for the Retry button. A running recording keeps what it has and continues. */
  function retry() {
    if (!premium()) return denied()
    if (!view && !capture) return liveStart()
    killProc(); win.clear(); spawn()
    return { ok: !!proc, error: proc ? null : 'spawn-failed', frames: [], capture: captureView(), hz: hz() }
  }

  // ── recording ──
  function captureView() {
    if (!capture) return null
    const p = capture.acc.peaks()
    return { id: capture.id, startedAt: capture.startedAt, until: capture.until, minutes: capture.minutes, tag: capture.tag, auto: capture.auto, seconds: capture.acc.seconds(), traced: capture.acc.traced(), ...p }
  }
  function captureStart({ minutes = 10, tag = null, auto = false } = {}) {
    if (!premium()) return denied()
    if (!deps.spawnLive) return { ok: false, error: 'unavailable' }
    if (!DURATIONS.includes(minutes)) return { ok: false, error: 'bad-duration' }
    if (capture) return { ok: false, error: 'busy', capture: captureView() }
    const t = now()
    const clean = tag && tag.type === 'game' ? { type: 'game', game: String(tag.game || '').slice(0, 60), gameId: String(tag.gameId || '').slice(0, 60) } : { type: 'manual' }
    capture = { id: 'lat-' + t, startedAt: t, until: t + (minutes || MAX_MINUTES) * 60000, minutes, tag: clean, auto: !!auto, acc: session.createAccumulator() }
    readHz(); watch()
    if (!proc) spawn()
    if (!proc) { capture = null; release(); return { ok: false, error: 'spawn-failed' } }
    const v = captureView()
    emit('latency2-capture', { capture: v })
    return { ok: true, capture: v }
  }
  function captureStop(reason = 'user') {
    const c = capture
    if (!c) return { ok: false, error: 'not-recording' }
    capture = null
    const done = result => { emit('latency2-capture', { capture: null, reason, ...result }); release(); return result }
    if (c.acc.seconds() < MIN_KEEP_SECONDS) return done({ ok: true, saved: null, discarded: true, seconds: c.acc.seconds() })
    const report = c.acc.report({ hz: hz() })
    const doc = { v: 1, id: c.id, startedAt: c.startedAt, endedAt: now(), tag: c.tag, minutes: c.minutes, reason, report, rows: c.acc.rows() }
    let wrote = false
    try { wrote = deps.files.write(c.id, doc) !== false } catch { wrote = false }
    if (!wrote) return done({ ok: false, error: 'save-failed', saved: null })
    const entry = entryOf(doc)
    const s = load()
    s.sessions = [entry, ...s.sessions.filter(x => x.id !== entry.id)]
    for (const old of s.sessions.splice(MAX_SESSIONS)) { try { deps.files.remove(old.id) } catch { /* the list no longer names it */ } }
    save(s)
    return done({ ok: true, saved: entry })
  }
  function entryOf(doc) {
    const r = doc.report, worst = r.verdict.driver
    return { id: doc.id, startedAt: doc.startedAt, seconds: r.seconds, traced: r.traced, tag: doc.tag, reason: doc.reason, tone: r.verdict.tone,
      maxDpcUs: r.dpc ? r.dpc.maxUs : null, maxIsrUs: r.isr ? r.isr.maxUs : null, p99Us: r.dpc ? r.dpc.p99Us : null, spikesPerMin: r.spikesPerMin, driver: worst || '' }
  }

  // ── automatic recording of a game session ──
  function gameStarted(game) {
    if (!premium() || !load().autoCapture || !game) return { ok: true, recording: false }
    if (capture && !capture.auto) return { ok: true, recording: false }      // a recording the user started is never cut
    if (capture && capture.tag.gameId === game.id) return { ok: true, recording: true }
    if (capture) captureStop('game-changed')
    const r = captureStart({ minutes: null, tag: { type: 'game', game: game.name, gameId: game.id }, auto: true })
    return { ok: r.ok, recording: r.ok }
  }
  function gameEnded() {
    if (capture && capture.auto) return captureStop('game-ended')
    return { ok: true }
  }
  function setAuto(on) {
    if (!premium()) return denied()
    const s = load(); s.autoCapture = on === true
    if (!save(s)) return { ok: false, error: 'save-failed', auto: load().autoCapture }
    return { ok: true, auto: s.autoCapture }
  }

  // ── saved recordings ──
  function list() {
    if (!premium()) return denied()
    const s = load()
    return { ok: true, sessions: s.sessions, auto: s.autoCapture, capture: captureView() }
  }
  function readDoc(id) {
    if (!ID_RE.test(String(id))) return null
    let d = null
    try { d = deps.files.read(id) } catch { d = null }
    return d && d.report && Array.isArray(d.rows) ? d : null
  }
  function forget(id) { const s = load(); s.sessions = s.sessions.filter(x => x.id !== id); save(s) }
  function get(id) {
    if (!premium()) return denied()
    const d = readDoc(id)
    if (!d) { if (ID_RE.test(String(id))) forget(id); return { ok: false, error: 'not-found', sessions: load().sessions } }
    return { ok: true, session: { id: d.id, startedAt: d.startedAt, endedAt: d.endedAt, tag: d.tag, minutes: d.minutes, reason: d.reason, report: d.report, timeline: session.timeline(d.rows) } }
  }
  function remove(id) {
    if (!premium()) return denied()
    if (!ID_RE.test(String(id))) return { ok: false, error: 'invalid' }
    try { deps.files.remove(id) } catch { return { ok: false, error: 'delete-failed' } }
    forget(id)
    return { ok: true, sessions: load().sessions }
  }
  async function exportCsv(id) {
    if (!premium()) return denied()
    const d = readDoc(id)
    if (!d) return { ok: false, error: 'not-found' }
    const stamp = new Date(d.startedAt).toISOString().slice(0, 16).replace(/[:T]/g, '-')
    let target = null
    try { target = await deps.saveDialog(`jylli-latency-${stamp}.csv`) } catch { return { ok: false, error: 'write-failed' } }
    if (!target) return { ok: false, error: 'cancelled' }
    try { await deps.writeFile(target, session.toCsv(d.rows)) } catch { return { ok: false, error: 'write-failed' } }
    return { ok: true, path: target, rows: d.rows.length }
  }
  function compare(a, b) {
    if (!premium()) return denied()
    const x = readDoc(a), y = readDoc(b)
    if (!x || !y || x.id === y.id) return { ok: false, error: 'not-found' }
    const [before, after] = x.startedAt <= y.startedAt ? [x, y] : [y, x]
    const meta = d => ({ id: d.id, startedAt: d.startedAt, seconds: d.report.seconds, tag: d.tag })
    return { ok: true, before: meta(before), after: meta(after), result: session.compare(before, after) }
  }

  // ── who asked for a faster timer (Windows' own five second energy trace) ──
  function timerCulprits() {
    if (!premium()) return Promise.resolve(denied())
    if (capture) return Promise.resolve({ ok: false, error: 'recording' })   // the five second trace would distort what is being recorded
    if (!timerBusy) timerBusy = (async () => {
      let xml = null
      try { xml = await deps.energyReport() } catch { xml = null }
      const parsed = xml ? timer.parse(xml) : null
      if (!parsed) return { ok: false, error: 'unreadable' }
      timerLast = { requests: parsed.requests, at: now() }
      return { ok: true, ...timerLast }
    })().finally(() => { timerBusy = null })
    return timerBusy
  }

  /** Maker, version and date of one driver file, as the file states them. Read once per run. */
  async function driverInfo(file) {
    if (!premium()) return denied()
    if (!driverfile.valid(file)) return { ok: false, error: 'invalid' }
    const key = String(file).toLowerCase()
    if (driverFacts.has(key)) return { ok: true, info: driverFacts.get(key) }
    let r = null
    try { r = await deps.runPS(driverfile.script(file), 20000) } catch { r = null }
    const info = r ? driverfile.parse(r.out) : null
    if (!info) return { ok: false, error: 'unreadable' }
    driverFacts.set(key, info)
    return { ok: true, info }
  }

  function status() {
    if (!premium()) return denied()
    const s = load()
    return { ok: true, auto: s.autoCapture, hz: s.hz, capture: captureView(), count: s.sessions.length, latest: s.sessions[0] || null, timer: timerLast, running: !!proc }
  }

  /** At app start: a trace session an earlier run could not stop (power cut, force kill) is removed. */
  async function recover() {
    try { const r = await deps.runPS(sampler.cleanupScript(pid), 20000); const m = /JJLATCLEAN:(\d+)/.exec((r && r.out) || ''); return { ok: !!m, removed: m ? Number(m[1]) : 0 } } catch { return { ok: false, removed: 0 } }
  }

  /** App quit or the account lost Premium: a recording is saved, the sampler is told to stop. */
  function shutdown(reason = 'app-closed') {
    if (capture) captureStop(reason)
    view = false; release()
  }

  return { status, liveStart, heartbeat, liveStop, retry, captureStart, captureStop, gameStarted, gameEnded, setAuto, list, get, remove, exportCsv, compare, timerCulprits, driverInfo, recover, shutdown, running: () => !!proc, recording: () => !!capture, frames: () => win.frames() }
}

module.exports = { create, HEARTBEAT_TIMEOUT_MS, WATCHDOG_MS, DURATIONS, MAX_MINUTES, MAX_SESSIONS, MIN_KEEP_SECONDS, WINDOW_SECONDS, ID_RE }
