'use strict'
// Hold-to-apply is safety friction: it must stay on whatever the visual settings are (the 3D stage it used to depend on is gone).
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const F = require('../js/friction.js')

test('hold-to-apply is always on', () => {
  assert.strictEqual(F.holdToApply(), true)
})

test('every apply button asks the shared friction module, not a visual setting', () => {
  for (const f of ['js/ui4/hold.js', 'js/bios/page.js', 'js/bios/visit.js', 'js/debloat/page.js', 'js/debloat/views.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
    assert.ok(src.includes('JylliFriction.holdToApply'), f)
    assert.ok(!src.includes('JylliWorld'), f)
  }
})
