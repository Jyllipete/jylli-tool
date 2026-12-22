'use strict'
// The live tuner: it must not keep what does nothing, must find a real gain, and must always put things back.
const test = require('node:test')
const assert = require('node:assert')
const T = require('../lib/auto-opti/tuner')
const Service = require('../lib/auto-opti/tuner-service')

function random(seed) {
  let s = seed
  const u = () => (s = (s * 16807) % 2147483647) / 2147483647
  return { u, gauss: () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u()) }
}
/** One simulated lever test: block-to-block noise of 1.2 % (average) and 5 % (slowest frames). */
function simulate(r, gain) {
  const pairs = []
  for (;;) {
    const block = on => ({ fps: 144 * (1 + (on ? gain : 0)) * (1 + 0.012 * r.gauss()), low: 12 / (1 + (on ? gain : 0)) * (1 + 0.05 * r.gauss()) })
    pairs.push(T.pairOf(block(true), block(false)))
    const d = T.decide(pairs)
    if (d.verdict !== 'continue') return d.verdict
  }
}

test('a lever that does nothing is kept in at most 1 % of games', () => {
  const r = random(12345)
  let kept = 0
  for (let i = 0; i < 1500; i++) if (simulate(r, 0) === 'keep') kept++
  assert.ok(kept / 1500 <= 0.01, `${kept} of 1500`)
})

test('a real 3 % gain is found almost every time', () => {
  const r = random(999)
  let kept = 0
  for (let i = 0; i < 300; i++) if (simulate(r, 0.03) === 'keep') kept++
  assert.ok(kept / 300 >= 0.85, `${kept} of 300`)
})

test('a lever that makes the game slower is never kept', () => {
  const r = random(5)
  for (let i = 0; i < 200; i++) assert.strictEqual(simulate(r, -0.03), 'drop')
})

test('only the PC around a protected or unchecked game is touched', () => {
  const around = ['powerplan', 'background', 'bgcores', 'search', 'gpupower']
  for (const id of ['fivem', 'cs2', 'something-new', 'minecraft']) assert.deepStrictEqual(T.leversFor(id), around)
  assert.deepStrictEqual(T.leversFor('cyberpunk'), [...around, 'priority', 'cores'])
  assert.deepStrictEqual(T.leversFor('fivem', ['background', 'search', 'priority']), ['background', 'search'])
})

/**
 * A lever test with delay measured too. gain: frame rate, sooner: delay. A capped game's average cannot move. Block-to-block noise:
 * 1.2 % average, 5 % slowest frames, 2 % delay.
 */
function simulateDelay(r, { gain = 0, sooner = 0, capped = false }) {
  const pairs = []
  for (;;) {
    const block = on => ({ capped, latN: 2000,
      fps: capped ? 144 : 144 * (1 + (on ? gain : 0)) * (1 + 0.012 * r.gauss()),
      low: (capped ? 7.5 : 12) / (1 + (on ? gain : 0)) * (1 + (capped ? 0.03 : 0.05) * r.gauss()),
      lat: 22 / (1 + (on ? sooner : 0)) * (1 + 0.02 * r.gauss()) })
    pairs.push(T.pairOf(block(true), block(false)))
    const d = T.decide(pairs)
    if (d.verdict !== 'continue') return d.verdict
  }
}
const kept = (seed, runs, o) => { const r = random(seed); let n = 0; for (let i = 0; i < runs; i++) if (simulateDelay(r, o) === 'keep') n++; return n / runs }

test('with delay measured, a lever that does nothing is still kept in at most 1 % of games', () => {
  for (const capped of [false, true]) {
    const share = kept(777, 1500, { capped })
    assert.ok(share <= 0.01, `capped ${capped}: ${share}`)
  }
})

test('a lever that only puts frames on screen sooner is found, capped or not', () => {
  for (const capped of [false, true]) {
    const share = kept(2024, 300, { sooner: 0.05, capped })
    assert.ok(share >= 0.85, `capped ${capped}: ${share}`)
  }
})

test('a real frame-rate gain is still found when delay is measured alongside it', () => {
  const share = kept(31, 300, { gain: 0.03, sooner: 0.01 })
  assert.ok(share >= 0.8, String(share))
})

test('a lever that adds delay is not kept for a little more frame rate', () => {
  assert.strictEqual(kept(9, 200, { gain: 0.015, sooner: -0.08 }), 0)
})

test('delay readings decide whether a capped block counts', () => {
  const frames = Array.from({ length: 1200 }, () => 1000 / 60)
  const measured = T.blockStats(frames, Array.from({ length: 1200 }, () => 25))
  assert.strictEqual(T.blockProblem(measured, { hz: 165 }), null)
  assert.strictEqual(T.isCapped(measured, { hz: 165 }), true)
  assert.strictEqual(measured.lat, 25)
  assert.strictEqual(T.blockProblem(T.blockStats(frames, [25, 25]), { hz: 165 }), 'capped')
  assert.strictEqual(T.pairOf(measured, T.blockStats(frames)).lat, null)
})

