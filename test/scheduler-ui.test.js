'use strict'
// The Scheduler page: pure helpers, and every string it can ask for exists in English and Finnish with the same placeholders.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const P = require('../js/scheduler/pure')
const catalog = require('../lib/scheduler/catalog')

const root = path.join(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')
const ctx = { LANG: { en: {}, fi: {} } }; vm.createContext(ctx)
for (const f of ['js/lang/scheduler-en.js', 'js/lang/scheduler-fi.js']) vm.runInContext(read(f), ctx)
const en = ctx.LANG.en.sched2, fi = ctx.LANG.fi.sched2
const T = (k, v = {}) => String((v.n === 1 && en[k + '_1']) || en[k] || '??' + k).replace(/\{(\w+)\}/g, (m, n) => (n in v ? v[n] : m))
const NOW = new Date(2026, 10, 29, 14, 30).getTime(), H = 3600000

test('English and Finnish have the same keys and placeholders, and nothing is empty', () => {
  assert.deepEqual(Object.keys(fi).sort(), Object.keys(en).sort())
  const holes = s => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',')
  for (const k of Object.keys(en)) {
    assert.equal(holes(fi[k]), holes(en[k]), k)
    if (k !== 'copyHint') { assert.ok(en[k], k); assert.ok(fi[k], k) }
  }
  const same = Object.keys(en).filter(k => en[k] === fi[k] && /[a-z]{4}/i.test(en[k].replace(/\{\w+\}/g, '')))
  assert.ok(same.length <= 4, 'untranslated: ' + same.join(', '))
})
test('every literal T(\'key\') in the page exists', () => {
  const src = read('js/scheduler/page.js') + read('js/scheduler/views.js') + read('js/scheduler/pure.js')
  // whole literals only: T('dow' + d) is a key family, covered by the next test
  const keys = new Set([...src.matchAll(/\bT\('([A-Za-z0-9_\-]+)'\s*[,)]/g)].map(m => m[1]))
  assert.ok(keys.size > 80, 'found ' + keys.size)
  for (const k of keys) assert.ok(en[k] !== undefined, 'missing ' + k)
})
test('every key family built at run time is complete', () => {
  const need = []
  for (const s of catalog.STEPS) need.push('s_' + s.id, 'sh_' + s.id, 'sd_' + s.id, 'lane_' + s.lane, 'g_' + s.group)
  for (const s of catalog.STEPS.filter(x => !catalog.isSweep(x))) need.push('pv_' + s.id)
  for (const s of catalog.STARTERS) need.push('st_' + s.id, 'st_' + s.id + '_d')
  for (const k of catalog.KINDS) need.push('k_' + k, 'nw_' + k)
  for (let d = 0; d < 7; d++) need.push('dow' + d, 'dowL' + d)
  for (const k of Object.keys(catalog.DEFAULT_OPTS)) need.push('o_' + k, 'oh_' + k)
  for (const n of catalog.WEEKS) need.push('every' + n)
  for (const s of ['ready', 'running', 'paused', 'failed']) need.push('st_' + s)
  for (const s of ['ok', 'failed', 'skipped']) need.push('h_' + s)
  for (const v of ['none', 'healthy', 'attention', 'paused']) need.push('v_' + v)
  for (const f of ['failing', 'missed', 'legacy', 'shaderOften', 'ramOften', 'duplicate', 'windowsDefrag']) need.push('fT_' + f, 'fS_' + f)
  for (const a of ['history', 'wake', 'upgrade', 'weekly', 'daily', 'show', 'pause']) need.push('fa_' + a)
  for (const e of ['no_steps', 'no_days', 'bad_time', 'ack', 'no_kind', 'premium_required', 'busy', 'invalid', 'not_found', 'legacy', 'running', 'not_admin', 'register_failed', 'not_confirmed', 'unsafe_folder', 'too_long', 'start_failed', 'old_remains', 'not_upgradable', 'unread', 'failed']) need.push('r_' + e)
  for (const k of need) assert.ok(en[k] !== undefined, 'missing ' + k)
})
test('every error code the service returns has words', () => {
  const svc = read('lib/scheduler/index.js') + read('lib/scheduler/catalog.js')
  for (const m of svc.matchAll(/(?:error: |errors\.\w+ = )'([a-z_]+)'/g)) assert.ok(en['r_' + m[1]] !== undefined, m[1])
})

