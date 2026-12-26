'use strict'
// "Did an update make this game slower?" Pure. Compares the recorded sessions before and after something changed (driver, Windows,
// the game, screen, applied tweaks). It speaks only when the drop is large and unlikely to be chance, and names one cause only when
// exactly one thing changed. It never changes anything. docs/TUNER_EVIDENCE.md.

const MIN_SIDE = 4            // sessions needed on each side
const MAX_SIDE = 10
const MIN_FRAMES = 600        // a shorter session is not a measurement
const MIN_CHANGE = 0.05       // smaller than this is ordinary difference between sessions
// Share of random splits that look as bad. 5 % shared between the three measures: each gets its own chance to cry wolf.
// 4 against 4 (1 split in 70) can still pass it; in simulation with 10 % session noise a false "slower" stays near 5 %.
const ALPHA = 0.05 / 3
const MAX_AGE = 30 * 86400000
const MAX_ROWS = 600
const KEYS = ['driver', 'build', 'gameVersion', 'res', 'hz', 'tweaks']
const METRICS = [{ key: 'low1', better: 'up' }, { key: 'avg', better: 'up' }, { key: 'display', better: 'down' }]

const num = v => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)

/** The few numbers kept for long-term comparison (the recordings themselves are pruned after 50). null when the session says nothing. */
function indexRow(s) {
  if (!s || !s.id || !s.game || !s.env || !s.summary) return null
  const m = s.summary
  return { id: s.id, gameId: s.game.id, name: s.game.name, at: s.startedAt, frames: m.frames, avg: num(m.avgFps), low1: num(m.low1Fps), display: num(m.displayMs), env: s.env }
}

function addRow(rows, row, max = MAX_ROWS) {
  const list = (Array.isArray(rows) ? rows : []).filter(r => r && (!row || r.id !== row.id))
  if (row) list.push(row)
  return list.sort((a, b) => a.at - b.at).slice(-max)
}
const removeRow = (rows, id) => (Array.isArray(rows) ? rows : []).filter(r => r && r.id !== id)

const JOURNAL_AGE = 89 * 86400000   // the journal drops entries after 90 days: one that old disappearing is not an undo

/** Changes made and taken back between two sessions' surroundings (env.changes, lib/games/env.js). Unrecorded proves nothing. */
function changeDiff(a, b, at = Date.now()) {
  if (!a.changes || !b.changes) return { added: [], removed: [] }
  return {
    added: Object.keys(b.changes).filter(k => !(k in a.changes)),
    removed: Object.keys(a.changes).filter(k => !(k in b.changes) && at - a.changes[k] < JOURNAL_AGE),
  }
}

// A value one side could not read proves no change.
const same = (a, b, at) => { const d = changeDiff(a, b, at); return !d.added.length && !d.removed.length && KEYS.every(k => a[k] == null || b[k] == null || a[k] === b[k]) }
const mean = a => a.reduce((x, y) => x + y, 0) / a.length

/** Exact one-sided permutation test: the share of all splits whose second group is at least this much worse. */
function pValue(before, after, better) {
  const all = [...before, ...after], n = all.length, k = after.length, total = all.reduce((x, y) => x + y, 0)
  const sign = better === 'up' ? -1 : 1
  const worse = sum => sign * (sum / k - (total - sum) / (n - k))
  const seen = worse(after.reduce((x, y) => x + y, 0))
  let hits = 0, count = 0
  const walk = (from, left, sum) => {
    if (!left) { count++; if (worse(sum) >= seen - 1e-9) hits++; return }
    for (let i = from; i <= n - left; i++) walk(i + 1, left - 1, sum + all[i])
  }
  walk(0, k, 0)
  return hits / count
}

