'use strict'
const test = require('node:test')
const assert = require('node:assert')
const protect = require('../lib/processes/protect')
const probe = require('../lib/processes/probe')
const actions = require('../lib/processes/actions')
const model = require('../lib/processes/model')
const Proc = require('../lib/processes/index')

test('protected list: system, security, anti-cheat and Jylli itself are refused, ordinary programs are not', () => {
  assert.equal(protect.reasonFor('explorer.exe', 900), 'system')
  assert.equal(protect.reasonFor('MsMpEng', 900), 'security')
  assert.equal(protect.reasonFor('EasyAntiCheat_EOS', 900), 'anticheat')
  assert.equal(protect.reasonFor('Jylli Tool', 900), 'self')
  assert.equal(protect.reasonFor('anything', 4), 'system')
  assert.equal(protect.reasonFor('chrome', 55, [55]), 'self')
  assert.equal(protect.reasonFor('chrome', 55, [56]), null)
  assert.equal(protect.reasonFor('obs64', 900), null)
})

test('protected list covers every name the old kill and freeze lists refused', () => {
  const old = ['system', 'idle', 'registry', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'lsm', 'svchost', 'dwm', 'fontdrvhost', 'memory compression',
    'securityhealthservice', 'msmpeng', 'nissrv', 'explorer', 'audiodg', 'sihost', 'ctfmon', 'taskhostw', 'conhost', 'wmiprvse', 'runtimebroker',
    'shellexperiencehost', 'startmenuexperiencehost', 'searchhost', 'textinputhost', 'electron', 'jylli-tool']
  for (const n of old) assert.ok(protect.isProtected(n, 900), n)
})

const sample = [
  'JJPROCMETA:8|16777216|4194304|1|1',
  'JJPROC2:100|chrome|111|80|209715200|104857600|0',
  'JJPROC2:101|chrome|112|40|104857600|52428800|0',
  'JJPROC2:200|steamwebhelper|113|8|52428800|1048576|0',
  'JJPROC2:201|steam|114||52428800|1048576|2',
  'JJPROC2:300|explorer|115|16|1048576|1048576|0',
  'JJPROC2:400|mystery|116|400|1048576|1048576|1',
  'JJPROCEND',
].join('\r\n')

test('probe parser: core-normalised CPU, megabytes, and an unfinished output is rejected', () => {
  const r = probe.parse(sample)
  assert.equal(r.cores, 8); assert.equal(r.admin, true); assert.equal(r.cpuOk, true)
  assert.equal(r.totalMB, 16384); assert.equal(r.usedMB, 12288)
  const c = r.procs.find(p => p.pid === 100)
  assert.deepEqual([c.cpu, c.ws, c.priv, c.sus, c.st], [10, 200, 100, 0, '111'])
  assert.equal(r.procs.find(p => p.pid === 201).cpu, null)
  assert.equal(r.procs.find(p => p.pid === 400).cpu, 50)
  assert.equal(probe.parse(sample.replace('JJPROCEND', '')), null)
  assert.equal(probe.parse(''), null)
  assert.equal(probe.parse('JJPROCMETA:8|1|1|1|0\nJJPROCEND'), null)
  const noCpu = probe.parse(sample.replace('|1|1\r\n', '|0|0\r\n'))
  assert.equal(noCpu.cpu, null); assert.ok(noCpu.procs.every(p => p.cpu === null))
})

test('action script: names are quoted, bad pids dropped, only known modes', () => {
  const s = actions.actionScript('kill', [{ pid: 123, name: "o'brien ’x.exe", st: '99' }, { pid: 3 }, { pid: 'x' }, { pid: 5.5 }])
  assert.ok(s.includes("o''brien ’’x"))
  assert.equal((s.match(/\\?"id":/g) || []).length, 1)
  assert.ok(!s.includes('NtSuspendProcess'.concat('($h) | Out-Null')))
  assert.throws(() => actions.actionScript('delete', []))
  assert.ok(actions.actionScript('freeze', [{ pid: 10 }]).includes('NtSuspendProcess'))
})

