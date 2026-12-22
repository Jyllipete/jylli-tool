const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const P = require('../js/cpumem/pure')
const topology = require('../lib/cpumem/topology')
const memory = require('../lib/cpumem/memory')
const findings = require('../lib/cpumem/findings')
const limits = require('../lib/cpumem/limits')
const speed = require('../lib/cpumem/speedtest')

const root = path.join(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')
const LANG = vm.runInNewContext(['js/lang/en.js', 'js/lang/fi.js', 'js/lang/network-en.js', 'js/lang/network-fi.js', 'js/lang/cpumem-en.js', 'js/lang/cpumem-fi.js'].map(read).concat(';LANG').join('\n'), {})

const m = (from, n) => String(((1n << BigInt(n)) - 1n) << BigInt(from))
const topo = topology.build({ topo: [...Array.from({ length: 4 }, (_, i) => `C|0|0|${m(i * 2, 2)}`), `L|3|${96 * 1024}|0|${m(0, 8)}`] }, { x3d: true })

test('pure: the die model puts the latest numbers on the right cores and marks a previewed plan', () => {
  const frame = { cpu: { total: { util: 50, mhz: 4000 }, cores: [{ n: 0, util: 80, mhz: 4500, parked: false }, { n: 1, util: 10, mhz: 3000, parked: false }, { n: 2, util: 0, mhz: 800, parked: true }, { n: 3, util: 0, mhz: 800, parked: true }] } }
  const d = P.dieModel(topo, frame, [0, 1])
  assert.strictEqual(d.groups.length, 1); assert.ok(d.groups[0].vcache); const [c0, c1] = d.groups[0].cores
  assert.deepStrictEqual([c0.util, c0.mhz, c0.parked, c0.keep], [80, 3750, false, true]); assert.deepStrictEqual([c1.parked, c1.keep], [true, false]); assert.strictEqual(d.groups[0].parked, 1)
  const none = P.dieModel(topo, null, null); assert.ok(none.groups[0].cores.every(c => c.util === null && c.keep === null))
  assert.strictEqual(P.dieModel({ ok: false }, null), null)
})
test('pure: package readout, formats and load tones', () => {
  assert.deepStrictEqual(P.packageRead({ cpu: { total: { util: 49.6, mhz: 3000 }, parkedCount: 2 } }, 2400), { util: 50, mhz: 3000, ratio: 1.3, parked: 2 }); assert.strictEqual(P.packageRead(null, 2400).util, null)
  assert.deepStrictEqual([P.fmtMB(640), P.fmtMB(6246), P.fmtMB(null), P.fmtGHz(4620), P.fmtGHz(0), P.pct(null)], ['640 MB', '6.1 GB', '–', '4.62', '–', '–'])
  assert.deepStrictEqual([null, 10, 50, 80, 99].map(P.loadTone), ['idle', 'idle', 'ok', 'warn', 'bad'])
})
test('pure: the headline is a serious finding, then a warning, then a reverted switch, then open recommendations, then clean', () => {
  const model = { live: true, drifted: [], recommendedIds: [] }
  assert.strictEqual(P.verdict(null, []).kind, 'unread'); assert.strictEqual(P.verdict(model, []).kind, 'clean'); assert.deepStrictEqual(P.verdict(model, [], true).vars, { paused: 1 })
  assert.strictEqual(P.verdict({ ...model, live: false }, []).kind, 'unread')
  assert.strictEqual(P.verdict({ ...model, recommendedIds: ['a'] }, []).kind, 'open')
  assert.strictEqual(P.verdict({ ...model, drifted: ['a'], recommendedIds: ['b'] }, []).kind, 'drift')
  const warn = { id: 'power-saver', tone: 'warn', vars: {} }, bad = { id: 'thermal', tone: 'bad', vars: { c: 97.4 } }, info = { id: 'ram-mixed', tone: 'info', vars: {} }
  const v = P.verdict({ ...model, drifted: ['a'] }, [warn, bad])
  assert.deepStrictEqual([v.kind, v.id, v.tone, v.vars], ['finding', 'thermal', 'danger', { c: 97.4 }])
  assert.strictEqual(P.verdict({ ...model, drifted: ['a'] }, [warn]).kind, 'finding', 'a real problem outranks a reverted switch')
  assert.strictEqual(P.verdict(model, [info]).kind, 'clean', 'a note never takes the headline')
})
test('pure: trend points, speed values and the comparison outcome', () => {
  assert.strictEqual(P.trendPoints([5], 80, 22, 25), ''); assert.strictEqual(P.trendPoints([0, 25], 80, 22, 25), '0.0,21.0 80.0,1.0')
  assert.deepStrictEqual([P.fmtSpeed(12.34), P.fmtSpeed(512.6), P.fmtSpeed(null)], ['12.3', '513', '–'])
  const row = verdict => ({ verdict })
  assert.deepStrictEqual([P.speedOutcome([]), P.speedOutcome([row('same')]), P.speedOutcome([row('better'), row('same')]), P.speedOutcome([row('worse')]), P.speedOutcome([row('better'), row('worse')])], ['none', 'same', 'better', 'worse', 'mixed'])
  assert.deepStrictEqual(P.gameRows({ rules: { 'B.exe': 'pcores' }, pinned: { 'a.exe': { kind: 'skip0' } }, priority: {} }, { 'c.exe': 'high', 'd.exe': null }, ['B.EXE']), ['a.exe', 'b.exe', 'c.exe'])
})
test('pure: finding actions map to what the page does', () => {
  assert.deepStrictEqual(P.actionOf({ action: { kind: 'bios' } }), { kind: 'tab', tab: 'bios', label: 'actBios' }); assert.strictEqual(P.actionOf({ action: { kind: 'reveal', id: 'x' } }).id, 'x')
  assert.strictEqual(P.actionOf({ action: null }), null); assert.strictEqual(P.actionOf({ action: { kind: 'nope' } }), null)
})
const PAGES = ['page', 'overview', 'switches', 'speed', 'games', 'core-map', 'mem-view']
test('the browser pages load without a DOM and expose their API', () => {
  for (const f of PAGES) assert.strictEqual(typeof require('../js/cpumem/' + f).mount, 'function', f)
})
test('the renderer copy of the strata maths is the one tested in lib/cpumem, and the page scripts load in order', () => {
  assert.strictEqual(typeof memory.strata, 'function'); assert.ok(read('js/cpumem/overview.js').includes('JylliCpuMemMemory.strata'))
  const html = read('index.html'), at = f => { const i = html.indexOf(`<script src="${f}"></script>`); assert.ok(i > 0, f); return i }
  const order = ['lib/cpumem/findings.js', 'js/cpumem/pure.js', 'lib/cpumem/limits.js', ...['core-map', 'mem-view', 'overview', 'switches', 'speed', 'games', 'page'].map(f => `js/cpumem/${f}.js`)].map(at)
  assert.deepStrictEqual(order, order.slice().sort((a, b) => a - b))
})

// ── language ──
const en = LANG.en.cpumem2, fi = LANG.fi.cpumem2, net = LANG.en.net2
test('language: English and Finnish have exactly the same keys, none empty', () => {
  assert.deepStrictEqual(Object.keys(en).sort(), Object.keys(fi).sort())
  for (const [k, v] of Object.entries(en)) assert.ok(String(v).length > 0 && String(fi[k]).length > 0, k)
  for (const k of Object.keys(en)) assert.deepStrictEqual((String(en[k]).match(/\{\w+\}/g) || []).sort(), (String(fi[k]).match(/\{\w+\}/g) || []).sort(), 'placeholders of ' + k)
})
test('language: every key the cpumem pages ask for exists in cpumem2 or the shared net2 strings', () => {
  const src = PAGES.map(f => read('js/cpumem/' + f + '.js')).join('\n')
  const keys = new Set([...src.matchAll(/\bT\('([A-Za-z0-9_\-]+)'(?!\s*\+)/g)].map(x => x[1]))
  const have = k => k in en || k in net
  for (const k of keys) assert.ok(have(k), 'missing string: ' + k)
  // keys asked for through Tn() need the plural and the singular
  for (const [, k] of src.matchAll(/\bTn\('([A-Za-z0-9_\-]+)'/g)) { assert.ok(k in en, 'missing string: ' + k); assert.ok(k + '_1' in en || k === 'sumNote' || k === 'sumChoice' || k === 'sumUnknown', 'missing singular: ' + k) }
  // keys built at run time
  const rows = limits.build({ facts: { flags: { dualCcdX3d: true, raptorLake: true, hybridWin10: true } }, finds: [{ id: 'ram-mixed', tone: 'info' }] }).map(r => r.id)
  const dyn = [
    ...P.VIEWS.map(v => 'seg_' + v), ...['balanced', 'saver', 'high', 'ultimate', 'other'].map(k => 'plan_' + k), ...['repair', 'processor', 'corepower', 'memory', 'tradeoffs', 'retired'].flatMap(l => ['lane_' + l, 'laneSub_' + l]),
    ...findings.IDS.flatMap(id => ['fT_' + id.replace(/-/g, '_'), 'fS_' + id.replace(/-/g, '_')]), ...['pcores', 'vcache', 'skip0'].map(k => 'plan_' + k),
    ...rows.flatMap(id => ['row_', 'rowWhy_', 'rowClear_', 'rowUnknown_'].map(p => p + id)), ...limits.STATES.map(k => 'state_' + k), ...limits.GROUPS.map(k => 'group_' + k),
    ...['normal', 'above', 'high', 'other'].map(k => 'prio_' + k), ...['x', 'premium_required', 'bad-exe', 'plan-not-available', 'script-failed', 'no-topology', 'denied', 'unverified', 'not-written'].map(k => 'pinErr_' + k),
    ...['x', 'protected', 'game', 'not-running', 'not-normal', 'denied'].map(k => 'quietErr_' + k), ...['x', 'busy', 'game', 'unavailable', 'no-topology', 'timeout', 'script-failed'].map(k => 'spErr_' + k),
    ...['cores', 'hold', 'copy', 'latency'].map(k => 'spPhase_' + k), ...speed.METRICS.flatMap(m => ['sp_' + m.key, 'spS_' + m.key]), ...['same', 'better', 'worse', 'mixed'].flatMap(k => ['spOut_' + k, 'spOutS_' + k]),
    ...['on', 'native', 'partial', 'off', 'drifted', 'restart', 'unknown', 'locked'].map(k => 'st_' + k), ...['now', 'min', 'hour', 'day'].map(k => 'ago_' + k), ...P.CHIPS.map(c => 'chip_' + c),
    ...['manual', 'stage', 'auto-opti', 'undo', 'game-watcher'].map(k => 'via_' + k), ...['cpu', 'mb'].map(k => 'sort_' + k), 'gmPitch1', 'gmPitch2', 'gmPitch3',
    ...Object.values(P.PART_KEYS), 'warnLaptopHeat', 'warnBitlocker', 'vDrift', 'vOpen', 'rowChoice_hvci', 'rowChoice_vbs',
  ]
  for (const k of dyn) assert.ok(have(k), 'missing string: ' + k)
  // the shared net2 strings the receipt, sheet and details reach for
  for (const k of ['sheetLabel', 'pvLead', 'pvRp', 'pvRestart', 'pvUndo', 'cancel', 'pvGo', 'pvGoRestore', 'pvRecTitle', 'pvPutTitle', 'rcTitle', 'rcTitleRestore', 'dChanges', 'dWhat', 'dWant', 'dNow', 'dNotSet', 'dWhyPc', 'lockedWhy', 'dDrifted', 'dLast', 'dUndo', 'conflictT', 'histTitle', 'histEmptyT']) assert.ok(k in net, 'net2 lost: ' + k)
})
test('language: no finding or verdict text promises a gain', () => {
  const bad = /\d+\s*%\s*(faster|more|higher)|guarantee|\bfps\b.*\b(up|more|higher)\b/i
  for (const [k, v] of Object.entries(en)) if (/^(fT_|fS_|v[A-Z]|lead)/.test(k)) assert.ok(!bad.test(v), k + ': ' + v)
})
