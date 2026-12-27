'use strict'
// Competitive Mode session service. One session at a time: write the graphics level, launch the game (or join it when it already
// runs), apply the planned steps to its process, record its frames, guard it, watch it, and give everything back when it closes
// (or on Stop, or after a crash via recover()).
// Everything that touches the system arrives through `deps` (main.js wires the real ones, the tests wire fakes):
//   isPremium() -> bool                       resolveGame(id) -> { id, name, install?, aumid?, customExe?, only? } | null
//   listLines() -> Promise<string[]>          "@@exe|fullpath" for every running process (see lib/gamecandidate.js)
//   lookup(exe) -> Promise<{ pid, name, st, cls, ws? } | null>   alive(g) -> Promise<bool>
//   launch(spec) -> Promise<void>             facts(game, gameId) -> Promise<facts for plan.js>
//   apply: { [stepId](ctx) -> Promise<{ ok, detail? }> }          undo: { [stepId](ctx) -> Promise<void> }
//   store: { load(key), save(key, value), remove(key) }           emit(channel, payload)
//   prefs: { read() -> object, write(object) }                    now(), pollMs, waitMs
// Optional (a session works without them):
//   graphics: { preview(gameId, level), apply(gameId, level), restore() }           lib/compete/graphics.js
//   capture:  { start(ctx) -> Promise<bool>, stop() -> Promise<summary|null>, retarget(ctx) }      frame recording
//   guard:    { start(game, { act }) -> Promise<bool>, stop() -> Promise<report|null>, retarget(game), recover() }
//   proof:    { start(game, levers), stop() -> Promise<view|null>, view(), recover() }              lib/compete/proof.js
const Plan = require('./plan')
const Launch = require('./launch')

const ACTIVE_KEY = 'compete-active'
const WAIT_MS = 3 * 60 * 1000
const POLL_MS = 2000
const WATCH_MS = 5000
const REJOIN_MS = 60 * 1000                               // how long a game that restarts itself may be gone before the session ends
const REJOIN_EMPTY = 3
const PER_PROCESS = new Set(['priority', 'eco', 'cores'])   // steps that belong to one process and are lost with it
const OWN = new Set(['graphics', 'guard'])                  // steps with their own start and give-back, not in apply/undo
// Undone even when the apply reported failure: under a heavy load a change can land while the call that made it times out. Their undo
// reads the change journal and only gives back what is recorded there, so it is safe when nothing changed.
const JOURNALED = new Set(['priority', 'power'])
const JOIN_MIN_MB = 150                                     // a process smaller than this is a launcher or helper, not a running game

