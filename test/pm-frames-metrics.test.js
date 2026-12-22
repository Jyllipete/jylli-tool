'use strict'
// PresentMon's default metrics: the delay and busy numbers, and frame times that mean what they meant with the 1.x output.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const { createFrames } = require('../lib/pm-frames')

const fixture = f => fs.readFileSync(path.join(__dirname, 'fixtures', 'presentmon', f), 'utf8').trim()
const NEW = fixture('default-header.csv'), OLD = fixture('v1-header.csv')
const rowFor = header => values => header.split(',').map(h => (h in values ? values[h] : h === 'PresentMode' ? 'Hardware: Independent Flip' : 'NA')).join(',')
const newRow = rowFor(NEW), oldRow = rowFor(OLD)
const frame = (t, ms, extra = {}) => newRow({ SwapChainAddress: '0x1', TimeInMs: String(t), CPUStartTimeInMs: String(t - 4), MsBetweenPresents: String(ms), MsUntilDisplayed: '9', MsCPUBusy: '4', MsGPUBusy: '6', ...extra })

test('delay and busy times are read, and NA stays null', () => {
  const f = createFrames()
  f.pushLine(NEW)
  assert.strictEqual(f.pushLine(frame(100, 7, { MsAllInputToPhotonLatency: '21.5', MsClickToPhotonLatency: 'NA' })), 7)
  assert.deepStrictEqual(f.sample, { display: 13, input: 21.5, click: null, cpuBusy: 4, gpuBusy: 6 })
  f.pushLine(frame(107, 7, { MsUntilDisplayed: 'NA', MsGPUBusy: '0.0000' }))
  assert.strictEqual(f.sample.display, null)
  assert.strictEqual(f.sample.gpuBusy, null)
})

test('a present shown as several frames counts once, but every shown frame gives its delay', () => {
  const f = createFrames()
  f.pushLine(NEW)
  assert.strictEqual(f.pushLine(frame(100, 8)), 8)
  assert.strictEqual(f.pushLine(frame(100, 8, { MsUntilDisplayed: '13' })), 0)
  assert.strictEqual(f.sample.display, 17)
  assert.strictEqual(f.size, 1)
  assert.strictEqual(f.tailRows().length, 2)        // header + one row, so the tail readers count it once too
  assert.strictEqual(f.pushLine(frame(108, 8)), 8)
})

test('frame statistics are the same as with the 1.x output', () => {
  const a = createFrames(), b = createFrames()
  a.pushLine(NEW); b.pushLine(OLD)
  let t = 0
  for (let i = 0; i < 500; i++) {
    const ms = 6 + (i % 17) * 0.5 + (i % 97 === 0 ? 40 : 0)
    t += ms
    a.pushLine(frame(t, ms)); if (i % 3 === 0) a.pushLine(frame(t, ms))
    b.pushLine(oldRow({ SwapChainAddress: '0x1', msBetweenPresents: String(ms) }))
  }
  assert.deepStrictEqual(a.stats(), b.stats())
  assert.strictEqual(b.sample, null)
})
