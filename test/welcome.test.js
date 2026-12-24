'use strict'
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')

const P = require('../js/welcome/pure')
const R = require('../js/welcome/render')
const S = require('../js/welcome/score')
const { createQueue } = require('../js/openings')
const M = require('../js/welcome/mark-data')

const root = path.join(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')
const load = (f, sandbox) => { vm.runInNewContext(read(f), sandbox); return sandbox }
const lang = () => { const ctx = {}; ctx.globalThis = ctx; ctx.LANG = { en: {}, fi: {} }; load('js/lang/welcome-en.js', ctx); load('js/lang/welcome-fi.js', ctx); return ctx.LANG }

test('plays only for Premium, and only once', () => {
  assert.equal(P.decide({ premium: false }), null)
  assert.equal(P.decide({ premium: true }), 'film')
  assert.equal(P.decide({ premium: true, reducedMotion: true }), 'still')
  const started = P.started(undefined, 1000)
  assert.equal(P.decide({ premium: true, record: started }), 'still', 'a film that never finished comes back as the still frame')
  const done = P.completed(started, 2000)
  assert.deepEqual(done, { v: P.VERSION, startedAt: 1000, completedAt: 2000 })
  assert.equal(P.decide({ premium: true, record: done }), null)
})

test('every caption stays long enough to read, in both languages', () => {
  const L = lang()
  for (const code of ['en', 'fi']) {
    for (const c of P.CAPTIONS) {
      const text = c.key === 'thanks' ? L[code].welcome.thanksName.replace('{name}', 'A rather long display name') : L[code].welcome[c.key]
      assert.ok(text, `${code} is missing ${c.key}`)
      if (c.to >= P.DURATION) continue   // stays until the person leaves
      assert.ok(c.to - c.from >= P.readSeconds(text), `${code} ${c.key}: ${c.to - c.from} s on screen, needs ${P.readSeconds(text)}`)
    }
  }
})

test('both languages have the same lines', () => {
  const L = lang()
  assert.deepEqual(Object.keys(L.fi.welcome).sort(), Object.keys(L.en.welcome).sort())
})

test('a line about something that was not read is left out', () => {
  assert.ok(!P.captionsFor({ signature: '' }).some(c => c.key === 'yourPc'))
  assert.ok(P.captionsFor({ signature: 'JT-1A2B3C4D' }).some(c => c.key === 'yourPc'))
  assert.deepEqual(P.hardwareLines({ cpu: 'Detecting...', gpu: '', ramGB: 0 }), [])
  assert.deepEqual(P.hardwareLines({ cpu: 'AMD Ryzen 7 7800X3D 8-Core Processor', ramGB: 31.7 }), [{ k: 'CPU', v: 'AMD Ryzen 7 7800X3D' }, { k: 'RAM', v: '32 GB' }])
})

test('the suggestion at the end fits the PC and the mode', () => {
  assert.equal(P.suggestion(['fivem'], false).page, 'fivem')
  assert.equal(P.suggestion(['fivem'], true).page, 'sm-fivem')
  assert.equal(P.suggestion(['cs2'], false).page, 'game-opti')
  assert.equal(P.suggestion([], true).page, 'sm-results')
})

test('queue: one at a time, lowest order first, waits while the screen is owned', async () => {
  const seen = []
  let owned = 2, running = 0
  const q = createQueue({ ready: () => Promise.resolve(), busy: () => owned-- > 0, sleep: () => Promise.resolve() })
  const item = id => async () => { assert.equal(++running, 1); await null; seen.push(id); running-- }
  q.add('whats-new', 20, item('whats-new'))
  q.add('welcome', 0, item('welcome'))
  q.add('welcome', 0, item('twice'))
  await new Promise(r => setTimeout(r, 20))
  assert.deepEqual(seen, ['welcome', 'whats-new'])
})

test('queue: one that fails does not stop the rest', async () => {
  const seen = [], failed = []
  const q = createQueue({ ready: () => Promise.resolve(), busy: () => false, sleep: () => Promise.resolve(), onError: id => failed.push(id) })
  q.add('a', 1, () => { throw new Error('x') })
  q.add('b', 2, () => { seen.push('b') })
  await new Promise(r => setTimeout(r, 20))
  assert.deepEqual([failed, seen], [['a'], ['b']])
})

// An upgrade from before Simple mode waits on _bootFinished early in init(); creating it later left the app on the loading screen.
test('init() creates _bootFinished before anything waits for it', () => {
  const html = read('index.html')
  const made = html.indexOf('window._bootFinished = new Promise')
  const used = html.indexOf('window._bootFinished.then')
  assert.ok(made > 0)
  assert.ok(used < 0 || made < used)
})

test('the J mark mesh is whole and every mesh has finite unit normals', () => {
  assert.ok(M.front.length && M.back.length)
  for (const shape of [...M.front, ...M.back]) {
    assert.equal(shape.c.reduce((a, b) => a + b, 0), shape.p.length / 2)
    assert.ok(Math.max(...shape.t) < shape.p.length / 2)
    const v = R.extrude(shape, 0.2, 0.022)
    assert.equal(v.length % 18, 0)
    for (let i = 0; i < v.length; i += 6) {
      assert.ok(Number.isFinite(v[i] + v[i + 1] + v[i + 2]))
      assert.ok(Math.abs(Math.hypot(v[i + 3], v[i + 4], v[i + 5]) - 1) < 1e-4)
    }
  }
})

test('particles: the same picture every time, and no broken positions', () => {
  const glyph = (x, y) => [x / 40, -y / 40, 0]
  const a = R.particleField(500, 'JT-1A2B3C4D', M, glyph)
  assert.equal(a.length, 500 * 16)
  assert.ok(a.every(Number.isFinite))
  assert.deepEqual(a, R.particleField(500, 'JT-1A2B3C4D', M, glyph))
  assert.notDeepEqual(a, R.particleField(500, 'JT-FFFF0000', M, glyph))
})

test('the soundtrack is scaled below full scale', () => {
  const l = Float32Array.from([0.1, -2.4, 0.5]), r = Float32Array.from([1.2, 0, -0.3])
  S.normalize([l, r])
  const peak = Math.max(...[...l, ...r].map(Math.abs))
  assert.ok(Math.abs(peak - S.PEAK) < 1e-6)
  assert.ok(20 * Math.log10(peak) < -1)
  assert.equal(S.normalize([new Float32Array(3)]), 1)
})

// The window learns about a running game through _gameRunning; blocked() once read only a main-process variable, so the film played over games.
test('a running game holds everything that waits in the start queue', () => {
  const ctx = { document: { hidden: false, getElementById: () => null, querySelector: () => null, addEventListener() {} }, addEventListener() {}, setTimeout, clearTimeout }
  ctx.window = ctx; ctx.globalThis = ctx
  vm.runInNewContext(read('js/tour.js'), ctx)
  assert.equal(ctx.JylliTour.blocked(), false)
  ctx._gameRunning = true
  assert.equal(ctx.JylliTour.blocked(), true)
})
