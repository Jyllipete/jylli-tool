'use strict'
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const F = require('../lib/fixes/catalog')
const H = require('../lib/fixes/history')
const Page = require('../js/fixes/page')

const root = path.join(__dirname, '..')
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8')
const lang = l => {
  global.LANG = { en: { fixDescs: {} }, fi: { fixDescs: {} } }
  const f = require.resolve('../js/lang/fixes-' + l + '.js'); delete require.cache[f]; require(f)
  return { ui: global.LANG[l].fixes2, added: global.LANG[l].fixDescs }
}
const en = lang('en'), fi = lang('fi')

test('every fix in the catalog is a real tweak in main.js (no button that can only fail)', () => {
  for (const f of F.FIXES) {
    assert.ok(new RegExp(`^  '${f.id}': \\{`, 'm').test(main), 'no tweak for ' + f.id)
    assert.ok(F.CATS.some(c => c.id === f.cat), f.id)
  }
  assert.equal(new Set(F.FIXES.map(f => f.id)).size, F.FIXES.length)
  assert.ok(!F.BY_ID['fix-fullscreen-flicker'])
})

test('a fix that says it needs a restart is marked so', () => {
  for (const f of F.FIXES) {
    const body = main.slice(main.indexOf(`\n  '${f.id}': {`), main.indexOf('\n    restore:', main.indexOf(`\n  '${f.id}': {`)))
    if (/REBOOT REQUIRED|Reboot required|Reboot may be required/.test(body)) assert.equal(f.reboot, true, f.id)
  }
})

test('names, descriptions and questions exist in both languages', () => {
  const all = l => fs.readFileSync(path.join(root, 'js', 'lang', l + '.js'), 'utf8')
  const enMain = all('en'), fiMain = all('fi')
  for (const f of F.FIXES) {
    assert.ok(new RegExp(`'${f.id}':`).test(enMain.slice(enMain.indexOf('fixNames'))), 'en name ' + f.id)
    assert.ok(new RegExp(`'${f.id}':`).test(fiMain.slice(fiMain.indexOf('fixNames'))), 'fi name ' + f.id)
    assert.ok(en.added[f.id], 'en desc ' + f.id)
    assert.ok(fi.added[f.id] || new RegExp(`'${f.id}':`).test(fiMain.slice(fiMain.indexOf('fixDescs'), fiMain.indexOf('fixNames'))), 'fi desc ' + f.id)
    if (f.confirm) assert.ok(en.ui['confirm_' + f.id] && fi.ui['confirm_' + f.id], 'confirm ' + f.id)
  }
  assert.deepEqual(Object.keys(en.ui).sort(), Object.keys(fi.ui).sort())
  const holes = s => (s.match(/\{\w+\}/g) || []).sort().join()
  for (const k of Object.keys(en.ui)) assert.equal(holes(fi.ui[k]), holes(en.ui[k]), k)
  const src = fs.readFileSync(path.join(root, 'js', 'fixes', 'page.js'), 'utf8')
  for (const m of src.matchAll(/\bT\('([A-Za-z0-9_]+)'(?=[,)])/g)) assert.ok(m[1] in en.ui, 'missing ' + m[1])
})

test('suggestions follow facts about this PC and give a reason', () => {
  assert.deepEqual(F.recommend({}), [])
  const r = F.recommend({ gpu: 'NVIDIA GeForce', isWifi: true, usbTweakApplied: true, games: ['valorant', 'cs2'] })
  assert.deepEqual(r.map(x => x.id), ['fix-usb-ghosting', 'fix-phantom-hid', 'fix-valorant-cfg', 'fix-valorant-hvci', 'fix-nvidia-cp', 'fix-wifi'])
  for (const x of r) { assert.ok(F.BY_ID[x.id]); assert.ok(en.ui['why_' + x.why], x.why) }
  assert.deepEqual(F.recommend({ gpu: 'AMD Radeon', games: ['cs2'] }), [])
})

test('history: old flags carry over once without a date, then the file is the truth', () => {
  const s = H.load(null, { 'fix_fix-audio': 'applied', 'fix_fix-search': 'restored', tweak_mmcss: 'applied' })
  assert.deepEqual(s.runs, { 'fix-audio': { ts: null, status: 'ok' } })
  assert.deepEqual(H.load({ runs: {} }, { 'fix_fix-audio': 'applied' }).runs, {})
  assert.deepEqual(H.load({ runs: { 'fix-audio': { ts: 5, status: 'weird' }, bad: { status: 'ok' }, 'fix-wifi': { ts: 'x', status: 'failed' } } }).runs, { 'fix-wifi': { ts: null, status: 'failed' } })
})

test('history: a run is recorded with how it ended; nothing is recorded when nothing ran', () => {
  let s = H.load(null, {})
  s = H.record(s, 'fix-audio', { ok: true }, 100)
  s = H.record(s, 'fix-wifi', { ok: false, partial: true }, 200)
  s = H.record(s, 'fix-search', { ok: false, error: 'x' }, 300)
  assert.deepEqual(Object.values(s.runs).map(r => r.status), ['ok', 'partial', 'failed'])
  assert.equal(H.record(s, 'fix-2502', { ok: false, restorePointRequired: true }, 400), s)
  assert.equal(H.record(s, 'fix-nope', { ok: false, error: 'unknown_fix' }, 400), s)
})

test('last-run line: relative time, undated carry-overs, never "applied"', () => {
  const T = (k, v) => (en.ui[k] || k).replace(/\{(\w+)\}/g, (m, x) => v[x])
  const now = 10 * 86400000
  assert.equal(Page.lastLine(null, now, T), '')
  assert.equal(Page.lastLine({ ts: null, status: 'ok' }, now, T), 'Run before: finished')
  assert.equal(Page.lastLine({ ts: now - 2 * 86400000, status: 'partial' }, now, T), 'Last run 2 days ago: finished with errors')
  assert.equal(Page.lastLine({ ts: now - 86400000, status: 'failed' }, now, T), 'Last run yesterday: failed')
  assert.equal(Page.lastLine({ ts: now - 30000, status: 'ok' }, now, T), 'Last run just now: finished')
})
