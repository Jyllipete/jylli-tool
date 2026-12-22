'use strict'
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8')

test('a program counts as uninstalled only when its uninstaller reports success', () => {
  assert.match(main, /const UNINSTALL_OK = new Set\(\[0, 1641, 3010\]\)/)
  assert.match(main, /const ok = r\.ok && UNINSTALL_OK\.has\(Number\(/)
})
