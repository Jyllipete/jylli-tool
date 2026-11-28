'use strict'
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { EventEmitter } = require('events')
const Fivem = require('../lib/fivem')
const Cat = require('../lib/fivem/catalog')
const Srv = require('../lib/fivem/server')
const Rt = require('../lib/fivem/route')
const Mods = require('../lib/fivem/mods')
const Sig = require('../lib/fivem/signatures')
const Sess = require('../lib/fivem/session')

const INI = '[Game]\r\nIVPath=GTAPATH\r\nUpdateChannel=production\r\nDisableNVSP=0\r\n'
const XML = '<?xml version="1.0"?>\n<Settings>\n  <graphics>\n    <TextureQuality value="3" />\n    <MSAA value="4" />\n    <LodScale value="1.000000" />\n  </graphics>\n</Settings>\n'

/** A temp "PC": FiveM installed (unless opts.bare), GTA folder with GTA5.exe, settings file, one mod file. The executables sit where
 *  a real install keeps them: the launcher beside FiveM.app, the game process in data/cache/subprocess (unless opts.noGame), and only
 *  .bin templates in FiveM.app itself. */
function pc(opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-fivem-'))
  const local = path.join(root, 'Local'), roam = path.join(root, 'Roaming'), gta = path.join(root, 'GTA V')
  const app = path.join(local, 'FiveM', 'FiveM.app')
  if (!opts.bare) {
    fs.mkdirSync(path.join(app, 'data', 'cache', 'browser'), { recursive: true })
    fs.mkdirSync(path.join(app, 'data', 'cache', 'game'), { recursive: true })
    fs.writeFileSync(path.join(app, 'data', 'cache', 'browser', 'a.bin'), Buffer.alloc(2 * 1048576))
    fs.mkdirSync(path.join(app, 'plugins'), { recursive: true })
    fs.writeFileSync(path.join(app, 'plugins', 'ScriptHookV.dll'), 'x')
    const sub = path.join(app, 'data', 'cache', 'subprocess')
    fs.mkdirSync(sub, { recursive: true })
    fs.writeFileSync(path.join(local, 'FiveM', 'FiveM.exe'), 'x'); fs.writeFileSync(path.join(app, 'CitizenFX_SubProcess_game_3258_aslr.bin'), 'x'); fs.writeFileSync(path.join(app, 'FiveM_Diag.exe'), 'x')
    if (!opts.noGame) fs.writeFileSync(path.join(sub, 'FiveM_b3258_GTAProcess.exe'), 'x')
    fs.mkdirSync(gta, { recursive: true }); fs.writeFileSync(path.join(gta, 'GTA5.exe'), 'x')
    fs.writeFileSync(path.join(app, 'CitizenFX.ini'), INI.replace('GTAPATH', gta))
    fs.mkdirSync(path.join(roam, 'CitizenFX'), { recursive: true })
    fs.writeFileSync(path.join(roam, 'CitizenFX', 'gta5_settings.xml'), XML)
  }
  return { root, local, roam, gta, app, ini: path.join(app, 'CitizenFX.ini'), xml: path.join(roam, 'CitizenFX', 'gta5_settings.xml') }
}

