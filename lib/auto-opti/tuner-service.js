'use strict'
// Runs the live tuner while a game is played (rules: tuner.js). One change at a time, the original state saved before anything is
// switched, everything put back when the game ends, when Pulse or Competitive Mode takes over, and after a crash.
const T = require('./tuner')

const SETTLE_MS = 90000      // no testing during the first minute and a half: menus and loading

/**
 * deps: { now(), rng(), store: { load(), save(state) }, actions: { available(game) -> [leverId], capture(lever, game) -> token|null,
 * apply(lever, game, token) -> bool, restore(lever, token) }, busy() -> 'pulse'|'compete'|null, hot() -> bool, env() -> { driver,
 * build, hz, cpu, gpu }, emit(status) }. tick() is called about once a second; frame(ms) for every presented frame, sample(x) for
 * every frame row's delay (lib/pm-frames.js).
 */
function create(deps) {
  let s = null                 // the running game
  let chain = Promise.resolve()
  const queue = fn => (chain = chain.then(fn, fn).catch(() => {}))
  const load = () => { const v = deps.store.load() || {}; return { games: v.games || {}, dirty: v.dirty || {} } }
  const save = fn => { const st = load(); fn(st); deps.store.save(st); return st }
  const tell = () => deps.emit && deps.emit(status())

  async function on(lever) {
    if (s.on[lever]) return true
    const token = await deps.actions.capture(lever, s.game)
    if (token == null) return false
    save(st => { st.dirty[lever] = token })          // written first: a crash between here and the change restores a no-op
    const ok = await deps.actions.apply(lever, s.game, token)
    if (!ok) { await off(lever, token); return false }
    s.on[lever] = token
    return true
  }
  async function off(lever, token) {
    const t = token != null ? token : (s && s.on[lever]) != null ? s.on[lever] : load().dirty[lever]
    if (t == null) return
    let ok = false
    try { ok = (await deps.actions.restore(lever, t)) !== false } catch { /* tried again by recover() */ }
    if (ok) save(st => { delete st.dirty[lever] })
    if (s) delete s.on[lever]
  }
  async function restoreAll() { for (const lever of Object.keys(load().dirty)) await off(lever); if (s) s.on = {} }

  const record = () => load().games[s.game.id]
  function entry(st) {
    const env = deps.env()
    let g = st.games[s.game.id]
    if (g && g.v !== T.VERSION) {          // an older tuner: what it could not judge is tried again, what it decided stays
      for (const [lever, r] of Object.entries(g.levers)) if (r.verdict !== 'keep' && r.verdict !== 'drop') delete g.levers[lever]
      g.v = T.VERSION; g.driver = env.driver   // the driver text used to come from another source
    }
    // A new graphics driver or Windows build changes what helps: start over. A driver that could not be read proves nothing.
    if (!g || (env.driver && g.driver && g.driver !== env.driver) || g.build !== env.build) g = st.games[s.game.id] = { v: T.VERSION, name: s.game.name, driver: env.driver, build: env.build, levers: {} }
    g.driver = g.driver || env.driver
    g.cpu = env.cpu || g.cpu || null; g.gpu = env.gpu || g.gpu || null
    return g
  }

  function nextLever() {
    const done = record().levers
    return s.levers.find(l => !(done[l] && done[l].verdict)) || null
  }
  const kept = () => Object.entries(record().levers).filter(([, v]) => v.verdict === 'keep').map(([k]) => k)

  async function startBlock() {
    const want = s.pair.order[s.pair.blocks.length]
    if (want) { if (!(await on(s.lever))) return finishLever('unavailable') } else await off(s.lever)
    s.block = { on: want, at: deps.now(), frames: [], lat: [], hot: false }
  }
  function newPair() { const first = deps.rng() < 0.5; s.pair = { order: [first, !first], blocks: [] } }

  async function finishLever(verdict, numbers = {}) {
    const lever = s.lever
    save(st => { const g = entry(st); g.levers[lever] = { ...(g.levers[lever] || {}), ...numbers, verdict, at: deps.now() } })
    if (deps.log && verdict !== 'unavailable') deps.log(s.game.name, lever, { verdict, ...numbers })
    await off(lever)
    if (verdict === 'keep') await on(lever)
    s.lever = null; s.block = null; s.pair = null
    await startLever()
    tell()
  }

  async function startLever() {
    s.lever = nextLever()
    if (!s.lever) { s.phase = 'done'; return }
    s.phase = 'testing'; s.discards = 0
    newPair()
    await startBlock()
  }

  /** This pair says nothing: draw a new one, or give the lever up for now after too many. */
  async function discard(problem) {
    s.discards++
    s.lastProblem = problem
    if (problem === 'not-playing' && s.discards % 4 === 0) s.fps = []        // the usual rate itself may have been a menu
    if (s.discards >= T.MAX_DISCARDS) return finishLever(problem === 'capped' ? 'capped' : 'unclear')
    newPair()
    return startBlock()
  }

  async function endBlock() {
    const b = s.block
    const stats = T.blockStats(b.frames, b.lat)
    const usual = s.fps.length >= 2 ? [...s.fps].sort((x, y) => x - y)[s.fps.length >> 1] : null
    const ctx = { hz: deps.env().hz, usualFps: usual, hot: b.hot }
    const problem = T.blockProblem(stats, ctx)
    if (problem) return discard(problem)
    s.pair.blocks.push({ on: b.on, capped: T.isCapped(stats, ctx), ...stats })
    if (s.pair.blocks.length < 2) return startBlock()
    const onB = s.pair.blocks.find(x => x.on), offB = s.pair.blocks.find(x => !x.on)
    // Before a usual frame rate is known only the two blocks can be compared. Either order counts the same, so the test stays fair.
    if (Math.abs(Math.log(onB.fps / offB.fps)) > Math.log(T.PAIR_SPREAD)) return discard('not-playing')
    s.fps.push(onB.fps, offB.fps); while (s.fps.length > 12) s.fps.shift()      // only accepted pairs teach the usual rate
    const lever = s.lever
    // The first pair of a game run could not be compared with anything. If the next one runs at a clearly different level, the first
    // was the odd one (a loading screen across both blocks). Judged on frame rate level only, never on which setting looked better.
    const level = (onB.fps + offB.fps) / 2
    const dropFirst = s.first != null && Math.abs(Math.log(level / s.first.level)) > Math.log(T.PAIR_SPREAD) && s.first.lever === lever
    s.first = s.first === undefined ? { level, lever } : null
    if (dropFirst) s.fps = [onB.fps, offB.fps]
    const st = save(x => { const g = entry(x); const l = g.levers[lever] || (g.levers[lever] = { pairs: [] }); l.pairs = [...(l.pairs || []).slice(0, dropFirst ? -1 : undefined), T.pairOf(onB, offB)]; if (onB.capped || offB.capped) l.capped = true })
    const pairs = st.games[s.game.id].levers[lever].pairs
    const d = T.decide(pairs)
    if (d.verdict !== 'continue') return finishLever(d.verdict, { avgPct: d.avgPct, lowPct: d.lowPct, latPct: d.latPct })
    newPair()
    await startBlock()
    tell()
  }

  function gameStarted(game) {
    return queue(async () => {
      if (s) { await restoreAll(); s = null }
      if (!game || !game.id) return
      s = { game, at: deps.now(), phase: 'settle', on: {}, levers: T.leversFor(game.id, await deps.actions.available(game)), lever: null, block: null, pair: null, fps: [], discards: 0 }
      save(st => { entry(st) })
      tell()
    })
  }
  function gameEnded() { return queue(async () => { await restoreAll(); s = null; tell() }) }

  const counting = () => !!(s && s.block && deps.now() - s.block.at >= T.warmupOf(s.lever))
  function frame(ms) { if (counting() && s.block.frames.length < 20000) s.block.frames.push(ms) }
  function sample(x) { if (x && x.display > 0 && counting() && s.block.lat.length < 20000) s.block.lat.push(x.display) }

  function tick() {
    return queue(async () => {
      if (!s) return
      const busy = deps.busy()
      if (busy) {
        if (s.phase !== 'paused') { await restoreAll(); s.phase = 'paused'; s.block = null; s.pausedBy = busy; tell() }
        return
      }
      if (s.phase === 'paused') { s.phase = 'settle'; s.at = deps.now() }
      if (s.phase === 'settle') {
        if (deps.now() - s.at < SETTLE_MS) return
        for (const l of kept()) if (s.levers.includes(l)) await on(l)
        await startLever()
        return tell()
      }
      if (s.phase !== 'testing' || !s.block) return
      if (deps.hot()) s.block.hot = true
      if (deps.now() - s.block.at >= T.BLOCK_MS) await endBlock()
    })
  }

  /** After a crash: whatever was still switched on goes back. */
  function recover() { return queue(async () => { if (!s) await restoreAll() }) }
  function stop() { return queue(async () => { await restoreAll(); s = null; tell() }) }

  function status() {
    const st = load()
    const games = Object.entries(st.games).map(([id, g]) => ({ id, name: g.name,
      levers: Object.entries(g.levers).map(([lever, v]) => ({ lever, verdict: v.verdict || null, avgPct: v.avgPct ?? null, lowPct: v.lowPct ?? null, latPct: v.latPct ?? null, capped: !!v.capped, pairs: (v.pairs || []).length })) }))
    return { running: s ? { id: s.game.id, name: s.game.name, phase: s.phase, lever: s.lever, problem: s.lastProblem || null, pausedBy: s.phase === 'paused' ? s.pausedBy : null } : null, games }
  }
  function forget(id) { save(st => { delete st.games[id] }); return status() }

  return { gameStarted, gameEnded, frame, sample, tick, recover, stop, status, forget, idle: () => chain }
}

module.exports = { create, SETTLE_MS }
