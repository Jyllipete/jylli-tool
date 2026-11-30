'use strict'
// Optimize > Fixes: when each fix was last run and how it ended (jt_fixes.json). Pure: main.js reads and writes the file.
// A fix is a one-off repair, so the tab says when it ran, never that something "is applied".
const STATUSES = ['ok', 'partial', 'failed']

/**
 * stored: the file content or null; settings: used once, when there is no file yet, to carry over the old `fix_<id>: 'applied'` flags
 * (they had no date, so ts is null). -> { v: 1, runs: { <id>: { ts, status } } }
 */
function load(stored, settings) {
  const runs = {}
  if (stored && typeof stored.runs === 'object' && stored.runs) {
    for (const [id, r] of Object.entries(stored.runs)) {
      if (/^fix-[a-z0-9-]+$/.test(id) && r && STATUSES.includes(r.status)) runs[id] = { ts: Number.isFinite(r.ts) ? r.ts : null, status: r.status }
    }
    return { v: 1, runs }
  }
  for (const [k, v] of Object.entries(settings || {})) {
    const m = /^fix_(fix-[a-z0-9-]+)$/.exec(k)
    if (m && v === 'applied') runs[m[1]] = { ts: null, status: 'ok' }
  }
  return { v: 1, runs }
}

/** The run-fix answer -> status, or null when nothing ran (unknown fix, no restore point). */
function statusOf(result) {
  if (!result || result.restorePointRequired || result.error === 'unknown_fix') return null
  return result.ok ? 'ok' : result.partial ? 'partial' : 'failed'
}

function record(state, id, result, now) {
  const status = statusOf(result)
  if (!status) return state
  return { v: 1, runs: { ...state.runs, [id]: { ts: now, status } } }
}

module.exports = { load, record, statusOf, STATUSES }
