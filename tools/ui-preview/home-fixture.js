'use strict'
// Preview fixtures for Home: the REAL lib/home service and Catch up runner (index maths, facts, queue, receipts) on a synthetic PC.
// --hm-state attention (default: stale restore point, changed-back settings, open findings) | healthy (all clear) | first (nothing measured yet)
//            noadmin | game (a game is running) | runfail (the restore point cannot be made) | slowrun (long steps, to try Stop) | nogames | fail
const Home = require('../../lib/home')

const H = 3600000, DAY = 24 * H
const MB = 1048576, GB = 1073741824
const wait = ms => new Promise(r => setTimeout(r, ms))

function world(state) {
  const now = Date.now()
  const first = state === 'first', healthy = state === 'healthy'
  const finding = (id, severity, penalty) => ({ id, subsystem: 'storage', severity, penalty, vars: {} })
  const report = first ? null : {
    score: healthy ? 91 : 72, takenAt: now - (healthy ? 2 * H : 20 * DAY), tone: healthy ? 'ok' : 'warn', stats: { findings: healthy ? 1 : 4, urgent: healthy ? 0 : 1 },
    grades: healthy ? { stability: 98, storage: 92, memory: 95, cpu: 97, gpu: 90, drivers: 84, windows: 88, security: 93, network: 96, config: 81 }
      : { stability: 90, storage: 58, memory: 88, cpu: 94, gpu: 86, drivers: 71, windows: 64, security: 79, network: 91, config: 47 },
    findings: healthy ? [finding('low-1', 'low', 3)] : [finding('ssd-wear', 'high', 34), finding('drivers-old', 'medium', 12), finding('pending-reboot', 'low', 4), finding('config-x', 'low', 3)],
  }
  const tweaks = {}
  const ids = ['game-dvr', 'visual-effects', 'gpu-hwsch', 'disable-fso', 'disable-mouse-accel', 'vrr-borderless', 'disable-background-apps', 'disable-netbios', 'disable-wpad', 'power-plan', 'nagle', 'sysmain']
  const nApplied = first ? 0 : healthy ? 11 : 6
  ids.forEach((id, i) => { tweaks['tweak_' + id] = i < nApplied ? 'applied' : 'default' })
  const settings = { ...tweaks, isPremium: true }
  if (!first) settings.aom_last_run = { ts: now - (healthy ? 2 * DAY : 41 * DAY), batchId: 'b-home-1', applied: nApplied, counters: { settingsChanged: nApplied, startupRemoved: 5, tasksDisabled: 3, bytesReclaimed: 0 } }
  const map = {}; ids.forEach(id => { map[id] = { show: true, state: 'recommended' } })
  const journal = first ? [] : [
    { id: 11, batchId: 'b-home-1', ts: now - (healthy ? 2 * DAY : 41 * DAY), via: 'auto-opti', result: 'ok', action: 'apply', tweakId: 'game-dvr', changes: [{}] },
    { id: 12, batchId: 'b-home-1', ts: now - (healthy ? 2 * DAY : 41 * DAY), via: 'auto-opti', result: 'ok', action: 'apply', tweakId: 'gpu-hwsch', changes: [{}] },
    { id: 13, batchId: 'b-home-2', ts: now - 30 * H, via: 'manual', result: 'ok', action: 'apply', tweakId: 'disable-fso', changes: [{}] },
    ...(healthy ? [{ id: 21, batchId: 'b-home-4', ts: now - 3 * DAY, via: 'manual', result: 'ok', action: 'apply', control: 'debloat:app:Microsoft.YourPhone', changes: [{}] }, { id: 22, batchId: 'b-home-4', ts: now - 3 * DAY, via: 'manual', result: 'ok', action: 'apply', control: 'debloat:app:Microsoft.BingNews', changes: [{}] }] : []),
    { id: 14, batchId: 'b-home-3', ts: now - 4 * DAY, via: 'manual', result: 'ok', action: 'apply', tweakId: 'disable-netbios', changes: [{}], undoneBy: 'u1' },
  ]
  const sess = (gameId, name, ago, min, avg, low) => ({ id: 's' + Math.round(ago), game: { id: gameId, name }, startedAt: now - ago, durationSec: min * 60, summary: { frames: avg * min * 60, avgFps: avg, low1Fps: low } })
  const sessions = first ? [] : [
    sess('steam:730', 'Counter-Strike 2', 3 * H, 52, 312, 198), sess('steam:730', 'Counter-Strike 2', 2 * DAY, 41, 305, 191), sess('steam:730', 'Counter-Strike 2', 4 * DAY, 60, 334, 221), sess('steam:730', 'Counter-Strike 2', 6 * DAY, 33, 329, 216),
    sess('fivem', 'FiveM', 5 * H, 96, 118, 74), sess('fivem', 'FiveM', 3 * DAY, 130, 109, 68),
    sess('valorant', 'Valorant', 9 * DAY, 42, 238, 171),
  ]
  const games = [
    { id: 'steam:730', name: 'Counter-Strike 2', source: 'steam' }, { id: 'fivem', name: 'FiveM', source: 'fivem' }, { id: 'valorant', name: 'Valorant', source: 'riot' },
    { id: 'steam:1172470', name: 'Apex Legends', source: 'steam' }, { id: 'epic:Fortnite', name: 'Fortnite', source: 'epic' }, { id: 'steam:271590', name: 'Grand Theft Auto V', source: 'steam' }, { id: 'steam:252490', name: 'Rust', source: 'steam' },
  ]
  return {
    state, now, report, settings, map: first ? null : map, journal, healthy, first, sessions, games,
    restoreAt: first ? null : now - (healthy ? DAY : 12 * DAY), cleanupBytes: first ? 0 : healthy ? 90 * MB : 4.2 * GB,
    reverted: healthy || first ? [] : ['disable-fso', 'gpu-hwsch'], admin: state !== 'noadmin', game: state === 'game' ? { running: true, name: 'Counter-Strike 2' } : null,
  }
}

