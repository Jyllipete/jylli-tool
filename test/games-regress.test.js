'use strict'
// The regression watch: silent unless a game is clearly slower or faster after a change, and it blames one thing only when one thing changed.
const test = require('node:test')
const assert = require('node:assert')
const R = require('../lib/games/regress')
const Rec = require('../lib/session-recorder')
const Env = require('../lib/games/env')

const DAY = 86400000, NOW = 100 * DAY
const env = over => ({ driver: '32.0.15.1', build: '10.0.26200.1', gameVersion: '1.0', res: '2560x1440', hz: 165, tweaks: 'aaaa', ...over })
/** list: [[low1, envOverrides]] oldest first, one a day, ending yesterday. */
const rows = list => list.map(([low1, over], i) => ({ id: 's' + i, gameId: 'cs2', name: 'CS2', at: NOW - (list.length - i) * DAY, frames: 5000, avg: low1 * 1.5, low1, display: 20, env: env(over) }))
const NEW = { driver: '32.0.15.2' }

test('a clear drop after a driver update names the driver', () => {
  const [f] = R.check(rows([[120], [122], [119], [121], [100, NEW], [103, NEW], [101, NEW], [99, NEW]]), NOW)
  assert.strictEqual(f.gameId, 'cs2')
  assert.deepStrictEqual(f.changed, ['driver'])
  assert.deepStrictEqual([f.from.driver, f.to.driver], ['32.0.15.1', '32.0.15.2'])
  assert.strictEqual(f.drops[0].metric, 'low1')
  assert.ok(f.drops[0].pct < -10)
})

test('two changes at once are both listed, so neither is singled out', () => {
  const two = { ...NEW, build: '10.0.26200.2' }
  assert.deepStrictEqual(R.check(rows([[120], [122], [119], [121], [100, two], [103, two], [101, two], [99, two]]), NOW)[0].changed, ['driver', 'build'])
})

test('it stays silent without a change, with too few sessions, with or a small or noisy difference', () => {
  const quiet = list => assert.deepStrictEqual(R.check(rows(list), NOW), [])
  quiet([[120], [122], [119], [121], [100], [103], [101], [99]])                               // nothing changed
  quiet([[120], [122], [119], [121], [100, NEW], [103, NEW], [101, NEW]])          // three sessions after
  quiet([[120], [122], [119], [121], [118, NEW], [119, NEW], [117, NEW], [118, NEW]])               // 2 %
  quiet([[120], [90], [125], [118], [95, NEW], [121, NEW], [96, NEW], [117, NEW]])                  // overlaps the old range
  assert.deepStrictEqual(R.check(rows([[120], [122], [119], [121], [100, NEW], [103, NEW], [101, NEW], [99, NEW]]), NOW + 60 * DAY), [])   // old news
})

test('a value that could not be read is not a change', () => {
  const blank = { driver: null }
  assert.deepStrictEqual(R.check(rows([[120], [122], [119], [121], [100, blank], [103, blank], [101, blank], [99, blank]]), NOW), [])
})

test('more delay after an update is a finding too', () => {
  const list = rows([[120], [120], [120], [120], [120, NEW], [120, NEW], [120, NEW], [120, NEW]])
  list.forEach((r, i) => { r.display = i < 4 ? 20 + i * 0.1 : 24 + i * 0.1 })
  assert.strictEqual(R.check(list, NOW)[0].drops[0].metric, 'display')
})

test('the permutation test is exact', () => {
  assert.strictEqual(R.pValue([10, 11, 12], [1, 2, 3], 'up'), 1 / 20)
  assert.strictEqual(R.pValue([1, 2, 3], [10, 11, 12], 'down'), 1 / 20)
})

