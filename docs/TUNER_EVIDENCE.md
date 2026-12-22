# Tuner, delay and the "got slower" warning: what they rest on

Back to [[Home]]. Rules: [[AUTO_OPTI_EVIDENCE]].

**State (2026-12-22): tests, browser preview, and a desktop check on one PC (Ryzen 9700X, RTX 5070). One short FiveM session has run since (below).** Treat the feature as unproven until the list at the end is done.

## Desktop check, 2026-12-22 (no game running)
- Bundled PresentMon, both formats recorded at the same time for 20 s: both headers match the fixtures exactly.
- Parsed with `lib/pm-frames.js`, the four busiest programs gave frame counts within 2 rows between the formats. Mean frame time was within 1.2 % for the three with over 100 frames (not for one with 24). Delay and busy values were read. These were desktop programs, without frame generation.
- Power plan, background efficiency mode (4 programs) and Windows Search were applied by the real lever code, the process exited without restoring, and `recover()` in a new process put the plan and Search back and left nothing marked dirty. Efficiency mode was not read back.
- The GPU power lever did nothing, as designed: the card was already at 300 W against a default of 250 W.

## FiveM, 2026-12-22 (same PC, installer built from this branch)
- 5 min recorded, FPS not capped: 53,618 frames, average 176 FPS, PC delay 10.8 ms. Driver, Windows build, game version, resolution and refresh rate were saved with the session.
- The tuner ran 4 on/off pairs of the power plan lever, too few for a verdict. The pairs were saved, nothing was left marked dirty, and the power plan was back to the user's own after the game closed. Windows Search was running.
- The first pair was far from the other three (average +57 %, slowest frames -49 % in ratio terms). Likely loading or a menu: the "not playing" filter had no usual frame rate yet. Fixed: a pair whose two blocks differ by more than 35 % in frame rate is thrown away, and only accepted pairs teach the usual rate. Not seen in a game since. A loading screen that fills both blocks of the first pair is dropped when the second pair runs at a level more than 35 % different.

## Frame data (`lib/pm-frames.js`)
- PresentMon 2.4.1 runs in its default column format (no `--v1_metrics`), for the delay and busy columns. It writes one row per displayed frame, so generated frames repeat a present; rows with the same swap chain and time are counted once, which keeps FPS meaning what it meant before.
- The column names in `test/fixtures/presentmon/` were copied from PresentMon's source at tag v2.4.1 and matched a capture on 2026-12-22.
- `NA` stays "not measured", never 0.
- **Delay** = `MsUntilDisplayed + TimeInMs - CPUStartTimeInMs`: from the frame's start on the CPU to the screen. It does not include the mouse or the monitor, and the app says so.

## The live tuner (`lib/auto-opti/tuner.js`)
- Random on/off pairs of 20 s blocks. The first 4 s are ignored (10 s for Windows Search).
- Keep on frame rate: average +1 % or slowest-1 % frame time 2 % better, the other not worse, delay not more than 2 % worse.
- Keep on delay: 3 % less delay, average at most 1 % lower, slowest frames at most 3 % slower.
- Either way an exact sign-flip test over all measures at once, 0.5 % per look at 8 and 12 pairs. Taking the best of three measures is paid for inside the test.
- A game at a frame cap is judged on delay and slowest frames; its average is ignored. Without at least 200 delay readings per block the result is "not measurable", never "no effect".

Simulated, 1500 runs each (`test/auto-opti-tuner.test.js`):

| Case | Kept |
|---|---|
| No effect, uncapped | 0.3 % |
| No effect, capped | 0.6 % |
| 5 % less delay, uncapped | 86.5 % |
| 5 % less delay, capped | 96.8 % |
| 3 % less delay, uncapped | 39.1 % |

So a small delay gain is often missed. The limits lean towards keeping nothing. Real games are likely noisier than the simulation.

## Settings it switches (`lib/auto-opti/tuner-actions.js`)
| Lever | Notes |
|---|---|
| High performance power plan | Not on battery. |
| Background efficiency mode | |
| Background programs to the slower cores (`bgcores`) | Hybrid Intel and two-die X3D. **Off** (`BGCORES_VERIFIED = false`): never run on such a PC. |
| Windows Search paused | Starting the service again costs something, which lands in "off" blocks and could flatter the change. The 10 s warm-up is meant to cover it; not measured. |
| Higher GPU power limit | Desktop NVIDIA, separate opt-in, only from the driver's default, thermal guard as on the GPU tab. |
| Priority, core pinning | Only games with no online play (`PROCESS_SAFE`). |

None of the new levers touches the game process. Every one records what was there first, and a crash restores it at the next start.

Results from the older tuner: "kept" and "no effect" stay, the rest are tested again.

## "A game got slower" (`lib/games/regress.js`)
- Each session saves the graphics driver, Windows build, game file version, desktop resolution (not the in-game one), refresh rate and a hash of the applied tweaks. The last 600 sessions are indexed in `jt_session_index.json`.
- At least 4 sessions on each side of the change, a drop of 5 % or more in 1 % lows, average FPS or delay, and a one-sided permutation test at 5 % divided by the three measures. Simulated with 10 % noise between sessions, a false "slower" happens in about 5 % of changes (13 % with the earlier 3-session rule) and a real 15 % drop is found in at least 94 %.
- One cause is named only when exactly one of those values changed. Otherwise the app says the cause is not known.
- It only tells. Nothing is rolled back.
- Maps and servers also change frame rate, so a warning is a reason to look, not proof.

## Verdict records
Saved on the PC with the CPU, GPU, driver and Windows build, without names, paths or ids, so they could be shared later. **Nothing is sent.**

## Still to check on a real PC
- [ ] Delay appears for a capped game too (uncapped FiveM passed on 2026-12-22).
- [ ] FPS matches the old `--v1_metrics` reading of the same game, with and without frame generation (desktop programs matched).
- [ ] Levers are restored when a game closes and after Jylli itself is force-closed (the lever code's crash recovery passed on 2026-12-22 for three levers).
- [ ] Windows Search and GPU power levers, on and off, more than once in one session; GPU power from the default limit.
- [x] The app starts with these changes (2026-12-22, from source, 40 s, nothing in its output; no tabs were opened).
- [ ] `bgcores` on a hybrid Intel or two-die X3D PC before it is turned on.

## What Replay says from a recording (`advice` in `lib/session-recorder.js`)
| Finding | Rule | What it cannot tell |
|---|---|---|
| Limited by the graphics card | GPU busy at least 85 % of the mean frame time | Means over the whole session, loading included |
| Limited by the processor | CPU busy at least 65 % of the frame time and 1.2 times the GPU's | Same |
| FPS held under the screen rate | Both under 60 % busy, screen 100 Hz or more, FPS under 85 % of it, 1 % low within 20 % of average | Which cap is doing it |
| Windowed path | 25 % or more of at least 1,000 frames composed | Whether those frames were play or menus |

Frames are counted for one swap chain only: the busiest, so an overlay or second window does not inflate FPS. Thresholds are judgement calls, not measured. None of these four has been seen on a real recording except the FiveM one above, which the processor and windowed-path rules would both fire on.

## Faster and slower after a change (`lib/games/regress.js`)
The same before/after test now reports gains as well as drops (Replay only; Home raises only drops). "Changes" are the change journal entries in place at the time (`env.changes`): temporary ones (Pulse, Competitive Mode, game watcher) are left out, and an entry older than 89 days disappearing is not read as an undo. It compares different play sessions, so a different server or map can cause the difference; three or more sessions on each side and the permutation test make that less likely, not impossible.
