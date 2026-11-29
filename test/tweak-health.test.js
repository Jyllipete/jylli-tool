'use strict'
// "Reverted by Windows" reports: every check must match what the tweak really writes, and a value that could not be read is never a revert.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const Health = require('../lib/tweak-health')
const Flags = require('../js/tweak-flags')
const { createJournalService } = require('../lib/journal-service')

const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8').replace(/\r/g, '')
const between = (a, b) => { const i = main.indexOf(a); assert.ok(i >= 0, a); const j = main.indexOf(b, i + a.length); assert.ok(j > i, b); return main.slice(i, j) }
const retired = new Set([...between('const RETIRED_TWEAKS = {', '\n}\n').matchAll(/^  '([a-z0-9-]+)':/gm)].map(m => m[1]))
/** The source of a tweak's apply (up to its restore). */
function applySource(id) {
  const entry = new RegExp(`^  '${id}': [{]$`, 'm').exec(main)
  assert.ok(entry, 'tweak ' + id + ' exists')
  const body = main.slice(entry.index, main.indexOf('\n  },', entry.index))
  const a = body.indexOf('apply:'), r = body.indexOf('restore:', a)
  return body.slice(a, r > a ? r : undefined)
}

test('every checked value is one the tweak writes, and no retired tweak is checked', () => {
  assert.ok(retired.has('mmcss') && retired.has('hpet'), 'the retired list was read')
  for (const [id, v] of Object.entries(Health.VERIFY)) {
    assert.ok(!retired.has(id), id + ' is retired')
    const src = applySource(id)
    assert.ok(src.includes(v.name), `${id} apply writes ${v.name}`)
    assert.ok(src.includes(path.win32.basename(v.path)), `${id} apply writes under ${v.path}`)
  }
})

test('restart checks cover offered tweaks only, and the probe answers exactly those', () => {
  for (const id of Flags.REBOOT_IDS) assert.ok(!retired.has(id), id + ' is retired')
  const probe = between("ipcMain.handle('get-tweak-states'", 'return out')
  const answered = [...probe.matchAll(/^      "([a-z0-9-]+)=[$]/gm)].map(m => m[1])
  assert.deepStrictEqual(answered.sort(), [...Flags.REBOOT_IDS].sort())
  // msi-mode is read on the same device class it is written to
  assert.ok(probe.includes('{4d36e968-e325-11ce-bfc1-08002be10318}'))
  assert.ok(applySource('msi-mode').includes('{4d36e968-e325-11ce-bfc1-08002be10318}'))
})

test('power-throttling creates its key before writing (a stock Windows has none) and never empties an existing one', () => {
  const src = applySource('power-throttling')
  assert.ok(src.indexOf('New-Item') >= 0 && src.indexOf('New-Item') < src.indexOf('Set-ItemProperty'))
  assert.ok(src.includes('if (-not (Test-Path'))
})

test('judge: active, off, and unknown when the value was not read', () => {
  const v = { expect: 4294967295 }
  assert.strictEqual(Health.judge(v, { ok: true, out: 'JJV:=-1' }), 'active')
  assert.strictEqual(Health.judge(v, { ok: true, out: 'JJV:=10' }), 'off')
  assert.strictEqual(Health.judge(v, { ok: true, out: 'JJV:absent' }), 'off')
  for (const r of [{ ok: false, out: '' }, { ok: true, out: '' }, { ok: true, out: 'noise' }, undefined]) assert.strictEqual(Health.judge(v, r), 'unknown')
  assert.strictEqual(Health.judge({ expect: '0' }, { ok: true, out: 'JJV:=0' }), 'active')
})

test('check: failed reads are unknown, retired and replaced switches are skipped', async () => {
  const settings = { tweak_telemetry: 'applied', tweak_cortana: 'applied', 'tweak_tdr-delay': 'applied', 'tweak_gpu-hwsch': 'applied', 'tweak_gpu-hags-off': 'applied', 'tweak_game-dvr': 'restored', tweak_mmcss: 'applied' }
  const runPS = async s => {
    if (s.includes('AllowTelemetry')) return { ok: true, out: 'JJV:=0' }
    if (s.includes('AllowCortana')) return { ok: false, out: '', err: 'timeout' }
    if (s.includes('TdrDelay')) throw new Error('spawn failed')
    throw new Error('unexpected read: ' + s)
  }
  assert.deepStrictEqual(await Health.check(settings, runPS), { checked: 1, reverted: [], unknown: ['tdr-delay', 'cortana'] })
  assert.deepStrictEqual(Health.toCheck({ tweak_telemetry: 'applied' }, id => id === 'telemetry'), [])
})

test('after a restart only an explicit "no" resets a flag', () => {
  const s = { 'tweak_msi-mode': 'applied', 'tweak_gpu-hwsch': 'applied', 'tweak_disable-mpo': 'applied', 'tweak_cursor-max-rate': 'applied', tweak_hpet: 'applied' }
  assert.deepStrictEqual(Flags.verifyAfterReboot(s, { 'msi-mode': true, 'gpu-hwsch': false }), { verified: ['msi-mode'], reset: ['gpu-hwsch'], unknown: ['disable-mpo'] })
  const failed = Flags.verifyAfterReboot(s, null)
  assert.deepStrictEqual(failed.reset, [])
  assert.deepStrictEqual(failed.unknown, ['msi-mode', 'gpu-hwsch', 'disable-mpo'])
})

test('applying one HAGS switch releases the other, alone and in a batch', async () => {
  const tweak = { name: 'x', safetyTier: 1, apply: async () => {}, restore: async () => {} }
  const tweaks = { 'gpu-hwsch': tweak, 'gpu-hags-off': tweak }
  let settings = { 'tweak_gpu-hwsch': 'applied' }
  const emitted = []
  const svc = createJournalService({
    file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'th-')), 'j.jsonl'),
    runPS: async () => ({ ok: true, out: '' }), runCmd: async () => ({ ok: true, out: '' }), tweaks,
    hasTweak: (id, action = 'apply') => !!tweaks[id] && typeof tweaks[id][action] === 'function',
    isPlanExcluded: () => false, requiresPremium: () => true, createRestorePoint: async () => ({ ok: true }),
    emit: (ch, p) => emitted.push([ch, p]), loadSettings: () => ({ ...settings }), saveSettings: s => { settings = { ...s } },
  })
  await svc.invokeTweak('gpu-hags-off', 'apply', () => {})
  assert.strictEqual(settings['tweak_gpu-hwsch'], 'restored')
  assert.deepStrictEqual(emitted.filter(e => e[0] === 'settings-patch'), [['settings-patch', { 'tweak_gpu-hwsch': 'restored' }]])
  await svc.applyBatch({ items: [{ tweakId: 'gpu-hags-off', action: 'apply' }, { tweakId: 'gpu-hwsch', action: 'apply' }], restorePoint: 'skip' })
  assert.strictEqual(settings['tweak_gpu-hwsch'], 'applied')
  assert.strictEqual(settings['tweak_gpu-hags-off'], 'restored')
})