const insts = new Map()
function svc(ctx) {
  const key = (ctx.hm || 'attention') + (ctx.lang === 'fi' ? ':fi' : '')
  let o = insts.get(key)
  if (o) return o
  const state = ctx.hm || 'attention'
  const w = world(state)
  const past = w.first ? [] : Array.from({ length: 34 }, (_, i) => {
    const ago = 34 - i, v = w.healthy ? 72 + Math.round(i * 0.55 + 3 * Math.sin(i / 2)) : 61 + (i < 12 ? i : i < 22 ? 12 + Math.round((i - 12) / 2) : 17 - Math.round((i - 22) / 3))
    return { ts: w.now - ago * DAY, score: Math.min(96, v), h: null, t: null, p: null }
  })
  let disk = w.first ? null : { history: past, visit: { seenAt: w.now - 20 * H, since: null }, env: { driver: '32.0.15.6614', build: '10.0.26300.1' } }
  const service = Home.create({
    now: () => Date.now(),
    state: { read: () => disk, write: v => { disk = JSON.parse(JSON.stringify(v)) } },
    settings: () => w.settings,
    applicability: () => w.map,
    restore: () => ({ newestAt: w.restoreAt, lastCreatedAt: null }),
    diagCached: () => ({ report: w.report }),
    isAdmin: () => w.admin,
    cleanupHistory: () => (w.first ? [] : [{ ts: Date.now() - 6 * DAY, freedBytes: 3.4 * GB, itemCount: 12 }, { ts: Date.now() - 41 * DAY, freedBytes: 1.1 * GB, itemCount: 7 }]),
    cleanupScans: () => (w.first ? [] : [{ ts: Date.now() - 2 * H, sizes: { 'clean-temp': w.cleanupBytes } }]),
    cleanupLane: () => 'safe',
    regressions: () => (w.healthy || w.first ? [] : [{ gameId: 'cs2', name: 'Counter-Strike 2', since: Date.now() - 10 * H, sessions: { before: 5, after: 4 }, changed: ['driver'], drops: [{ metric: 'low1', pct: -11.4 }] }]),
    tunerGames: () => (w.healthy ? [{ name: 'FiveM', levers: [{ lever: 'powerplan', verdict: 'keep', avgPct: 3.1, lowPct: 4.4, latPct: null }] }] : []),
    debloatSummary: () => (w.first ? null : { count: w.healthy ? 14 : 3, safe: w.healthy ? 0 : 42, safeRam: 640 * MB, ts: Date.now() - 5 * DAY, ram: 900 * MB, disk: null }),
    journal: () => w.journal,
    game: () => w.game,
    driftCheck: async () => ({ checked: 6, reverted: w.reverted.slice() }),
    env: async () => ({ driver: w.healthy ? '32.0.15.6614' : '32.0.16.2147', build: '10.0.26300.1' }),
    sessions: () => w.sessions,
    checks: async () => (w.healthy || w.first ? { igpuDisplay: null } : { igpuDisplay: { monitor: 'MAG 244F', adapter: 'AMD Radeon(TM) Graphics' } }),
  })

  let stopped = false, send = () => {}
  let runDisk = null
  const slow = state === 'slowrun' ? 5 : 1
  const steps = async (n, onProgress, ms) => { for (let i = 1; i <= n; i++) { if (stopped) return false; await wait(ms * slow); onProgress({ done: i, total: n }) } return true }
  const plan = async () => {
    const snap = await service.snapshot()
    const snooze = w.settings.homeSnooze || {}
    const moves = Home.moves.rank({ ...snap.facts, now: Date.now(), dismissed: Object.keys(snooze).filter(id => snooze[id] > Date.now()) }).all
    return Home.queue.plan({ moves, facts: snap.facts })
  }
  const runner = Home.runner.create({
    state: { read: () => runDisk, write: v => { runDisk = JSON.parse(JSON.stringify(v)) } },
    emit: run => send('onHome2RunProgress', run),
    plan, game: () => !!w.game,
    restorePoint: async () => { await wait(900 * slow); if (state === 'runfail') return { ok: false, code: 'protection_off' }; w.restoreAt = Date.now(); return { ok: true } },
    checkup: async onProgress => {
      stopped = false
      if (!(await steps(14, onProgress, 110))) return { ok: false, aborted: true }
      w.report = { ...(w.report || { grades: {}, stats: {}, tone: 'ok' }), score: 79, takenAt: Date.now(), findings: [finding('drivers-old', 'medium', 12), finding('config-x', 'low', 3)], stats: { findings: 2, urgent: 0 } }
      return { ok: true, report: w.report }
    },
    stopCheckup: () => { stopped = true },
    drift: () => service.drift(),
    applyTweaks: async ids => {
      await wait(1100 * slow)
      w.reverted = w.reverted.filter(x => !ids.includes(x))
      return { ok: true, batchId: 'b-run-1', items: ids.map(id => ({ id, status: 'ok' })) }
    },
    cleanup: async onProgress => {
      stopped = false
      const done = await steps(8, onProgress, 160)
      const bytes = done ? w.cleanupBytes : w.cleanupBytes * 0.4
      w.cleanupBytes = done ? 0 : w.cleanupBytes - bytes
      return { ok: true, receipt: { total: bytes, aborted: !done, rows: Array.from({ length: 8 }, (_, i) => ({ id: 'c' + i })) }, skipped: 2 }
    },
    stopCleanup: () => { stopped = true },
  })
  const finding = (id, severity, penalty) => ({ id, subsystem: 'storage', severity, penalty, vars: {} })
  o = { service, runner, w, plan, setSend: f => { send = f } }
  o.ready = w.reverted.length ? service.drift() : Promise.resolve()
  if (w.healthy) service.noteVerify({ rebooted: true, boot: { beforeMs: 41800, afterMs: 29600 }, runAt: Date.now() - 2 * DAY })
  insts.set(key, o)
  return o
}