function harness(opts = {}) {
  const p = pc(opts)
  const log = { rec: [], cmds: [], ps: [], emitted: [], undone: [], spawned: [], applied: { fso: true, ...(opts.applied || {}) }, changes: [] }
  // The read-only probe answers from what "was written": every target set once an apply went through (opts.coverage overrides).
  const probe = script => {
    const o = {}
    for (const [id, key] of [['priority', 'priority'], ['io-priority', 'io'], ['fso', 'fso'], ['gamebar', 'gamebar'], ['defender', 'defender']]) {
      if (!script.includes('$o.' + key + '=')) continue
      const of = key === 'gamebar' || key === 'defender' ? 1 : 2
      o[key] = (opts.coverage && opts.coverage[id]) || { set: log.applied[id] ? of : 0, of }
    }
    return 'JJFV:' + JSON.stringify(o)
  }
  let stateObj = null
  const spawn = () => { const proc = new EventEmitter(); proc.stdout = new EventEmitter(); proc.killed = false; proc.kill = () => { proc.killed = true }; log.spawned.push(proc); return proc }
  const deps = {
    fs, path, env: { LOCALAPPDATA: p.local, APPDATA: p.roam },
    runPS: async s => {
      log.ps.push(s)
      if (/JJFV/.test(s)) return { ok: true, out: probe(s) }
      if (/JJLOC/.test(s)) return { ok: true, out: 'JJLOC:{}' }
      if (/JJMTU/.test(s)) return { ok: true, out: 'JJMTU:{"payload":1464}' }
      if (/-LiteralPath .*PerfOptions/.test(s) && opts.ifeo !== undefined) return { ok: true, out: 'JJV:' + opts.ifeo }
      return { ok: true, out: '' }
    },
    runRecorded: async (control, action, meta, fn) => {
      const notes = []
      const r = await fn(async s => { log.ps.push(s); return { ok: true, out: '' } }, async c => { log.cmds.push(c); return { ok: opts.cmdFails ? false : true } }, n => notes.push(n))
      log.rec.push({ control, action, meta, notes })
      if (r && r.ok !== false && !opts.noEffect) { log.applied[control.slice(7)] = true; log.changes.push({ control, ts: 1000 + log.changes.length, undone: false }) }
      return r
    },
    undoControl: async c => { log.undone.push(c); const found = log.changes.filter(x => x.control === c && !x.undone); for (const x of found) x.undone = true; log.applied[c.slice(7)] = false; return { ok: true, found: opts.found === undefined ? found.length : opts.found } },
    changes: () => opts.changes || log.changes,
    ...(opts.processes ? { processes: async () => (typeof opts.processes === 'function' ? opts.processes(p) : opts.processes) } : {}),
    learnDelaysMs: opts.learnDelaysMs, autoRounds: opts.autoRounds, maxRounds: opts.maxRounds,
    state: { read: () => stateObj, write: v => { stateObj = v } },
    isAdmin: () => opts.admin !== false, isFivemRunning: async () => !!opts.running,
    vramMB: () => (opts.vram === undefined ? 2048 : opts.vram), cleanCache: async () => ({ ok: true, freed: 1 }),
    recorder: { list: () => opts.recorderRows || [], get: id => (opts.recorderSessions || {})[id] || null },
    transport: {
      getJson: async url => {
        if (/servers-frontend/.test(url)) return { ok: true, ms: 40, data: { Data: { connectEndPoints: ['203.0.113.9:30120'], hostname: '^1My ^2Server', clients: 12, sv_maxclients: 64, vars: { sv_projectName: 'Cool RP' } } } }
        if (/dynamic\.json/.test(url) && /203\.0\.113\.9/.test(url)) return { ok: true, ms: 33, data: { hostname: 'Cool RP', clients: 20, sv_maxclients: 64, mapname: 'los_santos' } }
        return { ok: false }
      },
      tcp: async () => 25, lookup4: async h => (h === 'nodns.example' ? null : '203.0.113.9'),
    },
    spawn, emit: (ch, pl) => log.emitted.push([ch, pl]),
    backupDir: path.join(p.root, 'backups'), sessionsDir: path.join(p.root, 'sessions'),
    legacyState: () => opts.legacy || [], legacyRestore: async () => ({ ok: true }),
  }
  return { p, log, deps, svc: Fivem.create(deps), state: () => stateObj }
}

// ── scan ───────────────────────────────────────────────────────────────────────────
test('scan: FiveM not installed gives a not-installed finding and nothing else breaks', async () => {
  const h = harness({ bare: true })
  const r = await h.svc.scan()
  assert.equal(r.ok, true)
  assert.equal(r.report.loc.installed, false)
  assert.deepEqual(r.report.findings.map(f => f.id), ['not-installed'])
  assert.equal(r.report.tweaks.every(t => t.applied === null), true)
})
test('scan: reads the real files, finds exes, game path, mods and cache without touching the game folders', async () => {
  const h = harness()
  const r = (await h.svc.scan()).report
  assert.equal(r.loc.installed, true); assert.equal(r.loc.gtaOk, true); assert.equal(r.loc.gtaSource, 'ini')
  assert.deepEqual(r.loc.exes.sort(), ['FiveM.exe', 'FiveM_b3258_GTAProcess.exe'])
  assert.equal(r.gfx.values.TextureQuality, '3'); assert.equal(r.gfx.values.GrassQuality, null)
  assert.equal(r.tweaks.find(t => t.id === 'fso').applied, true)
  assert.equal(r.tweaks.find(t => t.id === 'priority').applied, false)
  assert.ok(r.cache.mb >= 2)
  assert.deepEqual(r.mods.map(m => m.id), ['scripthookv'])
  const ids = r.findings.map(f => f.id)
  assert.ok(ids.includes('texture-vram') && ids.includes('mods-high'))
})
test('scan: unknown video memory never produces a texture finding', async () => {
  const h = harness({ vram: null })
  assert.ok(!(await h.svc.scan()).report.findings.some(f => f.id === 'texture-vram'))
})

