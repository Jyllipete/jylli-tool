'use strict'
// Preview fixtures for FiveM: the REAL ini, graphics, readiness, route-verdict, attribution and signature code on a synthetic PC.
// --fv-state clean (default, processor-limited) | lossy (route loss at the ISP, graphics-card-limited) | home (jittery router, last run
// crashed) | partial (server refused, one setting set elsewhere, one blocked) | noinstall | first (no server saved yet) | fail (reads fail)
const Ini = require('../../lib/fivem/ini')
const Gfx = require('../../lib/fivem/graphics')
const Cat = require('../../lib/fivem/catalog')
const Ready = require('../../lib/fivem/readiness')
const Sig = require('../../lib/fivem/signatures')
const Attr = require('../../lib/fivem/attribution')
const Pace = require('../../lib/fivem/pacing')
const Coach = require('../../lib/fivem/coach')
const Hist = require('../../lib/fivem/history')
const Fit = require('../../lib/fivem/fit')
const Launch = require('../../lib/fivem/launches')
const Over = require('../../lib/fivem/overview')
const FovL = require('../../lib/fivem/fov/limits')

const INI = '[Game]\r\nIVPath=C:\\Games\\Grand Theft Auto V\r\nUpdateChannel=canary\r\nDisableNVSP=0\r\nEnableFullMemoryDump=0\r\nSavedBuildNumber=3258\r\nTelemetry=1\r\n'
const XML = ['TextureQuality 2', 'ShaderQuality 2', 'AnisotropicFiltering 16', 'ShadowQuality 3', 'Shadow_Distance 1.000000', 'Shadow_SoftShadows 2', 'UltraShadows_Enabled true', 'ReflectionQuality 3', 'SSAO 2',
  'LodScale 1.500000', 'PedLodBias 0.500000', 'VehicleLodBias 0.500000', 'GrassQuality 3', 'CityDensity 1.000000', 'ParticleQuality 2', 'WaterQuality 1', 'PostFX 3', 'DoF true', 'MotionBlurStrength 0.500000', 'Tessellation 2', 'MSAA 4', 'FXAA_Enabled false']
  .map(l => { const [k, v] = l.split(' '); return `    <${k} value="${v}" />` }).join('\n')
const GFX = `<?xml version="1.0"?>\n<Settings>\n  <graphics>\n${XML}\n  </graphics>\n</Settings>\n`

const SERVERS = [
  { id: 'a1b2c3d4', host: '203.0.113.9', port: 30120, name: 'Los Santos Stories RP', code: 'ls1234' },
  { id: 'e5f6a7b8', host: 'play.example-rp.net', port: 30120, name: 'Vinewood Roleplay', code: null },
]
const live = { a1b2c3d4: { players: 148, max: 256, httpMs: 41 }, e5f6a7b8: { players: 32, max: 64, httpMs: 58 } }

const HOPS = [[1, '192.168.1.1', 1.1], [2, '81.2.69.1', 8.4], [3, null, null], [4, '62.4.5.6', 12.7], [5, '195.12.3.4', 17.2], [6, '80.1.2.3', 21.8], [7, '203.0.113.9', 24.5]]
let seed = 7
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
function round(state, i) {
  const lossy = state === 'lossy'
  const h = HOPS.map(([ttl, ip, base]) => {
    if (ip == null) return [ttl, null, null]
    const jit = ttl === 1 ? (state === 'home' ? 22 : 0.4) : 1.8
    const lost = lossy && ttl >= 5 && rnd() < 0.11
    return [ttl, ip, lost ? null : Math.round(Math.max(0.3, base + (state === 'home' && ttl === 1 ? 14 : 0) + (rnd() - 0.5) * 2 * jit + (lossy && ttl >= 5 ? 6 : 0)) * 10) / 10]
  })
  return { d: 7, h, tcp: lossy && rnd() < 0.1 ? null : Math.round((26 + rnd() * 3) * 10) / 10 }
}

