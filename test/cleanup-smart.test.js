'use strict'
// The smart finds on a made-up PC: what each finder may take, what it must leave, and that what was moved comes back.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const Disk = require('../lib/cleanup/disk')
const Hold = require('../lib/cleanup/hold')
const Exclude = require('../lib/cleanup/exclude')
const Engine = require('../lib/cleanup/engine')
const cleanup = require('../lib/cleanup')
const drivers = require('../lib/cleanup/finders/drivers')
const duplicates = require('../lib/cleanup/finders/duplicates')
const leftovers = require('../lib/cleanup/finders/leftovers')
const stays = require('../lib/cleanup/stays')

const DAY = 86400000, MB = 1048576
const mem = v => ({ read: () => v, write: x => { v = x } })

function pc() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-pc-'))
  const user = path.join(root, 'Users', 'me'), local = path.join(user, 'AppData', 'Local')
  const env = { USERPROFILE: user, LOCALAPPDATA: local, APPDATA: path.join(user, 'AppData', 'Roaming'), TEMP: path.join(local, 'Temp'), ProgramData: path.join(root, 'ProgramData'), SystemRoot: path.join(root, 'Windows'), SystemDrive: root }
  const put = (p, size = 10, daysOld = 0, fill = 0) => {
    fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.alloc(size, fill))
    if (daysOld) { const t = new Date(Date.now() - daysOld * DAY); fs.utimesSync(p, t, t) }
    return p
  }
  return { root, env, put, at: (...p) => path.join(root, ...p), done: () => fs.rmSync(root, { recursive: true, force: true }) }
}

test('app caches are found by what is in them; sign-ins and a folder that only has the name stay', async () => {
  const t = pc(), app = path.join(t.env.APPDATA, 'obsidian')
  t.put(path.join(app, 'Cache', 'Cache_Data', 'index'), 100); t.put(path.join(app, 'Cache', 'Cache_Data', 'data_0'), 2 * MB)
  t.put(path.join(app, 'Code Cache', 'js', 'a'), MB)
  t.put(path.join(app, 'Local Storage', 'leveldb', '000003.log'), 2 * MB)
  t.put(path.join(t.env.LOCALAPPDATA, 'MyGame', 'ShaderCache', 'my-save.sav'), 3 * MB)
  const disk = Disk.create({}); await disk.scan([t.root])
  const found = await require('../lib/cleanup/finders/appcaches').run({ disk, env: t.env, covered: [] })
  assert.deepStrictEqual(found.map(f => f.name), ['obsidian'])
  assert.ok(found[0].paths.every(p => !/Local Storage|MyGame/i.test(p)))
  t.done()
})

test('stale Temp folders are moved aside whole and come back; fresh and excluded ones stay', async () => {
  const t = pc()
  t.put(path.join(t.env.TEMP, 'old-job', 'shot.png'), 6 * MB, 30)
  t.put(path.join(t.env.TEMP, 'mine', 'thesis.docx'), 6 * MB, 30)
  t.put(path.join(t.env.TEMP, 'active', 'x.bin'), 6 * MB, 1)
  const disk = Disk.create({}); await disk.scan([t.root])
  const excluded = [path.join(t.env.TEMP, 'mine')]
  const hold = Hold.create({ env: t.env, store: mem([]), root: () => t.at('Held') })
  const engine = Engine.create({ env: t.env, disk, hold, exclude: Exclude.create(mem(excluded)), runPS: async () => ({ out: '' }), memory: mem({}), temp: t.root })
  const finds = await engine.find({ premium: true })
  const temp = finds.find(f => f.finder === 'temp')
  assert.deepStrictEqual(temp.paths.map(p => path.basename(p)), ['old-job'])
  const [r] = await engine.perform([temp])
  assert.strictEqual(r.heldBytes, 6 * MB); assert.strictEqual(r.freed, 0, 'held space is not counted as freed')
  assert.ok(!fs.existsSync(path.join(t.env.TEMP, 'old-job')))
  const back = await engine.restore(r.batch)
  assert.ok(back.ok && fs.existsSync(path.join(t.env.TEMP, 'old-job', 'shot.png')))
  assert.strictEqual(hold.list().length, 0)
  t.done()
})