// ── tweaks ─────────────────────────────────────────────────────────────────────────
test('apply: unknown ids never reach the journal or a shell', async () => {
  const h = harness()
  for (const id of ['nope', '__proto__', 'constructor', 'toString', '', null]) assert.equal((await h.svc.apply(id)).error, 'unknown')
  assert.equal(h.log.rec.length, 0); assert.equal(h.log.cmds.length, 0)
})
test('apply: an admin-only tweak without admin does nothing', async () => {
  const h = harness({ admin: false })
  assert.equal((await h.svc.apply('priority')).error, 'admin-required')
  assert.equal(h.log.rec.length, 0)
})
test('apply: priority sets the real exes only, through the journal under the fivem2: control', async () => {
  const h = harness()
  const r = await h.svc.apply('priority')
  assert.equal(r.ok, true)
  assert.equal(h.log.rec[0].control, 'fivem2:priority')
  assert.equal(h.log.cmds.length, 2)
  assert.ok(h.log.cmds.every(c => /^reg add "HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\FiveM(_b3258_GTAProcess)?\.exe\\PerfOptions" \/v CpuPriorityClass/.test(c)))
})
test('apply: a priority value another tab already set is never overwritten', async () => {
  const h = harness({ ifeo: 6 })
  const r = await h.svc.apply('priority')
  assert.equal(r.ok, false); assert.equal(r.error, 'owned-elsewhere'); assert.equal(h.log.cmds.length, 0)
  const same = harness({ ifeo: 3 })
  assert.equal((await same.svc.apply('priority')).ok, true)
})
test('apply: a failing registry write is reported, not hidden', async () => {
  const h = harness({ cmdFails: true })
  assert.equal((await h.svc.apply('priority')).ok, false)
})
test('undo: only known controls can be undone', async () => {
  const h = harness()
  assert.equal((await h.svc.undo('evil')).error, 'unknown')
  await h.svc.apply('fso')
  assert.equal((await h.svc.undo('fso')).ok, true)
  assert.deepEqual(h.log.undone, ['fivem2:fso'])
})
test('catalog: probe output parses and the defender handler is registered', () => {
  const r = Cat.parseProbe('noise\nJJFV:{"priority":{"set":2,"of":2},"io":{"set":1,"of":2},"gamebar":{"set":0,"of":1},"defender":null}\n')
  assert.deepEqual(r.priority, { set: 2, of: 2 }); assert.deepEqual(r['io-priority'], { set: 1, of: 2 }); assert.equal(r.defender, null); assert.equal(r.fso, null)
  assert.equal(Cat.appliedOf(r.priority), true); assert.equal(Cat.appliedOf(r['io-priority']), false); assert.equal(Cat.appliedOf({ set: 0, of: 0 }), false); assert.equal(Cat.appliedOf(null), null)
  assert.equal(Cat.parseProbe('garbage'), null)
  assert.ok(Cat.handlers({ runPS: async () => ({}), fs })['fivem-defender'] && Cat.handlers({ runPS: async () => ({}), fs })['fivem-file'])
})

// ── ini and graphics writes ────────────────────────────────────────────────────────
test('iniWrite: backs up first, changes only the value, journals a hash-checked file change, and undo restores the original bytes', async () => {
  const h = harness()
  const before = fs.readFileSync(h.p.ini, 'utf8')
  const r = await h.svc.iniWrite({ DisableNVSP: '1', StreamingMemory: '2048' })
  assert.equal(r.ok, true); assert.deepEqual(r.changed, ['DisableNVSP']); assert.equal(r.rejected[0].key, 'StreamingMemory')
  assert.equal(fs.readFileSync(h.p.ini, 'utf8'), before.replace('DisableNVSP=0', 'DisableNVSP=1'))
  const note = h.log.rec[0].notes[0]
  assert.equal(note.kind, 'fivem-file'); assert.equal(fs.readFileSync(note.backup, 'utf8'), before)
  assert.notEqual(note.before.value, note.after.value)       // same-length edit is still a recorded change
  const handler = Cat.handlers(h.deps)['fivem-file']
  assert.equal((await handler.read(note)).value, note.after.value)
  assert.equal(await handler.restore(note), true)
  assert.equal(fs.readFileSync(h.p.ini, 'utf8'), before)
})
test('iniWrite: nothing is written or journaled when nothing changes, or while the game runs', async () => {
  const h = harness()
  const r = await h.svc.iniWrite({ UpdateChannel: 'production' })
  assert.deepEqual(r.changed, []); assert.equal(h.log.rec.length, 0)
  const g = harness({ running: true })
  assert.equal((await g.svc.iniWrite({ DisableNVSP: '1' })).error, 'game-running')
})
test('gfxWrite: only keys already in the file, valid values only, backup restores the original', async () => {
  const h = harness()
  const r = await h.svc.gfxWrite({ MSAA: '0', GrassQuality: '1', TextureQuality: '9' })
  assert.deepEqual(r.changed, ['MSAA'])
  assert.deepEqual(r.rejected.map(x => x.reason).sort(), ['bad-value', 'not-in-file'])
  assert.equal(fs.readFileSync(h.p.xml, 'utf8'), XML.replace('<MSAA value="4"', '<MSAA value="0"'))
  assert.equal(await Cat.handlers(h.deps)['fivem-file'].restore(h.log.rec[0].notes[0]), true)
  assert.equal(fs.readFileSync(h.p.xml, 'utf8'), XML)
})
test('gfxWrite: a corrupt file is refused untouched; a preset previews only keys the file has', async () => {
  const h = harness()
  const preview = await h.svc.gfxPreset('performance')
  assert.deepEqual(Object.keys(preview.changes).sort(), ['LodScale', 'MSAA', 'TextureQuality'])
  assert.equal((await h.svc.gfxPreset('nonsense')).error, 'unknown')
  fs.writeFileSync(h.p.xml, '<broken')
  assert.equal((await h.svc.gfxWrite({ MSAA: '0' })).error, 'corrupt')
  assert.equal(fs.readFileSync(h.p.xml, 'utf8'), '<broken')
})

