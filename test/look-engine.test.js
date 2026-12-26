'use strict'
const test = require('node:test')
const assert = require('node:assert')
const Cat = require('../lib/look/catalog')
const Color = require('../lib/look/color')
const Theme = require('../lib/look/theme')
const Look = require('../lib/look')

test('clean drops everything unknown or out of range', () => {
  const d = Theme.clean({
    system: { accent: 'red', appsLight: 'yes', wallpaper: { items: [{ path: '\\\\server\\x.png' }, { path: 'C:\\a.exe' }] }, evil: 1 },
    windows: { opacity: 1, tintStrength: 999, material: 'lava', border: 'none', inactive: { opacity: 70, enabled: true } },
    rules: [{ exe: '..\\x.exe', mode: 'exclude' }, { exe: 'Code.exe', mode: 'exclude' }, { exe: 'code.exe', mode: 'custom' }],
    taskbar: { seethrough: 80 }, battery: 'x',
  })
  assert.strictEqual(d.system, undefined)
  assert.deepStrictEqual(d.windows, { opacity: 60, tintStrength: 100, border: 'none', inactive: { opacity: 70 } })
  assert.deepStrictEqual(d.rules, [{ exe: 'code.exe', mode: 'exclude' }])
  assert.strictEqual(d.taskbar, undefined, 'see-through needs the Experimental switch')
  assert.strictEqual(d.battery, 'reduce')
})

test('every preset stays readable in the worst case and keeps the wallpaper', () => {
  const kept = { system: { wallpaper: { items: [{ monitor: '*', path: 'C:\\w.png' }] } } }
  const palette = Color.palette(Buffer.from([40, 90, 200, 255, 41, 92, 205, 255, 10, 10, 10, 255]), true)
  for (const p of Cat.PRESETS) for (const appsLight of [true, false]) {
    const d = Theme.fromPreset(p.id, kept, { appsLight, palette })
    assert.strictEqual(d.system.wallpaper.items[0].path, 'C:\\w.png', p.id)
    const dark = !(typeof d.system.appsLight === 'boolean' ? d.system.appsLight : appsLight)
    const ratio = Color.worstWindowContrast(d.windows, dark)
    assert.ok(ratio >= 4.5, `${p.id} ${appsLight ? 'light' : 'dark'} ${ratio.toFixed(2)}`)
  }
})

test('contrast and palette', () => {
  assert.strictEqual(Math.round(Color.ratio('#000000', '#ffffff')), 21)
  const p = Color.palette(Buffer.from([0, 0, 220, 255, 0, 0, 225, 255, 128, 128, 128, 255]), true)
  const [r, g, b] = Color.rgb(p.accent)
  assert.ok(r > g && r > b, 'the red picture gives a red accent: ' + p.accent)
})

test('theme file round trip, and bad files are refused', () => {
  const doc = { system: { accent: '#336699', wallpaper: { items: [{ path: 'C:\\Users\\me\\a.jpg' }] } }, windows: { enabled: true, material: 'glass' } }
  const text = Theme.exportFile('  Night  ', doc)
  assert.ok(!text.includes('Users'), 'no picture paths in a shared theme')
  const back = Theme.importFile('\uFEFF' + text)
  assert.ok(back.ok)
  assert.strictEqual(back.name, 'Night')
  assert.strictEqual(back.doc.windows.material, 'glass')
  assert.strictEqual(Theme.importFile('{').reason, 'unreadable')
  assert.strictEqual(Theme.importFile('{"format":"x"}').reason, 'not-a-theme')
  assert.strictEqual(Theme.importFile(text.replace('"version": 1', '"version": 2')).reason, 'newer')
  assert.strictEqual(Theme.importFile('x'.repeat(Theme.MAX_FILE + 1)).reason, 'too-large')
})

