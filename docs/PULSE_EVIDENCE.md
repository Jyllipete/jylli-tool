# Pulse evidence

Since 2026-12-27 Pulse is part of Competitive Mode: the frame view, sessions, pre-flight and HUD below live on the Compete page. The boost and its
before/after measurement were removed; `docs/COMPETE_EVIDENCE.md` covers what a session changes now.

`lib/pulse/` only reads, says and measures what this file justifies. A number that cannot be measured is shown as "not measured" (an en dash) and never counts as zero, as a pass or as a fail. Anything unconfirmed is not shipped.

Where a threshold is **ours**, it says so: it is a judgement tuned on recorded sessions, not a vendor figure. Where it is **measured**, the app reads it from the PC at run time.

## What is measured, and from where

| Value | Source | Notes |
|---|---|---|
| Frame time (every frame) | PresentMon, `MsBetweenPresents`, game process only (`spawnPresentMon` with the game PID, tapped in `main.js`) | The only per-frame source. No PresentMon, no frames, and the Limiter says "waiting for frames". |
| CPU load, RAM, network | Telemetry hub, source `os` (`lib/os-poller.ps1`) | 1 Hz. |
| CPU temperature, CPU power | Telemetry hub, source `sensor` (JylliSensor / LibreHardwareMonitor) | Missing without the sensor service; shown as not measured. |
| GPU load, temperature, hotspot, power, clocks, VRAM | Telemetry hub, source `nvidia` (`nvidia-smi`) | NVIDIA only today. |
| Heaviest background process | `Win32_PerfFormattedData_PerfProc_Process`, one query every 5 s while a session records or a Pulse window is open (`puBgOnce`) | Share of the whole CPU; the game's own process is excluded. Fed into the hub as `bg.cpu`. |
| Windows Update activity, pending restart, power plan | One PowerShell probe on demand (`puProbe`) | `TiWorker` / `MoUsoCoreWorker` running; the two documented RebootPending / RebootRequired registry keys; `powercfg /getactivescheme` matched against the High performance and Ultimate Performance GUIDs. |

Every vitals tile shows the source it came from and greys out when the value is older than 5 s.

## Frame statistics (`frames.js`)

Definitions match `lib/frame-stats.js`, so the tab, the Cockpit, the FPS HUD and Replay agree.

- Average FPS = 1000 / mean frame time. 1% low = 1000 / mean of the slowest 1% of frames. 0.1% low likewise. These are the app's long-standing definitions, not the "99th percentile" some tools use; the 99th percentile frame time is shown separately.
- The live window is the last 4 s of rendered time. Frame time is the clock, so a paused game adds nothing. If no frame arrived for 2.5 s the game is "not rendering" and every FPS number reads not measured.
- Fewer than 10 usable frames (0 < ms < 1000) gives no statistics.
- **Pacing score, 0 to 100 (ours).** Half from jitter (median absolute deviation over the median frame time, 0 at 0.2 or more) and half from the slow tail (p99 over the median, 0 at 3.0 or more, no penalty up to 1.2). It exists because two sessions with the same average can feel very different.

## Hitches and their causes (`attribution.js`, shared with FiveM)

- A **hitch** is a frame, or a run of adjacent seconds, whose slowest frame is at least `max(60 ms, 4 x the typical frame time)` (ours). One function, `hitchLimit`, serves the live river, the debrief and FiveM.
- A cause is named only when telemetry recorded within 2 s supports it; otherwise the hitch is `unknown`. Network events are listed separately and are never blamed for frame hitches. Causes, in priority order, with ours thresholds:

| Cause | Rule |
|---|---|
| `thermal` | CPU package at least 95 C, or GPU core at least 87 C |
| `vram-full` | VRAM used / total at least 95% |
| `ram-pressure` | RAM load at least 92% |
| `background-spike` | a non-game process using at least 35% of the CPU |
| `gpu-bound` | GPU load at least 97% |
| `cpu-bound` | CPU load at least 90% |
| `clock-drop` | GPU clock at most 85% of the session median (debrief only; the live view has no baseline) |

- The live river tags a hitch with the nearest 4 Hz sample of the vitals, and only when that sample is within 2 s of the hitch (`sampleCauses`). Otherwise it says unknown.

## The Limiter (`limiter.js`)

One verdict from the last few seconds, checked in this order. The first that applies wins.

When PresentMon reports CPU and GPU busy time (median of at least 60 recent frames), the GPU rule is "GPU busy for 90 % or more of the frame" instead of load, and after the capped check there is one more verdict, `cpuframe`: CPU busy 90 % or more of the frame with the GPU under 75 %. The 90 and 75 are ours and are not checked against a real game.

1. thermal, VRAM full, RAM full, background app, GPU at 97% or more (`gpu`), CPU at 90% or more (`cpu`), GPU clock dropped (same thresholds as above).
2. **capped**: frames are steady (p99 under 1.25 x the median, jitter under 0.06) and the average sits within 2% of a common cap (30, 40, 45, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 175, 240, 360).
3. **balanced**: nothing is maxed out.

"GPU-bound" is shown as the healthy way to be limited, not as a fault. A missing sensor can never create a verdict; with no frames the verdict is `idle`.

## Pulse score, 0 to 1000 (`score.js`)

| Part | Weight | Formula (ours) |
|---|---|---|
| Smoothness | 0.45 | pacing score / 100 |
| Stability | 0.30 | (1% low / average - 0.4) / 0.45, clamped to 0..1 |
| Thermal headroom | 0.25 | (95 - hottest of CPU and GPU) / 25, clamped to 0..1 |

A part that was not measured is left out and the rest renormalised (`js/score.js`), so it can neither raise nor lower the score. Smoothness or stability must be measured: a cool PC with a boost but no frames behind it has no score. The debrief shows each part with the number behind it. Colour: 800 and up good, 600 and up fair, below that poor.

