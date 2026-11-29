const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs'), path = require('path')
const Latency = require('../lib/latency')
const sampler = require('../lib/latency/sampler')

const ENERGY = fs.readFileSync(path.join(__dirname, 'fixtures', 'latency', 'energy-timer.xml'), 'utf8')

const line = (t, us = 80) => sampler.MARK + JSON.stringify({ t, timer: [156250, 5000, 156250], cpu: [['0,0', 1, 1, 1, 1]],
  tr: { ok: true, lost: 0, mods: 1, d: [1, us, 'ndis.sys', 0, 0, [1, 0, 0, 0, 0, 0, 0, 0]], i: [1, 5, 'ndis.sys', 0, 0, [1, 0, 0, 0, 0, 0, 0, 0]], drv: [['ndis.sys', 1, 1, us, us, 5]], sp: [] } }) + '\n'

function harness(o = {}) {
  const calls = { spawned: [], killed: [], emitted: [], ps: [], removed: [], written: [] }
  const files = new Map()
  let now = 1000000, premium = o.premium !== false
  const store = { v: o.state || null }
  const deps = {
    pid: 777,
    runPS: async s => { calls.ps.push(s); if (o.psFail) throw new Error('x'); if (s.includes('JJLATDRV:')) return { ok: true, out: 'JJLATDRV:{"company":"C","description":"D","version":"1.2.3.4","date":"2026-01-01","path":"C:\\\\x"}' }; return { ok: true, out: 'JJLATCLEAN:2' } },
    spawnLive: req => { if (o.spawnThrows) throw new Error('no powershell'); const p = { ...req, killed: false }; calls.spawned.push(p); return { kill: () => { p.killed = true; calls.killed.push(req.session) } } },
    energyReport: async () => (o.energy === undefined ? ENERGY : o.energy),
    refreshHz: async () => (o.hz === undefined ? 165 : o.hz),
    state: { read: () => store.v, write: v => { if (o.stateFail) return false; store.v = JSON.parse(JSON.stringify(v)); return true } },
    files: { read: id => { if (!files.has(id)) throw new Error('ENOENT'); return JSON.parse(files.get(id)) }, write: (id, d) => { if (o.writeFail) throw new Error('disk'); files.set(id, JSON.stringify(d)); return true }, remove: id => { calls.removed.push(id); files.delete(id) } },
    saveDialog: async name => (o.cancel ? null : '/tmp/' + name), writeFile: async (p, text) => { if (o.exportFail) throw new Error('x'); calls.written.push({ p, text }) },
    isPremium: () => premium, now: () => now, emit: (c, p) => calls.emitted.push([c, p]),
  }
  const svc = Latency.create(deps)
  const proc = () => calls.spawned[calls.spawned.length - 1]
  const feed = (n, us) => { for (let k = 0; k < n; k++) { now += 1000; proc().onData(line(now, us)) } }
  return { svc, calls, files, store, proc, feed, tick: ms => { now += ms }, setPremium: v => { premium = v }, last: c => calls.emitted.filter(e => e[0] === c).pop() }
}
const flush = () => new Promise(r => setImmediate(r))

test('premium: every entry point refuses a free account and nothing is started', async () => {
  const h = harness({ premium: false })
  for (const r of [h.svc.status(), h.svc.liveStart(), h.svc.retry(), h.svc.captureStart({}), h.svc.setAuto(true), h.svc.list(), h.svc.get('lat-1'), h.svc.remove('lat-1'), h.svc.compare('lat-1', 'lat-2'),
    await h.svc.exportCsv('lat-1'), await h.svc.timerCulprits(), await h.svc.driverInfo('a.sys')]) assert.strictEqual(r.error, 'premium_required')
  assert.deepStrictEqual(h.svc.gameStarted({ id: 'g' }), { ok: true, recording: false })
  assert.strictEqual(h.calls.spawned.length, 0)
})

