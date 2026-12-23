# Home evidence

Home only says what other engines recorded. It runs no scan of its own except when "Catch up" is pressed. This file says where each number comes from and why it is weighted the way it is. Rule: **unverified = not shipped**.

## The Jylli Index (0-100)
`lib/home/model.js`. Three pillars, blended with `js/score.js`, which leaves out anything not measured and renormalises. Nothing unmeasured is ever counted as 0 or as an average.

| Pillar | Weight | Source | Not measured when |
|---|---|---|---|
| Health | 50 | Vitals score (`diag2-cached`, `lib/diagnostics/grade.js`). Fallback: the quick `get-health-score` | No checkup yet and no quick score |
| Tuned | 30 | `settings.tweak_*` = applied, against the tweaks `get-applicability` marks `recommended` for this PC. Tweaks found changed back (`run-tweak-health`) count as not applied | The hardware profile does not exist yet, or nothing applies to this PC |
| Protected | 20 | Newest restore point (70 %: fresh 1, older than 7 days 0.5, none 0) and administrator rights (30 %) | Both unknown |

- **No Index without Health.** Tuning and protection say little about how the PC is doing, so with no measured Health pillar Home shows no number.
- **Why 50 / 30 / 20.** This is a judgement call, not a measurement. Health comes first because the Vitals score is the only pillar built from many real checks. Tuned is next because it is what the app exists to change. Protected is smallest because it is a safety margin, not a condition of the PC. The drawer shows every input, so the weights are never hidden.
- **A checkup older than 30 days** still counts but is flagged stale, and the lead text says so.
- **Headline** follows the weakest measured pillar: below 60 and with more than one pillar measured, the sentence names it.
- **Score line**: the recorded daily readings as a step line, with a mark on each day the journal has a change. Nothing between readings is interpolated.
- **History**: one reading per UTC day in `jt_home.json`, 60 days. The trend chip compares with about a week ago and needs at least a day between readings.

## Moves
`lib/home/moves.js`. Ranks real state, merged with the concierge's moves (`js/concierge.js`). A concierge move a Home move already covers is dropped. One move per tab. Blocking moves first, then score. Home splits the list in two: steps Jylli can run itself (Catch up) and moves that need the user's choice (Needs you).

| Move | Raised when | Base |
|---|---|---|
| Create restore point (blocking) | No restore point at all | 100 |
| Fix serious findings | A Vitals finding is `critical` or `high` (blocking if `critical`) | 92 |
| Apply tweaks again | `run-tweak-health` found applied tweaks changed back | 88 |
| First Auto-Optimize run | `aom_last_run` does not exist | 86 |
| Refresh restore point | Newest is older than 7 days | 82 |
| First Vitals checkup | No checkup | 70 |
| Auto-Optimize again | Last run older than 30 days | 55 |
| Restart as admin | Not elevated | 50 |
| Free space | Last Cleanup scan, safe lane only, found 500 MB or more (scan not older than 14 days) | 45+ |
| Remove what is not used | Debloat summary has 3 or more safe items | 38 |
| Check / restore BIOS settings | A BIOS visit waits to be checked, or a BIOS update turned a setting off | 74 / 72 |
| A game got slower | `lib/games/regress.js` | 78 |
| Main monitor on the motherboard | See below | 84 |
| Watch this game | A game is running | 30 |

**What a row claims.** Only measured or recorded things. No estimated duration and no impact label (the ranking weight is never shown). Lean's count is the number of items its in-use checks ticked by default, worded "safe to switch off", never "you do not use".

"Not now" hides a move for 3 or 30 days (`settings.homeSnooze`); hidden ones can be brought back. It never dismisses anything for good.

## Catch up
`lib/home/queue.js` is the only rule for what may run; `lib/home/run.js` runs it. IPC `home2-plan/run/stop/run-status`; main accepts only ids that are in its own plan.

