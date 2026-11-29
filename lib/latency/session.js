'use strict'
// Frames -> a report. One accumulator serves the live view (the last three minutes) and a recording (up to an hour), so both say the
// same things about the same data. Also the before/after comparison and the CSV export. UMD, pure.
;(function (root) {
  const F = root.JylliLatencyFindings || (typeof require === 'function' ? require('./findings') : null)
  const MAX_SPIKES = 200
  const MAX_DRIVERS = 24
  const TIMELINE_POINTS = 360
  const r1 = v => Math.round(v * 10) / 10
  const r2 = v => Math.round(v * 100) / 100

  function percentile(sorted, p) {
    if (!sorted.length) return 0
    return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))]
  }

  /** The compact form of one second, kept with a recording and drawn by the seismograph.
   *  { t, d, dd, i, id, n:[dpcs,isrs], s:[dpc%,isr%], x:[[us,kind,driver,cpu]] } with d/i null when the second was not traced. */
  function rowOf(f) {
    const tr = f.trace && f.trace.ok ? f.trace : null
    return {
      t: f.t,
      d: tr ? tr.dpc.maxUs : null, dd: tr ? tr.dpc.driver : '', i: tr ? tr.isr.maxUs : null, id: tr ? tr.isr.driver : '',
      n: tr ? [tr.dpc.count, tr.isr.count] : null,
      s: f.total ? [r2(f.total.dpc), r2(f.total.isr)] : null,
      x: tr ? tr.spikes.map(p => [p.us, p.kind, p.driver, p.cpu]) : [],
    }
  }

  function createAccumulator({ keepRows = true } = {}) {
    let seconds = 0, traced = 0, startedAt = 0, endedAt = 0, fail = null, lost = 0, lastTimer = null, minTimer = Infinity
    let shareN = 0, shareDpc = 0, shareIsr = 0, ownN = 0, own = 0
    const peak = () => ({ maxUs: 0, driver: '', count: 0, over: 0, perSecond: [], hist: [0, 0, 0, 0, 0, 0, 0, 0] })
    const dpc = peak(), isr = peak()
    const drivers = new Map(), cores = new Map()
    let spikes = []
    const rows = []

    function addPeak(into, p) {
      into.count += p.count; into.over += p.over; into.perSecond.push(p.maxUs)
      for (let k = 0; k < 8; k++) into.hist[k] += p.hist[k] || 0
      if (p.count && p.maxUs >= into.maxUs) { into.maxUs = p.maxUs; into.driver = p.driver }
    }
    function driver(file) {
      let d = drivers.get(file)
      if (!d) { d = { file, dpcs: 0, isrs: 0, totalUs: 0, maxDpcUs: 0, maxIsrUs: 0, over: 0 }; drivers.set(file, d) }
      return d
    }

    function add(f) {
      if (!f || !f.t) return
      seconds++
      if (!startedAt) startedAt = f.t
      endedAt = f.t
      if (f.timer) { lastTimer = f.timer; minTimer = Math.min(minTimer, f.timer.curMs) }
      if (f.total) { shareN++; shareDpc += f.total.dpc; shareIsr += f.total.isr }
      if (f.own != null) { ownN++; own += f.own }
      for (const c of f.cores || []) {
        let x = cores.get(c.n)
        if (!x) { x = { n: c.n, dpc: 0, isr: 0, k: 0 }; cores.set(c.n, x) }
        x.dpc += c.dpc; x.isr += c.isr; x.k++
      }
      const tr = f.trace
      if (tr && tr.ok) {
        traced++
        lost = Math.max(lost, tr.lost)
        addPeak(dpc, tr.dpc); addPeak(isr, tr.isr)
        for (const x of tr.drivers) {
          const d = driver(x.file)
          d.dpcs += x.dpcs; d.isrs += x.isrs; d.totalUs += x.totalUs
          d.maxDpcUs = Math.max(d.maxDpcUs, x.maxDpcUs); d.maxIsrUs = Math.max(d.maxIsrUs, x.maxIsrUs)
        }
        for (const s of tr.spikes) { driver(s.driver).over++; spikes.push({ t: f.t, us: s.us, kind: s.kind, driver: s.driver, cpu: s.cpu }) }
        if (spikes.length > MAX_SPIKES * 4) spikes = spikes.sort((a, b) => b.us - a.us).slice(0, MAX_SPIKES * 2)
      } else if (tr) fail = { ok: false, reason: tr.reason, code: tr.code }
      if (keepRows) rows.push(rowOf(f))
    }

    function peakOut(p) {
      const s = p.perSecond.slice().sort((a, b) => a - b)
      return { maxUs: r1(p.maxUs), driver: p.driver, p50Us: r1(percentile(s, 0.5)), p99Us: r1(percentile(s, 0.99)), count: p.count, over: p.over, hist: p.hist.slice() }
    }

    function report({ hz = 0 } = {}) {
      const frame = F.frameMs(hz)
      const totalUs = [...drivers.values()].reduce((s, d) => s + d.totalUs, 0)
      const list = [...drivers.values()]
        .sort((a, b) => Math.max(b.maxDpcUs, b.maxIsrUs) - Math.max(a.maxDpcUs, a.maxIsrUs) || b.totalUs - a.totalUs)
        .slice(0, MAX_DRIVERS)
        .map(d => ({ ...d, totalUs: r1(d.totalUs), maxDpcUs: r1(d.maxDpcUs), maxIsrUs: r1(d.maxIsrUs), share: totalUs ? d.totalUs / totalUs : 0, perSec: traced ? (d.dpcs + d.isrs) / traced : 0 }))
      const top = spikes.slice().sort((a, b) => b.us - a.us).slice(0, MAX_SPIKES)
      const long = top.filter(s => s.us >= frame * 1000)
      const r = {
        seconds, traced, startedAt, endedAt,
        trace: traced ? { ok: true } : (fail || { ok: false, reason: 'failed', code: 0 }),
        lost, hz: Number(hz) > 0 ? hz : 0, frameMs: r2(frame),
        dpc: traced ? peakOut(dpc) : null, isr: traced ? peakOut(isr) : null,
        drivers: list, spikes: top,
        longFrames: long.length, longFrameDriver: long.length ? long[0].driver : null,
        spikesPerMin: traced ? r2((dpc.over + isr.over) / (traced / 60)) : null,
        cores: [...cores.values()].sort((a, b) => a.n - b.n).map(c => ({ n: c.n, dpc: r2(c.dpc / c.k), isr: r2(c.isr / c.k) })),
        share: shareN ? { dpc: r2(shareDpc / shareN), isr: r2(shareIsr / shareN) } : null,
        timer: lastTimer ? { ...lastTimer, minMs: minTimer } : null,
        own: ownN ? r2(own / ownN) : null,
      }
      r.findings = F.evaluate(r)
      r.verdict = F.verdict(r, r.findings)
      return r
    }

    return { add, report, rows: () => rows, seconds: () => seconds, traced: () => traced, peaks: () => ({ dpcUs: r1(dpc.maxUs), isrUs: r1(isr.maxUs), over: dpc.over + isr.over }) }
  }

  function summarize(frames, opts) {
    const a = createAccumulator({ keepRows: false })
    for (const f of frames) a.add(f)
    return a.report(opts)
  }

  /** Rows -> at most `points` buckets for a chart: the longest stall of each bucket, with its driver. */
  function timeline(rows, points = TIMELINE_POINTS) {
    const size = Math.max(1, Math.ceil(rows.length / points))
    const out = []
    for (let from = 0; from < rows.length; from += size) {
      const part = rows.slice(from, from + size)
      const b = { t: part[0].t, seconds: part.length, d: null, dd: '', i: null, id: '', s: null }
      let share = 0, n = 0
      for (const x of part) {
        if (x.d != null && (b.d == null || x.d > b.d)) { b.d = x.d; b.dd = x.dd }
        if (x.i != null && (b.i == null || x.i > b.i)) { b.i = x.i; b.id = x.id }
        if (x.s) { share += x.s[0] + x.s[1]; n++ }
      }
      if (n) b.s = r2(share / n)
      out.push(b)
    }
    return out
  }

  // ── before / after ──
  // Percentile and rate decide the headline: one longest stall is too noisy to prove anything either way.
  const COMPARE = [
    { key: 'p99', primary: true, floor: 50, rel: 0.2, of: r => r.dpc && r.dpc.p99Us },
    { key: 'rate', primary: true, floor: 0.5, rel: 0.2, of: r => r.spikesPerMin },
    { key: 'maxDpc', primary: false, floor: 100, rel: 0.2, of: r => r.dpc && r.dpc.maxUs },
    { key: 'maxIsr', primary: false, floor: 50, rel: 0.2, of: r => r.isr && r.isr.maxUs },
  ]
  const MIN_COMPARE_SECONDS = 30
  const direction = (a, b, floor, rel) => { const tol = Math.max(floor, a * rel); return b < a - tol ? 'better' : b > a + tol ? 'worse' : 'same' }

  /** before and after are saved sessions { startedAt, tag, report }. Lower is better for every metric. */
  function compare(before, after) {
    const a = before.report, b = after.report
    const same = (before.tag && before.tag.gameId || '') === (after.tag && after.tag.gameId || '')
    const base = { ok: false, sameContext: same, rows: [], drivers: [], headline: null }
    if (!a.traced || !b.traced) return { ...base, why: 'untraced' }
    if (a.traced < MIN_COMPARE_SECONDS || b.traced < MIN_COMPARE_SECONDS) return { ...base, why: 'short' }
    const rows = COMPARE.map(m => { const x = m.of(a) || 0, y = m.of(b) || 0; return { key: m.key, primary: m.primary, a: x, b: y, dir: direction(x, y, m.floor, m.rel) } })
    const main = rows.filter(x => x.primary)
    const worse = main.some(x => x.dir === 'worse'), better = main.some(x => x.dir === 'better')
    const headline = worse && better ? 'mixed' : worse ? 'worse' : better ? 'better' : 'same'
    const peakOf = r => new Map(r.drivers.map(d => [d.file, Math.max(d.maxDpcUs, d.maxIsrUs)]))
    const pa = peakOf(a), pb = peakOf(b)
    const drivers = [...new Set([...pa.keys(), ...pb.keys()])]
      .map(file => { const x = pa.get(file) || 0, y = pb.get(file) || 0; return { file, a: x, b: y, dir: direction(x, y, 100, 0.2) } })
      .filter(d => d.dir !== 'same').sort((x, y) => Math.abs(y.b - y.a) - Math.abs(x.b - x.a)).slice(0, 5)
    return { ...base, ok: true, why: null, rows, drivers, headline }
  }

  // ── CSV: one row per second, its long stalls in the last column ──
  const csvText = v => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }
  function toCsv(rows) {
    const head = 'time,longest_dpc_us,dpc_driver,longest_isr_us,isr_driver,dpc_count,isr_count,dpc_time_pct,isr_time_pct,long_stalls'
    const lines = rows.map(x => [
      new Date(x.t).toISOString(), x.d, x.dd, x.i, x.id, x.n && x.n[0], x.n && x.n[1], x.s && x.s[0], x.s && x.s[1],
      (x.x || []).map(p => `${p[2] || 'unresolved'} ${p[1] === 'i' || p[1] === 'isr' ? 'ISR' : 'DPC'} ${p[0]}us CPU${p[3]}`).join('; '),
    ].map(csvText).join(','))
    return [head, ...lines].join('\r\n') + '\r\n'
  }

  const api = { MAX_SPIKES, MIN_COMPARE_SECONDS, createAccumulator, summarize, rowOf, timeline, compare, toCsv, percentile }
  root.JylliLatencySession = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
