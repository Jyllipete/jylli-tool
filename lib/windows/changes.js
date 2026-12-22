'use strict'
// What changed between two readings of Windows that Jylli did not change itself. Pure.
// The Windows build is stored with each reading, so the page can say "since the update to build X": that is timing, never a proven cause.

const MAX = 40
const side = s => (s === 'all' ? 'set' : s === 'none' || s === 'some' ? 'unset' : null)   // unread and absent say nothing

/** detect.evaluate() result -> { id: 'set'|'unset' } */
function snapshot(evaluated) {
  const o = {}
  for (const [id, v] of Object.entries(evaluated || {})) { const s = side(v.state); if (s) o[id] = s }
  return o
}

/**
 * prev = { when, build, states }, next = the same for this reading, ours = Set of ids Jylli changed since prev.when,
 * log = earlier changes. -> the new log, newest first. A switch that went back to where it was drops out.
 */
function update(log, prev, next, ours = new Set()) {
  let out = Array.isArray(log) ? log.filter(c => !ours.has(c.id)) : []
  if (!prev || !prev.states) return out
  for (const [id, to] of Object.entries(next.states)) {
    const from = prev.states[id]
    if (!from || from === to || ours.has(id)) continue
    const earlier = out.find(c => c.id === id)
    out = out.filter(c => c.id !== id)
    if (earlier && earlier.from === to) continue
    out.unshift({ id, from: earlier ? earlier.from : from, to, at: next.when, buildFrom: earlier ? earlier.buildFrom : prev.build || null, buildTo: next.build || null })
  }
  return out.slice(0, MAX)
}

module.exports = { snapshot, update, MAX }
