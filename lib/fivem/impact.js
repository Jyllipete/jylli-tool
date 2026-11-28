'use strict'
// "Did it help?": the recorded FiveM sessions before and after the latest change this tab made that is still in place. The
// comparison rule is the Games tab's (lib/games/stats.js: sessions needed per side, minimum frames, what counts as a difference),
// so the two tabs never disagree. It is a comparison of different play sessions, not a controlled test, and the page says so.
const Stats = require('../games/stats')

const PREFIX = 'fivem2:'

/** changes: [{ control, ts, undone }] -> { id, kind: 'gfx'|'ini'|'tweak', ts } of the newest change still in place, or null. */
function latestChange(changes) {
  let best = null
  for (const c of Array.isArray(changes) ? changes : []) {
    if (!c || c.undone || typeof c.control !== 'string' || !c.control.startsWith(PREFIX) || !(c.ts > 0)) continue
    if (!best || c.ts > best.ts) { const id = c.control.slice(PREFIX.length); best = { id, kind: id === 'gfx' || id === 'ini' ? id : 'tweak', ts: c.ts } }
  }
  return best
}

/** rows: FiveM session rows [{ startedAt, summary: { frames, avgFps, low1Fps } }] ->
 *  { state: 'none' (no change) | 'need' | 'ok', change, before, after, min, avgPct, lowPct, verdict } */
function evaluate(changes, rows) {
  const change = latestChange(changes)
  if (!change) return { state: 'none' }
  const list = (Array.isArray(rows) ? rows : [])
    .filter(r => r && r.summary && r.summary.frames >= Stats.MIN_FRAMES && r.summary.avgFps > 0)
    .map(r => ({ at: r.startedAt, avg: r.summary.avgFps, low1: r.summary.low1Fps > 0 ? r.summary.low1Fps : null }))
  if (!list.length) return { state: 'need', before: 0, after: 0, min: Stats.MIN_SIDE, change }
  return { ...Stats.impact({ list }, change.ts), change }
}

module.exports = { latestChange, evaluate }