test('a recording carries its surroundings and delay into the index', () => {
  const rec = Rec.createRecorder({ now: () => NOW })
  rec.start({ gameId: 'cs2', gameName: 'CS2' })
  rec.setEnv({ driver: '1', tweaks: 'x' })
  for (let i = 0; i < 700; i++) { rec.onFrame(7); rec.onSample({ display: 20, input: i < 10 ? 30 : null, cpuBusy: 4, gpuBusy: 6 }) }
  const s = rec.finish()
  assert.strictEqual(s.summary.displayMs, 20)
  assert.strictEqual(s.summary.gpuBusyMs, 6)
  assert.ok(!('inputMs' in s.summary), 'ten input readings are too few')
  const row = R.indexRow(s)
  assert.deepStrictEqual([row.gameId, row.display, row.env.driver], ['cs2', 20, '1'])
  assert.strictEqual(R.indexRow({ ...s, env: undefined }), null)
  assert.deepStrictEqual(R.addRow([row], row).length, 1)
  assert.deepStrictEqual(R.removeRow([row], row.id), [])
})

test('the surroundings query is read back', () => {
  const x = Env.parse('DRV|32.0.15.7283|NVIDIA GeForce RTX 5070\r\nUBR|8246\r\nVER|1.2.3\r\n')
  assert.deepStrictEqual(x, { driver: '32.0.15.7283', gpu: 'NVIDIA GeForce RTX 5070', ubr: '8246', gameVersion: '1.2.3' })
  assert.deepStrictEqual(Env.parse(''), { driver: null, gpu: null, ubr: null, gameVersion: null })
  assert.ok(Env.script('1; calc').includes('if (0 -gt 0)'), 'only a whole number reaches the script')
  assert.notStrictEqual(Env.tweakHash({ tweak_a: 'applied' }), Env.tweakHash({ tweak_a: 'applied', tweak_b: 'applied' }))
  assert.strictEqual(Env.tweakHash({ tweak_a: 'applied', tweak_b: 'restored' }), Env.tweakHash({ tweak_a: 'applied' }))
})

test('a clear gain after a change is reported as one', () => {
  const [f] = R.check(rows([[100], [101], [102], [101], [120, NEW], [121, NEW], [122, NEW], [121, NEW]]), NOW)
  assert.deepStrictEqual([f.kind, f.drops, f.gains[0].metric, f.changed], ['faster', [], 'low1', ['driver']])
})

test('changes made anywhere in the app are named, and a journal entry ageing out is not an undo', () => {
  const at = NOW - 40 * DAY
  const before = { changes: { 'win2:gamemode': at }, tweaks: 'a' }, after = { changes: { 'win2:gamemode': at, 'gpu2:mpo': NOW - 4 * DAY }, tweaks: 'b' }
  const [f] = R.check(rows([[120, before], [122, before], [119, before], [121, before], [100, after], [103, after], [101, after], [99, after]]), NOW)
  assert.deepStrictEqual([f.changed, f.added, f.removed], [['changes'], ['gpu2:mpo'], []])
  assert.deepStrictEqual(R.changeDiff({ changes: { a: NOW - 95 * DAY } }, { changes: {} }, NOW), { added: [], removed: [] })
  assert.deepStrictEqual(R.changeDiff({ changes: { a: NOW - DAY } }, { changes: {} }, NOW), { added: [], removed: ['a'] })
  assert.deepStrictEqual(R.changeDiff({}, { changes: { a: NOW } }, NOW), { added: [], removed: [] })   // not recorded proves nothing
})

test('only changes still in place and meant to last are recorded', () => {
  const e = (control, ts, more) => ({ control, ts, action: 'apply', via: 'manual', result: 'ok', ...more })
  const got = Env.activeChanges([e('gpu2:mpo', 5), e('pulse:power', 6), e('compete:priority', 7), e('win2:x', 4, { undoneBy: 'z' }), e('net2:y', 3, { via: 'game-watcher' }), { tweakId: 'hpet', ts: 2, action: 'apply' }, e('gpu2:mpo', 1)])
  assert.deepStrictEqual(got, { 'gpu2:mpo': 5, 'tweak:hpet': 2 })
})
