const test = require('node:test')
const assert = require('node:assert')
const limits = require('../lib/gpu/limits')
const findings = require('../lib/gpu/findings')

const GPU = { name: 'NVIDIA GeForce RTX 5070', vendor: 'nvidia', discrete: true, driver: '32.0.15.6000', driverDays: 20, vramGB: 12, hybrid: false }
const FACTS = {
  gpu: GPU, displays: [{ cur: { w: 2560, h: 1440, hz: 165 } }], remote: false, resets: { count: 0, last: null }, bgRecord: false,
  hags: { supported: true, running: true, byDefault: false, set: 'on', pending: false }, smi: { rebar: true },
  limits: { clockMaxMHz: 3000, powerLimitW: 250, pcieGenMax: 4, pcieWidthMax: 16, vramGB: 12 },
}
const frame = (o = {}) => ({ load: o.load == null ? 98 : o.load, eng: { gfx: 98, encode: o.encode || 0 }, enc: o.enc || null, mem: { dedicatedMB: o.vram || 4000 }, sensor: null,
  smi: { load: o.load == null ? 98 : o.load, clock: o.clock || 2800, clockMax: 3000, power: 200, powerLimit: 250, temp: o.temp || 65, fan: 40, reasons: o.reasons || '0x0', genCur: o.gen || 4, widthCur: 16, vramUsed: o.vram || 4000, vramTotal: 12227, ...o.smi } })
const many = (n, o) => Array.from({ length: n }, () => frame(o))
const by = rows => Object.fromEntries(rows.map(r => [r.id, r.state]))

test('nothing read: every row is unknown, none claims to be clear', () => {
  const rows = limits.build({ facts: {} })
  assert.ok(rows.length >= 9)
  assert.ok(rows.every(r => r.state === 'unknown'), JSON.stringify(by(rows)))
})
test('an idle card says nothing about heat, power or the link until it has worked', () => {
  const idle = by(limits.build({ facts: FACTS, frames: many(20, { load: 2, clock: 300 }) }))
  assert.strictEqual(idle.heat, 'unknown'); assert.strictEqual(idle.power, 'unknown'); assert.strictEqual(idle.link, 'unknown')
  assert.strictEqual(idle.idle, 'clear'); assert.strictEqual(idle.vram, 'clear'); assert.strictEqual(idle.driver, 'clear'); assert.strictEqual(idle.crashes, 'clear'); assert.strictEqual(idle.hags, 'clear')
  const tested = by(limits.build({ facts: FACTS, test: { ok: true, tempPeak: 71, limiter: { id: 'power', pct: 90 }, powerAvg: 249, pcieGen: 4, pcieWidth: 16 } }))
  assert.strictEqual(tested.heat, 'clear'); assert.strictEqual(tested.power, 'clear'); assert.strictEqual(tested.link, 'clear')
})
test('under load: all clear, then each problem in its own row', () => {
  const ok = by(limits.build({ facts: FACTS, frames: many(20) }))
  for (const id of ['heat', 'power', 'link', 'vram', 'rebar', 'recording', 'refresh']) assert.strictEqual(ok[id], 'clear', id)
  const hot = frames => by(limits.build({ facts: FACTS, frames, finds: findings.live(frames, { facts: FACTS.limits }) }))
  assert.strictEqual(hot(many(20, { reasons: '0x40', temp: 88 })).heat, 'limit')
  assert.strictEqual(hot(many(20, { reasons: '0x4' })).power, 'note')
  assert.strictEqual(hot(many(20, { gen: 1 })).link, 'limit')
  assert.strictEqual(hot(many(20, { vram: 11900 })).vram, 'limit')
  assert.strictEqual(hot(many(20, { load: 3, clock: 2800 })).idle, 'note')
  assert.strictEqual(hot(many(20, { encode: 20, enc: 'obs64' })).recording, 'note')
})
test('a speed check that hit heat or ran on a narrow link says so while the card rests', () => {
  const r = by(limits.build({ facts: FACTS, test: { ok: true, tempPeak: 86, limiter: { id: 'thermal', pct: 60 }, pcieGen: 4, pcieWidth: 4 } }))
  assert.strictEqual(r.heat, 'limit'); assert.strictEqual(r.link, 'limit')
  const wrong = by(limits.build({ facts: FACTS, test: { ok: true, wrongGpu: true, tempPeak: 86, limiter: { id: 'thermal', pct: 60 } } }))
  assert.strictEqual(wrong.heat, 'unknown', 'a test that ran on the other chip proves nothing')
})
test('background recording is the user\'s choice, resets and a pending scheduling change are said plainly', () => {
  const facts = { ...FACTS, bgRecord: true, resets: { count: 2, last: '2026-12-01' }, hags: { supported: true, running: true, byDefault: false, set: 'default', pending: true } }
  const finds = findings.statics({ name: GPU.name, vendor: 'nvidia', discrete: true, bgRecord: true, resets: facts.resets, displays: [] })
  const r = by(limits.build({ facts, finds, frames: many(20) }))
  assert.strictEqual(r.recording, 'choice'); assert.strictEqual(r.crashes, 'limit'); assert.strictEqual(r.hags, 'note')
})
test('two chips: what the games are really set to decides the card row', () => {
  const facts = { ...FACTS, gpu: { ...GPU, hybrid: true } }
  const finds = findings.statics({ name: GPU.name, vendor: 'nvidia', discrete: true, hybrid: true, displays: [] })
  assert.strictEqual(by(limits.build({ facts, finds })).gamescard, 'limit')
  assert.strictEqual(by(limits.build({ facts, finds, games: { total: 3, elsewhere: 0 } })).gamescard, 'clear')
  assert.strictEqual(by(limits.build({ facts, games: { total: 3, elsewhere: 1 } })).gamescard, 'limit')
  assert.strictEqual(by(limits.build({ facts: FACTS })).gamescard, undefined)
})
test('order and summary: problems first', () => {
  const rows = limits.build({ facts: { ...FACTS, resets: { count: 1 } }, finds: [{ id: 'driver-resets', tone: 'warn', vars: {} }] })
  assert.strictEqual(limits.order(rows)[0].id, 'crashes')
  const s = limits.summary(rows)
  assert.strictEqual(s.limit, 1); assert.strictEqual(s.total, rows.length)
})
