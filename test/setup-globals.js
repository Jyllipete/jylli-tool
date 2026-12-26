'use strict'
// Preloaded by `npm test`: view modules call the browser global JylliIcons, which js/icons.js provides in the app.
globalThis.JylliIcons = require('../js/icons.js')
globalThis.JylliControls = require('../js/ui/controls.js')

// Each test process gets its own temp folder, removed when it exits (passed or failed), so tests never fill %TEMP%.
// os.tmpdir() and child processes read TEMP / TMP, so no test has to clean up by itself.
const fs = require('node:fs')
const ownTemp = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'jt-test-'))
process.env.TEMP = process.env.TMP = process.env.TMPDIR = ownTemp
process.on('exit', () => {
  try { fs.rmSync(ownTemp, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }) } catch { /* a file still held open stays behind */ }
})
