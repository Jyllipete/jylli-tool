'use strict'
// Home "Catch up" runner: carries out the steps of lib/home/queue.js through the engines that already own them, one at a time, and records
// what each one really did. One run at a time, none while a game runs. A run that was cut off (the app closed) is kept as 'interrupted'.
//   create(deps) -> { start({ ids }), stop(), status() }
//   deps: state { read(), write(v) }   now?()   emit(receipt)
//         plan() -> queue.plan() on a fresh snapshot          game() -> bool
//         restorePoint() -> { ok, code?, reason? }
//         checkup(onProgress) -> { ok, report: { score, findings }, aborted?, error? }        stopCheckup()
//         drift() -> { ok, ids }                               applyTweaks(ids) -> journal applyBatch result
//         cleanup(onProgress) -> { ok, receipt, error?, skipped? }                            stopCleanup()
const queue = require('./queue')

const MAX_RUNS = 10

function create(deps) {
  const now = deps.now || Date.now
  let active = null

  const read = () => { let s = null; try { s = deps.state.read() } catch { s = null } return { current: null, runs: [], ...(s || {}) } }
  const write = s => { try { deps.state.write(s) } catch { /* the run still happens; only the memory of it is lost */ } }
  const emit = () => { try { deps.emit && deps.emit(view(active.run)) } catch { /* no page to tell */ } }
  const view = r => (r ? JSON.parse(JSON.stringify(r)) : null)
  const persist = () => write({ ...read(), current: view(active.run) })

  // A run still marked running when the service is made belongs to a process that is gone.
  ;(function recover() {
    const s = read()
    if (!s.current || s.current.state !== 'running') return
    const r = s.current
    r.state = 'interrupted'
    for (const step of r.steps) if (step.status === 'running' || step.status === 'waiting') step.status = 'stopped'
    write({ current: null, runs: [r, ...s.runs].slice(0, MAX_RUNS) })
  })()

  const failed = (reason, detail) => ({ status: 'failed', reason: String(reason || 'failed').slice(0, 160), detail: detail || {} })

  const EXEC = {
    async restore() {
      const r = await deps.restorePoint()
      return r && r.ok ? { status: 'ok' } : failed(r && (r.code || r.reason))
    },
    async checkup(step, onProgress) {
      const r = await deps.checkup(onProgress)
      if (r && r.aborted) return { status: 'stopped' }
      if (!r || !r.ok || !r.report) return failed(r && r.error)
      const serious = (r.report.findings || []).filter(f => f.severity === 'critical' || f.severity === 'high').length
      return { status: 'ok', detail: { score: r.report.score, findings: (r.report.findings || []).length, serious } }
    },
    async drift(step) {
      const before = await deps.drift()
      if (!before || !before.ok) return failed('read-failed')
      // only what the user reviewed: a setting that changed back after the list was drawn waits for the next round
      const ids = (step.ids || []).filter(id => before.ids.includes(id))
      if (!ids.length) return { status: 'ok', detail: { n: 0 } }
      const r = await deps.applyTweaks(ids)
      if (!r || r.aborted) return failed(r && r.reason, { n: 0, of: ids.length })
      const done = (r.items || []).filter(i => i.status === 'ok').map(i => i.id)
      const after = await deps.drift()
      const stillOff = after && after.ok ? ids.filter(id => after.ids.includes(id)) : []
      const held = done.filter(id => !stillOff.includes(id))
      const detail = { n: held.length, of: ids.length, stillOff, readBack: !!(after && after.ok), reboot: !!r.rebootRequired }
      const status = held.length === ids.length ? 'ok' : held.length ? 'partial' : 'failed'
      return { status, detail, reason: status === 'failed' ? 'not-applied' : undefined, undo: done.length ? { batchId: r.batchId } : null }
    },
    async cleanup(step, onProgress) {
      const r = await deps.cleanup(onProgress)
      if (!r || !r.ok) return failed(r && r.error)
      const rows = (r.receipt && r.receipt.rows) || []      // lib/cleanup/receipt.js buildReceipt
      const errors = rows.filter(x => x.error).length
      const detail = { bytes: (r.receipt && r.receipt.total) || 0, items: rows.length - errors, errors, skipped: r.skipped || 0 }
      if (r.receipt && r.receipt.aborted) return { status: 'stopped', detail }
      return { status: errors ? (errors < rows.length ? 'partial' : 'failed') : 'ok', detail }
    },
  }

  async function start(req) {
    if (active) return { ok: false, error: 'busy' }
    const me = active = { run: null, stop: false, step: null }   // claimed before the first await, so a double click cannot start two
    try {
      if (deps.game()) return { ok: false, error: 'game-running' }
      const wanted = Array.isArray(req && req.ids) ? req.ids.filter(x => typeof x === 'string') : []
      const plan = await deps.plan()
      const steps = ((plan && plan.steps) || []).filter(s => wanted.includes(s.id) && !s.block)
      if (!steps.length) return { ok: false, error: 'nothing-to-run' }
      const t = now()
      me.run = { id: 'h' + t, startedAt: t, endedAt: null, state: 'running', steps: steps.map(s => ({ id: s.id, effect: s.effect, status: 'waiting' })) }
      persist(); emit()

      let noPoint = false
      for (let i = 0; i < steps.length; i++) {
        const step = steps[i], row = me.run.steps[i]
        if (me.stop) { row.status = 'stopped'; continue }
        if (deps.game()) { row.status = 'skipped'; row.reason = 'game'; continue }
        if (noPoint && queue.NEEDS_POINT[step.id]) { row.status = 'skipped'; row.reason = 'no-restore-point'; continue }
        me.step = step.id
        row.status = 'running'; persist(); emit()
        let out
        try { out = await EXEC[step.id](step, p => { row.progress = p; emit() }) } catch (e) { out = failed((e && e.message) || e) }
        delete row.progress
        Object.assign(row, out)
        if (step.id === 'restore' && row.status !== 'ok') noPoint = true
        persist(); emit()
      }
      me.run.state = me.stop ? 'stopped' : 'done'
      me.run.endedAt = now()
      const s = read()
      write({ current: null, runs: [view(me.run), ...s.runs].slice(0, MAX_RUNS) })
      emit()
      return { ok: true, run: view(me.run) }
    } finally { active = null }
  }

  /** Ends the run after the step in progress; the checkup and the cleanup can also be cut short. */
  function stop() {
    if (!active) return { ok: false }
    active.stop = true
    try {
      if (active.step === 'checkup' && deps.stopCheckup) deps.stopCheckup()
      if (active.step === 'cleanup' && deps.stopCleanup) deps.stopCleanup()
    } catch { /* the step ends on its own */ }
    return { ok: true }
  }

  const status = () => ({ running: !!(active && active.run), current: active && active.run ? view(active.run) : null, last: read().runs[0] || null })

  return { start, stop, status }
}

module.exports = { create, MAX_RUNS }
