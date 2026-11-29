'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

const SC = require('../lib/settings/schema')
const M = require('../lib/settings/model')
const Q = require('../lib/settings/search')
const U = require('../lib/settings/update-state')
const P = require('../js/settings/pure')
const V = require('../js/settings/views')

const root = path.join(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')

global.LANG = { en: {}, fi: {} }
require('../js/lang/settings-en.js'); require('../js/lang/settings-fi.js')
const en = LANG.en.settings2, fi = LANG.fi.settings2

test('pure: sizes, contrast, age, start-up state', () => {
  assert.equal(P.bytes(0), '0 KB')
  assert.equal(P.bytes(1536), '2 KB')
  assert.equal(P.bytes(5 * 1024 * 1024), '5.0 MB')
  assert.equal(P.bytes(200 * 1024 * 1024), '200 MB')
  assert.equal(Math.round(P.contrast('#000000', 'rgb(255, 255, 255)')), 21)
  assert.equal(P.contrast('nope', '#fff'), null)
  assert.equal(P.age(null, 1), null)
  assert.deepEqual(P.age(0 + 1, 1 + 7200000), { key: 'age_h', n: 2 })
  assert.equal(P.startupState(true, { packaged: false }), 'dev')
  assert.equal(P.startupState(true, { packaged: true, startupTask: false }), 'broken')
  assert.equal(P.startupState(true, { packaged: true, startupTask: null }), 'on')
  assert.equal(P.startupState(false, undefined), 'off')
})

test('pure: sensor coverage and support details without the user name', () => {
  const s = P.sensors({ 'cpu.load': { available: true, source: 'os' } })
  assert.equal(s.ok, 1)
  assert.equal(s.total, 15)
  const text = P.buildDetails({ appVersion: '1.6.2', packaged: true, admin: false, installPath: 'C:\\Users\\Maija\\AppData\\Local\\jylli', dataPath: 'C:/Users/Maija/AppData/Roaming/jylli-tool' })
  assert.ok(!text.includes('Maija'))
  assert.match(text, /Administrator: no/)
})

const T = (k, v) => (v ? k + JSON.stringify(v) : k)
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const themes = Object.fromEntries(SC.THEME_IDS.map(id => [id, { label: id }]))
const ctx = S => ({ T, U: k => k, G: (g, k) => g + '.' + k, esc, P, M, SC, Q, themes, tweakName: id => id, S: Object.assign({ q: '', save: {}, now: () => 1000 }, S) })

test('a row marks what changed and offers a reset only when it can', () => {
  const c = ctx({})
  const sounds = V.row(c, SC.get('uiSounds'), { value: true })
  assert.match(sounds, /data-changed="1"/)
  assert.match(sounds, /data-act="reset-key"/)
  assert.match(sounds, /role="switch" aria-checked="true"/)
  assert.doesNotMatch(V.row(c, SC.get('uiSounds'), { value: false }), /reset-key/)
  assert.doesNotMatch(V.row(c, SC.get('language'), { value: 'fi' }), /reset-key|data-changed/)
  const locked = V.row(c, SC.get('ariaEnabled'), { value: false, locked: true })
  assert.match(locked, /data-act="premium"/)
  assert.doesNotMatch(locked, /role="switch"/)
})

test('a failed save is said on the row; ids other code relies on are kept', () => {
  const c = ctx({ save: { startInTray: { state: 'error', msg: 'task failed' } } })
  const html = V.row(c, SC.get('startInTray'), { value: false })
  assert.match(html, /role="alert"[^>]*>.*task failed/)
  assert.match(html, /id="settings-start-tray-check"/)
  assert.match(V.row(c, SC.get('startAtLogin'), { value: false }), /id="settings-startup-check"/)
  assert.match(V.row(c, SC.get('motionMode'), { value: 'default' }), /id="motion-reduced-btn"/)
  assert.match(V.row(c, SC.get('colorScheme'), { value: 'dark' }), /data-scheme="light"/)
})

test('every update status draws, with one primary action at most', () => {
  for (const status of U.STATUSES) {
    const html = V.update(ctx({ update: U.initial({ status, version: '9.9.9', percent: 40 }), version: '1.6.2' }))
    assert.ok(html.includes('upT_' + status), status)
    assert.ok((html.match(/class="nt-cta/g) || []).length <= 1, status)
  }
  assert.doesNotMatch(V.update(ctx({ update: U.initial({ status: 'unsupported' }) })), /data-act="update-check"/)
  assert.match(V.update(ctx({ update: U.initial({ status: 'ready' }) })), /data-act="update-install"/)
  assert.match(V.update(ctx({ update: U.initial({ status: 'error', errorKind: 'offline' }) })), /upS_error_offline/)
})

test('loading, failure and data states never invent values', () => {
  for (const name of ['sensors', 'account', 'data', 'update', 'build', 'discordLive']) {
    assert.match(V[name](ctx({})), /aria-busy="true"/, name)
  }
  assert.match(V.account(ctx({ account: null })), /data-act="account-refresh"/)
  assert.match(V.account(ctx({ account: { linked: false } })), /settings-discord-unlink-btn[\s\S]*disabled/)
  assert.match(V.data(ctx({ usage: null })), /data-act="usage-refresh"/)
  assert.match(V.health(ctx({ health: { failed: true } })), /healthFail/)
  assert.match(V.health(ctx({ health: { checked: 3, reverted: ['a'], unknown: [] } })), /data-act="reapply"/)
})

test('text from outside is escaped', () => {
  const evil = '<img src=x onerror=1>'
  const html = V.account(ctx({ account: { linked: true, discordUserId: '123456', profile: { name: evil } } }))
  assert.ok(!html.includes(evil))
  const sheet = V.sheet(ctx({}), { title: evil, sub: evil, go: 'go', changes: [], rejected: [{ key: evil, reason: 'unknown' }] })
  assert.ok(!sheet.includes(evil))
  assert.doesNotMatch(sheet, /data-go/)
})

test('the preview sheet says what changes from what to what', () => {
  const html = V.sheet(ctx({}), { title: 't', sub: 's', go: 'apply', changes: [{ key: 'startAtLogin', from: false, to: true }] })
  assert.match(html, /machineNote/)
  assert.match(html, /<s>off<\/s>[\s\S]*<b>on<\/b>/)
  assert.match(html, /data-go/)
})

test('LANG: EN and FI have the same keys and placeholders, and are not copies', () => {
  assert.deepEqual(Object.keys(fi).sort(), Object.keys(en).sort())
  const ph = s => (s.match(/\{\w+\}/g) || []).sort().join()
  for (const k of Object.keys(en)) { assert.ok(en[k] && fi[k], k); assert.equal(ph(fi[k]), ph(en[k]), k) }
  assert.ok(Object.keys(en).filter(k => en[k] === fi[k]).length <= 3)
})

test('LANG: every literal key and every key family the page uses exists', () => {
  const src = read('js/settings/page.js') + read('js/settings/views.js')
  const used = new Set([...src.matchAll(/\bc?\.?\bT\('([A-Za-z0-9_]+)'(?!\s*\+)/g)].map(m => m[1]))
  assert.ok(used.size > 60, 'the scan found ' + used.size)
  for (const k of used) assert.ok(k in en, 'missing settings2.' + k)
  const family = (prefix, list) => list.forEach(x => assert.ok(prefix + x in en, 'missing settings2.' + prefix + x))
  family('sec_', SC.SECTIONS); family('sub_', SC.SECTIONS); family('themeDesc_', SC.THEME_IDS)
  family('up_', U.STATUSES); family('upT_', U.STATUSES)
  family('upS_', U.STATUSES.filter(s => s !== 'error').concat(['error_offline', 'error_missing', 'error_other']))
  family('su_', ['on', 'off', 'broken', 'dev'])
  family('b_', require('../lib/settings').BUCKETS)
  family('importErr_', ['unreadable', 'too_large', 'parse', 'format', 'version'])
  family('rej_', ['unknown', 'invalid', 'not_imported', 'premium'])
  family('age_', ['now', 'min', 'h', 'd'])
})

test('LANG: every label and description in the schema exists in both languages', () => {
  const files = ['en', 'fi'].map(l => read(`js/lang/${l}.js`))
  for (const e of SC.LIST) for (const [group, key] of [e.label, e.desc]) {
    if (group === 'settings2') assert.ok(key in en && key in fi, key)
    else for (const f of files) assert.ok(new RegExp(`(^|[\\s{,])${key}\\s*:`, 'm').test(f), `${group}.${key}`)
  }
})
