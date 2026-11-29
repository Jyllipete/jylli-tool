'use strict'
// Run receipts: one JSON line per run, written by the task itself to %ProgramData%\JylliTool\Scheduler\runs.jsonl. Everything the tab says about the
// past comes from these lines. The file is outside the app's control, so every field is checked and bounded; a bad line is skipped (UMD, pure).
;(function (root) {
  const MAX_BYTES = 2 * 1024 * 1024
  const MAX_RECORDS = 1500
  const KEEP_RECORDS = 1000
  const STATUSES = ['ok', 'failed', 'skipped']
  const TASK_RE = /^JT_[A-Za-z0-9_\-]{1,80}$/
  const DAY = 86400000

  const num = (v, max = Number.MAX_SAFE_INTEGER) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(max, Math.round(n)) : 0 }
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '')

  function step(s) {
    if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !/^[a-z0-9\-]{1,40}$/.test(s.id)) return null
    return { id: s.id, ok: s.ok === true, freed: num(s.freed, 1e15), files: num(s.files), inUse: num(s.inUse), tooNew: num(s.tooNew), personal: num(s.personal), memMB: num(s.memMB, 1e9), skipped: str(s.skipped, 20), err: str(s.err, 200) }
  }

  function record(o) {
    if (!o || typeof o !== 'object' || !TASK_RE.test(String(o.task || ''))) return null
    const at = Date.parse(o.at)
    if (!Number.isFinite(at) || !STATUSES.includes(o.status)) return null
    const list = Array.isArray(o.steps) ? o.steps : o.steps ? [o.steps] : []
    const steps = list.slice(0, 20).map(step).filter(Boolean)
    return {
      task: o.task, at, ms: num(o.ms, DAY), status: o.status, reason: str(o.reason, 20), steps,
      freed: steps.reduce((a, s) => a + s.freed, 0), memMB: steps.reduce((a, s) => a + s.memMB, 0),
    }
  }

  /** File text -> records, oldest first. Only the newest MAX_BYTES / MAX_RECORDS are read. */
  function parse(text) {
    let s = String(text || '')
    if (s.length > MAX_BYTES) { s = s.slice(-MAX_BYTES); s = s.slice(s.indexOf('\n') + 1) }
    const out = []
    for (const line of s.split('\n')) {
      const t = line.replace(/^﻿/, '').trim()
      if (!t || t[0] !== '{') continue
      let o = null
      try { o = JSON.parse(t) } catch { continue }
      const r = record(o)
      if (r) out.push(r)
    }
    return out.sort((a, b) => a.at - b.at).slice(-MAX_RECORDS)
  }

  const forTask = (list, name) => list.filter(r => r.task === name)

  /** Totals of the records newer than `since`. */
  function totals(list, since = 0) {
    const t = { runs: 0, ok: 0, failed: 0, skipped: 0, freed: 0, memMB: 0, game: 0 }
    for (const r of list) {
      if (r.at <= since) continue
      t.runs++; t[r.status]++; t.freed += r.freed; t.memMB += r.memMB
      if (r.status === 'skipped' && r.reason === 'game') t.game++
    }
    return t
  }

  /** The last `n` runs of a task as bars: height 0..1 relative to the task's own biggest run. */
  function bars(list, n = 10) {
    const last = list.slice(-n)
    const max = Math.max(0, ...last.map(r => r.freed))
    return last.map(r => ({ at: r.at, status: r.status, freed: r.freed, h: r.status === 'ok' && max > 0 ? Math.max(0.12, r.freed / max) : r.status === 'ok' ? 0.4 : 1 }))
  }

  /** The newest lines of the file, for trimming it. null when it does not need trimming. */
  function trimmed(text) {
    const lines = String(text || '').split('\n').filter(l => l.trim())
    return lines.length > MAX_RECORDS ? lines.slice(-KEEP_RECORDS).join('\n') + '\n' : null
  }

  const api = { MAX_BYTES, MAX_RECORDS, KEEP_RECORDS, parse, record, forTask, totals, bars, trimmed }
  root.JylliSchedReceipts = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