test('sizes, countdowns and ages', () => {
  assert.equal(P.fmtBytes(0), '0 MB'); assert.equal(P.fmtBytes(1.5 * 1024 ** 3), '1.5 GB'); assert.equal(P.fmtBytes(42 * 1024 ** 2), '42 MB'); assert.equal(P.fmtBytes(10), '1 KB')
  assert.deepEqual(P.countdown(42000), { key: 'cd_s', vars: { s: 42 } })
  assert.equal(P.countdown(26 * H + 60000).key, 'cd_hm')
  assert.equal(P.countdown(72 * H).key, 'cd_dh')
  assert.equal(P.countdown(-5).vars.s, 0)
  assert.equal(P.age(30000).key, 'age_now'); assert.equal(P.age(72 * H).key, 'age_day')
})
test('schedules read as sentences', () => {
  assert.equal(P.whenText(T, { kind: 'weekly', days: [0], time: '03:00', every: 1 }), 'Sunday at 03:00')
  assert.equal(P.whenText(T, { kind: 'weekly', days: [1, 5], time: '22:00', every: 2 }), 'Every 2 weeks: Mon, Fri at 22:00')
  assert.equal(P.whenText(T, { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], time: '01:00', every: 1 }), 'Every day at 01:00')
  assert.equal(P.whenText(T, { kind: 'hourly', hours: 1 }), 'Every hour')
  assert.equal(P.whenText(T, { kind: 'logon', delay: 2 }), '2 min after sign-in')
  assert.equal(P.whenText(T, { kind: 'other' }), 'Custom schedule')
  assert.deepEqual(P.condList(T, { skipGame: true, acOnly: false, wake: true, catchUp: true }, { kind: 'startup' }), ['skips during games'])
})
test('unnamed routines get a readable name', () => {
  assert.equal(P.nameOf(T, { label: '', steps: ['clean-temp', 'flush-dns'], when: { kind: 'weekly' } }), 'Temp files + DNS, weekly')
  assert.equal(P.nameOf(T, { label: '', steps: ['clean-temp', 'clean-errorlogs', 'flush-dns'], when: { kind: 'daily' } }), 'Temp files + 2 more, daily')
  assert.equal(P.nameOf(T, { label: 'Mine', steps: [] }), 'Mine')
  assert.equal(P.nameOf(T, { id: 'JT_WindowsUpdate', label: '', steps: [], when: { kind: 'other' } }), 'WindowsUpdate')
  assert.equal(P.nameOf(T, { label: '', steps: [] }), 'Older task')
})
test('the week: seven days, paused routines left out, events listed, near runs stacked', () => {
  const r = (id, when, over = {}) => ({ id, enabled: true, when, anchor: null, nextAt: null, ...over })
  const w = P.week([
    r('JT_a', { kind: 'daily', time: '15:00' }), r('JT_b', { kind: 'daily', time: '15:10' }), r('JT_c', { kind: 'logon', delay: 0 }),
    r('JT_d', { kind: 'daily', time: '16:00' }, { enabled: false }), r('JT_e', { kind: 'hourly', hours: 1 }),
  ], NOW, { days: 7, nextAt: NOW - H })
  assert.equal(w.days.length, 7)
  assert.deepEqual(w.events.map(e => e.id), ['JT_c'])
  assert.ok(!w.days.some(d => d.marks.some(m => m.id === 'JT_d')))
  const today = w.days[0]
  assert.ok(today.marks.find(m => m.id === 'JT_b').lane !== today.marks.find(m => m.id === 'JT_a').lane)
  assert.ok(today.marks.some(m => m.restore), 'an overdue snapshot is drawn at now')
  assert.equal(today.bands.length, 1)
  assert.ok(w.agenda.length <= 10 && w.agenda[0].at <= w.agenda[1].at)
  assert.ok(P.week([], NOW, null).empty)
})
test('composer drafts: defaults, what is sent, and what blocks saving', () => {
  const steps = catalog.STEPS.map(s => ({ id: s.id, lane: s.lane }))
  const d = P.draft(null)
  assert.deepEqual(P.problems(d, steps), ['no_steps'])
  d.steps = ['clean-downloads']
  assert.deepEqual(P.problems(d, steps), ['ack'])
  d.ack = true; d.when.days = []
  assert.deepEqual(P.problems(d, steps), ['no_days'])
  d.when.kind = 'logon'
  assert.deepEqual(P.specOf(d).when, { kind: 'logon', delay: 0 })
  assert.ok(catalog.normalizeSpec(P.specOf(d)).ok)
  // editing an event routine and switching it to a clock time offers the clock defaults again
  const e = P.draft({ steps: ['flush-dns'], when: { kind: 'logon', delay: 2 }, opts: { skipGame: false, acOnly: true, wake: false, catchUp: false } })
  assert.equal(e.opts.catchUp, true); assert.equal(e.opts.skipGame, false)
  assert.equal(P.draft({ when: { kind: 'other' } }).when.kind, 'weekly')
})
test('the countdown ticks every second only when it is close', () => {
  assert.equal(P.tickDelay(NOW + 30000, NOW), 1000)
  assert.equal(P.tickDelay(NOW + 3 * H, NOW), 30000)
  assert.equal(P.tickDelay(null, NOW), 30000)
})
