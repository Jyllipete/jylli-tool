'use strict'
// Background check: how busy Windows is while you do nothing. Ten samples of the CPU used by everything except Jylli Tool and the
// sampling itself, read from the performance classes (same values in every Windows language). Nothing is written.
// Two runs differ only when their typical ranges (the samples without the highest and lowest) do not overlap.

const MARK = 'JJQUIET:'
const SAMPLES = 10
const GAP_MS = 2500
const MIN_DIFF = 0.5   // percentage points of the whole CPU: below this a difference is not worth a sentence

/** ownPids = the app's own processes, never counted; what they started is left out too. */
function script(ownPids = [], { samples = SAMPLES, gapMs = GAP_MS } = {}) {
  const own = ownPids.map(Number).filter(Number.isInteger).join(',')
  return `$ErrorActionPreference='SilentlyContinue'
$own = @(${own}) + $PID
$cores = [Environment]::ProcessorCount
# helpers the app started (sensor reader, PowerShell hosts) are Jylli too: add every process whose parent is already ours
$procs = @(Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId)
do { $more = @($procs | Where-Object { $own -notcontains [int]$_.ProcessId -and $own -ne $PID -contains [int]$_.ParentProcessId } | ForEach-Object { [int]$_.ProcessId }); $own += $more } while ($more.Count)
$s = @(); $by = @{}; $count = 0
for ($i = 0; $i -lt ${samples}; $i++) {
  Start-Sleep -Milliseconds ${gapMs}
  $all = @(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -Property Name, IDProcess, PercentProcessorTime | Where-Object { $_.Name -ne '_Total' -and $_.Name -ne 'Idle' })
  if (-not $all.Count) { continue }
  $count = $all.Count
  $sum = 0
  foreach ($p in $all) {
    $n = $p.Name -replace '#\\d+$', ''
    if ($own -contains [int]$p.IDProcess -or $n -eq 'WmiPrvSE') { continue }
    $v = [double]$p.PercentProcessorTime / $cores
    $sum += $v
    if ($v -gt 0) { $by[$n] = [double]$by[$n] + $v }
  }
  $s += [math]::Round($sum, 2)
}
$top = @($by.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 5 | ForEach-Object { @{ name = $_.Key; cpu = [math]::Round($_.Value / [math]::Max(1, $s.Count), 2) } })
'${MARK}' + (@{ samples = @($s); processes = $count; top = $top } | ConvertTo-Json -Compress -Depth 4)
`
}

/** stdout -> { median, lo, hi, processes, top, samples } or null when fewer than half the samples were read. */
function parse(out, { samples = SAMPLES } = {}) {
  const line = String(out || '').split(/\r?\n/).reverse().find(l => l.startsWith(MARK))
  if (!line) return null
  let o
  try { o = JSON.parse(line.slice(MARK.length)) } catch { return null }
  const s = [].concat(o && o.samples != null ? o.samples : []).map(Number).filter(n => Number.isFinite(n) && n >= 0)
  if (s.length < Math.ceil(samples / 2)) return null
  const sorted = s.slice().sort((a, b) => a - b)
  const trimmed = sorted.length > 4 ? sorted.slice(1, -1) : sorted
  const mid = Math.floor(sorted.length / 2)
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  const round = n => Math.round(n * 10) / 10
  return {
    median: round(median), lo: round(trimmed[0]), hi: round(trimmed[trimmed.length - 1]), samples: s.length,
    processes: Number(o.processes) || 0,
    top: [].concat(o.top || []).filter(t => t && t.name).slice(0, 5).map(t => ({ name: String(t.name).slice(0, 60), cpu: round(Number(t.cpu) || 0) })),
  }
}

/** 'lower' | 'higher' | 'same' (no measurable difference) */
function compare(before, after) {
  if (!before || !after) return null
  if (Math.abs(after.median - before.median) < MIN_DIFF) return 'same'
  if (after.hi < before.lo) return 'lower'
  if (after.lo > before.hi) return 'higher'
  return 'same'
}

module.exports = { MARK, SAMPLES, GAP_MS, MIN_DIFF, script, parse, compare }
