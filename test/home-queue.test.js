const test = require('node:test')
const assert = require('node:assert')
const Q = require('../lib/home/queue')
const Moves = require('../lib/home/moves')

const DAY = 86400000
const NOW = Date.UTC(2026, 11, 23, 12)
const facts = (over = {}) => ({
  now: NOW, restore: { level: 'stale' }, diag: { findings: [], takenAt: NOW - DAY }, drift: { count: 2, ids: ['a', 'b'] },
  autoOpti: { lastAt: NOW - DAY }, cleanup: { reclaimableBytes: 4e9, scanTs: NOW - 3600e3 }, debloat: { safe: 9 }, isAdmin: true, game: null, ...over,
})
const planFor = f => Q.plan({ moves: Moves.rank(f).all, facts: f })

test('runnable steps come out in the safe order, whatever the ranking said', () => {
  const p = planFor(facts())
  assert.deepStrictEqual(p.steps.map(s => s.id), ['restore', 'drift', 'cleanup'])
  assert.deepStrictEqual(p.steps.map(s => s.effect), ['adds', 'undo', 'permanent'])
  assert.deepStrictEqual(p.steps[1].ids, ['a', 'b'])
  assert.strictEqual(p.steps[2].vars.bytes, 4e9)
  assert.ok(p.needs.some(m => m.id === 'lean'), 'a move that needs a choice is not run for the user')
  assert.ok(!p.needs.some(m => m.id === 'drift' || m.id === 'reclaim' || m.id === 'protectStale'))
})

test('a checkup is offered when there is none, and again when it is two weeks old', () => {
  assert.ok(planFor(facts({ diag: null })).steps.some(s => s.id === 'checkup'))
  assert.ok(!planFor(facts()).steps.some(s => s.id === 'checkup'))
  const old = planFor(facts({ diag: { findings: [], takenAt: NOW - 20 * DAY } })).steps.find(s => s.id === 'checkup')
  assert.deepStrictEqual([old.effect, old.vars.days, old.moveId], ['reads', 20, null])
})

test('not administrator: what needs it is blocked, the rest can still run', () => {
  const p = planFor(facts({ isAdmin: false, diag: null }))
  const block = Object.fromEntries(p.steps.map(s => [s.id, s.block]))
  assert.deepStrictEqual(block, { restore: 'admin', checkup: null, drift: 'admin', cleanup: null })
  assert.strictEqual(p.blocked, null)
})

test('while a game runs everything is blocked', () => {
  const p = planFor(facts({ game: { running: true, name: 'CS2' } }))
  assert.strictEqual(p.blocked, 'game')
  assert.ok(p.steps.length && p.steps.every(s => s.block === 'game'))
  assert.ok(!p.needs.some(m => m.id === 'gameLive'))
})

test('nothing to do is an empty plan', () => {
  const p = planFor(facts({ restore: { level: 'fresh' }, drift: null, cleanup: { reclaimableBytes: 0 }, debloat: { safe: 0 } }))
  assert.deepStrictEqual(p.steps, [])
  assert.deepStrictEqual(Q.plan({}).steps, [])
})