test('action parser reads every status and ignores noise', () => {
  const m = actions.parse('noise\r\nJJACT:KILLED|10|a b|55\r\nJJACT:GONE|11\r\nJJACT:DENIED|12|c|\r\nJJACT:WHAT|13')
  assert.deepEqual(m.get(10), { status: 'killed', name: 'a b', st: '55' })
  assert.equal(m.get(11).status, 'gone'); assert.equal(m.get(12).status, 'denied'); assert.equal(m.size, 3)
})

const decorated = () => probe.parse(sample).procs.map(p => ({ ...p, prot: protect.reasonFor(p.name, p.pid), frozen: p.sus === 2 ? 'other' : null }))

test('model: instances and helpers of one program are one row', () => {
  const g = model.group(decorated())
  const chrome = g.find(x => x.appId === 'chrome')
  assert.equal(chrome.count, 2); assert.equal(chrome.cpu, 15); assert.equal(chrome.ram, 300); assert.equal(chrome.targets.length, 2); assert.equal(chrome.pid, 100)
  const steam = g.find(x => x.appId === 'steam')
  assert.equal(steam.count, 2); assert.equal(steam.frozen, null)
  const ex = g.find(x => x.name === 'explorer')
  assert.equal(ex.prot, 'system'); assert.equal(ex.targets.length, 0)
  assert.equal(model.rows(decorated(), 'all').length, 6)
})

test('model: sort and filter', () => {
  const g = model.group(decorated())
  assert.equal(model.sort(g, 'cpu', -1)[0].name, 'mystery')
  assert.equal(model.sort(g, 'ram', -1)[0].appId, 'chrome')
  assert.equal(model.sort(g, 'name', 1)[0].appId, 'chrome')
  assert.equal(model.filter(g, 'chrome').length, 1)
  assert.equal(model.filter(g, '400')[0].name, 'mystery')
  assert.equal(model.filter(g, 'google', r => (r.appId === 'chrome' ? 'Google Chrome' : r.name)).length, 1)
  assert.equal(model.filter(g, 'zzz').length, 0)
  assert.equal(model.filter(g, '  ').length, g.length)
})

test('model: the rail lists frozen programs first, then busy ones it may freeze', () => {
  const procs = decorated()
  procs.find(p => p.pid === 200).frozen = 'jylli'
  const rail = model.hogs(model.group(procs))
  assert.equal(rail[0].appId, 'steam')
  assert.ok(rail.some(r => r.name === 'mystery'))
  assert.ok(!rail.some(r => r.name === 'explorer'), 'protected programs are never offered')
})

test('model: the old get-processes shape keeps busy small programs', () => {
  const procs = Array.from({ length: 100 }, (_, i) => ({ pid: 1000 + i, name: 'p' + i, st: '1', cpu: 0, ws: 1000 - i }))
  procs.push({ pid: 5000, name: 'tiny-hog', st: '2', cpu: 40, ws: 1 })
  const l = model.legacy(procs)
  assert.equal(l.length, 81)
  assert.deepEqual(l.find(x => x.Id === 5000), { Name: 'tiny-hog', Id: 5000, CPU: 40, RAM: 1, Path: '', St: '2' })
})

