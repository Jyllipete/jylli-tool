'use strict'
// The scan: every check is shown, folder sizes come from the app, and no check walks folders in PowerShell.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { detect } = require('../lib/auto-opti/detect')
const { PROBES } = require('../lib/auto-opti/probes')
const { folderSizes } = require('../lib/auto-opti/sizes')
const ui = require('../js/auto-opti')

test('the page shows every check the scan runs', () => {
  assert.deepStrictEqual([...ui.PROBE_ORDER].sort(), PROBES.map(p => p.id).sort())
})

test('no check walks a folder tree or uses the slow disk pipeline', () => {
  for (const p of PROBES) assert.ok(!/-Recurse|Get-Partition -DriveLetter|Get-Volume/.test(p.script), p.id)
})

test('folder sizes join the storage facts', async () => {
  const runPS = async s => (s.includes('PSDrive') ? { ok: true, out: JSON.stringify({ free: 10, used: 90, media: 'SSD' }) } : { ok: false })
  const p = await detect({ runPS, folderSizes: async () => ({ tempBytes: 7, wuBytes: 3, sizesPartial: true }) })
  assert.deepStrictEqual([p.storage.tempBytes, p.storage.wuBytes, p.storage.sizesPartial], [7, 3, true])
})

test('folder sizes count what cleanup would remove, and say when they were cut short', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-sizes-'))
  const temp = path.join(root, 'temp'), win = path.join(root, 'win')
  fs.mkdirSync(temp); fs.mkdirSync(win)
  const old = path.join(temp, 'old.tmp')
  fs.writeFileSync(old, Buffer.alloc(1000)); fs.writeFileSync(path.join(temp, 'fresh.tmp'), Buffer.alloc(50))
  const past = new Date(Date.now() - 48 * 3600000); fs.utimesSync(old, past, past)
  const env = { TEMP: temp, TMP: temp, SystemRoot: win, windir: win, LOCALAPPDATA: path.join(root, 'none') }
  try {
    const r = await folderSizes({ env })
    assert.strictEqual(r.tempBytes, 1000)
    assert.strictEqual(r.sizesPartial, false)
    assert.strictEqual((await folderSizes({ env, budgetMs: -1, fs: { ...fs, existsSync: fs.existsSync, promises: { ...fs.promises, access: async p => { await new Promise(res => setTimeout(res, 20)); return fs.promises.access(p) } } } })).sizesPartial, true)
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})
