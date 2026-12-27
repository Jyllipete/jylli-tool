'use strict'
// Does a find stay gone, or does the program build it again? Said only from what is known: the item's own kind, and growth measured
// between this PC's own cleans and scans (insights.regrowth).
const LONG_DAYS = 60   // slower than this to come back counts as a lasting gain

/** kind: a target ({ rebuild }) or a find ({ finder }). -> { back: false } | { back: true, days: number|null } */
function judge(kind, bytes, perDay) {
  const days = perDay > 0 && bytes > 0 ? Math.max(1, Math.round(bytes / perDay)) : null
  if (days && days > LONG_DAYS) return { back: false, days }
  const rebuilds = kind.finder ? kind.finder === 'appcaches' : kind.rebuild === 'firstLaunch' || kind.rebuild === 'shaderRecompile'
  // temporary files return as programs write new ones: only a measurement says how fast
  if (rebuilds || (days && days <= LONG_DAYS)) return { back: true, days }
  return { back: false, days: null }
}

module.exports = { judge, LONG_DAYS }
