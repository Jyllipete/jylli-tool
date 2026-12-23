'use strict'
// Home page helpers that need no DOM: score line geometry, number words, move copy keys. UMD; unit-tested in test/home-ui.test.js.
;(function (root) {
  const DAY = 86400000
  const num = n => typeof n === 'number' && Number.isFinite(n)

  /**
   * The score line: the recorded daily scores as steps (a reading holds until the next one), with one mark per day something was changed.
   * history: [{ ts, score }], changes: [{ ts, n }] -> null when there is no reading, else
   * { path, area, points: [{ x, y, ts, score, changes }], marks: [{ x, ts, n }], from, to, lo, hi } in a w x h box. The scale is padded, never stretched flat.
   */
  function scoreLine(history, changes, now, w, h) {
    const list = (history || []).filter(e => e && num(e.ts) && num(e.score)).sort((a, b) => a.ts - b.ts)
    if (!list.length) return null
    const to = Math.max(num(now) ? now : 0, list[list.length - 1].ts)
    const from = Math.min(list[0].ts, to - 14 * DAY)
    const scores = list.map(e => e.score)
    let lo = Math.max(0, Math.floor((Math.min(...scores) - 6) / 10) * 10), hi = Math.min(100, Math.ceil((Math.max(...scores) + 6) / 10) * 10)
    if (hi - lo < 20) { lo = Math.max(0, hi - 20); hi = Math.min(100, lo + 20) }
    const r1 = v => Math.round(v * 10) / 10
    const x = t => r1(((t - from) / (to - from)) * w), y = v => r1(h - ((v - lo) / (hi - lo)) * h)
    const byDay = new Map((changes || []).filter(c => c && num(c.ts)).map(c => [Math.floor(c.ts / DAY), c.n]))
    const points = list.map(e => ({ x: x(e.ts), y: y(e.score), ts: e.ts, score: e.score, changes: byDay.get(Math.floor(e.ts / DAY)) || 0 }))
    let path = 'M ' + points[0].x + ' ' + points[0].y
    for (let i = 1; i < points.length; i++) path += ' H ' + points[i].x + ' V ' + points[i].y
    path += ' H ' + x(to)
    const area = path + ' V ' + h + ' H ' + points[0].x + ' Z'
    const marks = (changes || []).filter(c => c && num(c.ts) && c.ts >= from && c.ts <= to).map(c => ({ x: x(c.ts), ts: c.ts, n: c.n }))
    return { path, area, points, marks, from, to, lo, hi }
  }

  /** Minutes -> { h, m } for "2 h 10 min". */
  const duration = min => (num(min) && min >= 0 ? { h: Math.floor(min / 60), m: Math.round(min % 60) } : null)

  /** Bytes -> { n: '2.4', u: 'GB' } (binary units, one decimal under 10). */
  function bytes(v) {
    if (!num(v) || v < 0) return null
    const u = ['B', 'KB', 'MB', 'GB', 'TB']
    let i = 0, x = v
    while (x >= 1024 && i < u.length - 1) { x /= 1024; i++ }
    return { n: x >= 100 || i === 0 ? String(Math.round(x)) : x.toFixed(x >= 10 ? 0 : 1), u: u[i] }
  }

  /** Milliseconds -> seconds with one decimal ('9.2'). */
  const seconds = ms => (num(ms) ? (Math.abs(ms) / 1000).toFixed(1) : null)

  /** Age in words keys: { key: 'agoNow'|'agoMin'|'agoHour'|'agoDay', n }. */
  function ago(ts, now) {
    if (!num(ts)) return null
    const d = Math.max(0, (num(now) ? now : Date.now()) - ts)
    if (d < 90e3) return { key: 'agoNow', n: 0 }
    if (d < 3600e3) return { key: 'agoMin', n: Math.round(d / 60e3) }
    if (d < DAY) return { key: 'agoHour', n: Math.round(d / 3600e3) }
    return { key: 'agoDay', n: Math.round(d / DAY) }
  }

  /** Which LANG group and keys a move's text comes from. Concierge moves keep their own group; AI moves carry their text. */
  function moveCopy(m) {
    if (!m) return null
    if (m.kind === 'concierge') return { group: 'concierge', titleKey: m.titleKey, whyKey: m.whyKey }
    return { group: 'home2', titleKey: 'm_' + m.titleKey, whyKey: 'm_' + m.whyKey }
  }

  /** Vars for a move's copy: byte counts are formatted, never shown raw. */
  function moveVars(m) {
    const v = { ...(m && m.vars) }
    if (num(v.bytes)) { const b = bytes(v.bytes); v.size = b ? b.n + ' ' + b.u : '' }
    return v
  }

  /** Tone of a 0..100 value for bars and chips (same boundaries as the index). */
  const tone = p => (!num(p) ? 'idle' : p >= 80 ? 'ok' : p >= 55 ? 'warn' : 'danger')

  /** Sparkline path for a series of 0..100 values (null = gap): 'M x y L x y M ...' in a w x h box. */
  function spark(values, w, h) {
    const vs = values || []
    if (vs.length < 2) return ''
    const step = w / (vs.length - 1)
    let d = '', pen = false
    vs.forEach((v, i) => {
      if (!num(v)) { pen = false; return }
      const x = Math.round(i * step * 10) / 10, y = Math.round((h - (Math.max(0, Math.min(100, v)) / 100) * h) * 10) / 10
      d += (pen ? ' L ' : (d ? ' M ' : 'M ')) + x + ' ' + y
      pen = true
    })
    return d
  }

  const api = { scoreLine, duration, bytes, seconds, ago, moveCopy, moveVars, tone, spark }
  root.JylliHomePure = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