test('live: one sampler, frames stream even split across chunks, stopping kills it', async () => {
  const h = harness()
  const a = h.svc.liveStart(); assert.ok(a.ok); h.svc.liveStart(); assert.strictEqual(h.calls.spawned.length, 1)
  assert.match(h.proc().session, /^Jylli Latency 777-1$/); assert.ok(h.proc().env[sampler.SOURCE_ENV])
  const l = line(5); h.proc().onData(l.slice(0, 20)); h.proc().onData(l.slice(20) + line(6))
  assert.strictEqual(h.calls.emitted.filter(e => e[1].frame).length, 2); assert.strictEqual(h.svc.frames().length, 2)
  assert.strictEqual(h.svc.liveStart().frames.length, 2, 'a returning page gets the window')
  h.svc.liveStop(); assert.deepStrictEqual(h.calls.killed, ['Jylli Latency 777-1']); assert.strictEqual(h.svc.frames().length, 0); assert.ok(!h.svc.running())
  await flush(); assert.strictEqual(h.store.v.hz, 165, 'the refresh rate was read once and kept')
  h.svc.liveStart(); h.proc().onData(line(9)); assert.strictEqual(h.last('latency2-live')[1].hz, 165, 'and travels with the frames')
})

test('live: the watchdog stops a sampler whose page went away; a heartbeat keeps it', () => {
  const real = global.setInterval; let tick = null
  global.setInterval = fn => { tick = fn; return { unref() {} } }
  try {
    const h = harness(); h.svc.liveStart()
    h.tick(Latency.HEARTBEAT_TIMEOUT_MS - 1000); tick(); assert.ok(h.svc.running())
    h.svc.heartbeat(); h.tick(Latency.HEARTBEAT_TIMEOUT_MS - 1000); tick(); assert.ok(h.svc.running())
    h.tick(2000); tick(); assert.ok(!h.svc.running())
  } finally { global.setInterval = real }
})

test('live: a dead or impossible sampler is reported, and Retry starts a new one', () => {
  const h = harness(); h.svc.liveStart()
  h.proc().onData(sampler.MARK + '{"fatal":"compiler blocked"}\n'); assert.strictEqual(h.last('latency2-live')[1].fatal, 'compiler blocked')
  h.proc().onExit(); assert.ok(h.last('latency2-live')[1].ended); assert.ok(!h.svc.running())
  assert.ok(h.svc.retry().ok); assert.strictEqual(h.calls.spawned.length, 2); assert.strictEqual(h.proc().session, 'Jylli Latency 777-2')
  h.calls.spawned[0].onData(line(1)); assert.strictEqual(h.svc.frames().length, 0, 'the old process is ignored')
  const broken = harness({ spawnThrows: true }); const r = broken.svc.liveStart(); assert.strictEqual(r.ok, false); assert.strictEqual(r.error, 'spawn-failed')
  assert.strictEqual(broken.svc.captureStart({ minutes: 2 }).error, 'spawn-failed'); assert.ok(!broken.svc.recording())
})

test('recording: shares the sampler with the tab, outlives it, and saves a report', () => {
  const h = harness(); h.svc.liveStart()
  const r = h.svc.captureStart({ minutes: 10 }); assert.ok(r.ok); assert.strictEqual(h.calls.spawned.length, 1)
  assert.strictEqual(h.svc.captureStart({ minutes: 2 }).error, 'busy'); assert.strictEqual(h.svc.captureStart({ minutes: 7 }).error, 'bad-duration')
  h.feed(5); h.svc.liveStop(); assert.ok(h.svc.running(), 'the recording keeps the sampler')
  h.feed(10, 700)
  const s = h.svc.captureStop(); assert.ok(s.ok && s.saved); assert.strictEqual(s.saved.seconds, 15); assert.strictEqual(s.saved.maxDpcUs, 700); assert.strictEqual(s.saved.driver, 'ndis.sys')
  assert.ok(!h.svc.running(), 'nothing is left running'); assert.strictEqual(h.store.v.sessions.length, 1)
  const got = h.svc.get(s.saved.id); assert.strictEqual(got.session.report.seconds, 15); assert.strictEqual(got.session.timeline.length, 15); assert.ok(!('rows' in got.session))
  assert.strictEqual(h.last('latency2-capture')[1].saved.id, s.saved.id)
})

