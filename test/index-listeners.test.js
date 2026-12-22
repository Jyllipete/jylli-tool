'use strict'
// Home is rebuilt on every visit: a listener flag that a page cleanup resets means one more copy of the listener each time.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs'), path = require('path')
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')

test('once-only listener flags are never reset', () => {
  assert.deepStrictEqual(html.match(/window\._\w*ListenerAttached\s*=\s*false/g) || [], [])
})
