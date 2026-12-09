'use strict'
// Timeline marks (pure; lib/home/rewind.js loads this file by this name): journal entries -> one mark per batch, restore point times, recorded-only snapshots. Used by Home's trace.
;(function (root) {
  const DAY = 864e5
  const GAP_MS = 5 * 60e3   // a sample further than this from the playhead is a gap, not a value

  /** Visible window: at least 6 h, at most 7 days, ending now and reaching back to the oldest thing recorded. */
  function span(now, oldestTs) {
    const want = oldestTs ? now - oldestTs + 30 * 60e3 : 6 * 3600e3
    return Math.max(6 * 3600e3, Math.min(7 * DAY, want))
  }
  /** ts -> 0..100 (percent along the track) */
  const pct = (ts, from, to) => Math.max(0, Math.min(100, ((ts - from) / Math.max(1, to - from)) * 100))
  /** Nearest recorded sample within GAP_MS of ts, or null. samples: [{ts, cpu, ram}] ascending. */
  function sampleAt(samples, ts) {
    let best = null, bd = Infinity
    for (const s of samples || []) { const d = Math.abs(s.ts - ts); if (d < bd) { bd = d; best = s } }
    return best && bd <= GAP_MS ? best : null
  }
  /** Telemetry-shaped snapshot of a recorded sample (only what was recorded), or null for a gap. */
  function snapshotFor(sample, seq) {
    if (!sample) return null
    const s = {}
    if (Number.isFinite(sample.cpu)) s['cpu.load'] = [sample.cpu, 0, 'history']
    if (Number.isFinite(sample.ram)) s['ram.load'] = [sample.ram, 0, 'history']
    return { v: 1, seq, t: sample.ts, s }
  }
  /** Journal entries (newest first) -> one mark per batch: [{ key, ts, ids[], via, batchId, n }] ascending by time. */
  function marks(entries) {
    const m = new Map()
    for (const e of entries || []) {
      const key = e.batchId || 'single:' + e.id
      if (!m.has(key)) m.set(key, { key, ts: e.ts, ids: [], via: e.via, batchId: e.batchId || null, entryId: e.id, n: 0 })
      const g = m.get(key); g.ids.push(e.id); g.n++; g.ts = Math.max(g.ts, e.ts)
    }
    return [...m.values()].sort((a, b) => a.ts - b.ts)
  }

  /** Windows reports CreationTime as WMI (20261024210000.000000-000) or as /Date(ms)/ depending on the PowerShell version. */
  function parseRestoreTime(v) {
    const w = String(v == null ? '' : v)
    let m = w.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/)
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime()
    m = w.match(/Date\((-?\d+)/)
    return m ? +m[1] : null
  }
  /** list from list-restore-points -> [{ seq, ts, name }] ascending; anything without a readable time is left out */
  const restoreMarks = list => (Array.isArray(list) ? list : []).map(r => ({ seq: r.SequenceNumber, ts: parseRestoreTime(r.CreationTime), name: r.Description || '' })).filter(r => Number.isFinite(r.ts)).sort((a, b) => a.ts - b.ts)

  const api = { span, pct, sampleAt, snapshotFor, marks, parseRestoreTime, restoreMarks, GAP_MS }
  root.JylliChronoPure = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