test('capped, menu and overheated blocks say nothing', () => {
  const at = (fps, n = 2000) => T.blockStats(Array.from({ length: n }, () => 1000 / fps))
  assert.strictEqual(T.blockProblem(at(60), { hz: 165 }), 'capped')
  assert.strictEqual(T.blockProblem(at(300), { usualFps: 140 }), 'not-playing')
  assert.strictEqual(T.blockProblem(at(140, 50), {}), 'few-frames')
  assert.strictEqual(T.blockProblem(at(137), { hz: 165, hot: true }), 'hot')
  assert.strictEqual(T.blockProblem(at(137), { hz: 165 }), null)
})

// ── the service on a pretend PC ──
function rig({ gain = 0, sooner = null, store = {}, cap = null, env = { driver: '1', build: 1, hz: 165 } } = {}) {
  const r = random(42)
  const h = { t: 0, busy: null, pc: { powerplan: 'balanced', background: 'normal' }, store, log: [] }
  h.svc = Service.create({
    now: () => h.t, rng: r.u,
    store: { load: () => JSON.parse(JSON.stringify(h.store)), save: v => { h.store = JSON.parse(JSON.stringify(v)) } },
    actions: {
      available: async () => ['powerplan', 'background'],
      capture: async lever => ({ was: h.pc[lever] }),
      apply: async lever => { h.pc[lever] = 'changed'; h.log.push(lever); return true },
      restore: async (lever, token) => { h.pc[lever] = token.was; return true },
    },
    busy: () => h.busy, hot: () => false, env: () => env, emit: () => {},
  })
  /** Plays for `seconds`: one tick a second, frames at the rate the pretend PC manages. */
  h.play = async seconds => {
    for (let i = 0; i < seconds; i++) {
      h.t += 1000
      const fps = cap || 137 * (h.scale || 1) * (h.pc.powerplan === 'changed' ? 1 + gain : 1) * (1 + 0.003 * r.gauss())
      // a few slow frames every second, like a real game; a capped one is flat
      for (let f = 0; f < Math.round(fps); f++) h.svc.frame(1000 / fps * (!cap && f % 50 === 0 ? 1.6 : 1))
      if (sooner != null) {
        const delay = 22 / (h.pc.powerplan === 'changed' ? 1 + sooner : 1) * (1 + 0.01 * r.gauss())
        for (let f = 0; f < 40; f++) h.svc.sample({ display: delay })
      }
      h.svc.tick()
      await h.svc.idle()
    }
  }
  return h
}
const game = { id: 'fivem', name: 'FiveM', exe: 'FiveM.exe' }
const clean = h => assert.deepStrictEqual([h.pc, h.store.dirty], [{ powerplan: 'balanced', background: 'normal' }, {}])

test('a helpful lever ends up kept and applied next time; a useless one does not', async () => {
  const h = rig({ gain: 0.05 })
  await h.svc.gameStarted(game)
  await h.play(1300)
  const levers = h.store.games.fivem.levers
  assert.strictEqual(levers.powerplan.verdict, 'keep')
  assert.strictEqual(levers.background.verdict, 'drop')
  assert.strictEqual(h.pc.powerplan, 'changed')
  await h.svc.gameEnded(); clean(h)
  await h.svc.gameStarted(game)
  await h.play(95)
  assert.strictEqual(h.pc.powerplan, 'changed')
  await h.svc.gameEnded(); clean(h)
})

test('a loading screen in the very first block does not end up in a pair', async () => {
  const h = rig()
  await h.svc.gameStarted(game)
  await h.play(91)          // settled, first block running
  h.scale = 0.55
  await h.play(20)
  h.scale = 1
  await h.play(200)
  await h.svc.gameEnded()
  const pairs = h.store.games.fivem.levers.powerplan.pairs
  assert.ok(pairs.length >= 2)
  assert.ok(pairs.every(p => Math.abs(p.avg) < 0.1), JSON.stringify(pairs.map(p => p.avg)))
})

test('a loading screen across the whole first pair is thrown away once normal play shows its level', async () => {
  const h = rig({ gain: 0.05 })
  await h.svc.gameStarted(game)
  h.scale = 0.5
  let guard = 0
  await h.play(91)
  while (!(h.store.games.fivem.levers.powerplan?.pairs?.length) && guard++ < 200) await h.play(1)
  assert.strictEqual(h.store.games.fivem.levers.powerplan.pairs.length, 1)
  h.scale = 1
  guard = 0
  const before = JSON.stringify(h.store.games.fivem.levers.powerplan.pairs[0])
  while (JSON.stringify(h.store.games.fivem.levers.powerplan.pairs[0]) === before && guard++ < 200) await h.play(1)
  assert.strictEqual(h.store.games.fivem.levers.powerplan.pairs.length, 1)
  await h.svc.gameEnded()
})

