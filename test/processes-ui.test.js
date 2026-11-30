'use strict'
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const P = require('../js/processes/pure')
const protect = require('../lib/processes/protect')

const load = lang => { global.LANG = { en: {}, fi: {} }; delete require.cache[require.resolve('../js/lang/processes-' + lang + '.js')]; require('../js/lang/processes-' + lang + '.js'); return global.LANG[lang].proc2 }
const en = load('en'), fi = load('fi')
const label = r => r.name

test('both languages have the same keys and the same placeholders', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(fi).sort())
  const holes = s => (s.match(/\{\w+\}/g) || []).sort().join()
  for (const k of Object.keys(en)) assert.equal(holes(fi[k]), holes(en[k]), k)
})

test('every text the page asks for exists', () => {
  const src = ['page.js', 'views.js'].map(f => fs.readFileSync(path.join(__dirname, '..', 'js', 'processes', f), 'utf8')).join('\n')
  const literal = [...src.matchAll(/\bT\('([A-Za-z0-9_]+)'(?=[,)])/g)].map(m => m[1])
  assert.ok(literal.length > 30)
  for (const k of literal) assert.ok(k in en, 'missing ' + k)
  for (const r of protect.REASONS) assert.ok(('prot_' + r) in en, r)
  for (const v of P.VIEWS) assert.ok(('view_' + v) in en, v)
  for (const k of ['stale', 'frozen', 'admin', 'cpu']) assert.ok(('bn_' + k) in en && ('bnS_' + k) in en, k)
  for (const k of ['frozen', 'cpu', 'ram', 'calm']) assert.ok(('v_' + k) in en && ('vS_' + k) in en, k)
})

test('verdict: frozen first, then a busy processor, then full memory, else calm', () => {
  const g = [{ name: 'a', cpu: 70, ram: 100, frozen: null }, { name: 'b', cpu: 5, ram: 900, frozen: null }]
  const snap = { cpu: 90, totalMB: 1000, usedMB: 950 }
  assert.equal(P.verdict(snap, [...g, { name: 'c', frozen: 'jylli', cpu: 0, ram: 1 }], label).key, 'frozen')
  assert.deepEqual(P.verdict(snap, g, label).vars, { name: 'a', pct: 70 })
  assert.deepEqual(P.verdict({ ...snap, cpu: 10 }, g, label), { tone: 'warn', key: 'ram', vars: { name: 'b', mb: 900, pct: 95 } })
  assert.equal(P.verdict({ cpu: null, totalMB: null, usedMB: null }, g, label).key, 'calm')
})

test('outcome: success only when Windows confirmed every process', () => {
  const ok = P.outcome('kill', { ok: true, done: 2, total: 2, results: [{ status: 'killed' }, { status: 'gone' }] }, 'x')
  assert.deepEqual([ok.tone, ok.key], ['ok', 'ok_kill'])
  const part = P.outcome('freeze', { done: 1, total: 2, results: [{ status: 'frozen' }, { status: 'denied' }], reason: 'denied' }, 'x')
  assert.deepEqual([part.tone, part.key, part.sub], ['warn', 'part_freeze', 'why_denied'])
  const none = P.outcome('kill', { done: 0, total: 1, results: [{ status: 'protected' }], reason: 'protected' }, 'x')
  assert.deepEqual([none.tone, none.key, none.sub], ['err', 'fail_kill', 'why_protected'])
  assert.equal(P.outcome('freeze', { reason: 'premium_required', done: 0, total: 0 }, 'x').premium, true)
  assert.equal(P.outcome('freeze', { reason: 'state-write-failed', done: 0, total: 0 }, 'x').sub, 'why_noSave')
  assert.equal(P.outcome('thaw', { done: 0, total: 0, results: [] }, '').key, 'nothingFrozen')
  assert.equal(P.outcome('kill', null, 'x').tone, 'err')
})

test('every outcome has copy in English', () => {
  for (const kind of ['kill', 'freeze', 'thaw']) {
    for (const status of ['protected', 'denied', 'gone', 'mismatch', 'left', 'failed', 'weird']) {
      for (const done of [0, 1]) {
        const o = P.outcome(kind, { done, total: 2, results: [{ status }], reason: status }, 'x')
        assert.ok(o.key in en, o.key); if (o.sub) assert.ok(o.sub in en, o.sub)
      }
    }
    const o = P.outcome(kind, { done: 1, total: 1, results: [] }, 'x'); assert.ok(o.key in en && o.sub in en)
  }
})

test('sorting headers and held order', () => {
  assert.equal(P.ariaSort({ key: 'ram', dir: -1 }, 'ram'), 'descending')
  assert.equal(P.ariaSort({ key: 'ram', dir: -1 }, 'cpu'), 'none')
  assert.deepEqual(P.nextSort({ key: 'ram', dir: -1 }, 'ram'), { key: 'ram', dir: 1 })
  assert.deepEqual(P.nextSort({ key: 'ram', dir: -1 }, 'name'), { key: 'name', dir: 1 })
  assert.deepEqual(P.holdOrder(['a', 'b', 'c'], ['c', 'd', 'a']), ['a', 'c', 'd'])
})

test('banners', () => {
  assert.deepEqual(P.banners({ frozen: 2, admin: false, cpuOk: true }, true).map(b => b.id), ['stale', 'frozen', 'admin'])
  assert.deepEqual(P.banners(null, false), [])
})
