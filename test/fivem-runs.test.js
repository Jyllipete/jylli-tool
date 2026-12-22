'use strict'
// The FiveM tab's "what happened last time" engine: log parsing, the overview rules, fivem.cfg, the mod shelf and their writes.
// The log lines below have the shape of real CitizenFX logs; every identifier in them is made up.
const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const os = require('os')
const L = require('../lib/fivem/launches')
const Sig = require('../lib/fivem/signatures')
const Scan = require('../lib/fivem/logscan')
const O = require('../lib/fivem/overview')
const Cfg = require('../lib/fivem/cfg')
const Gfx = require('../lib/fivem/graphics')
const Mods = require('../lib/fivem/mods')
const Fivem = require('../lib/fivem')

const line = (ms, text, proc = 'b3889_GTAProce', thread = 'MainThrd') => `[${String(ms).padStart(10)}] [${proc}]             ${thread}/ ${text}`
function logText(o = {}) {
  const at = o.at || 'Tue Dec 22 09:15:59 2026'
  const L0 = [
    line(100, `--- BEGIN LOGGING AT ${at} ---`, '         FiveM'),
    line(400, 'hello from "C:\\Users\\Someone\\AppData\\Local\\FiveM\\FiveM.exe"', '         FiveM'),
    line(14000, 'hello from "FiveM_b3889_GTAProcess.exe"'),
    line(15000, 'Loaded graphics mod: C:\\Users\\Someone\\AppData\\Local\\FiveM\\FiveM.app\\plugins/dxgi.dll'),
    line(15100, 'Ignored graphics mod: C:\\Games\\GTA V\\d3d11.dll - these should go in plugins/ now!'),
    line(47000, 'rage::gameSkeleton::RunInitFunctions: Running INIT_CORE init functions'),
    line(52000, 'rage::gameSkeleton::RunInitFunctions: Done running INIT_CORE init functions!'),
    line(o.connectAt || 62000, 'OnConnectionProgress: Requesting server variables...'),
  ]
  const s = o.connectAt || 62000
  if (o.reject) return [...L0, line(s + 900, 'OnConnectionError: Connection rejected by server: Start Steam first! discord:123456789012345678')].join('\n')
  return [...L0,
    line(s + 1000, 'OnConnectionProgress: Handshaking with server...'),
    line(s + 2000, 'OnConnectionProgress: Downloading content'),
    line(s + 3000, 'OnConnectionProgress: Verifying radio (12 of 168 - 30.00/228.40 MiB)'),
    line(s + 11000, 'OnConnectionProgress: Downloading completed'),
    line(s + 11500, 'Received connectOK'),
    line(s + 12000, 'Network connected, triggering initial game load'),
    line(s + 30000, 'rage::gameSkeleton::RunInitFunctions: Done running INIT_SESSION init functions!'),
    line(s + 40000, "^1SCRIPT ERROR: @rpemotes/client/Walk.lua:62: bad argument #1 to 'for iterator' (table expected, got nil)^7"),
    line(s + 40100, 'SCRIPT ERROR: No such export isInDangerZone in resource Infinity_Dangerzone'),
    line(s + 41000, 'failed loading resources:/autot/audioconfig/x_amp.dat in data file mounter 0000000141a20aa8.'),
    line(s + 42000, 'license:0123456789abcdef connected from 203.0.113.9'),
    line(s + 500000, 'ResourceCache::AddEntry: Saved cache:v1:abc to the index cache.'),
    ...(o.extra || []),
  ].join('\r\n')
}

test('launches: phases come from the milestones that are there, with menu time kept apart', () => {
  const run = L.summarize(logText())
  assert.equal(run.build, 3889)
  assert.equal(run.startedAt, Date.parse('Tue Dec 22 09:15:59 2026') - 100)
  assert.equal(run.joined, true)
  assert.equal(run.menuMs, 10000)                          // 52 s ready, connected at 62 s
  assert.equal(run.toPlayMs, 92000 - 10000)                // in game at 92 s, menu not counted
  assert.deepEqual(run.phases.map(p => p.id), ['start', 'menu', 'connect', 'download', 'load', 'play'])
  for (let i = 1; i < run.phases.length; i++) assert.equal(run.phases[i].from, run.phases[i - 1].to)
  assert.deepEqual(run.download, { files: 168, mib: 228 })
  assert.deepEqual(run.gfx, { loaded: ['dxgi.dll'], ignored: ['d3d11.dll'] })
  assert.equal(run.rejected, null)
})

