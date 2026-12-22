'use strict'
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')

const root = path.join(__dirname, '..')
const LANG = { en: {}, fi: {} }
for (const f of ['fivem-en.js', 'fivem-fi.js']) vm.runInNewContext(fs.readFileSync(path.join(root, 'js', 'lang', f), 'utf8'), { LANG })
const EN = LANG.en.fivem2, FI = LANG.fi.fivem2

const Cat = require('../lib/fivem/catalog')
const Ready = require('../lib/fivem/readiness')
const Verdict = require('../lib/fivem/route-verdict')
const Sig = require('../lib/fivem/signatures')
const Mods = require('../lib/fivem/mods')
const Attr = require('../lib/fivem/attribution')
const Gfx = require('../lib/fivem/graphics')
const Ini = require('../lib/fivem/ini')
const Radar = require('../js/fivem/radar')
const Pure = require('../js/fivem/pure')
const Strip = require('../js/fivem/run-strip')
const Cfg = require('../lib/fivem/cfg')
const FILES = fs.readdirSync(path.join(root, 'js', 'fivem')).filter(f => f.endsWith('.js'))

const ph = s => (String(s).match(/\{\w+\}/g) || []).sort().join(',')

test('lang: EN and FI have the same keys and the same placeholders', () => {
  assert.deepEqual(Object.keys(EN).sort(), Object.keys(FI).sort())
  for (const k of Object.keys(EN)) assert.equal(ph(EN[k]), ph(FI[k]), k)
})
test('lang: Finnish is actually translated (almost nothing identical to English)', () => {
  const same = Object.keys(EN).filter(k => EN[k] === FI[k] && /\s/.test(EN[k]))
  assert.ok(same.length < 8, same.join(', '))
})
test('lang: no empty strings', () => { for (const k of Object.keys(EN)) { assert.ok(EN[k].trim(), 'en ' + k); assert.ok(FI[k].trim(), 'fi ' + k) } })

