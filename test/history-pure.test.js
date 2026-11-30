'use strict'
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const H = require('../js/history/pure')
const Export = require('../lib/history-export')

const load = lang => { global.LANG = { en: {}, fi: {} }; delete require.cache[require.resolve('../js/lang/history-' + lang + '.js')]; require('../js/lang/history-' + lang + '.js'); return global.LANG[lang].hist2 }
const en = load('en'), fi = load('fi')

const reg = { kind: 'reg', key: 'HKCU\\X', name: 'A', before: { exists: false }, after: { exists: true, value: 1 } }
const e = (id, extra = {}) => ({ id, sessionId: 's1', batchId: 'b1', ts: 1000, via: 'manual', action: 'apply', changes: [reg], fidelity: 'exact', tweakId: null, control: null, ...extra })
const LABELS = { 'apps2.row_edge-background': 'Edge background', 'debloat2.n_app:xbox': 'Xbox app', 'compete.o_power': 'Power plan', 'compete.title': 'Competitive Mode', 'pulse2.step_priority': 'Priority', 'games2.row_throttle': 'Throttling off' }
const helpers = {
  tweak: id => (id === 'game-dvr' ? 'Game DVR' : null),
  g: (group, key) => LABELS[group + '.' + key] || null,
  t: (k, v) => (en[k] ? en[k].replace('{name}', v && v.name) : k),
}

test('grouping: session > batch > entries, singles get their own batch', () => {
  const g = H.group([e('1', { ts: 30 }), e('2', { ts: 20 }), e('3', { batchId: null, ts: 10 }), e('4', { sessionId: 's2', batchId: 'b2', ts: 5 })])
  assert.strictEqual(g.length, 2)
  assert.deepStrictEqual(g[0].batches.map(b => b.entries.length), [2, 1])
  assert.strictEqual(g[0].batches[1].batchId, null)
})

test('describe: registry, service, unresolved, power limit and file changes', () => {
  assert.deepStrictEqual(H.describe({ kind: 'reg', path: 'Microsoft.PowerShell.Core\\Registry::HKEY_CURRENT_USER\\X', name: 'A', before: { exists: false }, after: { exists: true, value: 1 } }),
    { label: 'HKEY_CURRENT_USER\\X\\A', before: null, after: '1' })
  assert.strictEqual(H.describe({ kind: 'service', name: 'S', before: { exists: true, value: 'auto' }, after: { exists: true, value: 'disabled' } }).after, 'disabled')
  assert.strictEqual(H.describe({ kind: 'unresolved', cmd: 'netsh x' }).unresolved, true)
  assert.strictEqual(H.describe({ kind: 'gpu-power-limit', before: { watts: 250 }, after: { watts: 240 } }).after, '240 W')
  assert.deepStrictEqual(H.describe({ kind: 'fivem-file', path: 'C:\\a.xml', before: { exists: true, value: null }, after: { exists: true, value: { big: 1 } } }), { label: 'C:\\a.xml', before: null, after: null, opaque: true })
})

test('fidelity summary counts what can be undone exactly', () => {
  const s = H.fidelitySummary({ fidelity: 'partial', changes: [{ kind: 'reg' }, { kind: 'unresolved' }, { kind: 'unresolved' }] })
  assert.deepStrictEqual([s.exact, s.unresolved], [1, 2])
})

