const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs'), path = require('path')
const catalog = require('../lib/windows/catalog')
const detect = require('../lib/windows/detect')
const model = require('../lib/windows/model')
const { entries } = require('../tools/list-tweaks')

const root = path.join(__dirname, '..')
const mainSrc = fs.readFileSync(path.join(root, 'main.js'), 'utf8')
const retiredInMain = new Set([...mainSrc.slice(mainSrc.indexOf('const RETIRED_TWEAKS = {'), mainSrc.indexOf('function retireFivemTweaks')).matchAll(/^  '([a-z0-9-]+)':/gm)].map(m => m[1]))

test('catalog: every id is a real tweak, ids are unique, every lane exists', () => {
  const tweaks = new Set(entries.map(e => e.id))
  const seen = new Set()
  for (const i of catalog.ITEMS) {
    assert.ok(tweaks.has(i.id), 'not in TWEAKS: ' + i.id)
    assert.ok(!seen.has(i.id), 'duplicate ' + i.id); seen.add(i.id)
    assert.ok(catalog.LANES.some(l => l.id === i.lane), 'lane of ' + i.id)
  }
})

test('catalog: retired lane = exactly the retired tweaks, and nothing retired is recommended or probed', () => {
  for (const i of catalog.ITEMS) {
    assert.strictEqual(i.lane === 'retired', retiredInMain.has(i.id), i.id)
    if (i.lane === 'retired') { assert.ok(!i.rec, i.id); assert.ok(!i.probe, i.id) }
  }
})

test('catalog: nothing tier 3 is recommended, and every recommended id has a tier-1/2 tweak', () => {
  const tier = Object.fromEntries(entries.map(e => [e.id, Number(e.tier)]))
  for (const i of catalog.ITEMS.filter(x => x.rec)) assert.ok(tier[i.id] < 3, i.id)
})

test('catalog: the everyday switches are the former Quality of Life ones', () => {
  assert.deepStrictEqual(catalog.ids('qol').sort(), ['boot-sound-off', 'classic-context-menu', 'cloud-sync-off', 'cortana', 'cortana-blackout', 'cortana-remnant-off', 'cross-device-off', 'explorer-perf', 'explorer-this-pc', 'lockscreen-toasts-off', 'long-paths-on', 'menu-delay-short', 'nudge-blocker', 'search-box-local', 'search-cloud-off', 'search-highlights-off', 'security-quiet', 'security-toast-off', 'show-file-extensions', 'taskbar-end-task', 'toasts-off', 'win-tips'])
})

test('detect: the script only reads', () => {
  const s = detect.buildScript()
  assert.doesNotMatch(s, /\b(Set|New|Remove|Disable|Enable|Stop|Start|Restart)-\w+|sc\.exe|bcdedit|reg add|Out-File|Set-Content/i)
  assert.match(s, /JJWIN:/)
  assert.ok(detect.requests(detect.plan()).length > 30)
})

test('detect: parse reads the last marker line and survives noise', () => {
  assert.deepStrictEqual(detect.parse('x\nJJWIN:{"a":"1","b":null}\n'), { a: '1', b: null })
  assert.strictEqual(detect.parse('nothing'), null)
  assert.strictEqual(detect.parse('JJWIN:{broken'), null)
})

test('detect: check compares per probe kind', () => {
  const r = (c, now) => detect.check(c, { [detect.keyOf(c)]: now })
  assert.strictEqual(r({ r: 'HKCU:\\x', n: 'v', eq: 0 }, '0'), 'match')
  assert.strictEqual(r({ r: 'HKCU:\\x', n: 'v', eq: 0 }, '1'), 'miss')
  assert.strictEqual(r({ r: 'HKCU:\\x', n: 'v', eq: 0 }, null), 'miss')            // value absent = Windows default
  assert.strictEqual(r({ r: 'HKLM:\\x', n: 'v', eq: { ge: 10 } }, '20'), 'match')
  assert.strictEqual(r({ r: 'HKLM:\\x', n: 'v', eq: { le: 1 } }, '2'), 'miss')
  assert.strictEqual(r({ r: 'HKLM:\\x', n: 'v', eq: 'Deny' }, 'Deny'), 'match')
  assert.strictEqual(r({ s: 'SysMain', eq: 'Disabled' }, 'disabled'), 'match')
  assert.strictEqual(r({ s: 'SysMain', eq: 'Disabled' }, 'Automatic'), 'miss')
  assert.strictEqual(r({ s: 'Nope', eq: 'Disabled' }, 'MISSING'), 'na')
  assert.strictEqual(r({ nofile: 'C:\\hiberfil.sys' }, 'False'), 'match')
  assert.strictEqual(r({ nofile: 'C:\\hiberfil.sys' }, 'True'), 'miss')
  assert.strictEqual(r({ x: 'memcomp' }, null), 'unread')
  assert.strictEqual(detect.check({ s: 'A', eq: 'x' }, {}), 'unread')
})