/** One key over the last secs seconds, 1 Hz, ending now. The CPU has a spike about 25 s ago (a Defender scan); a gap sits in the GPU line. */
function series(key, now, secs) {
  const pts = []
  for (let i = secs; i >= 0; i--) {
    const t = now - i * 1000, k = secs - i
    let v = null
    if (key === 'cpu.load') v = i >= 18 && i <= 27 ? 88 + (k % 5) : i > 27 ? 16 + 8 * Math.abs(Math.sin(k / 7)) : 22 - Math.min(10, (18 - i) * 1.4) + 4 * Math.sin(k / 4)
    else if (key === 'cpu.temp.package') v = 52 + (i <= 27 ? Math.min(14, (27 - i) * 1.2) : 0) + 2 * Math.sin(k / 11)
    else if (key === 'cpu.power') v = 9 + (i <= 27 && i >= 12 ? 24 : 0)
    else if (key === 'gpu0.load') v = i > 40 && i < 46 ? null : 30 + 18 * Math.abs(Math.sin(k / 13))
    else if (key === 'gpu0.temp.core') v = 56 + 4 * Math.sin(k / 17)
    else if (key === 'gpu0.vram.pct') v = 38
    else if (key === 'gpu0.power') v = 62 + 12 * Math.sin(k / 9)
    else if (key === 'gpu0.clock.core') v = 1650 + 120 * Math.sin(k / 15)
    else if (key === 'ram.load') v = 57 + 2 * Math.sin(k / 30)
    else if (key === 'ram.used') v = 19.2 + 0.3 * Math.sin(k / 30)
    else if (key === 'ram.total') v = 33.5
    else if (key === 'disk.load') v = i >= 18 && i <= 27 ? 62 + (k % 7) : 3 + 6 * Math.abs(Math.sin(k / 5))
    else if (key === 'disk.read') v = i >= 18 && i <= 27 ? 48e6 : 4e5 * Math.abs(Math.sin(k / 5))
    else if (key === 'disk.write') v = 2e5 + 3e5 * Math.abs(Math.sin(k / 8))
    else if (key === 'net.rx') v = 1.2e6 + 9e5 * Math.abs(Math.sin(k / 12))
    else if (key === 'net.tx') v = 1.5e5 + 8e4 * Math.abs(Math.sin(k / 6))
    if (v != null) pts.push([t, Math.round(v * 10) / 10])
  }
  return pts
}

