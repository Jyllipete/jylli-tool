const test = require('node:test')
const assert = require('node:assert')
const Proof = require('../lib/compete/proof')
const P = require('../lib/compete/plan')

// A game whose frame time depends on whether the lever is on. Time only moves when the test says so.
function rig({ onMs = 8, offMs = 8, store = {}, env = { driver: '1', build: '2', hz: 200 }, guardBusy = 0, hot = false } = {}) {
  let t = 1000000, seed = 7, on = false, acting = false
  const log = []
  const rng = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 }
  const proof = Proof.create({
    now: () => t, rng,
    store: { load: () => (store.v ? JSON.parse(store.v) : null), save: v => { store.v = JSON.stringify(v) } },
    levers: { power: { capture: async () => ({ from: 'balanced' }), apply: async () => { on = true; log.push('on'); return true }, restore: async () => { on = false; log.push('off'); return true } } },
    guard: { setActing: v => { acting = v }, acted: () => 0, busy: () => guardBusy },
    env: () => env, hot: () => hot,
  })
  /** Plays for a number of 20 s blocks: every frame a little noisy. */
  async function play(seconds) {
    for (let s = 0; s < seconds; s++) {
      for (let i = 0; i < 60; i++) proof.frame((on ? onMs : offMs) * (0.9 + rng() * 0.2) * (i === 0 ? 2.5 : 1))
      t += 1000
      await proof.tick()
    }
  }
  return { proof, play, log, store, on: () => on, acting: () => acting, env }
}

test('a change that makes the game faster is kept, stays on, and is remembered for that game', async () => {
  const r = rig({ onMs: 7, offMs: 8 })
  await r.proof.start({ id: 'fivem' }, ['power'])
  await r.play(100 + 24 * 21)
  assert.strictEqual(r.proof.view().verdict, 'keep')
  assert.strictEqual(r.on(), true)
  assert.strictEqual(r.proof.saved('fivem').levers.power, 'keep')
  assert.ok(r.proof.view().avgPct > 5)
  await r.proof.stop()
  assert.strictEqual(r.on(), false, 'the session end puts it back')
})

test('a change that does nothing is dropped and switched off', async () => {
  const r = rig()
  await r.proof.start({ id: 'fivem' }, ['power'])
  await r.play(100 + 24 * 21)
  assert.strictEqual(r.proof.view().verdict, 'drop')
  assert.strictEqual(r.on(), false)
  assert.strictEqual(r.proof.saved('fivem').levers.power, 'drop')
})

test('a new driver forgets what was measured', async () => {
  const r = rig()
  await r.proof.start({ id: 'cs2' }, ['power'])
  await r.play(100 + 24 * 21)
  assert.ok(r.proof.saved('cs2'))
  r.env.driver = '9'
  assert.strictEqual(r.proof.saved('cs2'), null)
})

test('nothing is measured while the game is still loading, and a crash leaves nothing on', async () => {
  const r = rig({ onMs: 7, offMs: 8 })
  await r.proof.start({ id: 'fivem' }, ['power'])
  await r.play(80)
  assert.deepStrictEqual(r.log, [], 'no switch before the settle time is over')
  await r.play(60)
  assert.ok(r.log.length > 0)
  // the app dies: a new service with the same store puts the plan back
  let restored = 0
  const next = Proof.create({ now: () => 0, rng: () => 0, store: { load: () => JSON.parse(r.store.v), save: v => { r.store.v = JSON.stringify(v) } }, levers: { power: { restore: async () => { restored++; return true } } }, guard: {}, env: () => ({}) })
  const dirty = JSON.parse(r.store.v).dirty
  await next.recover()
  assert.strictEqual(restored, Object.keys(dirty).length)
  assert.deepStrictEqual(JSON.parse(r.store.v).dirty, {})
})

test('a hot PC ends the test without a verdict, and only the guard stays', async () => {
  const r = rig({ hot: true })
  await r.proof.start({ id: 'fivem' }, ['power', 'guard'])
  await r.play(100 + 14 * 21)
  assert.strictEqual(r.proof.view().verdict, 'unclear')
  assert.strictEqual(r.on(), false)
  assert.strictEqual(r.acting(), true)
  assert.strictEqual(r.proof.saved('fivem'), null)
})

test('the plan follows what was measured', () => {
  const facts = { form: 'desktop', activePlan: { guid: P.BALANCED }, highPerfAvailable: true, frames: true }
  const step = proof => P.plan({ opts: { priority: 'normal', eco: false, guard: false }, facts: { ...facts, proof }, premium: true }).steps.find(s => s.id === 'power')
  assert.strictEqual(step(null).state, 'testing')
  assert.strictEqual(step({ levers: { power: 'keep' } }).state, 'apply')
  assert.strictEqual(step({ levers: { power: 'keep' } }).measured, true)
  assert.deepStrictEqual(step({ levers: { power: 'drop' } }), { id: 'power', state: 'skipped', reason: 'no-gain' })
  assert.strictEqual(step({ levers: { services: 'drop' } }).state, 'testing')
  const free = P.plan({ opts: { priority: 'normal', eco: false }, facts, premium: false }).steps.find(s => s.id === 'power')
  assert.strictEqual(free.state, 'apply')
})