test('launches: a connection that starts before the game is ready has no menu time', () => {
  const run = L.summarize(logText({ connectAt: 30000 }))
  assert.equal(run.menuMs, 0)
  assert.ok(!run.phases.some(p => p.id === 'menu'))
  assert.equal(run.joined, true)
})

test('launches: a refused connection keeps the reason and claims no load time', () => {
  const run = L.summarize(logText({ reject: true }))
  assert.equal(run.joined, false)
  assert.equal(run.toPlayMs, null)
  assert.match(run.rejected.reason, /^Start Steam first!/)
  assert.ok(!/123456789012345678/.test(run.rejected.reason))
})

test('launches: the join code is read from a join link; an empty or foreign file gives nulls, never throws', () => {
  const run = L.summarize(logText({ extra: [line(600000, 'fivem://connect/cfx.re/join/AbC123')] }))
  assert.equal(run.code, 'abc123')
  for (const t of ['', 'hello\nworld', null]) {
    const r = L.summarize(t)
    assert.equal(r.startedAt, null); assert.equal(r.joined, false); assert.deepEqual(r.phases, []); assert.deepEqual(r.found, [])
  }
})

test('signatures: real line types are found, grouped by resource, and say whose they are', () => {
  const found = L.summarize(logText()).found
  const by = Object.fromEntries(found.map(f => [f.id, f]))
  assert.equal(by['script-errors'].count, 2)
  assert.deepEqual(by['script-errors'].top.map(t => t.name).sort(), ['Infinity_Dangerzone', 'rpemotes'])
  assert.equal(by['script-errors'].side, 'server')
  assert.equal(by['gfx-ignored'].side, 'yours')
  assert.deepEqual(by['gfx-ignored'].top, [{ name: 'd3d11.dll', count: 1 }])
  assert.equal(by['missing-files'].top[0].name, 'autot')
  assert.ok(found.findIndex(f => f.side === 'yours' && f.sev === 'warn') < found.findIndex(f => f.sev === 'info'))
})

test('privacy: no summary or viewer line carries an account id, an address or the Windows user name', () => {
  const text = logText({ extra: [line(600000, 'account id 99887766554433221 nickname: Somebody')] })
  const summary = JSON.stringify(L.summarize(text))
  const viewer = JSON.stringify(Sig.parse(text))
  for (const out of [summary, viewer]) {
    assert.ok(!/Someone|0123456789abcdef|203\.0\.113\.9|99887766554433221|Somebody/.test(out), out.slice(0, 200))
  }
})

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'jt-fvr-')) }

test('logscan: newest first, parsed once, unchanged files come from the cache', async () => {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, 'CitizenFX_log_a.log'), logText({ reject: true }))
  fs.writeFileSync(path.join(dir, 'CitizenFX_log_b.log'), logText())
  fs.utimesSync(path.join(dir, 'CitizenFX_log_a.log'), new Date(Date.now() - 60000), new Date(Date.now() - 60000))
  let stored = null, writes = 0
  const s = Scan.create({ fs, path, cache: { read: () => stored, write: v => { stored = v; writes++ } } })
  const first = await s.runs(dir)
  assert.deepEqual(first.runs.map(r => r.file), ['CitizenFX_log_b.log', 'CitizenFX_log_a.log'])
  assert.equal(first.total, 2); assert.equal(writes, 1)
  const again = await s.runs(dir)
  assert.equal(writes, 1, 'nothing changed: nothing parsed, nothing written')
  assert.equal(again.runs[1].rejected != null, true)
  assert.equal(s.lines(dir, '../../nope').file, 'CitizenFX_log_b.log')
  assert.deepEqual(await s.runs(path.join(dir, 'missing')), { runs: [], total: 0 })
})

