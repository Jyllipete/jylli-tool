'use strict'
// The list offers a Remove button, so it may only ever name folders that hold nothing a person could want.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const L = require('../lib/cleanup/leftovers')

const DAY = 86400000
function tree(files, ageDays = 90) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jtlo-'))
  const then = new Date(Date.now() - ageDays * DAY)
  for (const f of files) {
    const full = path.join(root, f)
    if (f.endsWith('/')) fs.mkdirSync(full, { recursive: true })
    else { fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, 'x'); fs.utimesSync(full, then, then) }
  }
  for (const d of fs.readdirSync(root)) fs.utimesSync(path.join(root, d), then, then)
  return root
}
const names = async root => (await L.scan(fs.promises, [root])).map(r => r.folderName).sort()

test('only empty folders and folders of old logs are offered', async () => {
  const root = tree(['gone/', 'logsonly/logs/a.log', 'logsonly/b.dmp', '.minecraft/saves/world/level.dat', 'obs-studio/basic/scenes/Untitled.json',
    'Code/User/settings.json', 'app/app.exe', 'notes/todo.txt', 'microsoft/'])
  assert.deepStrictEqual(await names(root), ['gone', 'logsonly'])
})

test('a folder touched recently is left alone', async () => {
  assert.deepStrictEqual(await names(tree(['fresh/', 'freshlog/a.log'], 2)), [])
})

test('a link inside, or a folder that cannot be read, is not a leftover', async () => {
  const root = tree(['has-link/sub/'])
  const target = tree(['keep/a.txt'])
  fs.symlinkSync(target, path.join(root, 'has-link', 'sub', 'jump'), 'junction')
  const then = new Date(Date.now() - 90 * DAY); fs.utimesSync(path.join(root, 'has-link'), then, then)
  assert.deepStrictEqual(await names(root), [])
  assert.strictEqual(await L.inspect(fs.promises, path.join(root, 'no-such')), null)
})

test('the delete handler asks the same question again before it removes anything', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8')
  const handler = main.slice(main.indexOf("ipcMain.handle('delete-phantom-folder'"), main.indexOf('// ─── BIOS Extended'))
  assert.ok(handler.indexOf('Leftovers.inspect(') > 0 && handler.indexOf('Leftovers.inspect(') < handler.indexOf('shell.trashItem('))
})
