'use strict'
// One test per bug found in the 2026-12 audit (docs/AUTO_OPTI_AUDIT.md).
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const { createRunner } = require('../lib/auto-opti/run')
const controls = require('../lib/auto-opti/controls')
const { PROBES2 } = require('../lib/auto-opti/probes2')
const ui = require('../js/auto-opti')

const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8')
const tweakSource = id => main.slice(main.indexOf(`\n  '${id}': {`), main.indexOf('\n  },', main.indexOf(`\n  '${id}': {`)))

function harness(over = {}) {
  const h = { settings: {}, noted: [], log: [] }
  h.deps = {
    emit: () => {}, hasTweak: () => true, tierOf: () => 1,
    createRestorePoint: async () => ({ ok: true }),
    isApplied: async () => false, metrics: async () => null,
    svc: { withContext: async (_, fn) => fn(), invokeTweak: async id => { h.log.push('apply ' + id) }, runRecorded: async (c, a, m, fn) => fn(async () => ({ out: '' }), async () => ({}), x => h.noted.push(x)) },
    controls: controls.CONTROLS, journaledControls: controls.JOURNALED,
    loadSettings: () => h.settings, saveSettings: s => { h.settings = s }, ...over,
  }
  return h
}
const step = (tweakId, extra = {}) => ({ stepId: 'f:' + tweakId, findingId: 'f', module: 'gpu', type: 'tweak', tweakId, ...extra })
const planOf = (...steps) => ({ steps, modules: [] })

test('the timer resolution is read in the right unit (100 ns steps)', () => {
  const parse = PROBES2.find(p => p.id === 'cpu2').parse
  const r = parse(JSON.stringify({ layout: null, timer: { min: 156250, max: 5000, cur: 5000 } }))
  assert.deepStrictEqual(r.cpuX.timer, { curMs: 0.5, minMs: 15.625, maxMs: 0.5 })
})

test('the page sees the conflicts Undo really reports', () => {
  assert.strictEqual(ui.conflictCount({ ok: false, conflict: true, results: [{ ok: true, conflicts: [] }, { ok: false, conflicts: [{}, {}] }] }), 2)
  assert.strictEqual(ui.conflictCount({ ok: false, results: [] }), 0)
})

test('a step that was already in place asks for no restart and still marks the tweak applied', async () => {
  const h = harness({ isApplied: async () => true })
  const r = await createRunner(h.deps).run({ plan: planOf(step('gpu-hwsch', { reboot: true })), profile: {} })
  assert.strictEqual(r.rebootRequired, false)
  assert.strictEqual(h.settings['tweak_gpu-hwsch'], 'applied')
})

test('a slow step is waited for before the next one starts', async () => {
  const h = harness({ taskTimeoutMs: 20, graceMs: 2000 })
  h.deps.svc.invokeTweak = async id => { h.log.push('start ' + id); if (id === 'game-dvr') await new Promise(r => setTimeout(r, 80)); h.log.push('end ' + id) }
  const r = await createRunner(h.deps).run({ plan: planOf(step('game-dvr'), step('game-mode-on')), profile: {} })
  assert.deepStrictEqual(h.log, ['start game-dvr', 'end game-dvr', 'start game-mode-on', 'end game-mode-on'])
  assert.strictEqual(r.results[0].status, 'failed')
})

test('a failed restore point is reported by one name the page knows', async () => {
  const h = harness({ createRestorePoint: async () => ({ ok: false, reason: 'Die Wiederherstellung ist deaktiviert', code: 'not_created' }) })
  const r = await createRunner(h.deps).run({ plan: planOf(step('game-dvr')), profile: {} })
  assert.strictEqual(r.reason, 'restore-point-failed')
  assert.strictEqual(ui.reasonKey(r.reason), 'rRestore')
})

test('background recording is only "already off" when both switches are off', () => {
  const src = tweakSource('game-dvr')
  assert.ok(/check:[\s\S]{0,600}AppCaptureEnabled/.test(src))
})

test('the Sticky Keys guard only removes the shortcut and keeps the feature settings', () => {
  const src = tweakSource('sticky-keys-guard')
  assert.ok(!/-Value "506"|-Value "58"|-Value "122"/.test(src), 'writes fixed flag values')
  assert.ok(src.includes('-bnot 4'), 'clears the hotkey bit')
})

test('mouse acceleration and Sticky Keys take effect without signing out', () => {
  const live = require('../lib/auto-opti/input-live').script()
  assert.ok(live.includes('SystemParametersInfo'))
  assert.ok(tweakSource('disable-mouse-accel').includes('inputLive'))
  assert.ok(tweakSource('sticky-keys-guard').includes('inputLive'))
})

// ── network adapter settings: by registry keyword, on the adapter in use, with exact undo ──
const nicPs = (state, calls) => async script => {
  calls.push(script)
  const out = []
  for (const k of Object.keys(state)) {
    if (!script.includes(`'${k}'`)) continue
    const before = state[k]
    if (/Set-NetAdapterAdvancedProperty/.test(script) && before !== '0') state[k] = '0'
    out.push(`JJNIC:${k}|${before}|${state[k]}`)
  }
  return { ok: true, out: out.join('\n') }
}

test('adapter settings are set by keyword, journaled with their old value, and reported', async () => {
  const state = { '*EEE': '1', EnableGreenEthernet: '0' }, calls = [], noted = []
  const r = await controls.nicProps({ params: { set: 'eee' }, profile: { net: { primary: 'ethernet', name: "Ethernet 'LAN'" } }, runPS: nicPs(state, calls), rec: { ps: nicPs(state, calls), note: c => noted.push(c) } })
  assert.strictEqual(r.status, 'ok')
  assert.deepStrictEqual(noted, [{ kind: 'nic-prop', adapter: "Ethernet 'LAN'", keyword: '*EEE', before: { exists: true, value: '1' }, after: { exists: true, value: '0' } }])
  assert.ok(calls[0].includes("'Ethernet ''LAN'''"), 'adapter name is quoted')
  assert.ok(calls[0].includes('[WildcardPattern]::Escape'), 'a keyword with * matches only itself')
})

test('a Maximum-only control cannot run in a Safe plan', async () => {
  const h = harness({ runPS: async () => ({ ok: true, out: '' }) })
  const s = { stepId: 'max-offloads:nic-props', findingId: 'max-offloads', module: 'network', type: 'control', control: 'nic-props', params: { set: 'offloads' } }
  const r = await createRunner(h.deps).run({ plan: { ...planOf(s), intensity: 'safe' }, profile: { net: { primary: 'ethernet', name: 'E' } } })
  assert.deepStrictEqual([r.results[0].status, r.results[0].reason], ['skipped', 'not-allowed'])
})
