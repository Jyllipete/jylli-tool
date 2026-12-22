'use strict'
// The live tuner's experiment rules (docs/AUTO_OPTI_EVIDENCE.md). Pure: no clock, no PC. A lever is switched on and off in random
// pairs of short blocks while the game is played; it is kept only when the game is measurably faster, or answers measurably sooner,
// with it and the order of the pairs rules chance out. A game held at a frame cap cannot get faster, so it is judged on delay
// (frame start to screen) and on its slowest frames. docs/TUNER_EVIDENCE.md.

const BLOCK_MS = 20000       // one block
const WARMUP_MS = 4000       // ignored at the start of a block: the change is still settling
const LOOKS = [8, 12]        // pairs after which a decision is taken
const ALPHA = 0.005          // per look: at most 1 % chance per lever of keeping something that does nothing
const MIN_AVG = 0.01         // worth keeping: average FPS +1 % ...
const MIN_LOW = 0.02         // ... or the slowest 1 % of frames 2 % quicker
const NOT_WORSE = -0.005     // while the other measure does not get worse
const MIN_FRAMES = 300
const PAIR_SPREAD = 1.35     // two blocks of a pair further apart than this were not the same kind of play (loading, a menu)
const MAX_DISCARDS = 10      // pairs thrown away before a lever is given up for now
const MIN_LAT = 200          // delay readings a block needs before its delay counts
const MIN_LAT_GAIN = 0.03    // worth keeping on delay alone: 3 % sooner on screen ...
const LAT_PATH_AVG = -0.01   // ... with the frame rate at most this much lower
const LAT_PATH_LOW = -0.03   // ... and the slowest frames at most this much slower (tighter limits drown in their own noise)
const LAT_NOT_WORSE = -0.02  // a frame-rate gain is not bought with more delay than this
const VERSION = 2            // saved results from an older tuner are re-checked where it could not judge

/**
 * Levers. `process` ones touch the game itself and are used only where the game is known to have no anti-cheat. Every other game,
 * and every game nobody has checked, is treated as protected: only the PC around it is changed.
 */
const LEVERS = [
  { id: 'powerplan', process: false },
  { id: 'background', process: false },
  { id: 'bgcores', process: false },
  { id: 'search', process: false, warmupMs: 10000 },   // starting the service again costs a moment of its own
  { id: 'gpupower', process: false },
  { id: 'priority', process: true },
  { id: 'cores', process: true },
]
// Only games with no online play: there is nothing for an anti-cheat to guard. Add a game only with a source (AUTO_OPTI_EVIDENCE.md).
const PROCESS_SAFE = new Set(['cyberpunk'])
const leversFor = (gameId, available) => LEVERS.filter(l => (!l.process || PROCESS_SAFE.has(String(gameId))) && (!available || available.includes(l.id))).map(l => l.id)

const warmupOf = lever => (LEVERS.find(l => l.id === lever) || {}).warmupMs || WARMUP_MS

/** frame times and delays in ms -> { n, fps, low, lat, latN }: low is the mean of the slowest 1 %, lat the median delay. */
function blockStats(frames, delays) {
  const a = (frames || []).filter(v => v > 0 && v < 1000)
  const d = (delays || []).filter(v => v > 0 && v < 1000).sort((x, y) => x - y)
  const delay = { lat: d.length ? d[d.length >> 1] : 0, latN: d.length }
  if (!a.length) return { n: 0, fps: 0, low: 0, ...delay }
  const total = a.reduce((x, y) => x + y, 0)
  const worst = [...a].sort((x, y) => y - x).slice(0, Math.max(1, Math.round(a.length / 100)))
  return { n: a.length, fps: a.length / total * 1000, low: worst.reduce((x, y) => x + y, 0) / worst.length, ...delay }
}

/** Sitting on a common frame limit with flat frame times; an uncapped game has a far slower slowest 1 %. */
function isCapped(s, ctx = {}) {
  const caps = [30, 60, 75, 90, 120, 144, 165, 240, ctx.hz].filter(Boolean)
  return !!(s && s.fps) && s.low < 1000 / s.fps * 1.2 && caps.some(c => Math.abs(s.fps - c) / c < 0.008)
}

/**
 * Why a block says nothing, or null. ctx: { hz, usualFps (median of accepted blocks), hot }.
 * A frame cap hides any frame-rate gain, so a capped block counts only when its delay was measured; menus and loading show as a
 * frame rate far from the usual one.
 */
