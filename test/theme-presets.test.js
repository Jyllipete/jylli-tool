'use strict'
// Themes: one generated token layer (css/theme.css + js/theme-data.js) from tools/redesign/theme-lab.js,
// the same 8 ids as the settings schema, and old ids migrate to their successors.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')

const SC = require('../lib/settings/schema')
const M = require('../lib/settings/model')
const TD = require('../js/theme-data.js')

test('theme-data ids and aliases are the schema ids and aliases', () => {
  assert.deepStrictEqual(TD.ids, SC.THEME_IDS)
  assert.deepStrictEqual(TD.themes.map(t => t.id), SC.THEME_IDS)
  assert.deepStrictEqual(TD.aliases, SC.THEME_ALIASES)
  assert.strictEqual(SC.THEME_IDS.length, 8)
  for (const t of TD.themes) {
    assert.ok(t.name.en && t.name.fi, t.id)
    for (const m of ['dark', 'light']) { assert.match(t.swatch[m], /^#[0-9A-F]{6}$/i); assert.match(t.legacy[m], /^#[0-9A-F]{6}$/i) }
  }
})

test('theme.css has a block for every theme in both schemes', () => {
  const css = read('css/theme.css')
  assert.match(css, /^:root \{/m)
  assert.match(css, /^:root\[data-scheme="light"\] \{/m)
  for (const id of SC.THEME_IDS.filter(i => i !== 'jylli')) {
    assert.match(css, new RegExp(`^:root\\[data-theme="${id}"\\] \\{`, 'm'), id + ' dark')
    assert.match(css, new RegExp(`^:root\\[data-theme="${id}"\\]\\[data-scheme="light"\\] \\{`, 'm'), id + ' light')
  }
})

test('generated files are current with the theme lab', () => {
  const { execFileSync } = require('child_process')
  execFileSync(process.execPath, [path.join(root, 'tools/redesign/theme-lab.js'), '--verify'], { cwd: root, stdio: 'pipe' })
})

test('every window loads theme.css after tokens.css, and theme-data before theme-sync', () => {
  for (const f of ['index.html', 'pulse.html', 'pulse-hud.html', 'fivem-hud.html', 'fps-hud.html', 'fps-hud-settings.html', 'arma-settings.html']) {
    const s = read(f)
    const tok = s.indexOf('css/tokens.css'), th = s.indexOf('css/theme.css')
    assert.ok(tok > 0 && th > tok, f + ': theme.css after tokens.css')
    const sync = s.indexOf('js/theme-sync.js')
    if (sync > 0) assert.ok(s.indexOf('js/theme-data.js') > 0 && s.indexOf('js/theme-data.js') < sync, f + ': theme-data before theme-sync')
  }
})

test('old layers are gone: Liquid Glass, the custom accent and the per-window accent table', () => {
  assert.ok(!fs.existsSync(path.join(root, 'css/liquid-glass.css')))
  assert.doesNotMatch(read('index.html'), /liquid-glass\.css|function applyAccentColor|data-material/)
  assert.doesNotMatch(read('js/theme-sync.js'), /ACCENTS|applyAccent\b/)
  assert.ok(!SC.get('accentColor'))
  for (const f of ['js/lang/en.js', 'js/lang/fi.js']) assert.doesNotMatch(read(f), /themeLiquid|settingsCustomAccent|settingsAccentHint/)
})

test('every old theme id reads as its successor; unknown values are refused', () => {
  const e = SC.get('theme')
  const old = { violet: 'jylli', neon: 'jylli', liquid: 'jylli', forest: 'fern', rose: 'mauve', midnight: 'ultramarine', slate: 'dusk', amber: 'apricot' }
  for (const [from, to] of Object.entries(old)) assert.deepStrictEqual(M.coerce(e, from), { ok: true, value: to }, from)
  for (const id of SC.THEME_IDS) assert.deepStrictEqual(M.coerce(e, id), { ok: true, value: id }, id)
  for (const bad of ['sepia', '', null, undefined, 3, {}, 'constructor', '__proto__', 'toString']) assert.strictEqual(M.coerce(e, bad).ok, false, String(bad))
  // idempotent: a migrated value migrates to itself
  for (const to of Object.values(old)) assert.strictEqual(M.coerce(e, M.coerce(e, to).value).value, to)
})

