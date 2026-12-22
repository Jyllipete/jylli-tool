'use strict'
// Preview fixtures for the GPU tab: the REAL lib/gpu services (probe parser, model, findings, limiter, run + verify, display keep/revert, speed check,
// power finder, per-game card and driver settings) on a synthetic PC. The pollers are replaced by generators that print the same JJGPLIVE lines and
// nvidia-smi csv lines the real ones do; the NVIDIA driver is an in-memory store.
// --gp-state nvidia (default: desktop RTX 4070 held by its power limit, monitor below its best rate, Resizable BAR off)
//            | hybrid (laptop: Intel iGPU + RTX 4060 Laptop, games may start on the iGPU)  | hot (thermal throttle, fan stopped, hotspot far above core)
//            | amd (RX 7800 XT: no reason bits, only measured values)  | first (Windows cannot be read)  | fail (apply fails, no restore point)
//            | norec (no recorded sessions, speed checks or games)     | crashes (the driver restarted three times this month)
const fs = require('fs'), path = require('path')
const Gpu = require('../../lib/gpu')
const detect = require('../../lib/gpu/detect')
const catalog = require('../../lib/gpu/catalog')
const games = require('../../lib/gpu/games')
const nvdrs = require('../../lib/gpu/nvdrs')
const speedtest = require('../../lib/gpu/speedtest')
const { DX_KEY } = require('../../lib/games/catalog')
const { entries } = require('../list-tweaks')
const { RISK } = require('../../lib/tweak-risk')

const main = fs.readFileSync(path.join(__dirname, '..', '..', 'main.js'), 'utf8')
const RETIRED = Object.fromEntries([...main.slice(main.indexOf('const RETIRED_TWEAKS = {'), main.indexOf('function retireFivemTweaks')).matchAll(/^  '([a-z0-9-]+)':\s+'((?:[^'\\]|\\.)*)'/gm)].map(m => [m[1], m[2]]))
const TIER = Object.fromEntries(entries.map(e => [e.id, Number(e.tier) || 1]))

const PCS = {
  nvidia: { gpus: [{ name: 'NVIDIA GeForce RTX 4070', vendor: 'nvidia' }], vramGB: 12, laptop: false, nv: true, mon: [{ n: 'DELL G3223D', hz: 60, w: 2560, h: 1440, rates: [60, 120, 144, 165], edid: 165 }], rebar: false, irq: 'line', driverDate: '2025-11-02', caps: { form: 'desktop' } },
  hybrid: { gpus: [{ name: 'Intel(R) Iris(R) Xe Graphics', vendor: 'intel' }, { name: 'NVIDIA GeForce RTX 4060 Laptop GPU', vendor: 'nvidia' }], vramGB: 8, laptop: true, nv: true, mon: [{ n: 'Generic PnP Monitor', hz: 60, w: 1920, h: 1080, rates: [60, 144], edid: 144 }], rebar: true, irq: 'msi', driverDate: '2026-08-20', caps: { form: 'laptop' } },
  hot: { gpus: [{ name: 'NVIDIA GeForce RTX 3080', vendor: 'nvidia' }], vramGB: 10, laptop: false, nv: true, mon: [{ n: 'LG 27GP850', hz: 165, w: 2560, h: 1440, rates: [60, 120, 144, 165], edid: 165 }], rebar: true, irq: 'msi', driverDate: '2026-09-10', caps: { form: 'desktop' } },
  amd: { gpus: [{ name: 'AMD Radeon RX 7800 XT', vendor: 'amd' }], vramGB: 16, laptop: false, nv: false, mon: [{ n: 'Samsung Odyssey G5', hz: 144, w: 2560, h: 1440, rates: [60, 100, 144], edid: 165 }], rebar: null, irq: 'msi', driverDate: '2026-02-01', caps: { form: 'desktop' } },
}
PCS.first = PCS.nvidia; PCS.fail = PCS.nvidia; PCS.norec = PCS.nvidia; PCS.crashes = PCS.nvidia

const plan = detect.plan()
const reqs = detect.requests(plan)
const defaults = () => { const r = {}; for (const q of reqs) r[q.k] = null; r['x|msi'] = 'off'; r['x|dxvrr'] = 'off'; return r }
function setProbe(reg, id, on) {
  for (const c of plan[id] || []) {
    const k = detect.keyOf(c)
    if (!on) { reg[k] = c.x ? 'off' : null; continue }
    reg[k] = c.x ? c.eq : c.eq && typeof c.eq === 'object' ? String('ge' in c.eq ? c.eq.ge : 0) : String(c.eq)
  }
}

