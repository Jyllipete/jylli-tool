'use strict'
const test = require('node:test')
const assert = require('node:assert')
const P = require('../lib/sysinfo/probe.js')

const GB = 1024 ** 3
const line = o => P.PREFIX + JSON.stringify(o) + '\r\n'

test('parser: whole messages from a stream cut anywhere; noise and broken lines are skipped', () => {
  const got = []
  const p = P.createParser(m => got.push(m.k))
  const text = 'WARNING: something\r\n' + line({ k: 'admin', v: true }) + P.PREFIX + '{broken\r\n' + line({ k: 'cpu', cores: 8 }) + P.PREFIX + '{"k":"end"}'
  for (let i = 0; i < text.length; i += 7) p.push(text.slice(i, i + 7))
  p.end()
  assert.deepStrictEqual(got, ['admin', 'cpu', 'end'])
})

test('RAM is what is installed, not what Windows has left over', () => {
  const f = P.fields({ k: 'ram', sticks: [{ b: 16 * GB, clock: 6000, spd: 4800, type: 34 }, { b: 16 * GB, clock: 6000, spd: 4800, type: 34 }] })
  assert.deepStrictEqual(f.sticks, [16, 16])
  assert.strictEqual(f.ramGB, 32)
  assert.strictEqual(f.ramSpec, 'DDR5-6000')
})

test('two graphics cards: VRAM and driver come from the card that is shown', () => {
  const cards = [
    { name: 'AMD Radeon(TM) Graphics', driver: '31.0.1.1', ram: 512 * 1024 ** 2, id: 'PCI\\VEN_1002&DEV_164E&SUBSYS_1' },
    { name: 'NVIDIA GeForce RTX 5070', driver: '32.0.16.2147', ram: 4293918720, id: 'PCI\\VEN_10DE&DEV_2F04&SUBSYS_2' },
    { name: 'Microsoft Basic Display Adapter', driver: '10', ram: 0, id: '' },
  ]
  const reg = [{ name: 'NVIDIA GeForce RTX 5070', id: 'pci\\ven_10de&dev_2f04', driver: '32.0.16.2147', qw: 12227 * 1024 ** 2 }]
  const g = P.pickGpu(cards, reg)
  assert.strictEqual(g.gpu, 'NVIDIA GeForce RTX 5070')
  assert.strictEqual(g.vramMB, 12227)
  assert.strictEqual(g.gpuDriver, '621.47')
  assert.strictEqual(g.gpus.length, 2)
})

test('a card over 4 GB without the 64-bit value says nothing rather than 4 GB', () => {
  const g = P.pickGpu([{ name: 'AMD Radeon RX 7900 XT', driver: '31.0.2', ram: 4293918720, id: '' }], [])
  assert.strictEqual(g.vramMB, 0)
  assert.strictEqual(g.gpuDriver, '31.0.2')
})

test('the drive shown is the one Windows is on; the signature size stays the largest drive', () => {
  const f = P.fields({ k: 'disk', disks: [{ name: 'WD Blue 4TB', bus: 11, media: 3, system: false }, { name: 'Samsung 990', bus: 17, media: 4, system: true }],
    drives: [{ size: 4000 * GB }, { size: 1000 * GB }], total: 930 * GB, free: 330 * GB })
  assert.strictEqual(f.diskModel, 'Samsung 990')
  assert.strictEqual(f.diskType, 'NVMe SSD')
  assert.strictEqual(f.diskSizeGB, 4000)
  assert.strictEqual(f.diskUsedGB, 600)
})

test('missing and junk values give nothing, never a guess', () => {
  for (const m of [null, {}, { k: 'ram' }, { k: 'gpu' }, { k: 'disk' }, { k: 'board', maker: 'To Be Filled By O.E.M.', product: 'Default string' }]) assert.deepStrictEqual(P.fields(m), {})
})

test('the script only reads', () => {
  assert.doesNotMatch(P.SCRIPT, /\b(Set|New-Item|Remove|Stop|Start|Restart|Clear|Disable|Enable)-\w+|\breg(\.exe)? (add|delete)\b/i)
})

test('a PC with no real graphics card shows the adapter Windows has, never a placeholder', () => {
  const g = P.pickGpu([{ name: 'VirtualBox Graphics Adapter (WDDM)', ram: 0 }, { name: 'Microsoft Basic Display Adapter', ram: 0 }], [])
  assert.deepStrictEqual(g, { gpu: 'Microsoft Basic Display Adapter', vramMB: 0, gpuDriver: '', gpus: [] })
  assert.strictEqual(P.pickGpu([{ name: 'VirtualBox Graphics Adapter (WDDM)' }], []).gpu, 'VirtualBox Graphics Adapter (WDDM)')
  assert.strictEqual(P.pickGpu([], []), null)
})
