const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const M = require('../js/mode')
const R = require('../js/routes')
const { AREAS, stateOf } = require('../js/simple/areas')
const { FIVEM_IDS, LOOKS } = require('../js/simple/play')

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
const tabs = R.SECTIONS.flatMap(s => s.tabs)
const goals = require('../lib/windows/goals')
const catalogs = {
  'sm-windows': require('../lib/windows/catalog'), 'sm-cpu': require('../lib/cpumem/catalog'), 'sm-gpu': require('../lib/gpu/catalog'),
  'sm-power': require('../lib/power/catalog'), 'sm-net': require('../lib/network/catalog'),
}
// Switches that lower Windows protection. None may be a plain choice, whatever tier a catalog gives them.
const PROTECTION = /spectre|meltdown|hvci|vbs|hypervisor|defender|mitigation|security|firewall|uac/i

test('every tab of the app is reachable from a Simple page', () => {
  const covered = new Set([...Object.values(M.SIDEBAR_TABS).flat(), ...Object.values(M.VIEWS).flatMap(v => v.tabs)])
  const missing = tabs.map(t => t.id).filter(id => !covered.has(id) && id !== 'dashboard' && id !== 'auto-opti')
  assert.deepStrictEqual(missing, [])
  const sidebar = new Set(M.SIMPLE.map(x => x.id))
  for (const [page, v] of Object.entries(M.VIEWS)) assert.ok(sidebar.has(v.parent), page + ' has no parent in the sidebar')
})

function allowed(cat, id) {
  const items = cat.ITEMS || cat.all || []
  const item = items.find(i => i.id === id)
  assert.ok(item, id + ' is not a switch of its tab')
  const lane = String(item.lane || '')
  assert.ok((item.tier || item.safetyTier || 1) < 3, id + ' is expert')
  assert.ok(!item.retired && lane !== 'retired' && lane !== 'tradeoffs', id + ' is retired or a trade-off')
  assert.doesNotMatch(id, PROTECTION)
}

test('every plain choice names real switches, never an expert, retired or protection-lowering one', () => {
  for (const [page, area] of Object.entries(AREAS)) for (const c of area.choices || []) for (const id of c.ids) allowed(catalogs[page], id)
  for (const g of goals.GOALS) for (const id of g.members.flat()) assert.doesNotMatch(id, PROTECTION)
  const fivem = require('../lib/fivem/catalog')
  for (const id of FIVEM_IDS) { assert.ok(fivem.IDS.includes(id), id); assert.notEqual(fivem.meta(id).risk, 'confirm', id) }
  const presets = require('../lib/fivem/graphics').PRESETS
  for (const [, p] of LOOKS) assert.ok(presets.includes(p), p)
})

test('a choice is on only when every switch of it is', () => {
  const model = s => ({ items: s.map((status, i) => ({ id: 'x' + i, status })) })
  assert.equal(stateOf(model(['on', 'native']), ['x0', 'x1']), 'on')
  assert.equal(stateOf(model(['on', 'off']), ['x0', 'x1']), 'part')
  assert.equal(stateOf(model(['off', 'drifted']), ['x0', 'x1']), 'off')
  assert.equal(stateOf(model(['unknown']), ['x0']), 'unknown')
  assert.equal(stateOf(model([]), ['x0']), 'unknown')
})

test('the speed-up never carries a typed consent, so protection stays on', () => {
  const src = read('js/simple/boost.js')
  assert.match(src, /intensity: 'max', expertOk: \[\]/)
  assert.equal(src.match(/expertOk/g).filter(Boolean).length, 2)   // the comment and the request, nothing else
  for (const call of ['aoPlan', 'aoRun']) assert.match(src, new RegExp(call + '\\(request\\('))
})

test('Simple mode text exists in both languages and names every sub-page', () => {
  const LANG = { en: {}, fi: {} }
  for (const l of ['en', 'fi']) new Function('LANG', read(`js/lang/simple-${l}.js`))(LANG)
  assert.deepStrictEqual(Object.keys(LANG.fi.simple).sort(), Object.keys(LANG.en.simple).sort())
  for (const page of Object.keys(M.VIEWS)) for (const k of ['v_', 's_']) assert.ok(LANG.en.simple[k + page.slice(3)], k + page.slice(3))
  // every fixed key a screen asks for is there
  for (const f of fs.readdirSync(path.join(__dirname, '../js/simple'))) {
    for (const m of read('js/simple/' + f).matchAll(/\bT\('([A-Za-z0-9_]+)'(?=[,)])/g)) assert.ok(LANG.en.simple[m[1]], f + ': ' + m[1])
  }
  for (const area of Object.values(AREAS)) for (const c of area.choices || []) assert.ok(LANG.en.simple['c_' + c.id] && LANG.en.simple['c_' + c.id + 'B'], c.id)
  for (const g of goals.GOALS) assert.ok(LANG.en.simple['c_' + g.id] && LANG.en.simple['c_' + g.id + 'B'], g.id)
})

test('every single switch and speed-up finding has plain words', () => {
  const LANG = { en: {} }
  new Function('LANG', read('js/lang/simple-en.js'))(LANG)
  const AO = require('../lib/auto-opti/catalog')
  for (const [id, e] of Object.entries(AO.CATALOG)) if (!id.startsWith('expert-')) assert.ok(LANG.en.simple['f_' + id], 'finding ' + id)
  // switches Simple mode can list in a "what will change" question
  for (const page of ['sm-cpu', 'sm-gpu', 'sm-power', 'sm-net']) {
    const items = catalogs[page].ITEMS
    assert.ok(items.length, page)
    for (const i of items) {
      if (i.lane === 'retired' || i.lane === 'tradeoffs' || /^dns-|^flush-dns|^winsock|^disable-ipv6/.test(i.id)) continue
      assert.ok(LANG.en.simple['n_' + i.id], page + ' ' + i.id)
    }
  }
  for (const id of FIVEM_IDS) assert.ok(LANG.en.simple['n_' + id], id)
})

test('every Make my PC faster change reads as plain words in Go back in time', () => {
  const LANG = { en: {} }
  new Function('LANG', read('js/lang/simple-en.js'))(LANG)
  for (const m of read('lib/auto-opti/catalog.js').matchAll(/\bC\('([a-z-]+)'/g)) assert.ok(LANG.en.simple['n_auto-opti:' + m[1]], m[1])
})
