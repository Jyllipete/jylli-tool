# Latency "Cadence": what is measured, and what was checked

Gaming > Latency (page `latency-monitor`, Premium). Rule: unverified = not shipped. Back to [[Home]].

## What it measures
| Number | Source | Needs admin |
|---|---|---|
| Longest DPC / ISR routine, driver, processor, histogram, long stalls | Private kernel trace (system logger mode, flags DPC and INTERRUPT, QPC clock, raw timestamps). Duration = event time − `InitialTime`. PerfInfo opcodes 66/68/69 (DPC) and 67/50 (ISR) | yes |
| Routine address → driver file | `NtQuerySystemInformation(SystemModuleInformation)` with SeDebugPrivilege (Windows 11 24H2 hides addresses without it). Outside every module = "unnamed code" | yes |
| Per-processor DPC and interrupt time and rates | `Processor Information` performance counters, one category read a second | no |
| Timer resolution | `NtQueryTimerResolution` | no |
| Who asked for a faster timer | `powercfg /energy /xml /duration 5`, section matched by GUIDs so a localised report reads the same | yes |
| Driver maker, version, file date | the file's own version resource | no |
| Refresh rate (frame line) | `lib/auto-opti/display.js`, primary display; unread = the page says it assumes 60 Hz | no |
| Recorder cost | the sampler's own processor time | no |

One PowerShell process compiles `lib/latency/csharp.js` and prints one line a second. It runs only while the tab is visible or a recording runs.

## It changes nothing
The only thing created is its own trace session (`Jylli Latency <pid>-<n>`). It is stopped when stdin closes, on "stop", or when the app process ends. A force-killed sampler leaves the session; the app removes it right after the kill and again at start (`recover()`).

## Thresholds (Jylli's own, all in `lib/latency/findings.js`)
- Long: a DPC or ISR of 0.5 ms or more. Severe: DPC 2 ms, ISR 1 ms.
- One severe stall is a warning. Two, or one at twice the severe line, is the red verdict.
- A stall of at least one frame at the measured refresh rate is its own finding.
- Repeat: 3 long stalls from one driver. Busy processor: 10 % of its time in driver routines.
These are judgement calls, not a standard. The page shows the measured value beside every verdict.

## Compare
Decided by the 99th percentile of the per-second longest DPC and by long stalls per minute (tolerance 20 %, at least 50 µs / 0.5 per minute). The single longest stall is shown but does not decide: one peak is noise. Needs 30 measured seconds on both sides; different activities are flagged.

## Driver text
`lib/latency/drivers.js` is the only table. Unlisted files keep their file name and get neutral text. "What usually helps" is general vendor-neutral advice; the app never claims a fix worked without a recording.

## Checked on DESKTOP-DBONSL1 (Windows 11 build 26200, i5-1135G7), 2026-11-29
- `tools/latency-probe` elevated: trace started, 219 modules, 0 lost events, every routine resolved; trace DPC counts follow the counter's DPC rate with about a second of flush delay. Session gone after "stop", after stdin close, and after kill + cleanup script. The capture is `test/fixtures/latency/probe-desktop.jsonl`.
- Without administrator rights: counters flow, the trace reports `not-admin`.
- Sampler start: about 3 s (7 s on the first run after the C# changed).
- Timer report parsed from a real `powercfg` XML (`test/fixtures/latency/energy-timer.xml`).
- Real app, elevated, free account: lock page, measurement calls rejected, clean quit, no trace session left.
- Real data through the real `// ─── Latency` block of main.js and the real interface (a test harness that alone answers "premium"): 41 s live, 0 lost events, recorder cost 0.03 % CPU, about 84 MB memory; longest stall ACPI.sys 1.58 ms; driver file facts and the timer report read; a 2 minute recording ran to its end with the tab closed; a game start/end through the service saved a recording; CSV written; compare shown; no trace session left after each stop.
- Known quirk: Windows delivers trace buffers about once a second, so now and then one second arrives empty and the next carries both (3 of 160 seconds in the recordings above, more at the start). Maxima and totals are unaffected. Forcing a flush each second (`ControlTrace` code 3) was tried and made it worse, so it is not used.
- The 99th percentile counts those empty seconds, so it can read very slightly low on short recordings.

## Not checked
- The unlocked tab inside the packaged app with a real Premium account.
- A real game starting and ending a recording through the game detector (the service calls were driven directly).
- Machines with more than 64 logical processors; ARM64.
- Running next to anti-cheat drivers or another tracing tool.
- The native save dialog of the CSV export.

## Release note (add to WHATS_NEW in the next release)
- EN: Latency tab "Cadence": see which driver stalls your PC, record while you play, and compare before and after a change
- FI: Viive-välilehti "Cadence": näe, mikä ajuri pysäyttää koneesi, tallenna pelatessa ja vertaa ennen ja jälkeen muutoksen
