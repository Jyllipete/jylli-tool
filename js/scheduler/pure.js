'use strict'
// Scheduler tab "Rhythm": pure helpers for the page (no DOM, no IPC). Every fact comes from the service snapshot (lib/scheduler); these only format it
// and lay out the week.
;(function (root) {
  const O = root.JylliSchedOccur || (typeof require === 'function' ? require('../../lib/scheduler/occurrences') : null)
  const DAY = 86400000
  const COLOURS = 6
  const MAX_MARKS_PER_ROUTINE = 56
  const KINDS = ['startup', 'logon', 'hourly', 'daily', 'weekly']

  function fmtBytes(n) {
    const v = Number(n)
    if (!Number.isFinite(v) || v <= 0) return '0 MB'
    if (v >= 1024 ** 3) { const g = v / 1024 ** 3; return (g >= 10 ? Math.round(g) : Math.round(g * 10) / 10) + ' GB' }
    if (v >= 1024 ** 2) return Math.round(v / 1024 ** 2) + ' MB'
    return Math.max(1, Math.round(v / 1024)) + ' KB'
  }

  /** Time left -> { key, vars } for the cd_* strings. */
  function countdown(ms) {
    const s = Math.max(0, Math.floor(ms / 1000))
    if (s < 60) return { key: 'cd_s', vars: { s } }
    const m = Math.floor(s / 60)
    if (m < 60) return { key: m < 10 ? 'cd_ms' : 'cd_m', vars: { m, s: s % 60 } }
    const h = Math.floor(m / 60)
    if (h < 48) return { key: 'cd_hm', vars: { h, m: m % 60 } }
    return { key: 'cd_dh', vars: { d: Math.floor(h / 24), h: h % 24 } }
  }

  /** Age -> { key, vars } for the age_* strings. */
  function age(ms) {
    const m = Math.floor(Math.max(0, ms) / 60000)
    if (m < 2) return { key: 'age_now', vars: {} }
    if (m < 60) return { key: 'age_min', vars: { n: m } }
    const h = Math.floor(m / 60)
    if (h < 48) return { key: 'age_hour', vars: { n: h } }
    return { key: 'age_day', vars: { n: Math.floor(h / 24) } }
  }

  /** How long a run took -> { key, vars }. */
  function took(ms) {
    const s = Math.round(Math.max(0, ms) / 1000)
    if (s < 1) return { key: 'took_under', vars: {} }
    if (s < 90) return { key: 'cd_s', vars: { s } }
    return { key: 'cd_m', vars: { m: Math.round(s / 60) } }
  }

  /** The schedule as a sentence. T(key, vars) comes from the page. */
  function whenText(T, w) {
    if (!w) return T('w_other')
    if (w.kind === 'startup' || w.kind === 'logon') return w.delay ? T('w_' + w.kind + 'D', { n: w.delay }) : T('w_' + w.kind)
    if (w.kind === 'hourly') return T('w_hourly', { n: w.hours })
    if (w.kind === 'daily') return T('w_daily', { time: w.time })
    if (w.kind === 'weekly') {
      const days = w.days || []
      const names = days.length === 7 ? T('days_all') : days.length === 1 ? T('dowL' + days[0]) : days.map(d => T('dow' + d)).join(', ')
      return T(w.every === 2 ? 'w_weekly2' : w.every === 4 ? 'w_weekly4' : 'w_weekly', { days: names, time: w.time })
    }
    return T('w_other')
  }

  /** The conditions that matter for this schedule, as short phrases. */
  function condList(T, opts, w) {
    if (!opts) return []
    const timed = O.isTimed(w)
    const out = []
    if (timed && opts.catchUp) out.push(T('c_catch'))
    if (timed && opts.wake) out.push(T('c_wake'))
    if (opts.skipGame) out.push(T('c_game'))
    if (opts.acOnly) out.push(T('c_ac'))
    return out
  }

  /** "Temp files + DNS, weekly": the name of a routine nobody named. */
  function defaultName(T, steps, w) {
    const ids = steps || []
    if (!ids.length) return T('nameUnknown')
    const first = T('sh_' + ids[0])
    const what = ids.length === 1 ? first : ids.length === 2 ? first + ' + ' + T('sh_' + ids[1]) : T('nameMore', { first, n: ids.length - 1 })
    return w && KINDS.includes(w.kind) ? T('nameFmt', { what, when: T('nw_' + w.kind, { n: w.hours }) }) : what
  }
  const nameOf = (T, r) => (r.label ? r.label : r.steps && r.steps.length ? defaultName(T, r.steps, r.when) : String(r.id || '').replace(/^JT_/, '') || T('nameUnknown'))

  /** Each routine's colour slot, as the service assigned (and remembers) it. */
  function colourMap(routines) {
    const m = {}
    for (const r of routines || []) m[r.id] = (Number(r.colour) || 0) % COLOURS
    return m
  }

  const dayStart = (ts, add = 0) => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add).getTime() }

  /**
   * The seven days from today: marks per day (x = share of the day), the event routines, the Restore tab's own snapshot, and the same runs as an agenda.
   * Routines that run many times a day are drawn as one band per day instead of dozens of dots.
   */
  function week(routines, now, restore) {
    const colours = colourMap(routines)
    const days = Array.from({ length: 7 }, (_, i) => ({ start: dayStart(now, i), end: dayStart(now, i + 1), marks: [], bands: [] }))
    const to = days[6].end
    const events = [], agenda = []
    for (const r of routines || []) {
      if (!r.enabled) continue
      const w = r.when
      if (w && (w.kind === 'startup' || w.kind === 'logon')) { events.push({ id: r.id, kind: w.kind, c: colours[r.id] }); continue }
      if (!O.isTimed(w)) continue
      const frequent = w.kind === 'hourly' && w.hours <= 4
      const times = O.within(w, now, to - 1, { anchor: r.anchor, first: r.nextAt, cap: frequent ? 200 : MAX_MARKS_PER_ROUTINE })
      if (frequent) {
        for (const d of days) { const inDay = times.filter(t => t >= d.start && t < d.end); if (inDay.length) d.bands.push({ id: r.id, c: colours[r.id], from: (inDay[0] - d.start) / (d.end - d.start), to: (inDay[inDay.length - 1] - d.start) / (d.end - d.start), at: inDay[0], n: inDay.length }) }
        if (times.length) agenda.push({ id: r.id, c: colours[r.id], at: times[0] })
        continue
      }
      for (const t of times) {
        const d = days.find(x => t >= x.start && t < x.end)
        if (!d) continue
        d.marks.push({ id: r.id, c: colours[r.id], at: t, x: (t - d.start) / (d.end - d.start) })
        agenda.push({ id: r.id, c: colours[r.id], at: t })
      }
    }
    if (restore && restore.days && Number.isFinite(restore.nextAt)) {
      const t = Math.max(now, restore.nextAt)
      const d = days.find(x => t >= x.start && t < x.end)
      if (d) { d.marks.push({ restore: true, at: t, x: (t - d.start) / (d.end - d.start) }); agenda.push({ restore: true, at: t }) }
    }
    // Runs close together on one day are stacked, so none hides another.
    for (const d of days) {
      d.marks.sort((a, b) => a.x - b.x)
      let last = -1, lane = 0
      for (const m of d.marks) { lane = m.x - last < 0.035 ? (lane + 1) % 3 : 0; m.lane = lane; last = m.x }
    }
    agenda.sort((a, b) => a.at - b.at)
    return { days, events, agenda: agenda.slice(0, 10), nowX: (now - days[0].start) / (days[0].end - days[0].start), empty: !agenda.length && !events.length }
  }

  const DEFAULT_WHEN = { kind: 'weekly', days: [0], time: '03:00', every: 1, hours: 6, delay: 0 }
  const DEFAULT_OPTS = { skipGame: true, acOnly: true, wake: false, catchUp: true }

  /** A composer draft from a routine or starter (or nothing). Every `when` field exists so switching kinds keeps what was typed. */
  function draft(from) {
    const f = from || {}
    const opts = { ...DEFAULT_OPTS, ...(f.opts || {}) }
    // A routine on an event schedule stores wake / catch-up as off; switching it to a clock time should offer the defaults again.
    if (f.when && !O.isTimed(f.when)) { opts.wake = DEFAULT_OPTS.wake; opts.catchUp = DEFAULT_OPTS.catchUp }
    return { steps: [...(f.steps || [])], when: { ...DEFAULT_WHEN, ...(f.when && f.when.kind !== 'other' ? f.when : {}) }, opts, label: f.label || '', ack: false }
  }
  /** What the service receives. */
  function specOf(d) {
    const w = d.when, k = w.kind
    const when = k === 'startup' || k === 'logon' ? { kind: k, delay: w.delay } : k === 'hourly' ? { kind: k, hours: w.hours } : k === 'daily' ? { kind: k, time: w.time } : { kind: k, time: w.time, days: [...w.days], every: w.every }
    return { steps: [...d.steps], when, opts: { ...d.opts }, label: d.label, ack: d.ack === true }
  }
  /** What stops Save, checked before asking the service. -> error codes. */
  function problems(d, stepList) {
    const out = []
    if (!d.steps.length) out.push('no_steps')
    if (O.isTimed(d.when) && d.when.kind !== 'hourly' && !/^\d{2}:\d{2}$/.test(d.when.time || '')) out.push('bad_time')
    if (d.when.kind === 'weekly' && !(d.when.days || []).length) out.push('no_days')
    if (!d.ack && (stepList || []).some(s => s.lane === 'permanent' && d.steps.includes(s.id))) out.push('ack')
    return out
  }

  /** Counts for the bars' spoken label. */
  const barCounts = bars => ({ n: bars.length, ok: bars.filter(b => b.status === 'ok').length, bad: bars.filter(b => b.status === 'failed').length, skip: bars.filter(b => b.status === 'skipped').length })

  /** How long until the countdown text next needs repainting. */
  const tickDelay = (nextAt, now) => (nextAt != null && nextAt - now < 10 * 60000 && nextAt - now > -60000 ? 1000 : 30000)

  const api = { DAY, COLOURS, KINDS, DEFAULT_WHEN, DEFAULT_OPTS, fmtBytes, countdown, age, took, whenText, condList, defaultName, nameOf, colourMap, week, draft, specOf, problems, barCounts, tickDelay }
  root.JylliSchedulerPure = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
