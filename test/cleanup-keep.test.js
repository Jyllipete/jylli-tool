'use strict'
const test = require('node:test')
const assert = require('node:assert')
const keep = require('../lib/cleanup/keep')
const targets = require('../lib/cleanup/targets')

const G = 1073741824, DAY = 86400000, now = 100 * DAY
const ok = { premium: true, gameOn: false, onBattery: false, idleSeconds: 600 }

test('keep: a rule from the old version keeps its mode and limit, and gets only the self-rebuilding categories', () => {
  const r = keep.normalize({ mode: 'threshold', thresholdBytes: 5 * G, lastRunTs: 7 })
  assert.deepStrictEqual([r.mode, r.thresholdBytes, r.lastRunTs, r.take], ['threshold', 5 * G, 7, ['caches', 'installers']])
  assert.strictEqual(keep.normalize({ mode: 'often' }).mode, 'off')
  assert.deepStrictEqual(keep.normalize(r, { take: ['drivers', 'nonsense', 'caches'] }).take, ['caches', 'drivers'])
  assert.deepStrictEqual(keep.normalize(r, { take: [] }).take, [])
})

test('keep: it waits for a game, for mains power and for the user to be away', () => {
  assert.strictEqual(keep.blocked(ok), null)
  assert.strictEqual(keep.blocked({ ...ok, gameOn: true }), 'game')
  assert.strictEqual(keep.blocked({ ...ok, onBattery: true }), 'battery')
  assert.strictEqual(keep.blocked({ ...ok, idleSeconds: 60 }), 'active')
  assert.strictEqual(keep.blocked({ ...ok, idleSeconds: undefined }), 'active')
  assert.strictEqual(keep.blocked({ ...ok, premium: false }), 'premium')
})

test('keep: each rule says when the drive is worth reading and when it is met', () => {
  const rule = m => keep.normalize({ mode: m, lastRunTs: now - 2 * DAY })
  assert.ok(!keep.worthChecking(rule('weekly'), { now }))
  assert.ok(keep.worthChecking({ ...rule('weekly'), lastRunTs: now - 8 * DAY }, { now }))
  assert.ok(keep.worthChecking(rule('threshold'), { now }))
  assert.ok(!keep.worthChecking({ ...rule('threshold'), lastCheckedTs: now - 3600000 }, { now }))
  assert.ok(keep.worthChecking(rule('free'), { now, freeBytes: 5 * G }))
  assert.ok(!keep.worthChecking(rule('free'), { now, freeBytes: 50 * G }))
  assert.ok(!keep.worthChecking(rule('off'), { now }))
  assert.ok(keep.due(rule('threshold'), { now, bytes: 3 * G }))
  assert.ok(!keep.due(rule('threshold'), { now, bytes: 1 * G }))
  assert.ok(!keep.due(rule('free'), { now, bytes: 0, freeBytes: 1 }))
})

const item = (id, lane, extra) => ({ id, lane, bytes: 100, lockedBy: [], ...extra })
const find = (finder, key, extra) => ({ finder, key, bytes: 10, flags: [], ...extra })
const model = {
  items: [item('clean-temp', 'safe'), item('clean-thumbnails', 'review'), item('clean-recycle', 'permanent'), item('clean-browsers', 'safe', { lockedBy: ['chrome.exe'] })],
  finds: [find('appcaches', 'appcaches:a'), find('installers', 'installers:b'), find('temp', 'temp:stale'), find('versions', 'versions:c'), find('drivers', 'drivers:oem1.inf'),
    find('leftovers', 'leftovers:plain'), find('leftovers', 'leftovers:saves', { flags: ['saves'] }), find('games', 'games:steam:1')],
}

test('keep: by default only what rebuilds itself; games and folders with saves are never taken', () => {
  const p = keep.plan(model, keep.normalize(), { targets, admin: true })
  assert.deepStrictEqual(p.ids, ['clean-temp'])
  assert.deepStrictEqual(p.finds, ['appcaches:a', 'installers:b'])
  assert.strictEqual(p.bytes, 120)
  const all = keep.plan(model, keep.normalize({ take: keep.CATEGORIES.map(c => c.id) }), { targets, admin: false })
  assert.deepStrictEqual(all.finds, ['appcaches:a', 'installers:b', 'temp:stale', 'versions:c', 'leftovers:plain'], 'drivers need administrator rights already')
  assert.ok(keep.plan(model, keep.normalize({ take: ['drivers'] }), { targets, admin: true }).finds.includes('drivers:oem1.inf'))
  assert.deepStrictEqual(keep.plan(model, keep.normalize({ take: [] }), { targets, admin: true }), { ids: [], finds: [], bytes: 0 })
})

test('keep: growth is measured against an older snapshot, never against the same day', () => {
  const s = (age, folders) => ({ ts: now - age * DAY, folders })
  const snaps = [s(0, { a: 5 * G, b: 2 * G, c: 3 * G }), s(0.2, { a: 1 * G }), s(3, { a: 1 * G, b: 1.8 * G }), s(30, { a: 0, b: 0 })]
  assert.deepStrictEqual(keep.growth(snaps).map(x => [x.path, x.grew / G, x.days]), [['a', 4, 3], ['c', 3, 3]])
  assert.deepStrictEqual(keep.growth([snaps[0], snaps[1]]), [])
  assert.deepStrictEqual(keep.growth([]), [])
})
