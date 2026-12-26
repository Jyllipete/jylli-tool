'use strict'
// FOV changer service: consent, values, and the engine process (Flawless Widescreen, hidden). It never starts by itself, and
// it always asks the script to put the game's own code back before closing the engine.
//   deps: fs, path, env, dir, scripts, state { read, write }, spawn, listEngines() -> [{ pid, path }] | null, kill(pid),
//         isFivemRunning() -> Promise<bool>, sleepSync?(ms), now?(), tickMs?, plus setup.js's download/unzip/lock/signer/runInstaller
const L = require('./limits')
const C = require('./control')
const Setup = require('./setup')

const STOP_MS = 2500        // how long the script gets to restore the game's code
const START_MS = 15000      // no status this long after a start: the engine or its script did not load

function create(deps) {
  const { fs, path, dir } = deps
  const setup = Setup.create(deps)
  const now = deps.now || Date.now
  const sleepSync = deps.sleepSync || (ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms))
  let child = null, timer = null, beat = 0, startedAt = 0, seenAt = 0, seenBeat = -1, engine = 'off', busy = false

  const read = () => { let s = null; try { s = deps.state.read() } catch { s = null } s = s || {}; return { consent: s.consent === L.CONSENT_VERSION ? s.consent : 0, tpConsent: s.tpConsent === L.CONSENT_VERSION ? s.tpConsent : 0, values: L.clean(s.values) } }
  const write = s => { try { deps.state.write(s) } catch { /* disk full or locked */ } }

  function control(on) {
    const s = read()
    beat++
    try { fs.writeFileSync(path.join(dir, C.CONTROL), C.format({ on, ack: !!s.consent, tpAck: !!s.tpConsent, values: s.values, beat })) } catch { /* next tick */ }
  }
  const status = () => { try { return C.parseStatus(fs.readFileSync(path.join(dir, C.STATUS), 'utf8')) } catch { return null } }

  function tick() {
    if (!child) return
    control(true)
    const s = status()
    if (s && s.beat !== seenBeat) { seenBeat = s.beat; seenAt = now(); engine = s.state === 'off' ? 'waiting' : s.state }
    else if (now() - (seenAt || startedAt) > START_MS) { stop(); engine = 'failed' }
  }

  function forget() { clearInterval(timer); timer = null; child = null }

  /** Asks the script to restore, waits for it to say so, then ends the engine. Synchronous: it also runs while the app quits. */
  function halt(pid, kill) {
    control(false)
    const asked = beat
    for (let waited = 0; waited < STOP_MS; waited += 50) {
      const s = status()
      if (s && s.state === 'off' && s.beat >= asked) break
      sleepSync(50)
    }
    try { kill(pid) } catch { /* already gone */ }
  }

  function stop() {
    if (child) { const c = child; forget(); halt(c.pid, () => c.kill()) }
    engine = 'off'
    return { ok: true }
  }

  const ours = p => !!p && p.toLowerCase().startsWith((dir + path.sep).toLowerCase())

  /** Engines this object did not start: ours from an earlier run are closed properly, anyone else's are left alone. */
  async function others() {
    const list = deps.listEngines ? await deps.listEngines().catch(() => null) : []
    if (!list) return { foreign: false }
    let foreign = false
    for (const p of list) {
      if (child && p.pid === child.pid) continue
      if (ours(p.path)) halt(p.pid, deps.kill); else foreign = true
    }
    return { foreign }
  }

  async function view(extra) {
    const s = read()
    const files = setup.verify()
    let state = child ? engine : engine === 'failed' ? 'failed' : 'off'
    // The script remembers a failed search after the game has closed; with no game there is only waiting.
    if (state === 'unsupported' && deps.isFivemRunning && !(await deps.isFivemRunning().catch(() => true))) state = 'waiting'
    return { ok: true, files, on: !!child, state, consent: !!s.consent, tpConsent: !!s.tpConsent, values: s.values, preset: L.preset(), min: L.MIN, max: L.MAX, bytes: L.DOWNLOAD.bytes, ...extra }
  }

  async function start() {
    const s = read()
    if (!s.consent) return { ok: false, error: 'no-consent' }
    if (setup.verify() !== 'ok') return { ok: false, error: 'files-changed' }
    if (child) return { ok: true }
    if ((await others()).foreign) return { ok: false, error: 'other-engine' }
    try {
      setup.prepare()
      fs.rmSync(path.join(dir, C.STATUS), { force: true })
      control(true)
      child = deps.spawn(setup.exe, [], { cwd: dir, stdio: 'ignore', windowsHide: true })
    } catch { child = null; engine = 'failed'; return { ok: false, error: 'start-failed' } }
    const mine = child
    const gone = () => { if (child === mine) { forget(); engine = 'failed' } }
    mine.on('error', gone)
    mine.on('exit', gone)
    startedAt = now(); seenAt = 0; seenBeat = -1; engine = 'waiting'
    timer = setInterval(tick, deps.tickMs || 1000)
    if (timer.unref) timer.unref()
    return { ok: true }
  }

  /** One change at a time: setup, start, stop and remove must not overlap. */
  async function exclusive(fn) {
    if (busy) return view({ ok: false, error: 'busy' })
    busy = true
    try { const r = await fn(); return await view(r) } finally { busy = false }
  }

  return {
    async status() { if (!busy && !child) await others(); return view() },
    setup: () => exclusive(async () => { stop(); if ((await others()).foreign) return { ok: false, error: 'other-engine' }; return setup.install() }),
    consent(kind) {
      const s = read()
      if (kind === 'tp') s.tpConsent = L.CONSENT_VERSION; else s.consent = L.CONSENT_VERSION
      write(s)
      return view()
    },
    set(values) {
      const s = read()
      s.values = L.clean(values, s.values)
      if (!s.tpConsent) s.values.tpOn = false
      write(s)
      if (child) control(true)
      return view()
    },
    enable: on => exclusive(async () => (on ? start() : stop())),
    remove: () => exclusive(async () => { stop(); await others(); return setup.remove() }),
    tick,
    shutdown() { stop() },
  }
}

module.exports = { create, STOP_MS, START_MS }
