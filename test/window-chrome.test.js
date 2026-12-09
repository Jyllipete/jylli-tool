'use strict'
// Window chrome (redesign spec 8): native caption buttons on the windows whose close needs no question; Pulse keeps its own.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
const main = read('main.js')

test('main, Arma settings and FPS HUD settings use chromeOpts with their title bar height', () => {
  assert.match(main, /minHeight: 660,\r?\n\s+\.\.\.chromeOpts\(40\)/)
  assert.match(main, /minHeight: 520,\r?\n\s+\.\.\.chromeOpts\(44\)/)
  assert.match(main, /width: 480, height: 560, \.\.\.chromeOpts\(40\)/)
  assert.strictEqual((main.match(/chromeTrack\(/g) || []).length, 3)   // one call per window
})

test('Pulse keeps its own caption buttons: its close asks first while a boost runs', () => {
  const pulse = main.slice(main.indexOf('pulseWindow = new BrowserWindow({'), main.indexOf('const win = pulseWindow'))
  assert.match(pulse, /frame: false/)
  assert.doesNotMatch(pulse, /chromeOpts/)
  assert.match(read('js/pulse/cockpit.js'), /S\.boost\.active\) \{ \$\('ck-keep'\)\.hidden = false/)
})

test('Mica only on Windows 11 22H2+, a solid background otherwise, and a save cannot fail because of chrome', () => {
  assert.match(main, /const chromeMica = \(\) => process\.platform === 'win32' && Number\(os\.release\(\)\.split\('\.'\)\[2\] \|\| 0\) >= 22621/)
  assert.match(main, /chromeMica\(\) \? \{ backgroundMaterial: 'mica', backgroundColor: '#00000000' \} : \{ backgroundColor: windowBg\(\) \}/)
  assert.match(main, /try \{ chromeRefresh\(\) \} catch \{\}/)
  assert.match(main, /nativeTheme\.on\('updated', chromeRefresh\)/)
})

test('the page hides its own caption buttons only when Windows draws them', () => {
  assert.match(read('js/theme-sync.js'), /toggleAttribute\('data-wco', !!\(o && o\.visible\)\)/)
  for (const f of ['index.html', 'arma-settings.html', 'fps-hud-settings.html']) assert.match(read(f), /css\/jy-chrome\.css/, f)
  assert.doesNotMatch(read('pulse.html'), /jy-chrome\.css/)
  assert.match(read('css/jy-chrome.css'), /:root\[data-wco\] \.j-winbtns/)
})