const GAMES = [
  { id: 'steam:271590', name: 'FiveM', exe: 'D:\\Games\\FiveM\\FiveM.app\\data\\cache\\subprocess\\FiveM_GTAProcess.exe' },
  { id: 'steam:730', name: 'Counter-Strike 2', exe: 'D:\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe' },
  { id: 'epic:fn', name: 'Fortnite', exe: null },
]
const rec = (game, days, avgFps, low1Fps, cpuBusyMs, gpuBusyMs) => ({ game: { id: game.id, name: game.name }, startedAt: Date.now() - days * 86400000, durationSec: 1800, summary: { avgFps, low1Fps, cpuBusyMs, gpuBusyMs }, series: {} })
const RECORDINGS = [rec(GAMES[0], 1, 92, 61, 10.4, 5.1), rec(GAMES[0], 3, 88, 58, 10.9, 5.3), rec(GAMES[1], 2, 238, 171, 2.1, 3.9)]

/** A stored speed check as summarize() would have written it. */
const report = (gpu, days, speed, hold, clock, power, temp) => ({ ok: true, v: speedtest.VERSION, gpu, at: Date.now() - days * 86400000, speed, hold, noise: 0.8, wrongGpu: null,
  m: { speed: { value: speed, noise: 0.8 }, hold: { value: hold, noise: 0 } }, clockAvg: clock, powerAvg: power, tempPeak: temp, limiter: { id: 'power', pct: 86 } })

/** A finished power search for the card: the speed holds down to 165 W. */
const sweepOf = (gpu) => ({ verdict: 'save', default: 200, watts: 175, speedPct: -0.9, savedW: 24, tempDiff: 5, noise: 2, original: 200, gpu, at: Date.now() - 2 * 86400000,
  points: [[200, 41.2, 198], [175, 40.8, 174], [150, 38.6, 150], [125, 34.9, 125], [100, 29.7, 100], [200, 41.3, 199]].map(([watts, speed, powerAvg]) => ({ watts, speed, noise: 0.8, powerAvg, tempPeak: 60 + Math.round(watts / 14) })) })

/** The NVIDIA driver store: profile ('' = all games) -> setting id -> value. */
function driverStore() {
  const S = nvdrs.SETTINGS
  const store = { '': { [S.shaderCache.id]: 10240 }, [GAMES[0].exe]: { [S.frameCap.id]: 90 } }
  const view = t => ({ values: Object.fromEntries(t.ids.map(id => { const v = (store[t.exe] || {})[id]; return [id, { set: v != null, value: v == null ? null : v, shipped: false }] })) })
  return {
    read: async targets => ({ ok: true, targets: Object.fromEntries(targets.map(t => [t.exe, { found: !!store[t.exe], made: null, writes: {}, ...view(t) }])) }),
    apply: async targets => {
      const out = {}
      for (const t of targets) {
        const made = !store[t.exe] && t.create ? t.create : null
        const prof = store[t.exe] || (store[t.exe] = {})
        for (const w of t.writes) { if (w.value === null) delete prof[w.id]; else prof[w.id] = w.value }
        out[t.exe] = { found: true, made, writes: Object.fromEntries(t.writes.map(w => [w.id, 0])), ...view(t) }
      }
      await new Promise(r => setTimeout(r, 300))
      return { ok: true, targets: out }
    },
  }
}

// ── live generator: load swings, the clock follows it until the power limit (or heat) holds it, temperature lags behind ──
function frames(pc, state, t) {
  const phase = 0.5 + 0.5 * Math.sin(t / 7000)
  const load = Math.round(state === 'hot' ? 97 : 38 + 60 * phase)
  const hotCard = state === 'hot'
  const temp = Math.round((hotCard ? 86 : 58) + (hotCard ? 5 : 20) * phase + Math.sin(t / 2300))
  const clockMax = hotCard ? 1980 : 2850
  const capped = !hotCard && load >= 88
  const clock = Math.round(hotCard ? 1620 + 80 * Math.sin(t / 1500) : capped ? 2520 + 40 * Math.sin(t / 900) : 1400 + 1380 * (load / 100))
  const limit = pc.laptop ? 80 : 200
  const power = Math.round((hotCard ? limit * 0.99 : Math.min(limit, 20 + limit * 1.02 * (load / 100))) * 10) / 10
  const used = Math.round(pc.vramGB * 1024 * (0.3 + 0.25 * phase))
  const reasons = hotCard ? '0x20' : capped ? '0x4' : load < 20 ? '0x1' : '0x0'
  const fan = hotCard ? 0 : Math.round(25 + 50 * phase)
  const eng = { gfx: load, compute: Math.round(load > 60 ? 4 : 0), copy: Math.round(3 + 4 * phase), decode: Math.round(phase > 0.7 ? 22 : 0), encode: 0, vproc: 0 }
  const procs = [['game', Math.max(1, load - 8), Math.round(used * 0.8)], ['dwm', 3, 160], ['chrome', Math.round(4 * phase), 210], ['obs64', Math.round(phase > 0.7 ? 16 : 0), 380]].filter(p => p[1] > 0 || p[2] > 100).map((p, i) => [100 + i, ...p])
  const ps = 'JJGPLIVE:' + JSON.stringify({ t, luid: '0x0_0x1', mem: { dedicated: used, shared: 120 }, eng, procs })
  const smi = state === 'amd' || !pc.nv ? null : `0, ${load}, ${clock}, 10000, ${clockMax}, 10501, ${power}, ${limit}, ${temp}, ${fan}, ${used}, ${pc.vramGB * 1024}, ${load < 20 ? 'P8' : 'P2'}, ${load > 30 ? 4 : 1}, 16, ${reasons}`
  return { ps, smi }
}

