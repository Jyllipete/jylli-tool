'use strict'
// The BIOS service on a fake PC: visit across a restart, reset watch, memory check, and what a free account may not do.
const test = require('node:test')
const assert = require('node:assert/strict')
const service = require('../lib/bios/index')
const probe = require('../lib/bios/probe')
const visit = require('../lib/bios/visit')
const watch = require('../lib/bios/watch')
const memcheck = require('../lib/bios/memcheck')
const ipc = require('../lib/bios/ipc')
const FIXTURE = require('./fixtures/bios/scan-am5-desktop.json')

const T0 = Date.parse('2026-12-23T10:00:00Z')

function fakePC({ premium = true } = {}) {
  const pc = { scan: JSON.parse(JSON.stringify(FIXTURE)), state: null, now: T0, premium, runs: [], emitted: [], spawned: [], commands: [] }
  pc.scan.lastBoot = T0 - 3600000
  // the fake returns already-parsed tables, so parse() is bypassed by handing them back through a marker line
  pc.svc = service.create({
    now: () => pc.now, isPremium: () => pc.premium, gameRunning: () => false,
    state: { read: () => (pc.state ? JSON.parse(pc.state) : null), write: v => { pc.state = JSON.stringify(v) } },
    runPS: async s => {
      pc.commands.push(s)
      if (s.includes('JJSINCE:')) return { out: 'JJSINCE:[{"id":41,"p":"Microsoft-Windows-Kernel-Power","t":1},{"id":19,"p":"Microsoft-Windows-WHEA-Logger","t":2}]' }
      return { out: probe.MARK + JSON.stringify(pc.scan) }
    },
    scewinDir: () => 'C:\\nowhere', audit: () => ({ list: () => [] }), snapshots: () => ({ list: () => [] }),
    latestSpeedRun: () => pc.runs[0] || null, freeMB: () => 20000, threads: () => 16, emit: (c, d) => pc.emitted.push(d),
    spawnLive: h => { pc.spawned.push(h); return { kill: () => { h.killed = true } } },
  })
  // the fake scan carries parsed tables: keep parse() from dropping them
  const real = probe.parse
  pc.restore = () => { probe.parse = real }
  probe.parse = out => { const o = real(out); if (o) o.tables = pc.scan.tables; return o }
  return pc
}
const slowMemory = pc => { for (const m of pc.scan.tables.memory) if (m.mb) m.configuredMT = 4800 }
const fastMemory = pc => { for (const m of pc.scan.tables.memory) if (m.mb) m.configuredMT = 6000 }
const reboot = pc => { pc.now += 600000; pc.scan.lastBoot = pc.now - 60000; pc.svc.invalidate() }

test('visit: planned, waiting for a restart, then judged from fresh readings', async t => {
  const pc = fakePC(); t.after(pc.restore)
  slowMemory(pc)
  let v = await pc.svc.view()
  assert.equal(v.rows.find(r => r.id === 'memory-profile').state, 'do')
  assert.ok(v.presets.find(p => p.id === 'best').items.includes('memory-profile'))
  assert.deepEqual(await pc.svc.visitPlan({ items: ['memory-profile', 'not-a-row', 'boost'] }), { ok: true })
  v = await pc.svc.view()
  assert.equal(v.visit.stage, 'ready')
  assert.deepEqual(v.visit.items.map(i => i.id), ['memory-profile'], 'a row that is already right is not part of a visit')
  pc.svc.visitRestartAsked()
  assert.equal((await pc.svc.view()).visit.stage, 'waiting')
  reboot(pc)
  v = await pc.svc.view()
  assert.equal(v.visit.stage, 'back')
  assert.equal(v.visit.results.verdict, 'none')
  fastMemory(pc); pc.svc.invalidate()
  v = await pc.svc.view()
  assert.equal(v.visit.results.verdict, 'all')
  assert.equal(v.visit.memory, true)
  await pc.svc.visitClose()
  assert.equal((await pc.svc.view()).visit, null)
  assert.equal(pc.svc.history().visits[0].verdict, 'all')
})

