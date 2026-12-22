'use strict'
// The speed check: a short synthetic test of this PC's own CPU and memory, so a change can be compared before and after. It is not a game benchmark
// and its numbers mean nothing against another PC. It writes nothing on the PC. Pure (script + parser + comparison rule); index.js runs it.
//   1  each physical core alone, pinned to that core            -> which core is fastest, and the single-core speed
//   2  every logical processor at once for HOLD_SECONDS         -> all-core speed, and how much of it is still there at the end
//   3  large copies on every core                               -> memory copy speed
//   4  a random pointer chase through a buffer bigger than the caches -> memory latency
// Output lines:  JJSPD:{"phase":"cores"|"hold"|"copy"|"latency", "i", "n"}   progress
//                JJSPD:{"done":true, "cores":[..], "single":[3], "seconds":[..], "copy":[3], "latency":[3], "busy":%, "battery":bool}
const bench = require('../auto-opti/bench')

const MARK = 'JJSPD:'
const CORE_MS = 250
const HOLD_SECONDS = 10
const COPY_MB = 64          // per thread, source and destination
const CHASE_MB = 128
const BUSY_PCT = 20         // background load above this before the test makes the result less trustworthy

// Each number is a median of three where the test can take three; the hold figure is one reading per run, so its noise floor is wider.
const METRICS = [
  { key: 'single', better: 'up', unit: 'pct', floor: 3 },
  { key: 'multi', better: 'up', unit: 'pct', floor: 3 },
  { key: 'hold', better: 'up', unit: 'points', floor: 4, min: 1 },
  { key: 'copy', better: 'up', unit: 'pct', floor: 5 },
  { key: 'latency', better: 'down', unit: 'pct', floor: 5 },
]

const SOURCE = `
using System; using System.Diagnostics; using System.Runtime.InteropServices; using System.Threading;
public static class JjSpeed {
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentThread();
  [DllImport("kernel32.dll")] static extern UIntPtr SetThreadAffinityMask(IntPtr thread, UIntPtr mask);
  public static long Sink;
  static long Work(int n, long x) {
    double d = 1.0001;
    for (int i = 0; i < n; i++) { x ^= x << 13; x ^= (long)((ulong)x >> 7); x ^= x << 17; d = d * 1.0000001 + (x & 1023) * 1e-9; if (d > 2.0) d -= 1.0; }
    return x + (long)d;
  }
  // millions of loop passes per second on one logical processor
  public static double Core(int logical, int ms) {
    double score = 0;
    Thread t = new Thread(delegate () {
      Thread.BeginThreadAffinity();
      SetThreadAffinityMask(GetCurrentThread(), (UIntPtr)(1UL << logical));
      Stopwatch w = Stopwatch.StartNew(); long x = 88172645463325252L;
      while (w.ElapsedMilliseconds < 60) x = Work(100000, x);
      long passes = 0; w.Reset(); w.Start();
      while (w.ElapsedMilliseconds < ms) { x = Work(100000, x); passes += 100000; }
      score = passes / w.Elapsed.TotalSeconds / 1e6; Sink ^= x;
      Thread.EndThreadAffinity();
    });
    t.Start(); t.Join();
    return score;
  }
  static long[] counters; static volatile bool stop;
  public static void Start(int threads) {
    stop = false; counters = new long[threads * 16];
    for (int i = 0; i < threads; i++) {
      int slot = i * 16;
      Thread t = new Thread(delegate () { long x = 2463534242L + slot; while (!stop) { x = Work(100000, x); counters[slot] += 100000; } Sink ^= x; });
      t.IsBackground = true; t.Start();
    }
  }
  public static long Total() { long s = 0; for (int i = 0; i < counters.Length; i += 16) s += Thread.VolatileRead(ref counters[i]); return s; }
  public static void Stop() { stop = true; Thread.Sleep(100); }
  // GB per second copied, all threads together
  public static double Copy(int threads, int mb, int ms) {
    int size = mb * 1024 * 1024;
    byte[][] a = new byte[threads][], b = new byte[threads][];
    for (int i = 0; i < threads; i++) { a[i] = new byte[size]; b[i] = new byte[size]; for (int k = 0; k < size; k += 4096) { a[i][k] = 1; b[i][k] = 1; } }
    long bytes = 0; Thread[] ts = new Thread[threads]; Stopwatch w = Stopwatch.StartNew();
    for (int i = 0; i < threads; i++) {
      int n = i;
      ts[i] = new Thread(delegate () { while (w.ElapsedMilliseconds < ms) { Buffer.BlockCopy(a[n], 0, b[n], 0, size); Interlocked.Add(ref bytes, size); } });
      ts[i].Start();
    }
    foreach (Thread t in ts) t.Join();
    return bytes / w.Elapsed.TotalSeconds / 1e9;
  }
  // nanoseconds per dependent read, one cache line at a time in a random single cycle
  public static double Chase(int mb, int reads) {
    int lines = mb * 1024 * 1024 / 64; int[] next = new int[lines * 16]; int[] order = new int[lines];
    for (int i = 0; i < lines; i++) order[i] = i;
    Random r = new Random(12345);
    for (int i = lines - 1; i > 0; i--) { int j = r.Next(i); int t = order[i]; order[i] = order[j]; order[j] = t; }
    for (int i = 0; i < lines; i++) next[order[i] * 16] = order[(i + 1) % lines] * 16;
    order = null;
    int p = 0; for (int i = 0; i < 200000; i++) p = next[p];
    Stopwatch w = Stopwatch.StartNew();
    for (int i = 0; i < reads; i++) p = next[p];
    w.Stop(); Sink ^= p;
    return w.Elapsed.TotalMilliseconds * 1e6 / reads;
  }
}`

