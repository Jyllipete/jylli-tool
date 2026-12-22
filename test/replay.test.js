'use strict'
const test = require('node:test')
const assert = require('node:assert')
const os = require('os'), path = require('path'), fs = require('fs')
const P = require('../js/replay/pure')
const R = require('../lib/session-recorder')

const row = (id, game, startedAt, avgFps, low1Fps) => ({ id, game: { id: game, name: game }, startedAt, durationSec: 600, summary: { avgFps, low1Fps } })

test('compare: the newest earlier session of the same game', () => {
  const list = [row('c', 'cs2', 300, 220, 90), row('x', 'apex', 250, 90, 40), row('b', 'cs2', 200, 200, 100), row('a', 'cs2', 100, 100, 50)]
  const r = P.compare(list[0], list)
  assert.equal(r.prev.id, 'b')
  assert.deepEqual([r.avg.diff, r.avg.pct, r.low1.diff, r.low1.pct], [20, 10, -10, -10])
  assert.equal(P.direction(r.avg), 'up'); assert.equal(P.direction(r.low1), 'down')
  assert.equal(P.direction(P.delta(101, 100)), 'same')
  assert.equal(P.compare(list[3], list), null)
  assert.equal(P.compare(list[1], list), null)
  assert.equal(P.delta(null, 100), null); assert.equal(P.delta(100, 0), null)
})

test('chart scales: round tops, few ticks, readable clock', () => {
  assert.deepEqual(P.fpsScale(0).top >= 60, true)
  for (const v of [30, 143, 240, 500, 900]) { const s = P.fpsScale(v); assert.ok(s.top >= v && s.ticks.length <= 8 && s.ticks.at(-1) === s.top, String(v)) }
  assert.ok(P.timeTicks(3600).length <= 7); assert.deepEqual(P.timeTicks(45), [0, 10, 20, 30, 40])
  assert.equal(P.clock(65), '1:05'); assert.equal(P.clock(3725), '1:02:05')
  assert.deepEqual(P.duration(30), { n: 30, unit: 'min' }); assert.deepEqual(P.duration(120), { n: '2.0', unit: 'h' })
})

test('series that were not recorded are not offered', () => {
  const s = { series: { 'gpu0.load': [null, 50], 'cpu.load': [null, null] } }
  assert.equal(P.recorded(s, 'gpu0.load'), true); assert.equal(P.recorded(s, 'cpu.load'), false); assert.equal(P.recorded({}, 'cpu.load'), false)
  assert.equal(P.valueAt(s, 'gpu0.load', 9), null)
})

test('advice works on an old recording that has no series at all', () => {
  assert.deepEqual(R.advice({ summary: { avgFps: 100, low1Fps: 90 } }), [])
  assert.equal(R.advice({ series: { 'gpu0.load': [1] }, summary: { avgFps: 100, low1Fps: 10 } })[0].id, 'stutter')
})

test('storage: broken files are skipped, delete checks the id', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-'))
  const good = { v: 1, id: 'aaaaaaaaaaaa', game: { name: 'G' }, startedAt: 1, durationSec: 2, summary: { avgFps: 1 }, bins: [], series: {}, seconds: 0 }
  fs.writeFileSync(path.join(dir, good.id + '.json'), JSON.stringify(good))
  fs.writeFileSync(path.join(dir, 'bbbbbbbbbbbb.json'), '{ torn')
  fs.writeFileSync(path.join(dir, 'cccccccccccc.json'), '{"id":"cccccccccccc"}')
  assert.deepEqual(R.list(dir, fs, path).map(s => s.id), [good.id])
  assert.deepEqual(R.list(dir, fs, path).map(s => s.id), [good.id])
  assert.equal(R.remove(dir, '../x', fs, path), false)
  assert.equal(R.remove(dir, good.id, fs, path), true)
  assert.equal(R.remove(dir, good.id, fs, path), true)
  assert.deepEqual(R.list(dir, fs, path), [])
})

test('both languages match and every new text exists', () => {
  const load = l => { global.LANG = { en: {}, fi: {} }; const f = require.resolve('../js/lang/replay-' + l + '.js'); delete require.cache[f]; require(f); return global.LANG[l].replay2 }
  const en = load('en'), fi = load('fi')
  assert.deepEqual(Object.keys(en).sort(), Object.keys(fi).sort())
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'pages', 'gaming-replay.js'), 'utf8')
  for (const m of src.matchAll(/\bT\('([A-Za-z0-9_]+)'(?=[,)])/g)) assert.ok(m[1] in en, 'missing ' + m[1])
})

test('the comparison says what changed between the two sessions', () => {
  const P = require('../js/replay/pure')
  const s = (id, at, env) => ({ id, startedAt: at, game: { id: 'fivem' }, summary: { avgFps: 100, low1Fps: 60 }, env })
  const prev = s('a', 1, { driver: '1', hz: 165, res: null })
  assert.deepStrictEqual(P.compare(s('b', 2, { driver: '2', hz: 165, res: '1920x1080' }), [prev]).changes, [{ key: 'driver', from: '1', to: '2' }])
  assert.deepStrictEqual(P.compare(s('b', 2, prev.env), [prev]).changes, [])
  assert.strictEqual(P.compare(s('b', 2, undefined), [prev]).changes, null)
})
