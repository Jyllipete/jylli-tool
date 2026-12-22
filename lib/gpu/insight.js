'use strict'
// "In your games": what Jylli's own recordings say set the frame rate of each game, so nobody tunes a card that is not the limit.
// Uses the same rules as the session card (lib/session-recorder.advice) and says nothing a recording did not measure. Pure.
const { advice } = require('../session-recorder')

const MIN_SEC = 120          // shorter recordings are mostly loading screens and menus
const PER_GAME = 5           // newest recordings per game that decide its answer
const GAMES = 6
const VERDICT = { 'frame-gpu': 'gpu', 'gpu-bound': 'gpu', 'frame-cpu': 'cpu', 'cpu-bound': 'cpu', 'fps-held': 'held' }

const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
const r1 = v => (v == null ? null : Math.round(v * 10) / 10)

/**
 * sessions: full recordings, newest first. -> [{ id, name, count, last, avgFps, low1Fps, verdict: 'gpu'|'cpu'|'held'|'mixed'|'unknown',
 *   share (of the judged recordings that agree), hot, stutter }] for the most recently played games.
 */
function perGame(sessions) {
  const games = new Map()
  for (const s of sessions || []) {
    if (!s || !s.game || !s.summary || !(s.durationSec >= MIN_SEC)) continue
    const key = s.game.id || s.game.name
    let g = games.get(key)
    if (!g) { if (games.size >= GAMES) continue; games.set(key, (g = { id: key, name: s.game.name || key, list: [] })) }
    if (g.list.length < PER_GAME) g.list.push(s)
  }
  return [...games.values()].map(g => {
    const notes = g.list.map(s => { try { return advice(s) } catch { return [] } })
    const votes = {}
    for (const n of notes) { const hit = n.find(a => VERDICT[a.id]); if (hit) votes[VERDICT[hit.id]] = (votes[VERDICT[hit.id]] || 0) + 1 }
    const ranked = Object.entries(votes).sort((a, b) => b[1] - a[1])
    const judged = ranked.reduce((n, [, v]) => n + v, 0)
    const verdict = !judged ? 'unknown' : ranked[1] && ranked[1][1] === ranked[0][1] ? 'mixed' : ranked[0][0]
    const often = id => notes.filter(n => n.some(a => a.id === id)).length * 2 > g.list.length
    return {
      id: g.id, name: g.name, count: g.list.length, last: g.list[0].startedAt,
      avgFps: r1(mean(g.list.map(s => s.summary.avgFps).filter(v => v > 0))), low1Fps: r1(mean(g.list.map(s => s.summary.low1Fps).filter(v => v > 0))),
      verdict, share: judged && verdict !== 'mixed' ? Math.round(ranked[0][1] / judged * 100) : null, hot: often('gpu-hot'), stutter: often('stutter'),
    }
  })
}

module.exports = { perGame, MIN_SEC, PER_GAME, GAMES }
