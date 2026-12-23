'use strict'
// Memory check: writes patterns over a chosen amount of free memory from every processor thread, reads them back and counts mismatches.
// buildScript/parseLine/plan are pure. It runs in its own PowerShell process so cancel is a plain kill. An error proves a problem;
// a pass does not prove stability (it cannot reach memory that is in use, and some faults need hours or heat).
const MARK = 'JJMEM|'
const BLOCK_MB = 64
const KEEP_FREE_MB = 2048      // left for Windows so the test itself does not push the PC into the page file
const MIN_MB = 512
const SIZES = ['quick', 'half', 'most']
const PASSES = [1, 3, 10]

/** Megabytes to test for a choice, or null when there is not enough free memory. */
function plan(freeMB, size) {
  const room = Math.floor((Number(freeMB) || 0) - KEEP_FREE_MB)
  if (room < MIN_MB) return null
  const want = size === 'most' ? room : size === 'half' ? room / 2 : Math.min(2048, room)
  return Math.max(MIN_MB, Math.floor(want / BLOCK_MB) * BLOCK_MB)
}

const CS = `using System; using System.Collections.Generic; using System.Diagnostics; using System.Threading; using System.Threading.Tasks;
public static class JjMem {
  static void Say(string s) { Console.Out.WriteLine("${MARK}" + s); Console.Out.Flush(); }
  static long Value(int step, long at) {
    unchecked {
      if (step == 0) return 0x5555555555555555L;
      if (step == 1) return (long)0xAAAAAAAAAAAAAAAAUL;
      long v = at * (long)0x9E3779B97F4A7C15UL;
      return step == 2 ? v : ~v;
    }
  }
  public static void Run(int mb, int passes, int threads) {
    int words = ${BLOCK_MB} * 1024 * 1024 / 8;
    var blocks = new List<long[]>();
    try { for (int i = 0; i < mb / ${BLOCK_MB}; i++) blocks.Add(new long[words]); } catch (OutOfMemoryException) { }
    if (blocks.Count == 0) { Say("fail|memory"); return; }
    Say("start|" + (blocks.Count * ${BLOCK_MB}));
    var po = new ParallelOptions { MaxDegreeOfParallelism = threads };
    long errors = 0; var sw = Stopwatch.StartNew();
    for (int p = 0; p < passes; p++) {
      for (int step = 0; step < 4; step++) {
        Parallel.For(0, blocks.Count, po, b => { var a = blocks[b]; long at = (long)b * words; for (int i = 0; i < a.Length; i++) a[i] = Value(step, at + i); });
        Parallel.For(0, blocks.Count, po, b => { var a = blocks[b]; long at = (long)b * words; long bad = 0; for (int i = 0; i < a.Length; i++) if (a[i] != Value(step, at + i)) bad++; if (bad != 0) Interlocked.Add(ref errors, bad); });
        Say("step|" + (p * 4 + step + 1) + "|" + (passes * 4) + "|" + errors);
      }
    }
    Say("done|" + passes + "|" + errors + "|" + (blocks.Count * ${BLOCK_MB}) + "|" + (int)Math.Ceiling(sw.Elapsed.TotalSeconds));
  }
}`

function buildScript({ mb, passes, threads }) {
  const n = v => Math.max(1, Math.floor(Number(v) || 1))
  return `$ErrorActionPreference='Stop'
try { [Diagnostics.Process]::GetCurrentProcess().PriorityClass = 'BelowNormal' } catch {}
try {
  Add-Type -TypeDefinition @'
${CS}
'@
  [JjMem]::Run(${n(mb)}, ${n(passes)}, ${n(threads)})
} catch { '${MARK}fail|script' }
`
}

/** one output line -> { phase, ... } or null */
function parseLine(line) {
  if (!String(line).startsWith(MARK)) return null
  const p = String(line).slice(MARK.length).trim().split('|')
  const num = i => Number(p[i]) || 0
  if (p[0] === 'start') return { phase: 'start', mb: num(1) }
  if (p[0] === 'step') return { phase: 'step', i: num(1), n: num(2), errors: num(3) }
  if (p[0] === 'done') return { phase: 'done', passes: num(1), errors: num(2), mb: num(3), seconds: num(4) }
  if (p[0] === 'fail') return { phase: 'fail', why: p[1] || 'script' }
  return null
}

module.exports = { plan, buildScript, parseLine, MARK, SIZES, PASSES, KEEP_FREE_MB }
