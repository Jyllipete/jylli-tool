'use strict'
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')
const { EventEmitter } = require('events')

const L = require('../lib/fivem/fov/limits')
const C = require('../lib/fivem/fov/control')
const Setup = require('../lib/fivem/fov/setup')
const Fov = require('../lib/fivem/fov')

const SCRIPTS = path.join(__dirname, '..', 'assets', 'fov', 'engine')
const LUA = path.join(SCRIPTS, 'PluginCache', 'WSGF_Plugins', 'Modules', 'GTAV', 'Dependencies', 'Scripts', 'GTAV.lua')
const ZIP = Buffer.from('not really a zip')
const sha = b => crypto.createHash('sha256').update(b).digest('hex')

/** A service over a temp folder. The fake engine answers the control file the way the script does. */
function rig(t, over = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-fov-'))
  const dir = path.join(root, 'fov')
  const win = path.join(root, 'win')
  for (const d of ['System32', 'SysWOW64']) { fs.mkdirSync(path.join(win, d), { recursive: true }); for (const f of L.RUNTIME_DLLS) if (!over.noRuntime) fs.writeFileSync(path.join(win, d, f), '') }
  const log = { spawned: 0, killed: [], ran: [], controls: [] }
  let stored = null, clock = 1000
  const answer = () => {
    let c; try { c = fs.readFileSync(path.join(dir, C.CONTROL), 'utf8') } catch { return }
    const k = Object.fromEntries(c.trim().split('\n').map(l => l.split('=')))
    log.controls.push(k)
    fs.writeFileSync(path.join(dir, C.STATUS), `state=${k.enable === '1' ? over.state || 'working' : 'off'}\nbeat=${k.beat}\n`)
  }
  const deps = {
    fs, path, dir, env: { SystemRoot: win }, scripts: SCRIPTS, spec: { url: 'https://example.test/fws.zip', sha256: sha(ZIP) },
    state: { read: () => stored, write: v => { stored = JSON.parse(JSON.stringify(v)) } },
    download: async (url, file) => fs.writeFileSync(file, ZIP),
    unzip: async (zip, dest) => fs.writeFileSync(path.join(dest, 'FlawlessWidescreen.exe'), 'engine'),
    lock: async () => {},
    signer: async () => ({ status: 'Valid', subject: 'CN=Microsoft Corporation, O=Microsoft Corporation, C=US' }),
    runInstaller: async f => { log.ran.push(path.basename(f)); return 0 },
    spawn: () => { log.spawned++; const c = new EventEmitter(); c.pid = 100 + log.spawned; c.kill = () => log.killed.push(c.pid); return c },
    listEngines: async () => [],
    kill: pid => log.killed.push(pid),
    isFivemRunning: async () => true,
    sleepSync: () => { if (!over.deaf) answer() },
    now: () => clock,
    tickMs: 3600000,
    ...over.deps,
  }
  const svc = Fov.create(deps)
  t.after(() => { svc.shutdown(); fs.rmSync(root, { recursive: true, force: true }) })
  const last = () => Object.fromEntries(fs.readFileSync(path.join(dir, C.CONTROL), 'utf8').trim().split('\n').map(l => l.split('=')))
  return { svc, dir, log, answer, last, advance: ms => { clock += ms }, stored: () => stored }
}
async function ready(t, over) {
  const r = rig(t, over)
  r.svc.consent('base')
  assert.equal((await r.svc.setup()).files, 'ok')
  return r
}

test('limits: values are clamped and unknown keys dropped', () => {
  const v = L.clean({ fp: 900, zoom: -900, aim: '7.6', veh: 'x', bars: 'yes', evil: 1 })
  assert.deepEqual(v, { fp: 50, zoom: -50, aim: 8, veh: 0, tp: 0, bars: true, tpOn: false })
})

test('control file: whole numbers only, and third person stays off without its own consent', () => {
  const text = C.format({ on: true, ack: true, tpAck: false, values: { tpOn: true, tp: 30, fp: 25 }, beat: 4 })
  assert.match(text, /^(?:[a-zA-Z]+=-?\d+\n)+$/)
  assert.match(text, /\ntpOn=0\ntp=0\n/)
  assert.match(C.format({ on: true, ack: true, tpAck: true, values: { tpOn: true, tp: 30 }, beat: 4 }), /\ntpOn=1\ntp=30\n/)
})

test('status file: half-written or unknown content is ignored', () => {
  assert.deepEqual(C.parseStatus('state=working\nbeat=3\n'), { state: 'working', beat: 3 })
  for (const s of ['', 'state=working\n', 'state=hacked\nbeat=1\n', 'state=off\nbeat=']) assert.equal(C.parseStatus(s), null)
})

test('script: points at FiveM, never goes past the warning by itself, and reads every control key', () => {
  const lua = fs.readFileSync(LUA, 'utf8')
  assert.match(lua, /^Process_EXEName = "FiveM\.exe"/m)
  assert.match(lua, /^Process_WindowName = "FiveM%R by Cfx\.re"/m)
  assert.match(lua, /bIgnoreWarning = c\.ack == 1/)
  assert.match(lua, /c\.enable == 1 and c\.ack == 1/)
  const added = lua.slice(lua.indexOf('Jylli Tool control'))
  for (const k of C.format({ values: {} }).trim().split('\n').map(l => l.split('=')[0])) assert.match(added, new RegExp('c\\.' + k + '\\b'), k)
})

