const test = require('node:test')
const assert = require('node:assert')
const Sweep = require('../lib/gpu/sweep')
const { createPowerLimit } = require('../lib/gpu-power-limit')

// A card: 175..300 W, default 250, currently 300.
function harness(o = {}) {
  const card = { limit: o.current || 300 }
  const writes = []
  let marker = null, fail = false
  const power = createPowerLimit({
    run: async args => { const w = Number(args[3]); writes.push(w); if (fail) return { ok: false, err: 'denied' }; card.limit = w; return { ok: true } },
    query: async () => [{ uuid: 'GPU-1', name: 'RTX 5070', powerLimit: card.limit, defaultLimit: 250, minLimit: 175, maxLimit: 300 }],
    isLaptop: async () => false, isAdmin: async () => o.admin !== false,
    readSentinel: async () => null, writeSentinel: async () => assert.fail('the finder never touches the app\'s own sentinel'), clearSentinel: async () => {},
    record: () => assert.fail('temporary limits are never journaled'),
  })
  const events = []
  const sweep = Sweep.create({ power, marker: { read: async () => marker, write: async m => { marker = m }, clear: async () => { marker = null } }, emit: (c, p) => events.push(p) })
  return { sweep, card, writes, events, power, marker: () => marker, setMarker: m => { marker = m }, setFail: v => { fail = v } }
}
const rep = (speed, watts, o = {}) => ({ speed, noise: 0.5, powerAvg: watts - 2, tempPeak: 70, limiter: { id: 'power' }, ...o })

test('plan: the default first, down to the minimum, then the default again, never above it', () => {
  assert.deepStrictEqual(Sweep.plan(175, 250), [250, 231, 213, 194, 175, 250])
  assert.ok(Sweep.plan(100, 101).every(w => w <= 101))
})
test('analyze: the lowest limit whose speed is inside the noise, with no gap above it', () => {
  const pts = v => Sweep.plan(175, 250).map((w, i) => ({ watts: w, ...rep(v[i], w) }))
  const r = Sweep.analyze(pts([100, 99.5, 99, 95, 88, 100]), 250)
  assert.strictEqual(r.verdict, 'save'); assert.strictEqual(r.watts, 213); assert.strictEqual(r.savedW, 37); assert.strictEqual(r.speedPct, -1)
  // a step below the noise ends the search, even if an even lower one happens to read well
  assert.strictEqual(Sweep.analyze(pts([100, 99.5, 90, 99.9, 88, 100]), 250).watts, 231)
  assert.strictEqual(Sweep.analyze(pts([100, 90, 85, 80, 70, 100]), 250).verdict, 'keep-default')
})
test('analyze: no suggestion when the test never reached the limit, drifted or was cut short', () => {
  const pts = (first, last, o) => [{ watts: 250, ...rep(first, 250, o) }, { watts: 213, ...rep(99, 213) }, { watts: 250, ...rep(last, 250, o) }]
  assert.strictEqual(Sweep.analyze(pts(100, 100, { limiter: { id: 'load' }, powerAvg: 170 }), 250).verdict, 'not-reached')
  assert.strictEqual(Sweep.analyze(pts(100, 92), 250).verdict, 'drift')
  assert.strictEqual(Sweep.analyze(pts(100, 100).slice(0, 2), 250).verdict, 'drift')
  assert.strictEqual(Sweep.analyze([], 250).verdict, 'drift')
})
test('a full run steps down, journals nothing and puts back the limit that was there, even above the default', async () => {
  const h = harness()
  const s = await h.sweep.start()
  assert.ok(s.ok); assert.strictEqual(s.total, 6); assert.strictEqual(h.card.limit, 250); assert.strictEqual(h.marker().original, 300)
  let r
  for (let i = 0; i < 6; i++) r = await h.sweep.point(rep([100, 99.8, 99.5, 95, 90, 100][i], h.card.limit))
  assert.ok(r.done && r.restored); assert.strictEqual(r.result.verdict, 'save'); assert.strictEqual(r.result.original, 300)
  assert.strictEqual(h.card.limit, 300); assert.strictEqual(h.marker(), null); assert.ok(h.writes.slice(0, -1).every(w => w <= 250))
})
test('cancel, heat or a game puts the old limit back, also while a step is being written', async () => {
  const h = harness()
  await h.sweep.start()
  const [, a] = await Promise.all([h.sweep.point(rep(100, 250)), h.sweep.abort('game')])
  assert.ok(a.restored); assert.strictEqual(h.card.limit, 300); assert.strictEqual(h.marker(), null); assert.strictEqual(h.sweep.active(), false)
  assert.strictEqual((await h.sweep.point(rep(100, 250))).error, 'not-running')
})
test('a crash mid-run is repaired at the next start of the app; a failed restore keeps the marker', async () => {
  const h = harness()
  await h.sweep.start()
  const next = Sweep.create({ power: h.power, marker: { read: async () => h.marker(), write: async m => h.setMarker(m), clear: async () => h.setMarker(null) } })
  h.setFail(true)
  assert.strictEqual((await next.recover()).recovered, false); assert.ok(h.marker(), 'kept for another try')
  h.setFail(false)
  assert.strictEqual((await next.recover()).recovered, true); assert.strictEqual(h.card.limit, 300); assert.strictEqual(h.marker(), null)
})
test('refused without rights, without a range, and on a card that cannot be set', async () => {
  assert.strictEqual((await harness({ admin: false }).sweep.start()).error, 'needs-admin')
  const none = Sweep.create({ power: { get: async () => ({ supported: false }) }, marker: {} })
  assert.strictEqual((await none.start()).error, 'unsupported')
  assert.strictEqual((await harness().power.trial(260)).reason, 'out-of-range', 'never above the default')
})
