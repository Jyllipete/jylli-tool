// PresentMon frame store: a fixed ring of frame times (ms) + a small tail of raw rows. O(1) per frame, ~400 KB for 100k frames.
// Replaces keeping every CSV line in memory (and splicing the oldest one out on each frame).
//
// PresentMon's default metrics write one row per DISPLAYED frame, so a present that the driver turned into several frames (frame
// generation) appears more than once. Frame times count each present once, as the old 1.x output did; every row still gives its
// delay numbers through `sample`. docs/TUNER_EVIDENCE.md.
'use strict'
const FRAME_CAP = 100000
const TAIL_CAP = 400
const SWAP_WINDOW = 200     // presents after which older counts weigh half as much
const SWAP_TAKEOVER = 1.5   // how much busier another surface must be before it counts as the game

/** A CSV cell as a number, or null for "NA", empty or a missing column. */
const num = v => { if (v === undefined) return null; const x = parseFloat(v); return Number.isFinite(x) ? x : null }
const within = v => (v != null && v > 0 && v < 1000 ? v : null)

function createFrames({ cap = FRAME_CAP, tailCap = TAIL_CAP } = {}) {
  let ring = new Float32Array(cap), head = 0, count = 0
  let header = null, msIdx = -1, modeIdx = -1, lastMode = null, col = {}, lastPresent = null, sample = null
  let tail = [], tailAt = 0
  const modes = Object.create(null)
  let swaps = new Map(), mainSwap = null, seen = 0

  /** A game can draw through more than one surface at once (an overlay, a second window). Adding them up would inflate FPS. */
  function isMain(swap) {
    swaps.set(swap, (swaps.get(swap) || 0) + 1)
    if (mainSwap === null || swaps.get(swap) > (swaps.get(mainSwap) || 0) * SWAP_TAKEOVER) mainSwap = swap
    if (++seen >= SWAP_WINDOW) { seen = 0; for (const [k, n] of swaps) { if (n < 2 && k !== mainSwap) swaps.delete(k); else swaps.set(k, n / 2) } }
    return swap === mainSwap
  }

  function reset() { head = 0; count = 0; header = null; msIdx = -1; modeIdx = -1; col = {}; lastPresent = null; sample = null; swaps = new Map(); mainSwap = null; seen = 0; tail = []; tailAt = 0; for (const k of Object.keys(modes)) delete modes[k] }

  function readHeader(t) {
    header = t
    const cols = t.split(',').map(h => h.trim())
    const at = name => cols.indexOf(name)
    msIdx = cols.findIndex(h => /MsBetweenPresents|msFrameTime|msBetweenPresents/i.test(h))
    modeIdx = cols.findIndex(h => /^PresentMode$/i.test(h))
    col = {
      swap: at('SwapChainAddress'), time: at('TimeInMs'), cpuStart: at('CPUStartTimeInMs'), shown: at('MsUntilDisplayed'),
      cpuBusy: at('MsCPUBusy'), gpuBusy: at('MsGPUBusy'), input: at('MsAllInputToPhotonLatency'), click: at('MsClickToPhotonLatency'),
    }
  }

  /** What one row says about delay and busy time. A value PresentMon did not measure is null. */
  function sampleOf(c) {
    if (col.cpuBusy < 0 && col.input < 0) return null
    const time = num(c[col.time]), start = num(c[col.cpuStart]), shown = num(c[col.shown])
    return {
      // start of the CPU's work on the frame until it is on screen (PresentMon calls this display latency)
      display: time != null && start != null && shown != null && shown > 0 ? within(shown + time - start) : null,
      input: within(num(c[col.input])), click: within(num(c[col.click])),
      cpuBusy: within(num(c[col.cpuBusy])), gpuBusy: within(num(c[col.gpuBusy])),
    }
  }

  /** One stdout line. Returns the frame time in ms (> 0) for a new presented frame, else 0. `sample` then describes the line. */
  function pushLine(line) {
    sample = null
    const t = String(line).trim()
    if (!t) return 0
    if (!header) { readHeader(t); return 0 }
    const cols = t.split(',')
    sample = sampleOf(cols)
    if (col.time >= 0 && col.swap >= 0) {            // another displayed frame of the present already counted
      const present = cols[col.swap] + '|' + cols[col.time]
      if (present === lastPresent) { if (cols[col.swap] !== mainSwap) sample = null; return 0 }
      lastPresent = present
    }
    if (col.swap >= 0 && !isMain(cols[col.swap])) { sample = null; return 0 }
    if (tail.length < tailCap) tail.push(t); else { tail[tailAt] = t; tailAt = (tailAt + 1) % tailCap }
    if (msIdx < 0) return 0
    const v = parseFloat(cols[msIdx])
    if (!(v > 0)) return 0
    ring[head] = v; head = (head + 1) % cap; if (count < cap) count++
    lastMode = modeIdx >= 0 ? cols[modeIdx] : null
    if (modeIdx >= 0 && cols[modeIdx]) { const m = cols[modeIdx].trim(); modes[m] = (modes[m] || 0) + 1 }
    return v
  }

  /** Same numbers as parsePresentMonCsvFromBuffer: frames in (0, 1000) ms, null under 10 frames. */
  function stats() {
    const xs = []
    for (let i = 0; i < count; i++) { const v = ring[(head - count + i + cap) % cap]; if (v > 0 && v < 1000) xs.push(v) }
    if (xs.length < 10) return null
    xs.sort((a, b) => a - b)
    const n = xs.length
    const avg = a => a.reduce((s, v) => s + v, 0) / a.length
    const r = v => Math.round(v * 100) / 100
    return { mean: r(avg(xs)), p1Low: r(avg(xs.slice(Math.floor(n * 0.99)))), p01Low: r(avg(xs.slice(Math.floor(n * 0.999)))), samples: n }
  }

  /** Header + the newest rows in arrival order (what the old buffer's tail slice gave the latency visualizer and ARIA). */
  function tailRows(n = tailCap) {
    const ordered = tail.length < tailCap ? tail.slice() : tail.slice(tailAt).concat(tail.slice(0, tailAt))
    return header ? [header].concat(ordered.slice(-n)) : []
  }

  return { pushLine, stats, tailRows, reset, get size() { return count }, get header() { return header }, get msIdx() { return msIdx }, get modeIdx() { return modeIdx }, get lastMode() { return lastMode }, get sample() { return sample }, modes: () => ({ ...modes }) }
}

module.exports = { createFrames, FRAME_CAP, TAIL_CAP }
