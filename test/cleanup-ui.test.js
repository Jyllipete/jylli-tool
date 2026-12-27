'use strict'
const test = require('node:test')
const assert = require('node:assert')
const bar = require('../js/cleanup/bar')
const page = require('../js/cleanup/page')
const extras = require('../js/cleanup/extras')
const receipt = require('../lib/cleanup/receipt')
const drive = require('../js/cleanup/drive')

test('bar: the drive shares add up and a small cleanable part stays visible', () => {
  const d = bar.shares(1000, 600, 6)
  assert.ok(Math.abs(d.used + d.can + d.free - 100) < 0.1)
  assert.ok(bar.shares(1e12, 5e11, 10).can >= 0.8)
  assert.strictEqual(bar.shares(1000, 600, 0).can, 0)
  assert.strictEqual(bar.shares(1000, 2000, 0).free, 0)
})

test('bar: the strip draws the largest first and gathers the tiny ones into one piece', () => {
  const list = [{ id: 'a', bytes: 5000 }, { id: 'b', bytes: 3000 }, { id: 'c', bytes: 2 }, { id: 'd', bytes: 1 }, { id: 'e', bytes: 0 }]
  const p = bar.pieces(list)
  assert.deepStrictEqual(p.map(x => x.id), ['a', 'b', 'rest'])
  assert.deepStrictEqual(p[2].members, ['c', 'd'])
  assert.ok(p.every(x => x.weight >= bar.MIN_SHARE))
  assert.deepStrictEqual(bar.pieces([]), [])
})

const scans = { 'clean-temp': { present: true, bytes: 1000 }, 'clean-browsers': { present: true, bytes: 500, personalFiles: 2 }, 'clean-nvidia': { present: true, bytes: 300 }, 'clean-recycle': { present: true, bytes: 9000 }, 'clean-winsxs': { present: true, unknown: true, bytes: 0 }, 'clean-steam': { present: true, bytes: 0 } }
const find = (finder, key, bytes, extra) => ({ id: 'find-' + finder, finder, key: finder + ':' + key, name: key, bytes, paths: ['C:\\x'], detail: {}, handling: 'delete', lane: 'safe', preselected: true, ...extra })
const model = receipt.buildModel(scans, { running: new Set(['chrome.exe']), has: { nvidia: true }, finds: [
  find('appcaches', 'obsidian', 40), find('appcaches', 'code', 60),
  find('drivers', 'oem24.inf', 7000, { handling: 'driver', detail: { version: '1' } }),
  find('leftovers', 'gone', 800, { handling: 'hold', lane: 'review', preselected: false }),
  find('games', 'steam:1', 99999, { handling: 'external', preselected: false }),
] })

test('page: targets and finds share the rows; app caches share one; games are not here', () => {
  const list = page.entries(model)
  assert.deepStrictEqual(list.map(e => e.id), ['clean-recycle', 'drivers:oem24.inf', 'clean-temp', 'leftovers:gone', 'clean-browsers', 'clean-nvidia', 'group:appcaches', 'clean-winsxs'])
  const group = list.find(e => e.id === 'group:appcaches')
  assert.strictEqual(group.bytes, 100); assert.strictEqual(group.members.length, 2)
  assert.ok(!list.some(e => e.id === 'clean-steam'), 'places with nothing to free are not listed')
})

test('page: the default ticks and what the button would do; permanent is never part of it', () => {
  const list = page.entries(model), sel = page.defaultSelection(list)
  assert.deepStrictEqual([...sel].sort(), ['appcaches:code', 'appcaches:obsidian', 'clean-browsers', 'clean-temp', 'drivers:oem24.inf'])
  sel.add('clean-recycle')
  const t = page.totals(list, sel)
  assert.strictEqual(t.all, 1000 + 500 + 100 + 7000); assert.strictEqual(t.held, 7000); assert.strictEqual(t.driver, true)
  assert.deepStrictEqual(t.ids.sort(), ['clean-browsers', 'clean-temp'])
  assert.deepStrictEqual(t.finds.sort(), ['appcaches:code', 'appcaches:obsidian', 'drivers:oem24.inf'])
  assert.strictEqual(t.stays + t.refills, t.all)
  const group = list.find(e => e.id === 'group:appcaches')
  assert.strictEqual(page.state(group, sel), 'on'); sel.delete('appcaches:code'); assert.strictEqual(page.state(group, sel), 'mixed')
})

test('page: formatting and skip reasons', () => {
  assert.strictEqual(page.fmt(1610612736), '1.5 GB'); assert.strictEqual(page.fmt(5 * 1048576), '5 MB'); assert.strictEqual(page.fmt(2048), '2 KB')
  assert.strictEqual(page.lockedNames({ lockedBy: ['chrome.exe', 'Chrome.exe', 'msedge.exe'] }), 'chrome, Chrome, msedge')
  assert.deepStrictEqual(page.skippedReasons({ inUse: 2, personal: 1, tooNew: 0 }), [['inUse', 2], ['personal', 1]])
  assert.deepStrictEqual(page.skippedReasons(null), [])
  assert.ok(page.HOLD_MS >= 1000, 'permanent actions need a deliberate press')
})

