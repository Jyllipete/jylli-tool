'use strict'
// Turns a probe task + its receipts into the routine the tab shows (UMD, pure). Nothing is guessed: what Windows or a receipt did not say is null.
;(function (root) {
  const R = root.JylliSchedReceipts || (typeof require === 'function' ? require('./receipts') : null)
  const DAY = 86400000
  // Task Scheduler result codes (https://learn.microsoft.com/windows/win32/taskschd/task-scheduler-error-and-success-constants)
  const CODE = { ok: 0, ready: 0x41300, running: 0x41301, notRun: 0x41303, terminated: 0x41306, queued: 0x41325, refused: 0x800710E0 }
  const DOW_BITS = [1, 2, 4, 8, 16, 32, 64]   // Sunday .. Saturday

  const time = s => { const t = s ? Date.parse(s) : NaN; return Number.isFinite(t) ? t : null }
  const daysOf = mask => DOW_BITS.map((b, i) => (mask & b ? i : -1)).filter(i => i >= 0)
  const pad = n => String(n).padStart(2, '0')
  /** A start boundary -> the local clock time. Windows reports it with "Z", with an offset, or with neither (already local). */
  const clock = s => { const t = time(s); if (t == null) return ''; const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()) }
  /** "PT5M" -> 5, "PT1H" -> 60. Anything else -> 0. */
  const minutes = s => { const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?$/.exec(String(s || '')); return m ? Number(m[1] || 0) * 60 + Number(m[2] || 0) : 0 }

  /** A task's own triggers -> a schedule, for tasks without a spec (the old tab's). `other` = something this tab does not make. */
  function whenFromTriggers(triggers) {
    const list = Array.isArray(triggers) ? triggers : []
    if (list.length !== 1) return { kind: 'other' }
    const t = list[0]
    const cls = String(t.c || '')
    if (/BootTrigger$/.test(cls)) return { kind: 'startup', delay: minutes(t.delay) }
    if (/LogonTrigger$/.test(cls)) return { kind: 'logon', delay: minutes(t.delay) }
    if (/DailyTrigger$/.test(cls) && (Number(t.di) || 1) === 1 && !t.r) return { kind: 'daily', time: clock(t.s) }
    if (/WeeklyTrigger$/.test(cls) && !t.r) { const days = daysOf(Number(t.d) || 0); return days.length ? { kind: 'weekly', time: clock(t.s), days, every: Number(t.w) || 1 } : { kind: 'other' } }
    if (/TimeTrigger$/.test(cls)) { const m = minutes(t.r); if (m >= 60 && m % 60 === 0) return { kind: 'hourly', hours: m / 60 } }
    return { kind: 'other' }
  }

  function codeStatus(code) {
    if (code === CODE.ok) return 'ok'
    if (code === CODE.running || code === CODE.queued) return 'running'
    if (code === CODE.notRun || code === CODE.ready) return 'never'
    if (code === CODE.refused) return 'refused'
    if (code === CODE.terminated) return 'stopped'
    return 'failed'
  }
  const hex = code => (code == null ? '' : '0x' + (code >>> 0).toString(16).toUpperCase())

  /**
   * task: { name, path, desc, state, spec|null, triggers, wake, catchUp, noBattery, last, next, result, missed }
   * records: every receipt. legacy: { step } for a task of the old tab.
   */
  function routine(task, records, { now = Date.now(), legacyStep = null } = {}) {
    const mine = R.forTask(records || [], task.name)
    const lastReceipt = mine.length ? mine[mine.length - 1] : null
    const winLast = time(task.last)
    const spec = task.spec || null
    const origin = spec ? 'jylli' : 'legacy'
    const when = spec ? spec.when : whenFromTriggers(task.triggers)
    const steps = spec ? spec.steps : legacyStep ? [legacyStep] : []
    const opts = spec ? spec.opts : { skipGame: false, acOnly: task.noBattery === true, wake: task.wake === true, catchUp: task.catchUp === true }
    const enabled = String(task.state || '').toLowerCase() !== 'disabled'
    const running = String(task.state || '').toLowerCase() === 'running'
    const code = task.result == null ? null : Number(task.result)
    const lastAt = Math.max(winLast || 0, lastReceipt ? lastReceipt.at : 0) || null
    // The receipt of the last run says more than the exit code: it knows a skip from a success. It belongs to the last run when it is not older than it.
    const fresh = lastReceipt && (!winLast || lastReceipt.at >= winLast - 5 * 60000) ? lastReceipt : null
    const lastStatus = !lastAt ? 'never' : fresh ? fresh.status : code == null ? 'never' : codeStatus(code)
    const failing = !running && (lastStatus === 'failed' || lastStatus === 'stopped')
    const recent = mine.filter(r => r.at > now - 30 * DAY)
    const anchor = task.triggers && task.triggers[0] ? time(task.triggers[0].s) : null
    return {
      id: task.name, path: task.path, origin, label: (spec ? spec.label : '') || String(task.desc || '').trim(), steps, when, opts, anchor,
      enabled, running, state: running ? 'running' : !enabled ? 'paused' : failing ? 'failed' : 'ready',
      lastAt, lastStatus, lastReason: fresh ? fresh.reason : '', lastFreed: fresh ? fresh.freed : null, lastMs: fresh ? fresh.ms : null, code, codeHex: hex(code), failing,
      nextAt: enabled ? time(task.next) : null, missed: Number(task.missed) || 0,
      bars: R.bars(mine), freed30: R.totals(recent).freed, runs30: recent.length,
      upgradable: origin === 'legacy' && !!legacyStep && when.kind !== 'other',
    }
  }

  /** The numbers of the stage. */
  function summary(routines, records, now = Date.now()) {
    const list = Array.isArray(routines) ? routines : []
    const active = list.filter(r => r.enabled)
    let next = null
    for (const r of active) if (r.nextAt != null && r.nextAt > now - 60000 && (!next || r.nextAt < next.at)) next = { id: r.id, at: r.nextAt }
    const month = R.totals(records || [], now - 30 * DAY)
    return {
      total: list.length, active: active.length, paused: list.length - active.length, running: list.filter(r => r.running).length,
      failing: active.filter(r => r.failing).length, next,
      freed30: month.freed, runs30: month.runs, ok30: month.ok, failed30: month.failed, skipped30: month.skipped,
      freedAll: R.totals(records || []).freed,
    }
  }

  /** What happened since the user last looked. null when there is nothing to report. */
  function away(records, since) {
    if (!since) return null
    const t = R.totals(records || [], since)
    return t.runs ? { since, runs: t.runs, ok: t.ok, failed: t.failed, skipped: t.skipped, game: t.game, freed: t.freed } : null
  }

  const api = { CODE, DOW_BITS, clock, daysOf, minutes, whenFromTriggers, codeStatus, hex, routine, summary, away }
  root.JylliSchedModel = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
