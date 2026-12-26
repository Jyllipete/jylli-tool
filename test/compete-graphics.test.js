const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Levels = require('../lib/compete/levels')
const Graphics = require('../lib/compete/graphics')
const Regress = require('../lib/games/regress')

// A trimmed gta5_settings.xml in the game's own layout (CRLF, one element per line).
const XML = ['<?xml version="1.0" encoding="UTF-8"?>', '', '<Settings>', '  <version value="27" />', '  <graphics>',
  '    <Tessellation value="3" />', '    <ShadowQuality value="3" />', '    <ReflectionQuality value="3" />', '    <ReflectionMSAA value="8" />',
  '    <AnisotropicFiltering value="16" />', '    <MSAA value="4" />', '    <TextureQuality value="2" />', '    <ParticleQuality value="2" />',
  '    <Shadow_ParticleShadows value="true" />', '    <Shadow_LongShadows value="false" />', '    <FXAA_Enabled value="false" />', '    <PostFX value="3" />',
  '  </graphics>', '  <video>', '    <ScreenWidth value="1920" />', '    <ScreenHeight value="1080" />', '    <VSync value="0" />', '  </video>', '</Settings>', ''].join('\r\n')

const keys = list => list.map(c => c.key).sort()
const values = text => Object.fromEntries([...text.matchAll(/<(\w+) value="([^"]*)"/g)].map(m => [m[1], m[2]]))

function rig(over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-gfx-'))
  const file = path.join(dir, 'gta5_settings.xml')
  fs.writeFileSync(file, XML)
  const saved = {}, journal = []
  let running = false
  const g = Graphics.create(Object.assign({
    fs, path, backupDir: path.join(dir, 'backups'),
    store: { load: k => (saved[k] ? JSON.parse(saved[k]) : null), save: (k, v) => { saved[k] = JSON.stringify(v) }, remove: k => { delete saved[k] } },
    locate: async () => file,
    isRunning: async () => running,
    journal: { record: c => journal.push(c), done: () => journal.push('done') },
  }, over))
  return { g, dir, file, saved, journal, run: v => { running = v }, text: () => fs.readFileSync(file, 'utf8'), edit: (k, v) => fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(new RegExp(`<${k} value="[^"]*"`), `<${k} value="${v}"`)) }
}

test('look drops only hard-to-see costs and never touches textures or resolution', () => {
  const c = Levels.changes('fivem', 'look', values(XML))
  assert.deepStrictEqual(keys(c), ['ReflectionMSAA', 'Shadow_ParticleShadows'])
})

test('every level only makes settings cheaper, and max never touches textures, filtering or VSync', () => {
  for (const level of ['look', 'balanced', 'max']) {
    for (const side of [null, 'cpu', 'gpu']) {
      const c = Levels.changes('gtav', level, values(XML), side)
      assert.ok(!c.some(x => /Texture|Anisotropic|Screen|VSync|Windowed/.test(x.key)), level + ':' + side)
      for (const x of c) if (/^\d+$/.test(x.to) && x.key !== 'FXAA_Enabled') assert.ok(Number(x.to) < Number(x.from), x.key)
    }
  }
  const max = Levels.changes('gtav', 'max', values(XML))
  assert.ok(max.length >= Levels.changes('gtav', 'balanced', values(XML)).length)
  assert.ok(max.some(c => c.key === 'MSAA' && c.to === '0'))
  assert.ok(max.some(c => c.key === 'FXAA_Enabled' && c.to === 'true'), 'FXAA stands in when MSAA goes to 0')
})

test('a level adds no key the file does not have, and an unknown title has no levels', () => {
  assert.deepStrictEqual(Levels.changes('cs2', 'max', { 'setting.msaa_samples': '0' }), [])
  assert.deepStrictEqual(Levels.changes('valorant', 'max', { x: '1' }), [])
  assert.strictEqual(Levels.supports('minecraft'), true)
})

test('minecraft: particles count the other way round', () => {
  assert.deepStrictEqual(Levels.changes('minecraft', 'max', { particles: '0', renderDistance: '6' }), [{ key: 'particles', from: '0', to: '2' }])
  assert.deepStrictEqual(Levels.changes('minecraft', 'max', { particles: '2' }), [])
})

test('limiting side needs a clear difference', () => {
  const s = (cpu, gpu) => ({ summary: { cpuBusyMs: cpu, gpuBusyMs: gpu } })
  assert.strictEqual(Levels.limitingSide([s(6, 5), s(7, 5)]), 'cpu')
  assert.strictEqual(Levels.limitingSide([s(4, 8)]), 'gpu')
  assert.strictEqual(Levels.limitingSide([s(5, 5.2)]), null)
  assert.strictEqual(Levels.limitingSide([]), null)
})

