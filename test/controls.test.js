'use strict'
const test = require('node:test')
const assert = require('node:assert')
const C = require('../js/ui/controls.js')

test('fill runs from the origin in either direction', () => {
  assert.deepStrictEqual(C.fill(0, 0, -50, 50), { from: 0.5, to: 0.5 })
  assert.deepStrictEqual(C.fill(0, 25, -50, 50), { from: 0.5, to: 0.75 })
  assert.deepStrictEqual(C.fill(0, -50, -50, 50), { from: 0, to: 0.5 })
  assert.deepStrictEqual(C.fill(30, 100, 30, 100), { from: 0, to: 1 })
})

test('both Game Shield sliders share one scale, so equal values meet the same point', () => {
  assert.strictEqual(C.pct(70, 50, 95), C.pct(70, 50, 95))
  assert.strictEqual(C.pct(50, 50, 95), 0)
  assert.strictEqual(C.pct(95, 50, 95), 1)
  assert.strictEqual(C.pct(10, 50, 95), 0)
  assert.strictEqual(C.pct(1, 5, 5), 0)
})

test('typed values: signs, comma, units, junk', () => {
  for (const [s, n] of [['12', 12], ['+8', 8], ['−5', -5], ['1,5', 1.5], ['200 W', 200], ['45%', 45], ['30.3/s', 30.3], ['500 ms', 500], ['.5', 0.5]]) assert.strictEqual(C.parseTyped(s), n, s)
  for (const s of ['', 'abc', '12abc34', '--1', null]) assert.strictEqual(C.parseTyped(s), null, String(s))
})

test('steps and typed values stay inside the limits', () => {
  const o = { min: 30, max: 100, step: 5 }
  assert.strictEqual(C.step(95, 10, o), 100)
  assert.strictEqual(C.step(30, -1, o), 30)
  assert.strictEqual(C.nearest(62, o), 60)
  assert.strictEqual(C.nearest(999, o), 100)
  assert.strictEqual(C.nearest(720, { min: 0, max: 3, step: 1 }, v => 250 * (v + 1)), 2)
})

test('switch markup: states, escaping, native element kept', () => {
  const on = C.sw({ on: true, label: 'a "b" <c>', attrs: { 'data-act': 'flip', 'data-id': 'x' } })
  assert.match(on, /^<button is="jy-switch" type="button" role="switch"/)
  assert.match(on, /aria-checked="true"/)
  assert.match(on, /data-act="flip"/)
  assert.ok(!on.includes('<c>'))
  assert.match(C.sw({ busy: true }), /aria-busy="true"[^>]* disabled/)
  assert.match(C.sw({ locked: true }), /data-state="locked"[^>]* disabled/)
  assert.match(C.sw({ mixed: true }), /aria-checked="mixed"/)
  assert.doesNotMatch(C.sw({}), /disabled|aria-busy/)
  assert.match(C.sw({ as: 'input', on: true }), /^<input is="jy-check-switch" type="checkbox" role="switch"[^>]* checked>$/)
})

test('checkbox markup', () => {
  assert.match(C.check({ on: true, attrs: { 'data-sel': 'a' } }), /^<input type="checkbox" class="jy-check" data-sel="a" checked>$/)
  assert.match(C.check({ mixed: true, disabled: true }), /data-mixed="1" disabled/)
})

test('slider markup: marks, spoken value, typed field', () => {
  const h = C.range({ min: -50, max: 50, value: 8, origin: 0, def: 8, signed: true, label: 'Zoom', attrs: { 'data-id': 'zoom' } })
  assert.match(h, /--a:0\.5;--b:0\.58/)
  assert.match(h, /jy-mark is-def/)
  assert.match(h, /aria-valuetext="\+8"/)
  assert.match(h, /class="jy-val"[^>]*value="\+8"/)
  assert.doesNotMatch(h, /is-cur/)
  assert.doesNotMatch(C.range({ min: 0, max: 9, value: 1, field: false }), /jy-val/)
  C.scale('test-ms', v => (v + 1) * 250)
  assert.match(C.range({ min: 0, max: 3, value: 1, applied: 3, scale: 'test-ms', unit: 'ms' }), /aria-valuetext="500 ms"/)
})

const tick = () => new Promise(r => setImmediate(r))

test('saver: one save at a time, only the newest value waits, old replies are ignored', async () => {
  const sent = [], replies = [], done = []
  const s = C.saver({ send: v => { sent.push(v); return new Promise(r => replies.push(r)) }, done: (r, v) => done.push(v), later: fn => { fn(); return 1 } })
  s.push(1); s.push(2); s.push(3)
  assert.deepStrictEqual(sent, [1])
  replies.shift()({ ok: true }); await tick()
  assert.deepStrictEqual(sent, [1, 3])
  assert.deepStrictEqual(done, [])
  replies.shift()({ ok: true }); await tick()
  assert.deepStrictEqual(done, [3])
  assert.strictEqual(s.pending(), false)
})

test('saver: a failure hands back the last value that was stored', async () => {
  const back = []
  let ok = true
  const s = C.saver({ initial: 5, send: async () => { if (!ok) throw new Error('no'); return { ok: true } }, fail: v => back.push(v) })
  s.push(6, true); await tick(); await tick()
  ok = false
  s.push(9, true); await tick(); await tick()
  assert.deepStrictEqual(back, [6])
})
