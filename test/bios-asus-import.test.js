'use strict'
// The imported-settings side of the BIOS tab. The ASUS text format has no parser yet, so a stand-in parser reads plain JSON here:
// these tests cover refusals, storage, comparison, Premium and the rule that imported values are never current readings.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const service = require('../lib/bios/index')
const probe = require('../lib/bios/probe')
const imp = require('../lib/bios/asus-import')
const asusExport = require('../lib/bios/asus-export')
const knowledge = require('../lib/bios/knowledge')
const ipc = require('../lib/bios/ipc')
const FIXTURE = require('./fixtures/bios/scan-am5-desktop.json')

const stand = { ready: true, parse: b => { try { return { ok: true, ...JSON.parse(b) } } catch { return { ok: false, error: 'asus_not_export' } } } }
const file = (settings, header = {}) => {
  const bytes = JSON.stringify({ header: { board: 'TUF GAMING B650-E WIFI', biosVersion: '4004', ...header }, settings })
  return { name: 'export.txt', size: bytes.length, bytes, fileTime: Date.parse('2026-12-20T10:00:00Z') }
}
const S = (name, value, p = []) => ({ name, value, path: p })

function fakePC(t, { premium = true, parser = stand } = {}) {
  const pc = { store: null, logs: [], premium }
  const real = probe.parse
  probe.parse = () => JSON.parse(JSON.stringify(FIXTURE))
  t.after(() => { probe.parse = real })
  let state = null
  pc.svc = service.create({
    asusParser: parser, isPremium: () => pc.premium, log: m => pc.logs.push(m), runPS: async () => ({ out: '' }),
    state: { read: () => state, write: v => { state = JSON.parse(JSON.stringify(v)) } },
    importStore: { read: () => pc.store, write: v => { pc.store = JSON.parse(JSON.stringify(v)) }, remove: () => { pc.store = null } },
    scewinDir: () => 'C:\\nowhere', audit: () => ({ list: () => [] }), snapshots: () => ({ list: () => [] }),
  })
  return pc
}

test('the real parser is not written yet, so the app does not offer the import', async t => {
  assert.equal(asusExport.ready, false)
  const pc = fakePC(t, { parser: asusExport })
  assert.equal((await pc.svc.view()).canImportAsus, false)
  assert.equal(pc.svc.importSave(file([S('A', '1')])).ok, false)
})

test('files that need no parsing to refuse', () => {
  assert.equal(imp.precheck({ name: 'a.CMO', size: 10 }), 'asus_cmo')
  assert.equal(imp.precheck({ name: 'a.txt', size: 0 }), 'asus_empty')
  assert.equal(imp.precheck({ name: 'a.txt', size: imp.MAX_BYTES + 1 }), 'asus_too_large')
  assert.equal(imp.precheck({ name: 'a.txt', size: 100 }), null)
})

test('import: stored, dated, matched to this PC; a refused file leaves it alone; remove forgets it', async t => {
  const pc = fakePC(t)
  assert.deepEqual(pc.svc.importSave(file([S('Secret Name', 'secret-value'), S('SVM Mode', 'Enabled', ['Advanced'])])), { ok: true, count: 2 })
  let v = await pc.svc.view()
  assert.equal(v.canImportAsus, true)
  assert.deepEqual([v.imported.count, v.imported.dateFrom, v.imported.mismatch.board, v.imported.mismatch.bios], [2, 'file', 'same', 'same'])
  assert.ok(!JSON.stringify(v).includes('secret-value'), 'the page model carries no imported values')
  assert.ok(!pc.logs.join(' ').match(/secret/i), 'nothing from the file is logged')
  assert.equal(pc.svc.importSave({ name: 'x.txt', size: 4, bytes: 'nope' }).error, 'asus_not_export')
  assert.equal(pc.svc.importSave(file([])).error, 'asus_empty')
  assert.equal(pc.store.current.settings.length, 2)
  const read = pc.svc.importRead()
  assert.ok(read.settings.every(x => x.tier === 'readonly'))
  assert.equal(read.settings[1].card, 'virt')
  pc.svc.importRemove()
  assert.equal((await pc.svc.view()).imported, null)
})