const T = ['cpu.load', 'gpu0.load', 'ram.load', 'net.rx', 'disk.c.pct']

async function handle(name, args, sender, ctx) {
  const st = ctx.hm || 'attention'
  if (/^home2/.test(name)) {
    if (st === 'fail') return { ok: false, error: 'snapshot-failed' }
    const o = svc(ctx)
    const { service, runner, w, plan } = o
    await o.ready
    o.setSend((n, d) => { try { sender.send('mock-event', n, d) } catch {} })
    if (name === 'home2Cached') return service.cached()
    if (name === 'home2Snapshot') return service.snapshot()
    if (name === 'home2Drift') return service.drift()
    if (name === 'home2Legacy') return { ok: true }
    if (name === 'home2Plan') return { ok: true, plan: await plan(), run: runner.status() }
    if (name === 'home2Run') return runner.start(args[0])
    if (name === 'home2Stop') return runner.stop()
    if (name === 'home2RunStatus') return { ok: true, ...runner.status() }
    if (name === 'home2Visit') return service.visit(false)
    if (name === 'home2Games') {
      const b = { games: st === 'nogames' ? [] : w.first ? w.games.slice(0, 2) : w.games, stats: require('../../lib/games/stats').byGame(w.games.map(g => ({ id: g.id })), w.sessions), fav: w.first ? [] : ['fivem'], lastPlayed: {} }
      return { ok: true, premium: ctx.premium !== false, ...Home.play.pick({ ...b, running: w.game ? ['steam:730'] : [], canLaunch: g => g.source !== 'riot' }) }
    }
  }
  if (!ctx.hm) return undefined            // the other mocks only change when a Home state is asked for
  const { w } = svc(ctx)
  const now = Date.now()
  if (name === 'journalList') return w.journal.slice().sort((a, b) => b.ts - a.ts)
  if (name === 'getMetricsHistory') {
    if (w.first) return []
    return Array.from({ length: 7 * 24 * 12 }, (_, i) => {
      const t = now - (7 * 24 * 12 - i) * 300e3, h = new Date(t).getHours() + new Date(t).getMinutes() / 60
      const day = Math.max(0, Math.sin(((h - 7) / 15) * Math.PI))
      return i % 211 > 205 ? null : { ts: t, cpu: Math.round(9 + 26 * day + 5 * Math.abs(Math.sin(i / 3))), ram: Math.round(41 + 14 * day + 3 * Math.sin(i / 9)) }
    }).filter(Boolean)
  }
  if (name === 'telemetrySeries') {
    const secs = Math.min(600, (args && args[0] && args[0].seconds) || 60), out = {}
    for (const key of (args && args[0] && args[0].keys) || []) out[key] = series(key, now, secs)
    return { ok: true, t: now, series: out }
  }
  if (name === 'home2Culprit') {
    const m = (args && args[0] && args[0].metric) || 'cpu'
    if (m === 'cpu') return { ok: true, metric: m, at: now, total: 62, top: [{ name: 'MsMpEng', id: 'defender', value: 41.2 }, { name: 'chrome', id: 'chrome', value: 9.6 }, { name: 'claude', id: null, value: 4.1 }] }
    if (m === 'ram') return { ok: true, metric: m, at: now, total: 5600, top: [{ name: 'chrome', id: 'chrome', value: 1820 }, { name: 'claude', id: null, value: 640 }, { name: 'Discord', id: 'discord', value: 410 }] }
    return { ok: true, metric: m, at: now, total: 3e6, top: [{ name: 'svchost', id: 'svchost', value: 3.1e5 }] }
  }
  if (name === 'listSessions') return w.first ? [] : [{ id: 'aaaaaaaaaaa1', game: { id: 'valorant', name: 'Valorant' }, startedAt: now - 5 * H, durationSec: 2520, summary: { avgFps: 238, low1Fps: 171 } }]
  if (name === 'telemetrySubscribe') return { ok: true, snapshot: { v: 1, seq: 1, t: now, s: { 'cpu.load': [23, 200, 'preview'], 'gpu0.load': [41, 200, 'preview'], 'ram.load': [58, 200, 'preview'], 'net.rx': [1.4e6, 200, 'preview'], 'net.tx': [2.2e5, 200, 'preview'], 'disk.c.pct': [64, 200, 'preview'], 'disk.c.used': [320, 200, 'preview'], 'disk.c.total': [500, 200, 'preview'], 'ram.used': [19.2, 200, 'preview'], 'ram.total': [33.5, 200, 'preview'], 'sys.processes': [214, 200, 'preview'], 'cpu.temp.package': [61, 200, 'preview'], 'gpu0.temp.core': [57, 200, 'preview'], 'gpu0.vram.pct': [38, 200, 'preview'], 'sys.uptime': [93720, 200, 'preview'], 'disk.load': [5, 200, 'preview'], 'disk.read': [4e5, 200, 'preview'], 'disk.write': [2e5, 200, 'preview'], 'cpu.power': [9, 200, 'preview'], 'gpu0.power': [64, 200, 'preview'], 'gpu0.clock.core': [1660, 200, 'preview'] } } }
  return undefined
}

module.exports = { handle, T }
