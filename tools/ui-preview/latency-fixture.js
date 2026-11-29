'use strict'
// Preview fixtures for the Latency tab: the REAL lib/latency service (parser, drivers, findings, recordings, compare, timer report)
// on a synthetic PC. The sampler process is replaced by a generator that writes the same JJLAT lines the C# prints, so the page runs
// exactly as in the app. All numbers here are invented for screenshots.
// --lt-state spiky (default: a graphics driver and ACPI stall now and then) | calm | counters (no kernel trace) | limit
//            | recording (a game is being recorded) | sessions (saved recordings) | empty (no recordings) | first (no data yet) | fail
const fs = require('fs'), path = require('path')
const Latency = require('../../lib/latency')
const session = require('../../lib/latency/session')
const sampler = require('../../lib/latency/sampler')

const ENERGY = fs.readFileSync(path.join(__dirname, '..', '..', 'test', 'fixtures', 'latency', 'energy-timer.xml'), 'utf8')

// seeded noise, so two runs draw the same picture
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 } }

// [file, dpc base µs, isr base µs, dpcs/s, isrs/s]
const DRIVERS = [
  ['nvlddmkm.sys', 140, 18, 900, 820], ['dxgkrnl.sys', 95, 40, 620, 310], ['ntoskrnl.exe', 70, 0, 340, 0], ['ndis.sys', 55, 22, 260, 140], ['tcpip.sys', 62, 0, 90, 0],
  ['ACPI.sys', 48, 14, 18, 12], ['storport.sys', 36, 6, 150, 150], ['HDAudBus.sys', 24, 9, 110, 110], ['USBXHCI.SYS', 20, 7, 480, 520], ['Wdf01000.sys', 44, 3, 70, 12],
  ['stornvme.sys', 8, 2, 150, 0], ['dxgmms2.sys', 33, 0, 60, 0], ['asio_vendor.sys', 29, 11, 30, 30],
]

/** One JJLAT line for second `k`. flavour: spiky | calm | counters | limit */
function line(k, t, flavour) {
  const r = rng(k * 977 + 13)
  const cpus = 16
  const rows = [['_Total', 0, 0, 0, 0]]
  for (let n = 0; n < cpus; n++) {
    const heavy = n === 0 ? 1 : n === 2 ? 0.35 : 0.08
    rows.push([`0,${n}`, +(heavy * (flavour === 'calm' ? 1.2 : 3.4) * (0.6 + r())).toFixed(2), +(heavy * 1.6 * (0.5 + r())).toFixed(2), Math.round(heavy * 2400 * (0.7 + r())), Math.round(heavy * 7200 * (0.7 + r()))])
  }
  const sum = i => rows.slice(1).reduce((s, x) => s + x[i], 0)
  rows[0] = ['_Total', +(sum(1) / cpus).toFixed(2), +(sum(2) / cpus).toFixed(2), sum(3), sum(4)]
  const base = { t, own: +(0.2 + r() * 0.2).toFixed(2), timer: [156250, 5000, 5000], cpu: rows }
  if (flavour === 'counters' || flavour === 'limit') return sampler.MARK + JSON.stringify({ ...base, tr: { ok: false, reason: flavour === 'limit' ? 'limit' : 'not-admin', code: flavour === 'limit' ? 1450 : 5 } })

  const scale = flavour === 'calm' ? 0.62 : 1
  const drv = DRIVERS.map(([file, d, i, dn, isn]) => {
    const jitter = () => scale * (0.55 + Math.pow(r(), 4) * (flavour === 'calm' ? 1.4 : 2.6))
    return [file, Math.round(dn * (0.7 + r() * 0.6)), Math.round(isn * (0.7 + r() * 0.6)), 0, d ? +(d * jitter()).toFixed(1) : 0, i ? +(i * jitter()).toFixed(1) : 0]
  })
  const set = (file, us) => { const d = drv.find(x => x[0] === file); d[4] = Math.max(d[4], us) }
  if (flavour !== 'calm') {
    if (k % 23 === 7) set('nvlddmkm.sys', +(900 + r() * 1500).toFixed(1))
    if (k % 61 === 34) set('nvlddmkm.sys', +(2300 + r() * 900).toFixed(1))
    if (k % 47 === 20) set('ACPI.sys', +(620 + r() * 420).toFixed(1))
    if (k === 139) set('nvlddmkm.sys', 7420)
  }
  for (const d of drv) d[3] = +((d[1] * d[4] * 0.12) + (d[2] * d[5] * 0.2)).toFixed(1)
  const peak = (ix, nx, kind) => {
    const top = drv.reduce((a, d) => (d[ix] > a[ix] ? d : a), drv[0])
    const count = drv.reduce((s, d) => s + d[nx], 0)
    const over = drv.filter(d => d[ix] >= 500)
    const hist = [0.93, 0.05, 0.015, 0.004].map(f => Math.round(count * f))
    hist.push(over.filter(d => d[ix] < 1000).length, over.filter(d => d[ix] >= 1000 && d[ix] < 2000).length, over.filter(d => d[ix] >= 2000 && d[ix] < 4000).length, over.filter(d => d[ix] >= 4000).length)
    return { peak: [count, top[ix], top[0], 0, over.length, hist], spikes: over.map(d => [d[ix], kind, d[0], 0]) }
  }
  const dp = peak(4, 1, 'd'), is = peak(5, 2, 'i')
  return sampler.MARK + JSON.stringify({ ...base, tr: { ok: true, lost: 0, mods: 219, d: dp.peak, i: is.peak, drv: drv.sort((a, b) => Math.max(b[4], b[5]) - Math.max(a[4], a[5])), sp: [...dp.spikes, ...is.spikes] } })
}

