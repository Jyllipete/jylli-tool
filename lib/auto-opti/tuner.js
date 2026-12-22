'use strict'
// The live tuner's experiment rules (docs/AUTO_OPTI_EVIDENCE.md). Pure: no clock, no PC. A lever is switched on and off in random
// pairs of short blocks while the game is played; it is kept only when the game is measurably faster with it and the order of the
// pairs rules chance out.

const BLOCK_MS = 20000       // one block
const WARMUP_MS = 4000       // ignored at the start of a block: the change is still settling
const LOOKS = [8, 12]        // pairs after which a decision is taken
const ALPHA = 0.005          // per look: at most 1 % chance per lever of keeping something that does nothing
const MIN_AVG = 0.01         // worth keeping: average FPS +1 % ...
const MIN_LOW = 0.02         // ... or the slowest 1 % of frames 2 % quicker
const NOT_WORSE = -0.005     // while the other measure does not get worse
const MIN_FRAMES = 300
const MAX_DISCARDS = 10      // pairs thrown away before a lever is given up for now

/**
 * Levers. `process` ones touch the game itself and are used only where the game is known to have no anti-cheat. Every other game,
 * and every game nobody has checked, is treated as protected: only the PC around it is changed.
 */
const LEVERS = [
  { id: 'powerplan', process: false },
  { id: 'background', process: false },
  { id: 'priority', process: true },
  { id: 'cores', process: true },
]
// Only games with no online play: there is nothing for an anti-cheat to guard. Add a game only with a source (AUTO_OPTI_EVIDENCE.md).
const PROCESS_SAFE = new Set(['cyberpunk'])
const leversFor = (gameId, available) => LEVERS.filter(l => (!l.process || PROCESS_SAFE.has(String(gameId))) && (!available || available.includes(l.id))).map(l => l.id)

/** frame times in ms -> { n, fps, low } where low is the mean of the slowest 1 %. */
function blockStats(frames) {
  const a = (frames || []).filter(v => v > 0 && v < 1000)
  if (!a.length) return { n: 0, fps: 0, low: 0 }
  const total = a.reduce((x, y) => x + y, 0)
  const worst = [...a].sort((x, y) => y - x).slice(0, Math.max(1, Math.round(a.length / 100)))
  return { n: a.length, fps: a.length / total * 1000, low: worst.reduce((x, y) => x + y, 0) / worst.length }
}

/**
 * Why a block says nothing, or null. ctx: { hz, usualFps (median of accepted blocks), hot }.
 * A frame cap hides any gain, so capped blocks are thrown away; menus and loading show as a frame rate far from the usual one.
 */
function blockProblem(s, ctx = {}) {
  if (ctx.hot) return 'hot'
  if (!s || s.n < MIN_FRAMES) return 'few-frames'
  if (ctx.usualFps && (s.fps > ctx.usualFps * 1.35 || s.fps < ctx.usualFps * 0.65)) return 'not-playing'
  const caps = [30, 60, 75, 90, 120, 144, 165, 240, ctx.hz].filter(Boolean)
  // Capped = sitting on a common limit with flat frame times; an uncapped game has a far slower slowest 1 %.
  if (s.low < 1000 / s.fps * 1.2 && caps.some(c => Math.abs(s.fps - c) / c < 0.008)) return 'capped'
  return null
}

const mean = a => a.reduce((x, y) => x + y, 0) / a.length
function studentized(a) {
  const m = mean(a)
  const v = a.reduce((x, y) => x + (y - m) * (y - m), 0) / (a.length - 1)
  return v > 1e-12 ? m / Math.sqrt(v / a.length) : m > 0 ? 1e6 : m < 0 ? -1e6 : 0
}

/**
 * One-sided sign-flip test on both measures at once: how often would random on/off labels look this good? Exact over all 2^n
 * labelings, so no assumption about how frame rates are spread.
 */
function pValue(pairs) {
  const n = pairs.length
  const obs = Math.max(studentized(pairs.map(p => p.avg)), studentized(pairs.map(p => p.low)))
  const a = new Array(n), l = new Array(n)
  let hits = 0
  for (let mask = 0; mask < (1 << n); mask++) {
    for (let i = 0; i < n; i++) { const s = (mask >> i) & 1 ? -1 : 1; a[i] = pairs[i].avg * s; l[i] = pairs[i].low * s }
    if (Math.max(studentized(a), studentized(l)) >= obs - 1e-9) hits++
  }
  return hits / (1 << n)
}

/** One on/off pair as log ratios, positive = better with the lever on. */
const pairOf = (on, off) => ({ avg: Math.log(on.fps / off.fps), low: Math.log(off.low / on.low) })

/** -> { verdict: 'continue'|'keep'|'drop', avgPct, lowPct } */
function decide(pairs) {
  const n = pairs.length
  const avg = n ? mean(pairs.map(p => p.avg)) : 0, low = n ? mean(pairs.map(p => p.low)) : 0
  const out = v => ({ verdict: v, avgPct: Math.round(avg * 1000) / 10, lowPct: Math.round(low * 1000) / 10, pairs: n })
  if (!LOOKS.includes(n)) return out(n > LOOKS[LOOKS.length - 1] ? 'drop' : 'continue')
  const big = (avg >= MIN_AVG && low >= NOT_WORSE) || (low >= MIN_LOW && avg >= NOT_WORSE)
  if (big && pValue(pairs) <= ALPHA) return out('keep')
  if (n === LOOKS[LOOKS.length - 1]) return out('drop')
  // Nowhere near after the first look: stop spending the player's time.
  return out(avg < MIN_AVG / 2 && low < MIN_LOW / 2 ? 'drop' : 'continue')
}

module.exports = { BLOCK_MS, WARMUP_MS, LOOKS, ALPHA, MIN_FRAMES, MAX_DISCARDS, LEVERS, PROCESS_SAFE, leversFor, blockStats, blockProblem, pValue, pairOf, decide }
