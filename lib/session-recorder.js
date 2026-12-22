'use strict'
// Game session recorder: frame times are streamed into 1 s bins plus a frame-time histogram (so memory stays bounded however long
// the game runs), telemetry is sampled once a second, and the finished session is saved to userData/sessions/<id>.json
// (at most 50 sessions or 20 MB). advice() turns a session into rule-based findings, each with the evidence behind it, and
// only from data that was actually recorded.
const FS = require('./frame-stats')
const crypto = require('crypto')

const TELEMETRY_KEYS = ['cpu.load', 'gpu0.load', 'cpu.temp.package', 'gpu0.temp.core', 'gpu0.temp.hotspot', 'gpu0.power', 'gpu0.clock.core', 'ram.load', 'bg.cpu']
const MAX_SESSIONS = 50
const MAX_BYTES = 20 * 1024 * 1024
const MAX_SECONDS = 4 * 3600
const DELAY_KEYS = ['display', 'input', 'click', 'cpuBusy', 'gpuBusy']   // lib/pm-frames.js `sample`
const DELAY_MIN = { display: 120, input: 30, click: 30, cpuBusy: 120, gpuBusy: 120 }   // fewer readings than this say nothing
const ID_RE = /^[0-9a-f]{12}$/

function createRecorder({ now = Date.now } = {}) {
  let cur = null

  function start({ gameId, gameName, env }) {
    cur = {
      v: 1, id: crypto.randomBytes(6).toString('hex'), game: { id: gameId, name: gameName || gameId }, startedAt: now(),
      t: 0,                                    // media time of the frame stream in ms
      bins: [],                                // { frames, sumMs, maxMs, worst: [] } per second
      hist: new Array(FS.EDGES.length + 1).fill(0), frames: 0, sumMs: 0,
      series: Object.fromEntries(TELEMETRY_KEYS.map(k => [k, []])), seconds: 0, modes: {}, delay: {}, env: env || null,
    }
  }

  /** PresentMode column of the frame stream (e.g. "Hardware: Independent Flip", "Composed: Flip"): frames counted per mode, at most 8 kinds. */
  function onPresentMode(mode) {
    if (!cur || typeof mode !== 'string') return
    const k = mode.trim().slice(0, 48); if (!k || /^(na|n\/a)$/i.test(k)) return
    if (cur.modes[k] == null && Object.keys(cur.modes).length >= 8) return
    cur.modes[k] = (cur.modes[k] || 0) + 1
  }

  /** What the PC and the game were like (lib/games/regress.js). It may arrive a moment after the session started. */
  function setEnv(env) { if (cur && env) cur.env = { ...(cur.env || {}), ...env } }

  /** Delay and busy times of one frame row. What was not measured is left out, never counted as 0. */
  function onSample(x) {
    if (!cur || !x || cur.t >= MAX_SECONDS * 1000) return
    for (const k of DELAY_KEYS) if (x[k] > 0) { const d = cur.delay[k] || (cur.delay[k] = { n: 0, sum: 0 }); d.n++; d.sum += x[k] }
  }

  /** { displayMs, inputMs, ... } means, only for what had enough readings. */
  function delayMeans(delay) {
    const out = {}
    for (const k of DELAY_KEYS) if (delay[k] && delay[k].n >= DELAY_MIN[k]) out[k + 'Ms'] = Math.round(delay[k].sum / delay[k].n * 100) / 100
    return out
  }

  function onFrame(ms) {
    if (!cur || !(ms > 0) || ms >= 1000) return
    const sec = Math.floor(cur.t / 1000)
    if (sec >= MAX_SECONDS) return
    while (cur.bins.length <= sec) cur.bins.push({ frames: 0, sumMs: 0, maxMs: 0 })
    const b = cur.bins[sec]
    b.frames++; b.sumMs += ms; if (ms > b.maxMs) b.maxMs = ms
    cur.t += ms; cur.frames++; cur.sumMs += ms; cur.hist[FS.bucket(ms)]++
  }

  /** values: { key: number|null }. Call about once a second. Missing keys stay null, never 0. */
  function onTelemetry(values) {
    if (!cur) return
    for (const k of TELEMETRY_KEYS) { const v = values[k]; cur.series[k].push(typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null) }
    cur.seconds++
  }

  /** Approximate 1 % / 0.1 % lows from the histogram (bucket upper edges), so they need no per-frame storage. */
  function histLows(hist, frames) {
    const edgesUp = [...FS.EDGES, 400]
    const low = frac => {
      let need = Math.max(1, Math.ceil(frames * frac)), sum = 0, n = 0
      for (let i = hist.length - 1; i >= 0 && n < need; i--) { const take = Math.min(hist[i], need - n); const mid = i === 0 ? FS.EDGES[0] / 2 : (edgesUp[i - 1] + edgesUp[i]) / 2; sum += take * mid; n += take }
      return n ? 1000 / (sum / n) : null
    }
    return { low1Fps: low(0.01), low01Fps: low(0.001) }
  }

  function finish() {
    if (!cur) return null
    const c = cur; cur = null
    if (c.frames < 120) return null            // too short to say anything
    const lows = histLows(c.hist, c.frames)
    return {
      v: c.v, id: c.id, game: c.game, startedAt: c.startedAt, endedAt: now(), durationSec: Math.round(c.t / 1000),
      bins: c.bins.map(b => ({ fps: b.frames ? Math.round((1000 / (b.sumMs / b.frames)) * 10) / 10 : null, maxMs: Math.round(b.maxMs * 10) / 10, frames: b.frames })),
      series: c.series, seconds: c.seconds, hist: c.hist, edges: FS.EDGES, ...(Object.keys(c.modes).length ? { presentModes: c.modes } : {}), ...(c.env ? { env: c.env } : {}),
      summary: { frames: c.frames, avgFps: Math.round((1000 / (c.sumMs / c.frames)) * 10) / 10, low1Fps: lows.low1Fps && Math.round(lows.low1Fps * 10) / 10, low01Fps: lows.low01Fps && Math.round(lows.low01Fps * 10) / 10, ...delayMeans(c.delay) },
    }
  }

  return { start, setEnv, onFrame, onSample, onPresentMode, onTelemetry, finish, get active() { return !!cur } }
}

