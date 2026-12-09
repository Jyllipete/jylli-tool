'use strict'
// Hold-to-apply is safety friction: turning the 3D stage off (redesign Phase 3) must not turn it off.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'world.js'), 'utf8')

test('holdToApply keeps its old condition and does not depend on the stage drawing', () => {
  assert.ok(src.includes("const stageWanted = () => mode() !== 'classic' && scheme() === 'dark' && !(root.settings && root.settings.visuals3d === 'off')"))
  assert.ok(src.includes('const holdToApply = () => stageWanted()'))
  assert.ok(src.includes('const enabled = () => RIG_RENDERS && stageWanted()'))
  assert.ok(src.includes('const RIG_RENDERS = false'))
})