test('visit: results say "cannot be read" rather than "done" when the reading is gone', () => {
  const v = visit.plan([{ id: 'rebar', state: 'do', visit: true, vars: {}, changes: [] }], ['rebar'], { now: 1, lastBoot: 1 })
  assert.equal(visit.results(v, [{ id: 'rebar', state: 'unknown' }], null).verdict, 'unreadable')
  assert.equal(visit.results(v, [], null).verdict, 'unreadable')
  assert.equal(visit.results({ ...v, items: [{ id: 'x', changes: [{ key: 'k', value: '1' }] }] }, [], [{ key: 'k', current: '1' }]).verdict, 'all')
})

test('visit: nothing to do is refused, and speed runs from before the visit are not used', async t => {
  const pc = fakePC(); t.after(pc.restore)
  assert.equal((await pc.svc.visitPlan({ items: ['boost'] })).error, 'nothing_to_do')
  slowMemory(pc); pc.svc.invalidate()
  pc.runs = [{ at: T0 - 1000, pc: 'x' }]
  await pc.svc.visitPlan({ items: ['memory-profile'] })
  assert.equal(pc.svc.visitSpeed({ phase: 'before' }).error, 'no_run')
  pc.runs = [{ at: T0 + 5, pc: 'x' }]
  assert.equal(pc.svc.visitSpeed({ phase: 'before' }).ok, true)
})

test('watch: a setting that was on and is off now is reported until it returns or is dismissed', async t => {
  const pc = fakePC(); t.after(pc.restore)
  assert.deepEqual((await pc.svc.view()).lost, [])
  slowMemory(pc); pc.scan.smi.bar1MiB = 256; pc.scan.cim.biosVersion = '4100'; pc.scan.reg.BIOSVersion = '4100'; reboot(pc)
  let v = await pc.svc.view()
  assert.deepEqual(v.lost.map(l => l.id).sort(), ['memory-profile', 'rebar'])
  assert.equal(v.biosChangedFrom, '4004')
  assert.equal(pc.svc.homeFacts().lost, 2)
  pc.svc.dismissLost({ ids: ['rebar'] })
  pc.svc.invalidate()
  assert.deepEqual((await pc.svc.view()).lost.map(l => l.id), ['memory-profile'])
  fastMemory(pc); pc.svc.invalidate()
  v = await pc.svc.view()
  assert.deepEqual([v.lost, v.biosChangedFrom], [[], null])
})

test('watch: a missing reading is not a lost setting', () => {
  const saved = watch.update(null, [{ id: 'rebar', state: 'good', vars: {} }], { biosVersion: '1', now: 1 })
  assert.deepEqual(watch.update(saved, [{ id: 'rebar', state: 'unknown', vars: {} }], { biosVersion: '1', now: 2 }).lost, [])
  assert.deepEqual(watch.update(saved, [], { biosVersion: '1', now: 2 }).lost, [])
})

test('free account: sees the readings, and can plan, test, dismiss or import nothing', async t => {
  const pc = fakePC({ premium: false }); t.after(pc.restore)
  slowMemory(pc)
  const v = await pc.svc.view()
  assert.equal(v.ok, true)
  assert.equal(v.premium, false)
  assert.equal(v.rows.find(r => r.id === 'memory-profile').state, 'do')
  assert.ok(v.rows.every(r => !r.changes.length))
  assert.deepEqual([v.visit, v.lost], [null, []])
  for (const r of [await pc.svc.visitPlan({ items: ['memory-profile'] }), pc.svc.visitSpeed({ phase: 'before' }), await pc.svc.visitClose(), await pc.svc.visitSince(),
    pc.svc.dismissLost({ ids: [] }), pc.svc.memStart({ size: 'quick', passes: 1 }), pc.svc.memImport({ runs: [] })]) assert.equal(r.reason, 'premium_required')
  assert.deepEqual(pc.svc.homeFacts(), { visitBack: false, visitWaiting: false, lost: 0 })
  assert.equal(pc.spawned.length, 0)
})