test('the game closing mid-test puts everything back and keeps the progress', async () => {
  const h = rig()
  await h.svc.gameStarted(game)
  await h.play(230)
  await h.svc.gameEnded()
  clean(h)
  assert.ok(h.store.games.fivem.levers.powerplan.pairs.length >= 2)
})

test('Pulse starting mid-test gets a clean PC', async () => {
  const h = rig()
  await h.svc.gameStarted(game)
  await h.play(100)
  h.busy = 'pulse'
  await h.play(2)
  clean(h)
  assert.strictEqual(h.svc.status().running.phase, 'paused')
})

test('after a crash the next start restores what was left on', async () => {
  const h = rig({ store: { games: {}, dirty: { powerplan: { was: 'balanced' } } } })
  h.pc.powerplan = 'changed'
  await h.svc.recover()
  clean(h)
})

test('in a capped game the lever that answers sooner is kept', async () => {
  const h = rig({ cap: 60, sooner: 0.08 })
  await h.svc.gameStarted(game)
  await h.play(1300)
  const levers = h.store.games.fivem.levers
  assert.strictEqual(levers.powerplan.verdict, 'keep')
  assert.strictEqual(levers.powerplan.capped, true)
  assert.ok(levers.powerplan.latPct > 5)
  assert.strictEqual(levers.background.verdict, 'drop')
  await h.svc.gameEnded(); clean(h)
})

test('results of the older tuner: decisions stay, what it could not judge is tried again', async () => {
  const old = { games: { fivem: { name: 'FiveM', driver: 'other', build: 1, levers: { powerplan: { verdict: 'capped' }, background: { verdict: 'keep', avgPct: 2 } } } }, dirty: {} }
  const h = rig({ store: old })
  await h.svc.gameStarted(game)
  const g = h.store.games.fivem
  assert.deepStrictEqual(Object.keys(g.levers), ['background'])
  assert.strictEqual(g.driver, '1')
  await h.svc.gameEnded(); clean(h)
})

test('a new graphics driver starts over, a driver that could not be read does not', async () => {
  const saved = () => ({ games: { fivem: { v: T.VERSION, name: 'FiveM', driver: '1', build: 1, levers: { background: { verdict: 'keep' } } } }, dirty: {} })
  for (const [driver, left] of [['2', []], [null, ['background']]]) {
    const h = rig({ store: saved(), env: { driver, build: 1, hz: 165 } })
    await h.svc.gameStarted(game)
    assert.deepStrictEqual(Object.keys(h.store.games.fivem.levers), left)
    await h.svc.gameEnded(); clean(h)
  }
})

test('a capped game is given up on when delay cannot be measured', async () => {
  const h = rig({ cap: 60 })
  await h.svc.gameStarted(game)
  await h.play(600)
  assert.strictEqual(h.store.games.fivem.levers.powerplan.verdict, 'capped')
  await h.svc.gameEnded(); clean(h)
})

const Actions = require('../lib/auto-opti/tuner-actions')

function pc() {
  const h = { plan: '381b4222-f694-41f0-9685-ff5bb260df2e', ran: [] }
  h.a = Actions.create({
    runCmd: async c => { const m = /setactive ([0-9a-f-]{36})/.exec(c); if (m) h.plan = m[1]; return { ok: true, out: `Power Scheme GUID: ${h.plan}  (x)` } },
    runPS: async s => { h.ran.push(s); return { ok: true, out: s.includes('Get-Process | Where-Object') ? 'B|10|updater|111\nB|11|discord|112\nB|12|vgtray|113\nB|13|Minecraft|114' : 'E|10' } },
    onBattery: () => false, corePlans: () => ({ kinds: [] }), pinnedRule: () => false, pin: async () => ({ ok: false }), unpin: async () => ({ ok: true }),
  })
  return h
}

test('the power plan goes back to what it was, unless the player changed it meanwhile', async () => {
  const h = pc()
  const t = await h.a.capture('powerplan', game)
  await h.a.apply('powerplan', game, t)
  assert.strictEqual(h.plan, Actions.HIGH)
  await h.a.restore('powerplan', t)
  assert.strictEqual(h.plan, '381b4222-f694-41f0-9685-ff5bb260df2e')
  await h.a.apply('powerplan', game, t)
  h.plan = 'a1841308-3541-4fab-bc81-f71556f20b4a'
  await h.a.restore('powerplan', t)
  assert.strictEqual(h.plan, 'a1841308-3541-4fab-bc81-f71556f20b4a')
})

