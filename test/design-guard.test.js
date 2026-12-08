'use strict'
// Redesign guardrails: the page map in tools/design-guard.json points at real files, and the guard passes.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')
const root = path.join(__dirname, '..')
const CFG = require('../tools/design-guard.json')

test('every page in the guard map names files that exist', () => {
  for (const [page, p] of Object.entries(CFG.pages)) {
    const plain = p.files.filter(f => !f.includes('*'))
    const dirs = p.files.filter(f => f.endsWith('/**')).map(f => f.slice(0, -3))
    assert.ok(plain.some(f => fs.existsSync(path.join(root, f))) || dirs.some(d => fs.existsSync(path.join(root, d))), page)
    assert.strictEqual(typeof p.migrated, 'boolean', page)
  }
  for (const f of CFG.tokenFiles) assert.ok(fs.existsSync(path.join(root, f)), f)
})

test('the new layer is always in fail mode', () => {
  for (const g of ['css/jy-*.css', 'js/ui/jy.js']) assert.ok(CFG.fail.includes(g), g)
})

test('the guard passes on this checkout', () => {
  execFileSync(process.execPath, [path.join(root, 'tools/check-design.js')], { cwd: root, stdio: 'pipe' })
})