// ── servers and route ──────────────────────────────────────────────────────────────
test('server input: join codes, host:port, defaults and rejects', () => {
  assert.deepEqual(Srv.parseTarget('https://cfx.re/join/abc123'), { kind: 'join', code: 'abc123' })
  assert.deepEqual(Srv.parseTarget('play.example.com'), { kind: 'host', host: 'play.example.com', port: 30120 })
  assert.deepEqual(Srv.parseTarget('203.0.113.9:30121'), { kind: 'host', host: '203.0.113.9', port: 30121 })
  for (const bad of ['', 'a b', 'x;calc', '203.0.113.9:99999', 'http://a/../b', '$(whoami)', 'a'.repeat(400)]) assert.equal(Srv.parseTarget(bad), null, bad)
})
test('serverAdd: resolves a join code, strips colour codes, dedupes, rejects junk, and the first one becomes active', async () => {
  const h = harness()
  const r = await h.svc.serverAdd('cfx.re/join/abc123')
  assert.equal(r.ok, true); assert.equal(r.server.host, '203.0.113.9'); assert.equal(r.server.name, 'Cool RP')
  assert.equal(r.live.players, 20)
  assert.equal(r.active, r.server.id)
  assert.equal((await h.svc.serverAdd('203.0.113.9:30120')).servers.length, 1)
  assert.equal((await h.svc.serverAdd('not a server!')).ok, false)
  assert.equal(Srv.clean('^1My ^2Server'), 'My Server')
})
test('importBookmarks: once only, validated, no network', async () => {
  const h = harness()
  const a = h.svc.importBookmarks([{ name: 'A', host: 'play.example.com', port: '30120' }, { name: 'bad', host: 'x;y', port: 1 }])
  assert.equal(a.servers.length, 1)
  assert.equal(h.svc.importBookmarks([{ host: 'other.example.com', port: 30120 }]).servers.length, 1)
})
test('route: start validates and resolves the host, rounds are emitted, stop kills the poller', async () => {
  const h = harness()
  const add = await h.svc.serverAdd('203.0.113.9:30120')
  assert.equal((await h.svc.routeStart('missing')).error, 'unknown')
  const s = await h.svc.routeStart(add.server.id)
  assert.equal(s.ok, true); assert.equal(s.ip, '203.0.113.9')
  const proc = h.log.spawned[0]
  proc.stdout.emit('data', Buffer.from('JJROUTE:{"d":2,"h":[[1,"192.168.1.1",1.2],[2,"203.0.113.9",20.5]]}\nnoise\n'))
  assert.equal(h.log.emitted.filter(e => e[0] === 'fivem2-route').length, 1)
  assert.equal(h.svc.routeSnapshot().state.destTtl, 2)
  h.svc.routeStop()
  assert.equal(proc.killed, true); assert.equal(h.svc.routeSnapshot().running, false)
})
test('route: unresolvable host reports dns; scripts only ever accept an IPv4 literal', async () => {
  const h = harness()
  const add = await h.svc.serverAdd('nodns.example:30120')
  assert.equal((await h.svc.routeStart(add.server.id)).error, 'dns')
  for (const bad of ["1.1.1.1';calc;'", 'example.com', '1.1.1', '::1', '1.1.1.1\n$x']) { assert.throws(() => Rt.pollScript(bad)); assert.throws(() => Rt.mtuScript(bad)) }
  assert.match(Rt.pollScript('1.1.1.1'), /\[JjTrace\]::Round\('1\.1\.1\.1'\)/)
  assert.equal(Rt.parseLine('JJROUTE:{"d":0,"h":[[1,null,null]]}').d, null)
  assert.equal(Rt.parseLine('nope'), null)
  assert.equal(Rt.parseMtu('JJMTU:{"payload":1464}'), 1492)
  assert.equal(Rt.parseMtu('JJMTU:{"payload":null}'), null)
})
test('mtu: runs the probe against the resolved address', async () => {
  const h = harness()
  const add = await h.svc.serverAdd('203.0.113.9:30120')
  assert.deepEqual(await h.svc.mtu(add.server.id), { ok: true, mtu: 1492 })
})