test('recording: ends by itself at its length and at the one hour cap; too short is not kept', () => {
  const h = harness(); h.svc.captureStart({ minutes: 2 }); h.feed(121)
  assert.ok(!h.svc.recording()); assert.strictEqual(h.store.v.sessions[0].reason, 'done'); assert.ok(h.store.v.sessions[0].seconds >= 119)
  const open = harness(); const c = open.svc.captureStart({ minutes: null }).capture; assert.strictEqual(c.until - c.startedAt, Latency.MAX_MINUTES * 60000)
  const short = harness(); short.svc.captureStart({ minutes: 2 }); short.feed(Latency.MIN_KEEP_SECONDS - 1)
  const s = short.svc.captureStop(); assert.ok(s.discarded); assert.strictEqual(short.files.size, 0)
})

test('recording: the watchdog ends a recording whose sampler went quiet; a crash saves what there is', () => {
  const real = global.setInterval; let tick = null
  global.setInterval = fn => { tick = fn; return { unref() {} } }
  try {
    const h = harness(); h.svc.captureStart({ minutes: 2 }); h.feed(20); h.tick(3 * 60000); tick()
    assert.ok(!h.svc.recording()); assert.strictEqual(h.store.v.sessions[0].seconds, 20)
  } finally { global.setInterval = real }
  const dead = harness(); dead.svc.captureStart({ minutes: 10 }); dead.feed(30); dead.proc().onExit()
  assert.strictEqual(dead.store.v.sessions[0].reason, 'interrupted'); assert.ok(!dead.svc.recording())
})

test('recording: a failed write is said, and the list does not name a file that does not exist', () => {
  const h = harness({ writeFail: true }); h.svc.captureStart({ minutes: 2 }); h.feed(20)
  const s = h.svc.captureStop(); assert.strictEqual(s.error, 'save-failed'); assert.strictEqual((h.store.v && h.store.v.sessions || []).length, 0)
  assert.strictEqual(h.last('latency2-capture')[1].ok, false)
})

test('automatic recording: only when switched on; ends with the game; never cuts a manual one', () => {
  const off = harness(); off.svc.gameStarted({ id: 'fivem', name: 'FiveM' }); assert.ok(!off.svc.recording())
  const h = harness(); assert.ok(h.svc.setAuto(true).auto)
  assert.ok(h.svc.gameStarted({ id: 'fivem', name: 'FiveM' }).recording); assert.ok(h.svc.gameStarted({ id: 'fivem', name: 'FiveM' }).recording)
  assert.strictEqual(h.calls.spawned.length, 1); h.feed(40); h.svc.gameEnded()
  assert.deepStrictEqual(h.store.v.sessions[0].tag, { type: 'game', game: 'FiveM', gameId: 'fivem' }); assert.strictEqual(h.store.v.sessions[0].reason, 'game-ended')
  h.svc.captureStart({ minutes: 30 }); assert.strictEqual(h.svc.gameStarted({ id: 'cs2', name: 'CS2' }).recording, false); h.feed(20); h.svc.gameEnded(); assert.ok(h.svc.recording(), 'the manual recording goes on')
  h.svc.captureStop()
  h.svc.gameStarted({ id: 'a', name: 'A' }); h.feed(20); h.svc.gameStarted({ id: 'b', name: 'B' }); assert.strictEqual(h.store.v.sessions[0].reason, 'game-changed'); assert.ok(h.svc.recording())
  assert.strictEqual(harness({ stateFail: true }).svc.setAuto(true).error, 'save-failed')
})

