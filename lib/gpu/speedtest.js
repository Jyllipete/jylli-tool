'use strict'
// The speed check: load the page draws on its own canvas while the service samples the card, so a change can be compared before and after.
// It is not a game benchmark, its numbers mean nothing against another PC, and it changes nothing. Pure: stop guard, report, comparison.
//   calibrate  CALIBRATE_MS   the page sizes its work to the card (not counted)
//   burst      BURST_S        the first seconds under load: what the card does while still cool
//   hold       HOLD_S         keep it busy until clock and temperature settle
//   measure    3 x REP_S      three repeats at the settled speed -> the figure, and how much this PC varies by itself
const L = require('./limiter')
const bench = require('../auto-opti/bench')

const VERSION = 2            // results of another version are kept, and never compared with these
const T = {
  CALIBRATE_MS: 2500, BURST_S: 5, HOLD_S: 14, REP_S: 6, REPS: 3,
  GRACE_MS: 25000,           // the service stops a test this long after it should have finished
  CORE_STOP_C: 87,           // same ceiling as the power-limit thermal guard (lib/gpu-power-limit.js GUARD_CORE_C)
  HOTSPOT_STOP_C: 100,       // hotspot / junction
  MIN_FRAMES: 8,             // a report needs this many one-second frames
  KEEP: 10,                  // runs kept
}
// The power finder runs the same load several times, so each step is shorter.
const SWEEP = { BURST_S: 2, HOLD_S: 6, REP_S: 5 }
const durationOf = p => T.CALIBRATE_MS + (p.BURST_S + p.HOLD_S + T.REPS * p.REP_S) * 1000
T.DURATION_MS = durationOf(T)
T.MAX_MS = T.DURATION_MS + T.GRACE_MS

// speed: work per second at the settled state. hold: how much of the first seconds' speed is still there (one reading per run, so a wider floor).
const METRICS = [
  { key: 'speed', better: 'up', unit: 'pct', floor: 2 },
  { key: 'hold', better: 'up', unit: 'points', floor: 3, min: 1 },
]

/** Should the running test stop now? frame = latest merged frame. Returns a reason string or null. */
function guard(frame) {
  const f = frame || {}, s = f.smi || {}, se = f.sensor || {}
  const core = s.temp != null ? s.temp : se.tempCore
  if (core != null && core >= T.CORE_STOP_C) return 'hot-core'
  if (se.tempHot != null && se.tempHot >= T.HOTSPOT_STOP_C) return 'hot-spot'
  return null
}

const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
const max = a => (a.length ? Math.max(...a) : null)
const min = a => (a.length ? Math.min(...a) : null)
const r1 = v => (v == null ? null : Math.round(v * 10) / 10)

/** slices: one [iterations, busy milliseconds] pair per second after calibration -> work per second in G/s, null for an empty second. */
function rates(slices) {
  return (Array.isArray(slices) ? slices : []).slice(0, 600).map(p => {
    const it = Array.isArray(p) ? Number(p[0]) : NaN, ms = Array.isArray(p) ? Number(p[1]) : NaN
    return it > 0 && ms > 0 ? it / ms / 1e6 : null
  })
}

/** -> { reps: [3 rates], burst, speed, noise, hold } or null when the run was too short to hold three repeats. */
function score(slices, p = T) {
  const r = rates(slices)
  const need = p.BURST_S + T.REPS * p.REP_S
  if (r.length < need) return null
  const part = a => avg(a.filter(v => v != null))
  const tail = r.slice(-T.REPS * p.REP_S)
  const reps = Array.from({ length: T.REPS }, (_, i) => part(tail.slice(i * p.REP_S, (i + 1) * p.REP_S)))
  if (reps.some(v => v == null)) return null
  const burst = part(r.slice(0, p.BURST_S))
  const mid = [...reps].sort((a, b) => a - b)[1]
  const hold = burst ? r1(mid / burst * 100) : null
  const sum = bench.summarize(reps.map((v, i) => ({ speed: v, hold: i === 0 ? hold : null })), METRICS)
  return { reps: reps.map(r1), burst: r1(burst), speed: sum.m.speed ? sum.m.speed.value : null, noise: sum.m.speed ? sum.m.speed.noise : null, hold, m: sum.m }
}