function build(state) {
  const pc = PCS[state] || PCS.nvidia
  const reg = defaults(), settings = { isPremium: true }, journal = []
  const now = Date.now()
  if (state === 'hot') { setProbe(reg, 'tdr-delay', true); settings['tweak_tdr-delay'] = 'applied'; reg['r|HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers|HwSchMode'] = '2'
    journal.push({ id: 'e1', batchId: 'b-1', tweakId: 'tdr-delay', action: 'apply', via: 'manual', ts: now - 30 * 3600000, result: 'ok', fidelity: 'exact', changes: [{ kind: 'reg' }] },
      { id: 'e2', batchId: 'b-2', control: 'gpu-power-limit', action: 'apply', via: 'manual', ts: now - 5 * 3600000, result: 'ok', changes: [{ kind: 'gpu-power-limit', before: { watts: 320 }, after: { watts: 280 } }] }) }
  if (state === 'nvidia') { reg['r|HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers|HwSchMode'] = '2' }
  return { pc, reg, settings, journal, mode: pc.mon.map(m => m.hz), prefs: state === 'hybrid' ? { [GAMES[0].exe]: 'GpuPreference=1;' } : {} }
}

const insts = new Map()
function svc(sender, ctx) {
  const state = ctx.gp || 'nvidia'
  const key = sender.id + ':' + state + ':' + !!ctx.premium
  let o = insts.get(key)
  if (o) return o
  for (const other of insts.values()) other.svc.liveStop()        // the page that was open before this one must not keep sending readings
  const now = Date.now(), w = build(state), name = w.pc.gpus[w.pc.gpus.length - 1].name
  const store = { v: ['nvidia', 'crashes', 'amd', 'hot'].includes(state) ? { tests: [report(name, 1, 41.2, 98.4, 2685, 199, 71), report(name, 6, 39.4, 97.1, 2610, 200, 74)], sweep: state === 'nvidia' ? sweepOf(name) : null } : null }
  const send = (ev, data) => { try { sender.send('mock-event', ev, data) } catch (e) { /* window closed */ } }
  const timers = new Set()
  let marker = null
  let power = w.pc.nv && !w.pc.laptop ? { supported: true, min: 100, max: 220, default: 200, current: state === 'hot' ? 200 : 200, name: w.pc.gpus[0].name, needsAdmin: false, policy: 'session' } : { supported: false, reason: w.pc.laptop ? 'laptop' : 'no-nvidia-gpu' }
  const scanOut = () => {
    const pc = w.pc
    const f = {
      gpus: pc.gpus.map(g => ({ name: g.name, driver: '32.0.15.8157', date: pc.driverDate, pnp: 'PCI\\VEN_10DE', status: 'OK' })), vram: pc.gpus.map((g, i) => ({ name: g.name, bytes: (i === pc.gpus.length - 1 ? pc.vramGB : 1) * 1024 ** 3 })),
      irq: pc.gpus.map((g, i) => ({ name: g.name, irq: i === pc.gpus.length - 1 ? [pc.irq === 'msi' ? 4294967000 : 17] : [] })), battery: pc.laptop, chassis: [pc.laptop ? 10 : 3],
      resets: state === 'crashes' ? 3 : 0, lastReset: state === 'crashes' ? '2026-12-19' : null, bgRecord: state === 'hot',
      kmt: pc.gpus.map(g => ({ name: g.name, caps: state === 'amd' ? 1 : state === 'hybrid' ? 7 : 3 })),
      smi: pc.nv ? { slowdownC: 92, shutdownC: 98, targetC: 83, bar1MiB: pc.rebar ? pc.vramGB * 1024 : 256, fbMiB: pc.vramGB * 1024, q: `4,16,${state === 'hot' ? 1980 : 2850},10501,200,200,100,220` } : null }
    const disp = pc.mon.map((m, i) => `DISP=\\\\.\\DISPLAY${i + 1}|${m.n}|${i === 0 ? 1 : 0}|${m.w}|${m.h}|${w.mode[i]}|32|${m.rates.map(r => `${m.w}x${m.h}@${r}`).join(',')},640x480@60`).join('\n')
    return 'JJGP:' + JSON.stringify({ r: w.reg, f }) + '\nREMOTE=0\n' + disp + '\nEDIDMAX=' + (pc.mon.length === 1 ? pc.mon[0].edid : '') + '\n'
  }
  const deps = {
    runPS: async script => {
      if (script.includes(games.MARK)) return { ok: true, out: games.MARK + JSON.stringify(Object.fromEntries(GAMES.filter(g => g.exe).map(g => [g.exe, w.prefs[g.exe] || '']))) }
      if (script.includes(DX_KEY) && !script.includes('JJGP:')) {
        const exe = (/-Name '((?:[^']|'')*)'/.exec(script) || [])[1], value = (/-Value '((?:[^']|'')*)'/.exec(script) || [])[1]
        if (exe) { if (script.includes('Remove-ItemProperty')) delete w.prefs[exe]; else w.prefs[exe] = value }
        return { ok: true, out: '' }
      }
      if (script.includes('JJGP:')) return state === 'first' ? { ok: false, out: '' } : { ok: true, out: scanOut() }
      if (script.includes('[JD]::Set(')) {
        const m = /\[JD\]::Set\('([^']+)', (\d+), (\d+), (\d+), (\d)\)/.exec(script)
        if (m && m[5] !== '2') { const i = Number((/DISPLAY(\d+)/.exec(m[1]) || [])[1]) - 1; if (i >= 0) w.mode[i] = Number(m[4]) }
        return { ok: true, out: 'JDRESULT=0' }
      }
      return { ok: true, out: '' }
    },
    applyBatch: async req => {
      if (state === 'fail') return { ok: false, aborted: true, reason: 'restore-point-failed', guidance: 'Turn on System Protection for the system drive, then try again.', restorePoint: { ok: false } }
      const items = req.items.map(i => {
        setProbe(w.reg, i.tweakId, i.action === 'apply')            // the registry is written at once; a restart only changes what runs
        w.settings['tweak_' + i.tweakId] = i.action === 'apply' ? 'applied' : 'restored'
        w.journal.unshift({ id: 'n' + Math.random().toString(36).slice(2, 7), batchId: 'nb', tweakId: i.tweakId, action: i.action, via: 'manual', ts: Date.now(), result: 'ok', fidelity: 'exact', changes: [{ kind: 'reg' }] })
        return { id: i.tweakId, action: i.action, status: 'ok', journalId: 'j-' + i.tweakId, fidelity: 'exact' }
      })
      await new Promise(r => setTimeout(r, 700))
      return { ok: true, batchId: 'nb', items, restorePoint: { ok: true } }
    },
    journalList: () => w.journal,
    undo: async t => { for (const e of w.journal.filter(x => x.batchId === t.batchId || x.id === t.entryId)) { if (e.tweakId) { setProbe(w.reg, e.tweakId, false); w.settings['tweak_' + e.tweakId] = 'restored' } e.undoneBy = 'u' + e.id } return { ok: true } },
    runRecorded: async (control, action, meta, fn) => { const ch = []; await fn(s => deps.runPS(s), async () => ({ ok: true }), c => ch.push(c)); w.journal.unshift({ id: 'p' + Date.now(), batchId: meta.batchId, control, action, via: 'manual', ts: Date.now(), result: 'ok', changes: ch }) },
    tweakMeta: ids => ids.filter(id => TIER[id]).map(id => ({ id, safetyTier: RETIRED[id] ? 1 : TIER[id], gamerImpact: 'medium', retired: RETIRED[id] || null, risk: RISK[id] || null, fidelity: 'exact' })),
    applicability: () => (state === 'nvidia' ? { 'msi-mode': { show: true, state: 'recommended' } } : {}),
    caps: () => w.pc.caps, isPremium: () => !!ctx.premium, settings: () => w.settings, state: { read: () => store.v, write: v => { store.v = v } },
    bootMs: () => now - 3 * 3600000, now: () => Date.now(), gameRunning: () => false,
    hub: keys => Object.fromEntries(keys.map(k => [k, k === 'gpu0.temp.core' ? null : k === 'gpu0.temp.hotspot' ? (state === 'hot' ? 108 : null) : null])),
    power: async () => power,
    sessions: () => (state === 'norec' ? [] : RECORDINGS),
    cards: () => (perGame.last() ? perGame.last().totals : null),
    setSettings: patch => Object.assign(w.settings, patch),
    sweepPower: { get: async () => ({ ...power, uuid: 'GPU-preview' }), trial: async watts => { power = { ...power, current: watts }; return { ok: true } }, put: async (uuid, watts) => { power = { ...power, current: watts }; return { ok: true } } },
    sweepMarker: { read: () => marker, write: m => { marker = m }, clear: () => { marker = null } },
    confirmMs: 15000,
    emit: (ch, p) => send({ 'gpu2-live': 'onGpu2Live', 'gpu2-progress': 'onGpu2Progress', 'gpu2-display': 'onGpu2Display', 'gpu2-test': 'onGpu2Test', 'gpu2-sweep': 'onGpu2Sweep' }[ch], p),
    spawnLive: ({ onLine }) => {
      let live = true
      const tick = () => { if (live) onLine(frames(w.pc, state, Date.now()).ps + '\n') }
      const first = setTimeout(tick, 50), iv = setInterval(tick, 1000)
      timers.add(iv)
      return { kill() { live = false; clearTimeout(first); clearInterval(iv); timers.delete(iv) } }
    },
    spawnSmi: ({ onLine }) => {
      let live = true
      const tick = () => { const f = frames(w.pc, state, Date.now()); if (live && f.smi) onLine(f.smi + '\n') }
      const first = setTimeout(tick, 20), iv = setInterval(tick, 1000)
      timers.add(iv)
      return { kill() { live = false; clearTimeout(first); clearInterval(iv); timers.delete(iv) } }
    },
  }
  const perGame = games.create({
    runPS: deps.runPS, runRecorded: deps.runRecorded, nv: driverStore(), library: async () => (state === 'norec' ? [] : GAMES.map((g, i) => ({ ...g, running: false }))),
    isPremium: deps.isPremium, nvidia: () => w.pc.nv,
  })
  o = { svc: Gpu.create(deps), games: perGame, w, power: () => power, setPower: p => { power = p } }
  insts.set(key, o)
  return o
}

