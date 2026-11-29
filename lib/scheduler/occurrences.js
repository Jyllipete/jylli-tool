'use strict'
// When a schedule fires, as plain local-time math (UMD: the page uses it for the week ribbon and previews). Windows' own NextRunTime stays the truth
// for the next run; these fill in the runs after it. Event schedules (startup / sign-in) have no clock time.
;(function (root) {
  const DAY = 86400000
  const isTimed = w => !!w && (w.kind === 'hourly' || w.kind === 'daily' || w.kind === 'weekly')
  const parseTime = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m ? { h: Number(m[1]), m: Number(m[2]) } : { h: 3, m: 0 } }
  const at = (date, h, m) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, m, 0, 0).getTime()
  const addDays = (date, n) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + n)
  // Calendar day number, free of daylight-saving jumps.
  const dayNo = date => Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY)
  /** The week a date belongs to (weeks start on Sunday, as in Task Scheduler). Day 0 of the epoch was a Thursday. */
  const weekNo = date => Math.floor((dayNo(date) + 4) / 7)

  /**
   * The next `n` run times (ms) strictly after `from`.
   * anchor: the trigger's start (ms). Needed for "every 2 / 4 weeks" and for hourly alignment; without it the schedule starts at `from`.
   */
  function after(when, from, n = 1, anchor = null) {
    const out = []
    if (!isTimed(when) || !Number.isFinite(from) || !(n > 0)) return out
    if (when.kind === 'hourly') {
      const step = Math.max(1, Number(when.hours) || 1) * 3600000
      const base = Number.isFinite(anchor) ? anchor : at(new Date(from), 0, 0)
      let t = base + Math.ceil((from - base + 1) / step) * step
      while (out.length < n) { out.push(t); t += step }
      return out
    }
    const { h, m } = parseTime(when.time)
    const days = when.kind === 'weekly' ? new Set(Array.isArray(when.days) ? when.days : []) : null
    if (days && !days.size) return out
    const every = days ? Math.max(1, Number(when.every) || 1) : 1
    const start = new Date(from)
    const anchorWeek = weekNo(new Date(Number.isFinite(anchor) ? anchor : from))
    const limit = (n + 1) * every * 7 + 14
    for (let i = 0; i <= limit && out.length < n; i++) {
      const d = addDays(start, i)
      if (days && !days.has(d.getDay())) continue
      if (days && every > 1 && (((weekNo(d) - anchorWeek) % every) + every) % every !== 0) continue
      const t = at(d, h, m)
      if (t > from) out.push(t)
    }
    return out
  }

  /** Every run time in (from, to], at most `cap`. `first` (Windows' NextRunTime) replaces the computed times before it. */
  function within(when, from, to, { anchor = null, first = null, cap = 200 } = {}) {
    if (!isTimed(when) || !(to > from)) return []
    const out = []
    let cursor = from
    if (Number.isFinite(first) && first > from) { if (first <= to) out.push(first); cursor = first }
    while (out.length < cap) {
      const [t] = after(when, cursor, 1, Number.isFinite(anchor) ? anchor : Number.isFinite(first) ? first : from)
      if (t == null || t > to) break
      out.push(t); cursor = t
    }
    return out
  }

  /** How often a schedule runs, in hours between runs (average). null for events. */
  function intervalHours(when) {
    if (!isTimed(when)) return null
    if (when.kind === 'hourly') return Number(when.hours) || 1
    if (when.kind === 'daily') return 24
    return (168 * (Number(when.every) || 1)) / Math.max(1, (when.days || []).length)
  }

  const api = { isTimed, parseTime, weekNo, after, within, intervalHours }
  root.JylliSchedOccur = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