/**
 * frames: the merged frames recorded while the test ran. client: { slices, renderer } from the page. facts: scan facts.
 * Returns the report (every field is a number or null; null = no sensor said).
 */
function summarize(frames, client = {}, facts = {}, profile = T) {
  const f = (frames || []).filter(Boolean)
  if (f.length < T.MIN_FRAMES) return { ok: false, error: 'too-few-frames', frames: f.length }
  const work = score(client.slices, profile)
  if (!work) return { ok: false, error: 'too-short', frames: f.length }
  const loaded = f.filter(x => { const l = L.rails(x, facts)[0].value; return l != null && l >= L.T.LOADED })
  const smi = k => loaded.map(x => x.smi && x.smi[k]).filter(v => v != null)
  const clocks = smi('clock')
  const clockMax = smi('clockMax')[0] || facts.clockMaxMHz || null
  const power = loaded.map(x => (x.smi && x.smi.power != null ? x.smi.power : x.sensor && x.sensor.power != null ? x.sensor.power : null)).filter(v => v != null)
  const temps = f.map(x => (x.smi && x.smi.temp != null ? x.smi.temp : x.sensor && x.sensor.tempCore != null ? x.sensor.tempCore : null)).filter(v => v != null)
  const hots = f.map(x => x.sensor && x.sensor.tempHot).filter(v => v != null)
  const fans = f.map(x => (x.smi && x.smi.fan != null ? x.smi.fan : x.sensor && x.sensor.fanPct != null ? x.sensor.fanPct : null)).filter(v => v != null)
  const lim = {}
  for (const x of loaded) { const id = L.limiterOf(x, facts).id; lim[id] = (lim[id] || 0) + 1 }
  const lead = Object.entries(lim).sort((a, b) => b[1] - a[1])[0]
  return {
    ok: true, v: VERSION, frames: f.length, loadedFrames: loaded.length,
    speed: work.speed, noise: work.noise, hold: work.hold, burst: work.burst, reps: work.reps, m: work.m,
    clockAvg: r1(avg(clocks)), clockMin: min(clocks), clockMax, powerAvg: r1(avg(power)), powerPeak: r1(max(power)), powerLimit: smi('powerLimit')[0] || facts.powerLimitW || null,
    tempPeak: max(temps), hotspotPeak: max(hots), fanPeak: max(fans),
    // the PCIe link only runs at full width and speed under load, so this is the one moment to read it
    pcieGen: max(smi('genCur')), pcieWidth: max(smi('widthCur')),
    limiter: lead && loaded.length ? { id: lead[0], pct: Math.round(lead[1] / loaded.length * 100) } : null,
    renderer: client.renderer ? String(client.renderer).slice(0, 120) : null,
  }
}

/** Two results can be compared: same test, same card, and both really ran on it. */
const comparable = (a, b) => !!(a && b && a.ok && b.ok && a.v === VERSION && b.v === VERSION && a.gpu === b.gpu && !a.wrongGpu && !b.wrongGpu)

/** { rows: [{key, before, after, change, noise, verdict}], clock, power, temp } or null when the two cannot be compared. */
function compare(now, before) {
  if (!comparable(now, before)) return null
  const d = (a, b) => (a != null && b != null ? r1(a - b) : null)
  return { rows: bench.compare(before, now, METRICS), clock: d(now.clockAvg, before.clockAvg), power: d(now.powerAvg, before.powerAvg), temp: d(now.tempPeak, before.tempPeak), before: before.at || null }
}

/** True when the render ran on a different GPU than the one the tab is about: the integrated one, or a software renderer. */
function wrongRenderer(renderer, gpuName) {
  const r = String(renderer || '').toLowerCase(), g = String(gpuName || '').toLowerCase()
  if (!r) return null
  if (/swiftshader|llvmpipe|software|basic render/.test(r)) return true
  const key = s => (s.match(/(rtx|gtx|rx|arc|iris|uhd|radeon)[^a-z0-9]*([a-z]?\d{3,4}|graphics|xe)?/i) || [''])[0].replace(/[^a-z0-9]/gi, '')
  const a = key(r), b = key(g)
  return a && b ? !(a.includes(b) || b.includes(a)) : null
}

module.exports = { VERSION, T, SWEEP, durationOf, METRICS, guard, rates, score, summarize, comparable, compare, wrongRenderer }
