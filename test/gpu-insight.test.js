const test = require('node:test')
const assert = require('node:assert')
const insight = require('../lib/gpu/insight')

const rec = (game, startedAt, o = {}) => ({ game: { id: game, name: game.toUpperCase() }, startedAt, durationSec: o.sec || 600, series: o.series || {}, summary: { avgFps: o.fps || 100, low1Fps: o.low || 80, cpuBusyMs: o.cpu, gpuBusyMs: o.gpu }, env: o.env })

test('each game is judged by what its recordings measured, newest games first', () => {
  const out = insight.perGame([
    rec('race', 9, { fps: 100, gpu: 9.5, cpu: 4 }), rec('race', 8, { fps: 100, gpu: 9.6, cpu: 4 }), rec('race', 7, { fps: 100, gpu: 3, cpu: 8 }),
    rec('town', 6, { fps: 60, gpu: 5, cpu: 14 }),
    rec('cards', 5, { fps: 60, gpu: 3, cpu: 3, env: { hz: 165 } }),
    rec('old', 4, {}),
    rec('menu', 3, { sec: 30, gpu: 9.9 }),
  ])
  assert.deepStrictEqual(out.map(g => [g.id, g.verdict]), [['race', 'gpu'], ['town', 'cpu'], ['cards', 'held'], ['old', 'unknown']])
  assert.strictEqual(out[0].share, 67); assert.strictEqual(out[0].count, 3); assert.strictEqual(out[0].last, 9)
})
test('two answers that tie are "mixed"; nothing recorded is an empty list; a broken file is skipped', () => {
  const out = insight.perGame([rec('a', 2, { fps: 100, gpu: 9.5, cpu: 3 }), rec('a', 1, { fps: 60, gpu: 4, cpu: 14 }), null, { game: {} }])
  assert.strictEqual(out[0].verdict, 'mixed'); assert.strictEqual(out[0].share, null); assert.strictEqual(out.length, 1)
  assert.deepStrictEqual(insight.perGame([]), [])
})