function session(id, hitchy) {
  const n = 480, bins = [], gpu = [], cpu = [], temp = []
  for (let i = 0; i < n; i++) {
    const hit = hitchy && (i === 90 || i === 91 || i === 210 || i === 333)
    bins.push({ fps: hit ? 24 : 72 + Math.round(Math.sin(i / 20) * 6), maxMs: hit ? 210 : 19 + (i % 7), frames: hit ? 24 : 70 })
    gpu.push(hit && i < 100 ? 99 : 78 + Math.round(Math.sin(i / 15) * 8)); cpu.push(hit && i === 210 ? 96 : 42 + Math.round(Math.sin(i / 11) * 9)); temp.push(hit && i === 333 ? 91 : 71)
  }
  return { id, game: { id: 'fivem', name: 'FiveM' }, startedAt: Date.now() - 86400000, durationSec: n, bins, seconds: n, hist: [], edges: [],
    series: { 'gpu0.load': gpu, 'cpu.load': cpu, 'gpu0.temp.core': temp, 'ram.load': new Array(n).fill(61) }, summary: { avgFps: 71, low1Fps: 44, frames: n * 70 } }
}

const EXES = ['FiveM.exe', 'FiveM_b3258_GTAProcess.exe']
const row = (id, set, of, blocked) => { const coverage = blocked || set == null ? null : { set, of }; return { ...Cat.meta(id), applied: Cat.appliedOf(coverage), coverage, blocked: blocked || null } }
function changes(st) {
  if (st === 'noinstall') return { rows: Cat.IDS.map(id => row(id, null)), undoable: {} }
  if (st === 'partial') return { rows: [row('priority', 2, 3), row('io-priority', 0, 3), row('fso', null, null, 'no-exe'), row('gamebar', 1, 1), row('defender', 0, 1)], undoable: { priority: true, gfx: true } }
  return { rows: [row('priority', 2, 2), row('io-priority', 0, 2), row('fso', 2, 2), row('gamebar', 0, 1), row('defender', 0, 1)], undoable: { priority: true, fso: true, gfx: true } }
}

function report(ctx) {
  const st = ctx.fv || 'clean'
  const installed = st !== 'noinstall'
  const ini = installed ? Ini.read(INI) : null
  const g = Gfx.read(GFX)
  const vramMB = 6144
  const ch = changes(st)
  const iniv = ini ? Object.fromEntries(ini.known.map(k => [k.key, k.value])) : {}
  const mods = installed ? [{ file: 'ScriptHookV.dll', dir: 'C:\\Games\\Grand Theft Auto V', id: 'scripthookv', sev: 'high' }, { file: 'ReShade.ini', dir: 'C:\\Games\\Grand Theft Auto V', id: 'reshade', sev: 'low' }] : []
  const r = Ready.evaluate({ installed, gtaOk: installed, gtaPath: 'C:\\Games\\Grand Theft Auto V', running: false, settingsExists: installed, channel: iniv.UpdateChannel, fullDump: false,
    textureQuality: installed ? g.values.TextureQuality : null, textureLimit: installed ? Gfx.textureLimit(vramMB) : null, vramMB, mods, cacheMB: installed ? 3480 : null, route: null })
  return {
    v: 1, at: Date.now(), admin: true, running: false,
    loc: { installed, gtaOk: installed, gtaPath: 'C:\\Games\\Grand Theft Auto V', gtaSource: 'ini', iniExists: installed, settingsExists: installed, exes: installed ? EXES : [] },
    ini, gfx: installed ? { structure: g.structure, values: g.values, load: Gfx.load(g.values), vramMB, textureLimit: Gfx.textureLimit(vramMB), screen: { width: 2560, height: 1440, hz: 165 } } : null,
    tweaks: ch.rows, undoable: ch.undoable,
    cache: { mb: installed ? 3480 : 0, folders: installed ? [{ key: 'browser', mb: 410 }, { key: 'subprocess', mb: 96 }, { key: 'private', mb: 2210 }, { key: 'nui', mb: 764 }] : [] },
    mods, findings: r.findings, passed: r.passed, legacy: installed ? ['fivem-network', 'fivem-mmcss'] : [],
    cfg: installed ? { str_maxVehicleTextureRes: 1024, str_maxVehicleTextureResRgba: null, vid_budgetScale: 13 } : null,
  }
}

