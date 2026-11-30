'use strict'
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const C = require('../lib/fixes/check')
const F = require('../lib/fixes/catalog')

// shape and values as read on a real Windows 11 PC (2026-11-30, not elevated)
const on = { run: true, start: 'Automatic' }, manual = { run: false, start: 'Manual' }, off = { run: false, start: 'Disabled' }
const healthy = () => ({
  svc: { Wlansvc: on, bthserv: { run: true, start: 'Manual' }, LGHUBUpdaterService: null, AudioSrv: on, AudioEndpointBuilder: on, Spooler: on, WSearch: on, wuauserv: manual, BITS: manual, cryptSvc: on },
  net: [{ wifi: true, status: 'Up' }, { wifi: false, status: 'Disconnected' }], inet: true, bt: 7, phantom: 0, usb: { ac: 1, dc: 1 }, temp: true, store: true,
  defPolicy: null, defender: { rt: true, mode: 'Normal' }, spoolFiles: 0, vanguard: false, sehopOff: null, sehop: null, cfg: 'NOTSET', hvci: 1,
})
const state = (facts, id) => C.verdicts(facts)[id].state

test('a healthy PC needs nothing', () => {
  const v = C.verdicts(healthy())
  assert.deepEqual(Object.entries(v).filter(([, x]) => x.state === 'needed'), [])
  assert.equal(v['fix-audio'].state, 'fine'); assert.equal(v['fix-ms-store'].state, 'fine'); assert.equal(v['fix-print-spooler'].state, 'fine')
})

test('every fix in the catalog has a rule', () => {
  for (const f of F.FIXES) assert.ok(C.RULES[f.id], f.id)
  for (const id of Object.keys(C.RULES)) assert.ok(F.BY_ID[id], id)
})

test('what was not read is never called fine', () => {
  for (const [id, x] of Object.entries(C.verdicts(null))) assert.equal(x.state, 'unknown', id)
  for (const [id, x] of Object.entries(C.verdicts({}))) assert.equal(x.state, 'unknown', id)
  const f = healthy(); f.spoolFiles = null; assert.equal(state(f, 'fix-print-spooler'), 'unknown')
  const g = healthy(); g.store = null; assert.equal(state(g, 'fix-ms-store'), 'unknown')
  const h = healthy(); h.defender = null; assert.equal(state(h, 'fix-windows-defender'), 'unknown')
})

test('needed: only when the thing the fix writes is visibly off', () => {
  const cases = [
    ['fix-wifi', f => { f.svc.Wlansvc = { run: false, start: 'Manual' } }], ['fix-wifi', f => { f.net[0].status = 'Disabled' }],
    ['fix-bluetooth', f => { f.svc.bthserv = off; f.bt = 0 }], ['fix-lghub-restore', f => { f.svc.LGHUBUpdaterService = off }],
    ['fix-2502', f => { f.temp = false }], ['fix-ms-store', f => { f.svc.BITS = off }], ['fix-ms-store', f => { f.store = false }],
    ['fix-audio', f => { f.svc.AudioSrv = { run: false, start: 'Automatic' } }], ['fix-winsock', f => { f.inet = false }],
    ['fix-windows-defender', f => { f.defPolicy = 1 }], ['fix-windows-defender', f => { f.defender.rt = false }],
    ['fix-print-spooler', f => { f.spoolFiles = 3 }], ['fix-print-spooler', f => { f.svc.Spooler = off }], ['fix-search', f => { f.svc.WSearch = off }],
    ['fix-valorant-cfg', f => { f.vanguard = true; f.sehopOff = 1 }],
  ]
  for (const [id, change] of cases) { const f = healthy(); change(f); assert.equal(state(f, id), 'needed', id) }
})

