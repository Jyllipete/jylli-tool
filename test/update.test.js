'use strict'
// The update flow: state (lib/settings/update-state), the card's decisions (js/update/pure), texts and the latest.yml notes tool.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const U = require('../lib/settings/update-state')
const P = require('../js/update/pure')
const { embed } = require('../tools/release/embed-notes')

const run = (...events) => events.reduce(U.reduce, U.initial({ from: '1.6.7' }))
const found = { type: 'available', version: '1.7.0', size: 123456789, at: 1 }

test('a later check that fails or is running does not take the offer away', () => {
  assert.equal(run(found, { type: 'check' }).status, 'available')
  assert.equal(run(found, { type: 'error', message: 'net::ERR_INTERNET_DISCONNECTED' }).status, 'available')
  assert.equal(run({ type: 'check' }, { type: 'error', message: 'HttpError: 404' }).phase, 'check')
})

test('a failed download keeps its version and says why; the same release found again does not hide it', () => {
  const s = run(found, { type: 'download' }, { type: 'error', message: 'sha512 checksum mismatch' })
  assert.deepEqual([s.status, s.phase, s.version, s.errorKind], ['error', 'download', '1.7.0', 'damaged'])
  const again = [{ type: 'check' }, found, { type: 'error', message: 'boom' }].reduce(U.reduce, s)
  assert.deepEqual([again.status, again.phase, again.errorKind], ['error', 'download', 'damaged'])
  assert.equal(U.reduce(s, { type: 'download' }).status, 'downloading')
  assert.equal(U.reduce(s, { type: 'available', version: '1.8.0' }).status, 'available')
})

test('cancel goes back to the offer, and late progress does not restart it', () => {
  const s = run(found, { type: 'download' }, { type: 'progress', percent: 30 }, { type: 'cancelled' }, { type: 'progress', percent: 31 })
  assert.deepEqual([s.status, s.percent, s.version], ['available', 0, '1.7.0'])
})

test('time left appears only once the speed has settled', () => {
  let s = run(found, { type: 'download' })
  const step = n => ({ type: 'progress', percent: n * 10, transferred: n * 1000, total: 10000, bytesPerSecond: 1000 })
  s = U.reduce(U.reduce(s, step(1)), step(2))
  assert.equal(s.eta, null)
  s = U.reduce(s, step(3))
  assert.equal(s.eta, 7)
})

test('a failed install and a running game are part of the state', () => {
  const s = run({ type: 'install-failed', version: '1.7.0' }, found)
  assert.deepEqual([s.status, s.phase, P.view(s)], ['error', 'install', 'notInstalled'])
  const ready = run(found, { type: 'download' }, { type: 'downloaded' }, { type: 'game', on: true })
  assert.equal(P.view(ready), 'waiting')
  assert.equal(P.view(U.reduce(ready, { type: 'game', on: false })), 'ready')
})

test('release notes from latest.yml are untrusted', () => {
  assert.equal(U.notes('not json'), null)
  assert.equal(U.notes('x'.repeat(U.NOTE_LIMIT.json + 1)), null)
  assert.equal(U.notes([{ version: '<b>', items: ['a'] }, { version: '1.7.0', items: [{}, 5, ''] }]), null)
  const n = U.notes(JSON.stringify([{ version: '1.7.0', items: ['New — ' + 'y'.repeat(900)], items_fi: 'no', date: {} }]))
  assert.deepEqual([n[0].items[0].length, n[0].items_fi, n[0].date], [U.NOTE_LIMIT.text, [], ''])
})

test('changes cover every skipped version, in the language, most important first', () => {
  const notes = [{ version: '1.8.0', items: ['Fix — a', 'New — b'], items_fi: ['Korjaus — a', 'Uutta — b'] }, { version: '1.7.0', items: ['Improved — c'], items_fi: [] }, { version: '1.6.7', items: ['New — old'] }]
  assert.deepEqual(P.changes(notes, '1.6.7', '1.8.0', 'en').map(c => [c.kind, c.text]), [['new', 'b'], ['improved', 'c'], ['fix', 'a']])
  assert.deepEqual(P.changes(notes, '1.6.7', '1.8.0', 'fi').map(c => c.text), ['b', 'c', 'a'])
  assert.equal(P.compare('1.10.0', '1.9.9'), 1)
})

test('the card opens by itself only when it has something new to say', () => {
  assert.equal(P.opensItself('available', '1.7.0', null, false), true)
  assert.equal(P.opensItself('available', '1.7.0', '1.7.0', false), false)
  assert.equal(P.opensItself('available', '1.8.0', '1.7.0', false), true)
  assert.equal(P.opensItself('available', '1.7.0', null, true), false)
  assert.equal(P.opensItself('ready', '1.7.0', null, true), true)
  assert.equal(P.opensItself('failed', '1.7.0', null, false), false)
})

test('EN and FI have the same update texts with the same placeholders', () => {
  const box = { LANG: { en: {}, fi: {} } }
  for (const l of ['en', 'fi']) vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'lang', `update-${l}.js`), 'utf8'), box)
  const { en, fi } = { en: box.LANG.en.update, fi: box.LANG.fi.update }
  assert.deepEqual(Object.keys(fi).sort(), Object.keys(en).sort())
  const holes = s => (s.match(/\{\w+\}/g) || []).sort()
  for (const k of Object.keys(en)) assert.deepEqual(holes(fi[k]), holes(en[k]), k)
})

test('the notes tool adds one readable line to latest.yml and refuses a stale list', () => {
  const main = "const WHATS_NEW = [\n  { version: '1.7.0', date: 'x', items: ['New — A \"quoted\" : thing'], items_fi: ['Uutta — B'] },\n]\n"
  const yml = embed('version: 1.7.0\npath: a.exe\n', main, '1.7.0')
  const line = yml.split('\n').find(l => l.startsWith('jylliNotes: '))
  assert.equal(U.notes(line.slice('jylliNotes: '.length))[0].items[0], 'New — A "quoted" : thing')
  assert.equal(embed(yml, main, '1.7.0'), yml)
  assert.throws(() => embed('version: 1.7.1\n', main, '1.7.1'), /WHATS_NEW/)
})

test('one channel carries the update state, and only the quit path starts the installer', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
  const main = read('main.js'), preload = read('preload.js'), html = read('index.html')
  assert.doesNotMatch(preload, /'update-(available|progress|downloaded)'/)
  assert.equal((main.match(/quitAndInstall\(/g) || []).length, 1)
  for (const c of ['download-update', 'cancel-update', 'install-update']) assert.ok(main.includes(`ipcMain.handle('${c}'`) && preload.includes(`'${c}'`), c)
  assert.doesNotMatch(html, /update-banner/)
  assert.match(html, /js\/update\/card\.js/)
})
