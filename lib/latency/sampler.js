'use strict'
// Everything about the sampler process except spawning it: the small PowerShell that compiles lib/latency/csharp.js and runs it, the
// pure parser that turns each stdout line into a frame, the rolling window, and the script that removes a trace session left behind.
// Pure; index.js owns the process.
//   JJLAT:{ t, own: % CPU the sampler itself used, timer:[coarsest,finest,current] (100 ns), cpu:[[instance, %dpc, %interrupt, dpcs/s, interrupts/s]],
//           tr:{ ok, lost, mods, d:[count,maxUs,driver,cpu,over,[8 buckets]], i:[…], drv:[[driver,dpcs,isrs,totalUs,maxDpcUs,maxIsrUs]],
//                sp:[[us,'d'|'i',driver,cpu]] } | { ok:false, reason, code } }
const { SOURCE } = require('./csharp')

const MARK = 'JJLAT:'
const SOURCE_ENV = 'JYLLI_LATENCY_SOURCE'
const SESSION_PREFIX = 'Jylli Latency '
const SESSION_RE = /^Jylli Latency \d{1,10}-\d{1,10}$/
const REASONS = ['not-admin', 'limit', 'failed', 'stopped', 'unsupported']

const sessionName = (pid, n) => `${SESSION_PREFIX}${pid >>> 0}-${n >>> 0}`

/** The PowerShell that compiles the C# (passed in an environment variable: it is too long for a command line) and runs it. */
function buildScript({ parentPid, session, spikeDpcUs, spikeIsrUs }) {
  if (!SESSION_RE.test(session)) throw new Error('bad session name')
  const int = v => Math.max(0, Math.floor(Number(v) || 0))
  return `$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
try {
  Add-Type -TypeDefinition $env:${SOURCE_ENV} -ReferencedAssemblies 'System.dll'
  [Jylli.Latency]::Run(${int(parentPid)}, '${session}', ${int(spikeDpcUs)}, ${int(spikeIsrUs)})
} catch {
  [Console]::Out.WriteLine('${MARK}' + (@{ fatal = [string]$_.Exception.Message } | ConvertTo-Json -Compress))
  exit 1
}
`
}

const env = () => ({ [SOURCE_ENV]: SOURCE })

/** Stops every trace session an earlier run of this feature left behind (a force-killed sampler cannot stop its own).
 *  keepPid: sessions this process started are left alone. */
function cleanupScript(keepPid = 0) {
  return `$n = @(logman query -ets | ForEach-Object { if ($_ -match '^(Jylli Latency (\\d+)-\\d+)\\s' -and $Matches[2] -ne '${keepPid >>> 0}') { $Matches[1] } })
foreach ($s in $n) { logman stop $s -ets | Out-Null }
Write-Output ('JJLATCLEAN:' + $n.Count)`
}

const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
const pct = v => Math.min(100, Math.max(0, num(v)))
const fileName = v => String(v == null ? '' : v).split(/[\\/]/).pop().slice(0, 80)

/** Counter instance name -> logical processor number ("0,5" is group 0 processor 5, "5" is the old category). -1 for totals. */
function logicalOf(instance) {
  const m = /^(?:(\d+),)?(\d+)$/.exec(String(instance))
  return m ? Number(m[1] || 0) * 64 + Number(m[2]) : -1
}

function parseCounters(rows) {
  if (!Array.isArray(rows)) return { cores: null, total: null }
  const cores = []
  let total = null
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 5) continue
    const v = { dpc: pct(r[1]), isr: pct(r[2]), dpcRate: Math.max(0, num(r[3])), intRate: Math.max(0, num(r[4])) }
    if (String(r[0]).toLowerCase() === '_total') { total = v; continue }
    const n = logicalOf(r[0])
    if (n >= 0) cores.push({ n, ...v })
  }
  cores.sort((a, b) => a.n - b.n)
  if (!total && cores.length) {
    const mean = k => cores.reduce((s, c) => s + c[k], 0) / cores.length
    const sum = k => cores.reduce((s, c) => s + c[k], 0)
    total = { dpc: mean('dpc'), isr: mean('isr'), dpcRate: sum('dpcRate'), intRate: sum('intRate') }
  }
  return { cores: cores.length ? cores : null, total }
}

function parseTimer(t) {
  if (!Array.isArray(t) || t.length < 3) return null
  const ms = v => (num(v) > 0 ? Math.round(num(v)) / 10000 : null)
  const out = { coarsestMs: ms(t[0]), finestMs: ms(t[1]), curMs: ms(t[2]) }
  return out.curMs == null ? null : out
}

function parsePeak(p) {
  const a = Array.isArray(p) ? p : []
  const count = num(a[0])
  const hist = Array.isArray(a[5]) ? a[5].slice(0, 8).map(num) : []
  while (hist.length < 8) hist.push(0)
  return { count, maxUs: count ? num(a[1]) : 0, driver: count ? fileName(a[2]) : '', cpu: count ? num(a[3]) : -1, over: num(a[4]), hist }
}

function parseTrace(tr) {
  if (!tr || typeof tr !== 'object') return { ok: false, reason: 'failed', code: 0 }
  if (tr.ok !== true) return { ok: false, reason: REASONS.includes(tr.reason) ? tr.reason : 'failed', code: num(tr.code) }
  const drivers = (Array.isArray(tr.drv) ? tr.drv : []).filter(Array.isArray).map(r => ({
    file: fileName(r[0]), dpcs: num(r[1]), isrs: num(r[2]), totalUs: num(r[3]), maxDpcUs: num(r[4]), maxIsrUs: num(r[5]),
  }))
  const spikes = (Array.isArray(tr.sp) ? tr.sp : []).filter(Array.isArray).map(r => ({ us: num(r[0]), kind: r[1] === 'i' ? 'isr' : 'dpc', driver: fileName(r[2]), cpu: num(r[3]) }))
  return { ok: true, lost: num(tr.lost), modules: num(tr.mods), dpc: parsePeak(tr.d), isr: parsePeak(tr.i), drivers, spikes }
}

/** One stdout line -> a frame, { fatal } when the sampler could not run at all, or null when it is not one of ours. */
function parseLine(line) {
  const s = String(line || '')
  if (!s.startsWith(MARK)) return null
  let o
  try { o = JSON.parse(s.slice(MARK.length)) } catch { return null }
  if (!o || typeof o !== 'object') return null
  if (o.fatal != null) return { fatal: String(o.fatal).slice(0, 300) }
  if (!num(o.t)) return null
  const c = parseCounters(o.cpu)
  return { t: num(o.t), own: o.own == null ? null : pct(o.own), timer: parseTimer(o.timer), cores: c.cores, total: c.total, trace: parseTrace(o.tr) }
}

/** Splits a stdout stream into lines, tolerating chunks that cut a line anywhere. */
function createLineSplitter(onLine, limit = 1 << 20) {
  let buf = ''
  return chunk => {
    buf += chunk
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1)
      onLine(line)
    }
    if (buf.length > limit) buf = ''
  }
}

/** A rolling window of the last `max` frames (default three minutes). */
function createWindow(max = 180) {
  const frames = []
  return {
    push(f) { if (f) { frames.push(f); if (frames.length > max) frames.shift() } },
    frames: () => frames.slice(),
    last: () => frames[frames.length - 1] || null,
    clear() { frames.length = 0 },
    size: () => frames.length,
  }
}

module.exports = { MARK, SOURCE_ENV, SESSION_PREFIX, SESSION_RE, REASONS, sessionName, buildScript, env, cleanupScript, logicalOf, parseLine, createLineSplitter, createWindow }
