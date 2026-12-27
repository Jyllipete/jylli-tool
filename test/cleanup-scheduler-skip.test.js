'use strict'
// A scheduled sweep must leave the never-touch folders alone. The generated PowerShell is run for real on a made-up tree.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')
const scripts = require('../lib/scheduler/scripts')

test('scheduler: the sweep skips folders on the never-touch list, read at run time', { skip: process.platform !== 'win32' }, t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-skip-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const home = path.join(root, 'home'), downloads = path.join(home, 'Downloads'), list = path.join(root, 'exclude.json')
  for (const f of ['keep/a.bin', 'go/b.bin', 'keeper.bin']) {
    const p = path.join(downloads, f)
    fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x')
    fs.utimesSync(p, new Date(2000, 0, 1), new Date(2000, 0, 1))
  }
  const spec = { steps: ['clean-downloads'], opts: { skipGame: false } }
  const script = scripts.taskScript({ name: 'JT_skip_1', spec, env: { USERPROFILE: home, SystemDrive: 'C:', ProgramData: root, JYLLI_EXCLUDE_FILE: list }, fs })
  fs.writeFileSync(list, JSON.stringify([path.join(downloads, 'keep')]))   // written after the script was made
  // only the sweep itself is run: the receipt folder setup needs administrator rights
  const body = script.slice(script.indexOf('$personal = '), script.indexOf('if (@($steps'))
  const file = path.join(root, 'sweep.ps1')
  fs.writeFileSync(file, "$ErrorActionPreference = 'SilentlyContinue'\n$t0 = Get-Date\n$steps = New-Object Collections.ArrayList\n" + body, 'utf8')
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true })
  assert.ok(fs.existsSync(path.join(downloads, 'keep', 'a.bin')), 'excluded folder untouched')
  assert.ok(!fs.existsSync(path.join(downloads, 'go', 'b.bin')), 'the rest is cleaned')
  assert.ok(!fs.existsSync(path.join(downloads, 'keeper.bin')), 'a name that only starts the same is not excluded')
})
