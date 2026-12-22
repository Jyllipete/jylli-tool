// Replay answers for the browser preview: sessions built by the REAL recorder from synthetic frames. ?rp= on /app:  full | empty | old | fail
const Rec = require('../../lib/session-recorder')

const DAY = 86400000
function make(id, game, ago, frameMs, minutes, old) {
  let clock = Date.now() - ago
  const rec = Rec.createRecorder({ now: () => clock })
  rec.start({ gameId: game.toLowerCase(), gameName: game })
  for (let s = 0; s < minutes * 60; s++) {
    const dip = s % 97 === 40 ? 3 : 1, ms = frameMs * dip * (1 + 0.18 * Math.sin(s / 23))
    for (let t = 0; t < 1000; t += ms) { rec.onFrame(ms); rec.onSample({ display: ms * 2.2 + 1 }) }
    rec.onTelemetry({ 'gpu0.load': 88 + 10 * Math.sin(s / 31), 'cpu.load': 45 + 20 * Math.sin(s / 17), 'gpu0.temp.core': Math.min(86, 55 + s / 12), 'gpu0.power': 180 + 40 * Math.sin(s / 41) })
  }
  const out = rec.finish()
  out.id = id
  if (old) out.series = {}
  return out
}
let all = null
const gone = new Set()
const sessions = old => {
  if (!all) all = [make('aaaaaaaaaaa1', 'Counter-Strike 2', 3600000, 4.4, 24, false), make('aaaaaaaaaaa2', 'FiveM', DAY, 11, 55, false), make('aaaaaaaaaaa3', 'Counter-Strike 2', 2 * DAY, 5.1, 31, false), make('aaaaaaaaaaa4', 'A game with a very long name that has to be cut off somewhere', 9 * DAY, 16, 3, false)]
  return all.filter(s => !gone.has(s.id)).map(s => (old ? { ...s, series: {} } : s))
}

function respond(name, args, ctx) {
  const state = ctx.rp || 'full'
  switch (name) {
    case 'listSessions': {
      if (state === 'fail') return Promise.reject(new Error('read failed'))
      if (state === 'empty') return []
      return sessions(state === 'old').map(s => ({ id: s.id, game: s.game, startedAt: s.startedAt, durationSec: s.durationSec, summary: s.summary, hasTelemetry: true }))
    }
    case 'getSession': { const s = sessions(state === 'old').find(x => x.id === args[0]); return s ? { ok: true, session: s, advice: Rec.advice(s) } : { ok: false } }
    case 'replayDelete': gone.add(args[0]); return { ok: true }
    case 'gameRegressions': return { ok: true, findings: state === 'full' ? [{ gameId: 'cs2', name: 'Counter-Strike 2', since: Date.now() - 4 * DAY, sessions: { before: 5, after: 4 }, changed: ['driver'], from: { driver: '32.0.15.6094' }, to: { driver: '32.0.15.7216' }, drops: [{ metric: 'low1', pct: -11.4, before: 171, after: 151.5 }, { metric: 'display', pct: 8.2, before: 18.3, after: 19.8 }] }, { kind: 'faster', gameId: 'fivem', name: 'FiveM', since: Date.now() - 2 * DAY, sessions: { before: 4, after: 3 }, changed: ['changes'], added: ['tweak:gpu-hwsch', 'tweak:game-dvr'], removed: [], from: {}, to: {}, drops: [], gains: [{ metric: 'low1', pct: 9.1, before: 88, after: 96 }] }] : [] }
    case 'replayExport': return { ok: true, file: 'jylli-tool-session.json' }
    case 'replayOpenFolder': return { ok: true }
    default: return undefined
  }
}
module.exports = { respond }