test('another board or BIOS version is said, and an unreadable one is not called a match', () => {
  const rec = h => imp.record({ header: h, settings: [] }, { fileTime: 1, now: 2 })
  const pc = { board: 'TUF GAMING B650-E WIFI', biosVersion: '4004' }
  assert.equal(imp.mismatch(rec({ board: 'PRIME X670-P', biosVersion: '3000' }), pc).board, 'different')
  assert.equal(imp.mismatch(rec({ board: 'TUF GAMING B650-E WIFI', biosVersion: '3602' }), pc).bios, 'different')
  assert.deepEqual([imp.mismatch(rec({}), pc).board, imp.mismatch(rec({}), pc).bios], ['unknown', 'unknown'])
})

test('compare: changed, added, removed, and repeated names that no longer line up', async t => {
  const pc = fakePC(t)
  assert.equal(pc.svc.importCompare().error, 'asus_none')
  pc.svc.importSave(file([S('A', '1'), S('B', 'x', ['p']), S('Twice', '1'), S('Twice', '2'), S('Gone', '0')], { date: '2026-12-01' }))
  pc.svc.importSave(file([S('A', '2'), S('B', 'x', ['p']), S('Twice', '1'), S('New', '5')], { date: '2026-12-10' }))
  const d = pc.svc.importCompare()
  assert.deepEqual(d.changed.map(x => [x.name, x.from, x.to]), [['A', '1', '2']])
  assert.deepEqual([d.added.map(x => x.name), d.removed.map(x => x.name), d.unclear.map(x => x.name)], [['New'], ['Gone'], ['Twice']])
  assert.ok(d.older.date < d.newer.date)
  // a file from another board starts over
  pc.svc.importSave(file([S('A', '1')], { board: 'PRIME X670-P' }))
  assert.equal(pc.store.previous, null)
})

test('imported values never change readings, advice or visit results', async t => {
  const pc = fakePC(t)
  const before = await pc.svc.view()
  pc.svc.importSave(file([S('Resizable BAR', 'Disabled'), S('SVM Mode', 'Disabled'), S('Ai Overclock Tuner', 'Auto')]))
  pc.svc.invalidate()
  const after = await pc.svc.view()
  assert.deepEqual(after.rows, before.rows)
  assert.deepEqual(after.presets, before.presets)
  assert.equal(after.haveSettings, before.haveSettings)
})

test('a free account can neither import, read, compare nor remove', async t => {
  const pc = fakePC(t)
  pc.svc.importSave(file([S('A', '1')]))
  pc.premium = false
  for (const r of [pc.svc.importSave(file([S('B', '1')])), pc.svc.importRead(), pc.svc.importRemove(), pc.svc.importCompare()]) assert.equal(r.reason, 'premium_required')
  assert.equal((await pc.svc.view()).imported, null)
  assert.equal(pc.store.current.settings[0].name, 'A')
})

test('IPC: the path comes from the dialog, and .CMO or missing files are refused before reading', async t => {
  const handlers = {}, logs = []
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-asus-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const cmo = path.join(dir, 'profile.CMO'); fs.writeFileSync(cmo, 'x')
  let pick = cmo
  ipc.register({ ipcMain: { handle: (n, f) => { handlers[n] = f } }, requiresPremium: () => true, isPremium: () => true, log: m => logs.push(m),
    app: { getPath: () => dir }, dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [pick] }) }, getWindow: () => null })
  assert.equal((await handlers['bios2-import']({}, { action: 'open', path: 'C:\\evil' })).error, 'asus_cmo')
  pick = path.join(dir, 'missing.txt')
  assert.equal((await handlers['bios2-import']({}, { action: 'open' })).error, 'asus_unreadable')
  assert.ok(!logs.join(' ').includes('profile') && !logs.join(' ').includes('missing'))
  assert.equal((await handlers['bios2-import']({}, { action: 'constructor' })).error, 'invalid_request')
})
