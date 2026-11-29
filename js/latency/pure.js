'use strict'
// Latency tab: pure helpers (formatting, the logarithmic scale, row models). No DOM; tested in test/latency-ui.test.js. UMD.
;(function (root) {
  const need = (g, path) => root[g] || (typeof require === 'function' ? require(path) : null)
  const D = need('JylliLatencyDrivers', '../../lib/latency/drivers')
  const F = need('JylliLatencyFindings', '../../lib/latency/findings')

  const VIEWS = ['now', 'sessions']
  const DURATIONS = [2, 10, 30, 60, null]
  const LOG_MIN = 10, LOG_MAX = 20000       // microseconds: bottom and top of every logarithmic chart and bar
  const WINDOW = 180                        // seconds the live view remembers

  const num = (v, digits, lang) => { const s = Number(v).toFixed(digits); return lang === 'fi' ? s.replace('.', ',') : s }

  /** Microseconds -> { v, u }: whole µs under a millisecond, then ms. null -> a dash. */
  function dur(us, lang) {
    if (us == null || !Number.isFinite(Number(us))) return { v: '–', u: '' }
    const n = Number(us)
    if (n > 0 && n < 1) return { v: '<1', u: 'µs' }
    if (n < 999.5) return { v: String(Math.round(n)), u: 'µs' }
    return { v: num(n / 1000, n < 9995 ? 2 : 1, lang), u: 'ms' }
  }
  const durText = (us, lang) => { const d = dur(us, lang); return d.u ? `${d.v} ${d.u}` : d.v }
  const pctText = (v, lang) => (v == null ? '–' : v > 0 && v < 0.1 ? '<' + num(0.1, 1, lang) + ' %' : num(v, v < 10 ? 1 : 0, lang) + ' %')

  /** 0..1 position of a duration on the logarithmic scale. */
  function logPos(us) {
    if (!(us > LOG_MIN)) return 0
    return Math.min(1, Math.log10(us / LOG_MIN) / Math.log10(LOG_MAX / LOG_MIN))
  }
  /** How much of one frame a stall takes, in percent. */
  const framePct = (us, frameMs) => (frameMs > 0 ? us / 1000 / frameMs * 100 : 0)

  /** Seconds -> "0:07", "12:30", "1:00:00". */
  function clock(sec) {
    const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = String(s % 60).padStart(2, '0')
    return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`
  }
  /** Milliseconds ago -> { k: 'now'|'s'|'min', n } */
  function ago(ms) {
    const s = Math.max(0, Math.round(ms / 1000))
    return s < 2 ? { k: 'now', n: 0 } : s < 90 ? { k: 's', n: s } : { k: 'min', n: Math.round(s / 60) }
  }

  const GRADE_ORDER = { ok: 0, warn: 1, bad: 2 }
  /** Report drivers -> leaderboard rows, worst longest stall first. */
  function culprits(report) {
    return ((report && report.drivers) || []).map(d => {
      const dpcGrade = F.grade(d.maxDpcUs, 'dpc'), isrGrade = F.grade(d.maxIsrUs, 'isr')
      const peakKind = d.maxIsrUs > d.maxDpcUs ? 'isr' : 'dpc'
      const peakUs = Math.max(d.maxDpcUs, d.maxIsrUs)
      return {
        file: d.file, info: D.lookup(d.file), peakUs, peakKind,
        grade: GRADE_ORDER[isrGrade] > GRADE_ORDER[dpcGrade] ? isrGrade : dpcGrade,
        bar: logPos(peakUs) * 100, maxDpcUs: d.maxDpcUs, maxIsrUs: d.maxIsrUs, perSec: d.perSec, share: d.share * 100, over: d.over,
      }
    }).sort((a, b) => b.peakUs - a.peakUs || b.share - a.share)
  }

  /** Keeps the order the user is looking at: known files stay where they are, new ones join at the end. */
  function holdOrder(rows, previous) {
    const at = new Map(previous.map((f, i) => [f, i]))
    return rows.slice().sort((a, b) => (at.has(a.file) ? at.get(a.file) : 1e6) - (at.has(b.file) ? at.get(b.file) : 1e6))
  }

  /** One cell per logical processor. level 0..4 from the share of time spent on driver work. */
  function coreCells(report) {
    return ((report && report.cores) || []).map(c => {
      const total = c.dpc + c.isr
      const level = total >= F.T.CORE_LOAD_PCT ? 4 : total >= 5 ? 3 : total >= 2 ? 2 : total >= 0.5 ? 1 : 0
      return { n: c.n, dpc: c.dpc, isr: c.isr, total, level, fill: Math.min(100, total / F.T.CORE_LOAD_PCT * 100) }
    })
  }
  const busiestCore = report => coreCells(report).reduce((a, c) => (!a || c.total > a.total ? c : a), null)

  const recentSpikes = (report, limit = 12) => ((report && report.spikes) || []).slice().sort((a, b) => b.t - a.t || b.us - a.us).slice(0, limit)
  const worstSpikes = (report, limit = 25) => ((report && report.spikes) || []).slice(0, limit)

  const BUCKETS = ['<50 µs', '50–100', '100–250', '250–500', '0.5–1 ms', '1–2', '2–4', '>4 ms']
  const BUCKET_GRADE = ['ok', 'ok', 'ok', 'ok', 'warn', 'warn', 'bad', 'bad']
  /** The distribution of every routine that ran: heights are logarithmic, so the rare long ones stay visible. */
  function histogram(report, lang) {
    if (!report || !report.dpc) return null
    const d = report.dpc.hist, i = report.isr.hist
    const top = Math.log10(Math.max(1, ...d, ...i) + 1)
    const h = n => (n ? Math.max(3, Math.log10(n + 1) / top * 100) : 0)
    return BUCKETS.map((label, k) => ({ label: lang === 'fi' ? label.replace('.', ',') : label, grade: BUCKET_GRADE[k], dpc: d[k], isr: i[k], dpcH: h(d[k]), isrH: h(i[k]) }))
  }
  const countText = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1000) + 'k' : String(n))

  /** Recording progress: elapsed seconds, planned seconds (null = until stopped), percent. */
  function progress(capture, now) {
    if (!capture) return null
    const elapsed = Math.max(0, (now - capture.startedAt) / 1000)
    const total = capture.minutes ? capture.minutes * 60 : null
    return { elapsed, total, pct: total ? Math.min(100, elapsed / total * 100) : null }
  }

  /** A plain driver file name that may be looked up on disk (the same rule as lib/latency/driverfile.js). */
  const validFile = name => /^[A-Za-z0-9][A-Za-z0-9._+-]{0,70}\.(sys|dll|exe)$/i.test(String(name || '')) && !String(name).includes('..')

  const api = { validFile, VIEWS, DURATIONS, LOG_MIN, LOG_MAX, WINDOW, BUCKETS, num, dur, durText, pctText, logPos, framePct, clock, ago, culprits, holdOrder, coreCells, busiestCore, recentSpikes, worstSpikes, histogram, countText, progress }
  root.JylliLatencyPure = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