/** One game's rows, oldest first -> a finding or null. */
function checkGame(rows, now) {
  const all = rows.filter(r => r.env && r.frames >= MIN_FRAMES)
  // A Competitive Mode graphics level changes the frame rate by itself: sessions are only compared with sessions on the same level
  const level = all.length ? all[all.length - 1].env.gfx || null : null
  const list = all.filter(r => (r.env.gfx || null) === level)
  if (list.length < MIN_SIDE * 2) return null
  let i = list.length - 1
  const latest = list[i]
  if (now - latest.at > MAX_AGE) return null
  while (i > 0 && same(list[i - 1].env, latest.env, latest.at)) i--
  if (i === 0) return null                                   // nothing changed
  const after = list.slice(i).slice(-MAX_SIDE), prev = list[i - 1]
  let j = i - 1
  while (j > 0 && same(list[j - 1].env, prev.env, prev.at)) j--
  const before = list.slice(j, i).slice(-MAX_SIDE)
  if (before.length < MIN_SIDE || after.length < MIN_SIDE) return null

  const drops = [], gains = []
  for (const d of METRICS) {
    const b = before.map(r => r[d.key]).filter(v => v != null), a = after.map(r => r[d.key]).filter(v => v != null)
    if (b.length < MIN_SIDE || a.length < MIN_SIDE) continue
    const change = (mean(a) - mean(b)) / mean(b)
    const worse = d.better === 'up' ? -change : change
    // the same test in the other direction: did it get better?
    const gain = worse < 0
    if (Math.abs(worse) < MIN_CHANGE || pValue(b, a, gain ? (d.better === 'up' ? 'down' : 'up') : d.better) > ALPHA) continue
    ;(gain ? gains : drops).push({ metric: d.key, pct: Math.round(change * 1000) / 10, before: Math.round(mean(b) * 10) / 10, after: Math.round(mean(a) * 10) / 10 })
  }
  if (!drops.length && !gains.length) return null
  const first = list[i].env
  const { added, removed } = changeDiff(prev.env, first, list[i].at)
  const listed = added.length || removed.length
  // the old tweak switches are in the journal too: named there, not counted twice
  const changed = KEYS.filter(k => prev.env[k] != null && first[k] != null && prev.env[k] !== first[k] && !(listed && k === 'tweaks'))
  if (listed) changed.push('changes')
  return {
    kind: drops.length ? 'slower' : 'faster', gameId: latest.gameId, name: latest.name, since: list[i].at, sessions: { before: before.length, after: after.length }, drops, gains, changed, added, removed,
    from: Object.fromEntries(changed.map(k => [k, prev.env[k]])), to: Object.fromEntries(changed.map(k => [k, first[k]])),
  }
}

/** One session against the same game's earlier sessions without Competitive Mode: the usual values, and how many of them this one
 *  beats. Sessions are not a controlled test (other maps, other servers), so it says "higher than in N of M", never a percentage of
 *  certainty. -> null when there is nothing to compare with. */
function against(rows, sessionId, max = MAX_SIDE) {
  const list = addRow(rows, null)
  const row = list.find(r => r.id === sessionId)
  if (!row || row.frames < MIN_FRAMES) return null
  const base = list.filter(r => r.gameId === row.gameId && r.at < row.at && r.frames >= MIN_FRAMES && !(r.env && r.env.compete)).slice(-max)
  if (!base.length) return null
  const middle = a => { const x = [...a].sort((p, q) => p - q), h = x.length >> 1; return x.length % 2 ? x[h] : (x[h - 1] + x[h]) / 2 }
  const metrics = {}
  for (const d of METRICS) {
    const values = base.map(r => r[d.key]).filter(v => v != null)
    if (!values.length || row[d.key] == null) continue
    metrics[d.key] = { now: row[d.key], usual: Math.round(middle(values) * 10) / 10, of: values.length, beats: values.filter(v => (d.better === 'up' ? row[d.key] > v : row[d.key] < v)).length }
  }
  return { sessions: base.length, metrics }
}

/** All games whose latest sessions are clearly slower, or clearly faster, than the ones before the last change. */
function check(rows, now = Date.now()) {
  const games = new Map()
  for (const r of addRow(rows, null)) { if (!games.has(r.gameId)) games.set(r.gameId, []); games.get(r.gameId).push(r) }
  return [...games.values()].map(g => checkGame(g, now)).filter(Boolean).sort((a, b) => b.since - a.since)
}

module.exports = { MIN_SIDE, MIN_FRAMES, MIN_CHANGE, KEYS, changeDiff, indexRow, addRow, removeRow, pValue, check, against }