test('choices people make on purpose, and unplugged devices, are reported but never called needed', () => {
  const f = healthy(); f.usb = { ac: 0, dc: 1 }; f.phantom = 11; f.vanguard = true; f.hvci = 0
  const v = C.verdicts(f)
  assert.deepEqual([v['fix-usb-ghosting'].state, v['fix-usb-ghosting'].why], ['unknown', 'usbOff'])
  assert.deepEqual([v['fix-phantom-hid'].state, v['fix-phantom-hid'].vars.n], ['unknown', 11])
  assert.equal(v['fix-valorant-hvci'].state, 'unknown')
  const g = healthy(); g.defender = { rt: false, mode: 'Passive' }; assert.equal(state(g, 'fix-windows-defender'), 'unknown')
  const h = healthy(); h.net = [{ wifi: false, status: 'Up' }]; assert.equal(C.verdicts(h)['fix-wifi'].why, 'noWifi')
  // a single adapter can arrive as an object instead of a list
  const i = healthy(); i.net = { wifi: true, status: 'Up' }; assert.equal(state(i, 'fix-wifi'), 'fine')
})

test('every reason has copy in both languages', () => {
  const load = l => { global.LANG = { en: { fixDescs: {} }, fi: { fixDescs: {} } }; const f = require.resolve('../js/lang/fixes-' + l + '.js'); delete require.cache[f]; require(f); return global.LANG[l].fixes2 }
  const en = load('en'), fi = load('fi')
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'fixes', 'check.js'), 'utf8')
  const keys = [...new Set([...src.matchAll(/(?:needed|fine|unknown)\('([A-Za-z]+)'/g)].map(m => m[1]).concat([...src.matchAll(/\? fine\('([A-Za-z]+)'\)|\: fine\('([A-Za-z]+)'\)/g)].map(m => m[1] || m[2])))]
  assert.ok(keys.length > 25, String(keys.length))
  for (const k of keys) assert.ok(en['chk_' + k] && fi['chk_' + k], k)
})

test('the probe changes nothing and avoids PowerShell alias names', () => {
  const s = C.buildScript()
  assert.ok(!/\b(Set|Remove|Start|Stop|Restart|New|Enable|Disable)-(Service|Item|ItemProperty|NetAdapter|PnpDevice|MpPreference|ProcessMitigation)\b/.test(s))
  assert.ok(!/function (rv|sc|rm|ri|si|gp|gi)\(/.test(s))
  for (const p of F.PHANTOM_PATTERNS) assert.ok(s.includes(p))
})

test('parser: the last marked line, or nothing', () => {
  assert.deepEqual(C.parse('noise\n' + C.MARK + '{"temp":true}\r\n'), { temp: true })
  assert.equal(C.parse(C.MARK + '{broken'), null); assert.equal(C.parse(''), null)
})

test('suggestions: needed first, hints only while the check cannot tell, fine never', () => {
  const f = healthy(); f.svc.WSearch = off; f.usb = { ac: 0, dc: 0 }; f.vanguard = true; f.hvci = 0
  const v = C.verdicts(f)
  const r = F.recommend({ gpu: 'NVIDIA', isWifi: true, usbTweakApplied: true, games: ['valorant'] }, v)
  assert.deepEqual(r[0], { id: 'fix-search', why: null })
  const ids = r.map(x => x.id)
  assert.ok(ids.includes('fix-usb-ghosting') && ids.includes('fix-nvidia-cp') && ids.includes('fix-valorant-hvci'))
  assert.ok(!ids.includes('fix-wifi'), 'the check found Wi-Fi fine')
  assert.ok(!ids.includes('fix-phantom-hid'), 'the check found no leftovers')
  assert.ok(!ids.includes('fix-valorant-cfg'))
})

test('one probe at a time, remembered for a minute, forgotten after a fix', async () => {
  let runs = 0, clock = 1000
  const svc = C.create({ now: () => clock, runPS: async () => { runs++; return { ok: true, out: C.MARK + JSON.stringify(healthy()) } } })
  const [a, b] = await Promise.all([svc.check(), svc.check()])
  assert.equal(runs, 1); assert.equal(a.ok, true); assert.equal(b, a)
  await svc.check(); assert.equal(runs, 1)
  svc.invalidate(); await svc.check(); assert.equal(runs, 2)
  clock += 61000; await svc.check(); assert.equal(runs, 3)
  const bad = C.create({ runPS: async () => ({ ok: false, out: '' }) })
  const r = await bad.check()
  assert.equal(r.ok, false); assert.equal(r.verdicts['fix-audio'].state, 'unknown'); assert.equal(bad.cached(), null)
})
