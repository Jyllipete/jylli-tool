'use strict'
// Liquid Glass: the pure parts (spring, dock, backdrop colours) and its texts.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const S = require('../js/glass/spring.js')
const D = require('../js/glass/dock-pure.js')
const B = require('../js/glass/backdrop.js')
const { RANGE } = require('../js/glass/range.js')

test('every spring settles on its target and its CSS easing ends there', () => {
  for (const [name, spring] of Object.entries(S.SPRINGS)) {
    const s = { x: 0, v: 0 }
    for (let i = 0; i < 600; i++) S.step(s, 100, 1 / 200, spring)
    assert.ok(S.settled(s, 100, 0.5), name)
    const l = S.linear(spring)
    assert.ok(l.ms > 100 && l.ms < 1500, `${name}: ${l.ms} ms`)
    assert.match(l.css, /^linear\(0, .*, 1\)$/)
  }
})

test('dock: a damaged list becomes the default, a full dock takes nothing more, move keeps every pin', () => {
  assert.deepStrictEqual(D.pins(undefined), D.DEFAULT)
  assert.deepStrictEqual(D.pins(['games', 'nope', 'games', 7, 'fivem']), ['games', 'fivem'])
  const full = Object.keys(D.ITEMS).slice(0, D.MAX)
  assert.deepStrictEqual(D.toggle(full, 'history'), full)
  assert.deepStrictEqual(D.toggle(['games'], 'games'), [])
  assert.deepStrictEqual(D.move(['a', 'b', 'c'], 'a', 9), ['b', 'c', 'a'])
  assert.strictEqual(D.magnify(500, 1.4, 100), 1)
})

test('backdrop: scenes and any wallpaper pixel stay inside the range contrast is measured for', () => {
  const inside = (hex, scheme) => [1, 3, 5].every(i => { const v = parseInt(hex.slice(i, i + 2), 16); return scheme === 'dark' ? v <= RANGE.dark.bound : v >= RANGE.light.bound })
  for (const [name, scene] of Object.entries(B.SCENES)) for (const scheme of ['dark', 'light']) {
    const [base, ...blobs] = scene[scheme]
    for (const c of [base, ...blobs.map(x => x[0])]) assert.ok(inside(c, scheme), `${name} ${scheme} ${c}`)
  }
  for (const v of [0, 255]) {
    assert.ok(B.fit(v, 'dark', RANGE) <= RANGE.dark.bound)
    assert.ok(B.fit(v, 'light', RANGE) >= RANGE.light.bound)
  }
})

test('glass texts exist in both languages', () => {
  global.LANG = { en: {}, fi: {} }
  for (const l of ['en', 'fi']) new Function(fs.readFileSync(path.join(__dirname, '..', 'js', 'lang', `glass-${l}.js`), 'utf8'))()
  assert.deepStrictEqual(Object.keys(global.LANG.fi.glass).sort(), Object.keys(global.LANG.en.glass).sort())
})