test('apply then restore gives the file back byte for byte, with a backup kept', async () => {
  const r = rig()
  const out = await r.g.apply('fivem', 'max')
  assert.strictEqual(out.ok, true)
  assert.notStrictEqual(r.text(), XML)
  assert.ok(r.g.pending())
  assert.strictEqual(fs.readdirSync(path.join(r.dir, 'backups')).length, 1)
  const back = await r.g.restore()
  assert.strictEqual(back.state, 'restored')
  assert.strictEqual(r.text(), XML)
  assert.strictEqual(r.g.pending(), false)
  assert.strictEqual(r.journal[r.journal.length - 1], 'done')
})

test('a value changed in the game meanwhile is the player\'s choice and stays', async () => {
  const r = rig()
  await r.g.apply('fivem', 'max')
  r.edit('ShadowQuality', '2')
  const back = await r.g.restore()
  assert.ok(back.kept.includes('ShadowQuality'))
  assert.strictEqual(values(r.text()).ShadowQuality, '2')
  assert.strictEqual(values(r.text()).ReflectionMSAA, '8')
})

test('nothing is written back while the game runs; it happens afterwards', async () => {
  const r = rig()
  await r.g.apply('fivem', 'balanced')
  const during = r.text()
  r.run(true)
  assert.strictEqual((await r.g.restore()).state, 'pending')
  assert.strictEqual(r.text(), during)
  r.run(false)
  assert.strictEqual((await r.g.restore()).state, 'restored')
  assert.strictEqual(r.text(), XML)
})

test('a running game is never written to, and a second apply keeps the first original values', async () => {
  const r = rig()
  r.run(true)
  assert.deepStrictEqual(await r.g.apply('fivem', 'max'), { ok: false, reason: 'game-running' })
  r.run(false)
  await r.g.apply('fivem', 'look')
  await r.g.apply('fivem', 'max')                 // gives the first one back, then writes max
  await r.g.restore()
  assert.strictEqual(r.text(), XML)
})

test('crash: a new service with the same store repairs the file', async () => {
  const r = rig()
  await r.g.apply('fivem', 'max')
  const later = Graphics.create({
    fs, path, backupDir: path.join(r.dir, 'backups'),
    store: { load: k => (r.saved[k] ? JSON.parse(r.saved[k]) : null), save: (k, v) => { r.saved[k] = JSON.stringify(v) }, remove: k => { delete r.saved[k] } },
    locate: async () => r.file, isRunning: async () => false,
  })
  assert.strictEqual((await later.restore()).state, 'restored')
  assert.strictEqual(r.text(), XML)
})

test('a missing or broken file says so and nothing is written', async () => {
  const r = rig({ locate: async () => null })
  assert.deepStrictEqual(await r.g.apply('fivem', 'max'), { ok: false, reason: 'no-file' })
  const b = rig()
  fs.writeFileSync(b.file, '<Settings></Settings>')
  assert.deepStrictEqual(await b.g.apply('fivem', 'max'), { ok: false, reason: 'corrupt' })
  assert.strictEqual(b.g.pending(), false)
})

test('slower-game warning compares only sessions on the same graphics level', () => {
  const row = (i, low1, gfx) => ({ id: 's' + i, gameId: 'fivem', name: 'FiveM', at: 1000 + i, frames: 5000, avg: 100, low1, display: null, env: { driver: i < 6 ? '1' : '2', ...(gfx ? { gfx, compete: '1' } : {}) } })
  const rows = [0, 1, 2, 3, 4, 5].map(i => row(i, 80, 'max')).concat([6, 7, 8, 9].map(i => row(i, 40)))
  assert.deepStrictEqual(Regress.check(rows, 2000), [])
})

test('one session against earlier ones without Competitive Mode', () => {
  const row = (i, low1, compete) => ({ id: 's' + i, gameId: 'fivem', name: 'FiveM', at: 1000 + i, frames: 5000, avg: 100 + i, low1, display: 20, env: compete ? { compete: '1' } : {} })
  const rows = [row(1, 30), row(2, 34), row(3, 38), row(4, 90, true), row(5, 36, true)]
  const out = Regress.against(rows, 's5')
  assert.strictEqual(out.sessions, 3)
  assert.deepStrictEqual(out.metrics.low1, { now: 36, usual: 34, of: 3, beats: 2 })
  assert.strictEqual(Regress.against(rows.slice(3), 's5'), null)
})
