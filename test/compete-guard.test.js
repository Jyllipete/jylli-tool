const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const Guard = require('../lib/compete/guard')
const Protect = require('../lib/processes/protect')
const Pulse = require('../lib/pulse/plan')

test('one keep list: what is never slowed covers voice, recording, anti-cheat, audio, drivers and Jylli', () => {
  for (const n of ['Discord', 'obs64', 'EasyAntiCheat', 'vgc', 'audiodg', 'dwm', 'nvcontainer', 'NVIDIA Share', 'RadeonSoftware', 'voicemeeter8', 'Spotify', 'steam', 'FiveM_b3095_GTAProcess', 'JylliGuard', 'GameBarPresenceWriter', 'msmpeng'])
    assert.ok(Protect.keeps(n + '.exe'), n)
  for (const n of ['chrome', 'msedge', 'firefox', 'OneDrive', 'Teams', 'node']) assert.ok(!Protect.keeps(n), n)
  assert.strictEqual(Pulse.PROTECTED === undefined ? true : Pulse.PROTECTED === Protect.KEEP, true)
})

test('the patterns handed to the helper say the same as the list in the app', () => {
  const rx = Guard.keepPatterns().map(s => new RegExp(s, 'i'))
  for (const n of ['Discord', 'obs64', 'svchost', 'Memory Compression', 'nvdisplay.container', 'jylliSensor']) assert.ok(rx.some(r => r.test(n)), n)
  assert.ok(!rx.some(r => r.test('chrome')))
})

function fake() {
  const spawned = []
  const spawn = (exe, args) => {
    const p = new EventEmitter()
    p.stdout = new EventEmitter(); p.stderr = new EventEmitter()
    p.sent = []
    p.stdin = Object.assign(new EventEmitter(), { writable: true, write: t => { p.sent.push(t.trim()); if (t.trim() === 'stop') setImmediate(() => { p.stdout.emit('data', Buffer.from('{"t":"end","restored":2,"left":0,"failed":0,"acts":[{"n":"chrome","times":1,"seconds":30,"cpu":12,"io":0}]}\n')); p.emit('close', 0) }) }, end: () => {} })
    p.kill = () => p.emit('close', 1)
    p.args = args; spawned.push(p)
    setImmediate(() => p.emit('spawn'))
    return p
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-guard-'))
  const ticks = []
  const g = Guard.create({ spawn, fs, path, exe: __filename, dir, parentPid: 111, onTick: t => ticks.push(t) })
  return { g, spawned, dir, ticks }
}

test('start passes the game, the app and the keep list; output is read line by line; stop returns the report', async () => {
  const f = fake()
  assert.strictEqual(await f.g.start({ pid: 4242 }, { act: true, gameDir: 'D:\\Games\\x' }), true)
  const p = f.spawned[0]
  assert.deepStrictEqual(p.args.slice(0, 5), ['--run', '--game', '4242', '--parent', '111'])
  assert.ok(p.args.includes('--act'))
  const cfg = JSON.parse(fs.readFileSync(path.join(f.dir, 'guard.json'), 'utf8'))
  assert.ok(cfg.keep.length > 5); assert.strictEqual(cfg.gameDir, 'D:\\Games\\x')
  p.stdout.emit('data', Buffer.from('{"t":"act","n":"chrome","why":"cpu"}\n{"t":"tick","cpu":12,"io":0,"held":3,"top":[{"n":"chrome","cpu":12}]}\n{"t":"ti'))
  p.stdout.emit('data', Buffer.from('ck","cpu":0,"io":0,"held":3,"top":[]}\n'))
  assert.strictEqual(f.g.acted(), 1)
  assert.strictEqual(f.ticks.length, 2)
  f.g.setActing(false)
  assert.ok(p.sent.includes('off'))
  const report = await f.g.stop()
  assert.strictEqual(report.restored, 2)
  assert.strictEqual(report.acts[0].n, 'chrome')
  assert.strictEqual(await f.g.stop(), null)
})

test('watching only has no --act; a missing helper says so', async () => {
  const f = fake()
  await f.g.start({ pid: 7 }, { act: false })
  assert.ok(!f.spawned[0].args.includes('--act'))
  await f.g.stop()
  const none = Guard.create({ spawn: () => { throw new Error('x') }, fs, path, exe: path.join(os.tmpdir(), 'no-such.exe'), dir: os.tmpdir(), parentPid: 1 })
  assert.strictEqual(none.available(), false)
  assert.strictEqual(await none.start({ pid: 5 }, { act: true }), false)
})
