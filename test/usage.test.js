'use strict'
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { createUsage, detailOn } = require('../lib/usage')
const { redact } = require('../lib/privacy')

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jt-usage-'))
function make(dir, { status = 200, ...o } = {}) {
  const sent = []
  const state = { status }
  const usage = createUsage({
    dir, url: 'http://bot.test/v2/tool/telemetry', version: '1.7.0', flushMs: 3600000, urgentMs: 3600000,
    redact: s => redact(s, { userName: 'Matti', hostName: 'MATTI-PC' }),
    fetchImpl: async (_, req) => { if (state.status === 0) throw new Error('offline'); if (state.status === 200) sent.push(JSON.parse(req.body)); return { ok: state.status === 200, status: state.status } },
    ...o,
  })
  return { usage, sent, state, events: () => sent.flatMap(b => b.events) }
}
const ID = 'abcdef0123456789'

test('detail needs a yes to the text that lists it', () => {
  assert.strictEqual(detailOn({ analyticsConsent: true }), false)
  assert.strictEqual(detailOn({ analyticsConsent: false, analyticsVersion: 2 }), false)
  assert.strictEqual(detailOn({ analyticsConsent: true, analyticsVersion: 2 }), true)
})

test('nothing is kept or sent before the person says yes', async () => {
  const dir = tmp(), { usage, sent } = make(dir)
  assert.strictEqual(usage.track('view', { page: 'home' }), false)
  await usage.quit('window')
  await usage.flush()
  assert.strictEqual(sent.length, 0)
  assert.deepStrictEqual(fs.readdirSync(dir), [])
  usage.stop()
})

test('a run: batch shape, serial numbers, no names or paths, totals at the end', async () => {
  const { usage, sent, events } = make(tmp())
  assert.strictEqual(usage.start({ installId: ID }), true)
  usage.track('view', { page: 'optimize', tab: 'windows' })
  usage.track('tweak_apply', { id: 'game-mode', ok: true, ms: 120 })
  usage.track('tweak_apply', { id: 'hags', ok: false, code: 'reg' })
  usage.track('crash', { message: 'Failed for Matti at C:\\Users\\Matti\\x.txt on MATTI-PC' })
  await usage.quit('window')
  assert.strictEqual(sent[0].installId, ID)
  assert.match(sent[0].sessionId, /^[0-9a-f]{16}$/)
  const all = events()
  assert.deepStrictEqual(all.map(e => e.name), ['app_installed', 'view', 'tweak_apply', 'tweak_apply', 'crash', 'app_quit'])
  assert.deepStrictEqual(all.map(e => e.seq), [1, 2, 3, 4, 5, 6])
  assert.ok(!/Matti|MATTI-PC/.test(JSON.stringify(sent)), JSON.stringify(sent))
  assert.ok(all[4].trail.length >= 3)
  const quit = all.at(-1)
  assert.deepStrictEqual([quit.views, quit.tweaks, quit.fails, quit.errors], [1, 1, 1, 1])
  usage.stop()
})

test('offline: events wait on disk and arrive on the next start; a run that died is reported', async () => {
  const dir = tmp(), first = make(dir, { status: 0 })
  first.usage.start({ installId: ID })
  first.usage.track('view', { page: 'clean' })
  first.usage.persist()
  await first.usage.flush({ force: true })
  first.usage.stop()                          // killed: no app_quit
  const next = make(dir)
  next.usage.start({ installId: ID })
  await next.usage.flush({ force: true })
  const names = next.events().map(e => e.name)
  assert.deepStrictEqual(names, ['app_installed', 'view', 'unclean_exit'])
  assert.strictEqual(next.sent.length, 1, 'one request for the dead run')
  assert.strictEqual(next.events()[2].lastView, 'clean')
  next.usage.stop()
})

test('one request at a time, also when flush is asked for during a send', async () => {
  let running = 0, most = 0
  const { usage } = make(tmp(), { fetchImpl: async () => { running++; most = Math.max(most, running); await new Promise(r => setTimeout(r, 5)); running--; return { ok: true, status: 200 } } })
  usage.start({ installId: ID })
  const a = usage.flush({ force: true })
  usage.track('view', { page: 'home' })
  await Promise.all([a, usage.flush({ force: true }), usage.flush({ force: true })])
  assert.strictEqual(most, 1)
  assert.strictEqual(usage.pending(), 0)
  usage.stop()
})

test('saying no sends one last word and drops the rest', async () => {
  const { usage, events } = make(tmp())
  usage.start({ installId: ID })
  usage.track('view', { page: 'home' })
  usage.off()
  await usage.flush({ force: true })
  assert.deepStrictEqual(events().map(e => e.name), ['telemetry_off'])
  assert.strictEqual(usage.track('view', { page: 'clean' }), false)
  usage.start({ installId: ID })
  await usage.flush({ force: true })
  assert.strictEqual(events().at(-1).name, 'telemetry_on')
  usage.stop()
})

test('a repeating error is reported five times', () => {
  const { usage } = make(tmp())
  usage.start({ installId: ID })
  const taken = Array.from({ length: 8 }, () => usage.track('renderer_error', { message: 'Uncaught x' })).filter(Boolean)
  assert.strictEqual(taken.length, 5)
  usage.stop()
})

test('the tweak service reports how each tweak ended', async () => {
  const { createJournalService } = require('../lib/journal-service')
  const seen = []
  const svc = createJournalService({
    file: path.join(tmp(), 'j.jsonl'), runPS: async () => ({ ok: true, out: '' }), runCmd: async () => ({ ok: true, out: '' }),
    tweaks: { good: { apply: async () => {} }, bad: { apply: async () => { throw new TypeError('boom') } } },
    hasTweak: () => true, isPlanExcluded: () => false, requiresPremium: () => true, createRestorePoint: async () => ({ ok: true }), emit: () => {},
    loadSettings: () => ({}), saveSettings: () => true, onResult: r => seen.push(r),
  })
  await svc.invokeTweak('good', 'apply', () => {})
  await assert.rejects(svc.invokeTweak('bad', 'apply', () => {}))
  assert.deepStrictEqual(seen.map(r => [r.id, r.ok, r.code]), [['good', true, undefined], ['bad', false, 'TypeError']])
})