// ── service ──
function rig({ premium = true, game = false, writeOk = true, state = null } = {}) {
  const r = {
    clock: 1000000, state, calls: [], premium, game, writeOk,
    world: new Map([[100, { name: 'chrome', st: '111', sus: 0 }], [200, { name: 'spotify', st: '222', sus: 0 }], [300, { name: 'explorer', st: '333', sus: 0 }]]),
    deny: new Set(), timeout: false,
  }
  r.runPS = async script => {
    if (script.includes('JJPROCMETA')) {
      r.calls.push('probe')
      return { ok: true, out: ['JJPROCMETA:4|1000|500|1|1', ...[...r.world].map(([pid, p]) => `JJPROC2:${pid}|${p.name}|${p.st}|4|1048576|1048576|${p.sus}`), 'JJPROCEND'].join('\n') }
    }
    const mode = /\$mode = '(\w+)'/.exec(script)[1]
    const items = JSON.parse(/\$items = ConvertFrom-Json '(.*)'/.exec(script)[1])
    r.calls.push(mode + ':' + items.map(i => i.id).join(','))
    if (r.timeout) return { ok: false, out: '', err: 'timeout' }
    const out = items.map(i => {
      const p = r.world.get(i.id)
      if (!p) return `JJACT:GONE|${i.id}`
      const tail = `|${i.id}|${p.name}|${p.st}`
      if ((i.name && p.name !== i.name) || (i.st && p.st !== i.st)) return 'JJACT:MISMATCH' + tail
      if (r.deny.has(i.id)) return 'JJACT:DENIED' + tail
      if (mode === 'kill') { r.world.delete(i.id); return 'JJACT:KILLED' + tail }
      p.sus = mode === 'freeze' ? 2 : 0
      return `JJACT:${mode === 'freeze' ? 'FROZEN' : 'THAWED'}` + tail
    })
    return { ok: true, out: out.join('\n') }
  }
  r.make = () => Proc.create({
    runPS: r.runPS, now: () => r.clock, isPremium: () => r.premium, isGameRunning: () => r.game, ownPids: () => [999],
    state: { read: () => r.state, write: v => { if (!r.writeOk) return false; r.state = JSON.parse(JSON.stringify(v)); return true } },
  })
  r.svc = r.make()
  r.t = (pid, name, st) => ({ pid, name, st })
  return r
}

test('scan is shared while fresh, read less often during a game, and says when it failed', async () => {
  const r = rig()
  const [a, b] = await Promise.all([r.svc.scan(), r.svc.scan()])
  assert.equal(a.ok, true); assert.equal(b.ok, true); assert.deepEqual(r.calls, ['probe'])
  r.clock += Proc.MIN_AGE + 1; await r.svc.scan(); assert.equal(r.calls.length, 2)
  r.game = true; r.clock += Proc.MIN_AGE + 1; await r.svc.scan(); assert.equal(r.calls.length, 2)
  r.clock += Proc.GAME_AGE; await r.svc.scan(); assert.equal(r.calls.length, 3)
  await r.svc.scan({ force: true }); assert.equal(r.calls.length, 4)
  const bad = Proc.create({ runPS: async () => ({ ok: false, out: '' }), isPremium: () => true, state: { read: () => null, write: () => true } })
  assert.deepEqual(await bad.scan(), { ok: false, reason: 'read-failed', frozen: 0 })
  assert.deepEqual(await bad.legacyList(), [])
})

test('freeze: Premium only, persisted before it happens, protected refused, failures reported', async () => {
  const free = rig({ premium: false })
  assert.equal((await free.svc.freeze([free.t(100, 'chrome', '111')])).reason, 'premium_required')
  assert.deepEqual(free.calls, [])

  const r = rig()
  r.deny.add(200)
  const out = await r.svc.freeze([r.t(100, 'chrome', '111'), r.t(200, 'spotify', '222'), r.t(300, 'explorer', '333')])
  assert.equal(out.ok, false); assert.equal(out.done, 1)
  assert.deepEqual(out.results.map(x => [x.pid, x.status]).sort(), [[100, 'frozen'], [200, 'denied'], [300, 'protected']])
  assert.deepEqual(r.state.frozen.map(f => f.pid), [100])
  assert.deepEqual(r.calls, ['freeze:100,200'])

  const noDisk = rig({ writeOk: false })
  assert.equal((await noDisk.svc.freeze([noDisk.t(100, 'chrome', '111')])).reason, 'state-write-failed')
  assert.deepEqual(noDisk.calls, [])
  assert.deepEqual(noDisk.svc.frozenList(), [])
})

