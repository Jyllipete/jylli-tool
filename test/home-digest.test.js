const test = require('node:test')
const assert = require('node:assert')
const D = require('../lib/home/digest')
const P = require('../lib/home/play')
const Home = require('../lib/home')

const H = 3600000, DAY = 24 * H
const NOW = Date.UTC(2026, 11, 23, 12)

test('visit: app start or half an hour away starts a new one, a tab switch does not', () => {
  assert.deepStrictEqual(D.visit(null, NOW, true), { visit: { seenAt: NOW, since: null }, isNew: true })
  const prev = { seenAt: NOW - H, since: NOW - DAY }
  assert.deepStrictEqual(D.visit(prev, NOW, false).visit, { seenAt: NOW, since: NOW - H })
  assert.deepStrictEqual(D.visit({ seenAt: NOW - 60000, since: NOW - DAY }, NOW, false), { visit: { seenAt: NOW, since: NOW - DAY }, isNew: false })
  assert.deepStrictEqual(D.visit({ seenAt: NOW - 60000, since: NOW - DAY }, NOW, true).visit.since, NOW - 60000)
})

test('digest: only what happened after the last visit, with its own evidence', () => {
  const since = NOW - DAY
  const items = D.digest({
    since, now: NOW, score: 84,
    history: [{ ts: since - H, score: 79 }, { ts: NOW, score: 84 }],
    sessions: [{ startedAt: NOW - H, durationSec: 3600, game: { name: 'CS2' } }, { startedAt: NOW - 2 * H, durationSec: 1200, game: { name: 'FiveM' } }, { startedAt: since - H, durationSec: 999, game: { name: 'Old' } }],
    drift: { count: 2, checkedAt: NOW },
    envBefore: { driver: '1', build: '26100.1' }, envNow: { driver: '2', build: '26100.1' },
    regression: { name: 'CS2', since: since - H, drops: [{}] },
    restoreAt: since - H,
  })
  assert.deepStrictEqual(items.map(i => i.id), ['playedMany', 'scoreUp', 'drift', 'driver'])
  assert.deepStrictEqual(items[0].vars, { name: 'CS2', n: 1, min: 80 })
  assert.deepStrictEqual(items[1].vars, { from: 79, to: 84 })
})

test('digest: a first visit, or nothing recorded, says nothing', () => {
  assert.deepStrictEqual(D.digest({ since: null, now: NOW }), [])
  assert.deepStrictEqual(D.digest({ since: NOW - DAY, now: NOW, sessions: [], history: [] }), [])
})

test('digest: unread environment is never a change', () => {
  assert.deepStrictEqual(D.digest({ since: NOW - DAY, envBefore: { driver: '1' }, envNow: {} }), [])
})

test('service: visit() names a driver change between two visits and remembers the baseline', async () => {
  let disk = null, t = NOW, driver = 'A'
  const svc = Home.create({
    now: () => t, state: { read: () => disk, write: v => { disk = JSON.parse(JSON.stringify(v)) } },
    settings: () => ({}), applicability: () => null, restore: () => null, diagCached: () => null, isAdmin: () => true,
    cleanupHistory: () => [], cleanupScans: () => [], cleanupLane: () => null, debloatSummary: () => null, journal: () => [], game: () => null,
    env: async () => ({ driver, build: '1' }), sessions: () => [],
  })
  const first = await svc.visit(true)
  assert.deepStrictEqual([first.ok, first.since, first.items], [true, null, []])
  t += DAY; driver = 'B'
  const second = await svc.visit(true)
  assert.deepStrictEqual(second.items.map(i => i.id), ['driver'])
  t += 60000
  const same = await svc.visit(false)
  assert.strictEqual(same.isNew, false)
  assert.deepStrictEqual(same.items.map(i => i.id), ['driver'], 'switching tabs does not erase what was shown')
})

test('play: running, then favourites, then last played; no session means no numbers', () => {
  const games = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(id => ({ id, name: id.toUpperCase(), source: 'steam' }))
  const out = P.pick({ games, stats: { c: { sessions: 2, last: NOW, avgFps: 143.6, low1Fps: 99.4, trend: [130, 150] } }, lastPlayed: { b: NOW - H }, fav: ['g'], running: ['e'], canLaunch: g => g.id !== 'a' })
  assert.deepStrictEqual(out.games.map(g => g.id), ['e', 'g', 'c', 'b', 'a', 'd'])
  assert.strictEqual(out.more, 1)
  const c = out.games.find(g => g.id === 'c')
  assert.deepStrictEqual([c.avgFps, c.low1Fps, c.trend], [144, 99, [130, 150]])
  const d = out.games.find(g => g.id === 'd')
  assert.deepStrictEqual([d.avgFps, d.low1Fps, d.last, d.sessions], [null, null, null, 0])
  assert.strictEqual(out.games.find(g => g.id === 'a').canLaunch, false)
})
