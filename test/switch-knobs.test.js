'use strict'
// One switch, one checkbox, one slider (js/ui/controls.js). A hand-written control anywhere else would look and behave
// differently from the rest of the app, so the sources may not contain one.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..')

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, acc)
    else if (e.name.endsWith('.js')) acc.push(p)
  }
  return acc
}
const sources = [...walk(path.join(root, 'js')), ...fs.readdirSync(root).filter(f => f.endsWith('.html') && !/^design-/.test(f)).map(f => path.join(root, f))]
  .filter(f => path.basename(f) !== 'controls.js')
  .map(f => [path.relative(root, f), fs.readFileSync(f, 'utf8')])

const find = (re, allowed) => sources.flatMap(([name, text]) => text.split('\n')
  .map((line, i) => ({ line, at: `${name}:${i + 1}` }))
  .flatMap(({ line, at }) => [...line.matchAll(re)].filter(m => !allowed || !allowed.test(line.slice(m.index, m.index + 300))).map(() => at)))

test('every checkbox is drawn by the shared styles', () => {
  assert.deepStrictEqual(find(/<input[^>]*type="checkbox"/g, /class="(?:[^"]*\s)?jy-(check|sw)/), [])
})
test('sliders and switches are made only by JylliControls', () => {
  assert.deepStrictEqual(find(/type="range"/g), [])
  assert.deepStrictEqual(find(/role="switch"/g, /^role="switch"\][^<]*/), [])
})