test('logscan: crash files carry the game log numbers when there is one', () => {
  const dir = tmp()
  fs.writeFileSync(path.join(dir, 'aaa.dmp'), 'x')
  fs.writeFileSync(path.join(dir, 'aaa.dmp.gamelog'), 'Game State : Game Running\nStreaming Memory Occupancy :\n  Physical : used(0Mb) - available(255Mb)\n  Virtual  : used(581Mb) - available(1023Mb)\nSystem Memory :\n  Memory Load       : (        60%)\n  Physical Free     : (     12685Mb)\n  PageFile Free     : (     10940Mb)\nPlayer Position (1;2;3)\n')
  const [c] = Scan.create({ fs, path }).crashes(dir)
  assert.equal(c.id, 'aaa')
  assert.deepEqual(c.game, { state: 'Game Running', streamUsedMB: 0, streamFreeMB: 255, virtualUsedMB: 581, virtualFreeMB: 1023, memoryLoadPct: 60, ramFreeMB: 12685, pageFreeMB: 10940 })
})

const session = (over = {}) => ({ id: 's1', startedAt: 1000000, durationSec: 300, summary: { avgFps: 176, low1Fps: 44, cpuBusyMs: 4.15, gpuBusyMs: 3.35 }, ...over })

test('overview: the limit comes from measured busy times and is silent without them', () => {
  assert.equal(O.limit([session()]).id, 'cpu')
  assert.equal(O.limit([session({ summary: { avgFps: 100, cpuBusyMs: 3, gpuBusyMs: 9.2 } })]).id, 'gpu')
  assert.equal(O.limit([session({ summary: { avgFps: 100 } })]).id, 'unknown')
  assert.equal(O.limit([session({ durationSec: 60 })]), null, 'a minute of loading says nothing')
  assert.equal(O.limit([]), null)
})

test('overview: a crash at the end of the last run leads; one in the middle does not call it a crash exit', () => {
  const run = { startedAt: 1000000, endMs: 600000, found: [], gfx: { loaded: [], ignored: [] }, rejected: null }
  const atEnd = O.ending(run, [{ at: 1000000 + 590000 }])
  assert.equal(atEnd.kind, 'crash-end')
  assert.equal(O.ending(run, [{ at: 1000000 + 100000 }]).kind, 'crash-during')
  assert.equal(O.ending(run, [{ at: 5 }]).kind, 'no-crash')
  const o = O.build({ installed: true, run, ending: atEnd, sessions: [session()] })
  assert.equal(o.headline.id, 'crashed'); assert.equal(o.steps[0].id, 'crashed')
})

test('overview: the next step follows the limit, and nothing is suggested that is already done', () => {
  const run = { startedAt: 1000000, endMs: 600000, found: [], gfx: { loaded: [], ignored: [] }, rejected: null }
  const base = { installed: true, run, ending: { kind: 'no-crash' }, sessions: [session()], lower: { cpu: { LodScale: '0.5' }, gpu: { MSAA: '0' } } }
  const o = O.build(base)
  assert.equal(o.headline.id, 'limit_cpu')
  assert.deepEqual(o.steps.map(s => s.id), ['lowerCpu'])
  assert.deepEqual(O.build({ ...base, lower: { cpu: {}, gpu: {} }, tweaks: [{ id: 'priority', applied: true }] }).steps, [])
  assert.deepEqual(O.build({ ...base, lower: null, tweaks: [{ id: 'priority', applied: false }] }).steps.map(s => s.id), ['priority'])
  assert.deepEqual(O.build({ ...base, lower: null, tweaks: [{ id: 'priority', applied: null }] }).steps, [], 'unread is not "off"')
  assert.equal(O.build({ installed: true }).headline.id, 'noData')
  assert.equal(O.build({ installed: false }).headline.id, 'notInstalled')
})

test('overview: the recorded session is matched to the run it overlaps most', () => {
  const run = { startedAt: 1000000, endMs: 600000 }
  assert.equal(O.sessionFor(run, [session({ id: 'x', startedAt: 9000000 })]), null)
  assert.equal(O.sessionFor(run, [session({ id: 'a', startedAt: 990000, durationSec: 20 }), session({ id: 'b', startedAt: 1100000, durationSec: 300 })]).id, 'b')
})

const CFG = 'seta "nickname" "Somebody"\r\nseta "vid_budgetScale" "13"\r\nbind keyboard "F1" "x"\r\nseta "str_maxVehicleTextureRes" "1024"\r\n'