/** A finished recording as the frame-time stats the session card reads ({ mean, p1Low, p01Low, samples } in ms). The live ring only
 *  holds the newest 100 000 frames (minutes, not a whole evening); the recording covers all of it. */
function frameStats(session) {
  const s = session && session.summary
  if (!s || !(s.avgFps > 0 && s.low1Fps > 0 && s.low01Fps > 0)) return null
  const ms = fps => Math.round((1000 / fps) * 100) / 100
  return { mean: ms(s.avgFps), p1Low: ms(s.low1Fps), p01Low: ms(s.low01Fps), samples: s.frames }
}

// ── storage ──────────────────────────────────────────────────────────────────────────
function save(dir, session, fs, path) {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, session.id + '.json'), JSON.stringify(session))
  prune(dir, fs, path)
}
function listFiles(dir, fs, path) {
  try { return fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => { const p = path.join(dir, f); const st = fs.statSync(p); return { f, p, size: st.size, t: st.mtimeMs } }).sort((a, b) => b.t - a.t) } catch { return [] }
}
function prune(dir, fs, path) {
  const files = listFiles(dir, fs, path)          // newest first
  let total = files.reduce((n, x) => n + x.size, 0)
  while (files.length && (files.length > MAX_SESSIONS || total > MAX_BYTES)) {
    const old = files.pop()                        // drop the oldest
    try { fs.unlinkSync(old.p); total -= old.size } catch {}
  }
}
// One list row per file, remembered until the file changes: the tab, Home, Games and Pulse all ask for this list, and a full folder is up to 20 MB of JSON.
const rows = new Map()
function rowOf(x, fs) {
  const hit = rows.get(x.p)
  if (hit && hit.t === x.t && hit.size === x.size) return hit.row
  let row = null
  try {
    const s = JSON.parse(fs.readFileSync(x.p, 'utf8'))
    // a file that is not a whole session is left out (one bad file must not break the list)
    if (s && ID_RE.test(String(s.id)) && s.game && s.summary && Array.isArray(s.bins) && Number.isFinite(s.startedAt)) row = { id: s.id, game: s.game, startedAt: s.startedAt, durationSec: s.durationSec, summary: s.summary, hasTelemetry: s.seconds > 0, ...(s.env ? { env: s.env } : {}) }
  } catch { row = null }
  rows.set(x.p, { t: x.t, size: x.size, row })
  return row
}
function list(dir, fs, path) {
  return listFiles(dir, fs, path).map(x => rowOf(x, fs)).filter(Boolean)
}
/** Deletes one recording. true when it is gone afterwards. */
function remove(dir, id, fs, path) {
  if (!ID_RE.test(String(id))) return false
  const p = path.join(dir, id + '.json')
  try { fs.unlinkSync(p) } catch (e) { if (e.code !== 'ENOENT') return false }
  rows.delete(p)
  return true
}
function load(dir, id, fs, path) {
  if (!ID_RE.test(String(id))) return null
  try { return JSON.parse(fs.readFileSync(path.join(dir, id + '.json'), 'utf8')) } catch { return null }
}

