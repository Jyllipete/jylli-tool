'use strict'
// Home "Since your last visit": only things that were recorded between then and now. A line exists only with evidence behind it. Pure and UMD.
//   visit(prev, now, fresh) -> { visit: { seenAt, since }, isNew }   fresh = the first look since the app started
//   digest({ since, now, sessions, history, score, drift, envBefore, envNow, regression, restoreAt, journal }) -> [{ id, at?, vars, to? }]
;(function (root) {
  const AWAY_MS = 30 * 60000
  const MAX = 5
  const num = n => typeof n === 'number' && Number.isFinite(n)
  // changes Jylli made without a click on this screen
  const AUTO = { 'game-watcher': true, scheduler: true, 'safety-revert': true }

  function visit(prev, now, fresh) {
    const seen = prev && num(prev.seenAt) ? prev.seenAt : null
    const isNew = !!fresh || seen == null || now - seen >= AWAY_MS
    const since = isNew ? seen : prev.since != null ? prev.since : null
    return { visit: { seenAt: now, since }, isNew }
  }

  function digest(input) {
    const i = input || {}, since = i.since
    if (!num(since)) return []
    const out = []

    const played = (i.sessions || []).filter(s => s && num(s.startedAt) && s.startedAt > since)
    if (played.length) {
      const by = {}
      for (const s of played) {
        const name = (s.game && (s.game.name || s.game.id)) || ''
        by[name] = (by[name] || 0) + Math.max(0, s.durationSec || 0)
      }
      const names = Object.keys(by).sort((a, b) => by[b] - by[a])
      const minutes = Math.round(names.reduce((a, n) => a + by[n], 0) / 60)
      if (minutes > 0) out.push({ id: names.length > 1 ? 'playedMany' : 'played', vars: { name: names[0], n: names.length - 1, min: minutes }, to: 'replay' })
    }

    const before = (i.history || []).filter(e => e && num(e.ts) && num(e.score) && e.ts <= since).pop()
    if (before && num(i.score) && i.score !== before.score) out.push({ id: i.score > before.score ? 'scoreUp' : 'scoreDown', vars: { from: before.score, to: i.score } })

    if (i.drift && i.drift.count > 0 && i.drift.checkedAt > since) out.push({ id: 'drift', vars: { n: i.drift.count } })

    const a = i.envBefore || {}, b = i.envNow || {}
    if (a.driver && b.driver && a.driver !== b.driver) out.push({ id: 'driver', vars: { driver: b.driver } })
    if (a.build && b.build && a.build !== b.build) out.push({ id: 'windows', vars: { build: b.build } })

    const r = i.regression
    if (r && r.drops && r.drops.length && num(r.since) && r.since > since) out.push({ id: 'slower', vars: { name: r.name }, to: 'replay' })

    const auto = (i.journal || []).filter(e => e && num(e.ts) && e.ts > since && e.action === 'apply' && e.result !== 'error' && AUTO[e.via])
    if (auto.length) out.push({ id: 'auto', vars: { n: auto.length }, to: 'history' })

    if (num(i.restoreAt) && i.restoreAt > since) out.push({ id: 'restore', at: i.restoreAt, vars: {}, to: 'restore' })
    return out.slice(0, MAX)
  }

  const api = { visit, digest, AWAY_MS, MAX }
  root.JylliHomeDigest = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
