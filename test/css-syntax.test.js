'use strict'
const test = require('node:test')
const assert = require('node:assert')
const { problems, scan } = require('../tools/check-css-syntax')

test('every stylesheet parses cleanly', () => { assert.deepStrictEqual(scan().bad, []) })
test('detects a lost comment opener', () => {
  const broken = '   House style: quiet. ═══ */\n\n#loading { position: fixed; }\n'
  assert.ok(problems(broken).some(p => p.includes('stray "*/"')))
})
test('detects unclosed comment and unbalanced braces', () => {
  assert.ok(problems('/* open\na{}').some(p => p.includes('never closed')))
  assert.ok(problems('a { color: red;').some(p => p.includes('unclosed')))
  assert.ok(problems('a { } }').some(p => p.includes('extra')))
})
test('ignores braces and closers inside strings and comments', () => {
  assert.deepStrictEqual(problems('a::after { content: "}*/{"; } /* } */'), [])
})
