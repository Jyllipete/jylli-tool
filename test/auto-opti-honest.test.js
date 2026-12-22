'use strict'
// An honest catalogue: startup items matched by exact program, tidy-ups never counted as performance, risky things never pre-ticked.
const test = require('node:test')
const assert = require('node:assert')
const ao = require('../lib/auto-opti')
const metrics = require('../lib/auto-opti/metrics')
const profiles = require('./fixtures/auto-opti/profiles').P
const ui = require('../js/auto-opti')

const item = (name, cmd = '', company = '') => ({ name, cmd, company, enabled: true })
const pick = (...a) => ao.startup.classify(item(...a))

test('a look-alike name is not the program', () => {
  assert.strictEqual(pick('ZoomIt', '"C:\\Tools\\ZoomIt64.exe"').safeToDisable, false)
  assert.strictEqual(pick('Helper', '"C:\\Program Files (x86)\\Steam\\tools\\mytool.exe"').safeToDisable, false)
  assert.strictEqual(pick('NitroSense', '"C:\\Program Files\\Acer\\NitroSense\\NitroSense.exe"').safeToDisable, false)
  assert.strictEqual(pick('Nitro Pro', '"C:\\Program Files\\Nitro\\nitro_pdf.exe"').safeToDisable, false)
})

test('things that guard the PC, run its hardware or serve others are never offered', () => {
  for (const [n, c] of [['Riot Vanguard', '"C:\\Program Files\\Riot Vanguard\\vgtray.exe"'], ['Lenovo Hotkeys', '"C:\\x\\LenovoHotkeys.exe"'],
    ['Plex Media Server', '"C:\\x\\Plex Media Server.exe"'], ['PredatorSense', '"C:\\x\\PSLauncher.exe"']]) assert.strictEqual(pick(n, c).safeToDisable, false, n)
})

test('real launchers and chat apps are still found, also behind an updater stub', () => {
  assert.strictEqual(pick('Discord', '"C:\\u\\Discord\\Update.exe" --processStart Discord.exe').category, 'chat')
  assert.strictEqual(pick('Steam', '"C:\\Program Files (x86)\\Steam\\steam.exe" -silent').defaultOn, true)
  assert.strictEqual(pick('x', 'C:\\x\\EpicGamesLauncher.exe -silent').category, 'launcher')
})

test('tidy-ups are labelled, listed last and never counted as holding the PC back', () => {
  const list = ao.findings.findings(profiles.cluttered(), { useCase: 'fps' })
  const tidy = list.filter(f => f.evidence === 'tidy')
  assert.ok(['telemetry', 'junk', 'search-web'].every(id => tidy.some(f => f.id === id)))
  assert.ok(list.every(f => ['measured', 'known', 'tidy'].includes(f.evidence)))
  assert.ok(list.findIndex(f => f.evidence === 'tidy') > list.map(f => f.evidence !== 'tidy').lastIndexOf(true))
  assert.strictEqual(ui.headline(list).n, list.filter(f => f.kind !== 'info' && f.evidence !== 'tidy').length)
})

test('nothing with a real downside is ticked for the user, and nothing is offered without a reason', () => {
  const list = ao.findings.findings(profiles.cluttered(), { useCase: 'fps' })
  for (const id of ['hibernate', 'usb-suspend']) assert.strictEqual(list.find(f => f.id === id).defaultOn, false, id)
  assert.ok(!list.some(f => f.id === 'ui-snappy'))
})

test('before and after never compares a long-running PC with a fresh one', () => {
  const before = { procs: 200, services: 90, ramUsedGB: 12, idleCpuPct: 8, startupEnabled: 9, freeDiskGB: 10 }
  const after = { procs: 120, services: 80, ramUsedGB: 6, idleCpuPct: 1, startupEnabled: 5, freeDiskGB: 14 }
  assert.deepStrictEqual(metrics.diff(before, after).map(r => r.key), ['startupEnabled', 'freeDiskGB'])
})
