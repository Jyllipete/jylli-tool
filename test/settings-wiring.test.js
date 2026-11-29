'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')
const main = read('main.js'), preload = read('preload.js'), html = read('index.html'), page = read('js/settings/page.js')

test('every settings2 call in preload has a handler and the page loads its scripts in order', () => {
  const channels = [...preload.matchAll(/invoke\('(settings2-[a-z-]+)'/g)].map(m => m[1])
  assert.ok(channels.length >= 6)
  for (const c of channels) assert.ok(main.includes(`ipcMain.handle('${c}'`), c)
  assert.match(preload, /ipcRenderer\.on\('settings2-update'/)
  const order = ['lib/settings/schema.js', 'lib/settings/model.js', 'lib/settings/search.js', 'lib/settings/update-state.js', 'js/settings/pure.js', 'js/settings/views.js', 'js/settings/page.js', 'js/pages/settings.js']
  const at = order.map(f => html.indexOf(`<script src="${f}">`))
  assert.ok(at.every((n, i) => n > 0 && (!i || n > at[i - 1])), JSON.stringify(at))
  assert.match(html, /css\/settings\.css/)
})

test('every setting has a writer in the page, and the writers exist', () => {
  const SC = require('../lib/settings/schema')
  const table = page.slice(page.indexOf('const APPLY = {'), page.indexOf('async function applyValue'))
  for (const e of SC.LIST) if (!e.presence) assert.match(table, new RegExp(`\\n    ${e.key}:`), e.key)
  for (const m of table.matchAll(/root\.(settings[A-Za-z]+|setLanguage|toggleAdvancedMode|applyTheme|applyAccentColor)\b/g)) assert.match(html, new RegExp(`function ${m[1]}\\(`), m[1])
})

test('the updater reports to the page and no longer calls itself', () => {
  assert.doesNotMatch(main, /const sendLog = \(msg\) => sendLog/)
  for (const ev of ['checking-for-update', 'update-available', 'update-not-available', 'download-progress', 'update-downloaded', 'error']) {
    assert.match(main, new RegExp(`autoUpdater\\.on\\('${ev}'[\\s\\S]{0,200}update(Event|Checked)\\(`), ev)
  }
  assert.match(main, /return \{ ok: true, available, version:/)
  assert.doesNotMatch(html, /function runUpdateCheck/)
})

test('silent mode belongs to the main process and follows the game session', () => {
  assert.match(main, /async function gameSessionStart[\s\S]{0,600}silentModeSync\(\)/)
  assert.match(main, /async function gameSessionEnd[\s\S]{0,2500}silentModeSync\(\)/)
  assert.match(main, /silentModeRecover\(\)\)/)
  assert.match(main, /silentModeSync\(false\)/)
  assert.doesNotMatch(html, /setFocusAssist|setSelfPriority|discordSetSilent/)
  assert.doesNotMatch(preload, /setFocusAssist|setSelfPriority|discordSetSilent/)
  // nothing of ours saved = the user's own notification setting is left alone
  assert.match(main, /const snap = snapshots\.load\('focus-assist'\)\n\s*if \(!snap\) return/)
})

test('the FPS HUD switch sends the wanted state, and low-resource mode acts at once', () => {
  assert.match(preload, /toggleFpsHud:\s*\(on\)\s*=> ipcRenderer\.invoke\('toggle-fps-hud', on\)/)
  assert.match(main, /typeof on === 'boolean' \? on : !settings\.ariaFpsHudEnabled/)
  assert.match(main, /ipcMain\.handle\('set-low-resource-mode', \(\) => \{\n\s*if \(_trayHidden\)/)
})

test('search covers both languages', () => {
  assert.ok(page.includes("['en', 'fi'].map"))
})

test('saves are sanitised and the update check time is main-owned', () => {
  assert.match(main, /SettingsModel\.sanitize\(mergeIncoming\(/)
  assert.match(main, /MAIN_OWNED_SETTINGS = \[[^\]]*'updateLastCheckAt'/)
})