async function handle(name, args, sender, ctx) {
  const o = svc(sender, ctx), a = args[0] || {}
  switch (name) {
    case 'gpu2Scan': return o.svc.scan()
    case 'gpu2Cached': return (await o.svc.cached()) || { ok: false }
    case 'gpu2Run': return o.svc.run({ ids: a.ids || [], action: a.action })
    case 'gpu2History': return o.svc.history()
    case 'gpu2Undo': return o.svc.undo(a.target || {}, { force: !!a.force })
    case 'gpu2LiveStart': return o.svc.liveStart()
    case 'gpu2LiveBeat': return o.svc.heartbeat()
    case 'gpu2LiveStop': o.svc.liveStop(); return { ok: true }
    case 'gpu2DisplaySet': return o.svc.displaySet(a)
    case 'gpu2DisplayAnswer': return o.svc.displayAnswer(a)
    case 'gpu2TestStart': return o.svc.testStart(a.sweep ? { sweep: true } : {})
    case 'gpu2TestCompare': return o.svc.testCompare(a)
    case 'gpu2SweepStart': return o.svc.sweepStart()
    case 'gpu2SweepStep': return o.svc.sweepStep(a)
    case 'gpu2SweepStop': return o.svc.sweepStop()
    case 'gpu2HagsDefault': return o.svc.hagsDefault()
    case 'gpu2Played': return o.svc.played()
    case 'gpu2Games': return o.games.state()
    case 'gpu2CardSet': return o.games.setCard(a)
    case 'gpu2DriverSet': return o.games.setDriver(a)
    case 'gpu2TestStop': return o.svc.testStop('stopped')
    case 'gpu2TestFinish': return o.svc.testFinish(a)
    case 'gpu2Tests': return o.svc.tests()
    case 'gpuPowerLimitGet': return o.power()
    case 'gpuPowerLimitSet': { const p = o.power(); if (!p.supported) return { ok: false, reason: 'unsupported' }; o.setPower({ ...p, current: a.watts }); return { ok: true, before: p.current, after: a.watts } }
    case 'gpuPowerLimitReset': { const p = o.power(); if (p.supported) o.setPower({ ...p, current: p.default }); return { ok: true } }
    default: return undefined
  }
}

module.exports = { handle }