test('the holding area: protected folders are refused, expiry frees, a half-done move is recovered', async () => {
  const t = pc()
  let time = Date.now()
  const store = mem([])
  const hold = Hold.create({ env: t.env, store, root: () => t.at('Held'), now: () => time })
  t.put(path.join(t.env.USERPROFILE, 'Documents', 'a.txt'), 5); t.put(t.at('Windows', 'System32', 'a.dll'), 5); t.put(t.at('apps', 'old', 'f.bin'), 100)
  const no = await hold.move([path.join(t.env.USERPROFILE, 'Documents'), t.at('Windows', 'System32'), t.env.LOCALAPPDATA])
  assert.strictEqual(no.batch, null)
  const yes = await hold.move([t.at('apps', 'old')])
  assert.strictEqual((await hold.purge()).freed, 0)
  // a move that was interrupted after the rename
  const all = store.read(); all[0].items[0].state = 'moving'; store.write(all)
  await hold.recover()
  assert.strictEqual(hold.list()[0].id, yes.batch)
  time += 15 * DAY
  await hold.purge()
  assert.strictEqual(hold.list().length, 0); assert.ok(!fs.existsSync(t.at('Held', yes.batch)))
  t.done()
})

const XML = (entries) => entries.map(([inf, ver, devices]) => `<Driver DriverName="${inf}"><OriginalName>nv_dispi.inf</OriginalName><ProviderName>NVIDIA</ProviderName><ClassName>Display</ClassName><DriverVersion>10/19/2026 ${ver}</DriverVersion>${devices ? '<Devices><Device InstanceId="PCI\\x"></Device></Devices>' : ''}</Driver>`).join('')

test('only an unused, older copy of a driver that runs a newer one counts as old', () => {
  const list = drivers.parse(XML([['oem24.inf', '32.0.16.2101'], ['oem37.inf', '32.0.16.2147', 1], ['oem40.inf', '32.0.16.3000']]))
  assert.deepStrictEqual(drivers.outdated(list).map(d => d.inf), ['oem24.inf'], 'a newer unused package may be waiting to be installed')
  assert.deepStrictEqual(drivers.outdated(drivers.parse(XML([['oem24.inf', '32.0.16.2101'], ['oem35.inf', '32.0.16.2124']]))), [], 'nothing in use: nothing is judged')
})

test('a driver is removed only after its copy exists; a declined prompt changes nothing', async () => {
  const t = pc()
  const repo = path.join(t.env.SystemRoot, 'System32', 'DriverStore', 'FileRepository')
  t.put(path.join(repo, 'nv_dispi.inf_amd64_aaa', 'big.bin'), 3 * MB)
  fs.writeFileSync(path.join(repo, 'nv_dispi.inf_amd64_aaa', 'nv_dispi.inf'), 'DriverVer = 10/19/2026, 32.0.16.2101\r\n')
  const xml = XML([['oem24.inf', '32.0.16.2101'], ['oem37.inf', '32.0.16.2147', 1]])
  const disk = Disk.create({}); await disk.scan([t.root])
  const hold = Hold.create({ env: t.env, store: mem([]), root: () => t.at('Held') })
  let approve = false, script = ''
  const engine = Engine.create({ env: t.env, disk, hold, exclude: Exclude.create(mem([])), runPS: async () => ({ out: xml }), memory: mem({}), temp: t.root,
    elevate: async s => {
      script = s
      if (!approve) return { ok: false }
      const dir = /-Path '([^']+)'/.exec(s)[1], report = /Add-Content -LiteralPath '([^']+)'/.exec(s)[1]
      fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'nv_dispi.inf'), 'copy'); fs.writeFileSync(report, 'oem24.inf 0\r\n')
      return { ok: true }
    } })
  const f = (await engine.find({})).find(x => x.finder === 'drivers')
  assert.strictEqual(f.detail.inf, 'oem24.inf'); assert.ok(f.bytes >= 3 * MB)
  const [no] = await engine.perform([f])
  assert.strictEqual(no.error, 'admin-declined'); assert.strictEqual(hold.list().length, 0)
  approve = true
  const [yes] = await engine.perform([f])
  assert.strictEqual(yes.heldBytes, f.bytes); assert.strictEqual(hold.list()[0].kind, 'driver')
  assert.ok(script.indexOf('/export-driver') < script.indexOf('/delete-driver') && !/\/force/.test(script))
  t.done()
})

