'use strict'
// Update card scenes: the REAL update reducer. Preview with `node tools/ui-preview/serve.js 5188` +
// /app?up=available|downloading|ready|waiting|failed|notInstalled|nonotes[&lang=fi][&th=glass][&scheme=light]
const U = require('../../lib/settings/update-state')
const { releases } = require('../installer/gen-data')
const fs = require('fs')
const path = require('path')

function state(up) {
  const version = require('../../package.json').version
  const main = fs.readFileSync(path.join(__dirname, '..', '..', 'main.js'), 'utf8')
  const notes = releases(main).slice(0, 2).map((r, i) => Object.assign({}, r, { version: ['1.6.9', '1.6.8'][i] }))
  const found = { type: 'available', version: '1.6.9', size: 123456789, notes: up === 'nonotes' ? null : notes, at: Date.now() }
  const steps = {
    available: [found], nonotes: [found],
    downloading: [found, { type: 'download' }, ...[1, 2, 3, 4].map(n => ({ type: 'progress', percent: n * 10.5, transferred: n * 12963000, total: 123456789, bytesPerSecond: 6200000 }))],
    ready: [found, { type: 'download' }, { type: 'downloaded' }],
    waiting: [found, { type: 'download' }, { type: 'downloaded' }, { type: 'game', on: true }],
    failed: [found, { type: 'download' }, { type: 'error', message: 'net::ERR_INTERNET_DISCONNECTED' }],
    notInstalled: [{ type: 'install-failed', version: '1.6.9' }, found],
  }[up] || []
  return steps.reduce(U.reduce, U.initial({ from: version }))
}

/** undefined = not ours. */
function respond(name, args, ctx) {
  if (!ctx.up) return undefined
  if (name === 'settings2UpdateState') return state(ctx.up)
  return undefined
}

module.exports = { respond }
