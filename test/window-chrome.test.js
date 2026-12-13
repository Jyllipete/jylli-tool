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
  assert.strictEqual((main.match(/chromeTrack\(/g) || []).length, 4)   // one call per window
})

test('Pulse uses native buttons, and its native close still asks first while a boost runs', () => {
  const pulse = main.slice(main.indexOf('pulseWindow = new BrowserWindow({'), main.indexOf('const wcId = win.webContents.id'))
  assert.ok(pulse.includes('...chromeOpts(40)'))
  assert.ok(!pulse.includes('frame: false'))
  // close is held back and handed to the page unless the page itself confirmed, the app is quitting, Windows is logging off,
  // or the page is dead or still loading (it has not registered its listener yet, so nothing would ever answer)
  assert.ok(pulse.includes("win.on('close', e => { if (win.__puCloseOk || puQuitting || win.webContents.isCrashed() || win.webContents.isLoading()) return; e.preventDefault(); win.webContents.send('pulse2-close-request') })"))
  assert.ok(pulse.includes("win.on('session-end', () => { win.__puCloseOk = true })"))
  assert.ok(main.includes("pulseWindow.__puCloseOk = true; pulseWindow.close()"))
  // the old close-pulse-window channel must skip the question too, or the window survives while main forgets it
  assert.match(main, /ipcMain\.handle\('close-pulse-window'[\s\S]{0,260}__puCloseOk = true; pulseWindow\.close\(\)/)
  assert.ok(main.includes("app.on('before-quit', () => { puQuitting = true })"))
  assert.ok(read('preload.js').includes("onPulse2CloseRequest:   (cb)     => on('pulse2-close-request', cb),"))
  const ck = read('js/pulse/cockpit.js')
  assert.ok(ck.includes("const askClose = () => { if (S.boost.active) { $('ck-keep').hidden = false; $('ck-keep-yes').focus() } else A.pulse2CloseCockpit() }"))
  assert.ok(ck.includes("$('ck-close').addEventListener('click', askClose)"))
  assert.ok(ck.includes('A.onPulse2CloseRequest(askClose)'))
})

test('Mica only on Windows 11 22H2+, a solid background otherwise, and a save cannot fail because of chrome', () => {
  assert.match(main, /const chromeMica = \(\) => process\.platform === 'win32' && Number\(os\.release\(\)\.split\('\.'\)\[2\] \|\| 0\) >= 22621/)
  assert.match(main, /chromeMica\(\) \? \{ backgroundMaterial: 'mica', backgroundColor: '#00000000' \} : \{ backgroundColor: windowBg\(\) \}/)
  assert.match(main, /try \{ chromeRefresh\(\) \} catch \{\}/)
  assert.match(main, /nativeTheme\.on\('updated', chromeRefresh\)/)
})

test('the page hides its own caption buttons only when Windows draws them', () => {
  assert.match(read('js/theme-sync.js'), /toggleAttribute\('data-wco', !!\(o && o\.visible\)\)/)
  for (const f of ['index.html', 'arma-settings.html', 'fps-hud-settings.html', 'pulse.html']) assert.match(read(f), /css\/jy-chrome\.css/, f)
  assert.match(read('css/jy-chrome.css'), /:root\[data-wco\] \.j-winbtns/)
  assert.match(read('css/jy-chrome.css'), /:root\[data-wco\] #ck-close/)
})
