'use strict'
// Game settings fitted to the PC: never raised, quality only lowered when the game falls short of the screen.
const test = require('node:test')
const assert = require('node:assert')
const F = require('../lib/gameconfig/fit')
const controls = require('../lib/auto-opti/controls')
const ao = require('../lib/auto-opti')
const P = require('./fixtures/auto-opti/profiles').P

const U = '/Script/FortniteGame.FortGameUserSettings|'
const strong = { width: 2560, height: 1440, hz: 165, vramMB: 12288 }
const rows = [
  { key: U + 'bUseVSync', current: 'True', rec: 'False', recOpen: true, why: 'vsync' },
  { key: U + 'FrameRateLimit', current: '60.000000' },
  { key: U + 'sg.ShadowQuality', current: '3' },
  { key: U + 'sg.TextureQuality', current: '3' },
  { key: U + 'ResolutionSizeX', current: '2560' },
]
const keys = r => r.items.map(i => i.key.split('|')[1])

test('a game that already reaches the refresh rate keeps its picture', () => {
  assert.deepStrictEqual(keys(F.fit(rows, strong, 200)), ['bUseVSync', 'FrameRateLimit'])
})

test('a game that falls short gets one step off the costly settings, never textures or resolution', () => {
  const r = F.fit(rows, strong, 100)
  assert.deepStrictEqual(keys(r), ['bUseVSync', 'FrameRateLimit', 'sg.ShadowQuality'])
  assert.deepStrictEqual(r.items.at(-1), { key: U + 'sg.ShadowQuality', from: '3', to: '2', why: 'quality' })
})

test('with no recorded FPS the card is only helped when the screen clearly asks too much', () => {
  assert.strictEqual(F.basisOf(strong), 'estimate-ok')
  assert.strictEqual(F.basisOf({ ...strong, vramMB: 4096 }), 'estimate-short')
  assert.strictEqual(F.basisOf({ width: 1920, height: 1080, hz: 60, integrated: true }), 'estimate-ok')
  assert.strictEqual(F.basisOf({ ...strong, vramMB: 0 }), 'estimate-ok')
})

test('nothing is ever raised', () => {
  const low = [{ key: U + 'sg.ShadowQuality', current: '0' }, { key: 'setting.msaa_samples', current: '2' }, { key: 'renderDistance', current: '8' }, { key: 'maxFps', current: '260' }]
  assert.deepStrictEqual(F.fit(low, { ...strong, vramMB: 2048 }, 30).items, [])
})

const withGames = () => {
  const p = P.healthy()
  p.gameConfigs = [{ id: 'fortnite', name: 'Fortnite', rows, running: false }, { id: 'cs2', name: 'Counter-Strike 2', rows: [], running: false }]
  return p
}

test('games with something to gain are offered as one Premium item, and the plan carries the exact changes', () => {
  const f = ao.findings.findings(withGames(), { useCase: 'fps' }).find(x => x.id === 'game-settings')
  assert.ok(f.premium && f.defaultOn)
  assert.deepStrictEqual(f.detail.games.map(g => g.id), ['fortnite'])
  assert.strictEqual(ao.plan.plan([f], { premium: false }).steps.length, 0)
  const step = ao.plan.plan([f], { premium: true }).steps[0]
  assert.deepStrictEqual(step.params.games, [{ id: 'fortnite', changes: Object.fromEntries(f.detail.games[0].items.map(i => [i.key, i.to])) }])
})

test('the control applies each game through the game settings service and reports what changed', async () => {
  const calls = []
  const gameconfig = { apply: async (id, changes, meta) => { calls.push([id, changes, meta]); return { ok: true, changed: [{ key: 'k', from: '1', to: '0' }] } } }
  const r = await controls.CONTROLS['game-fit']({ params: { games: [{ id: 'fortnite', changes: { k: '0' } }] }, gameconfig })
  assert.strictEqual(r.status, 'ok')
  assert.deepStrictEqual(calls, [['fortnite', { k: '0' }, {}]])
  assert.strictEqual(r.changed[0].game, 'fortnite')
})

test('FiveM: invisible fixes are free, graphics are lowered only when asked', async () => {
  const written = []
  const fivem = { read: async () => ({ ok: true, path: 'p', vals: { MotionBlurStrength: '1.000000', ShadowQuality: '3' } }), vramMB: async () => 12288,
    backup: () => ({ file: 'b', sha: 's' }), write: async c => { written.push(c); return { ok: true } }, hash: () => 'h' }
  await controls.fivemSettings({ fivem, params: { quality: false } })
  await controls.fivemSettings({ fivem, params: { quality: true } })
  assert.deepStrictEqual(Object.keys(written[0]), ['MotionBlurStrength'])
  assert.deepStrictEqual(Object.keys(written[1]).sort(), ['MotionBlurStrength', 'ShadowQuality'])
})

test('the power limit: Maximum only, never ticked, journaled with the run', async () => {
  const ao = require('../lib/auto-opti')
  const { P } = require('./fixtures/auto-opti/profiles')
  const p = P.cluttered(); p.gpuPower = { supported: true, active: false, current: 200, default: 200, max: 240, min: 100 }
  const max = ao.findings.findings(p, { useCase: 'fps', intensity: 'max' })
  const f = max.find(x => x.id === 'gpu-power')
  assert.ok(f && f.premium && !f.defaultOn)
  assert.ok(!ao.findings.findings(p, { useCase: 'fps' }).some(x => x.id === 'gpu-power'))
  const plan = ao.plan.plan(max, { premium: true, intensity: 'max', include: ['gpu-power'] })
  assert.deepStrictEqual(plan.steps.find(s => s.findingId === 'gpu-power').params, { watts: 240 })
  const noted = []
  const r = await require('../lib/auto-opti/controls').gpuPower({ params: { watts: 240 }, rec: { note: c => noted.push(c) },
    powerLimit: { set: async q => { q.record({ changes: [{ kind: 'gpu-power-limit' }] }); return { ok: true, before: 200, after: q.watts } } } })
  assert.strictEqual(r.status, 'ok')
  assert.deepStrictEqual([noted.length, r.changed[0].to], [1, 240])
})
