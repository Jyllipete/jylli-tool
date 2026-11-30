'use strict'
// Processes tab: ONE read-only PowerShell probe of every running process, and its parser. Nothing here changes the PC.
//   JJPROCMETA:cores|totalKB|freeKB|cpuRead(0/1)|admin(0/1)
//   JJPROC2:pid|name|startFileTime|cpuCounter|workingSetBytes|privateBytes|suspended(0 none, 1 some, 2 every thread)
//   JJPROCEND                       without it the output was cut off and is not used
// cpuCounter is the Windows per-process counter (percent of ONE logical processor); the parser divides by the core count. Empty = not read.
const META = 'JJPROCMETA:', ROW = 'JJPROC2:', END = 'JJPROCEND'

function buildScript() {
  return `$ErrorActionPreference = 'SilentlyContinue'
$cores = [Environment]::ProcessorCount
$perf = @{}
Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | ForEach-Object { $perf[[int]$_.IDProcess] = $_.PercentProcessorTime }
$os = Get-CimInstance Win32_OperatingSystem
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
'${META}' + $cores + '|' + $os.TotalVisibleMemorySize + '|' + $os.FreePhysicalMemory + '|' + [int]($perf.Count -gt 0) + '|' + [int]$admin
foreach ($p in Get-Process) {
  if ($p.Id -le 0) { continue }
  $st = ''; try { $st = $p.StartTime.ToFileTimeUtc().ToString() } catch {}
  $n = 0; $s = 0
  foreach ($t in $p.Threads) { $n++; if ($t.ThreadState -eq 'Wait' -and $t.WaitReason -eq 'Suspended') { $s++ } }
  $sus = 0; if ($n -gt 0 -and $s -eq $n) { $sus = 2 } elseif ($s -gt 0) { $sus = 1 }
  $cpu = ''; if ($perf.ContainsKey([int]$p.Id)) { $cpu = [string]$perf[[int]$p.Id] }
  '${ROW}' + $p.Id + '|' + $p.ProcessName + '|' + $st + '|' + $cpu + '|' + $p.WorkingSet64 + '|' + $p.PrivateMemorySize64 + '|' + $sus
}
'${END}'
`
}

const num = v => { if (v === '' || v == null) return null; const n = Number(v); return Number.isFinite(n) ? n : null }
const round1 = n => Math.round(n * 10) / 10

/** stdout -> { cores, totalMB, usedMB, cpu, cpuOk, admin, procs: [{ pid, name, st, cpu, ws, priv, sus }] } or null when the read failed. */
function parse(out) {
  const lines = String(out || '').split(/\r?\n/)
  if (!lines.some(l => l.trim() === END)) return null
  const metaLine = lines.find(l => l.startsWith(META))
  if (!metaLine) return null
  const m = metaLine.slice(META.length).trim().split('|')
  const cores = Math.max(1, num(m[0]) || 1), totalKB = num(m[1]), freeKB = num(m[2]), cpuOk = m[3] === '1'
  const procs = []
  for (const l of lines) {
    if (!l.startsWith(ROW)) continue
    const f = l.slice(ROW.length).trim().split('|')
    const pid = num(f[0])
    if (f.length < 7 || !pid || pid <= 0 || !f[1]) continue
    const raw = num(f[3])
    procs.push({
      pid, name: f[1], st: /^\d+$/.test(f[2]) ? f[2] : '',
      cpu: cpuOk && raw != null ? round1(Math.min(100, Math.max(0, raw / cores))) : null,
      ws: round1((num(f[4]) || 0) / 1048576), priv: round1((num(f[5]) || 0) / 1048576),
      sus: num(f[6]) || 0,
    })
  }
  if (!procs.length) return null
  return {
    cores, cpuOk, admin: m[4] === '1', procs,
    totalMB: totalKB ? Math.round(totalKB / 1024) : null,
    usedMB: totalKB && freeKB != null ? Math.max(0, Math.round((totalKB - freeKB) / 1024)) : null,
    cpu: cpuOk ? round1(Math.min(100, procs.reduce((a, p) => a + (p.cpu || 0), 0))) : null,
  }
}

module.exports = { buildScript, parse, META, ROW, END }
