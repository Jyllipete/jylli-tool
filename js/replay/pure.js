'use strict'
// Gaming > Replay: pure rules (hero totals, comparison with the previous session of the same game, chart scales). UMD, unit-tested.
;(function (root) {
  // key, label key, unit, line dash (so lines differ by more than colour), colour token, fixed top of its scale (null = its own maximum)
  const SERIES = [
    { key: 'gpu0.load', label: 'sensorKey_gpu0.load', unit: '%', dash: [7, 4], color: '--c-info', top: 100 },
    { key: 'cpu.load', label: 'sensorKey_cpu.load', unit: '%', dash: [2, 3], color: '--c-success', top: 100 },
    { key: 'gpu0.temp.core', label: 'sensorKey_gpu0.temp.core', unit: '°C', dash: [10, 3, 2, 3], color: '--c-danger', top: 100 },
    { key: 'gpu0.power', label: 'sensorKey_gpu0.power', unit: 'W', dash: [14, 5], color: '--c-warning', top: null },
  ]
  const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const gameOf = s => (s && s.game && (s.game.name || s.game.id)) || ''

  /** Totals for the stage from the session list. */
  function summary(list) {
    const n = list.length
    const sec = list.reduce((a, s) => a + (Number(s.durationSec) || 0), 0)
    const games = new Set(list.map(s => s.game && s.game.name).filter(Boolean)).size
    const best = list.reduce((m, s) => Math.max(m, Number(s.summary && s.summary.avgFps) || 0), 0)
    return { n, minutes: Math.round(sec / 60), games, bestAvg: best || null }
  }

  const sameGame = (a, b) => { const x = a && a.game, y = b && b.game; return !!x && !!y && ((x.id && x.id === y.id) || (!!x.name && x.name === y.name)) }

  /** { now, before } -> { diff, pct } or null when either was not measured. */
  const delta = (now, before) => (num(now) == null || num(before) == null || before <= 0 ? null : { now, before, diff: Math.round((now - before) * 10) / 10, pct: Math.round((now - before) / before * 100) })

  // the same things lib/games/regress.js watches; a value one side could not read proves no change
  const ENV_KEYS = ['driver', 'build', 'gameVersion', 'res', 'hz', 'tweaks']
  /** What differs between two sessions' surroundings, or null when either did not record them. */
  function envChanges(a, b) {
    if (!a || !b) return null
    return ENV_KEYS.filter(k => a[k] != null && b[k] != null && a[k] !== b[k]).map(key => ({ key, from: b[key], to: a[key] }))
  }

  /** This session against the newest earlier recording of the same game. -> { prev, avg, low1, delay } or null. delay is in ms, lower is better. */
  function compare(current, list) {
    if (!current) return null
    const prev = (list || []).filter(s => s.id !== current.id && sameGame(s, current) && s.startedAt < current.startedAt).sort((a, b) => b.startedAt - a.startedAt)[0]
    if (!prev) return null
    const a = current.summary || {}, b = prev.summary || {}
    const avg = delta(a.avgFps, b.avgFps), low1 = delta(a.low1Fps, b.low1Fps), delay = delta(a.displayMs, b.displayMs)
    return avg || low1 || delay ? { prev, avg, low1, delay, changes: envChanges(current.env, prev.env) } : null
  }
  /** A change within this many percent is read as "about the same": two runs of one game differ this much on their own. */
  const NOISE_PCT = 3
  const direction = d => (!d || Math.abs(d.pct) < NOISE_PCT ? 'same' : d.diff > 0 ? 'up' : 'down')

  /** A round top for the frame-rate axis and the gridline values under it. */
  function fpsScale(maxValue) {
    const max = Math.max(60, num(maxValue) || 0) * 1.05
    const step = [15, 30, 60, 100, 120, 200].find(s => max / s <= 5) || 250
    const top = Math.ceil(max / step) * step
    const ticks = []
    for (let v = 0; v <= top; v += step) ticks.push(v)
    return { top, ticks }
  }

  /** Round time marks (seconds) for a session of `sec` seconds, at most `max` of them. */
  function timeTicks(sec, max = 6) {
    const total = Math.max(1, Math.floor(sec))
    const step = [10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600].find(s => total / s <= max) || 7200
    const out = []
    for (let t = 0; t <= total; t += step) out.push(t)
    return out
  }
  const clock = s => { const t = Math.max(0, Math.round(s)), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), x = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}` }

  const recorded = (s, key) => !!(s && s.series && Array.isArray(s.series[key]) && s.series[key].some(v => v != null))
  const valueAt = (s, key, t) => { const a = s && s.series && s.series[key]; return a && t >= 0 && t < a.length ? a[t] : null }
  const topOf = (s, def) => (def.top != null ? def.top : Math.max(1, ...((s.series && s.series[def.key]) || []).filter(v => v != null)))
  /** Minutes below 90, then hours with one decimal. -> { n, unit: 'min' | 'h' } */
  const duration = minutes => (minutes >= 90 ? { n: (minutes / 60).toFixed(1), unit: 'h' } : { n: Math.round(minutes), unit: 'min' })

  const api = { SERIES, NOISE_PCT, gameOf, summary, compare, envChanges, direction, delta, fpsScale, timeTicks, clock, recorded, valueAt, topOf, duration }
  root.JylliReplayPure = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