test('detect: evaluate -> all / some / none / na / unread', () => {
  const p = { a: [{ r: 'HKCU:\\k', n: 'a', eq: 1 }, { r: 'HKCU:\\k', n: 'b', eq: 1 }], b: [{ s: 'Gone', eq: 'Disabled' }], c: [{ r: 'HKCU:\\k', n: 'c', eq: 1 }] }
  const read = { 'r|HKCU:\\k|a': '1', 'r|HKCU:\\k|b': '0', 's|Gone': 'MISSING', 'r|HKCU:\\k|c': '1' }
  const ev = detect.evaluate(read, p)
  assert.strictEqual(ev.a.state, 'some'); assert.strictEqual(ev.b.state, 'na'); assert.strictEqual(ev.c.state, 'all')
  assert.strictEqual(ev.a.values.length, 2)
  assert.strictEqual(detect.evaluate(null, p).a.state, 'unread')
})

test('model: status of a switch', () => {
  const S = model.statusOf
  assert.strictEqual(S('applied', { state: 'all' }), 'on')
  assert.strictEqual(S('default', { state: 'all' }), 'native')
  assert.strictEqual(S('restored', { state: 'all' }), 'native')
  assert.strictEqual(S('applied', { state: 'none' }), 'drifted')
  assert.strictEqual(S('applied', { state: 'none' }, true), 'restart')
  assert.strictEqual(S('default', { state: 'none' }), 'off')
  assert.strictEqual(S('applied', { state: 'some' }), 'partial')
  assert.strictEqual(S('default', { state: 'unread' }), 'unknown')
  assert.strictEqual(S('applied', null), 'unknown')
  assert.strictEqual(S('applied', { state: 'na' }), 'unknown')
  assert.strictEqual(S('default', { state: 'na' }), 'absent')
})

function liveFor(overrides = {}) {
  const p = detect.plan(), read = {}
  for (const r of detect.requests(p)) read[r.k] = r.a === 's' || r.a === 't' ? 'Automatic' : r.a === 'f' ? 'True' : r.a === 'x' ? 'True' : null
  return detect.evaluate({ ...read, ...overrides }, p)
}

test('model: one recommended rule (open, not retired, not tier 3, no restart, no caution)', () => {
  const m = model.buildModel({ live: liveFor(), remembered: {}, meta: { 'disable-mouse-accel': { safetyTier: 1 }, 'game-dvr': { safetyTier: 1 }, 'defender-quiet': { safetyTier: 2 } },
    applic: { 'disable-fso': { show: true, state: 'caution', why: 'x' } } })
  assert.ok(m.recommendedIds.includes('game-dvr'))
  assert.ok(!m.recommendedIds.includes('disable-fso'), 'caution is never recommended')
  assert.ok(!m.recommendedIds.includes('spectre-meltdown'))
  assert.ok(!m.recommendedIds.includes('hibernate'), 'not in the recommended set')
  assert.deepStrictEqual(m.recommendedIds, m.items.filter(i => i.rec).map(i => i.id))
  // a switch that Windows already has is not offered again
  const live = liveFor({ 'r|HKCU:\\System\\GameConfigStore|GameDVR_Enabled': '0', 'r|HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR|AppCaptureEnabled': '0' })
  const m2 = model.buildModel({ live, remembered: {}, meta: {}, applic: {} })
  assert.strictEqual(m2.items.find(i => i.id === 'game-dvr').status, 'native')
  assert.ok(!m2.recommendedIds.includes('game-dvr'))
})

test('model: drift is found, restart is held back, retired shows only when applied', () => {
  const live = liveFor()
  const m = model.buildModel({ live, remembered: { 'game-dvr': 'applied', 'sticky-keys-guard': 'applied', hpet: 'applied' }, restart: ['sticky-keys-guard'], meta: { hpet: { retired: 'because' } }, applic: {} })
  assert.deepStrictEqual(m.drifted, ['game-dvr'])
  assert.deepStrictEqual(m.pendingRestart, ['sticky-keys-guard'])
  assert.ok(m.items.find(i => i.id === 'hpet' && i.retired && i.lane === 'retired' && i.retiredWhy === 'because'))
  assert.ok(!m.items.some(i => i.id === 'mmcss'), 'retired and never applied: not shown')
  assert.strictEqual(m.verdict.kind, 'attention')
  assert.ok(!m.recommendedIds.includes('game-dvr'), 'a drifted switch is put back, not recommended')
})

