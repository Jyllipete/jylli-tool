# Competitive Mode: what it changes and why

Competitive Mode is its own page (Gaming > Compete; `sm-compete` in Simple mode): pick one game, see exactly what will change, press Compete, watch it,
read the result. The game starts (or is joined when it already runs), the changes are applied and read back, and every one is put back when the game
closes, on Stop, or at the next start after a crash. Rule from [[TWEAK_EVIDENCE]]: nothing ships without a documented mechanism and a read-back.

Engine: `lib/compete/` (`plan.js` = the only list of steps; `levels.js` = the only list of game settings; `guard.js` + `tools/JylliGuard/`;
`proof.js` = the measured test; `index.js` = the session). Wiring: `// ─── Competitive Mode` in `main.js`. Related: [[PULSE_EVIDENCE]],
[[CPUMEM_EVIDENCE]], [[TUNER_EVIDENCE]], [[GAMEAUTO_EVIDENCE]] (the Game Watcher hands the game over).

**No FPS gain is claimed anywhere.** The mechanisms below are documented; how much each one gains on a given PC and game is unmeasured until the
measured test or a benchmark says so, and the page shows numbers only from the player's own recorded sessions.

## In

| Step | Mechanism | Proof / limit | Tier |
|---|---|---|---|
| Graphics level (Keep my look, Balanced, Max FPS) | Writes the game's own settings file before the game starts, with a backup; only values listed in `levels.js`, only cheaper ones, never resolution, render scale or textures. FiveM, GTA V Legacy, CS2, Apex, Fortnite, Minecraft. | Read back after writing. Only values still ours go back, so what the player changed in the game stays. A running game gets it from the next start. Journaled (`compete:gfx`). | Premium |
| Stutter guard | `JylliGuard.exe` samples every process once a second (`NtQuerySystemInformation`). A program using >= 4 % of the processor or >= 8 MB/s of disk for 2 s gets BelowNormal priority, EcoQoS and low I/O priority; released after 10 calm s. | State file written before each change; restores on stop, when the app or game ends, and `--restore` at next start. Never touches the game or anything in its folder, the window in front, anti-cheat, voice, recording, audio or system programs (`lib/processes/protect.js`). | Premium |
| Measured test | `proof.js` switches the High performance plan and the Search pause on and off in random-order 20 s blocks (after 90 s), judged by the live tuner's statistics. Verdict per game: keep, drop, unclear or nothing competed. | At most 12 pairs (about 8 min). Repeated after a new graphics driver or Windows build. Needs recorded frames; without them nothing is tested. | Premium |
| Game priority | `Process.PriorityClass` Normal > AboveNormal (default) or High. Never Realtime. Journaled (`compete:priority`). | Read back. An anti-cheat may refuse (shown). | Free |
| Keep out of efficiency mode | `SetProcessInformation(ProcessPowerThrottling)`, execution-speed control on, state off. | Read back; ends with the process. | Free |
| High performance plan | `powercfg /setactive` from Balanced only. Journaled (`compete:power`), undone only if still ours. | Skipped on laptops, dual-CCD X3D, custom plans. | Free |
| Free cached memory | Standby list purge, only when memory is at least 85 % full. Off by default. | Reports MB freed. | Free |
| Minimise Jylli | `BrowserWindow.minimize()`. | n/a | Free |
| CPU cores | Affinity plans valid for this CPU, or a custom set of 4+. No measured gain; a CPU & Memory rule of the player's always wins. | Released on undo; ends with the process. | Premium |
| Game Shield | Closes background apps and starts them again afterwards, honouring exclusions. | Existing engine. | Premium |
| Pause Windows Search | `Stop-Service WSearch`, `Start-Service` at the end; start type untouched. | The only service on the list. | Premium |
| Desktop shortcut | `Jylli Tool.exe --compete <id>`, id validated again at start. | UAC prompt on each use. | Premium |

## Out (and why)

- **GPU priority, I/O priority on the game, timer tricks, registry "FPS tweaks".** No documented gain that can be read back.
- **Overclocking, injection.** Risk of damage or a ban.
- **Closing steamwebhelper.** Breaks the Steam overlay.
- **Other services (SysMain, DiagTrack, ...).** No evidence they help a game; add one only with an entry here.

## Safety rules

