const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs'), path = require('path'), vm = require('vm')
const P = require('../js/latency/pure')
const drivers = require('../lib/latency/drivers')
const F = require('../lib/latency/findings')
const session = require('../lib/latency/session')
const sampler = require('../lib/latency/sampler')
const driverfile = require('../lib/latency/driverfile')
const { line } = require('../tools/ui-preview/latency-fixture')

const root = path.join(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')
const LANG = vm.runInNewContext(['var LANG = { en: {}, fi: {} }', read('js/lang/latency-en.js'), read('js/lang/latency-fi.js'), ';LANG'].join('\n'))
const en = LANG.en.latency2, fi = LANG.fi.latency2
const T = (k, v) => { assert.ok(k in en, 'missing string ' + k); const s = en[k]; return v ? s.replace(/\{(\w+)\}/g, (m, n) => (n in v ? v[n] : m)) : s }
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
require('../js/latency/views')
const V = globalThis.JylliLatencyViews
const x = { T, esc, P, D: drivers, F, valid: P.validFile, minCompare: session.MIN_COMPARE_SECONDS }
const report = flavour => session.summarize(Array.from({ length: 180 }, (_, k) => sampler.parseLine(line(k, 1000 + k * 1000, flavour))), { hz: 144 })

test('durations read in the right unit, with the comma in Finnish, and unread is a dash', () => {
  assert.strictEqual(P.durText(0.4), '<1 µs'); assert.strictEqual(P.durText(812.4), '812 µs'); assert.strictEqual(P.durText(999.7), '1.00 ms')
  assert.strictEqual(P.durText(2068), '2.07 ms'); assert.strictEqual(P.durText(12400), '12.4 ms'); assert.strictEqual(P.durText(2068, 'fi'), '2,07 ms')
  assert.strictEqual(P.durText(null), '–'); assert.strictEqual(P.pctText(null), '–'); assert.strictEqual(P.pctText(0.02), '<0.1 %'); assert.strictEqual(P.pctText(0), '0.0 %')
})
test('scale, clock, age and progress', () => {
  assert.strictEqual(P.logPos(5), 0); assert.strictEqual(P.logPos(P.LOG_MAX), 1); assert.ok(P.logPos(500) > 0.45 && P.logPos(500) < 0.55); assert.strictEqual(P.logPos(1e9), 1)
  assert.strictEqual(P.clock(7), '0:07'); assert.strictEqual(P.clock(750), '12:30'); assert.strictEqual(P.clock(3600), '1:00:00')
  assert.deepStrictEqual(P.ago(500), { k: 'now', n: 0 }); assert.deepStrictEqual(P.ago(12000), { k: 's', n: 12 }); assert.deepStrictEqual(P.ago(150000), { k: 'min', n: 3 })
  assert.strictEqual(P.progress({ startedAt: 0, minutes: 2 }, 60000).pct, 50); assert.strictEqual(P.progress({ startedAt: 0, minutes: null }, 60000).pct, null)
  assert.strictEqual(P.framePct(3472, 6.944).toFixed(0), '50')
})
test('leaderboard: worst first, graded by its own kind, and held in place while pointed at', () => {
  const rows = P.culprits(report('spiky'))
  assert.strictEqual(rows[0].file, 'nvlddmkm.sys'); assert.strictEqual(rows[0].grade, 'bad'); assert.ok(rows.every((r, i) => !i || rows[i - 1].peakUs >= r.peakUs))
  assert.ok(rows.every(r => r.bar >= 0 && r.bar <= 100))
  assert.deepStrictEqual(P.holdOrder([{ file: 'c' }, { file: 'a' }, { file: 'new' }, { file: 'b' }], ['a', 'b', 'c']).map(r => r.file), ['a', 'b', 'c', 'new'])
  assert.deepStrictEqual(P.culprits(null), [])
})
test('processors, histogram and recent stalls', () => {
  const r = report('spiky'), cells = P.coreCells(r)
  assert.strictEqual(cells.length, 16); assert.strictEqual(P.busiestCore(r).n, 0)
  const h = P.histogram(r, 'fi'); assert.strictEqual(h.length, 8); assert.ok(h.every(b => b.dpcH >= 0 && b.dpcH <= 100)); assert.strictEqual(h[4].label, '0,5–1 ms')
  assert.strictEqual(P.histogram(report('counters')), null)
  const recent = P.recentSpikes(r, 5); assert.ok(recent.every((s, i) => !i || recent[i - 1].t >= s.t))
})

test('English and Finnish have the same keys and the same placeholders, and nothing is blank', () => {
  assert.deepStrictEqual(Object.keys(fi).sort(), Object.keys(en).sort())
  const vars = s => (s.match(/\{\w+\}/g) || []).sort().join()
  for (const k of Object.keys(en)) { assert.ok(en[k] && fi[k], k); assert.strictEqual(vars(fi[k]), vars(en[k]), k) }
})
test('every driver, kind, finding, verdict, reason and duration has its strings', () => {
  for (const id of drivers.ids()) for (const p of ['dn_', 'dw_', 'dh_']) assert.ok(en[p + id], p + id)
  for (const k of drivers.kinds()) assert.ok(en['dk_' + k], k)
  for (const tab of Object.keys(drivers.TAB_PAGE)) assert.ok(en['tab_' + tab], tab)
  const ids = ['dpc-warn', 'dpc-once', 'dpc-bad', 'isr-warn', 'isr-once', 'isr-bad', 'frame-stall', 'repeat', 'core-load', 'core-hog', 'timer-raised', 'counters', 'lost']
  const src = read('lib/latency/findings.js')
  for (const m of src.matchAll(/add\('([a-z-]+)'/g)) assert.ok(ids.includes(m[1]), 'untested finding ' + m[1])
  for (const id of ids) for (const p of ['fT_', 'fS_']) assert.ok(en[p + id.replace(/-/g, '_')], p + id)
  for (const v of ['calm', 'warn', 'bad', 'counters', 'share']) assert.ok(en['vT_' + v] && en['vS_' + v], v)
  for (const r of sampler.REASONS) assert.ok(en['why_' + r.replace(/-/g, '_')], r)
  for (const m of P.DURATIONS) assert.ok(m == null ? en.durOpen : en.durMin)
  for (const k of ['interrupted', 'app_closed', 'game_ended', 'game_changed', 'premium_ended']) assert.ok(en['end_' + k], k)
})
test('every literal string key the page asks for exists', () => {
  const code = ['page.js', 'views.js', 'seismo.js'].map(f => read('js/latency/' + f)).join('\n')
  const keys = [...code.matchAll(/\bT\('([A-Za-z0-9_]+)'(?=[,)])/g)].map(m => m[1])
  assert.ok(keys.length > 80)
  for (const k of new Set(keys)) assert.ok(k in en, 'missing ' + k)
})

test('views: every state renders with real strings, escapes names, and never shows an unfilled placeholder', () => {
  const html = []
  for (const flavour of ['spiky', 'calm', 'counters', 'limit']) {
    const r = report(flavour)
    const h = V.headline(x, { report: r })
    html.push(h.title, h.lead, V.stats(x, r), V.findings(x, r.findings), V.cores(x, r), V.spikes(x, r, r.endedAt), V.histogram(x, r), V.timer(x, { timer: null }, r, false),
      P.culprits(r).map(row => V.culpritButton(x, row)).join(''))
  }
  const r = report('spiky')
  const s = { id: 'lat-1', startedAt: 1000, tag: { type: 'game', game: '<img src=x>', gameId: 'g' }, reason: 'game-ended', report: r, timeline: [] }
  const list = [{ id: 'lat-1', startedAt: 1000, seconds: 60, traced: 60, tag: s.tag, tone: 'ok', maxDpcUs: 10, maxIsrUs: 5, spikesPerMin: 0, driver: 'ndis.sys' }, { id: 'lat-2', startedAt: 2000, seconds: 60, traced: 0, tag: { type: 'manual' }, tone: 'idle', maxDpcUs: null, maxIsrUs: null, spikesPerMin: null, driver: '' }]
  html.push(V.detail(x, s, true), V.sessionList(x, list), V.sessionList(x, []), V.sessionList(x, null), V.recorder(x, { duration: null, capture: null, auto: true }), V.comparePicker(x, list, 'lat-1'),
    V.driverSheet(x, 'nvlddmkm.sys', P.culprits(r)[0], r), V.driverSheet(x, '', null, r), V.driverFacts(x, { ok: true, info: { company: 'A<b>', description: '', version: '', date: '', path: '' } }), V.driverFacts(x, { ok: false }), V.driverFacts(x, { ok: true, info: { missing: true } }),
    V.timer(x, { timer: { busy: true } }, r, false), V.timer(x, { timer: { error: 'unreadable' } }, r, true), V.timer(x, { timer: { requests: [], at: 1 } }, r, false), V.timer(x, { timer: { requests: [{ exe: '<x>.exe', path: 'p', periodMs: 1, processes: 2 }], at: 1 } }, r, false),
    V.headline(x, { fatal: 'blocked' }).lead, V.headline(x, {}).title)
  const meta = { id: 'a', startedAt: 1, seconds: 60, tag: { type: 'manual' } }
  for (const [a, b] of [[r, report('calm')], [report('calm'), r], [r, report('counters')]]) html.push(V.compare(x, { before: meta, after: meta, result: session.compare({ startedAt: 1, tag: {}, report: a }, { startedAt: 2, tag: { gameId: 'z' }, report: b }) }))
  const all = html.join('\n')
  assert.ok(!/<img src=x>|A<b>|<x>\.exe/.test(all), 'names are escaped')
  assert.ok(!/\{[a-z]+\}/i.test(all), 'unfilled placeholder: ' + (all.match(/.{40}\{[a-z]+\}.{10}/i) || [''])[0])
  assert.ok(!/undefined|NaN|\[object/.test(all), (all.match(/.{60}(undefined|NaN|\[object).{20}/) || [''])[0])
})

test('the page checks file names exactly as the engine does', () => {
  for (const n of ['nvlddmkm.sys', 'ntoskrnl.exe', 'hal.dll', 'a..sys', 'a b.sys', "a'.sys", 'x.txt', '', '..\\a.sys']) assert.strictEqual(P.validFile(n), driverfile.valid(n), n)
})

test('wiring: the page, its files and the IPC bridge agree, and the old tab is gone', () => {
  const html = read('index.html'), main = read('main.js'), preload = read('preload.js')
  const order = ['lib/latency/drivers.js', 'lib/latency/findings.js', 'lib/latency/session.js', 'js/latency/pure.js', 'js/latency/seismo.js', 'js/latency/views.js', 'js/latency/page.js'].map(f => html.indexOf(`<script src="${f}">`))
  assert.ok(order.every((v, i) => v > 0 && (!i || v > order[i - 1])), 'scripts load in dependency order')
  for (const f of ['css/latency.css', 'js/lang/latency-en.js', 'js/lang/latency-fi.js']) assert.ok(html.includes(f), f)
  assert.ok(read('js/shell.js').includes('latency: c => JylliLatencyPage.mount(c)'))
  const channels = [...preload.matchAll(/invoke\('(latency2-[a-z-]+)'/g)].map(m => m[1])
  assert.ok(channels.length >= 14)
  for (const c of channels) assert.ok(main.includes(`latHandle('${c}'`) || main.includes(`ipcMain.handle('${c}'`), c)
  const bridge = new Set([...preload.matchAll(/^\s+(latency2\w+|onLatency2\w+):/gm)].map(m => m[1]))
  const page = read('js/latency/page.js')
  for (const m of page.matchAll(/bridge\.(\w*[lL]atency2\w+)/g)) assert.ok(bridge.has(m[1]), m[1])
  assert.ok(!/get-latency-sample|pollLatency|buildLatencyMonitor|j-lat-/.test(html + main + preload + read('css/ui.css')))
})

test('wiring: games start and end recordings, a left-behind trace is removed at start, and quitting stops the sampler', () => {
  const main = read('main.js')
  assert.match(main, /latencySvc\(\)\.gameStarted\(latGame\(exe\)\)/); assert.match(main, /_latency\.gameEnded\(\)/)
  assert.match(main, /step\(\(\) => latencySvc\(\)\.recover\(\)\)/); assert.match(main, /_latency && _latency\.shutdown\(\)/)
  assert.match(main, /_latency\.shutdown\('premium-ended'\)/)
})
