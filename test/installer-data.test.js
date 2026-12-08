'use strict'
// The installer embeds release notes and theme accents read from the app's sources (tools/installer/gen-data.js).
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const { build } = require('../tools/installer/gen-data')

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')

test('installer data: reads the notes and accents of this checkout', () => {
  const lines = build(read('main.js'), read('js/theme-data.js')).trim().split('\n').map(l => l.split('\t'))
  const version = JSON.parse(read('package.json')).version
  assert.ok(lines.some(l => l[0] === 'A' && l[1] === 'jylli' && /^#[0-9A-F]{6}$/i.test(l[2])), 'default accent')
  const from = lines.findIndex(l => l[0] === 'V' && l[1] === version)
  assert.ok(from >= 0, `WHATS_NEW has an entry for ${version}`)
  let to = lines.findIndex((l, i) => i > from && l[0] === 'V')
  if (to < 0) to = lines.length
  const items = lines.slice(from + 1, to)
  const count = lang => items.filter(l => l[1] === lang).length
  assert.ok(count('en') > 0)
  assert.strictEqual(count('fi'), count('en'), 'both languages list the same changes')
  assert.ok(items.every(l => l.length === 4 && l[2] && l[3]), 'every item has a kind and a text')
})

test('installer data: splits the kind from the text and keeps tabs out', () => {
  const out = build("const WHATS_NEW = [\n  { version: '9.0.0', date: 'x', items: ['New — A\\tB', 'Pulse — window'], items_fi: ['Korjaus — C'] },\n]\n", '  const D = {"themes":[{"id":"jylli","swatch":{"dark":"#8B7CF6","light":"#5537BC"}}]}\n')
  assert.deepStrictEqual(out.trim().split('\n'), [
    'A\tjylli\t#8B7CF6', 'V\t9.0.0\tx', 'I\ten\tnew\tA B', 'I\ten\t\tPulse — window', 'I\tfi\tfix\tC',
  ])
})
