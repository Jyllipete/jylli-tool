'use strict'
// The proof test: what three repeats of a short synthetic test say, and whether "after" differs from "before" by more than this
// PC's own run-to-run noise. Pure, plus the two read-only commands main.js runs beside the test. These are not game FPS.

const REPEATS = 3
// key -> which way is better. 'pct' metrics are compared as a percentage, 'points' as a plain difference (they sit near zero).
const METRICS = [
  { key: 'gpu', better: 'up', unit: 'pct', floor: 2 },
  { key: 'cpu', better: 'up', unit: 'pct', floor: 2 },
  { key: 'late', better: 'down', unit: 'points', floor: 1 },
]
const HOT_CORE_C = 87, HOT_HOTSPOT_C = 100, HOT_CPU_C = 95
const QUIET_CPU_PCT = 25

const finite = v => typeof v === 'number' && Number.isFinite(v)
const r1 = v => Math.round(v * 10) / 10
const median = a => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }

/** Share of frames that took clearly longer than the usual one (%). Independent of the refresh rate. */
function latePct(intervals) {
  const a = (intervals || []).filter(v => finite(v) && v > 0)
  if (a.length < 60) return null
  const usual = median(a)
  return r1(a.filter(v => v > usual * 1.5).length / a.length * 100)
}

/** reps: [{ gpu, cpu, late }] -> { ok, m: { gpu: { value, noise } ... } }. A metric without a value in every repeat is left out.
 *  `metrics` lets another test (lib/cpumem/speedtest) use the same noise rule; `min` on a metric lowers the repeats it needs. */
function summarize(reps, metrics = METRICS) {
  const list = (Array.isArray(reps) ? reps : []).slice(0, 9).filter(Boolean)
  const m = {}
  for (const d of metrics) {
    const v = list.map(r => r[d.key]).filter(x => finite(x) && x >= 0 && (d.unit === 'points' || x > 0))
    if (v.length < (d.min || REPEATS)) continue
    const mid = median(v), range = Math.max(...v) - Math.min(...v)
    m[d.key] = { value: Math.round(mid * 100) / 100, noise: r1(d.unit === 'pct' ? range / mid * 100 : range) }
  }
  return { ok: Object.keys(m).length > 0, m }
}

/** Rows for what both sides measured. change is positive when better; inside the noise the verdict is 'same'. */
function compare(before, after, metrics = METRICS) {
  const rows = []
  if (!before || !after) return rows
  for (const d of metrics) {
    const b = before.m && before.m[d.key], a = after.m && after.m[d.key]
    if (!b || !a) continue
    const raw = d.unit === 'pct' ? (a.value - b.value) / b.value * 100 : a.value - b.value
    const change = r1(d.better === 'up' ? raw : -raw)
    const noise = Math.max(d.floor, b.noise, a.noise)
    rows.push({ key: d.key, unit: d.unit, before: b.value, after: a.value, change, noise: r1(noise), verdict: Math.abs(change) <= noise ? 'same' : change > 0 ? 'better' : 'worse' })
  }
  return rows
}

// ── beside the test ──
const SMI_ARGS = '--query-gpu=temperature.gpu,pcie.link.width.current,clocks_throttle_reasons.hw_thermal_slowdown,clocks_throttle_reasons.sw_thermal_slowdown --format=csv,noheader,nounits'

function parseSmi(out) {
  const p = String(out || '').split(/\r?\n/)[0].split(',').map(s => s.trim())
  if (p.length < 4) return null
  const n = s => (/^\d+$/.test(s) ? Number(s) : null)
  const flag = s => (/^not active$/i.test(s) ? false : /^active$/i.test(s) ? true : null)
  return { temp: n(p[0]), width: n(p[1]), thermal: flag(p[2]) === true || flag(p[3]) === true }
}

/** Should the running test stop? sample: { temp, hot, cpuTemp } from whichever sensor answered. */
function hotReason(s) {
  if (!s) return null
  if ((s.temp != null && s.temp >= HOT_CORE_C) || (s.hot != null && s.hot >= HOT_HOTSPOT_C)) return 'hot'
  return null
}

/** What the samples taken under load say about the hardware. Only repeated readings count. */
function health(samples, { desktop } = {}) {
  const s = (samples || []).filter(Boolean), out = []
  const share = pred => s.filter(pred).length
  if (s.length < 4) return out
  if (share(x => x.thermal || (x.temp != null && x.temp >= HOT_CORE_C)) >= 3) out.push({ id: 'gpu-thermal', temp: Math.max(...s.map(x => x.temp || 0)) })
  if (share(x => x.cpuTemp != null && x.cpuTemp >= HOT_CPU_C) >= 3) out.push({ id: 'cpu-thermal', temp: Math.max(...s.map(x => x.cpuTemp || 0)) })
  // A desktop card under load on 4 lanes or fewer is in the wrong slot or badly seated. The link narrows at idle, so only the widest reading counts.
  const widths = s.map(x => x.width).filter(finite)
  if (desktop && widths.length >= 4 && Math.max(...widths) <= 4) out.push({ id: 'gpu-lanes', width: Math.max(...widths) })
  return out
}

// Programs using the processor while nothing should be: two readings 3 s apart, share of the whole CPU.
const HOG_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
function Snap { $h = @{}; foreach ($p in Get-Process) { if ($p.Id -gt 4 -and $null -ne $p.CPU) { $h[$p.Id] = @($p.ProcessName, $p.CPU) } }; $h }
$a = Snap; $t = [Diagnostics.Stopwatch]::StartNew(); Start-Sleep -Seconds 3; $b = Snap; $s = $t.Elapsed.TotalSeconds * [Environment]::ProcessorCount
$sum = @{}
foreach ($k in $b.Keys) { if ($a.ContainsKey($k) -and $a[$k][0] -eq $b[$k][0]) { $n = $b[$k][0]; $sum[$n] = [double]$sum[$n] + ($b[$k][1] - $a[$k][1]) } }
foreach ($e in $sum.GetEnumerator()) { $pct = [math]::Round($e.Value / $s * 100, 1); if ($pct -ge 3) { Write-Output ('JJHOG:' + $e.Key + '|' + $pct.ToString([Globalization.CultureInfo]::InvariantCulture)) } }
`
// Windows itself, the test, and this app are not "background programs" the user can close.
const NOT_HOGS = /^(idle|system|dwm|csrss|svchost|explorer|audiodg|registry|memory compression|powershell|conhost|wmiprvse|msmpeng|jylli.*|electron|nvidia-smi|fontdrvhost|services|lsass)$/i

function parseHogs(out) {
  const rows = []
  for (const m of String(out || '').matchAll(/^JJHOG:([^|\r\n]{1,60})\|(\d+(?:\.\d+)?)\s*$/gm)) if (!NOT_HOGS.test(m[1])) rows.push({ name: m[1], pct: Number(m[2]) })
  return rows.sort((a, b) => b.pct - a.pct).slice(0, 3)
}

module.exports = { REPEATS, METRICS, QUIET_CPU_PCT, HOT_CORE_C, latePct, summarize, compare, SMI_ARGS, parseSmi, hotReason, health, HOG_SCRIPT, parseHogs }