test('cfg: only the named settings are read, and a patch leaves every other byte alone', () => {
  assert.deepEqual(Cfg.read(CFG), { str_maxVehicleTextureRes: 1024, str_maxVehicleTextureResRgba: null, vid_budgetScale: 13 })
  const p = Cfg.patch(CFG, { vid_budgetScale: 8, str_maxVehicleTextureResRgba: 256, nickname: 'x', str_maxVehicleTextureRes: 999 })
  assert.equal(p.text, CFG.replace('"13"', '"8"') + 'seta "str_maxVehicleTextureResRgba" "256"\r\n')
  assert.deepEqual(p.changed.sort(), ['str_maxVehicleTextureResRgba', 'vid_budgetScale'])
  assert.deepEqual(p.rejected.map(r => r.key + ':' + r.reason).sort(), ['nickname:unknown-key', 'str_maxVehicleTextureRes:bad-value'])
  assert.equal(Cfg.patch(p.text, { str_maxVehicleTextureResRgba: null, vid_budgetScale: 13 }).text, CFG, 'undo returns the file byte for byte')
  assert.equal(Cfg.patch(CFG, { vid_budgetScale: 13 }).changed.length, 0)
})

test('graphics: a lowering preset never raises anything, and the two halves do not overlap', () => {
  const low = Object.fromEntries(Gfx.DEFS.map(d => [d.key, d.opts[0][0]]))
  for (const n of ['cpu', 'gpu', 'performance']) {
    const out = Gfx.preset(n, low, 12000)
    for (const [k, v] of Object.entries(out)) assert.ok(Gfx.BY_KEY[k].opts.findIndex(o => o[0] === v) < 0, n + ' raised ' + k)
  }
  const high = Object.fromEntries(Gfx.DEFS.map(d => [d.key, d.opts[d.opts.length - 1][0]]))
  const cpu = Gfx.preset('cpu', high), gpu = Gfx.preset('gpu', high)
  assert.ok(Object.keys(cpu).includes('CityDensity') && Object.keys(gpu).includes('MSAA'))
  assert.deepEqual(Object.keys(cpu).filter(k => k in gpu), [])
  for (const k of ['Windowed', 'VSync', 'TextureQuality']) assert.ok(!(k in cpu) && !(k in gpu), k)
  assert.equal(Gfx.preset('performance', { CityDensity: '0.000000', PedVarietyMultiplier: '0.000000' }).CityDensity, undefined)
})

test('graphics: the display block is read and written like any other key', () => {
  const xml = '<Settings><graphics><MSAA value="0" /></graphics><video><ScreenWidth value="1920" /><ScreenHeight value="1080" /><RefreshRate value="199" /><Windowed value="0" /><VSync value="1" /></video></Settings>'
  assert.deepEqual(Gfx.screen(xml), { width: 1920, height: 1080, hz: 199 })
  assert.equal(Gfx.patch(xml, { VSync: '0', Windowed: '2' }).text, xml.replace('<Windowed value="0"', '<Windowed value="2"').replace('<VSync value="1"', '<VSync value="0"'))
})

/** A fake install with a journal that records notes, and the real undo handlers. */
function install() {
  const root = tmp()
  const local = path.join(root, 'Local'), roam = path.join(root, 'Roaming')
  const app = path.join(local, 'FiveM', 'FiveM.app')
  for (const d of [path.join(app, 'mods'), path.join(app, 'plugins'), path.join(app, 'logs'), path.join(roam, 'CitizenFX')]) fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(app, 'mods', 'Roads.rpf'), Buffer.alloc(3 * 1048576))
  fs.writeFileSync(path.join(app, 'plugins', 'dxgi.dll'), Buffer.from('junk\0\0ProductName\0ReShade\0', 'utf16le'))
  fs.writeFileSync(path.join(app, 'logs', 'CitizenFX_log_1.log'), logText())
  fs.writeFileSync(path.join(roam, 'CitizenFX', 'fivem.cfg'), CFG)
  const state = { on: false, notes: [], stored: null }
  const deps = {
    fs, path, env: { LOCALAPPDATA: local, APPDATA: roam },
    runPS: async () => ({ ok: true, out: '' }),
    runRecorded: async (control, action, meta, fn) => fn(async () => ({ ok: true }), async () => ({ ok: true }), n => state.notes.push({ control, ...n })),
    undoControl: async () => ({ ok: true, found: 0 }),
    state: { read: () => state.stored, write: v => { state.stored = v } },
    isFivemRunning: async () => state.on, recorder: { list: () => [], get: () => null },
    transport: {}, backupDir: path.join(root, 'backups'), sessionsDir: path.join(root, 'sessions'), legacyState: () => [],
  }
  return { root, app, roam, state, deps, svc: Fivem.create(deps) }
}