// ── mods, logs, sessions, cache, legacy ────────────────────────────────────────────
test('mods: anchored names only, no content reading', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-mods-'))
  for (const f of ['ScriptHookV.dll', 'thickenbolt.txt', 'enbseries.ini', 'dinput8.dll', 'ReShade.ini', 'trainer.asi']) fs.writeFileSync(path.join(dir, f), 'MZ DirectInput8Create')
  const r = Mods.scan({ fs, path }, { plugins: [dir], gta: null })
  assert.deepEqual(r.found.map(f => f.file).sort(), ['ReShade.ini', 'ScriptHookV.dll', 'enbseries.ini', 'trainer.asi'])
  assert.equal(r.found[0].sev, 'high')
})
test('logs: newest CitizenFX log, tail only, signatures from the text that is there', async () => {
  const h = harness()
  fs.mkdirSync(path.join(h.p.app, 'logs'), { recursive: true })
  fs.writeFileSync(path.join(h.p.app, 'logs', 'CitizenFX_log_1.log'), 'old\n')
  fs.writeFileSync(path.join(h.p.app, 'logs', 'CitizenFX_log_2.log'), 'start\nDXGI_ERROR_DEVICE_HUNG happened\nwarning: slow\nfine\n')
  fs.utimesSync(path.join(h.p.app, 'logs', 'CitizenFX_log_1.log'), new Date(Date.now() - 60000), new Date(Date.now() - 60000))
  const r = await h.svc.logs()
  assert.equal(r.ok, true); assert.equal(r.file, 'CitizenFX_log_2.log')
  assert.deepEqual(r.found.map(f => f.id), ['gpu-removed'])
  assert.equal(r.lines.find(l => /warning/.test(l.text)).sev, 'warn')
  assert.equal(Sig.scan(Sig.parse('all quiet')).length, 0)
})
test('sessions: the network track is stored per second and joined to a frame session by time', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-sess-'))
  let t = 1000, tick = null
  const s = Sess.create({ fs, path, dir, now: () => t, tcp: async () => 30, setTimer: fn => { tick = fn; return 1 }, clearTimer: () => {} })
  assert.equal(s.begin(null).ok, false)
  s.begin({ host: 'h.example.com', port: 30120, name: 'X' })
  return (async () => {
    for (let i = 0; i < 12; i++) await tick()
    t = 20000
    const rec = s.end()
    assert.equal(rec.net.rtt.length, 12)
    assert.equal(s.list().length, 1)
    assert.equal(s.get(rec.id).server.host, 'h.example.com')
    assert.equal(s.get('../../x'), null)
    assert.ok(Sess.join(rec, [{ startedAt: 5000, durationSec: 30 }]))
    assert.equal(Sess.join(rec, [{ startedAt: 900000, durationSec: 30 }]), null)
  })()
})
test('sessionList + session: a FiveM frame session gets its hitches attributed and the network track offset', async () => {
  const bins = Array.from({ length: 30 }, () => ({ fps: 60, maxMs: 20, frames: 60 })); bins[10] = { fps: 20, maxMs: 200, frames: 20 }
  const rec = { id: 'abc', game: { id: 'fivem', name: 'FiveM' }, startedAt: 10000, durationSec: 30, bins, series: { 'gpu0.load': new Array(30).fill(99) }, seconds: 30, summary: { avgFps: 55 }, hist: [], edges: [] }
  const h = harness({ recorderRows: [{ id: 'abc', game: rec.game, startedAt: 10000, durationSec: 30, summary: rec.summary, hasTelemetry: true }, { id: 'zzz', game: { id: 'cs2', name: 'CS2' }, startedAt: 10000, durationSec: 30 }], recorderSessions: { abc: { session: rec } } })
  const list = h.svc.sessionList()
  assert.deepEqual(list.sessions.map(s => s.id), ['abc'])
  const s = h.svc.session('abc')
  assert.equal(s.analysis.hitches[0].primary, 'gpu-bound')
  assert.equal(s.net, null)
  assert.equal(h.svc.session('nope').error, 'unknown')
})
test('cache: refused while the game runs; legacy restore only knows the retired ids', async () => {
  const g = harness({ running: true })
  assert.equal((await g.svc.cacheClear()).error, 'game-running')
  const h = harness({ legacy: ['fivem-network', 'tcp-ack', 'fivem-fso'] })
  assert.deepEqual(h.svc.legacy().legacy, ['fivem-network', 'fivem-fso'])
  assert.equal((await h.svc.legacyRestore('rm -rf')).error, 'unknown')
  assert.equal((await h.svc.legacyRestore('fivem-network')).ok, true)
})