test('saved recordings: the newest 30 are kept, a missing file leaves the list, ids are checked', () => {
  const h = harness()
  for (let i = 0; i < Latency.MAX_SESSIONS + 3; i++) { h.svc.captureStart({ minutes: 2 }); h.feed(12); h.svc.captureStop(); h.tick(1000) }
  assert.strictEqual(h.store.v.sessions.length, Latency.MAX_SESSIONS); assert.strictEqual(h.calls.removed.length, 3); assert.strictEqual(h.files.size, Latency.MAX_SESSIONS)
  const id = h.store.v.sessions[0].id; h.files.delete(id)
  const r = h.svc.get(id); assert.strictEqual(r.error, 'not-found'); assert.ok(!r.sessions.some(s => s.id === id))
  assert.strictEqual(h.svc.get('../../x').error, 'not-found'); assert.strictEqual(h.svc.remove('..\\x').error, 'invalid')
  const next = h.store.v.sessions[0].id; assert.ok(h.svc.remove(next).ok); assert.ok(!h.files.has(next))
})

test('compare orders by time, whichever way round it is asked', () => {
  const h = harness()
  h.svc.captureStart({ minutes: 2 }); h.feed(40, 900); const a = h.svc.captureStop().saved
  h.tick(5000); h.svc.captureStart({ minutes: 2 }); h.feed(40, 100); const b = h.svc.captureStop().saved
  const r = h.svc.compare(b.id, a.id); assert.ok(r.ok); assert.strictEqual(r.before.id, a.id); assert.strictEqual(r.after.id, b.id); assert.strictEqual(r.result.headline, 'better')
  assert.strictEqual(h.svc.compare(a.id, a.id).error, 'not-found')
})

test('export: CSV goes where the user chose; cancel and failure are different answers', async () => {
  const run = async o => { const h = harness(o); h.svc.captureStart({ minutes: 2 }); h.feed(15); const s = h.svc.captureStop().saved; return { h, r: await h.svc.exportCsv(s.id) } }
  const ok = await run({}); assert.ok(ok.r.ok); assert.strictEqual(ok.r.rows, 15); assert.match(ok.h.calls.written[0].p, /jylli-latency-[\d-]+\.csv$/); assert.strictEqual(ok.h.calls.written[0].text.split('\r\n').length, 17)
  assert.strictEqual((await run({ cancel: true })).r.error, 'cancelled'); assert.strictEqual((await run({ exportFail: true })).r.error, 'write-failed')
})

test('timer report: single flight, refused during a recording, unread is an error', async () => {
  const h = harness(); const [a, b] = [h.svc.timerCulprits(), h.svc.timerCulprits()]; assert.strictEqual(a, b)
  const r = await a; assert.ok(r.ok); assert.strictEqual(r.requests.length, 4); assert.strictEqual(h.svc.status().timer.requests.length, 4)
  h.svc.captureStart({ minutes: 2 }); assert.strictEqual((await h.svc.timerCulprits()).error, 'recording')
  assert.strictEqual((await harness({ energy: null }).svc.timerCulprits()).error, 'unreadable')
})

test('driver facts are read once per file', async () => {
  const h = harness(); await h.svc.driverInfo('ndis.sys'); const r = await h.svc.driverInfo('NDIS.sys')
  assert.strictEqual(r.info.company, 'C'); assert.strictEqual(h.calls.ps.length, 1); assert.strictEqual((await h.svc.driverInfo('a b')).error, 'invalid')
})

test('quit saves the recording and stops the sampler; start-up removes left-behind trace sessions of others', async () => {
  const h = harness(); h.svc.liveStart(); h.svc.captureStart({ minutes: 10 }); h.feed(20); h.svc.shutdown()
  assert.strictEqual(h.store.v.sessions[0].reason, 'app-closed'); assert.ok(!h.svc.running()); assert.strictEqual(h.calls.killed.length, 1)
  assert.deepStrictEqual(await h.svc.recover(), { ok: true, removed: 2 }); assert.match(h.calls.ps[h.calls.ps.length - 1], /-ne '777'/)
  assert.deepStrictEqual(await harness({ psFail: true }).svc.recover(), { ok: false, removed: 0 })
})