// ── the latest runs: synthetic logs through the real parser ──
const lg = (ms, text) => `[${String(ms).padStart(10)}] [b3258_GTAProce]             MainThrd/ ${text}`
function logText(st, agoMs) {
  const d = new Date(Date.now() - agoMs), p = n => String(n).padStart(2, '0')
  const stamp = `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} ${d.getFullYear()}`
  const head = [lg(100, `--- BEGIN LOGGING AT ${stamp} ---`), lg(14000, 'hello from "FiveM_b3258_GTAProcess.exe"'), lg(15000, 'Loaded graphics mod: C:\\x\\FiveM.app\\plugins/dxgi.dll'),
    lg(15100, 'Ignored graphics mod: C:\\Games\\GTA V\\d3d11.dll - these should go in plugins/ now!'), lg(52000, 'rage::gameSkeleton::RunInitFunctions: Done running INIT_CORE init functions!'),
    lg(96000, 'OnConnectionProgress: Requesting server variables...')]
  if (st === 'partial') return [...head, lg(97000, 'OnConnectionError: Connection rejected by server: You are not whitelisted on this server.')].join('\n')
  return [...head, lg(99000, 'OnConnectionProgress: Downloading content'), lg(100000, 'OnConnectionProgress: Verifying radio (12 of 168 - 30.00/228.40 MiB)'), lg(119000, 'OnConnectionProgress: Downloading completed'),
    lg(120000, 'Network connected, triggering initial game load'), lg(146000, 'rage::gameSkeleton::RunInitFunctions: Done running INIT_SESSION init functions!'),
    lg(150000, "SCRIPT ERROR: @rpemotes/client/Walk.lua:62: bad argument #1 to 'for iterator' (table expected, got nil)"), lg(151000, 'SCRIPT ERROR: No such export isInDangerZone in resource Infinity_Dangerzone'),
    lg(152000, 'failed loading resources:/autot/audioconfig/x_amp.dat in data file mounter 0000000141a20aa8.'), lg(153000, 'fivem://connect/cfx.re/join/ls1234'),
    lg(646000, 'ResourceCache::AddEntry: Saved cache:v1:abc to the index cache.')].join('\n')
}
const AGO = [3 * 3600000, 26 * 3600000, 50 * 3600000]
function runs(st) { return AGO.map((a, i) => ({ ...Launch.summarize(logText(i === 1 ? 'partial' : st, a)), file: `CitizenFX_log_${i + 1}.log`, mtime: Date.now() - a })) }
const busy = st => (st === 'lossy' ? { cpuBusyMs: 3.9, gpuBusyMs: 11.8, avgFps: 79, low1Fps: 51 } : { cpuBusyMs: 4.2, gpuBusyMs: 3.4, avgFps: 176, low1Fps: 44 })
const crashAt = run => [{ id: 'c1', at: run.startedAt + run.endMs - 4000, kb: 512, game: { state: 'Game Running', streamUsedMB: 2110, streamFreeMB: 64, virtualUsedMB: 900, virtualFreeMB: 700, memoryLoadPct: 71, ramFreeMB: 9200, pageFreeMB: 8100 } }]
function stripFor(st, run) {
  const s = session('s1', true), play = run.phases.find(p => p.id === 'play')
  if (!play) return null
  return { id: 's1', offsetMs: play.from + 4000, durationSec: s.durationSec, summary: busy(st), bins: s.bins.map(b => (b.fps > 0 ? b.fps : null)), hitches: Attr.analyze(s).hitches }
}
function overview(ctx) {
  const st = ctx.fv || 'clean'
  const sv = st === 'first' ? [] : SERVERS
  const base = { ok: true, at: Date.now(), installed: st !== 'noinstall', running: false, admin: true, servers: sv, active: sv[0] ? sv[0].id : null }
  if (st === 'noinstall') return { ...base, ...Over.build({ installed: false }), run: null, runs: [], codes: [], strip: null, enhanced: false }
  const all = runs(st), run = all[0]
  const crashes = st === 'home' ? crashAt(run) : []
  const end = Over.ending(run, crashes)
  const rows = [{ id: 's1', startedAt: run.startedAt + 150000, durationSec: 480, summary: busy(st), env: null }]
  const g = Gfx.read(GFX)
  const codes = st === 'first' ? [{ code: 'ls1234', at: run.startedAt, count: 2 }] : []
  const built = Over.build({ installed: true, running: false, sessions: rows, run, ending: end, gfx: { values: g.values, textureLimit: Gfx.textureLimit(6144) },
    lower: { cpu: Gfx.preset('cpu', g.values, 6144), gpu: Gfx.preset('gpu', g.values, 6144) }, tweaks: changes(st).rows, servers: sv, codes, crashes })
  const brief = r => ({ file: r.file, startedAt: r.startedAt, endMs: r.endMs, toPlayMs: r.toPlayMs, menuMs: r.menuMs, joined: r.joined, rejected: !!r.rejected, ending: Over.ending(r, crashes).kind, recorded: r === run })
  return { ...base, ...built, run: { ...run, ending: end }, runs: all.map(brief), total: 126, codes, strip: stripFor(st, run) }
}