/** cores: the first logical processor of each physical core (group 0 only); physical: threads used for the copy test. */
function buildScript({ cores = [0], threads = 1, physical = 1 } = {}) {
  const list = cores.filter(n => Number.isInteger(n) && n >= 0 && n < 64)
  const all = Math.max(1, Math.min(256, Math.floor(threads) || 1))
  const phys = Math.max(1, Math.min(64, Math.floor(physical) || 1))
  return `$ErrorActionPreference='Stop'
function Say($o) { [Console]::Out.WriteLine('${MARK}' + ($o | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush() }
Add-Type -TypeDefinition @'
${SOURCE}
'@
$busy = $null; try { $c = New-Object Diagnostics.PerformanceCounter('Processor Information', '% Processor Utility', '_Total', $true); [void]$c.NextValue(); Start-Sleep -Milliseconds 1000; $busy = [math]::Round($c.NextValue()) } catch {}
$battery = $false; try { $b = Get-CimInstance Win32_Battery -ErrorAction Stop | Select-Object -First 1; if ($b) { $battery = ($b.BatteryStatus -eq 1) } } catch {}
$ids = @(${list.join(',') || '0'})
$per = @()
for ($i = 0; $i -lt $ids.Count; $i++) { Say @{ phase = 'cores'; i = $i + 1; n = $ids.Count }; $per += [math]::Round([JjSpeed]::Core($ids[$i], ${CORE_MS}), 1) }
$best = $ids[[array]::IndexOf($per, ($per | Measure-Object -Maximum).Maximum)]
$single = @(1..3 | ForEach-Object { [math]::Round([JjSpeed]::Core($best, ${CORE_MS * 2}), 1) })
[JjSpeed]::Start(${all})
Start-Sleep -Milliseconds 500
$seconds = @(); $w = [Diagnostics.Stopwatch]::StartNew(); $last = [JjSpeed]::Total(); $at = 0.0
for ($s = 1; $s -le ${HOLD_SECONDS}; $s++) {
  Say @{ phase = 'hold'; i = $s; n = ${HOLD_SECONDS} }
  Start-Sleep -Milliseconds 1000
  $t = [JjSpeed]::Total(); $e = $w.Elapsed.TotalSeconds
  $seconds += [math]::Round(($t - $last) / ($e - $at) / 1e6, 1); $last = $t; $at = $e
}
[JjSpeed]::Stop()
$mb = ${COPY_MB}
$free = 0; try { $free = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024 } catch {}
if ($free -gt 0) { $mb = [int][math]::Max(8, [math]::Min(${COPY_MB}, $free / 4 / ${phys} / 2)) }
$copy = @(1..3 | ForEach-Object { Say @{ phase = 'copy'; i = $_; n = 3 }; [math]::Round([JjSpeed]::Copy(${phys}, $mb, 900), 2); [GC]::Collect() })
$lat = @(1..3 | ForEach-Object { Say @{ phase = 'latency'; i = $_; n = 3 }; [math]::Round([JjSpeed]::Chase(${CHASE_MB}, 4000000), 1); [GC]::Collect() })
Say ([ordered]@{ done = $true; cores = $per; ids = $ids; single = $single; seconds = $seconds; copy = $copy; latency = $lat; busy = $busy; battery = $battery })
`
}

/** One stdout line -> { phase, i, n } | { done: true, ... } | null. */
function parseLine(line) {
  const s = String(line || '')
  if (!s.startsWith(MARK)) return null
  try { const o = JSON.parse(s.slice(MARK.length)); return o && typeof o === 'object' ? o : null } catch { return null }
}

const arr = v => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]).map(Number).filter(n => Number.isFinite(n) && n > 0)
const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
const r1 = v => (v === null ? null : Math.round(v * 10) / 10)

/** The finished test -> { m: { single: {value, noise} ... }, cores: [{ n, score }], busy, battery } or null when it measured nothing. */
function summarize(o) {
  if (!o || !o.done) return null
  const single = arr(o.single), seconds = arr(o.seconds), copy = arr(o.copy), latency = arr(o.latency)
  const first = seconds.slice(0, 3), end = seconds.slice(-3)
  const hold = seconds.length >= 6 ? r1(mean(end) / mean(first) * 100) : null
  const reps = [0, 1, 2].map(i => ({ single: single[i], multi: first[i], hold: i === 0 ? hold : null, copy: copy[i], latency: latency[i] }))
  const s = bench.summarize(reps, METRICS)
  if (!s.ok) return null
  const ids = Array.isArray(o.ids) ? o.ids : [o.ids], scores = arr(o.cores)
  return { m: s.m, cores: scores.map((score, i) => ({ n: Number(ids[i]) || 0, score })), busy: Number.isFinite(Number(o.busy)) && o.busy !== null ? Number(o.busy) : null, battery: o.battery === true }
}

/** Rows for the metrics both runs have. Two runs on different hardware are never compared. */
function compare(before, after) {
  if (!before || !after || before.pc !== after.pc) return []
  return bench.compare(before, after, METRICS)
}

module.exports = { MARK, METRICS, BUSY_PCT, HOLD_SECONDS, SOURCE, buildScript, parseLine, summarize, compare }