test('every control prefix the app writes has a source and a name, never "undefined" or a raw id', () => {
  const controls = {
    'startup:run-hkcu:spotify': 'startup', 'startup:legacy:old-one': 'startup', 'apps:edge-background': 'apps', 'apps:gametime': 'apps', 'app-optimizer:firefox-optimize': 'apps',
    'debloat:app:xbox': 'debloat', 'debloat:shell:{abc}': 'debloat', 'games:cs2:throttle': 'games', 'game-tweak:cs2': 'games', 'gamecfg:cs2': 'games', 'compete:power': 'games',
    'pulse:priority': 'games', 'pulse-fix-mouse': 'games', 'power2:plan': 'hardware', 'power2:timeout:monitor:ac': 'hardware', 'gpu2:display:DISPLAY1': 'hardware', 'gpu-power-limit': 'hardware',
    'cpumem:priority:cs2.exe': 'hardware', 'devices:kbd-repeat': 'hardware', 'fivem2:gfx': 'fivem', 'diag:enable-trim': 'repairs', 'auto-opti:power-plan': 'auto', 'brand-new:thing': 'tweaks',
  }
  for (const [control, source] of Object.entries(controls)) {
    const entry = e('1', { control, changes: [] })
    assert.strictEqual(H.sourceOf(entry), source, control)
    const name = H.nameOf(entry, helpers)
    assert.ok(name && !/undefined|null|^c_/.test(name) && name !== control, control + ' -> ' + name)
  }
  assert.strictEqual(H.nameOf(e('1', { control: 'apps:edge-background' }), helpers), 'Edge background')
  assert.strictEqual(H.nameOf(e('1', { control: 'startup:x:y', changes: [{ ...reg, name: 'OneDrive' }] }), helpers), 'OneDrive')
  assert.strictEqual(H.nameOf(e('1', { control: 'cpumem:priority:cs2.exe' }), helpers), 'CPU priority for cs2.exe')
  assert.strictEqual(H.nameOf(e('1', { tweakId: 'game-dvr' }), helpers), 'Game DVR')
  assert.strictEqual(H.nameOf(e('1', { tweakId: 'tcp-stack' }), helpers), 'Tcp stack')
  assert.strictEqual(H.nameOf(e('1'), helpers), 'Unnamed change')
  assert.strictEqual(H.sourceOf(e('1', { tweakId: 'fix-winsock' })), 'repairs')
})

test('status and undo: only offered when something would really be put back', () => {
  assert.strictEqual(H.statusOf(e('1')), 'active')
  assert.strictEqual(H.statusOf(e('1', { undoneBy: 'abc' })), 'undone')
  assert.strictEqual(H.statusOf(e('1', { undoneBy: 'system-restore:41' })), 'rolled')
  assert.strictEqual(H.statusOf(e('1', { undoneBy: 'compete-left' })), 'left')
  assert.strictEqual(H.statusOf(e('1', { via: 'undo', action: 'restore' })), 'marker')
  assert.strictEqual(H.statusOf(e('1', { action: 'restore' })), 'restored')
  const none = new Set(), has = new Set(['t'])
  assert.strictEqual(H.canUndo(e('1'), none), true)
  assert.strictEqual(H.canUndo(e('1', { changes: [] }), none), false)
  assert.strictEqual(H.canUndo(e('1', { changes: [{ kind: 'unresolved' }], tweakId: 't' }), has), true)
  assert.strictEqual(H.canUndo(e('1', { changes: [], control: 'cpumem:priority:x' }), has), false)
  assert.strictEqual(H.canUndo(e('1', { undoneBy: 'x' }), has), false)
})

test('filters and stats ignore undo markers in the counts', () => {
  const now = 10 * 86400000
  const list = [e('1', { ts: now - 1000, tweakId: 'game-dvr' }), e('2', { ts: 1000, control: 'apps:edge-background', undoneBy: 'x', via: 'auto-opti' }), e('3', { via: 'undo', action: 'restore', ts: now })]
  assert.deepStrictEqual(H.stats(list, new Set(), now), { total: 2, today: 1, undoable: 1, undone: 1, last: now - 1000 })
  const name = x => H.nameOf(x, helpers)
  assert.deepStrictEqual(H.filter(list, { q: 'game dvr' }, name).map(x => x.id), ['1'])
  assert.deepStrictEqual(H.filter(list, { source: 'apps' }, name).map(x => x.id), ['2'])
  assert.deepStrictEqual(H.filter(list, { via: 'auto-opti' }, name).map(x => x.id), ['2'])
  assert.strictEqual(H.filter(list, { q: 'hkcu' }, name).length, 3)
  assert.strictEqual(H.sourceCounts(list).all, 3)
})