// ── route memory, trace guard, fit check, session extras ────────────────────────────
test('route: an automatic start is refused while the game runs, an explicit one is not, and the game starting stops a running trace', async () => {
  const h = harness({ running: true })
  const add = await h.svc.serverAdd('203.0.113.9:30120')
  assert.equal((await h.svc.routeStart(add.server.id)).error, 'game-running'); assert.equal(h.log.spawned.length, 0)
  assert.equal((await h.svc.routeStart(add.server.id, { force: true })).ok, true)
  assert.equal(h.svc.routeSnapshot().running, true)
  h.svc.gameStarted()
  assert.equal(h.svc.routeSnapshot().running, false)
  h.svc.gameEnded()                                  // the session timer must not outlive the test
})
test('route memory: a finished trace of enough rounds is remembered per server, short ones are not', async () => {
  const h = harness()
  const add = await h.svc.serverAdd('203.0.113.9:30120')
  await h.svc.routeStart(add.server.id)
  h.log.spawned[0].stdout.emit('data', Buffer.from('JJROUTE:{"d":2,"h":[[1,"192.168.1.1",1.2],[2,"203.0.113.9",20.5]]}\n'))
  h.svc.routeStop()
  assert.equal(h.svc.routeHistory(add.server.id).entries.length, 0)            // 1 round: not remembered
  await h.svc.routeStart(add.server.id)
  for (let i = 0; i < 35; i++) h.log.spawned[1].stdout.emit('data', Buffer.from('JJROUTE:{"d":2,"h":[[1,"192.168.1.1",1.2],[2,"203.0.113.9",20.5]]}\n'))
  h.svc.routeStop()
  const r = h.svc.routeHistory(add.server.id)
  assert.equal(r.entries.length, 1); assert.equal(r.entries[0].verdict, 'clean'); assert.equal(r.pattern.runs, 1); assert.equal(r.pattern.enough, false)
  assert.equal(h.svc.routeHistory('missing').entries.length, 0)
})
test('fitCheck: combines the server, the local builds and mods and six quick connections; read-only', async () => {
  const h = harness()
  h.deps.fitGapMs = 0
  const add = await h.svc.serverAdd('203.0.113.9:30120')
  const r = await h.svc.fitCheck(add.server.id)
  assert.equal(r.ok, true); assert.equal(r.tcp.n, 6); assert.equal(r.tcp.got, 6)
  assert.ok(r.items.some(i => i.id === 'mods-high'))                          // ScriptHookV.dll sits in the fixture's plugins folder
  assert.equal(h.log.rec.length, 0); assert.equal(h.log.cmds.length, 0)       // nothing was written or journaled
  assert.equal((await h.svc.fitCheck('missing')).error, 'unknown')
  const bare = harness({ bare: true }); bare.deps.fitGapMs = 0
  const a2 = await bare.svc.serverAdd('203.0.113.9:30120')
  assert.ok((await bare.svc.fitCheck(a2.server.id)).items.some(i => i.id === 'not-installed'))
})
test('session: carries pacing, present modes and the console coach next to the hitch list', async () => {
  const bins = Array.from({ length: 30 }, () => ({ fps: 100, maxMs: 12, frames: 100 })); bins[4] = { fps: 100, maxMs: 40, frames: 100 }
  const rec = { id: 'abc', game: { id: 'fivem', name: 'FiveM' }, startedAt: 10000, durationSec: 30, bins, series: {}, seconds: 0, summary: { avgFps: 100 }, hist: [], edges: [], presentModes: { 'Hardware: Independent Flip': 80, 'Composed: Flip': 20 } }
  const h = harness({ recorderRows: [{ id: 'abc', game: rec.game, startedAt: 10000, durationSec: 30, summary: rec.summary }], recorderSessions: { abc: rec } })
  const s = h.svc.session('abc')
  assert.equal(s.pacing.smallSpikes, 1)
  assert.deepEqual(s.modes.map(m => [m.kind, m.pct]), [['direct', 80], ['composed', 20]])
  assert.ok(Array.isArray(s.coach))
})
test('scan: an Enhanced client folder is reported, never edited', async () => {
  const h = harness()
  fs.mkdirSync(path.join(h.p.local, 'FiveM for GTAV Enhanced'), { recursive: true })
  const r = (await h.svc.scan()).report
  assert.equal(r.loc.enhanced, true); assert.ok(r.findings.some(f => f.id === 'enhanced'))
})
test('passport: groups the recorded sessions of one saved server against the rest', async () => {
  const rows = ['p1', 'p2', 'p3'].map((id, i) => ({ id, game: { id: 'fivem', name: 'FiveM' }, startedAt: 1000000 + i * 3600000, durationSec: 900, summary: { avgFps: 100 + i * 10, low1Fps: 60 }, hasTelemetry: false }))
  const h = harness({ recorderRows: rows })
  const add = await h.svc.serverAdd('203.0.113.9:30120')
  assert.equal(h.svc.passport('missing').error, 'unknown')
  assert.equal(h.svc.passport(add.server.id).passport, null)                         // no session is tagged with this server
})
test('logs: an earlier log can be picked by name from the listing; any other name falls back to the newest', async () => {
  const h = harness()
  const dir = path.join(h.p.app, 'logs'); fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'CitizenFX_log_old.log'), 'DXGI_ERROR_DEVICE_HUNG here\n'); fs.utimesSync(path.join(dir, 'CitizenFX_log_old.log'), new Date(1000), new Date(1000))
  fs.writeFileSync(path.join(dir, 'CitizenFX_log_new.log'), 'all fine\n')
  const newest = await h.svc.logs()
  assert.equal(newest.file, 'CitizenFX_log_new.log'); assert.equal(newest.files.length, 2); assert.equal(newest.found.length, 0)
  assert.equal((await h.svc.logs('CitizenFX_log_old.log')).found[0].id, 'gpu-removed')
  assert.equal((await h.svc.logs('..\..\evil.log')).file, 'CitizenFX_log_new.log')
})

// ── executables: the real install layout ───────────────────────────────────────────
const ROUND = 'JJROUTE:{"d":2,"h":[[1,"192.168.1.1",1.2],[2,"203.0.113.9",20.5]]}\n'
const feed = (proc, n) => { for (let i = 0; i < n; i++) proc.stdout.emit('data', Buffer.from(ROUND)) }
const sent = (h, ch) => h.log.emitted.filter(e => e[0] === ch).map(e => e[1])
const wait = ms => new Promise(r => setTimeout(r, ms))
const exeAt = (p, name) => path.join(p.app, 'data', 'cache', 'subprocess', name)

