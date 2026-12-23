'use strict'
// Home "Play": which installed games to show and in what order, with the numbers recorded for them. Pure and UMD. No session, no numbers.
//   pick({ games: [{ id, name, source }], stats: lib/games/stats.byGame(), fav: [id], lastPlayed: { id: ts }, running: [id], canLaunch(game) })
;(function (root) {
  const MAX = 6

  function pick(input) {
    const i = input || {}
    const fav = new Set(i.fav || []), running = new Set(i.running || [])
    const rows = (i.games || []).map(g => {
      const s = (i.stats || {})[g.id] || null
      const last = Math.max((i.lastPlayed || {})[g.id] || 0, (s && s.last) || 0) || null
      return {
        id: g.id, name: g.name, source: g.source, fav: fav.has(g.id), running: running.has(g.id), last,
        sessions: s ? s.sessions : 0,
        avgFps: s && s.avgFps ? Math.round(s.avgFps) : null,
        low1Fps: s && s.low1Fps ? Math.round(s.low1Fps) : null,
        trend: s && s.trend && s.trend.length > 1 ? s.trend : [],
        canLaunch: i.canLaunch ? !!i.canLaunch(g) : false,
      }
    })
    rows.sort((a, b) => (b.running - a.running) || (b.fav - a.fav) || ((b.last || 0) - (a.last || 0)) || a.name.localeCompare(b.name))
    return { games: rows.slice(0, MAX), more: Math.max(0, rows.length - MAX) }
  }

  const api = { pick, MAX }
  root.JylliHomePlay = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