## The boost: plan, apply, prove, undo (`plan.js`, `measure.js`, `activatePulse`)

A boost is not a fixed list. `plan.js` (pure) takes facts about this PC, this game and what is running and returns **changes** (applied, read back, undone), **skipped** changes with the reason, and **recommendations** (never done by Pulse). If no change applies it says so ("nothing safe to change, Pulse is only measuring"). Thresholds are ours.

| Change | Applied when | Expected effect (not measured per PC) | Cost |
|---|---|---|---|
| Power plan Balanced to High performance | Desktop, not a dual-CCD X3D, the active plan is exactly Balanced, a High performance plan exists | Clocks stay up when load jumps; helps responsiveness | More idle power and heat. Verified with `powercfg /getactivescheme`. Undone through the journal, unless you changed the plan since (then it is left alone and the log says so) |
| Game process to AboveNormal | Game running and currently Normal or BelowNormal (a deferred apply happens when the watcher sees the game) | Only matters while the CPU is contended | None when idle. Verified by reading the class back; Windows refusing (protected process) is shown as failed, not done |
| Lower busy background apps to BelowNormal | Process using at least 2 % of the CPU, currently Normal, not on the protected list (system, shell, launchers, anti-cheat, voice/streaming/audio, peripheral software, Jylli) | Frees CPU time only if they compete with the game | They run slower while you play. Processes are identified by pid, name and start time, so a reused pid is never touched |

Recommendations (shown, never done): laptop on battery or not (use the Windows power mode), dual-CCD X3D on a non-Balanced plan, no High performance plan, an app using at least 20 % of the CPU, RAM at 85 % or more (names the biggest app), Game Mode off, Windows Update busy, CPU at 85 C or more before the game.

### Retired, and why

- **Timer resolution 0.5 ms**: the request was made inside a short-lived PowerShell process and died with it; since Windows 10 2004 it is per process anyway. It did nothing and was reported as done.
- **"Core parking off" and boost mode**: wrote a minimum of 0 % cores (which allows parking everything; High performance defaults to 100 %) and weakened the boost mode. It did the opposite of its name.
- **MMCSS SystemResponsiveness / Games task**: only affects threads that register with MMCSS; the original was only kept in memory and the game watcher wrote its own value first, so the restore left a change behind.
- **GPU and NIC interrupt affinity**: takes effect only after the device restarts or the PC reboots, so it did nothing during the session and became permanent if the PC rebooted mid-session.
- **Closing browsers, launchers and OneDrive**: force-killed apps (lost work, not reversible, Steam for CS2). Now only a recommendation.
- **Lowering every Normal process**, including voice chat, streaming and launchers (a game started from a lowered launcher inherits the low priority).
- **Boost steps as 15 % of the Pulse score**: a command running is not a result. The score now uses smoothness, stability and thermal headroom only.

### Before and after (`measure.js`)

"Before" is up to 15 s of rendered frames drawn just before the boost (at least 5 s, otherwise "no before reading"). "After" is 15 s of rendered frames starting 5 s after the boost settled. They are different moments of play, so the card says so, and marks the comparison weak when the limiter verdict differs between the windows and as capped when either window sat at a frame cap (then Pulse can only affect steadiness). No frames, no numbers.

### Restore and recovery

Every change is a journal entry with control `pulse:power`, `pulse:priority` or `pulse:deprio` (priorities use the change kind `pulse-priority`, with an undo handler in `main.js`). Restore runs when the boost ends, the game closes, activation fails, the app quits (inside the quit cleanup race) and, after a crash or forced shutdown, at the next start (`pulseRecover`, which also replays snapshots left by older Pulse versions and a stale watcher MMCSS value). A process that is gone, or whose priority you changed since, counts as restored. A failed restore keeps the journal entry and is retried at the next start.

## Pre-flight (`preflight.js`)

| Check | ok | warn | bad | Fix offered |
|---|---|---|---|---|
| Temperature | under 75 C | 75 C or more | 90 C or more | none |
| Memory | under 70% | 70% or more | 85% or more | Game Shield |
| Background load | under 20% | 20% or more | 35% or more | Game Shield |
| Windows Update | not running | running | n/a | Update Guard (see [[GAMEAUTO_EVIDENCE]]: it holds one service, it does not block all update activity) |
| Power plan | High / Ultimate, or Balanced on a laptop / dual-CCD X3D | Balanced on a plain desktop | n/a | the boost |
| Game Mode | on | off | n/a | none (a Windows setting) |
| Pending restart | none | waiting | n/a | none |

A fix is offered only where Pulse already has an action for it. Unreadable inputs are `unknown`, never ok.

## Session debrief (`session.js`)

Built when a recorded session ends: hitches and causes (`attribution.analyze`), the score, the boost steps, the PC before the boost (taken when the boost began) against the middle of the session, the change against the previous session of the same game, the player's marks, and a 120-point ribbon for the session list. The pacing score for a whole session uses the 1 s bins (steadiness of the per-second frame time and the share of seconds that hitched).

## Removed, and why

- **Per-game "FPS gain" estimates in the thermal audit.** They were a fixed 120 FPS baseline times a per-game constant, not a measurement.
- **The pre-arm "defer" button.** It deferred nothing; the handler only echoed its input.
- **ARIA "prediction" chips.** The main process never emitted that event.
- **The affinity and MMCSS checkboxes in the old window.** The main process ignored them.
- **The old window's P/E-core divider.** It guessed hybrid layout from the core count and was wrong on SMT CPUs.
- **`pulse-prearm-scan`, `pulse-baseline-*`, `pulse-get-history`.** No caller remained after the rebuild. `pulse-save-session` still writes `game-history.json`.