test('locate: the launcher beside FiveM.app and the game in data/cache/subprocess are found; .bin templates and helpers are not', async () => {
  const h = harness()
  await h.svc.apply('priority')
  assert.equal(h.log.cmds.length, 2)
  assert.ok(h.log.cmds.some(c => c.includes('FiveM_b3258_GTAProcess.exe')) && !h.log.cmds.some(c => /\.bin|Diag/.test(c)))
  const old = harness({ noGame: true })
  fs.writeFileSync(path.join(old.p.app, 'FiveM_b2802_GTAProcess.exe'), 'x')          // an older layout still works
  assert.deepEqual((await old.svc.scan()).report.loc.exes.sort(), ['FiveM.exe', 'FiveM_b2802_GTAProcess.exe'])
})
test('apply: without a game process nothing is written and nothing claims to be applied', async () => {
  const h = harness({ noGame: true })
  for (const id of ['priority', 'io-priority', 'fso']) assert.equal((await h.svc.apply(id)).error, 'no-exe', id)
  assert.equal(h.log.rec.length, 0); assert.equal(h.log.cmds.length, 0)
  const rows = (await h.svc.scan()).report.tweaks
  const prio = rows.find(t => t.id === 'priority')
  assert.equal(prio.blocked, 'no-exe'); assert.equal(prio.applied, null)
  assert.equal(rows.find(t => t.id === 'gamebar').blocked, null)
})
test('processes: a game seen running is remembered, so its settings can be applied after the file is gone', async () => {
  let on = true
  const h = harness({ noGame: true, processes: p => (on ? [{ name: 'FiveM_b3407_GTAProcess.exe', path: exeAt(p, 'FiveM_b3407_GTAProcess.exe') }] : []) })
  assert.equal((await h.svc.scan()).report.running, true)
  on = false
  const r = (await h.svc.scan()).report
  assert.equal(r.running, false)
  assert.ok(r.loc.installed && r.tweaks.every(t => !t.blocked))
  assert.equal((await h.svc.apply('priority')).ok, true)
  assert.ok(h.log.cmds.some(c => c.includes('FiveM_b3407_GTAProcess.exe')))
  assert.equal(h.state().exes.length, 1)
})
test('processes: a path outside the FiveM folder is not trusted; only the name is used', async () => {
  const h = harness({ noGame: true, processes: [{ name: 'FiveM_b3407_GTAProcess.exe', path: path.join(os.tmpdir(), 'FiveM_b3407_GTAProcess.exe') }] })
  const r = (await h.svc.scan()).report
  assert.equal(h.state().exes[0].path, null)
  assert.equal(r.tweaks.find(t => t.id === 'priority').blocked, null)
  assert.equal(r.tweaks.find(t => t.id === 'fso').blocked, 'no-exe')       // that one needs the full path
})
test('processes: an unfinished listing is "unknown", and the running check falls back', async () => {
  assert.equal(Fivem.parseProcesses(''), null)
  assert.equal(Fivem.parseProcesses('JJPR:FiveM|x'), null)
  assert.deepEqual(Fivem.parseProcesses('JJPR-END\r\n'), [])
  assert.deepEqual(Fivem.parseProcesses('JJPR:FiveM_b3258_GTAProcess|\r\nJJPR-END'), [{ name: 'FiveM_b3258_GTAProcess.exe', path: null }])
  const h = harness({ running: true, processes: () => null })
  assert.equal((await h.svc.iniWrite({ DisableNVSP: '1' })).error, 'game-running')
})
test('game start: looks for the game executable until it appears, then stops looking', async () => {
  let calls = 0
  const h = harness({ noGame: true, learnDelaysMs: [5, 5, 5], processes: () => (++calls < 2 ? [] : [{ name: 'FiveM_b3258_GTAProcess.exe', path: null }]) })
  h.svc.gameStarted()
  await wait(80)
  h.svc.gameEnded()
  assert.equal(calls, 2); assert.equal(h.state().exes[0].name, 'FiveM_b3258_GTAProcess.exe')
})

// ── verified applies and honest undo ───────────────────────────────────────────────
test('apply: reported as applied only when the read-back agrees', async () => {
  const good = await harness().svc.apply('priority')
  assert.equal(good.ok, true); assert.equal(good.verified, true); assert.deepEqual(good.tweak.coverage, { set: 2, of: 2 }); assert.equal(good.undoable.priority, true)
  const silent = await harness({ noEffect: true }).svc.apply('priority')
  assert.equal(silent.ok, false); assert.equal(silent.error, 'not-verified'); assert.equal(silent.tweak.applied, false)
})
test('scan: a new game build that is not covered shows as partly set, not applied', async () => {
  const t = (await harness({ coverage: { priority: { set: 1, of: 2 } } }).svc.scan()).report.tweaks.find(x => x.id === 'priority')
  assert.equal(t.applied, false); assert.deepEqual(t.coverage, { set: 1, of: 2 })
})
test('undo: nothing recorded is said so; undo is offered only for recorded changes still in place', async () => {
  const h = harness()
  const r = (await h.svc.scan()).report
  assert.deepEqual(r.undoable, {})                                            // fso reads as set, but this tab did not set it
  assert.equal((await h.svc.undo('fso')).error, 'nothing')
  await h.svc.apply('gamebar')
  assert.deepEqual((await h.svc.scan()).report.undoable, { gamebar: true })
  const u = await h.svc.undo('gamebar')
  assert.equal(u.ok, true); assert.equal(u.tweak.applied, false); assert.deepEqual(u.undoable, {})
})
test('undo: a file restore waits for the game to close; an admin change needs administrator rights', async () => {
  const g = harness({ running: true })
  assert.equal((await g.svc.undo('gfx')).error, 'game-running'); assert.equal(g.log.undone.length, 0)
  const h = harness({ admin: false })
  assert.equal((await h.svc.undo('priority')).error, 'admin-required'); assert.equal(h.log.undone.length, 0)
})