- One session at a time; the Game Watcher stands aside while Competitive Mode owns the game.
- A game is found by its process under its install folder (`launch.js`), never by name alone; joining a running one needs a process of 150 MB or more.
- FiveM: started through Explorer; only its game file counts. A server on another game build restarts it: the session waits up to 60 s and takes the new process.
- No game process within three minutes ends the session with nothing changed (a written graphics level is given back).
- Premium steps are decided in the main process (`plan()`), not in the page.
- After a crash: `recover()` undoes the marked session (`compete-active`), gives back graphics (`compete-graphics`), the guard's state file and the test's switches.

## Checked, and not

Checked on this PC 2026-12-26 (Ryzen 7 9700X, RTX 5070, Windows 11 26300), no game started:

- Real app from source, not elevated, own data folder, a stand-in program as the game: joined, priority and EcoQoS applied and read back, the guard held
  back a separate load program and the page named it, Stop put everything back; after the app was killed mid-session the next start restored the priority.
- Guard alone: applied and restored values read from Windows, including after a forced kill of the helper and of the app.
- Graphics levels on a copy of a real `gta5_settings.xml`: every level and side restored byte for byte.

Benchmark on this PC 2026-12-27, a synthetic program and not a game (8 threads drawing frames of fixed work), with programs of my own as
background load, the real app switching each condition on in random order. Medians of 20-second runs, 3 per cell (2 for memory); the slowest
1 % in FPS, with the average in brackets:

| Background load | Off | Priority + efficiency | Stutter guard | Both |
|---|---|---|---|---|
| none | 209 (227) | 208 (228) | 208 (228) | 207 (228) |
| 8 threads | 116 (207) | 202 (220) | 207 (222) | 206 (221) |
| 16 threads | 113 (206) | 206 (221) | 200 (221) | 204 (221) |
| 32 threads | 173 (211) | 203 (221) | 202 (221) | 204 (221) |
| 8 threads + 8 GB copied | 32 (142) | 135 (212) | 152 (212) | 163 (213) |

So holding background programs back works when something competes, and does nothing on an idle PC. It does not show what FiveM or any real game
gains. Later runs were dropped: under the memory load one priority change was reported as failed although it had landed, so it was not undone and
the following "off" runs were not off. The session now gives back priority and power changes even when the step reported failure.

FiveM benchmark on this PC 2026-12-27: a private server on the same PC (downloaded maps and cars, generated scripts, fake
players, gunfire), a fixed camera route of 150 s, frame times read in the game, the real app switching conditions in random
order, two laps per cell. Slowest 1 % in FPS, with stutters a minute in brackets:

| Background load | Off | Priority + efficiency | Stutter guard | Both |
|---|---|---|---|---|
| none | 19 (53) | 28 (63) | 42 (15) | 57 (0) |
| 16 busy threads | 34 (7) | 37 (5) | 42 (1) | 40 (5) |

Average FPS went 78 to 88 with both and nothing else running, 69 to 72 under load. Read it with care, and do not quote it as a
gain a player will get:

- Only "both, no load" is clearly beyond the lap-to-lap spread. Under load the difference was not measurable.
- "Off" was worse with no load than with load, which is not explained. So is the guard doing well on an idle PC.
- The PC starts FiveM at High priority through a registry setting. The runner set the game to Normal before every lap; on this
  PC as it is, Competitive Mode skips the priority step. One earlier lap at High had a slowest 1 % of 35 FPS.
- The server ran on the same PC and competes with the game, which a public server does not. The PC was also not fully idle:
  the guard named other programs (ffmpeg, node) during some laps.
- The scene is heavier than the server it was modelled on (about 80 FPS against 140-160).
- Not done: graphics levels, a repeatability run, PresentMon cross-check.

Not checked: an FPS or stutter gain on a public server or another PC; in a real game session the measured test and the graphics swap on a real launch; elevated-only paths (frame
recording, power plan switch, Search pause); Steam / Epic / Xbox launch; anti-cheat behaviour; the shortcut's UAC prompt.

Page in the preview (2026-12-27): all 9 themes, dark and light (accent links at least 4.5:1, no sideways scroll), 1060x660 up to 1920x1080.

Checked earlier with FiveM (2026-12-23, previous engine): started through Explorer without administrator rights, game file found after 15 s, priority and
EcoQoS applied and put back.

Preview: `node tools/ui-preview/serve.js`, open `/app`, Gaming > Compete. `?cp=arming|live|result|nohistory`, `?tier=free`, `?lang=fi`
(`tools/ui-preview/compete-fixture.js`).