test('lang: every literal T() key used by the page and the views exists', () => {
  const used = new Set()
  for (const f of FILES) for (const m of fs.readFileSync(path.join(root, 'js', 'fivem', f), 'utf8').matchAll(/\bT\('([^']+)'/g)) used.add(m[1])
  const prefixes = [...used].filter(k => /_$/.test(k))
  const missing = [...used].filter(k => !/_$/.test(k) && !(k in EN))
  assert.deepEqual(missing, [])
  assert.ok(prefixes.length > 10)
})
test('lang: dynamic keys have copy for every id they can be built from', () => {
  const need = []
  for (const id of Cat.IDS) { need.push('n_' + id, 'd_' + id); if (Cat.get(id).risk === 'confirm') need.push('r_' + id, 'cf_' + id + '_t') }
  for (const r of Ready.RULES) if (r.id !== 'route') { need.push('t_' + r.id, 'w_' + r.id); if (r.action) need.push('a_' + r.id) }
  for (const v of Verdict.VERDICTS) need.push('v_' + v, 'vd_' + v)
  for (const s of Sig.IDS) need.push('sig_' + s, 'sigf_' + s)
  for (const m of Mods.IDS) need.push('mod_' + m)
  for (const c of [...Attr.CAUSES, 'unknown']) need.push('cause_' + c)
  for (const d of Gfx.DEFS) { need.push('g_' + d.key); for (const o of d.opts) if (/^[a-z]/i.test(o[1])) need.push('o_' + o[1]) }
  for (const g of Gfx.GROUPS) need.push('gg_' + g)
  for (const k of Object.keys(Ini.KNOWN)) need.push('kd_' + k)
  for (const l of Cat.LEGACY) need.push('ln_' + l)
  for (const v of ['icmp', 'tcp']) need.push('via_' + v)
  for (const s of ['home', 'isp', 'transit', 'server']) need.push('seg_' + s)
  for (const v of Pure.VIEWS) need.push('seg_' + v)
  for (const v of ['overview', 'performance', 'graphics', 'connection', 'mods', 'repair']) need.push('go_' + v)
  for (const h of ['notInstalled', 'running', 'crashed', 'rejected', 'limit_cpu', 'limit_gpu', 'limit_held', 'limit_even', 'fpsOnly', 'noFrames', 'noData']) need.push('hl_' + h, 'hlb_' + h)
  for (const s of ['crashed', 'rejected', 'gpuRemoved', 'oom', 'packFile', 'gfxIgnored', 'vram', 'lowerCpu', 'lowerGpu', 'priority', 'addServer']) need.push('st_' + s + 'T', 'st_' + s + 'B')
  for (const p of ['start', 'menu', 'connect', 'download', 'load', 'play']) need.push('ph_' + p)
  for (const e of Object.keys(Strip.END_TONE)) need.push('end_' + e)
  for (const k of ['pack', 'asi', 'enb', 'reshade', 'hook', 'dll']) need.push('kind_' + k)
  for (const a of Mods.AREAS) need.push('area_' + a, 'areaB_' + a)
  for (const k of Cfg.KEYS) need.push('c_' + k, 'cd_' + k)
  for (const s of ['yours', 'net', 'server']) need.push('side_' + s, 'sideB_' + s)
  for (const l of ['cpu', 'gpu', 'held', 'even']) need.push('lim_' + l)
  for (const e of ['game-running', 'exists', 'no-file', 'locked', 'move-failed', 'bad-name', 'not-installed']) need.push('merr_' + e)
  for (const e of ['cpu', 'gpu']) need.push('pre_' + e, 'preSuggest_' + e)
  for (const e of ['bad-input', 'bad-code', 'unresolved', 'too-many', 'network']) need.push('addErr_' + e)
  for (const e of ['x', 'game-running', 'no-file', 'corrupt', 'verify-failed', 'write-failed']) need.push('werr_' + e)
  for (const e of ['x', 'admin-required', 'not-installed', 'reg-failed', 'ps-failed', 'no-exe', 'bad-path', 'defender-refused', 'unknown', 'failed']) need.push('aerr_' + e)
  for (const e of ['x', 'dns', 'unknown', 'spawn-failed', 'bad-ip']) need.push('traceFail_' + e)
  for (const e of ['now', 'min', 'hour', 'day']) need.push('ago_' + e)
  for (const e of ['spike', 'loss', 'down']) need.push('net_' + e)
  for (const e of ['all', 'error', 'warn']) need.push('lf_' + e)
  for (const e of ['balanced', 'quality']) need.push('pre_' + e)
  for (const e of ['browser', 'subprocess', 'private', 'nui']) need.push('cf_' + e)
  for (const e of ['dur', 'avg', 'low1', 'hitches']) need.push('ss_' + e)
  for (const e of ['icmp', 'tcp', 'jitter', 'loss', 'hops', 'mtu']) need.push('st_' + e)
  for (const e of ['addr', 'seg', 'avg', 'jitter', 'loss']) need.push('th_' + e)
  for (const e of ['notInstalled', 'noGfx', 'corruptGfx']) need.push('e_' + e + 'T', 'e_' + e + 'B')
  assert.deepEqual(need.filter(k => !(k in EN)), [])
  assert.deepEqual(need.filter(k => !(k in FI)), [])
})
test('lang: every verdict lead only uses placeholders the page fills', () => {
  const given = new Set(['ip', 'ttl', 'loss', 'endLoss', 'jitter', 'avg', 'p95', 'via', 'n', 'need'])
  for (const v of Verdict.VERDICTS) for (const p of (EN['vd_' + v].match(/\{(\w+)\}/g) || [])) assert.ok(given.has(p.slice(1, -1)), v + ' ' + p)
})

// ── pure helpers ──────────────────────────────────────────────────────────────────
test('page: every verdict has a tone and the stat row never invents numbers', () => {
  for (const v of Verdict.VERDICTS) assert.ok(v in Pure.TONE, v)
  assert.equal(Pure.TONE.clean, 'ok'); assert.equal(Pure.TONE['loss-isp'], 'danger')
  assert.deepEqual(Pure.statRow(null, null), { icmp: null, tcp: null, jitter: null, loss: null, hops: 0, mtu: null })
  assert.equal(Pure.players(null, 64), null); assert.equal(Pure.players(12, 64), '12 / 64')
  assert.equal(Pure.age(10 * 1000).k, 'now'); assert.equal(Pure.age(3 * 3600000).k, 'hour')
})
test('pure: paths break on missing samples and stay inside the box', () => {
  const d = Pure.pathOf([10, null, 20, 30], 100, 50, 0, 40)
  assert.equal((d.match(/M/g) || []).length, 2)
  assert.ok(!/NaN/.test(d))
  assert.equal(Pure.pathOf([1], 100, 50, 0, 1), '')
  assert.ok(/M0\.0 0\.0/.test(Pure.pathOf([100], 10, 10, 0, 100).replace('', '')) || Pure.pathOf([100, 100], 10, 10, 0, 100).startsWith('M0.0 0.0'))
  assert.equal(Pure.secs(125), '2:05')
  assert.deepEqual(Pure.causeCounts([{ primary: 'thermal' }, { primary: 'thermal' }, { primary: 'unknown' }]), { thermal: 2, unknown: 1 })
})
test('radar: layout spans the width in order, segments are contiguous, tones follow the verdict rules', () => {
  const pos = Radar.layout(6, 800, 250)
  assert.equal(pos.length, 6); assert.ok(pos[0].x < pos[5].x && pos.every(p => p.x >= 0 && p.x <= 800 && p.y > 0 && p.y < 250))
  assert.deepEqual(Radar.spans([{ seg: 'home' }, { seg: 'home' }, { seg: 'isp' }, { seg: 'server' }]), [{ seg: 'home', from: 0, to: 1 }, { seg: 'isp', from: 2, to: 2 }, { seg: 'server', from: 3, to: 3 }])
  const lossy = { ttl: 2, hidden: false, stats: { n: 50, got: 40, lossPct: 20, jitter: 1 } }
  assert.equal(Radar.toneOf(lossy, { id: 'loss-isp', ttl: 2 }), 'danger')
  assert.equal(Radar.toneOf(lossy, { id: 'clean' }), 'limited')                 // rate limiting is not drawn as a fault
  assert.equal(Radar.toneOf({ ttl: 3, hidden: true, stats: { n: 5, got: 0 } }, null), 'hidden')
  assert.equal(Radar.dieChance(lossy, { id: 'clean' }), 0)
  assert.ok(Radar.dieChance(lossy, { id: 'loss-isp', ttl: 2 }) > 0)
  assert.ok(Radar.travel(0) < Radar.travel(100) && Radar.travel(1e6) <= 2.6)
})

// ── source hygiene (same rules tools/check-ui.js enforces for the other rebuilt tabs) ─────
test('source: no hex colours or colour inline styles in the FiveM page code', () => {
  for (const f of FILES) {
    const s = fs.readFileSync(path.join(root, 'js', 'fivem', f), 'utf8')
    assert.ok(!/#[0-9a-f]{3,8}\b/i.test(s.replace(/&#39;/g, '')), f + ' hex colour')
    assert.ok(!/style="[^"]*(color|background)/i.test(s), f + ' inline colour')
  }
})
test('css: tokens only, no hex, no tiny text, line-clamp untouched', () => {
  const css = fs.readFileSync(path.join(root, 'css', 'fivem.css'), 'utf8')
  assert.ok(!/#[0-9a-f]{3,8}\b/i.test(css), 'hex colour in css')
  for (const m of css.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) assert.ok(Number(m[1]) >= 11, 'font-size ' + m[1])
  assert.ok(!/line-clamp/.test(css))
})

// ── trace lifecycle, change rows, report ──────────────────────────────────────────
test('radar: frames run only while a running trace is on screen and motion is allowed', () => {
  assert.equal(Radar.shouldAnimate({ active: true, still: false }), true)
  for (const s of [{ active: false, still: false }, { active: true, still: true }, null]) assert.equal(Radar.shouldAnimate(s), false)
})
test('views: a change row only claims and offers what is true', () => {
  const t = (o, extra) => Pure.tweakView({ id: 'priority', admin: true, applied: false, coverage: { set: 0, of: 2 }, blocked: null, ...o }, { admin: true, undoable: {}, ...extra })
  assert.deepEqual(t({}), { state: 'off', canApply: true, canUndo: false, needsAdmin: false })
  assert.deepEqual(t({ applied: true }), { state: 'outside', canApply: false, canUndo: false, needsAdmin: false })
  assert.equal(t({ applied: true }, { undoable: { priority: true } }).state, 'applied')
  assert.equal(t({ coverage: { set: 1, of: 2 } }).state, 'partial')
  assert.equal(t({ blocked: 'no-exe', applied: null }).canApply, false)
  assert.equal(t({ applied: null, coverage: null }).state, 'unknown')
  assert.equal(t({}, { admin: false }).needsAdmin, true)
  assert.equal(Pure.applyErrorKey('reg-failed'), 'aerr_reg-failed'); assert.equal(Pure.applyErrorKey('TypeError: x'), 'aerr_x'); assert.equal(Pure.undoErrorKey('nothing'), 'uerr_nothing')
  assert.equal(Pure.signedPct(4.5), '+4.5%'); assert.equal(Pure.signedPct(-3), '-3%'); assert.equal(Pure.signedPct(0), '0%')
})
test('report: carries the measured numbers and a dash for everything that was not measured', () => {
  const T = (k, v) => String(EN[k]).replace(/\{(\w+)\}/g, (m, n) => (v && v[n] !== undefined ? v[n] : m))
  const state = Verdict.create()
  for (let i = 0; i < 8; i++) Verdict.ingest(state, { d: 3, h: [[1, '192.168.1.1', 1], [2, null, null], [3, '203.0.113.9', 24]], tcp: null })
  const text = Pure.reportText({ server: { name: 'Cool RP', host: '203.0.113.9', port: 30120 }, ip: '203.0.113.9', analysis: Verdict.analyze(state), mtu: null, when: 'today' }, T)
  assert.ok(text.includes('Cool RP') && text.includes('203.0.113.9:30120') && text.includes('8 rounds') && text.includes(EN.v_clean))
  assert.ok(text.includes('TCP connect - ms') && text.includes('MTU -'), 'unmeasured values are dashes')
  assert.ok(text.includes(['2', EN.hiddenHop, EN.seg_home, '-', '-', '-'].join('\t')), 'a silent hop shows no invented loss')
  assert.ok(!/\{\w+\}|NaN|undefined|null/.test(text), text)
})
test('lang: the apply and undo errors and the impact verdicts have copy in both languages', () => {
  const need = [...['not-verified', 'x'].map(e => 'aerr_' + e), 'uerr_nothing', 'uerr_x', 'imp_better', 'imp_same', 'imp_worse', 'applied', 'setOutside', 'partial', 'needsGame', 'unknownState']
  assert.deepEqual(need.filter(k => !(k in EN) || !(k in FI)), [])
})

test('every view file is loaded by index.html, after the pure helpers and the engine modules it reads', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
  const at = src => html.indexOf(`<script src="${src}"></script>`)
  for (const f of FILES) assert.ok(at('js/fivem/' + f) > 0, f + ' is not loaded')
  for (const f of FILES) if (f !== 'pure.js') assert.ok(at('js/fivem/pure.js') < at('js/fivem/' + f), 'pure.js must come before ' + f)
  for (const f of ['ini.js', 'graphics.js', 'cfg.js']) assert.ok(at('lib/fivem/' + f) > 0 && at('lib/fivem/' + f) < at('js/fivem/page.js'), f)
})
test('pure: durations read the same in both languages', () => {
  assert.deepEqual([Pure.dur(400), Pure.dur(12000), Pure.dur(78000), Pure.dur(120000), Pure.dur(3840000)], ['0 s', '12 s', '1 min 18 s', '2 min', '1 h 4 min'])
})
test('run strip: only what was recorded is drawn, and the ending is never guessed', () => {
  const run = { joined: true, rejected: null, ending: { kind: 'no-crash' }, phases: [{ id: 'start', from: 0, to: 60000 }, { id: 'connect', from: 60000, to: 61000 }, { id: 'play', from: 61000, to: 161000 }] }
  const bare = Strip.model(run, null)
  assert.equal(bare.trace, null); assert.equal(bare.play.ms, 100000); assert.equal(bare.end, 'no-crash')
  assert.deepEqual(bare.getting.map(g => g.id), ['start', 'connect'])
  const rec = Strip.model(run, { offsetMs: 71000, bins: [60, null, 80], hitches: [{ startSec: 1, endSec: 1, primary: 'thermal', worstMs: 90 }, { startSec: 500, endSec: 500, primary: 'unknown', worstMs: 90 }] })
  assert.equal(rec.trace.points.length, 3); assert.equal(rec.trace.points[0].x, 0.1); assert.equal(rec.trace.hitches.length, 1, 'a hitch outside the play window is not drawn')
  assert.equal((Strip.tracePath(rec.trace).match(/M/g) || []).length, 2)
  assert.equal(Strip.model(run, { offsetMs: 900000, bins: [60, 61], hitches: [] }).trace, null, 'a recording of another time draws nothing')
  assert.equal(Strip.model({ ...run, ending: { kind: 'unknown' } }, null).end, 'unknown')
  assert.equal(Strip.model({ ...run, joined: false, rejected: { reason: 'x' } }, null).end, 'rejected')
  assert.equal(Strip.model(null, null), null)
  const html = Strip.html(bare, { T: k => EN[k], esc: String, dur: Pure.dur, causeTone: Pure.CAUSE_TONE })
  assert.ok(html.includes(EN.notRecorded) && html.includes(EN['end_no-crash']) && !/undefined|NaN|style=/.test(html))
})
