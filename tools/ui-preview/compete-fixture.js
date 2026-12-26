// Competitive Mode answers for the browser preview: a synthetic PC with seven games. The plan comes from the real planner
// (lib/compete/plan.js). Scenes: /app?cp=arming | live | result | nohistory (docs/COMPETE_EVIDENCE.md).
const Plan = require('../../lib/compete/plan')
const GAMES = [
  { id: 'steam:2807960', source: 'steam', name: 'Battlefield™ 6' },
  { id: 'steam:1938090', source: 'steam', name: 'Call of Duty®' },
  { id: 'xbox:Activision.CODBO6_x', source: 'xbox', name: 'Call of Duty® Black Ops 6' },
  { id: 'epic:Fortnite', source: 'epic', name: 'Fortnite' },
  { id: 'fivem', source: 'cfx', name: 'FiveM' },
  { id: 'steam:271590', source: 'steam', name: 'Grand Theft Auto V Legacy' },
  { id: 'steam:2073850', source: 'steam', name: 'THE FINALS' },
]
const CPUS = Array.from({ length: 16 }, (_, n) => ({ n, core: n >> 1, smt: n % 2 === 1 }))
const CHANGES = [{ key: 'ReflectionMSAA', from: '8', to: '0' }, { key: 'Shadow_ParticleShadows', from: 'true', to: 'false' }]

function steps(opts, ctx) {
  const facts = { form: 'desktop', dualCcdX3d: false, activePlan: { guid: Plan.BALANCED, name: 'Balanced' }, highPerfAvailable: true, coreKinds: ['skip0'], logical: 16, ramPct: 58,
    frames: true, guard: true, proof: ctx.cp === 'result' ? { levers: { power: 'keep' } } : null }
  const first = Plan.graphicsStep({ opts, premium: !!ctx.premium, gfx: { ok: true, changes: CHANGES }, attached: false })
  return (first ? [first] : []).concat(Plan.plan({ opts, facts, premium: !!ctx.premium }).steps)
}
const done = list => list.map(s => (s.state === 'apply' ? { ...s, ok: true } : s))

function liveFrame() {
  const t0 = Date.now()
  const cols = Array.from({ length: 120 }, (_, i) => {
    const med = 6.6 + Math.sin(i / 9) * 0.6, spike = i % 37 === 12 ? 22 : 0
    return [t0 - (120 - i) * 1000, Math.round(med * 10) / 10, Math.round((med - 0.8) * 10) / 10, Math.round((med + 1.6 + spike) * 10) / 10, 140, spike ? 'background' : null]
  })
  return { t: t0, fresh: true, fps: { avg: 151.4, low1: 92.2, low01: 61, medianMs: 6.6, p99Ms: 10.8, jitter: 0.08, smooth: 82 }, cols, mediaMs: 6.6, marks: [], delayMs: 14.2,
    limiter: { id: 'cpu', tone: 'warn', evidence: [] }, acts: [{ n: 'OneDrive', why: 'disk', cpu: 3, io: 24 }, { n: 'SearchIndexer', why: 'cpu', cpu: 9, io: 2 }],
    guard: { acting: true, held: 1 }, proof: { phase: 'testing', levers: ['power', 'services'], pairs: 3, of: 12, on: true } }
}

const receipt = ctx => ({ gameId: 'fivem', name: 'FiveM', why: 'game-closed', applied: 4, reverted: 4, at: Date.now(), played: true, seconds: 2310, steps: done(steps({}, ctx)),
  summary: { frames: 320000, avgFps: 158.6, low1Fps: 71.3, displayMs: 13.8, compare: { sessions: 6, metrics: { avg: { now: 158.6, usual: 146, of: 6, beats: 5 }, low1: { now: 71.3, usual: 38, of: 6, beats: 6 }, display: { now: 13.8, usual: 16.4, of: 6, beats: 5 } } } },
  guard: { acts: [{ n: 'OneDrive', times: 2, seconds: 41, cpu: 3, io: 24 }, { n: 'SearchIndexer', times: 1, seconds: 18, cpu: 9, io: 2 }] },
  proof: { phase: 'done', verdict: 'keep', levers: ['power'], avgPct: 3.1, lowPct: 7.4 },
  graphics: ctx.premium ? { state: 'restored', restored: ['ReflectionMSAA'], kept: [] } : null })

const push = (name, data, ms) => setTimeout(() => (globalThis.__previewEvents || (globalThis.__previewEvents = [])).push({ name, data }), ms)
const session = (opts, ctx, extra) => Object.assign({ state: 'running', gameId: 'fivem', name: 'FiveM', since: Date.now(), armed: true, recording: true, steps: done(steps(opts, ctx)) }, extra)

function respond(name, args, ctx) {
  const scene = ctx.cp
  switch (name) {
    case 'competeGames': return { ok: true, games: GAMES }
    case 'competeState': {
      const base = { ok: true, state: 'idle', premium: !!ctx.premium, cores: { ok: true, kinds: ['skip0'], logical: 16, cpus: CPUS }, last: 'fivem', opts: {}, results: {}, services: ['WSearch'] }
      if (scene === 'live') { push('onCompeteLive', liveFrame(), 600); return Object.assign(base, session({}, ctx)) }
      if (scene === 'arming') return Object.assign(base, session({}, ctx, { armed: false, steps: steps({}, ctx).map((s, i) => (i < 2 && s.state === 'apply' ? { ...s, ok: true } : s)) }))
      if (scene === 'result') base.results = { fivem: receipt(ctx) }
      return base
    }
    case 'competePreview': {
      const req = args[0] || {}
      return { ok: true, running: false, steps: steps(req.opts || {}, ctx), history: scene === 'nohistory' ? { sessions: 0 } : { sessions: 6, avg: 146, low1: 38, display: 16.4, side: 'cpu' } }
    }
    case 'competeStart': {
      const opts = (args[0] && args[0].opts) || {}
      push('onCompeteState', session(opts, ctx, { armed: false, steps: steps(opts, ctx) }), 800)
      push('onCompeteState', session(opts, ctx), 2200)
      push('onCompeteLive', liveFrame(), 2600)
      return { ok: true, state: 'waiting' }
    }
    case 'competeStop': { push('onCompeteEnded', receipt(ctx), 500); push('onCompeteState', { state: 'idle' }, 550); return { ok: true, state: 'idle' } }
    case 'competeBrowse': return { ok: false, canceled: true }
    case 'competeShortcut': return ctx.premium ? { ok: true } : { ok: false, reason: 'premium_required' }
    default: return undefined
  }
}
module.exports = { respond }
