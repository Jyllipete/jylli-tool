'use strict'
// The proof test must say "no measurable change" when nothing changed, and must see a real change.
const test = require('node:test')
const assert = require('node:assert')
const B = require('../lib/auto-opti/bench')

const reps = (gpu, cpu, late = [0, 0, 0]) => gpu.map((g, i) => ({ gpu: g, cpu: cpu[i], late: late[i] }))
const verdicts = (a, b) => Object.fromEntries(B.compare(B.summarize(a), B.summarize(b)).map(r => [r.key, r.verdict]))

test('run-to-run noise is not a change', () => {
  assert.deepStrictEqual(verdicts(reps([100, 101, 99], [500, 510, 495]), reps([101, 102, 100], [505, 512, 500])), { gpu: 'same', cpu: 'same', late: 'same' })
})

test('a change bigger than the noise is reported, in the right direction', () => {
  assert.deepStrictEqual(verdicts(reps([100, 101, 99], [500, 505, 495], [6, 5, 6]), reps([110, 111, 109], [450, 455, 452], [1, 1, 1])), { gpu: 'better', cpu: 'worse', late: 'better' })
})

test('a noisy PC needs a bigger change before anything is claimed', () => {
  assert.strictEqual(verdicts(reps([90, 100, 110], [500, 500, 500]), reps([105, 106, 107], [500, 500, 500])).gpu, 'same')
})

test('a simulation: nothing changed stays "same" almost always', () => {
  let seed = 7, claims = 0
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd())
  const run = () => reps([0, 1, 2].map(() => 100 + gauss()), [0, 1, 2].map(() => 500 + 5 * gauss()))
  for (let i = 0; i < 2000; i++) if (B.compare(B.summarize(run()), B.summarize(run())).some(r => r.verdict !== 'same')) claims++
  assert.ok(claims / 2000 < 0.06, `${claims} false claims in 2000`)
})

test('fewer than three repeats is not a measurement', () => {
  assert.strictEqual(B.summarize(reps([100, 101], [500, 501])).ok, false)
})

test('late frames do not depend on the refresh rate', () => {
  const at = ms => Array.from({ length: 200 }, (_, i) => (i % 50 === 0 ? ms * 2 : ms))
  assert.strictEqual(B.latePct(at(16.7)), B.latePct(at(6)))
  assert.strictEqual(B.latePct(at(6)), 2)
})

test('hardware problems need repeated readings under load', () => {
  const s = (over) => Array.from({ length: 6 }, () => ({ temp: 60, width: 16, thermal: false, ...over }))
  assert.deepStrictEqual(B.health(s(), { desktop: true }), [])
  assert.deepStrictEqual(B.health(s({ width: 4 }), { desktop: true }).map(h => h.id), ['gpu-lanes'])
  assert.deepStrictEqual(B.health(s({ width: 4 }), { desktop: false }), [])
  assert.deepStrictEqual(B.health(s({ thermal: true }), { desktop: true }).map(h => h.id), ['gpu-thermal'])
  assert.strictEqual(B.hotReason({ temp: 90 }), 'hot')
  assert.strictEqual(B.hotReason({ temp: 70 }), null)
})

test('readers: graphics card line and busy programs', () => {
  assert.deepStrictEqual(B.parseSmi('71, 16, Not Active, Active\r\n'), { temp: 71, width: 16, thermal: true })
  assert.strictEqual(B.parseSmi('[Not Supported]'), null)
  assert.deepStrictEqual(B.parseHogs('JJHOG:dwm|9\nJJHOG:Updater|12.5\nJJHOG:backup|4'), [{ name: 'Updater', pct: 12.5 }, { name: 'backup', pct: 4 }])
})

test('a monitor driven by the processor graphics while a graphics card sits idle is found', () => {
  const ao = require('../lib/auto-opti')
  const P = require('./fixtures/auto-opti/profiles').P
  const p = P.healthy()
  const igpu = { name: 'AMD Radeon(TM) Graphics', vendor: 'amd', discrete: false }
  p.gpus = [p.gpus[0], igpu]
  p.displays = p.displays.map(d => ({ ...d, adapter: igpu.name }))
  const has = x => ao.findings.findings(x, { useCase: 'fps' }).some(f => f.id === 'display-wrong-gpu')
  assert.strictEqual(has(p), true)
  p.displays = p.displays.map(d => ({ ...d, adapter: p.gpus[0].name }))
  assert.strictEqual(has(p), false)
  assert.strictEqual(ao.display.parseList('DISP=\\\\.\\DISPLAY1|M|1|1920|1080|60|32|1920x1080@60|NVIDIA GeForce RTX 4070').displays[0].adapter, 'NVIDIA GeForce RTX 4070')
})