test('extras.squarify: areas add up, tiles stay inside the box and do not overlap', () => {
  const vals = [412, 288, 96, 61, 54, 22, 9, 3.8, 2.4], W = 640, H = 360
  const r = extras.squarify(vals, W, H)
  assert.strictEqual(r.length, vals.length)
  const area = r.reduce((a, q) => a + q.w * q.h, 0)
  assert.ok(Math.abs(area - W * H) < 1, 'areas add up to the box')
  for (const q of r) assert.ok(q.x >= -1e-6 && q.y >= -1e-6 && q.x + q.w <= W + 1e-6 && q.y + q.h <= H + 1e-6)
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
    const a = r[i], b = r[j], ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
    assert.ok(!(ox > 1e-6 && oy > 1e-6), `tiles ${i} and ${j} overlap`)
  }
  assert.ok(r[0].w * r[0].h > r[1].w * r[1].h, 'bigger value, bigger tile')
  assert.deepStrictEqual(extras.squarify([], 100, 100), []); assert.deepStrictEqual(extras.squarify([0, 0], 100, 100), [])
})

test('extras.crumbs: builds the path trail', () => {
  const bs = String.fromCharCode(92)
  assert.deepStrictEqual(extras.crumbs('C:' + bs + 'Users' + bs + 'a').map(c => c.name), ['C:' + bs, 'Users', 'a'])
  assert.strictEqual(extras.crumbs('C:' + bs + 'Users').pop().path, 'C:' + bs + 'Users')
  assert.deepStrictEqual(extras.crumbs(''), [])
})

test('LANG: every target has a name, description and impact line in both languages', () => {
  const vm = require('vm'), fs = require('fs'), path = require('path')
  const ids = require('../lib/cleanup/targets').ids()
  for (const code of ['en', 'fi']) {
    const ctx = { window: null, LANG: {} }; ctx.window = ctx; vm.createContext(ctx)
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'lang', code + '.js'), 'utf8') + `\n;globalThis.__L = (typeof LANG !== 'undefined' ? LANG : null)`, ctx)
    const g = ctx.__L && ctx.__L[code] && ctx.__L[code].cleanup2
    assert.ok(g, code + ' has cleanup2')
    for (const id of ids) for (const k of ['n_', 'd_', 'i_']) assert.ok(g[k + id], `${code}: ${k}${id}`)
  }
})

test('LANG: every finder has its words in both languages, and the two languages have the same keys', () => {
  const vm = require('vm'), fs = require('fs'), path = require('path')
  const keys = {}
  for (const code of ['en', 'fi']) {
    const ctx = { LANG: { [code]: { cleanup2: {} } } }; vm.createContext(ctx)
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'lang', 'cleanup-' + code + '.js'), 'utf8'), ctx)
    const g = ctx.LANG[code].cleanup2
    keys[code] = Object.keys(g).sort()
    for (const f of ['appcaches', 'temp', 'drivers', 'installers_driver-download', 'installers_unpacked', 'installers_updater', 'versions', 'leftovers']) for (const k of ['fn_', 'w_']) assert.ok(g[k + f], code + ': ' + k + f)
    for (const h of ['delete', 'hold', 'driver']) assert.ok(g['h_' + h], code + ': h_' + h)
    for (const k of ['temp', 'versions', 'leftovers', 'driver', 'drivers', 'installers', 'appcaches']) assert.ok(g['hk_' + k], code + ': hk_' + k)
  }
  assert.deepStrictEqual(keys.en, keys.fi)
})

test('drive: the map gathers the small entries into one tile and the areas still add up', () => {
  const items = [{ name: 'a', bytes: 900 }, { name: 'b', bytes: 99 }, { name: 'c', bytes: 1 }, { name: 'd', bytes: 0 }]
  const t = drive.tiles(items, 1000)
  assert.deepStrictEqual(t.map(x => x.name || 'rest'), ['a', 'b'])
  assert.strictEqual(drive.tiles(items, 2000).find(x => x.rest).bytes, 2000 - 999)
  assert.strictEqual(drive.tiles([...items, { name: 'e', bytes: 500 }], 1500, 1).find(x => x.rest).n, 3)
})

test('drive: a duplicate set can never lose every copy from the page', () => {
  const groups = [{ paths: ['a', 'b'] }, { paths: ['c', 'd', 'e'] }]
  assert.deepStrictEqual(drive.keepOne(groups, new Set(['a', 'b', 'd'])), ['b', 'd'])
  assert.strictEqual(drive.folderOf('C:\\x.bin'), 'C:\\')
})