test('voice chat, anti-cheat and the game itself are never slowed down', async () => {
  const t = await pc().a.capture('background', { id: 'minecraft', exe: 'Minecraft.exe' })
  assert.deepStrictEqual(t.list.map(p => p.name), ['updater'])
})

test('program names from a saved token cannot run code', () => {
  const s = Actions.ecoScript([{ pid: 5, name: "a'; Remove-Item x; '", st: '1' }, { pid: 6, name: 'b', st: "1'; calc" }], true)
  assert.ok(s.includes("n='a''; Remove-Item x; '''"))
  assert.ok(!s.includes('calc'))
})

// ── the levers added with delay measuring ──
function pc2({ optIn = true, service = 'Running', limit = 200 } = {}) {
  const h = { service, limit, active: false, ran: [] }
  h.a = Actions.create({
    bgCoresVerified: true, bgMask: () => ({ mask: '240' }), powerOptIn: () => optIn,
    power: {
      get: async () => ({ supported: true, needsAdmin: false, active: h.active, current: h.limit, default: 200, max: 250 }),
      set: async req => { assert.strictEqual(req.confirmAboveDefault, true); assert.strictEqual(req.record(), null); h.limit = req.watts; h.active = true; return { ok: true } },
      reset: async (via, recorder) => { assert.strictEqual(recorder(), null); h.limit = 200; h.active = false; return { ok: true } },
    },
    runCmd: async () => ({ ok: true, out: '' }),
    runPS: async s => {
      h.ran.push(s)
      if (s.includes('Get-Process | Where-Object')) return { ok: true, out: 'B|10|updater|111\nB|11|discord|112' }
      if (s.includes("Write-Output ('A|'")) return { ok: true, out: 'A|10|65535' }
      if (s.includes('Stop-Service')) { h.service = 'Stopped'; return { ok: true, out: 'JJSVC:WSearch' } }
      if (s.includes('Start-Service')) { h.service = 'Running'; return { ok: true, out: 'JJSVC-UP:WSearch' } }
      if (s.includes('.Status')) return { ok: true, out: h.service }
      return { ok: true, out: 'E|10' }
    },
    onBattery: () => false, corePlans: () => ({ kinds: [] }), pinnedRule: () => false, pin: async () => ({ ok: false }), unpin: async () => ({ ok: true }),
  })
  return h
}
// what a restart reads back: the token alone, from disk
const saved = t => JSON.parse(JSON.stringify(t))

test('background programs move to the other cores and get their own processors back', async () => {
  const h = pc2()
  const t = await h.a.capture('bgcores', game)
  assert.deepStrictEqual(t, { mask: '240', list: [{ pid: 10, name: 'updater', st: '111', aff: '65535' }] })
  assert.strictEqual(await h.a.apply('bgcores', game, t), true)
  assert.ok(h.ran[h.ran.length - 1].includes("to=[int64]'240'"))
  assert.strictEqual(await h.a.restore('bgcores', saved(t)), true)
  assert.ok(h.ran[h.ran.length - 1].includes("to=[int64]'65535'"))
})

test('moving to other cores stays off until it has run on such a CPU', async () => {
  assert.strictEqual(Actions.BGCORES_VERIFIED, false)
  const a = Actions.create({ bgMask: () => ({ mask: '240' }), runPS: async () => ({ ok: true, out: '' }), runCmd: async () => ({ out: '' }), onBattery: () => false, corePlans: () => ({ kinds: [] }) })
  assert.ok(!(await a.available()).includes('bgcores'))
})

test('Windows Search is paused only when it runs, and started again', async () => {
  const h = pc2()
  const t = await h.a.capture('search', game)
  await h.a.apply('search', game, t)
  assert.strictEqual(h.service, 'Stopped')
  assert.strictEqual(await h.a.restore('search', saved(t)), true)
  assert.strictEqual(h.service, 'Running')
  assert.strictEqual(await pc2({ service: 'Stopped' }).a.capture('search', game), null)
})

test('the power limit is raised only with consent and from the default, and put back', async () => {
  assert.strictEqual(await pc2({ optIn: false }).a.capture('gpupower', game), null)
  assert.strictEqual(await pc2({ limit: 180 }).a.capture('gpupower', game), null)
  assert.ok(!(await pc2({ optIn: false }).a.available()).includes('gpupower'))
  const h = pc2()
  const t = await h.a.capture('gpupower', game)
  await h.a.apply('gpupower', game, t)
  assert.strictEqual(h.limit, 250)
  assert.strictEqual(await h.a.restore('gpupower', saved(t)), true)
  assert.strictEqual(h.limit, 200)
  await h.a.apply('gpupower', game, t)
  h.limit = 220                                   // the player moved it meanwhile: it is theirs
  await h.a.restore('gpupower', saved(t))
  assert.strictEqual(h.limit, 220)
})