test('mods: the shelf names a graphics DLL by its own product name', () => {
  const h = install()
  const items = Mods.shelf({ fs, path }, { appDir: h.app, loaded: ['dxgi.dll'] })
  assert.deepEqual(items.map(i => [i.area, i.name, i.kind, i.on, i.loaded]), [['mods', 'Roads.rpf', 'pack', true, null], ['plugins', 'dxgi.dll', 'reshade', true, true]])
})

test('mods: switching off moves the file aside, switching on brings it home, and the journal can reverse it', async () => {
  const h = install()
  const home = path.join(h.app, 'mods', 'Roads.rpf')
  const off = await h.svc.modSet('mods', 'Roads.rpf', false)
  assert.equal(off.ok, true)
  assert.equal(fs.existsSync(home), false)
  assert.equal(off.items.find(i => i.name === 'Roads.rpf').on, false)
  const note = h.state.notes[0]
  assert.equal(note.control, 'fivem2:mod')
  const handler = h.svc.handlers()['fivem-mod']
  assert.deepEqual(await handler.read(note), note.after)
  assert.equal(await handler.restore(note), true)
  assert.equal(fs.existsSync(home), true)
  assert.equal((await h.svc.modSet('mods', 'Roads.rpf', true)).error, 'no-file')
})

test('mods: no path tricks, no other file types, nothing while the game runs', async () => {
  const h = install()
  for (const [area, name] of [['mods', '../../../x.rpf'], ['mods', 'a\\b.rpf'], ['logs', 'x.rpf'], ['plugins', 'ReShade.ini'], ['mods', '']]) {
    assert.equal((await h.svc.modSet(area, name, false)).error, 'bad-name', area + '/' + name)
  }
  h.state.on = true
  assert.equal((await h.svc.modSet('mods', 'Roads.rpf', false)).error, 'game-running')
  assert.equal(fs.existsSync(path.join(h.app, 'mods', 'Roads.rpf')), true)
  const fake = { area: 'mods', name: 'Roads.rpf', before: { value: 'on' }, after: { value: 'off' } }
  assert.equal(await h.svc.handlers()['fivem-mod'].restore(fake), false, 'the History page cannot move it under a running game either')
})

test('cfg write: journaled per key, read back, refused while the game runs, and undone without rolling the file back', async () => {
  const h = install()
  const file = path.join(h.roam, 'CitizenFX', 'fivem.cfg')
  h.state.on = true
  assert.equal((await h.svc.cfgWrite({ vid_budgetScale: '8' })).error, 'game-running')
  h.state.on = false
  const r = await h.svc.cfgWrite({ vid_budgetScale: '8' })
  assert.deepEqual([r.ok, r.changed, r.values.vid_budgetScale], [true, ['vid_budgetScale'], 8])
  const note = h.state.notes.find(n => n.kind === 'fivem-cfg')
  assert.deepEqual([note.key, note.before, note.after], ['vid_budgetScale', { exists: true, value: 13 }, { exists: true, value: 8 }])
  // the game rewrites the file with a change of its own before the undo
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8') + 'seta "cam_x" "1"\r\n')
  assert.equal(await h.svc.handlers()['fivem-cfg'].restore(note), true)
  const after = fs.readFileSync(file, 'utf8')
  assert.equal(Cfg.read(after).vid_budgetScale, 13)
  assert.ok(after.includes('seta "cam_x" "1"'))
  assert.equal(await h.svc.handlers()['fivem-cfg'].restore({ ...note, file: path.join(h.root, 'other.cfg') }), false)
})

test('service: the overview reads the run without any recording or saved server', async () => {
  const h = install()
  const o = await h.svc.overview()
  assert.equal(o.ok, true, o.error)
  assert.equal(o.headline.id, 'noFrames')
  assert.equal(o.run.joined, true); assert.equal(o.strip, null)
  assert.equal(o.steps[0].id, 'gfxIgnored')
  assert.equal(o.runs[0].recorded, false)
  assert.equal((await h.svc.runView('nope.log')).error, 'unknown')
  const health = await h.svc.health()
  assert.equal(health.found[0].id, 'gfx-ignored')
})