test('settings: the engine checks for no updates and has no hotkeys', () => {
  assert.doesNotMatch(Setup.SETTINGS_XML, /(AutoCheck_\w+|AutoInstall_\w+|StartUpdateCheck)="true"/)
  assert.match(Setup.SETTINGS_XML, /EnableToggle="0" IncreaseFOV="0" DecreaseFOV="0"/)
})

test('setup: a download with the wrong hash is not unpacked', async t => {
  const r = rig(t, { deps: { download: async (u, f) => fs.writeFileSync(f, 'tampered') } })
  const res = await r.svc.setup()
  assert.equal(res.error, 'bad-hash')
  assert.equal(res.files, 'missing')
  assert.ok(!fs.existsSync(path.join(r.dir, 'FlawlessWidescreen.exe')))
})

test('setup: missing runtimes are installed only with a Microsoft signature', async t => {
  const a = rig(t, { noRuntime: true })
  assert.equal((await a.svc.setup()).files, 'ok')
  assert.deepEqual(a.log.ran, ['vcredist_x64.exe', 'vcredist_x86.exe'])
  const b = rig(t, { noRuntime: true, deps: { signer: async () => ({ status: 'NotSigned', subject: '' }) } })
  assert.equal((await b.svc.setup()).error, 'runtime-unsigned')
  assert.deepEqual(b.log.ran, [])
})

test('files: a changed or added program or script stops the start', async t => {
  const r = await ready(t)
  fs.writeFileSync(path.join(r.dir, 'version.dll'), 'planted')
  const res = await r.svc.enable(true)
  assert.equal(res.error, 'files-changed')
  assert.equal(r.log.spawned, 0)
})

test('start: nothing starts without consent', async t => {
  const r = rig(t)
  await r.svc.setup()
  const res = await r.svc.enable(true)
  assert.equal(res.error, 'no-consent')
  assert.equal(r.log.spawned, 0)
})

test('start and stop: the script is told to restore before the engine is closed', async t => {
  const r = await ready(t)
  assert.equal((await r.svc.enable(true)).on, true)
  assert.equal(r.last().enable, '1')
  r.answer(); r.svc.tick()
  assert.equal((await r.svc.status()).state, 'working')
  const res = await r.svc.enable(false)
  assert.equal(res.state, 'off')
  assert.equal(r.log.controls.at(-1).enable, '0')
  assert.deepEqual(r.log.killed, [101])
})

test('stop: an engine that never answers is still closed', async t => {
  const r = await ready(t, { deaf: true })
  await r.svc.enable(true)
  await r.svc.enable(false)
  assert.deepEqual(r.log.killed, [101])
})

test('start: no status from the script turns into failed', async t => {
  const r = await ready(t)
  await r.svc.enable(true)
  r.advance(Fov.START_MS + 1); r.svc.tick()
  const s = await r.svc.status()
  assert.equal(s.state, 'failed')
  assert.equal(s.on, false)
})

test('unsupported is only shown while FiveM is running', async t => {
  const r = await ready(t, { state: 'unsupported', deps: { isFivemRunning: async () => false } })
  await r.svc.enable(true)
  r.answer(); r.svc.tick()
  assert.equal((await r.svc.status()).state, 'waiting')
})

test('another copy of Flawless Widescreen is left alone', async t => {
  let list = []
  const r = await ready(t, { deps: { listEngines: async () => list } })
  list = [{ pid: 7, path: 'C:\\Program Files (x86)\\Flawless Widescreen\\FlawlessWidescreen.exe' }]
  const res = await r.svc.enable(true)
  assert.equal(res.error, 'other-engine')
  assert.equal(r.log.spawned, 0)
  assert.deepEqual(r.log.killed, [])
})

test('our own engine left from an earlier run is closed properly', async t => {
  let list = []
  const r = await ready(t, { deps: { listEngines: async () => list } })
  list = [{ pid: 55, path: path.join(r.dir, 'FlawlessWidescreen.exe') }]
  await r.svc.status()
  assert.deepEqual(r.log.killed, [55])
  assert.equal(r.log.controls.at(-1).enable, '0')
})

test('values are stored, and third person cannot be switched on without its consent', async t => {
  const r = await ready(t)
  assert.equal((await r.svc.set({ tpOn: true, tp: 20 })).values.tpOn, false)
  await r.svc.consent('tp')
  assert.equal((await r.svc.set({ tpOn: true })).values.tpOn, true)
  assert.equal(r.stored().values.tp, 20)
})

test('remove deletes the folder', async t => {
  const r = await ready(t)
  await r.svc.enable(true)
  const res = await r.svc.remove()
  assert.equal(res.files, 'missing')
  assert.ok(!fs.existsSync(r.dir))
  assert.deepEqual(r.log.killed, [101])
})