function create(deps) {
  const now = deps.now || Date.now
  const pollMs = deps.pollMs || POLL_MS
  const watchMs = deps.watchMs || deps.pollMs || WATCH_MS   // while the game runs: a slow, cheap check
  const waitMs = deps.waitMs || WAIT_MS
  const rejoinMs = deps.rejoinMs || REJOIN_MS
  let session = null           // { state, gameId, name, since, game, spec, opts, results, batchId, busy, attached, premium }

  const stepView = r => ({ id: r.id, state: r.state, reason: r.reason, ok: r.ok, detail: r.detail, level: r.level, changes: r.changes, measured: r.measured })
  const view = () => session ? {
    state: session.state, gameId: session.gameId, name: session.name, since: session.since, exe: session.game && session.game.exe || null,
    attached: !!session.attached, armed: !!session.armed, recording: !!session.recording,
    proof: deps.proof && session.proofing ? deps.proof.view() : null,
    steps: (session.results || []).map(stepView),
  } : { state: 'idle' }
  const push = () => { try { deps.emit('compete-state', view()) } catch {} }
  const status = () => Object.assign({ ok: true }, view())

  const sleep = ms => new Promise(r => { const t = setTimeout(r, ms); if (t.unref) t.unref() })
  const ctxOf = (s, step) => ({ game: s.game, step, batchId: s.batchId, gameId: s.gameId, name: s.name })
  const live = s => session === s && s.state === 'running'

  async function finish(why) {
    const s = session; if (!s || s.state === 'ending') return
    const played = s.state === 'running'
    s.state = 'ending'; push()
    try { await s.busy } catch { /* a start that failed has nothing more to wait for */ }
    const safe = async fn => { try { return await fn() } catch { return null } }
    const proof = deps.proof && s.proofing ? await safe(() => deps.proof.stop()) : null
    const guard = deps.guard && s.guarding ? await safe(() => deps.guard.stop()) : null
    const undone = []
    for (const r of [...(s.results || [])].reverse()) {
      const failed = r.tried && !r.ok && JOURNALED.has(r.id)
      if (!failed && (r.state !== 'apply' || !r.ok || OWN.has(r.id))) continue
      try { if (deps.undo[r.id]) await deps.undo[r.id](ctxOf(s, r)); if (!failed) undone.push(r.id) } catch { /* the journal keeps what could not be undone */ }
    }
    const summary = deps.capture && s.recording ? await safe(() => deps.capture.stop()) : null
    let graphics = null
    if (deps.graphics && (s.results || []).some(r => r.id === 'graphics' && r.ok)) {
      graphics = await safe(() => deps.graphics.restore()) || { state: 'failed', restored: [], kept: [] }
      if (graphics.state === 'restored') undone.push('graphics')
    }
    try { deps.store.remove(ACTIVE_KEY) } catch {}
    const applied = (s.results || []).filter(r => r.state === 'apply' && r.ok && r.id !== 'guard')
    const receipt = {
      gameId: s.gameId, name: s.name, why, applied: applied.length, reverted: undone.length, at: now(), played,
      seconds: s.playedAt ? Math.round((now() - s.playedAt) / 1000) : 0,
      steps: (s.results || []).map(stepView),
      summary, guard, proof, graphics,
    }
    if (played) {
      try { const p = deps.prefs.read() || {}; p.results = Object.assign({}, p.results, { [s.gameId]: receipt }); deps.prefs.write(p) } catch {}
    }
    session = null
    try { deps.emit('compete-ended', receipt) } catch {}
    try { deps.emit('compete-state', { state: 'idle' }) } catch {}
    return receipt
  }

  async function watch(s) {
    while (live(s)) {
      await sleep(watchMs)
      if (!live(s)) return
      let up = true
      try { up = await deps.alive(s.game) } catch { up = true }
      if (!up && !(s.spec.only && await rejoin(s))) return session === s ? finish('game-closed') : undefined
    }
  }

  /** FiveM closes its game and starts another file when a server needs another game build. The session carries on with the new process:
   *  the per-process steps are applied to it again, everything else is still in place. -> false when no game came back. */
  async function rejoin(s) {
    const t0 = now(), old = s.game
    let empty = 0                       // checks in a row with nothing of the game running, its launcher included: then it was closed, not restarted
    while (live(s) && now() - t0 <= rejoinMs) {
      let lines = []
      try { lines = await deps.listLines() } catch {}
      if (lines.length) empty = Launch.anyFrom(lines, s.spec.install) ? 0 : empty + 1
      if (empty >= REJOIN_EMPTY) return false
      const m = Launch.matchProcess(lines, s.spec)
      const found = m && await deps.lookup(m.exe).catch(() => null)
      if (!live(s)) return false
      if (found && !(found.pid === old.pid && found.st === old.st)) {
        s.match = m
        s.game = Object.assign({ exe: m.exe, path: m.path }, found)
        for (const r of s.results) {
          if (r.state !== 'apply' || !r.ok || !PER_PROCESS.has(r.id)) continue
          try { await deps.apply[r.id](ctxOf(s, r)) } catch { /* the step stays listed: undoing it is harmless */ }
          if (!live(s)) return false
        }
        if (deps.guard && s.guarding) { try { await deps.guard.retarget(s.game) } catch {} }
        if (deps.capture && s.recording) { try { await deps.capture.retarget(ctxOf(s, {})) } catch {} }
        push()
        return true
      }
      await sleep(pollMs)
    }
    return false
  }

  /** The game's process exists: plan, apply, record, guard, test. */
  async function begin(s, found) {
    s.game = Object.assign({ exe: s.match.exe, path: s.match.path }, found)
    const facts = Object.assign({}, await deps.facts(s.game, s.gameId).catch(() => ({})), { gameCls: found.cls })
    if (s.state !== 'waiting') return
    const plan = Plan.plan({ opts: s.opts, facts, premium: s.premium })
    s.results = s.results.concat(plan.steps.map(x => Object.assign({}, x)))
    s.state = 'running'; s.playedAt = now()
    deps.store.save(ACTIVE_KEY, { batchId: s.batchId, gameId: s.gameId, name: s.name, since: s.since, exe: s.game.exe })
    push()
    if (deps.capture) { try { s.recording = !!(await deps.capture.start(ctxOf(s, {}))) } catch { s.recording = false } }
    // Without frames there is nothing to measure with: what would have been tested is simply applied
    if (!s.recording || !deps.proof) for (const r of s.results) if (r.state === 'testing') r.state = 'apply'
    for (const r of s.results) {
      if (r.state !== 'apply' || OWN.has(r.id)) continue
      if (!live(s)) return
      r.tried = true
      try {
        const out = await deps.apply[r.id](ctxOf(s, r))
        r.ok = !!(out && out.ok); r.detail = out && out.detail
        if (!r.ok) { r.state = 'skipped'; r.reason = (out && out.reason) || 'not-applied' }
      } catch (e) { r.ok = false; r.state = 'skipped'; r.reason = 'error' }
      push()
    }
    if (!live(s)) return
    const guardStep = s.results.find(r => r.id === 'guard' && r.state === 'apply')
    const testing = s.results.filter(r => r.state === 'testing').map(r => r.id)
    if (deps.guard) {
      // Without the guard step it still runs, watching only: it sees what competes and costs far less than asking Windows again and again.
      try { s.guarding = !!(await deps.guard.start(s.game, { act: !!guardStep && !testing.length })) } catch { s.guarding = false }
      if (guardStep) { guardStep.ok = s.guarding; if (!s.guarding) { guardStep.state = 'skipped'; guardStep.reason = 'not-started' } }
    }
    if (live(s) && testing.length) {
      s.proofing = true
      try { await deps.proof.start({ id: s.gameId, name: s.name, pid: s.game.pid }, guardStep && s.guarding ? testing.concat('guard') : testing) }
      catch { s.proofing = false; if (s.guarding && guardStep) deps.guard.setActing && deps.guard.setActing(true) }
    }
    s.armed = true
    push()
  }

  /** Every process of this game that is running now, the biggest first. */
  async function runningNow(spec, lines) {
    const seen = new Set(), found = []
    const skip = new Set()
    while (found.length < 4) {
      const m = Launch.matchProcess(lines, spec, skip)
      if (!m) break
      skip.add(m.exe)
      if (seen.has(m.exe)) continue
      seen.add(m.exe)
      const p = await deps.lookup(m.exe).catch(() => null)
      if (p && (p.ws == null || p.ws >= JOIN_MIN_MB)) found.push({ match: m, proc: p })
    }
    return found.sort((a, b) => (b.proc.ws || 0) - (a.proc.ws || 0))[0] || null
  }

  async function waitForGame(s) {
    const t0 = now()
    while (session === s && s.state === 'waiting') {
      if (now() - t0 > waitMs) return finish('no-game-found')
      await sleep(pollMs)
      if (session !== s || s.state !== 'waiting') return
      let lines = []
      try { lines = await deps.listLines() } catch {}
      const m = Launch.matchProcess(lines, s.spec, s.known)
      if (!m) continue
      s.match = m
      const found = await deps.lookup(m.exe)
      if (!found || session !== s || s.state !== 'waiting') continue
      s.busy = begin(s, found)
      await s.busy
      return watch(s)
    }
  }

  /** Writes the graphics level before the game reads its settings. The step is listed whether or not anything was written. */
  async function graphicsFirst(s) {
    if (!deps.graphics || s.opts.graphics === 'off') return
    let gfx = null
    if (s.premium) { try { gfx = await deps.graphics.preview(s.gameId, s.opts.graphics) } catch { gfx = { ok: false, reason: 'corrupt' } } }
    const step = Plan.graphicsStep({ opts: s.opts, premium: s.premium, gfx, attached: s.attached })
    if (!step) return
    s.results.push(step)
    if (step.state !== 'apply') return
    push()
    let out = null
    try { out = await deps.graphics.apply(s.gameId, step.level) } catch { out = null }
    step.ok = !!(out && out.ok)
    if (step.ok) { step.changes = out.changes; step.detail = String(out.changes.length) }
    else { step.state = 'skipped'; step.reason = out && out.reason === 'game-running' ? 'gfx-running' : out && out.reason === 'already' ? 'gfx-already' : 'gfx-not-written' }
    push()
  }

  async function start({ gameId, opts } = {}) {
    if (session) return { ok: false, error: 'busy' }
    const game = deps.resolveGame(String(gameId || ''))
    if (!game) return { ok: false, error: 'unknown-game' }
    const launch = Launch.launchFor(game)
    const spec = { install: game.install || null, customExe: game.customExe || null, only: game.only || null }
    let prefs = {}
    try { prefs = deps.prefs.read() || {} } catch {}
    const o = Plan.normalize(opts || (prefs.opts || {})[game.id])
    const s = session = { state: 'waiting', gameId: game.id, name: game.name, since: now(), opts: o, known: new Set(), batchId: 'compete-' + now(), results: [], spec,
      premium: !!deps.isPremium() }
    let joined = null
    const prepare = async () => {
      let lines = []
      try { lines = await deps.listLines() } catch {}
      joined = await runningNow(spec, lines)
      if (joined) { s.attached = true; s.match = joined.match }
      else {
        if (!launch) return 'cannot-launch'
        s.known = new Set(lines.filter(l => String(l).startsWith('@@')).map(l => String(l).slice(2, String(l).indexOf('|')).trim().toLowerCase()))
      }
      push()
      await graphicsFirst(s)
      if (joined || s.state !== 'waiting') return null
      try { await deps.launch(launch) } catch { return 'launch-failed' }
      return null
    }
    const prep = prepare()
    s.busy = prep
    let failed = null
    try { failed = await prep } catch { failed = 'launch-failed' }
    if (session !== s || s.state !== 'waiting') return { ok: false, error: 'stopped' }
    if (failed) {
      if (deps.graphics && s.results.some(r => r.id === 'graphics' && r.ok)) { try { await deps.graphics.restore() } catch {} }
      session = null; push()
      return { ok: false, error: failed }
    }
    try { const p = deps.prefs.read() || {}; p.last = game.id; p.opts = Object.assign({}, p.opts, { [game.id]: o }); deps.prefs.write(p) } catch {}
    if (joined) {
      s.busy = begin(s, joined.proc)
      s.busy.then(() => watch(s)).catch(() => finish('error'))
    } else waitForGame(s).catch(() => finish('error'))
    return joined ? { ok: true, state: 'waiting', attached: true } : { ok: true, state: 'waiting' }
  }

  async function stop() {
    if (!session) return { ok: true, state: 'idle' }
    const r = await finish('stopped')
    return { ok: true, state: 'idle', receipt: r }
  }

  /** After a crash or forced exit: a leftover marker means the steps were never undone. The journal holds the rest.
   *  A graphics give-back can also be waiting on its own (the app was closed while the game still ran). */
  async function recover() {
    let left = null
    try { left = deps.store.load(ACTIVE_KEY) } catch {}
    let graphics = null
    if (deps.graphics) { try { graphics = await deps.graphics.restore() } catch {} }
    if (deps.proof) { try { await deps.proof.recover() } catch {} }
    if (deps.guard && deps.guard.recover) { try { await deps.guard.recover() } catch {} }
    const extra = graphics ? { graphics } : {}
    if (!left) return { ok: true, recovered: false, ...extra }
    const fake = { gameId: left.gameId, name: left.name, game: { exe: left.exe }, batchId: left.batchId, results: [] }
    for (const id of Object.keys(deps.undo).reverse()) { try { await deps.undo[id](ctxOf(fake, { id }), { recover: true }) } catch {} }
    try { deps.store.remove(ACTIVE_KEY) } catch {}
    return { ok: true, recovered: true, ...extra }
  }

  return { start, stop, status, recover, view, refresh: push }
}

module.exports = { create, ACTIVE_KEY, JOIN_MIN_MB }