test('since the visit: crashes and hardware errors are counted from the event log', async t => {
  const pc = fakePC(); t.after(pc.restore)
  slowMemory(pc)
  await pc.svc.visitPlan({ items: ['memory-profile'] })
  assert.deepEqual(await pc.svc.visitSince(), { ok: true, count: 2, hardware: 1, kinds: ['power-loss', 'whea'] })
})

test('memory check: size leaves room for Windows, progress and result are kept, cancel kills it', async t => {
  assert.equal(memcheck.plan(2500, 'quick'), null)
  assert.equal(memcheck.plan(20000, 'quick'), 2048)
  assert.ok(memcheck.plan(20000, 'most') <= 20000 - memcheck.KEEP_FREE_MB)
  const pc = fakePC(); t.after(pc.restore)
  assert.equal(pc.svc.memStart({ size: 'all', passes: 1 }).error, 'invalid_request')
  assert.equal(pc.svc.memStart({ size: 'quick', passes: 1 }).ok, true)
  assert.equal(pc.svc.memStart({ size: 'quick', passes: 1 }).error, 'busy')
  const h = pc.spawned[0]
  h.onLine('JJMEM|start|2048\nJJMEM|step|2|4|0\nJJMEM|do')
  h.onLine('ne|1|3|2048|12\n')
  h.onExit()
  assert.deepEqual(pc.emitted.map(e => e.phase || 'done'), ['start', 'step', 'done'])
  assert.deepEqual([pc.svc.history().memchecks[0].errors, pc.svc.history().memchecks[0].mb], [3, 2048])
  pc.svc.memStart({ size: 'half', passes: 3 })
  pc.svc.memCancel()
  assert.equal(pc.spawned[1].killed, true)
  pc.spawned[1].onExit()
  assert.equal(pc.svc.history().memchecks.length, 1)
})

test('IPC: every Premium handler refuses a free account before anything runs', async () => {
  const handlers = {}, ran = []
  ipc.register({ ipcMain: { handle: (n, f) => { handlers[n] = f } }, requiresPremium: () => false, isPremium: () => false,
    runPS: async () => { ran.push('ps'); return { out: '' } }, runFile: async () => { ran.push('file'); return { ok: true } },
    app: { getPath: () => require('os').tmpdir() }, dialog: {}, getWindow: () => null })
  const gated = Object.keys(handlers).filter(n => n !== 'bios2-view' && n !== 'bios2-history')
  assert.ok(gated.length >= 9)
  for (const n of gated) assert.equal((await handlers[n]({}, { action: 'plan', engine: 'hp-wmi', confirm: true, changes: [] })).reason, 'premium_required', n)
  assert.deepEqual(ran, [])
})

test('speed figures get no verdict when the after run is early or noisy, and a graphics change is marked as not measured', () => {
  const run = (noise, sinceBoot) => ({ m: { copy: { value: 1, noise } }, sinceBoot })
  const v = (after, id = 'rebar') => ({ items: [{ id }], speedBefore: run(1), speedAfter: after })
  assert.equal(visit.speedCaveat(v(run(1, 60000))), 'early')
  assert.equal(visit.speedCaveat(v(run(17, 3600000))), 'noisy')
  assert.equal(visit.speedCaveat(v(run(2, 3600000))), null)
  assert.equal(visit.judged(v(run(17)), [{ key: 'copy', verdict: 'worse' }])[0].verdict, 'unsure')
  assert.equal(visit.touchesSpeed(v(null)), false)
  assert.equal(visit.touchesSpeed(v(null, 'memory-profile')), true)
})
