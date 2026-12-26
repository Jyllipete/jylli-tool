'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const SC = require('../lib/settings/schema')
const M = require('../lib/settings/model')
const Search = require('../lib/settings/search')
const U = require('../lib/settings/update-state')
const Service = require('../lib/settings')

const root = path.join(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')
const main = read('main.js')

test('schema: unique keys, known sections, defaults accepted by their own type', () => {
  const keys = SC.LIST.map(e => e.key)
  assert.equal(new Set(keys).size, keys.length)
  assert.ok(keys.length >= 21)   // Visual style and 3D visuals went with the 3D stage; Advanced mode hid nothing and is gone
  for (const e of SC.LIST) {
    assert.ok(SC.SECTIONS.includes(e.section), e.key)
    assert.ok(M.coerce(e, e.def).ok, 'default of ' + e.key)
    if (e.type === 'enum') assert.ok(e.values.length > 1, e.key)
  }
})

test('schema: theme ids match the app theme list', () => {
  assert.deepEqual(SC.THEME_IDS, require('../js/theme-data.js').ids)
})

test('schema: nothing exportable is protected or written by main alone', () => {
  const list = name => { const m = new RegExp('const ' + name + ' = \\[([^\\]]*)\\]').exec(main); return [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]) }
  const blocked = new Set([...list('PROTECTED_SETTINGS'), ...list('MAIN_OWNED_SETTINGS')])
  for (const e of SC.LIST) assert.ok(!blocked.has(e.key), e.key + ' is protected or main-owned')
  assert.equal(SC.get('analyticsConsent').export, false)
})

test('read: stored value, else default; presence prefs come from their object', () => {
  assert.equal(M.read({}, SC.get('discordRpcEnabled')), true)
  assert.equal(M.read({ motionMode: 'warp' }, SC.get('motionMode')), 'default')
  assert.equal(M.read({ discordPresence: { detail: 'minimal' } }, SC.get('discordPresence.detail')), 'minimal')
})

test('sanitize drops invalid listed values and keeps everything else', () => {
  const out = M.sanitize({ colorScheme: 'sepia', uiSounds: 'yes', theme: 'apricot', 'tweak_x': 'applied', concierge: { a: 1 } })
  assert.deepEqual(out, { theme: 'apricot', tweak_x: 'applied', concierge: { a: 1 } })
  assert.deepEqual(M.sanitize(null), {})
  assert.deepEqual(M.sanitize({ theme: 'url(x)' }), {})
  // settings migration: an old theme id is stored as its successor
  assert.deepEqual(M.sanitize({ theme: 'amber' }), { theme: 'apricot' })
  assert.deepEqual(M.sanitize({ theme: 'liquid' }), { theme: 'glass' })
})

test('changed and changedBySection count tracked differences only', () => {
  const s = { theme: 'apricot', uiSounds: true, toursEnabled: false, language: 'fi' }
  assert.deepEqual(M.changed(s).sort(), ['theme', 'uiSounds'])
  assert.deepEqual(M.changedBySection(s), { appearance: 1, sound: 1 })
})

test('export then import onto defaults restores the same values', () => {
  const s = { theme: 'apricot', startAtLogin: true, startInTray: true, analyticsConsent: true, discordPresence: { detail: 'minimal' }, authToken: 'x' }
  const doc = M.exportDoc(s, { app: '1.6.2', now: 0 })
  assert.equal(doc.format, 'jylli-settings')
  assert.ok(!('analyticsConsent' in doc.values) && !('authToken' in doc.values))
  const plan = M.importPlan({}, JSON.parse(JSON.stringify(doc)), { premium: false })
  const keys = plan.changes.map(c => c.key)
  assert.deepEqual(keys, ['startAtLogin', 'startInTray', 'theme', 'discordPresence.detail'])
  assert.equal(plan.rejected.length, 0)
})

test('import of an older export migrates its theme and ignores the removed accent colour', () => {
  const plan = M.importPlan({}, { format: 'jylli-settings', values: { theme: 'forest', accentColor: '#112233' } }, { premium: false })
  const theme = plan.changes.find(c => c.key === 'theme')
  assert.equal(theme.to, 'fern')
  assert.ok(!plan.changes.some(c => c.key === 'accentColor'))
})

test('import rejects unknown, invalid, consent and premium values', () => {
  const plan = M.importPlan({}, { values: { isPremium: true, uiSounds: 5, analyticsConsent: true, ariaEnabled: true, __proto__x: 1, hideOnGame: false } }, { premium: false })
  assert.equal(plan.changes.length, 0)
  assert.equal(plan.same, 1)
  assert.deepEqual(plan.rejected.map(r => r.reason).sort(), ['invalid', 'not_imported', 'premium', 'unknown', 'unknown'])
  assert.equal(M.importPlan({}, { values: { ariaEnabled: true } }, { premium: true }).changes.length, 1)
  assert.equal(M.importPlan({}, { values: { constructor: 1 } }).rejected[0].reason, 'unknown')
})

