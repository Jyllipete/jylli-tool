'use strict'
// Checks the latency sampler against the real PC. Run it as administrator to exercise the kernel trace:
//   powershell -File tools/latency-probe/probe.ps1            (asks for elevation once)
//   node tools/latency-probe/run.js --out <dir> [--seconds 15]
// It writes frames.jsonl, report.json and (elevated) energy.xml. It stops every trace session it starts.
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawn, execFile } = require('child_process')
const sampler = require('../../lib/latency/sampler')

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d }
const OUT = path.resolve(arg('out', path.join(os.tmpdir(), 'jylli-latency-probe')))
const SECONDS = Number(arg('seconds', 15))
fs.mkdirSync(OUT, { recursive: true })

const encoded = s => Buffer.from(s, 'utf16le').toString('base64')
const run = (exe, args, timeout = 60000) => new Promise(res => execFile(exe, args, { windowsHide: true, timeout, maxBuffer: 1 << 24 }, (err, out, errOut) => res({ ok: !err, out: String(out || ''), err: String(errOut || (err && err.message) || '') })))
const ps = script => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded(script)])
const sessions = async () => (await run('logman.exe', ['query', '-ets'])).out.split(/\r?\n/).filter(l => l.startsWith(sampler.SESSION_PREFIX))

function start(n, onLine) {
  const session = sampler.sessionName(process.pid, n)
  const script = sampler.buildScript({ parentPid: process.pid, session, spikeDpcUs: 500, spikeIsrUs: 100 })
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded(script)],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...sampler.env() } })
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8')
  let err = ''
  child.stdout.on('data', sampler.createLineSplitter(onLine))
  child.stderr.on('data', d => { err += d })
  const exited = new Promise(res => child.on('exit', code => res({ code, err })))
  return { child, session, exited }
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
const within = (p, ms) => Promise.race([p, sleep(ms).then(() => null)])

;(async () => {
  const report = { host: os.hostname(), when: new Date().toISOString(), release: os.release(), cpus: os.cpus().length }
  report.elevated = (await run('net.exe', ['session'])).ok

  // 1. normal run, stopped the way the app stops it ("stop" on stdin)
  const lines = [], frames = [], t0 = Date.now()
  let firstAt = null
  const a = start(1, l => { lines.push(l); const f = sampler.parseLine(l); if (f) { if (!firstAt) firstAt = Date.now() - t0; frames.push(f) } })
  await sleep(SECONDS * 1000)
  report.sessionsWhileRunning = await sessions()
  const stopAt = Date.now()
  a.child.stdin.end('stop\n')
  const aExit = await within(a.exited, 8000)
  report.run = {
    firstFrameMs: firstAt, frames: frames.length, exit: aExit ? aExit.code : 'did-not-exit', stopMs: Date.now() - stopAt,
    stderr: aExit ? aExit.err.slice(0, 600) : '', fatal: (frames.find(f => f.fatal) || {}).fatal || null,
    other: lines.filter(l => !l.startsWith(sampler.MARK)).slice(0, 5),
  }
  const good = frames.filter(f => !f.fatal)
  const traced = good.filter(f => f.trace.ok)
  report.counters = good.length ? { cores: good[good.length - 1].cores && good[good.length - 1].cores.length, total: good[good.length - 1].total, timer: good[good.length - 1].timer } : null
  report.trace = traced.length ? {
    ok: true, frames: traced.length, modules: traced[traced.length - 1].trace.modules, lost: traced[traced.length - 1].trace.lost,
    dpcPerFrame: traced.map(f => f.trace.dpc.count), isrPerFrame: traced.map(f => f.trace.isr.count),
    counterDpcRate: traced.map(f => f.total && Math.round(f.total.dpcRate)), counterIntRate: traced.map(f => f.total && Math.round(f.total.intRate)),
    maxDpc: Math.max(...traced.map(f => f.trace.dpc.maxUs)), maxIsr: Math.max(...traced.map(f => f.trace.isr.maxUs)),
    drivers: [...new Set(traced.flatMap(f => f.trace.drivers.map(d => d.file || '(unresolved)')))],
  } : { ok: false, state: good.length ? good[good.length - 1].trace : null }
  fs.writeFileSync(path.join(OUT, 'frames.jsonl'), lines.join('\n') + '\n')
  report.sessionsAfterStop = await sessions()

  // 2. stdin closed without "stop" (what happens when the app exits)
  const b = start(2, () => {})
  await sleep(4000)
  b.child.stdin.end()
  const bExit = await within(b.exited, 8000)
  report.closeStdin = { exit: bExit ? bExit.code : 'did-not-exit', sessions: await sessions() }

  // 3. force kill, then the cleanup script
  const c = start(3, () => {})
  await sleep(4000)
  c.child.kill()
  await within(c.exited, 5000)
  const leaked = await sessions()
  const clean = await ps(sampler.cleanupScript())
  report.forceKill = { leaked, cleanup: clean.out.trim(), after: await sessions() }

  // 4. the timer-resolution report (administrator only)
  if (report.elevated) {
    const xml = path.join(OUT, 'energy.xml')
    const r = await run('powercfg.exe', ['/energy', '/xml', '/duration', '5', '/output', xml], 90000)
    report.energy = { ok: fs.existsSync(xml), bytes: fs.existsSync(xml) ? fs.statSync(xml).size : 0, out: r.out.slice(0, 400) }
  }

  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  process.exit(0)
})()
