# Auto-Optimize audit and rebuild (2026-12)

Back to [[Home]]. Rules behind the new behaviour: [[AUTO_OPTI_EVIDENCE]].

Method: all feature code read, saved screenshots viewed, one real read-only scan (not elevated). Nothing was applied to any PC.

## Security
| Problem | State |
|---|---|
| The old `run-auto-opti` call skipped the allowlist and could disable programs with no undo record | Removed |
| Suspected: temp cleanup follows junctions out of Temp | **Not reproducible** (PowerShell 5.1 did not follow one). Cleanup still moved to `lib/cleanup` |
| File-backup undo copied any path named in the user-writable journal, as administrator (FiveM, game settings too) | Restricted to known files |

**Still open:** the journal is user-writable while the app runs elevated, so an edited registry-kind entry could write arbitrary HKLM values when the user presses Undo. This affects the whole journal, not only this feature.

## Bugs fixed
- Scan took 17.6 s, the storage check timed out silently and 9 of 14 checks were shown. Now about 6 s with all 14.
- Timer resolution stored 10 times too small.
- "Undo anyway" could never appear.
- Background recording finding and check read different values.
- "Already in place" counted as applied; Restart offered when nothing needed it.
- A timed-out step could overlap the next; a failed restore point or aborted run left only Close; closing mid-scan gave "busy".
- Mouse acceleration and Sticky Keys were written but not live; the Sticky Keys fix also removed the feature for people who need it.
- Network adapter changes had no exact undo and matched English names only.
- FiveM undo could restore the wrong version after a second write.

## Misleading behaviour fixed
- Startup cleanup could pre-tick fan control, laptop hotkeys, media servers and anti-cheat trays (the Startup tab uses the same classifier).
- FiveM graphics were lowered even on a PC with power to spare.
- "Visual effects" and interface items appeared without anything being detected.
- Hibernate and USB suspend were ticked by default.
- Tidy-ups were counted as performance, on the diagnosis and on the result.

## Known limits
- "Applied" still comes from saved flags.
- Borderless VRR is offered without checking for a VRR monitor.
- `lib/journal` risk above.

## The rebuild
Scan, then one sentence naming the biggest problem and one button. A synthetic test runs before and after (after the restart when one is needed). A Premium live tuner is offered once. Mode, goal and the item list are under Customize.

## GPU power limit
Maximum, Premium, never ticked by default. Uses `lib/gpu-power-limit.js`: NVIDIA desktop cards only, read back, thermal guard, restored when the app quits unless the user chose to keep it. Undo with the run.

## Not proven
- Apply and undo on a real PC, and the restart flow.
- The benchmark on real hardware (it has not been run).
- The live tuner in a real game.
- The new screens in the packaged Electron app (checked in the browser preview only).