test('parseImport explains why a file is refused', () => {
  assert.equal(M.parseImport('{').reason, 'parse')
  assert.equal(M.parseImport('{"a":1}').reason, 'format')
  assert.equal(M.parseImport('{"format":"jylli-settings","v":9,"values":{}}').reason, 'version')
  assert.equal(M.parseImport('x'.repeat(M.MAX_IMPORT_BYTES + 1)).reason, 'too_large')
  assert.ok(M.parseImport('﻿{"format":"jylli-settings","v":1,"values":{}}').ok)
})

test('reset plan covers one section or all, skips language and tours, and inverts', () => {
  const s = { language: 'fi', toursEnabled: false, theme: 'mauve', uiSounds: true, startAtLogin: true }
  assert.deepEqual(M.resetPlan(s, 'appearance').map(c => c.key), ['theme'])
  const all = M.resetPlan(s, 'all')
  assert.deepEqual(all.map(c => c.key), ['startAtLogin', 'theme', 'uiSounds'])
  assert.deepEqual(M.invert(all).find(c => c.key === 'theme'), { key: 'theme', from: 'jylli', to: 'mauve' })
})

test('search needs every word, ignores accents and marks hits', () => {
  const items = [{ id: 'a', title: 'ThermalGuard', desc: 'Show CPU temperature', words: 'lämpötila' }, { id: 'b', title: 'UI sounds', desc: 'audio', words: '' }]
  assert.equal(Search.match(items, '  '), null)
  assert.deepEqual(Search.match(items, 'lampotila').map(r => r.id), ['a'])
  assert.deepEqual(Search.match(items, 'cpu sounds'), [])
  const parts = Search.highlight('Lämpötila', 'lampo')
  assert.deepEqual(parts, [{ text: 'Lämpö', hit: true }, { text: 'tila', hit: false }])
})

test('update state: check, available, download, ready stays ready', () => {
  let s = U.initial()
  s = U.reduce(s, { type: 'check' }); assert.equal(s.status, 'checking')
  s = U.reduce(s, { type: 'available', version: '1.7.0', at: 5 }); assert.deepEqual([s.status, s.version, s.lastCheckAt], ['available', '1.7.0', 5])
  s = U.reduce(s, { type: 'download' })
  s = U.reduce(s, { type: 'check' }); assert.equal(s.status, 'downloading')
  s = U.reduce(s, { type: 'progress', percent: 41.6 }); assert.equal(s.percent, 42)
  s = U.reduce(s, { type: 'downloaded' }); assert.equal(s.status, 'ready')
  s = U.reduce(s, { type: 'error', message: 'boom' }); assert.equal(s.status, 'ready')
  assert.equal(U.reduce(U.initial(), { type: 'error', message: 'net::ERR_INTERNET_DISCONNECTED' }).errorKind, 'offline')
  assert.equal(U.reduce(U.initial(), { type: 'error', message: 'HttpError: 404' }).errorKind, 'missing')
  assert.equal(U.reduce(U.initial({ status: 'unsupported' }), { type: 'check' }).status, 'unsupported')
})

test('service: usage by bucket, backup round trip, refusals', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-settings-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.writeFileSync(path.join(dir, 'jt_settings.json'), '12345')
  fs.writeFileSync(path.join(dir, 'jt_journal.jsonl'), '123')
  fs.mkdirSync(path.join(dir, 'snapshots')); fs.writeFileSync(path.join(dir, 'snapshots', 'a.json'), '12')
  fs.mkdirSync(path.join(dir, 'Cache')); fs.writeFileSync(path.join(dir, 'Cache', 'x'), '1234567')
  const out = path.join(dir, 'backup.json')
  const svc = Service.create({ facts: () => ({ appVersion: '1.6.2', dataPath: dir }), isAdmin: async () => { throw new Error('no') }, startupTaskExists: async () => false, loadSettings: () => ({ theme: 'amber' }), isPremium: () => false })
  const u = await svc.usage()
  const by = Object.fromEntries(u.buckets.map(b => [b.id, b.bytes]))
  assert.deepEqual([by.settings, by.history, by.backups, by.cache], [5, 3, 2, 7])
  assert.equal(u.total, 17)
  const info = await svc.info()
  assert.equal(info.admin, null)
  assert.equal(info.startupTask, false)
  assert.ok(svc.writeBackup(out).ok)
  const plan = svc.readBackup(out)
  assert.ok(plan.ok)
  assert.equal(plan.changes.length, 0)
  fs.writeFileSync(out, 'nope')
  assert.equal(svc.readBackup(out).reason, 'parse')
  assert.equal(svc.readBackup(path.join(dir, 'gone.json')).reason, 'unreadable')
})
