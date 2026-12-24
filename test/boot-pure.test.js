'use strict'
const test = require('node:test')
const assert = require('node:assert')
const P = require('../js/boot/pure.js')
const t = (k, v) => k + (v ? JSON.stringify(v) : '')
const I = { cpu: 'Intel Core i7-13700K', cpuThreads: 24, cpuSpeed: 5400, ramGB: 32, ramSpec: 'DDR5-5600', gpu: 'RTX 4070', gpuDriver: '555.1', vramMB: 12288, diskModel: 'Samsung 980', diskType: 'NVMe SSD', diskUsedGB: 200, diskTotalGB: 1000, displayRes: '2560x1440', displayRefresh: 165, board: 'ASUS PRIME Z790', biosVersion: '1602', osCaption: 'Windows 11 Home', osBuild: '26200', isAdmin: true }

test('progress is monotonic, weighted, and reaches 1', () => {
  assert.strictEqual(P.progress([], null), 0)
  const ids = P.STEPS.map(s => s.id)
  let last = 0
  for (let n = 1; n <= ids.length; n++) { const p = P.progress(ids.slice(0, n)); assert.ok(p > last); last = p }
  assert.strictEqual(last, 1)
  assert.ok(P.progress([], 'storage') > P.progress([], 'vram'))
})
test('core steps gate Continue now', () => {
  assert.ok(!P.coreDone(['cpu', 'ram']))
  assert.ok(P.coreDone(['cpu', 'ram', 'gpu']))
})
test('rowText fills every row from a full scan and returns null for missing reads', () => {
  for (const s of P.STEPS) assert.ok(P.rowText(s.id, I, t), s.id)
  assert.strictEqual(P.rowText('cpu', I, t).main, 'Core i7-13700K')
  assert.strictEqual(P.rowText('vram', I, t).main, '12 GB VRAM')
  assert.strictEqual(P.rowText('display', I, t).main, '2560 × 1440')
  assert.strictEqual(P.rowText('gpu', { gpu: 'Detecting…' }, t), null)
  assert.strictEqual(P.rowText('vram', { vramMB: 0 }, t), null)
  assert.strictEqual(P.rowText('storage', { diskType: 'SSD/HDD' }, t), null)
  assert.strictEqual(P.rowText('board', {}, t), null)
})
test('rigClass is honest about thin data', () => {
  assert.deepStrictEqual(P.rigClass(I), { tier: 'high', form: 'desktop' })
  assert.deepStrictEqual(P.rigClass({ cpu: 'x', cpuThreads: 8, ramGB: 16, isLaptop: true }), { tier: 'mid', form: 'laptop' })
  assert.strictEqual(P.rigClass({}), null)
})
test('promise line only states facts it holds', () => {
  assert.deepStrictEqual(P.promiseParts({}), [])
  const now = 10 * 86400000
  const p = P.promiseParts({ changes: [{ key: 'ramGB', label: 'RAM', before: 16, after: 32 }], applied: 4, lastRunAt: now - 3 * 86400000, now })
  assert.deepStrictEqual(p.map(x => x.key), ['pChanged', 'pApplied', 'pOptDays'])
  assert.ok(p[0].vars.list.includes('RAM 16 → 32 GB'))
  assert.strictEqual(P.promiseParts({ lastRunAt: now, now })[0].key, 'pOptToday')
  assert.deepStrictEqual(P.promiseParts({ lastRunAt: now + 5, now }), [])
})
test('glyph is deterministic and differs per signature', () => {
  const a = P.glyph('JT-7F3A-92C1'), b = P.glyph('JT-7F3A-92C1'), c = P.glyph('JT-0000-FFFF')
  assert.deepStrictEqual(a, b)
  assert.notStrictEqual(a.ring, c.ring)
  assert.ok(a.ring.startsWith('M') && a.ring.endsWith('Z'))
  assert.ok(P.glyph(null).ring)
})

test('names are shortened to what people say, and never to nothing', () => {
  assert.strictEqual(P.tidyName('cpu', 'AMD Ryzen 7 9700X 8-Core Processor'), 'Ryzen 7 9700X')
  assert.strictEqual(P.tidyName('cpu', '13th Gen Intel(R) Core(TM) i7-13700K'), 'Core i7-13700K')
  assert.strictEqual(P.tidyName('gpu', 'NVIDIA GeForce RTX 5070'), 'RTX 5070')
  assert.strictEqual(P.tidyName('gpu', 'AMD Radeon(TM) Graphics'), 'AMD Radeon Graphics'.replace('AMD ', ''))
  assert.strictEqual(P.tidyName('cpu', 'AMD Ryzen Threadripper PRO 7985WX 64-Cores'), 'Ryzen Threadripper PRO 7985WX')
  assert.strictEqual(P.tidyName('cpu', 'Processor'), 'Processor')
})
test('the instrument is built only from what was read', () => {
  assert.deepStrictEqual(P.partSpec('ram', { ramGB: 32, sticks: [16, 16] }), { sticks: [16, 16] })
  assert.deepStrictEqual(P.partSpec('gpu', { gpu: 'RTX 5070', vramMB: 12227 }), { vram: 12 })
  assert.deepStrictEqual(P.partSpec('os', { isAdmin: false }), { admin: false })
  for (const id of ['cpu', 'ram', 'gpu', 'storage', 'display', 'board', 'os']) assert.strictEqual(P.partSpec(id, {}), null, id)
})
test('a value read correctly for the first time is not called a change', () => {
  assert.strictEqual(P.isChange('ram', { ramGB: 31 }, '31 GB', '32 GB'), false)
  assert.strictEqual(P.isChange('ram', { specV: 2 }, '32 GB', '64 GB'), true)
  assert.strictEqual(P.isChange('gpu', {}, 'RTX 4070', 'RTX 5070'), true)
})
test('parts lock one at a time, in the order of the list', () => {
  const got = [], p = P.pacer(500, 650)
  p.push(1, () => got.push('ram')); p.push(0, () => got.push('cpu'))
  assert.strictEqual(p.tick(600), false)
  assert.strictEqual(p.tick(660), true)
  assert.strictEqual(p.tick(900), false)
  p.tick(1200)
  assert.deepStrictEqual(got, ['cpu', 'ram'])
  assert.ok(p.idle)
})
test('the app opens when it may: Skip always, a normal start on CPU, RAM, GPU and admin', () => {
  const s = { elapsed: 100, warm: false, settled: new Set(), verified: new Set(), adminKnown: false, answered: false, idle: false }
  assert.strictEqual(P.canOpen(s), false)
  for (const warm of [false, true]) for (const idle of [false, true]) {
    assert.strictEqual(P.canOpen({ ...s, warm, idle, skipped: true }), true)
    assert.strictEqual(P.canOpen({ ...s, warm, idle, forced: true }), true)
  }
  const warm = { ...s, warm: true, idle: true, elapsed: 1500, verified: new Set(['cpu', 'ram', 'gpu']), adminKnown: true }
  assert.strictEqual(P.canOpen(warm), true)
  assert.strictEqual(P.canOpen({ ...warm, elapsed: 500 }), false, 'the remembered PC is seen for a moment')
  assert.strictEqual(P.canOpen({ ...warm, adminKnown: false }), false)
  assert.strictEqual(P.canOpen({ ...s, idle: true, settled: new Set(P.STEPS.map(x => x.id)) }), true)
  assert.strictEqual(P.canOpen({ ...s, elapsed: 36000 }), true)
})
