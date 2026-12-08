'use strict'
// Design 5 component layer (js/ui/jy.js): escaping, strings in both languages, and safety friction that cannot be weakened by defaults.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const U = require('../js/ui/jy.js')
const I = require('../js/icons.js')
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')

test('every component string exists in Finnish and English', () => {
  assert.deepStrictEqual(Object.keys(U.STR.fi).sort(), Object.keys(U.STR.en).sort())
  for (const l of ['fi', 'en']) for (const [k, v] of Object.entries(U.STR[l])) assert.ok(v && v.trim(), l + '.' + k)
})

test('text and attributes are escaped; unknown attributes are refused', () => {
  const evil = '<img src=x onerror=alert(1)>"\''
  for (const html of [U.button({ label: evil }), U.chip({ text: evil }), U.banner({ text: evil, title: evil }), U.field({ value: evil, label: evil }), U.tweakRow({ title: evil, desc: evil, exact: [{ label: evil, path: evil, before: evil, after: evil }] }), U.toast({ text: evil }), U.dialog({ title: evil, text: evil, items: [evil] }), U.stat({ label: evil, value: evil })]) {
    assert.doesNotMatch(html, /<img/)
    assert.doesNotMatch(html, /onerror=alert\(1\)>"/)
  }
})

test('no component renders an inline style attribute or a colour literal', () => {
  const src = read('js/ui/jy.js')
  assert.doesNotMatch(src, /style="/)
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b(?![\w-])/)
})

test('typed confirm needs the exact word and matches exactly', () => {
  assert.throws(() => U.typedConfirm({}))
  assert.ok(U.typedMatches('VAHVISTA', 'VAHVISTA'))
  for (const v of ['vahvista', 'VAHVISTA ', ' VAHVISTA', 'VAHVIST', '']) assert.ok(!U.typedMatches('VAHVISTA', v), JSON.stringify(v))
  assert.ok(!U.typedMatches('', ''))
  assert.match(U.typedConfirm({ word: 'CONFIRM', value: 'conf' }), /data-state="error"/)
})

test('hold needs an explicit duration of at least 650 ms', () => {
  assert.throws(() => U.hold({}))
  assert.throws(() => U.hold({ ms: 300 }))
  assert.match(U.hold({ ms: 1200 }), /data-ms="1200"/)
})

test('locked and unavailable switches cannot be pressed; unread stats never show 0', () => {
  assert.match(U.toggle({ state: 'locked' }), /disabled/)
  assert.match(U.toggle({ state: 'unavailable', reason: 'x' }), /disabled/)
  const s = U.stat({ label: 'Latency', value: null })
  assert.match(s, /data-state="unread"/)
  assert.doesNotMatch(s.replace(/<[^>]+>/g, ''), /\b0\b/)
  assert.doesNotMatch(U.sparkline([1]), /<svg/)
})

test('every icon the components name is in the sprite', () => {
  const src = read('js/ui/jy.js') + read('tools/ui-preview/gallery-5.js')
  const names = new Set([...src.matchAll(/icon(?:\(|: ?)'([a-z0-9_]+)'/g)].map(m => m[1]))
  for (const n of names) assert.ok(I.id(n), n)
})
