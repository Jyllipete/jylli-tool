'use strict'
// Home "Catch up": which of the ranked moves Jylli can carry out itself, in which order, and what blocks them. The only place that decides it.
// Pure and UMD: the page draws it, lib/home/run.js (in main) refuses anything that is not in it.
//   plan({ moves: rank().all, facts }) -> { steps: [{ id, moveId, effect, block, vars, ids? }], needs: [move], blocked: 'game'|null }
//   effect: 'adds' (a restore point) | 'reads' (changes nothing) | 'undo' (journalled) | 'permanent' (deleted files do not come back)
;(function (root) {
  const DAY = 86400000
  const CHECKUP_OLD_MS = 14 * DAY
  const ORDER = ['restore', 'checkup', 'drift', 'cleanup']
  const EFFECT = { restore: 'adds', checkup: 'reads', drift: 'undo', cleanup: 'permanent' }
  const MOVE_KIND = { protect: 'restore', protectStale: 'restore', checkup: 'checkup', drift: 'drift', reclaim: 'cleanup' }
  const NEEDS_ADMIN = { restore: true, drift: true }
  // A step in this list is skipped when the restore point of the same run could not be made.
  const NEEDS_POINT = { drift: true, cleanup: true }

  function plan(input) {
    const moves = (input && input.moves) || []
    const f = (input && input.facts) || {}
    const game = !!(f.game && f.game.running)
    const found = {}
    for (const m of moves) {
      const kind = MOVE_KIND[m.id]
      if (kind && !found[kind]) found[kind] = m
    }
    // A checkup older than two weeks says little about today: offer to read the PC again.
    const at = f.diag && f.diag.takenAt
    const oldCheckup = Number.isFinite(at) && Number.isFinite(f.now) && f.now - at > CHECKUP_OLD_MS
    if (!found.checkup && oldCheckup) found.checkup = null

    const steps = ORDER.filter(k => k in found).map(k => {
      const m = found[k]
      const step = { id: k, moveId: m ? m.id : null, effect: EFFECT[k], block: game ? 'game' : NEEDS_ADMIN[k] && f.isAdmin === false ? 'admin' : null, vars: {} }
      if (k === 'restore') step.vars = { level: m.id === 'protect' ? 'never' : 'stale' }
      if (k === 'checkup' && oldCheckup) step.vars = { days: Math.floor((f.now - at) / DAY) }
      if (k === 'drift') { step.ids = (m.action && m.action.ids) || []; step.vars = { n: step.ids.length } }
      if (k === 'cleanup') step.vars = { bytes: m.vars && m.vars.bytes, scanTs: (f.cleanup && f.cleanup.scanTs) || null }
      return step
    })
    const needs = moves.filter(m => !MOVE_KIND[m.id] && m.id !== 'gameLive')
    return { steps, needs, blocked: game ? 'game' : null }
  }

  const api = { plan, ORDER, EFFECT, NEEDS_POINT, NEEDS_ADMIN, CHECKUP_OLD_MS }
  root.JylliHomeQueue = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