test('model: applicability hides what does not apply, everyday rows are marked, unread has no live verdict', () => {
  const m = model.buildModel({ live: liveFor(), remembered: {}, meta: {}, applic: { 'compat-tasks-off': { show: false, state: 'hidden' } } })
  assert.ok(!m.items.some(i => i.id === 'compat-tasks-off'))
  const q = model.buildModel({ live: liveFor(), remembered: {}, meta: {}, applic: {} })
  assert.ok(['qol-search', 'qol-quiet', 'qol-explorer'].every(l => q.lanes.some(x => x.id === l)))
  assert.ok(q.items.every(i => i.everyday === (catalog.scopeOf(i.id) === 'qol')))
  const u = model.buildModel({ live: null, remembered: { 'game-dvr': 'applied' }, meta: {}, applic: {} })
  assert.strictEqual(u.verdict.kind, 'unread')
  assert.strictEqual(u.items.find(i => i.id === 'game-dvr').status, 'unknown')
})

test('detect: defaults, bits, one byte of a binary value, any-of, power plan and apps', () => {
  const run = (id, readings) => detect.evaluate(readings, { [id]: catalog.byId[id].probe })[id].state
  const all = (id, fn) => Object.fromEntries(detect.requests({ [id]: catalog.byId[id].probe }).map(q => [q.k, fn(q)]))
  // Sticky Keys: only the shortcut bit counts, whatever the other choices are; an absent value is the Windows default (shortcut on)
  assert.strictEqual(run('sticky-keys-guard', all('sticky-keys-guard', q => (q.p.includes('StickyKeys') ? '0' : q.p.includes('Toggle') ? '56' : '120'))), 'all')
  assert.strictEqual(run('sticky-keys-guard', all('sticky-keys-guard', () => null)), 'none')
  // a menu delay someone already set lower than 100 is done, not "not set"
  assert.strictEqual(run('menu-delay-short', all('menu-delay-short', () => '1')), 'all')
  assert.strictEqual(run('menu-delay-short', all('menu-delay-short', () => null)), 'none')
  assert.strictEqual(run('game-mode-on', all('game-mode-on', () => null)), 'all', 'Game Mode is on by default')
  assert.strictEqual(run('visual-effects', all('visual-effects', q => (q.n === 'UserPreferencesMask' ? '144 18 3 128 16 0 0 0' : '0'))), 'all')
  assert.strictEqual(run('visual-effects', all('visual-effects', q => (q.n === 'UserPreferencesMask' ? '158 62 7 128 18 0 0 0' : '1'))), 'none')
  assert.strictEqual(run('search-box-local', all('search-box-local', q => (q.n === 'DisableSearchBoxSuggestions' ? '1' : null))), 'all')
  assert.strictEqual(run('usb-suspend', all('usb-suspend', () => '0,0')), 'all')
  assert.strictEqual(run('usb-suspend', all('usb-suspend', () => '1,0')), 'none')
  assert.strictEqual(run('usb-suspend', all('usb-suspend', () => null)), 'unread')
  assert.strictEqual(run('cortana-remnant-off', all('cortana-remnant-off', () => 'MISSING')), 'all')
  assert.strictEqual(run('compat-scanner-off', all('compat-scanner-off', q => (q.n === 'Microsoft Compatibility Appraiser Exp' ? 'Disabled' : 'MISSING'))), 'all', 'tasks that are not on this build do not count')
})

test('goals: met, pending and hidden members', () => {
  const goal = (items, id) => require('../lib/windows/goals').buildGoals(items).find(g => g.id === id)
  const row = (id, status, more) => ({ id, status, tier: 1, remembered: 'default', retired: false, ...more })
  const g = goal([row('telemetry', 'off'), row('telemetry-zero', 'native'), row('activity-history-off', 'partial'), row('ceip-policy-off', 'absent'), row('capability-ruleset', 'off', { tier: 2, caution: 'x' })], 'private')
  assert.deepStrictEqual([g.total, g.done, g.todo, g.state], [3, 1, ['activity-history-off'], 'part'])
  assert.strictEqual(goal([row('game-dvr', 'on'), row('game-mode-on', 'native')], 'game').state, 'done')
  assert.strictEqual(goal([], 'game'), undefined)
})