| Step | Order | Engine | Can be undone |
|---|---|---|---|
| Restore point | 1 | `restoreSvc().createNow` | adds a safety net |
| Quick checkup | 2 | `diagSvc()` quick scan | only reads |
| Put back settings that changed back | 3 | change journal batch | yes, through the journal |
| Safe-lane cleanup | 4 | `cleanupSvc` run | no, and the row says so |

- If the restore point fails, the steps that change or delete are skipped, not forced.
- Nothing starts while a game runs, one run at a time, Stop ends after the current step, and a run cut by a crash is marked interrupted.
- Every step is read back; the receipt stays on Home for 24 h.

## Since your last visit
`lib/home/digest.js`: sessions played, score change, settings that changed back, new graphics driver or Windows build (read once per visit), a game that got slower, automatic sessions, restore point. A visit is new after an app start or 30 minutes away. No lines, no section.

## Play
`lib/home/play.js`: up to six installed games, favourites and recent first. FPS and 1 % low come from recorded sessions, otherwise "FPS not measured yet". Launch goes through `games2-launch`.

## Monitor check (reads only)
- **Main monitor on the motherboard** (`igpuDisplay` in `lib/gpu/findings.js`): the primary display is on an adapter `classifyGpu` calls integrated, the PC has a graphics card, it is not a laptop (an unknown form factor says nothing) and the session is not remote. Home reads the GPU tab's recorded scan, so it appears only after that tab has scanned once. Also GPU finding `display-on-igpu`.

A second check (Windows "Respect power settings when indexing") was built and removed on 2026-12-23: the real-PC test found no such toggle on the Search page of this desktop (build 26300), so the advice could not be followed.

## Proof Ledger
`lib/home/proof.js`. A tile exists only if there is recorded evidence. No evidence means no tile.

| Tile | Source |
|---|---|
| Boot time before / after | `auto-opti-verify`, kept by `home2` (`noteVerify`) because the verify result is gone once dismissed. Needs both readings and a restart |
| Space reclaimed | `jt_cleanup_history.json` (`freedBytes`); falls back to the last Auto-Optimize run's counter |
| Items removed | `aom_last_run.counters` (startup items, tasks) and `debloat2-summary` count |
| Tweaks holding | Applied tweaks minus the ones found changed back |
| This week | `jt_journal.jsonl`, last 7 days, one batch = one run; undo entries are not counted |

Not shown, on purpose: an estimate of "what you can gain". No source measures it before a run.

## Timeline
`lib/home/trace.js` (tabs, spikes, your normal, narrator, pins), `lib/home/processes.js` (the process list), `js/home/trace-view.js` (canvas). One surface for live data and for the recorded week.

**Sources**
- Live (1 min / 10 min): the telemetry hub. `telemetry-series` backfills up to 10 minutes from its ring, then `twin-telemetry` (4 Hz) follows. The ring keeps only the source that currently wins a key (the same rule as the snapshot), because the OS counter and the sensor bridge report CPU load at different rates and scales and would zigzag one line.
- Disk activity (`disk.load`, `disk.read`, `disk.write`): the PhysicalDisk `_Total` performance counters in `lib/os-poller.ps1`. A PC with those counters switched off has no such keys and the Disk tab says so.
- 7 days: `get-metrics-history` (CPU and RAM only, one sample a minute) and the journal. GPU, Disk and Network were never recorded, so those tabs are disabled in that window.
- A missing sensor reads "Not available" with its reason (no driver, no sensor, needs administrator rights). A gap of more than 3 s breaks the line. Nothing is interpolated.
- The 10-minute window smooths percentage lines with a 5-sample moving average for display only. Spike detection and the crosshair readout use the raw samples.

**Spike rule** (`spikes()`, thresholds per tab in `TABS`): a rise of 25 points or more within 5 s that ends at 60 % or higher (CPU), or 85 % or higher held for 5 s. Memory and disk have their own thresholds. One event, one flag: nothing new fires for 20 s.