function fakeHelper() {
  const s = { kept: null, pending: null, calls: [] }
  const status = () => ({ kept: s.kept, pending: s.pending, current: { appsLight: false, transparency: true, monitors: [] } })
  return {
    s,
    call: async (cmd, args = {}) => {
      s.calls.push([cmd, args])
      if (cmd === 'apply') { if (args.trial) s.pending = { doc: args.doc, secondsLeft: 15 }; else s.kept = args.doc }
      if (cmd === 'keep') { s.kept = s.pending.doc; s.pending = null }
      if (cmd === 'revert') s.pending = null
      if (cmd === 'reset') return { ok: true, status: status(), result: args.force ? {} : { conflicts: ['accent'] } }
      return { ok: true, status: status() }
    },
  }
}
function service(premium) {
  const helper = fakeHelper(), box = { v: null }, records = []
  const svc = Look.create({ client: helper, isPremium: () => premium, state: { read: () => box.v, write: v => { box.v = v } }, pixels: () => null, record: (a, b) => records.push([a, b]), id: () => 'id' + Math.random() })
  return { svc, helper, records }
}

test('a free account gets presets and basics, never the advanced document', async () => {
  const { svc, helper } = service(false)
  assert.strictEqual((await svc.apply({ doc: { windows: { enabled: true, opacity: 60 } } })).error, 'premium')
  await svc.apply({ preset: 'quiet-mica', system: { accent: '#112233', accentOnTaskbar: true }, doc: { windows: { opacity: 60 } } })
  const sent = helper.s.pending.doc
  assert.strictEqual(sent.windows.material, 'mica')
  assert.strictEqual(sent.windows.opacity, 100)
  assert.strictEqual(sent.system.accent, '#112233')
  assert.strictEqual(sent.system.accentOnTaskbar, undefined)
  assert.strictEqual(svc.themes('save', { name: 'a', doc: {} }).error, 'premium')
  assert.strictEqual(svc.importTheme('{}').error, 'premium')
})

test('apply is a trial; keep records it; expired keep is refused', async () => {
  const { svc, helper, records } = service(true)
  assert.strictEqual((await svc.keep()).error, 'expired')
  await svc.apply({ preset: 'dark-glass' })
  assert.ok(helper.s.calls.some(c => c[0] === 'apply' && c[1].trial === true && c[1].seconds === 15))
  const kept = await svc.keep()
  assert.ok(kept.ok)
  assert.strictEqual(records.length, 1)
  assert.strictEqual(records[0][1].preset, 'dark-glass')
})

test('reset asks before overwriting a value somebody else changed', async () => {
  const { svc } = service(false)
  const r = await svc.reset(['accent'], false)
  assert.deepStrictEqual([r.ok, r.error, r.conflicts], [false, 'conflicts', ['accent']])
  assert.ok((await svc.reset(['accent'], true)).ok)
  assert.strictEqual((await svc.reset(['bogus'])).error, 'nothing')
})

test('own themes: save, duplicate, rename, export, delete', () => {
  const { svc } = service(true)
  const a = svc.themes('save', { name: 'Mine', doc: { windows: { enabled: true } } })
  const b = svc.themes('duplicate', { id: a.id, name: 'Copy' })
  assert.strictEqual(b.themes.length, 2)
  assert.strictEqual(svc.themes('rename', { id: b.id, name: 'Other' }).themes[1].name, 'Other')
  const file = svc.themes('export', { id: a.id })
  assert.ok(svc.importTheme(file.text).ok)
  assert.strictEqual(svc.themes('delete', { id: a.id }).themes.length, 2)
})

test('the helper source and the catalog agree on what can be set', () => {
  const cs = require('fs').readFileSync(require('path').join(__dirname, '../tools/JylliLook/SystemLook.cs'), 'utf8')
  const keys = cs.match(/Keys = \{([^}]*)\}/)[1].match(/"(\w+)"/g).map(k => k.slice(1, -1))
  assert.deepStrictEqual(keys, Cat.SYSTEM_KEYS)
})