test('freeze that gets no answer stays on record so it can be resumed', async () => {
  const r = rig(); r.timeout = true
  const out = await r.svc.freeze([r.t(100, 'chrome', '111')])
  assert.equal(out.ok, false); assert.equal(out.results[0].status, 'failed')
  assert.deepEqual(r.state.frozen.map(f => f.pid), [100])
})

test('resume works without Premium, after a restart, and when the game ends', async () => {
  const r = rig()
  await r.svc.freeze([r.t(100, 'chrome', '111'), r.t(200, 'spotify', '222')])
  r.premium = false
  const one = await r.svc.thaw([100])
  assert.equal(one.done, 1); assert.deepEqual(r.state.frozen.map(f => f.pid), [200])
  const after = r.make()                                    // Jylli Tool restarted
  r.clock += 5000
  const rec = await after.recover()
  assert.equal(rec.done, 1); assert.ok(rec.savedMs >= 5000); assert.deepEqual(r.state.frozen, []); assert.equal(r.world.get(200).sus, 0)

  const g = rig()
  await g.svc.freeze([g.t(100, 'chrome', '111')])
  await g.svc.gameEnded()
  assert.equal(g.world.get(100).sus, 0); assert.deepEqual(g.state.frozen, [])
  const n = g.calls.length; await g.svc.gameEnded(); assert.equal(g.calls.length, n, 'nothing frozen, nothing run')
})

test('a refused resume keeps the record; a reused pid is left alone and forgotten', async () => {
  const r = rig()
  await r.svc.freeze([r.t(100, 'chrome', '111')])
  r.deny.add(100)
  assert.equal((await r.svc.thaw()).ok, false); assert.equal(r.svc.frozenList().length, 1)
  r.deny.clear(); r.world.set(100, { name: 'chrome', st: '999', sus: 0 })
  assert.equal((await r.svc.thaw()).results[0].status, 'mismatch'); assert.equal(r.svc.frozenList().length, 0)
})

test('scan drops records for closed or externally resumed processes, but not ones just made', async () => {
  const r = rig()
  await r.svc.freeze([r.t(100, 'chrome', '111'), r.t(200, 'spotify', '222')])
  let s = await r.svc.scan({ force: true })
  assert.equal(s.frozen, 2); assert.equal(s.procs.find(p => p.pid === 100).frozen, 'jylli')
  r.world.get(100).sus = 0; r.world.delete(200)
  s = await r.svc.scan({ force: true }); assert.equal(s.frozen, 2, 'too fresh to judge')
  r.clock += 5000
  s = await r.svc.scan({ force: true }); assert.equal(s.frozen, 0); assert.deepEqual(r.state.frozen, [])
})

test('kill: free, verified by the answer, protected never sent, frozen record cleared', async () => {
  const r = rig()
  await r.svc.freeze([r.t(100, 'chrome', '111')])
  r.premium = false; r.deny.add(200)
  const out = await r.svc.kill([r.t(100, 'chrome', '111'), r.t(200, 'spotify', '222'), r.t(300, 'explorer', '333'), r.t(999, 'x', '1')])
  assert.equal(out.done, 1); assert.equal(out.ok, false)
  assert.deepEqual(Object.fromEntries(out.results.map(x => [x.pid, x.status])), { 100: 'killed', 200: 'denied', 300: 'protected', 999: 'protected' })
  assert.deepEqual(r.state.frozen, [])
  assert.equal(r.calls.at(-1), 'kill:100,200')
  assert.equal((await r.svc.kill([])).reason, 'invalid')
})

test('stored records that make no sense are ignored', () => {
  const r = rig({ state: { frozen: [{ pid: 1, name: 'x' }, { pid: 'a', name: 'y' }, null, { pid: 50, name: 'ok', st: 5 }] } })
  assert.deepEqual(r.svc.frozenList().map(f => f.pid), [50])
})