function recording(id, startedAt, seconds, flavour, tag, offset, reason = 'game-ended') {
  const acc = session.createAccumulator()
  for (let k = 0; k < seconds; k++) acc.add(sampler.parseLine(line(k + offset, startedAt + k * 1000, flavour)))
  return { v: 1, id, startedAt, endedAt: startedAt + seconds * 1000, tag, minutes: null, reason, report: acc.report({ hz: 144 }), rows: acc.rows() }
}

const insts = new Map()
function svc(sender, ctx) {
  const state = ctx.lt || 'spiky'
  const key = sender.id + ':' + state
  let o = insts.get(key)
  if (o) return o
  const now = Date.now(), files = new Map()
  const store = { v: { autoCapture: state === 'recording', hz: 144, sessions: [] } }
  const send = (ev, data) => { try { sender.send('mock-event', ev, data) } catch (e) { /* window closed */ } }
  const timers = new Set()
  const flavour = state === 'calm' || state === 'counters' || state === 'limit' ? state : 'spiky'
  const deps = {
    runPS: async script => {
      if (script.includes('JJLATDRV:')) return { ok: true, out: 'JJLATDRV:' + JSON.stringify({ company: 'NVIDIA Corporation', description: 'NVIDIA Windows Kernel Mode Driver', version: '32.0.15.7283', date: '2026-10-14', path: 'C:\\WINDOWS\\System32\\DriverStore\\FileRepository\\nv_dispi.inf_amd64\\nvlddmkm.sys' }) }
      return { ok: true, out: 'JJLATCLEAN:0' }
    },
    isPremium: () => !!ctx.premium,
    state: { read: () => store.v, write: v => { store.v = JSON.parse(JSON.stringify(v)); return true } },
    files: { read: id => { if (!files.has(id)) throw new Error('missing'); return JSON.parse(files.get(id)) }, write: (id, d) => { files.set(id, JSON.stringify(d)); return true }, remove: id => files.delete(id) },
    saveDialog: async name => 'C:\\Users\\Preview\\Documents\\' + name,
    writeFile: async () => {},
    refreshHz: async () => 144,
    energyReport: () => new Promise(r => setTimeout(() => r(ENERGY), 1200)),
    emit: (ch, p) => send({ 'latency2-live': 'onLatency2Live', 'latency2-capture': 'onLatency2Capture' }[ch], p),
    pid: 4242,
    spawnLive: ({ onData }) => {
      let live = true, k = 200
      if (state === 'first') return { kill() { live = false } }
      const timersLocal = []
      timersLocal.push(setTimeout(() => {
        if (!live) return
        if (state === 'fail') { onData(sampler.MARK + JSON.stringify({ fatal: 'Add-Type : Cannot add type. The compiler is blocked by a policy on this PC.' }) + '\n'); return }
        // three minutes of history at once, then one line a second
        const t = Date.now()
        for (let n = 0; n < 176; n++) onData(line(n, t - (176 - n) * 1000, flavour) + '\n')
        const iv = setInterval(() => { if (live) onData(line(k++, Date.now(), flavour) + '\n') }, 1000)
        timers.add(iv); timersLocal.push(iv)
      }, 120))
      return { kill() { live = false; timersLocal.forEach(clearInterval); timersLocal.forEach(clearTimeout) } }
    },
  }
  const service = Latency.create(deps)
  if (state !== 'empty' && state !== 'first' && state !== 'fail') {
    const day = 86400000
    const docs = [
      recording('lat-' + (now - 3 * day), now - 3 * day, 600, 'spiky', { type: 'game', game: 'FiveM', gameId: 'fivem' }, 300),
      recording('lat-' + (now - 2 * day), now - 2 * day, 125, 'calm', { type: 'manual' }, 40, 'done'),
      recording('lat-' + (now - day), now - day, 600, 'calm', { type: 'game', game: 'FiveM', gameId: 'fivem' }, 900),
    ]
    for (const d of docs) {
      files.set(d.id, JSON.stringify(d))
      const r = d.report
      store.v.sessions.unshift({ id: d.id, startedAt: d.startedAt, seconds: r.seconds, traced: r.traced, tag: d.tag, reason: d.reason, tone: r.verdict.tone, maxDpcUs: r.dpc.maxUs, maxIsrUs: r.isr.maxUs, p99Us: r.dpc.p99Us, spikesPerMin: r.spikesPerMin, driver: r.verdict.driver || '' })
    }
  }
  if (state === 'recording') {
    service.captureStart({ minutes: null, tag: { type: 'game', game: 'FiveM', gameId: 'fivem' }, auto: true })
  }
  o = { svc: service, ids: () => store.v.sessions.map(s => s.id) }
  insts.set(key, o)
  return o
}

async function handle(name, args, sender, ctx) {
  const o = svc(sender, ctx), s = o.svc, a = args[0] || {}
  switch (name) {
    case 'latency2Status': return s.status()
    case 'latency2LiveStart': return s.liveStart()
    case 'latency2LiveBeat': return s.heartbeat()
    case 'latency2LiveStop': return s.liveStop()
    case 'latency2Retry': return s.retry()
    case 'latency2CaptureStart': return s.captureStart({ minutes: a.minutes })
    case 'latency2CaptureStop': return s.captureStop('user')
    case 'latency2Sessions': return s.list()
    case 'latency2Session': return s.get(a.id)
    case 'latency2SessionRemove': return s.remove(a.id)
    case 'latency2SessionExport': return s.exportCsv(a.id)
    case 'latency2Compare': return s.compare(a.a, a.b)
    case 'latency2AutoSet': return s.setAuto(a.on)
    case 'latency2Timer': return s.timerCulprits()
    case 'latency2Driver': return s.driverInfo(a.file)
    default: return undefined
  }
}

module.exports = { handle, line, recording }