// ── bounded trace, build check, impact ─────────────────────────────────────────────
test('route: an automatic trace ends by itself, says so, and keeps its result and route memory', async () => {
  const h = harness({ autoRounds: 35, maxRounds: 50 })
  const id = (await h.svc.serverAdd('203.0.113.9:30120')).server.id
  assert.equal((await h.svc.routeStart(id)).max, 35)
  feed(h.log.spawned[0], 40)
  assert.equal(h.log.spawned[0].killed, true); assert.equal(sent(h, 'fivem2-route').length, 35)
  assert.deepEqual(sent(h, 'fivem2-route-done').map(d => [d.id, d.rounds, d.reason]), [[id, 35, 'limit']])
  const snap = h.svc.routeSnapshot()
  assert.equal(snap.running, false); assert.equal(snap.last.meta.id, id); assert.equal(snap.last.state.rounds, 35)
  assert.equal(h.svc.routeHistory(id).entries.length, 1)
  assert.equal((await h.svc.routeStart(id, { force: true })).max, 50)
  h.svc.routeStop(); h.svc.serverRemove(id)
  assert.equal(h.svc.routeSnapshot().last, null)
  assert.equal(Fivem.AUTO_ROUNDS, 120); assert.equal(Fivem.MAX_ROUNDS, 1800)
})
test('route: a helper that dies or a game that starts ends the trace and tells the page; a stop does not', async () => {
  const h = harness()
  const id = (await h.svc.serverAdd('203.0.113.9:30120')).server.id
  await h.svc.routeStart(id); feed(h.log.spawned[0], 6); h.log.spawned[0].emit('exit', 1)
  await h.svc.routeStart(id); h.svc.gameStarted(); h.svc.gameEnded()
  await h.svc.routeStart(id); h.svc.routeStop(); h.log.spawned[2].emit('exit', 0)
  assert.deepEqual(sent(h, 'fivem2-route-done').map(d => d.reason), ['helper-stopped', 'game'])
})
test('route: a stop that arrives while the name is still resolving wins', async () => {
  const h = harness()
  const id = (await h.svc.serverAdd('203.0.113.9:30120')).server.id
  const p = h.svc.routeStart(id, { force: true })
  h.svc.routeStop()
  assert.equal((await p).error, 'superseded'); assert.equal(h.log.spawned.length, 0)
})
test('scan: calls that overlap all get a report instead of "busy"', async () => {
  const h = harness()
  const all = await Promise.all([h.svc.scan(), h.svc.scan(), h.svc.scan()])
  assert.ok(all.every(r => r.ok && r.report.loc.installed))
})
test('fitCheck: a server build this PC has no game process for is reported, a local one is not', async () => {
  const ask = async build => {
    const h = harness(); h.deps.fitGapMs = 0
    const id = (await h.svc.serverAdd('203.0.113.9:30120')).server.id
    h.deps.transport.getJson = async url => (/info\.json/.test(url) ? { ok: true, ms: 10, data: { vars: { sv_enforceGameBuild: String(build) } } } : { ok: false })
    return (await h.svc.fitCheck(id)).items.filter(i => i.id === 'build')
  }
  assert.deepEqual((await ask(3407)).map(i => i.vars.build), [3407])
  assert.deepEqual(await ask(3258), [])
})
test('impact: compares sessions around the latest change still in place, with enough of them on both sides', () => {
  const Impact = require('../lib/fivem/impact')
  const s = (at, avg, low, frames = 5000) => ({ startedAt: at, summary: { frames, avgFps: avg, low1Fps: low } })
  const changes = [{ control: 'fivem2:ini', ts: 100, undone: false }, { control: 'fivem2:gfx', ts: 500, undone: false }, { control: 'fivem2:fso', ts: 900, undone: true }, { control: 'games:x', ts: 950, undone: false }]
  assert.deepEqual(Impact.evaluate([], [s(1, 60, 40)]), { state: 'none' })
  assert.deepEqual(Impact.latestChange(changes), { id: 'gfx', kind: 'gfx', ts: 500 })
  const need = Impact.evaluate(changes, [s(200, 60, 40), s(600, 70, 50), s(700, 70, 50, 30)])    // the 30-frame one is not a measurement
  assert.equal(need.state, 'need'); assert.equal(need.before, 1); assert.equal(need.after, 1)
  assert.equal(Impact.evaluate(changes, []).state, 'need')
  const ok = Impact.evaluate(changes, [s(200, 60, 40), s(300, 60, 40), s(600, 66, 50), s(700, 66, 50)])
  assert.equal(ok.state, 'ok'); assert.equal(ok.verdict, 'better'); assert.equal(ok.avgPct, 10); assert.equal(ok.lowPct, 25); assert.equal(ok.change.kind, 'gfx')
})
test('impact and sessions: only FiveM sessions count, never single-player GTA V', () => {
  const row = (id, game, at, avg) => ({ id, game: { id: game, name: game }, startedAt: at, durationSec: 600, summary: { frames: 9000, avgFps: avg, low1Fps: avg / 2 }, hasTelemetry: false })
  const h = harness({ changes: [{ control: 'fivem2:gamebar', ts: 5000, undone: false }], recorderRows: [row('a', 'fivem', 1000, 80), row('b', 'fivem', 2000, 80), row('g', 'gtav', 3000, 200), row('c', 'fivem', 6000, 80), row('d', 'fivem', 7000, 81)] })
  assert.deepEqual(h.svc.sessionList().sessions.map(x => x.id).sort(), ['a', 'b', 'c', 'd'])
  const r = h.svc.impact().impact
  assert.equal(r.verdict, 'same'); assert.equal(r.before, 2); assert.deepEqual(r.change, { id: 'gamebar', kind: 'tweak', ts: 5000 })
})