// ── advice ───────────────────────────────────────────────────────────────────────────
const pct = (xs, fn) => { const v = xs.filter(x => x != null); return v.length ? v.filter(fn).length / v.length : null }
const cover = xs => (xs.length ? xs.filter(x => x != null).length / xs.length : 0)

/** Rule-based findings. Each: { id, severity, evidence: {...numbers} }. A rule needs >= 80 % of the session covered by its inputs. */
function advice(s) {
  const out = []
  // older recordings do not have every series: a missing one is empty, never an error
  const ser = k => (s && s.series && Array.isArray(s.series[k]) ? s.series[k] : [])
  const g = ser('gpu0.load'), c = ser('cpu.load'), gt = ser('gpu0.temp.hotspot').some(x => x != null) ? ser('gpu0.temp.hotspot') : ser('gpu0.temp.core')
  const ok = (...series) => series.every(x => cover(x) >= 0.8)
  // Per frame busy times say what set the frame rate; load percentages cannot (one full core of a 16-thread CPU reads as 6 %).
  const sm = (s && s.summary) || {}
  const frameMs = sm.avgFps > 0 ? 1000 / sm.avgFps : 0
  const byFrame = frameMs > 0 && sm.cpuBusyMs > 0 && sm.gpuBusyMs > 0
  if (byFrame) {
    const cpuShare = sm.cpuBusyMs / frameMs, gpuShare = sm.gpuBusyMs / frameMs
    const evidence = { cpu: Math.round(sm.cpuBusyMs * 10) / 10, gpu: Math.round(sm.gpuBusyMs * 10) / 10, frame: Math.round(frameMs * 10) / 10 }
    if (gpuShare >= 0.85) out.push({ id: 'frame-gpu', severity: 'info', evidence })
    else if (cpuShare >= 0.65 && sm.cpuBusyMs >= sm.gpuBusyMs * 1.2) out.push({ id: 'frame-cpu', severity: 'info', evidence })
    // Neither busy and the frame rate steady well under the screen's rate: something is holding it there
    else if (cpuShare < 0.6 && gpuShare < 0.6 && s.env && s.env.hz >= 100 && sm.avgFps < s.env.hz * 0.85 && sm.low1Fps >= sm.avgFps * 0.8) out.push({ id: 'fps-held', severity: 'info', evidence: { fps: Math.round(sm.avgFps), hz: s.env.hz } })
  }
  if (!byFrame && ok(g, c)) {
    const gpuBound = pct(g.map((v, i) => (v != null && c[i] != null ? (v >= 95 && c[i] <= 60 ? 1 : 0) : null)), v => v === 1)
    if (gpuBound != null && gpuBound >= 0.8) out.push({ id: 'gpu-bound', severity: 'info', evidence: { share: Math.round(gpuBound * 100) } })
    const cpuBound = pct(c.map((v, i) => (v != null && g[i] != null ? (v >= 85 && g[i] <= 85 ? 1 : 0) : null)), v => v === 1)
    if (cpuBound != null && cpuBound >= 0.6) out.push({ id: 'cpu-bound', severity: 'info', evidence: { share: Math.round(cpuBound * 100) } })
  }
  if (ok(gt)) {
    const hot = pct(gt, v => v >= 85)
    if (hot != null && hot >= 0.3) out.push({ id: 'gpu-hot', severity: 'warn', evidence: { share: Math.round(hot * 100), maxC: Math.max(...gt.filter(x => x != null)) } })
  }
  // Frames that reached the screen through the desktop compositor instead of straight from the game add a frame or so of delay
  const modes = Object.entries((s && s.presentModes) || {})
  const frames = modes.reduce((n, [, v]) => n + v, 0)
  const composed = modes.reduce((n, [m, v]) => n + (/^composed/i.test(m) ? v : 0), 0)
  if (frames >= 1000 && composed / frames >= 0.25) out.push({ id: 'composed', severity: 'info', evidence: { share: Math.round((composed / frames) * 100) } })
  const { avgFps, low1Fps } = (s && s.summary) || {}
  if (avgFps && low1Fps && low1Fps < avgFps * 0.6) out.push({ id: 'stutter', severity: 'warn', evidence: { avgFps, low1Fps } })
  return out
}

module.exports = { createRecorder, frameStats, save, list, load, remove, prune, advice, TELEMETRY_KEYS, MAX_SESSIONS, MAX_BYTES }