test('undo failure names what stopped it', () => {
  const entries = [e('1')]
  assert.deepStrictEqual(H.undoFailure({ ok: false, results: [{ entryId: '1', ok: false, failedAt: 0 }] }, entries), { key: 'uf_at', label: 'HKCU\\X\\A' })
  assert.strictEqual(H.undoFailure({ ok: false, error: 'nothing_to_undo' }, entries).key, 'uf_nothing')
  assert.deepStrictEqual(H.undoFailure({ ok: false, results: [{ entryId: '1', ok: false, error: 'boom' }] }, entries), { key: 'uf_error', label: 'boom' })
  assert.strictEqual(H.undoFailure(null, entries).key, 'uf_noAnswer')
})

test('the older log reads ISO and numeric times, and finds its registry snapshot', () => {
  const iso = '2026-11-20T10:00:00.000Z', t = Date.parse(iso)
  assert.strictEqual(H.legacyTs(iso), t); assert.strictEqual(H.legacyTs(t), t); assert.strictEqual(H.legacyTs('nonsense'), null)
  assert.strictEqual(H.diffFor([{ id: 'a', ts: t + 3000 }], { id: 'a', ts: iso }).ts, t + 3000)
  assert.strictEqual(H.diffFor([{ id: 'a', ts: t + 9000 }], { id: 'a', ts: iso }), null)
})

test('CSV export: one row per value, formulas defused, JSON round-trips', () => {
  const list = [e('1', { tweakId: 'game-dvr', changes: [reg, { kind: 'unresolved', cmd: '=cmd|calc' }] }), e('2', { control: 'apps:x', changes: [] })]
  const csv = Export.toCsv(list, () => 'Name, with comma')
  const lines = csv.trim().split('\r\n')
  assert.strictEqual(lines.length, 4)
  assert.strictEqual(csv.charCodeAt(0), 0xFEFF)
  assert.ok(lines[1].includes('"Name, with comma"'))
  assert.ok(lines[2].includes("'=cmd|calc"))
  assert.strictEqual(Export.cell('-5'), '-5'); assert.strictEqual(Export.cell('@x'), "'@x"); assert.strictEqual(Export.cell('a"b'), '"a""b"')
  assert.strictEqual(JSON.parse(Export.toJson(list)).entries.length, 2)
})

test('both languages match, and every text the page asks for exists', () => {
  assert.deepStrictEqual(Object.keys(en).sort(), Object.keys(fi).sort())
  const holes = s => (s.match(/\{\w+\}/g) || []).sort().join()
  for (const k of Object.keys(en)) assert.strictEqual(holes(fi[k]), holes(en[k]), k)
  const src = ['page.js', 'views.js'].map(f => fs.readFileSync(path.join(__dirname, '..', 'js', 'history', f), 'utf8')).join('\n')
  for (const m of src.matchAll(/\bT\('([A-Za-z0-9_-]+)'(?=[,)])/g)) assert.ok(m[1] in en, 'missing ' + m[1])
  for (const s of H.SOURCES) assert.ok(('src_' + s) in en, s)
  for (const v of H.VIAS) assert.ok(('via_' + v) in en, v)
  for (const s of ['undone', 'rolled', 'left', 'restored', 'marker']) assert.ok(('st_' + s) in en, s)
  const repairs = [...fs.readFileSync(path.join(__dirname, '..', 'lib', 'diagnostics', 'repair.js'), 'utf8').matchAll(/^ {2}'?([a-z-]+)'?: \{ risk:/gm)].map(m => m[1])
  assert.ok(repairs.length >= 8)
  for (const k of repairs) assert.ok(('c_diag_' + k) in en, k)
  for (const k of ['uf_noAnswer', 'uf_nothing', 'uf_at', 'uf_error', 'uf_other']) assert.ok(k in en, k)
})