test('leftovers: only programs seen installed and gone; saves are flagged; an empty program list removes nothing', async () => {
  const t = pc(), folder = path.join(t.env.APPDATA, 'SuperEditor')
  t.put(path.join(folder, 'projects', 'p.bin'), 2 * MB)
  t.put(path.join(t.env.APPDATA, 'NeverInstalledHere', 'data.bin'), 2 * MB)
  const disk = Disk.create({}); await disk.scan([t.root])
  const ctx = { disk, env: t.env, covered: [], now: Date.now() }
  const first = await leftovers.run({ ...ctx, programs: [{ name: 'SuperEditor 2.1' }, { name: 'Other Tool' }], memory: {} })
  assert.strictEqual(first.finds.length, 0)
  const none = await leftovers.run({ ...ctx, programs: [], memory: first.memory })
  assert.strictEqual(none.finds.length, 0)
  const later = await leftovers.run({ ...ctx, programs: [{ name: 'Other Tool' }], memory: first.memory })
  assert.deepStrictEqual(later.finds.map(f => [f.name, f.flags, f.preselected, f.handling]), [['SuperEditor 2.1', ['saves'], false, 'hold']])
  t.done()
})

test('identical files: the last copy of a set can never be removed', async () => {
  const t = pc()
  const a = t.put(path.join(t.env.USERPROFILE, 'Downloads', 'a.iso'), 6 * MB, 0, 3), b = t.put(path.join(t.env.USERPROFILE, 'Documents', 'b.iso'), 6 * MB, 0, 3)
  t.put(path.join(t.env.USERPROFILE, 'Downloads', 'other.iso'), 6 * MB, 0, 4)
  const disk = Disk.create({}); await disk.scan([t.root])
  const { groups } = await duplicates.search({ disk, env: t.env })
  assert.strictEqual(groups.length, 1); assert.strictEqual(groups[0].waste, 6 * MB)
  const trashed = [], trash = async p => { trashed.push(p); fs.unlinkSync(p) }
  const both = await duplicates.remove({ env: t.env }, groups, [a, b], trash)
  assert.strictEqual(both.removed.length, 0); assert.strictEqual(both.refused.length, 2)
  const one = await duplicates.remove({ env: t.env }, groups, [a, t.at('not-in-the-search')], trash)
  assert.deepStrictEqual(trashed.map(p => path.basename(p)), ['a.iso']); assert.strictEqual(one.freed, 6 * MB)
  t.done()
})

test('Premium finds are not offered without Premium, and the service runs a find only by the key it listed', async () => {
  const t = pc()
  t.put(path.join(t.env.TEMP, 'old-job', 'shot.png'), 6 * MB, 30)
  const disk = Disk.create({})
  const hold = Hold.create({ env: t.env, store: mem([]), root: () => t.at('Held') })
  const smart = Engine.create({ env: t.env, disk, hold, exclude: Exclude.create(mem([])), runPS: async () => ({ out: '' }), memory: mem({ goneapp: { name: 'Gone App', folders: [path.join(t.env.APPDATA, 'goneapp')] } }), programs: async () => [{ name: 'Still Here' }], temp: t.root })
  t.put(path.join(t.env.APPDATA, 'goneapp', 'x.bin'), 2 * MB)
  const svc = cleanup.create({ env: t.env, runPS: async () => ({ out: '' }), running: async () => new Set(), has: async () => ({}), smart })
  const model = await svc.scan({})
  assert.deepStrictEqual(model.finds.map(f => f.finder), ['temp'])
  assert.strictEqual(model.gain.stays >= 6 * MB, true)
  assert.strictEqual((await svc.run({ finds: ['temp:everything'] })).receipt.rows.length, 0)
  const out = await svc.run({ finds: ['temp:stale'] })
  assert.strictEqual(out.receipt.heldTotal, 6 * MB); assert.strictEqual(out.receipt.total, 0)
  assert.strictEqual(cleanup.receipt.historyEntry(out.receipt).per['find-temp'], 6 * MB)
  t.done()
})

test('stays gone or fills up again, said only from what is known', () => {
  assert.strictEqual(stays.judge({ finder: 'drivers' }, 5e9).back, false)
  assert.strictEqual(stays.judge({ rebuild: 'firstLaunch' }, 1e9).back, true)
  assert.deepStrictEqual(stays.judge({ rebuild: 'firstLaunch' }, 1e9, 1e6), { back: false, days: 1000 })
  assert.deepStrictEqual(stays.judge({ rebuild: 'none' }, 1e9, 5e8), { back: true, days: 2 })
})