const off = new Set()
function shelf(ctx) {
  const list = [['mods', 'CRX_Roads.rpf', 'pack', 3481], ['mods', 'NaturalSky.rpf', 'pack', 612], ['mods', 'QuietTraffic.rpf', 'pack', 8.4], ['plugins', 'd3d11.dll', 'enb', 1.4], ['plugins', 'dxgi.dll', 'reshade', 4.1], ['plugins', 'OldTrainer.asi', 'asi', 0.6]]
  return { ok: true, running: false, ignored: ['d3d11.dll'], found: report(ctx).mods, scanned: [],
    items: list.map(([area, name, kind, mb]) => { const on = !off.has(name); return { area, name, kind, mb, on, loaded: on && kind !== 'pack' && kind !== 'asi' ? name === 'dxgi.dll' : null } }) }
}

const timers = new Map()
// FOV view: --fv-state fovnew (nothing set up) | fovwait | fovon | fovbad (unsupported) | fovfail | fovchanged; otherwise set up and off.
let fov = { values: FovL.preset() }
function fovView(st) {
  if (fov.st !== st) fov = { values: FovL.preset(), st }   // another preview state starts clean
  const s = { fovwait: 'waiting', fovon: 'working', fovbad: 'unsupported', fovfail: 'failed' }[st]
  const files = fov.files || (st === 'fovnew' ? 'missing' : st === 'fovchanged' ? 'changed' : 'ok')
  const on = fov.on != null ? fov.on : !!s && st !== 'fovfail'
  const consent = fov.consent || (files === 'ok' && st !== 'fovnew')
  return { ok: true, files, on, state: on ? s || 'waiting' : st === 'fovfail' ? 'failed' : 'off', consent, tpConsent: !!fov.tpConsent, values: fov.values, preset: FovL.preset(), min: FovL.MIN, max: FovL.MAX, bytes: FovL.DOWNLOAD.bytes }
}
function stopRoute(k) { const t = timers.get(k); if (!t) return; clearTimeout(t.first); clearInterval(t.burst); clearInterval(t.slow); timers.delete(k) }
async function handle(name, args, sender, ctx) {
  const req = args && args[0]
  const st = ctx.fv || 'clean'
  const send = (ch, d) => { try { sender.send('mock-event', ch, d) } catch { /* window gone */ } }
  const servers = () => ({ ok: true, servers: st === 'first' ? [] : SERVERS, active: st === 'first' ? null : SERVERS[0].id })
  switch (name) {
    case 'fivem2Overview': return st === 'fail' ? { ok: false, error: 'boom' } : overview(ctx)
    case 'fivem2Run': { const r = runs(st).find(x => x.file === (req && req.file)); return r ? { ok: true, run: { ...r, ending: Over.ending(r, []) }, strip: r.file === 'CitizenFX_log_1.log' ? stripFor(st, r) : null } : { ok: false, error: 'unknown' } }
    case 'fivem2Health': {
      if (st === 'noinstall') return { ok: false, error: 'not-installed' }
      const all = runs(st)
      const found = all[0].found.map(f => ({ ...f, runs: 3, last: all[0].startedAt, top: f.top }))
      return { ok: true, total: 126, read: 30, found, crashes: st === 'home' ? crashAt(all[0]) : [], rejected: all.filter(r => r.rejected).map(r => ({ at: r.startedAt, reason: r.rejected.reason })) }
    }
    case 'fivem2ModSet': { if (req.on) off.delete(req.name); else off.add(req.name); return { ...shelf(ctx), name: req.name, area: req.area, on: req.on } }
    case 'fivem2CfgWrite': return { ok: true, changed: Object.keys((req && req.changes) || {}), rejected: [] }
    case 'fivem2Scan': return st === 'fail' ? { ok: false, error: 'boom' } : { ok: true, report: report(ctx), ...servers() }
    case 'fivem2Cached': return { ok: true, last: null, ...servers() }
    case 'fivem2Servers': return servers()
    case 'fivem2ServerAdd': return { ok: true, server: SERVERS[0], live: { ...live.a1b2c3d4, reachable: true }, ...servers() }
    case 'fivem2ServerLive': return { ok: true, ...(live[req && req.id] || live.a1b2c3d4) }
    case 'fivem2ImportBookmarks': case 'fivem2ServerUse': case 'fivem2ServerRemove': return servers()
    case 'fivem2RouteSnapshot': return { ok: true, running: false, meta: null, state: null }
    case 'fivem2RouteStart': {
      const id = req && req.id
      stopRoute(sender.id)
      const max = req && req.force ? 1800 : 120, stopAt = st === 'home' ? 60 : max
      let i = 0
      const step = () => {
        send('onFivem2Route', { id, round: round(st, i++) })
        if (i < stopAt) return true
        stopRoute(sender.id); send('onFivem2RouteDone', { id, rounds: i, reason: 'limit', at: Date.now() }); return false
      }
      const t = {}; timers.set(sender.id, t)
      t.first = setTimeout(() => {
        t.burst = setInterval(() => { if (step() && i >= 45 && st !== 'home') { clearInterval(t.burst); t.slow = setInterval(step, 1000) } }, 40)
      }, 350)
      return { ok: true, id, ip: '203.0.113.9', port: 30120, max }
    }
    case 'fivem2RouteStop': stopRoute(sender.id); return { ok: true }
    case 'fivem2Tweaks': { const c = changes(st); return { ok: true, tweaks: c.rows, undoable: c.undoable, running: false, admin: true } }
    case 'fivem2Impact': return { ok: true, impact: st === 'partial' ? { state: 'need', before: 3, after: 1, min: 2, change: { id: 'priority', kind: 'tweak', ts: Date.now() - 86400000 } } : { state: 'ok', before: 4, after: 3, min: 2, avgPct: 3.8, lowPct: 7.4, verdict: 'better', change: { id: 'gfx', kind: 'gfx', ts: Date.now() - 4 * 86400000 } } }
    case 'fivem2Apply': { const c = changes(st), t = c.rows.find(x => x.id === (req && req.id)); const of = (t && t.coverage && t.coverage.of) || 1; return { ok: true, id: req && req.id, verified: true, tweak: row(req && req.id, of, of), undoable: { ...c.undoable, [req && req.id]: true } } }
    case 'fivem2Undo': { const c = changes(st), u = { ...c.undoable }; delete u[req && req.id]; return { ok: true, id: req && req.id, tweak: Cat.get(req && req.id) ? row(req.id, 0, 1) : null, undoable: u } }
    case 'fivem2Mtu': return { ok: true, mtu: 1492 }
    case 'fivem2Connect': return { ok: true }
    case 'fivem2CacheClear': case 'fivem2LegacyRestore': return { ok: true }
    case 'fivem2IniWrite': return { ok: true, changed: Object.keys((req && req.changes) || {}), rejected: [] }
    case 'fivem2GfxWrite': return { ok: true, changed: Object.keys((req && req.changes) || {}), rejected: [] }
    case 'fivem2GfxPreset': { const g = Gfx.read(GFX); return { ok: true, changes: Gfx.preset(req && req.name, g.values, 6144), current: g.values } }
    case 'fivem2Legacy': return { ok: true, legacy: ['fivem-network', 'fivem-mmcss'] }
    case 'fivem2Mods': return shelf(ctx)
    case 'fivem2FovStatus': return fovView(st)
    case 'fivem2FovSetup': fov.files = 'ok'; return fovView(st)
    case 'fivem2FovConsent': fov[req && req.kind === 'tp' ? 'tpConsent' : 'consent'] = true; return fovView(st)
    case 'fivem2FovSet': fov.values = FovL.clean(req && req.values, fov.values); return fovView(st)
    case 'fivem2FovEnable': fov.on = !!(req && req.on); return fovView(st)
    case 'fivem2FovRemove': fov.files = 'missing'; fov.on = false; return fovView(st)
    case 'fivem2Logs': {
      const text = ['[ 1203.554] CitizenFX build 3258 started', '[ 1203.9] Loaded resource chat', '[ 1480.1] warning: resource spawnmanager took 410ms', '[ 2110.7] DXGI_ERROR_DEVICE_HUNG: the GPU stopped responding', '[ 2111.0] error: failed to load d3d11_extra.dll', '[ 2111.4] Unhandled exception at 0x00007FF', '[ 2111.5] crash dump written'].join('\n')
      const lines = Sig.parse(text)
      return { ok: true, file: 'CitizenFX_log_2026-11-10.log', at: Date.now() - 3600000, lines, found: Sig.scan(lines) }
    }
    case 'fivem2Sessions': return { ok: true, sessions: [
      { id: 's1', startedAt: Date.now() - 86400000, durationSec: 480, summary: { avgFps: 71 }, hasTelemetry: true, server: { host: SERVERS[0].host, name: SERVERS[0].name }, hasNet: true },
      { id: 's2', startedAt: Date.now() - 3 * 86400000, durationSec: 1900, summary: { avgFps: 88 }, hasTelemetry: true, server: null, hasNet: false }] }
    case 'fivem2Session': {
      const s = session(req && req.id, req && req.id === 's1')
      const rtt = Array.from({ length: 460 }, (_, i) => (i === 130 || i === 131 ? null : i === 300 ? 310 : 26 + (i % 5)))
      const net = req && req.id === 's1' ? { server: SERVERS[0], rtt, offsetSec: 10 } : null
      const analysis = Attr.analyze({ ...s, net: net && { rtt } })
      const modes = Pace.modes({ 'Hardware: Independent Flip': 840, 'Composed: Flip': 160 })
      return { ok: true, session: s, net, analysis, pacing: Pace.analyze(s.bins), modes, coach: Coach.advise(analysis) }
    }
    case 'fivem2Fit': {
      const sv = SERVERS.find(x => x.id === (req && req.id)) || SERVERS[0]
      const tcp = Fit.tcpStats([24, 26, 25, 27, 24, 26])
      const r = Fit.evaluate({ installed: true, builds: [3258], server: { reachable: true, build: 3407, pure: 1, resources: 412 }, mods: [{ id: 'reshade', sev: 'low' }], tcp })
      return { ok: true, at: Date.now(), server: { name: sv.name, host: sv.host, port: sv.port, players: 148, max: 256, build: 3407, pure: 1, resources: 412 }, tcp, items: r.items, fit: r.ok }
    }
    case 'fivem2Passport': return { ok: true, passport: { here: { n: 5, minutes: 212, avg: 118, low1: 74 }, elsewhere: { n: 9, minutes: 540, avg: 141, low1: 92 }, enough: true, deltaPct: -16 } }
    case 'fivem2RouteHistory': {
      const mk = (day, hour, verdict) => ({ at: Date.now() - day * 86400000, hour, bucket: Hist.bucketOf(hour), verdict, seg: verdict === 'clean' ? 'server' : 'isp', avg: 25, jitter: 2, loss: verdict === 'clean' ? 0 : 6, rounds: 90 })
      const entries = [mk(7, 21, 'loss-isp'), mk(6, 10, 'clean'), mk(5, 20, 'loss-isp'), mk(3, 22, 'loss-isp'), mk(2, 9, 'clean'), mk(1, 19, 'clean')]
      return { ok: true, entries, pattern: Hist.pattern(entries) }
    }
    default: return undefined
  }
}

module.exports = { handle, report }