test('listed Windows settings are whitelisted by the one settings file', () => {
  const d = Theme.clean({ system: { settings: { taskbarAlign: 'left', taskView: 'yes', pointerTrail: 'long', wheelLines: 99, evil: 1, searchStyle: 'huge', badges: false } }, programs: 'yes' })
  assert.deepStrictEqual(d.system.settings, { taskbarAlign: 'left', badges: false, pointerTrail: 'long', wheelLines: 20 })
  assert.strictEqual(d.programs, undefined, 'real programs stay untouched unless switched on')
  const free = Theme.freeDoc({ system: { settings: { badges: false } } }, { system: { settings: { taskView: false } } }, {})
  assert.deepStrictEqual(free.system.settings, { taskView: false, badges: false }, 'Windows settings are free')
  assert.strictEqual(Theme.importFile(Theme.exportFile('a', { programs: true })).doc.programs, undefined)
  for (const e of Cat.SETTINGS) {
    assert.ok(e.reg || e.spi || e.special, e.id)
    if (e.values) assert.ok(Object.keys(e.values).includes(String(e.def)), e.id + ' default is an option')
  }
  assert.strictEqual(new Set(Cat.SETTINGS.map(e => e.id)).size, Cat.SETTINGS.length)
})

test('effects: only listed effects and values survive, and a free account gets the free ones', () => {
  const d = Theme.clean({ effects: { dock: { on: true, MaxScale: 9999, evil: 'x' }, nope: { on: true }, labels: { on: false } } })
  assert.deepStrictEqual(d.effects, { dock: { on: true, MaxScale: 180 } })
  const free = Theme.freeDoc({ effects: { dock: { on: true }, taskbarStyle: { on: true, theme: 'DockLike' } } }, {}, {})
  assert.deepStrictEqual(free.effects, { taskbarStyle: { on: true, theme: 'TranslucentTaskbar' } })
  const kept = Theme.freeDoc({ effects: { volumeScroll: { on: false } } }, { effects: { dock: { on: true }, volumeScroll: { on: true } } }, {})
  assert.deepStrictEqual(Object.keys(kept.effects), ['dock'])
})

test('effects need the engine and stay under the memory limit; every listed effect is pinned and worded', async () => {
  const look = require('path'), fs = require('fs')
  const run = async status => { // 31 + engine 6 + two effects of 2 is over 40
    const calls = []
    const svc = Look.create({ client: { call: async (cmd, a) => { calls.push(cmd); return { ok: true, status: { caps: {}, current: {}, ramMb: 31, ...status } } } }, isPremium: () => true, state: { read: () => null, write: () => {} }, pixels: () => null })
    return svc.apply({ doc: { windows: { enabled: true }, effects: { dock: { on: true }, clock: { on: true } } } })
  }
  assert.strictEqual((await run({ engine: { state: 'none' } })).error, 'engine')
  assert.strictEqual((await run({ engine: { state: 'ready' } })).error, 'ram')
  assert.strictEqual((await run({ ramMb: 20, engine: { state: 'ready' } })).ok, true)
  const words = ['en', 'fi'].map(l => fs.readFileSync(look.join(__dirname, `../js/lang/look-${l}.js`), 'utf8'))
  for (const e of Cat.EFFECTS) {
    assert.match(e.source + e.dll, /^[0-9a-f]{128}$/)
    for (const w of words) for (const k of [`e_${e.id}:`, `eh_${e.id}:`, ...e.controls.map(c => `k_${e.id}_${c.key}:`)]) assert.ok(w.includes(k), k)
  }
  assert.match(Cat.ENGINE.sha256, /^[0-9a-f]{64}$/)
})

test('ready-made desktops use only listed settings and effects, with words for each', () => {
  const fs = require('fs'), look = require('path')
  const words = ['en', 'fi'].map(l => fs.readFileSync(look.join(__dirname, `../js/lang/look-${l}.js`), 'utf8'))
  for (const d of Cat.DESKTOPS) {
    const c = Theme.clean({ system: { settings: d.settings }, effects: d.effects })
    assert.deepStrictEqual((c.system || {}).settings || {}, d.settings, d.id)
    assert.deepStrictEqual(c.effects || {}, d.effects, d.id)
    for (const w of words) for (const k of [`dt_${d.id}:`, `ds_${d.id}:`]) assert.ok(w.includes(k), k)
    assert.ok(Cat.ENGINE.ram + Object.keys(d.effects).reduce((n, id) => n + Cat.EFFECTS.find(e => e.id === id).ram, 0) <= Cat.LIMIT_MB)
  }
})