function blockProblem(s, ctx = {}) {
  if (ctx.hot) return 'hot'
  if (!s || s.n < MIN_FRAMES) return 'few-frames'
  if (ctx.usualFps && (s.fps > ctx.usualFps * 1.35 || s.fps < ctx.usualFps * 0.65)) return 'not-playing'
  if (isCapped(s, ctx) && !(s.latN >= MIN_LAT)) return 'capped'
  return null
}

const mean = a => a.reduce((x, y) => x + y, 0) / a.length
function studentized(a) {
  const m = mean(a)
  const v = a.reduce((x, y) => x + (y - m) * (y - m), 0) / (a.length - 1)
  return v > 1e-12 ? m / Math.sqrt(v / a.length) : m > 0 ? 1e6 : m < 0 ? -1e6 : 0
}

/**
 * One-sided sign-flip test on all measures at once: how often would random on/off labels look this good? Exact over all 2^n
 * labelings, so no assumption about how frame rates are spread. Taking the best measure is paid for by taking the best measure
 * of every labeling too.
 */
function pValue(pairs) {
  const n = pairs.length
  const keys = ['avg', 'low', ...(pairs.every(p => typeof p.lat === 'number') ? ['lat'] : [])]
  const obs = Math.max(...keys.map(k => studentized(pairs.map(p => p[k]))))
  const signed = keys.map(() => new Array(n))
  let hits = 0
  for (let mask = 0; mask < (1 << n); mask++) {
    for (let i = 0; i < n; i++) { const s = (mask >> i) & 1 ? -1 : 1; for (let k = 0; k < keys.length; k++) signed[k][i] = pairs[i][keys[k]] * s }
    let best = -Infinity
    for (const a of signed) { const t = studentized(a); if (t > best) best = t }
    if (best >= obs - 1e-9) hits++
  }
  return hits / (1 << n)
}

/** One on/off pair as log ratios, positive = better with the lever on. lat is null when either block's delay was not measured. */
const pairOf = (on, off) => ({
  // At the frame cap on both sides the average cannot move, so it says nothing either way.
  avg: on.capped && off.capped ? 0 : Math.log(on.fps / off.fps),
  low: Math.log(off.low / on.low),
  lat: on.latN >= MIN_LAT && off.latN >= MIN_LAT ? Math.log(off.lat / on.lat) : null,
})

/** -> { verdict: 'continue'|'keep'|'drop', avgPct, lowPct, latPct } */
function decide(pairs) {
  const n = pairs.length
  const avg = n ? mean(pairs.map(p => p.avg)) : 0, low = n ? mean(pairs.map(p => p.low)) : 0
  const lat = n && pairs.every(p => typeof p.lat === 'number') ? mean(pairs.map(p => p.lat)) : null
  const pct = v => Math.round(v * 1000) / 10
  const out = v => ({ verdict: v, avgPct: pct(avg), lowPct: pct(low), latPct: lat == null ? null : pct(lat), pairs: n })
  if (!LOOKS.includes(n)) return out(n > LOOKS[LOOKS.length - 1] ? 'drop' : 'continue')
  const faster = (lat == null || lat >= LAT_NOT_WORSE) && ((avg >= MIN_AVG && low >= NOT_WORSE) || (low >= MIN_LOW && avg >= NOT_WORSE))
  const sooner = lat != null && lat >= MIN_LAT_GAIN && avg >= LAT_PATH_AVG && low >= LAT_PATH_LOW
  if ((faster || sooner) && pValue(pairs) <= ALPHA) return out('keep')
  if (n === LOOKS[LOOKS.length - 1]) return out('drop')
  // Nowhere near after the first look: stop spending the player's time.
  return out(avg < MIN_AVG / 2 && low < MIN_LOW / 2 && (lat == null || lat < MIN_LAT_GAIN / 2) ? 'drop' : 'continue')
}

module.exports = { BLOCK_MS, WARMUP_MS, LOOKS, ALPHA, MIN_FRAMES, PAIR_SPREAD, MIN_LAT, MAX_DISCARDS, VERSION, LEVERS, PROCESS_SAFE, leversFor, warmupOf, blockStats, isCapped, blockProblem, pValue, pairOf, decide }
