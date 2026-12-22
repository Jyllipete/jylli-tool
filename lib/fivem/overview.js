'use strict'
// The only place that decides what the Overview leads with. Pure. A headline exists only with its evidence; when nothing was
// measured it says so. The thresholds that decide "processor or graphics card" are the recorder's own (lib/session-recorder
// advice), so Replay and this tab can never disagree about the same session.
const { advice } = require('../session-recorder')

const MIN_SECONDS = 120          // a shorter recording is mostly menu and loading
const CRASH_SLACK_MS = 120000    // a dump is written shortly after the last log line
const CRASH_END_MS = 60000       // within this of the last line: the run ended with it

/** Which crash files belong to a run, and whether the run ended with one. */
function ending(run, crashes) {
  if (!run || run.startedAt == null) return { kind: 'unknown', crash: null }
  const end = run.startedAt + (run.endMs || 0)
  const c = (crashes || []).find(x => x.at >= run.startedAt && x.at <= end + CRASH_SLACK_MS)
  if (!c) return { kind: 'no-crash', crash: null }
  return { kind: c.at >= end - CRASH_END_MS ? 'crash-end' : 'crash-during', crash: c }
}

/** The recorded session that overlaps a run the most, or null. */
function sessionFor(run, sessions) {
  if (!run || run.startedAt == null) return null
  const a0 = run.startedAt, a1 = run.startedAt + (run.endMs || 0)
  let best = null, most = 0
  for (const s of sessions || []) {
    const over = Math.min(a1, s.startedAt + (s.durationSec || 0) * 1000) - Math.max(a0, s.startedAt)
    if (over > most) { most = over; best = s }
  }
  return best
}

/** -> { id: 'cpu'|'gpu'|'held'|'even', cpuMs, gpuMs, frameMs, fps, low1, at, seconds } | null when nothing was measured. */
function limit(sessions) {
  const s = (sessions || []).find(x => x.durationSec >= MIN_SECONDS && x.summary && x.summary.avgFps > 0)
  if (!s) return null
  const m = s.summary
  const base = { fps: Math.round(m.avgFps), low1: m.low1Fps > 0 ? Math.round(m.low1Fps) : null, at: s.startedAt, seconds: s.durationSec, sessionId: s.id }
  if (!(m.cpuBusyMs > 0 && m.gpuBusyMs > 0)) return { id: 'unknown', cpuMs: null, gpuMs: null, frameMs: null, ...base }
  const found = advice({ summary: m, series: {}, env: s.env || null }).map(a => a.id)
  const id = found.includes('frame-cpu') ? 'cpu' : found.includes('frame-gpu') ? 'gpu' : found.includes('fps-held') ? 'held' : 'even'
  const r1 = v => Math.round(v * 10) / 10
  return { id, cpuMs: r1(m.cpuBusyMs), gpuMs: r1(m.gpuBusyMs), frameMs: r1(1000 / m.avgFps), ...base }
}

/**
 * i: { installed, running, sessions, run (the newest), ending, gfx: { values, textureLimit }, lower: { cpu: {k:v}, gpu: {k:v} },
 *      tweaks: [row], servers: [], codes: [{ code }], crashes: [] }
 * -> { headline: { id, tone, v }, steps: [{ id, tone, go, v }] }  (steps[0] is the next step)
 */
function build(i) {
  if (!i.installed) return { headline: { id: 'notInstalled', tone: 'idle', v: {} }, steps: [] }
  const run = i.run || null
  const lim = limit(i.sessions)
  const has = id => !!(run && (run.found || []).some(f => f.id === id))
  const steps = []
  const add = (id, tone, go, v = {}) => steps.push({ id, tone, go, v })

  // 1. things that went wrong last time
  const end = i.ending || { kind: 'unknown' }
  if (end.kind === 'crash-end') add('crashed', 'danger', 'repair', { at: end.crash.at })
  if (run && run.rejected) add('rejected', 'warn', 'repair', { reason: run.rejected.reason })
  if (has('gpu-removed')) add('gpuRemoved', 'danger', 'repair')
  if (has('out-of-memory')) add('oom', 'danger', 'graphics')
  if (has('pack-file')) add('packFile', 'warn', 'repair')
  if (run && run.gfx && run.gfx.ignored.length) add('gfxIgnored', 'warn', 'mods', { file: run.gfx.ignored[0] })
  // 2. settings that do not fit the hardware
  const g = i.gfx
  if (g && g.textureLimit != null && g.values.TextureQuality != null && Number(g.values.TextureQuality) > g.textureLimit) add('vram', 'warn', 'graphics')
  // 3. what the measured limit suggests
  const n = o => Object.keys(o || {}).length
  if (lim && lim.id === 'cpu' && n(i.lower && i.lower.cpu)) add('lowerCpu', 'accent', 'graphics', { n: n(i.lower.cpu), preset: 'cpu' })
  if (lim && lim.id === 'gpu' && n(i.lower && i.lower.gpu)) add('lowerGpu', 'accent', 'graphics', { n: n(i.lower.gpu), preset: 'gpu' })
  const prio = (i.tweaks || []).find(t => t.id === 'priority')
  if (prio && prio.applied === false && !prio.blocked) add('priority', 'accent', 'performance', { tweak: 'priority' })
  // 4. setup that unlocks more of the tab
  if (!(i.servers || []).length && (i.codes || []).length) add('addServer', 'info', 'overview', { code: i.codes[0].code, n: i.codes.length })

  let headline
  if (i.running) headline = { id: 'running', tone: 'info', v: {} }
  else if (end.kind === 'crash-end') headline = { id: 'crashed', tone: 'danger', v: { at: end.crash.at } }
  else if (run && run.rejected) headline = { id: 'rejected', tone: 'warn', v: { reason: run.rejected.reason } }
  else if (lim && lim.id !== 'unknown') headline = { id: 'limit_' + lim.id, tone: lim.id === 'even' || lim.id === 'gpu' ? 'ok' : 'warn', v: { cpu: lim.cpuMs, gpu: lim.gpuMs, frame: lim.frameMs, fps: lim.fps, low1: lim.low1, at: lim.at } }
  else if (lim) headline = { id: 'fpsOnly', tone: 'idle', v: { fps: lim.fps, low1: lim.low1, at: lim.at } }
  else if (run) headline = { id: 'noFrames', tone: 'idle', v: { at: run.startedAt } }
  else headline = { id: 'noData', tone: 'idle', v: {} }
  return { headline, limit: lim, steps }
}

module.exports = { MIN_SECONDS, CRASH_SLACK_MS, ending, sessionFor, limit, build }