**What caused it**: one per-process read (`home2-culprit`, `Win32_PerfFormattedData_PerfProc_Process`), taken 2 s after the spike starts so the counters have a full interval. Instances of one program are added up (twenty Chrome processes are one browser). A process is named only when it clearly stands out: 15 % of the CPU, 300 MB of private memory, or 2 MB/s of disk transfer. Below that the flag says the load is spread across many. During a game nothing is read (the read would add load) and the flag says so. A read must finish within 12 s of the spike or it is discarded. At most one read every 6 s. Spikes from before Home was opened are pinned too, marked "the cause was not recorded".

**The process list** (`processes.js`, about 23 entries): Windows Defender, the search indexer, Windows Update, the compatibility check, service hosts, the shell, the common browsers, game launchers, OneDrive, Teams, Discord, VS Code, NVIDIA services, PowerShell and Jylli Tool itself. Each has a name and a sentence that says "usually": it describes what the program normally does, never a claim about this moment. A process not in the list is shown by its executable name and nothing else. PowerShell is worded "this can include Jylli Tool's own readings", because the app uses PowerShell to read the PC.

**Your normal**: the 25th to 75th percentile of that metric around this hour of the day (plus or minus one hour), from earlier days only. It needs samples on 3 or more different days, otherwise it is not shown and the narrator does not compare. "High" means above the 75th percentile by 25 % and by at least 10 points.

**Throttle limit**: the line on the temperature axis is `THERMAL_LIMIT` in `lib/pulse/attribution.js` (CPU 95 °C, GPU 87 °C), the same numbers Pulse uses to call a hitch thermal.

**Pins**: Jylli changes (journal batches), game start and end, restore points, spikes. Changes can be undone from the 7-day view through `auto-opti-undo` or `journal-undo`.

**The sentence under the chart**: `narrate()`. Order: a missing reading (with the reason), a spike in the last 30 s (with its cause only if measured), heat within 5 °C of the limit, your normal, otherwise "Nothing unusual". Ordinary text changes at most every 5 s; a spike shows at once, with its age in 5-second steps.

## Retired from the old Home
- The quick score's slow PowerShell scan is only a fallback now (`home2-legacy`, once, in the background).
- `settings.lastHealthScore` and `aom_run_days` were never written, so the weekly report always showed 0. Its job now belongs to the index history and the ledger.
- The Quick Health card, the Windows health button, the five small instrument tiles (replaced by the Right now strip and the Timeline), the score dial and the games carousel (replaced by Play). The Vitals checkup covers Windows integrity.

## Checked (2026-12-23)
Preview: every `--hm-state`, EN and FI, dark and light, 1060x660 to 1920 and 620 wide, keyboard paths, the guided tour. Idle 10 s: 0 canvas clears and 0 style reads (old Home 40 and 416).

Real app (DESKTOP-2QHVPTT): a Catch up run (checkup; a changed-back Explorer switch put back, read back, undone), DNS flush, RAM clean, restore point, the settings check, Play (Geometry Dash, FiveM), quiet mode with FiveM running, game links, tray unload and resume, and an unpacked packaged build.

Found there and fixed:
- A finished run's receipt hid new steps until "Clear" was pressed. New steps now show under it.
- Store links opened by the elevated app started Steam and the game as administrator (also from the Games tab). They now go through Explorer (`urlFile` in `lib/compete/launch.js`). Checked with Steam; Epic is not tried.

- The cleanup receipt read the wrong fields (`freedBytes`/`items` instead of `total`/`rows`), so every real cleanup from Home said "Freed 0 B". Fixed in `lib/home/run.js`; a test now builds the receipt with `buildReceipt`. Checked for real: 8.0 GB freed, same figure as the cleanup history.

Known limit: Home goes quiet only for games the context detector knows. Geometry Dash did not count as running.

**Not tried for real:** a PC with the monitor on the motherboard (only with a faked scan record).

Back to [[Home]]
