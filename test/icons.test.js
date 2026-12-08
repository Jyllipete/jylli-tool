'use strict'
// Icons: every icon name the engine catalogs and the pages use maps to a Fluent symbol in the generated sprite.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..')
const I = require('../js/icons.js')

function walk(dir, out = []) {
  for (const f of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const p = path.join(dir, f.name)
    if (f.isDirectory()) { if (f.name !== 'vendor') walk(p, out) } else if (p.endsWith('.js')) out.push(p)
  }
  return out
}

test('every icon named by an engine catalog maps to a Fluent symbol', () => {
  const missing = new Set()
  for (const f of walk('lib')) for (const m of fs.readFileSync(path.join(root, f), 'utf8').matchAll(/\bicon:\s*'([a-z0-9-]+)'/g)) if (!I.id(m[1])) missing.add(m[1] + ' (' + f + ')')
  assert.deepStrictEqual([...missing], [])
})

test('every fa- name in the pages maps, so pages can switch without losing an icon', () => {
  const skip = /^(solid|regular|brands|spin|fw|lg|xs|sm|xl|2x|3x|pulse|beat|fade|shake|bounce|flip|rotate-\d+|stack|stack-[12]x|light|thin|duotone|sharp)$/
  const missing = new Set()
  for (const f of [...walk('js'), 'index.html']) for (const m of fs.readFileSync(path.join(root, f), 'utf8').matchAll(/\bfa-([a-z0-9]+(?:-[a-z0-9]+)*)\b(?!-|\$)/g)) if (!skip.test(m[1]) && !I.id(m[1])) missing.add(m[1])
  for (const partial of ['arrow-trend', 'arrow']) missing.delete(partial)   // built from template pieces (fa-arrow-trend-${dir})
  assert.deepStrictEqual([...missing], [])
})

test('svg() falls back to a visible icon, escapes the label and only fills known filled icons', () => {
  assert.match(I.svg('does-not-exist'), /#ji-question_circle"/)
  assert.match(I.svg('x', { label: '<b>"' }), /aria-label="&#60;b&#62;&#34;"/)
  assert.match(I.svg('house', { filled: true }), /#ji-home-f"/)
  assert.match(I.svg('microchip', { filled: true }), /#ji-developer_board"/)
  for (const n of I.filled) assert.ok(I.ids.includes(n), n)
})
