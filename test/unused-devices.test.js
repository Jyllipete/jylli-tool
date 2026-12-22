'use strict'
// Every listed device starts ticked for removal, so the list may hold only devices that are not connected.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')

const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8')
const handler = main.slice(main.indexOf("ipcMain.handle('get-unused-devices'"), main.indexOf("ipcMain.handle('remove-devices'"))

test('only disconnected devices are offered, and never printers, disks or system devices', () => {
  assert.match(handler, /\$_\.Present -eq \$false -and/)
  assert.doesNotMatch(handler, /-or \$_\.Present|Status -eq 'Error' -or/)
  for (const cls of ['Printer', 'PrintQueue', 'DiskDrive', 'System', 'Bluetooth']) assert.ok(handler.includes(`'${cls}'`), cls)
})

test('a shell extension counts as missing only when a full path is really not there', () => {
  const ext = main.slice(main.indexOf("ipcMain.handle('get-shell-extensions'"), main.indexOf("ipcMain.handle('get-shell-extensions'") + 2500)
  assert.match(ext, /IsPathRooted\(\$full\) -and -not \(Test-Path -LiteralPath \$full\)/)
})
