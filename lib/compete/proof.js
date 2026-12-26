'use strict'
// The measured test: while you play, the live changes are switched on and off in random pairs of 20 s blocks, and they are kept only
// when the game is measurably faster or answers measurably sooner with them. Same statistics as the Auto-Optimize tuner
// (lib/auto-opti/tuner.js: exact sign-flip test, at most 1 % chance of keeping something that does nothing), and the same block rules.
// One bundle per game, so the test is over after at most 12 pairs (8 minutes of play). The verdict is remembered per game and per
// change until the graphics driver or the Windows build changes. No clock and no PC in here: everything arrives through `deps`.
const T = require('../auto-opti/tuner')

const SETTLE_MS = 90000          // menus and loading
const BLOCK_MS = T.BLOCK_MS
const SEARCH_WARMUP_MS = 10000   // starting the Windows Search service again costs a moment of its own (as in the live tuner)

/**
 * deps: { now(), rng(), store: { load(), save(state) }, levers: { id: { capture(game) -> token|null, apply(game, token) -> bool,
 *         restore(token) -> bool } }, guard: { setActing(bool), acted() -> number, busy() -> number }, env() -> { driver, build, hz },
 *         hot?() -> bool, emit(view) }
 */
function create(deps) {
  let s = null
  let chain = Promise.resolve()
  const queue = fn => (chain = chain.then(fn, fn).catch(() => {}))
  const load = () => { const v = deps.store.load() || {}; return { games: v.games || {}, dirty: v.dirty || {} } }
  const save = fn => { const st = load(); fn(st); deps.store.save(st); return st }
  const tell = () => { if (deps.emit) deps.emit(view()) }

  /** What was measured for a game ({ levers: { id: 'keep'|'drop' }, avgPct, ... }), or null when there is nothing or the PC changed since. */
  function saved(gameId) {
    const g = load().games[gameId], env = deps.env() || {}
    if (!g) return null
    if (env.driver && g.driver && g.driver !== env.driver) return null
    if (env.build && g.build && g.build !== env.build) return null
    return g
  }

  async function switchOn() {
    for (const id of s.levers) {
      if (id === 'guard') { deps.guard.setActing(true); continue }
      if (s.on[id] != null) continue
      const lever = deps.levers[id]
      const token = await lever.capture(s.game)
      if (token == null) continue
      save(st => { st.dirty[id] = token })        // written first: a crash between here and the change restores a no-op
      if (await lever.apply(s.game, token)) s.on[id] = token
      else await back(id, token)
    }
  }
  async function back(id, token) {
    let ok = false
    try { ok = (await deps.levers[id].restore(token)) !== false } catch { /* recover() tries again */ }
    if (ok) save(st => { delete st.dirty[id] })
    if (s) delete s.on[id]
  }
  async function switchOff(keepGuard) {
    const dirty = load().dirty
    for (const id of Object.keys(dirty)) if (deps.levers[id]) await back(id, dirty[id])
    if (s && s.levers.includes('guard')) deps.guard.setActing(!!keepGuard)
  }

  async function startBlock() {
    const on = s.pair.order[s.pair.blocks.length]
    if (on) await switchOn(); else await switchOff(false)
    s.block = { on, at: deps.now(), frames: [], lat: [], acted: deps.guard.acted(), busy: false }
  }
  const newPair = () => { const first = deps.rng() < 0.5; s.pair = { order: [first, !first], blocks: [] } }

  async function finish(verdict, numbers = {}) {
    const env = deps.env() || {}
    if (verdict === 'keep' || verdict === 'drop') {
      const before = saved(s.game.id)                     // only while the driver and Windows are still the same
      const levers = Object.assign({}, before && before.levers)
      for (const id of s.levers) if (id !== 'guard') levers[id] = verdict
      save(st => { st.games[s.game.id] = { levers, verdict, tested: s.levers, ...numbers, driver: env.driver || null, build: env.build || null, at: deps.now() } })
    }
    s.phase = 'done'; s.verdict = verdict; s.numbers = numbers; s.block = null
    // Kept: everything stays on. Not kept: power and Search go back; the guard stays, since it only acts when something competes.
    if (verdict === 'keep') await switchOn()
    else await switchOff(true)
    tell()
  }

  async function discard(problem) {
    s.discards++; s.problem = problem
    if (problem === 'not-playing' && s.discards % 4 === 0) s.fps = []
    if (s.discards >= T.MAX_DISCARDS) return finish(problem === 'nothing-competed' ? 'no-competition' : 'unclear')
    newPair(); return startBlock()
  }

  async function endBlock() {
    const b = s.block
    const stats = T.blockStats(b.frames, b.lat)
    const usual = s.fps.length >= 2 ? [...s.fps].sort((x, y) => x - y)[s.fps.length >> 1] : null
    const ctx = { hz: (deps.env() || {}).hz, usualFps: usual, hot: !!(deps.hot && deps.hot()) }
    const problem = T.blockProblem(stats, ctx)
    if (problem) return discard(problem)
    s.pair.blocks.push({ on: b.on, capped: T.isCapped(stats, ctx), acted: deps.guard.acted() > b.acted || deps.guard.busy() > 0, ...stats })
    if (s.pair.blocks.length < 2) return startBlock()
    const on = s.pair.blocks.find(x => x.on), off = s.pair.blocks.find(x => !x.on)
    // Testing only the guard says nothing unless it had something to do
    if (s.levers.length === 1 && s.levers[0] === 'guard' && !on.acted) return discard('nothing-competed')
    if (Math.abs(Math.log(on.fps / off.fps)) > Math.log(T.PAIR_SPREAD)) return discard('not-playing')
    s.fps.push(on.fps, off.fps); while (s.fps.length > 12) s.fps.shift()
    s.pairs.push(T.pairOf(on, off))
    const d = T.decide(s.pairs)
    if (d.verdict !== 'continue') return finish(d.verdict, { avgPct: d.avgPct, lowPct: d.lowPct, latPct: d.latPct, pairs: d.pairs })
    newPair()
    await startBlock()
    tell()
  }

  /** levers: the ids under test ('power', 'services', 'guard'). A game with a remembered verdict is not tested again. */
  function start(game, levers) {
    return queue(async () => {
      const list = (levers || []).filter(id => id === 'guard' || deps.levers[id])
      if (!game || !list.length) return
      s = { game, levers: list, on: {}, phase: 'settle', at: deps.now(), pairs: [], fps: [], discards: 0, verdict: null, block: null }
      if (list.includes('guard')) deps.guard.setActing(true)
      tell()
    })
  }

  const counting = () => !!(s && s.block && deps.now() - s.block.at >= (s.levers.includes('services') ? SEARCH_WARMUP_MS : T.WARMUP_MS))
  function frame(ms) { if (counting() && s.block.frames.length < 20000) s.block.frames.push(ms) }
  function sample(x) { if (x && x.display > 0 && counting() && s.block.lat.length < 20000) s.block.lat.push(x.display) }

  function tick() {
    return queue(async () => {
      if (!s || s.phase === 'done') return
      if (s.phase === 'settle') {
        if (deps.now() - s.at < SETTLE_MS) return
        s.phase = 'testing'; newPair(); await startBlock(); return tell()
      }
      if (s.block && deps.now() - s.block.at >= BLOCK_MS) await endBlock()
    })
  }

  /** The session ends (or after a crash): whatever is still switched on goes back. */
  function stop() { return queue(async () => { const last = view(); await switchOff(false); s = null; return last }) }
  function recover() { return queue(async () => { if (!s) { const dirty = load().dirty; for (const id of Object.keys(dirty)) if (deps.levers[id]) await back(id, dirty[id]) } }) }

  function view() {
    if (!s) return null
    return { phase: s.phase, levers: s.levers, pairs: s.pairs.length, of: s.pairs.length >= T.LOOKS[0] ? T.LOOKS[1] : T.LOOKS[0],
      on: s.block ? s.block.on : null, verdict: s.verdict, problem: s.problem || null,
      avgPct: s.numbers ? s.numbers.avgPct ?? null : null, lowPct: s.numbers ? s.numbers.lowPct ?? null : null, latPct: s.numbers ? s.numbers.latPct ?? null : null }
  }
  function forget(gameId) { save(st => { delete st.games[gameId] }) }

  return { start, stop, recover, frame, sample, tick, view, saved, forget, idle: () => chain }
}

module.exports = { create, SETTLE_MS, BLOCK_MS }
