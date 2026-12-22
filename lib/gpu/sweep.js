'use strict'
// Power finder: the same short speed test at several power limits from the driver's minimum up to the card's default, to find the lowest limit
// that costs no measurable speed. It never goes above the default, journals nothing (every limit is temporary) and always puts back the limit
// it found: its own crash marker is written before the first change and removed only once the old limit is confirmed back.
// Pure analyze() + a small state machine; index.js drives the tests.
//   deps: { power: { get()->{supported,current,default,min,max,uuid,needsAdmin}, trial(watts), put(uuid, watts) }, marker: { read(), write(o), clear() },
//           now?(), emit?(channel, payload) }

const STEPS = 5            // limits between the minimum and the default, both ends included
const MIN_RANGE_W = 15     // a smaller range has nothing to find
const FLOOR_PCT = 2        // speed differences under this are noise
const DRIFT_PCT = 4        // the default measured twice must agree this well
const HELD_SHARE = 0.92    // the card reached its default limit in this test

const mean = a => a.reduce((x, y) => x + y, 0) / a.length
const r1 = v => Math.round(v * 10) / 10

/** Default first, then downwards, then the default again to catch drift. */
function plan(min, def) {
  const list = []
  for (let k = STEPS - 1; k >= 0; k--) { const w = Math.round(min + (def - min) * k / (STEPS - 1)); if (!list.includes(w)) list.push(w) }
  return [...list, def]
}

/**
 * points: [{ watts, speed, noise, powerAvg, tempPeak, limiter }] in plan order.
 * -> { verdict: 'save'|'keep-default'|'not-reached'|'drift', default, points, watts?, speedPct?, savedW?, tempDiff?, noise }
 */
function analyze(points, def) {
  const p = (points || []).filter(x => x && x.speed > 0)
  const first = p[0], last = p[p.length - 1]
  const out = { verdict: 'drift', default: def, points: p.map(x => ({ watts: x.watts, speed: x.speed, noise: x.noise, powerAvg: x.powerAvg, tempPeak: x.tempPeak })), noise: null }
  if (p.length < 3 || first.watts !== def || last.watts !== def) return out
  const drift = Math.abs(last.speed - first.speed) / first.speed * 100
  out.noise = r1(Math.max(FLOOR_PCT, first.noise || 0, last.noise || 0, drift))
  if (drift > DRIFT_PCT) return out
  // If this test never drew the default, lower limits cost nothing here and could still cost a lot in a game.
  const held = (first.limiter && first.limiter.id === 'power') || (first.powerAvg != null && first.powerAvg >= def * HELD_SHARE)
  if (!held) return { ...out, verdict: 'not-reached' }
  const ref = mean([first.speed, last.speed])
  let best = null
  for (const x of p.slice(1, -1).sort((a, b) => b.watts - a.watts)) {
    if ((ref - x.speed) / ref * 100 > Math.max(out.noise, x.noise || 0)) break
    best = x
  }
  if (!best) return { ...out, verdict: 'keep-default' }
  const base = v => (first[v] != null && best[v] != null ? Math.round(first[v] - best[v]) : null)
  return { ...out, verdict: 'save', watts: best.watts, speedPct: r1((best.speed - ref) / ref * 100), savedW: base('powerAvg'), tempDiff: base('tempPeak') }
}

function create(deps) {
  const now = deps.now || Date.now
  const emit = (ch, p) => { try { deps.emit && deps.emit(ch, p) } catch { /* events are best effort */ } }
  let run = null, chain = Promise.resolve()
  // one power write at a time: an abort that arrives during a step waits for it, then restores
  const serial = fn => { const next = chain.then(fn, fn); chain = next.catch(() => {}); return next }

  async function restore() {
    const m = await deps.marker.read()
    if (!m) return { ok: true }
    const r = await deps.power.put(m.uuid, m.original)
    if (r.ok) await deps.marker.clear()
    return r
  }

  const finish = async (reason) => {
    run = null
    const r = await restore()
    if (!r.ok) emit('gpu2-sweep', { phase: 'restore-failed', reason: r.reason })
    return { ok: r.ok, restored: r.ok, reason }
  }

  const start = () => serial(async () => {
    if (run) return { ok: false, error: 'busy' }
    const info = await deps.power.get()
    if (!info || !info.supported) return { ok: false, error: 'unsupported' }
    if (info.needsAdmin) return { ok: false, error: 'needs-admin' }
    if (info.current == null || info.default == null || info.min == null || info.default - info.min < MIN_RANGE_W) return { ok: false, error: 'no-range' }
    const left = await restore()          // a marker left over from an earlier run is settled first
    if (!left.ok) return { ok: false, error: 'restore-failed' }
    const steps = plan(info.min, info.default)
    await deps.marker.write({ uuid: info.uuid, original: info.current, at: now() })
    const w = await deps.power.trial(steps[0])
    if (!w.ok) { await restore(); return { ok: false, error: w.reason || 'write-failed' } }
    run = { steps, index: 0, points: [], default: info.default, original: info.current }
    return { ok: true, done: false, index: 0, total: steps.length, watts: steps[0], steps, original: info.current, default: info.default }
  })

  const point = report => serial(async () => {
    if (!run) return { ok: false, error: 'not-running' }
    run.points.push({ watts: run.steps[run.index], speed: report.speed, noise: report.noise, powerAvg: report.powerAvg, tempPeak: report.tempPeak, limiter: report.limiter })
    run.index++
    if (run.index < run.steps.length) {
      const watts = run.steps[run.index]
      const w = await deps.power.trial(watts)
      if (!w.ok) { await finish('write-failed'); return { ok: false, error: w.reason || 'write-failed' } }
      return { ok: true, done: false, index: run.index, total: run.steps.length, watts, points: run.points.slice() }
    }
    const result = { ...analyze(run.points, run.default), original: run.original }
    const end = await finish('done')
    return { ok: true, done: true, restored: end.restored, result }
  })

  const abort = reason => serial(async () => {
    if (!run) return { ok: false }
    const end = await finish(reason)
    emit('gpu2-sweep', { phase: 'abort', reason, restored: end.restored })
    return end
  })

  /** At startup: a marker means the app ended mid-run, whatever the "keep my power limit" setting says. */
  const recover = () => serial(async () => {
    if (run || !(await deps.marker.read())) return { recovered: false }
    const r = await restore()
    return { recovered: r.ok }
  })

  return { start, point, abort, recover, active: () => !!run }
}

module.exports = { create, plan, analyze, STEPS, MIN_RANGE_W, FLOOR_PCT, DRIFT_PCT, HELD_SHARE }
