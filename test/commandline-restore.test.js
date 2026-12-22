'use strict'
// Undoing the old GTA V launch options may delete commandline.txt only when it is still exactly the file that was written.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')

const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8')
const found = /await ps\(`(\$f = "\$\{gtaPath\}\\\\commandline\.txt";.*?)`\)/.exec(main)

test('the old launch file is removed, a file with the user\'s own lines is kept', { skip: process.platform !== 'win32' }, () => {
  assert.ok(found, 'restore script not found')
  const run = lines => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jtcl-'))
    fs.writeFileSync(path.join(dir, 'commandline.txt'), lines.join('\r\n'))
    const script = found[1].replace('${gtaPath}', dir).replace(/\\\\/g, '\\')
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' })
    return [out.trim(), fs.existsSync(path.join(dir, 'commandline.txt'))]
  }
  assert.deepStrictEqual(run(['-dx11', '-fullscreen', '-notexturebudget', '-high', '']), ['JJGONE', false])
  assert.deepStrictEqual(run(['-dx11', '-fullscreen', '-notexturebudget', '-high', '-width 2560']), ['JJKEPT', true])
  assert.deepStrictEqual(run(['-windowed']), ['JJKEPT', true])
})

test('undoing the old Firefox change removes only the user.js that carries our header', () => {
  const block = main.slice(main.indexOf('const APP_OPTIMIZER_TWEAKS'), main.indexOf('const APP_OPTIMIZER_TWEAKS') + 1800)
  assert.match(block, /startsWith\('\/\/ PTU Firefox Performance'\)\) continue; fs\.unlinkSync\(f\)/)
})
