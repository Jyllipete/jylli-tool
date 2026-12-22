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
  assert.deepStrictEqual(T.leversFor('fivem'), ['powerplan', 'background'])
  assert.deepStrictEqual(T.leversFor('cs2'), ['powerplan', 'background'])
  assert.deepStrictEqual(T.leversFor('something-new'), ['powerplan', 'background'])
  assert.deepStrictEqual(T.leversFor('minecraft'), ['powerplan', 'background'])
  assert.deepStrictEqual(T.leversFor('cyberpunk'), ['powerplan', 'background', 'priority', 'cores'])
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
function rig({ gain = 0, store = {}, cap = null } = {}) {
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
    busy: () => h.busy, hot: () => false, env: () => ({ driver: '1', build: 1, hz: 165 }), emit: () => {},
  })
  /** Plays for `seconds`: one tick a second, frames at the rate the pretend PC manages. */
  h.play = async seconds => {
    for (let i = 0; i < seconds; i++) {
      h.t += 1000
      const fps = cap || 137 * (h.pc.powerplan === 'changed' ? 1 + gain : 1) * (1 + 0.003 * r.gauss())
      // a few slow frames every second, like a real game; a capped one is flat
      for (let f = 0; f < Math.round(fps); f++) h.svc.frame(1000 / fps * (!cap && f % 50 === 0 ? 1.6 : 1))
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

test('a capped game is given up on instead of judged', async () => {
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
