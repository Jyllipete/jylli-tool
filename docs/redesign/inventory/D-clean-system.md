# D - Home, Clean, System, Settings, Installer inventory

Branch `redesign`. Read-only research. Anything not read is marked "not verified". Source lines are given only where they were seen; otherwise the file is named. IDs INV-300.. (app) and INV-400.. (installer), never reused.

Conventions: "nt kit" = shared stage/chips/banner/sheet styles from `js/network/views.js` (`openSheet`/`closeSheet`). `JylliHold.attach(btn, 650, fn)` = hold-to-apply. `showConfirm` = confirm dialog. Gates: Free / Premium (route flag in `js/routes.js`, `requiresPremium()` in main.js).

---

## 1. Home

Header: route `home` / legacy page `dashboard`; Free; codename "Helm" (visible: not verified); evidence `docs/HOME_EVIDENCE.md`; preview `npm run preview -- --home [--hm-state attention|healthy|first|fail]`; LANG `home2`; css `css/home.css`, prefix `hm-`, root `jk hm`. Files: `js/home/{page,views,pure,trace-view}.js`, `js/pages/home.js`, `lib/home/*`.

| ID | Item | Purpose | What it shows | Actions it offers | IPC / API calls | Gate / safety friction | Fixture/preview state | Source |
|---|---|---|---|---|---|---|---|---|
| INV-300 | 3D twin hero stage | Visual rig of the PC | `JylliTwin` rig, parts list, inspector, hint | Click part to inspect | `onTwinTelemetry` | Free; depends on `visuals3d` setting | `--home` | js/home/page.js |
| INV-301 | Identity caption | Who the PC is | cpu/gpu/ram chips, uptime, last optimization, spec-warning notes popover | Open notes popover | `home2Snapshot`, `home2Cached` | Free | all states | js/home/page.js |
| INV-302 | Jylli Index dial | Single score | 3 bands (health / tuned / protected), `hm-score`; weights Health 50, Tuned 30, Protected 20 (Protected = restore 70 + admin 30); no Index without Health | Open "Why this number" drawer | `home2Snapshot` | Free | attention/healthy/first/fail | js/home/page.js, lib/home/* |
| INV-303 | Pillars list | Per-pillar breakdown | Health, Tuned, Protected values | Click to open drawer | same | Free | same | js/home/page.js |
| INV-304 | Verdict / eyebrow / lead | Plain-language summary | keys verdictNone, verdictFindings, verdictStrong, verdictWeak_<pillar>, verdictFair | none | same | Free | same | js/home/pure.js |
| INV-305 | Chips: trend, drift, what's-new | Quick status | trend arrow, drift count, what's-new chip + popover | Open popover; drift chip leads to drift move | `home2Drift` (once a day when tweaks applied and no game) | Free | `--hm-state attention` | js/home/page.js |
| INV-306 | "Why this number" drawer | Explain the score | Subsystem grades: stability, storage, memory, cpu, gpu, drivers, windows, security, network, config | Close | `home2Snapshot` | Free | all | js/home/page.js |
| INV-307 | Next Best Move card (`hm-move`) | Single recommended action | Top move + "up next" list. Moves: protect (100, blocking), protectStale (82), vitals (92), checkup (70), drift (88), autoOptiFirst (86), autoOptiAgain (55), reclaim (45+), lean (38), admin (50), gameLive (30), ai-<id> (35, max 3, score >= 0.7), concierge moves | Do it; "Not now" (snooze 3 days, `settings.homeSnooze`) | `quickCreateRP` (restore), auto-opti, `applyTweakBatch`, `relaunchAdmin`, `aiGetStatus`, `aiGetRecommendations`, `saveSettings` | Action types restore/autoOpti/tab/admin/batch/drift/ai. batch, drift, ai go through `showConfirm` with item count (`concierge.confirmBatch`/`confirmApply`) | `--hm-state attention` | js/home/page.js, lib/home/moves.js |
| INV-308 | Move: tab deep links | vitals/checkup -> `preflight`; reclaim -> cleanup; lean -> debloater; protect -> restore | navigation | `showPage` | Free | n/a | lib/home/moves.js |
| INV-309 | Timeline panel `#panel-util` | Live metrics | Tabs cpu/gpu/ram/disk/net; windows 1m/10m/7d; legend; canvas; narrator sentence | Switch tab/window; hover | `telemetrySeries` (600 s backfill), `getMetricsHistory` (168 h), `onTwinTelemetry`; tick 1 s | Free | all | js/home/page.js |
| INV-310 | Spike finder + culprit explainer | Name the cause of a spike | Spike found 1 Hz in rings; 2 s later `home2Culprit({metric})`; flag types process/spread/game/none/pending; discard if > 12 s late; retry on `throttled` after 6.5 s | Hover pins | `home2Culprit` | Free | not verified for fixture | js/home/page.js, js/home/trace-view.js |
| INV-311 | 7-day rewind strip | History of changes on the chart | Marks: change, game, restore, spike pins; hover shows mark with Undo | Undo mark (confirmed; conflict error shown) | `journalList` (600), `journalUndo`, `aoUndo` (auto-opti), `listSessions` | Confirm before undo | all | js/home/page.js |
| INV-312 | Proof Ledger | Evidence of results | Tiles only with evidence: boot, reclaimed, removed, tweaks (drift); week line | "Undo last" (`aoUndo`, confirmed) | `aoUndo` | Confirm | empty state `proofEmpty` | js/home/page.js |
| INV-313 | Ledger empty state | First run | `proofEmpty` text | none | none | Free | `--hm-state first` | js/home/page.js |
| INV-314 | Games carousel + last-session button | Recent games | game cards, last session | Open last session | `listSessions`, `onSessionSaved`, `onGameDetected`, `onGameExited` | Free | not verified | js/home/page.js |
| INV-315 | Dock quick actions | Shortcuts | dns, temp, ram, games, fivem, specs, admin (admin chip shown only when `isAdmin === false`) | Run/navigate | `relaunchAdmin` etc. | Free | not verified | js/home/page.js |
| INV-316 | Aria panel + frame-session panel | Legacy panels | hidden by default | none | none | Premium (Aria) | dead/hidden | js/home/page.js, js/pages/home.js |
| INV-317 | Remembered / verifying state | Cached first paint | cached snapshot with "verifying" | none | `home2Cached` | Free | all | js/home/page.js |
| INV-318 | Fail card | Error state | message + retry | Retry | `home2Snapshot` | Free | `--hm-state fail` | js/home/page.js |
| INV-319 | Live refresh events | Keep fresh | patches on settings, tier, snapshot done | none | `onSettingsPatch`, `onAutoSnapshotDone`, `onTierUpdate`; profile retry up to 8x at 15 s | Free | n/a | js/home/page.js |

---

## 2. Clean > Cleanup

Header: route `cleanup` (alias `privacy-cleanup`); Free base, Premium for Autopilot, Space Map, regrowth, large files/trash; codename not stated (not verified); evidence: none (no `docs/CLEANUP_EVIDENCE.md`); preview `npm run preview -- --pages privacy-cleanup`; LANG `cleanup2`; css `css/cleanup.css`, prefix `cu-`, root `jk cu`. Files `js/cleanup/{core,page,extras}.js`, `lib/cleanup/*`.

| ID | Item | Purpose | What it shows | Actions | IPC / API | Gate / safety | Fixture | Source |
|---|---|---|---|---|---|---|---|---|
| INV-320 | Segment bar reclaim/map/history | Navigate | `JylliTab.seg` | switch | none | Map and parts of History Premium | n/a | js/cleanup/page.js |
| INV-321 | Cleanup Core ring | Scan/run status | `JylliCleanupCore` states scan/ready/run/done; `onArc` highlights lanes | hover | `onCleanup2Progress` | Free | preview | js/cleanup/core.js |
| INV-322 | Verdict block | Result of scan | phases scan/ready/running/done/failed; stats items/open/kept | Clean (shows size), Stop, Rescan | `cleanup2Scan`, `cleanup2Run`, `cleanup2Abort` | Free; Clean only when phase `ready` | preview | js/cleanup/page.js |
| INV-323 | Safe lane | Low-risk targets, pre-ticked | cards with checkbox; targets clean-temp, clean-wu, clean-deliveryopt, clean-errorlogs, clean-thumbnails, clean-fontcache, clean-browsers, clean-discord, clean-spotify, clean-xbox, clean-msstore, clean-vscode, clean-teams-slack, clean-steam, clean-gameservices, clean-roblox | tick/untick, expand | `cleanup2Run({ids})` (server caps ids at 64) | none beyond run | preview | lib/cleanup/targets.js |
| INV-324 | Review lane | Judgment targets | clean-winsxs (DISM), clean-eventlogs, clean-upgrade-leftovers, clean-nvidia, clean-amd-shader, fivem-clear-cache, clean-vs-temp; chips: locked-by apps, rebuild cost, kept personal files, kept-new files, slow | tick, "Measure" (WinSxS, `analyzeDism`) | `cleanup2Run` | Confirm dialog (`confirmReview`) when selection includes review item | preview | js/cleanup/page.js |
| INV-325 | Permanent lane | Irreversible targets | clean-browser-history, clean-recycle, clean-old-windows; chip "no undo" | hold button 1200 ms (`HOLD_MS`) | `cleanup2Run({ids, confirmed:[id]})` (confirmed capped at 8) | Hold-to-clean; blocked unless phase `ready` | preview | js/cleanup/page.js, main.js:12187 |
| INV-326 | Receipt | Result after clean | total, disk before/after, time, per-row freed and skipped reasons inUse/access/personal/tooNew | Retry, Share (canvas PNG `jylli-cleanup.png`), Done | none | Free | preview | js/cleanup/page.js |
| INV-327 | Autopilot card | Scheduled clean | modes off / weekly / threshold | set mode | `cleanup2AutopilotGet/Set`, `onCleanup2Autopilot` (toast) | Premium; locked shows unlock button (`premiumStoreAction`) | preview | js/cleanup/page.js, main.js:13181 |
| INV-328 | Space Map (map) | Disk usage treemap | squarified treemap, breadcrumbs, kinds games/media/apps/system/files | drill down | `cleanup2SpaceMap(dir)` | Premium; free sees teaser with unlock | preview | js/cleanup/extras.js |
| INV-329 | Large and forgotten files | Find big files | top 25, checkbox selection | confirm then move to Recycle Bin | `cleanup2LargeFiles`, `cleanup2Trash` (max 50 paths, symlinks refused, `trashAllowed` limited to user profile; `shell.trashItem`) | Premium + confirm | preview | js/cleanup/extras.js, main.js:12211 |
| INV-330 | Leftover app folders | Phantom apps | list from `scanPhantomApps` | per-row delete | `deletePhantomFolder` | No confirm seen in code read (not fully verified) | not verified | js/cleanup/extras.js |
| INV-331 | History view | Past cleans | tiles total/cleans/last; bars of last 12 cleans (auto marked); disk-full projection | none | `cleanup2History` (`jt_cleanup_history.json`, 60 entries) | Free | preview | js/cleanup/page.js |
| INV-332 | Regrowth per target | Show what refills | per-target regrowth | none | `cleanup2History` | Premium; free sees blurred teaser | preview | js/cleanup/page.js |
| INV-333 | Empty/loading/error states | Scan phases | scanning skeleton, failed verdict with retry | Rescan | `cleanup2Scan` | n/a | not verified in detail | js/cleanup/page.js |

---

## 3. Clean > Debloat

Header: route `debloat` / `debloater`; Free base, Premium Guard; codename "Lean"; evidence `docs/DEBLOAT_EVIDENCE.md`; preview `npm run preview -- --debloat [--db-state drift|empty|fail]`; LANG `debloat2` (`js/lang/debloat-{en,fi}.js`); css `css/debloat.css`, prefix `db-`. Files `js/debloat/{core,page,views}.js`, `lib/debloat/*`; state `jt_debloat.json`.

| ID | Item | Purpose | What it shows | Actions | IPC / API | Gate / safety | Fixture | Source |
|---|---|---|---|---|---|---|---|---|
| INV-340 | Segments lean/admap/programs/extras/history | Navigate | `JylliTab.seg` | switch | none | Free | n/a | js/debloat/page.js |
| INV-341 | "Came back" banner | Drift notice | items that returned | Review, Remove again | `onDebloat2Drift` (toast) | Free | `--db-state drift` | js/debloat/page.js |
| INV-342 | Footprint Core + verdict | Impact summary | stats RAM/disk/wakes | Remove N (650 ms hold via `JylliHold`; click when `JylliWorld.holdToApply` off) | `debloat2Scan`, `debloat2Run`, `debloat2Abort`, `onDebloat2Progress` | Hold; auto restore point (`restorePoint:'auto'`); if aborted, confirm "rpFail" to continue with `skipRp` | preview | js/debloat/page.js |
| INV-343 | 24 h chatter band | Background activity | band | none | scan data | Free | preview | js/debloat/views.js |
| INV-344 | Intent chips + switches | Preferences | gaming, xbox, streaming, etc.; switches protect (shield), deprovision | toggle | `debloat2PrefsSet` | Free | preview | js/debloat/page.js |
| INV-345 | Search + layer chips | Filter | apps/services/tasks/ads/features | filter | none | Free | preview | js/debloat/views.js |
| INV-346 | Lanes safe/review/kept | Candidate list | cards with cost, way-back chip, breaks/security warnings, exact ref id; kept lane collapsed | tick, bulk All/None, Unlock per kept item | `debloat2Run` | `needsConfirm`: dialog with per-layer counts when selection has appx, feature or review item | preview | js/debloat/views.js |
| INV-347 | Receipt | Result | measured before/after deltas | Undo (`debloat2Undo` batchId), Share (`jylli-debloat.png`), Done | `debloat2Undo` | Free | preview | js/debloat/page.js |
| INV-348 | Guard card | Keep removed items removed | modes off/update/quiet | set | `debloat2GuardSet` | Premium | preview | js/debloat/page.js |
| INV-349 | Admap | Where ads appear | desktop mock with 7 pins: lock, start, search, taskbar, explorer, settings, notify; ads for selected surface | disable (hold or click) | `ctx.runQuick` -> run | Hold or click | preview | js/debloat/views.js |
| INV-350 | Programs | Win32 uninstall | list; filters all/oem/unused (>90 d)/large (>=500 MB); sorts name/size/date/last; system apps disabled | Uninstall selected | `listInstalledWin32`, `getPrefetchAges`, `getUserAssist`, `createRestorePoint('JylliTool_Debloat')`, `uninstallWin32Apps`, `onDebloatProgress` | Confirm with list; restore point (confirm to continue if it fails); "no undo" note | preview | js/debloat/page.js |
| INV-351 | Extras: unused devices | Remove ghost devices | `getUnusedDevices` | remove | `removeDevices` | Confirm; hold or click | preview | js/debloat/page.js |
| INV-352 | Extras: shell extensions | Remove context-menu entries | `getShellExtensions`, orphan flag | remove | `debloat2ShellRemove` | Confirm; hold or click | preview | js/debloat/page.js |
| INV-353 | History | Undo past runs | batches from `debloat2History`; "way back" via `debloat2Wayback`; legacy localStorage `debloat-action-history` | per-entry Undo, batch Undo | `debloat2History`, `debloat2Undo`, `debloat2Wayback` | Runs go through change journal | `--db-state empty` | js/debloat/page.js |
| INV-354 | Empty / fail states | scan results | empty and fail cards | Retry | `debloat2Scan` | n/a | `--db-state empty|fail` | js/debloat/page.js |
| INV-355 | `debloat2Summary` | Exists in preload | not seen used by the page | none | `debloat2Summary` | n/a | dead (not verified) | preload.js |

---

## 4. Clean > Startup

Header: route `startup` / `startup-manager`; Free; Premium for "Keep" pin and Guard; codename "Ignition"; evidence `docs/STARTUP_EVIDENCE.md`; preview `/app?su=full|first|legacy|lean|noadmin|noboot|done|fail`, `npm run preview -- --pages startup-manager --lint --noshot`; LANG `startup2`; css `css/startup.css`, prefix `su-`, root `jk nt su`. Files `js/startup/{page,views,pure}.js`, `lib/startup/*`.

| ID | Item | Purpose | What it shows | Actions | IPC / API | Gate / safety | Fixture | Source |
|---|---|---|---|---|---|---|---|---|
| INV-360 | Views programs/boot/history | Navigate | segment | switch | none | Free | n/a | js/startup/page.js |
| INV-361 | Banners | Problems | scan fail, legacy migrate, no admin | Migrate, relaunch admin | `startup2Migrate` | Free | `su=legacy|noadmin|fail` | js/startup/page.js |
| INV-362 | Stage verdict | Summary | kinds worth/lean/unread/empty; live badge | Tune N, Rescan | `startup2Scan`, `startup2Run` | Tune-all confirm with count (`confirmBody`) | `su=full|lean|first` | js/startup/page.js |
| INV-363 | Side meters | Boot health | boot time + trend, stack bar, on/delayed/off counts | none | scan data | Free | full | js/startup/views.js |
| INV-364 | Findings (max 4) | Hints | list | act | scan data | Free | full | js/startup/views.js |
| INV-365 | Tools: search + chips | Filter | all/on/worth/delayed/off/new/attention; persisted `su_chip` | filter | none | Free | full | js/startup/page.js |
| INV-366 | Lanes worth/call/delayed/keep/off | Program list | off lane collapsible (`su_off`) | toggle row | `startup2Run` | Switching off a "keep" item needs confirm (`confirmKeep*`) | full | js/startup/views.js |
| INV-367 | Row | One program | switch, impact cell (measured/clear/typical/none), chips (came back, broken, new, delayed, pinned, running MB, policy), icon | toggle, open drawer | `startup2Icons`, `startup2Run`, `startup2UndoRun` | Toggles applied and read back; toast Undo; Appx entries cannot be toggled (link to Windows settings) | full | js/startup/views.js |
| INV-368 | Detail drawer | Item control | on/off switch, delay 30/60/120 s, undelay, Keep pin, measured now, source/command copy, reveal file, open Apps tab, open Windows settings, Acknowledge new | all | `startup2Run`, `startup2Keep`, `startup2Reveal`, `startup2OpenSettings`, `startup2Ack` | Keep needs Premium (else `JylliPremium.open`) | full | js/startup/page.js |
| INV-369 | Boot view | Boot analysis | boots on file bars, median/desktop/settle/apps stats, trend; compare states restart/waiting/unavailable/result; slow starters | re-read boot log (`forceBoot`) | `startup2Scan` | Free | `su=noboot|done` | js/startup/views.js |
| INV-370 | Behaviour switches | Windows startup behaviour | e.g. restart-apps | toggle | `startup2Switch` | Free | full | js/startup/page.js |
| INV-371 | Related links | Cross links | windows-opti/qol, hardware/power, app-optimizer | navigate | `showPage` | Free | full | js/startup/views.js |
| INV-372 | History view | Receipts | runs (Undo on latest), came back, Guard log, new programs; "open journal" -> `showPage('changelog')` | Undo | `startup2History`, `startup2UndoRun` | Guard log Premium | full | js/startup/views.js |
| INV-373 | Live poll | Freshness | `startup2Live` every 15 s (programs view only; skipped when hidden/busy); `onStartup2Changed` triggers quiet reload after 400 ms | none | `startup2Live` | Free | n/a | js/startup/page.js |
| INV-374 | Deep link | External reveal | `JylliStartupPage.reveal(id)` | opens drawer | none | Free | n/a | js/startup/page.js |
| INV-375 | Dead preload | `startup2Tune`, `startup2State` | no use found in js/ or index.html | none | none | dead | n/a | preload.js |

---

## 5. System > Diagnostics

Header: route `diagnostics` / `preflight`; Free (thermal probe skipped for non-Premium, note `proSkipped`); codename "Vitals"; evidence `docs/DIAGNOSTICS_EVIDENCE.md`; preview `npm run preview -- --diagnostics [--dx-state clean|first|fail]`; LANG `diag2`; css `css/diagnostics.css`, prefix `dx-`, root `jk dx`. Files `js/diagnostics/{lattice,page,views}.js`, `lib/diagnostics/*`.

| ID | Item | Purpose | What it shows | Actions | IPC / API | Gate / safety | Fixture | Source |
|---|---|---|---|---|---|---|---|---|
| INV-380 | Segments checkup/timeline/drivers/bench/report | Navigate | `JylliTab.seg`; drivers has tour hook `diagnostics-drivers` | switch | none | Free | n/a | js/diagnostics/page.js |
| INV-381 | Lattice + verdict | Overview | 10 subsystems with grades | none | `diag2Scan`, `onDiag2Progress`, `diag2Cached` | Free | `--dx-state` | js/diagnostics/lattice.js |
| INV-382 | Quick/deep switch + Run/Stop | Run scan | deep-only probes: health, thermal, ram | Run, Stop | `diag2Scan`, `diag2Abort` | `game-running` blocks scans | clean/first/fail | js/diagnostics/page.js |
| INV-383 | Diff chips + notes | Compare | vs previous run; notes: no admin, thermal skipped, N unmeasured | none | scan data | Free | clean | js/diagnostics/views.js |
| INV-384 | Findings | Problems | severity, evidence toggle, fix button; collapsible "passed" list | Fix | `diag2Fix`, `runTweak`, `openExternal` | per fix kind below | clean | js/diagnostics/views.js |
| INV-385 | Fix kinds | Route a fix | `view` opens tab, `jump` calls `showPage`, `external` opens URL, `undo` calls `runTweak(id,'restore')`, `repair` uses `diag2RepairMeta` | as listed | `diag2RepairMeta` | risk safe (one click) / hold (650 ms) / confirm | n/a | js/diagnostics/page.js |
| INV-386 | Repairs | System fixes | enable-trim, enable-firewall, enable-wu, launcher-priority (safe); restore-pagefile (hold, rp:true, restart); memdiag (confirm, restart); dism-sfc (confirm, rp, long); restart (confirm); runtimes (confirm, long) | run | `diag2Fix` | restore point where rp:true; after a restart-needing repair, confirm offers restart; quick scan follows | n/a | lib/diagnostics/* |
| INV-387 | Sidebar badge | Urgency | `#badge-preflight` urgent count | none | scan data | Free | n/a | js/diagnostics/page.js |
| INV-388 | Timeline | 30-day history | SVG of incident groups (spikes by severity), crash ticks, index line, change markers; detail with likely cause | Undo for tweak suspect | `runTweak(id,'restore')` | Free | full | js/diagnostics/views.js |
| INV-389 | Drivers | Device health | problem devices, driver age list (ok/aging >365 d/old >548 d, vendor links), missing runtimes (repair `runtimes`), DDU hint on GPU issue | open vendor page, repair | `openExternal`, `diag2Fix` | confirm for runtimes | full | js/diagnostics/views.js |
| INV-390 | Bench | Benchmarks | tiles cpu1, cpuN, mem, disk with sparkline, delta vs baseline | run, pin/reset baseline | `diag2Bench`, `diag2BenchBaseline` | `game-running` blocks | full | js/diagnostics/views.js |
| INV-391 | Report | Health report | score/grade sparklines over history | Copy text, Export HTML (`jylli-health-report`) | `diag2ExportSave` | Free | full | js/diagnostics/views.js |
| INV-392 | Empty/first/fail states | first-run, error | cards | Run / retry | `diag2Scan` | Free | `--dx-state first|fail` | js/diagnostics/page.js |

---

## 6. System > Processes

Header: route `processes` / `process-manager`; Free; Freeze Premium (ending free, resume never gated); codename not stated; evidence `docs/PROCESSES_EVIDENCE.md`; preview `/app?px=full|frozen|noadmin|nocpu|fail`; LANG `proc2`; css `css/processes.css`, prefix `px-`, root `jk nt px`. Files `js/processes/{pure,views,page}.js`, `lib/processes/*`.

| ID | Item | Purpose | What it shows | Actions | IPC / API | Gate / safety | Fixture | Source |
|---|---|---|---|---|---|---|---|---|
| INV-395 | Views programs/all | Grouping | persisted `px_view` | switch | none | Free | full | js/processes/page.js |
| INV-396 | Toolbar | Control | search, sort (`px_sort`), pause/resume polling, Refresh | all | `proc2*` scan | Free | full | js/processes/page.js |
| INV-397 | Hog rail | Top CPU | CPU hogs | select | scan | Free | full | js/processes/views.js |
| INV-398 | Table | Process list | name/CPU/RAM/actions; limit 60 with Show all | Freeze, End, details | see below | protected programs show lock and no actions | full | js/processes/views.js |
| INV-399 | Freeze / Resume | Suspend | Freeze, Resume, Resume all (frozen banner) | click | `proc2Freeze`, `proc2Thaw(pids)` | Freeze Premium (crown opens pitch); resume ungated | `px=frozen` | js/processes/page.js |
| INV-3A0 | End | Kill | confirm sheet (`killConfirm`, count, unknown-program warning) | End | `proc2Kill` | Confirm sheet | full | js/processes/page.js |
| INV-3A1 | Details sheet | Members | up to 40 members | close | none | Free | full | js/processes/views.js |
| INV-3A2 | Banners | stale, frozen, no admin | banner | Resume all | n/a | Free | `px=noadmin|frozen` | js/processes/page.js |
| INV-3A3 | Polling | Live | every 5 s (10 s in game); paused when hidden, during press, or sheet open; `onProc2Changed` forces reload; outcomes via `P.outcome` into toast + sound | none | `onProc2Changed` | Free | n/a | js/processes/page.js |
| INV-3A4 | States | no cpu data / fail | `px=nocpu|fail` | retry | n/a | Free | preview | js/processes/page.js |

---

## 7. System > Devices

Header: route `devices`; Free; codename not stated; evidence `docs/DEVICES_EVIDENCE.md`; preview `/app?dv=full|real|first|gone|denied|noprobe|fail`; LANG `devices2`; css `css/devices.css`, prefix `dv-`, root `jk nt dv`. Files `js/devices/{pure,views,page}.js`, `lib/devices/*`.

| ID | Item | Purpose | What it shows | Actions | IPC / API | Gate / safety | Fixture | Source |
|---|---|---|---|---|---|---|---|---|
| INV-3B0 | Stage | Overview | verdict, counts by category, mini stats, confidence legend | Rescan | `devices2Scan` | Free | full/real | js/devices/page.js |
| INV-3B1 | Findings | Hints | list | act | scan | Free | full | js/devices/views.js |
| INV-3B2 | Chips + search | Filter | all/input/displays/audio/controllers/other/core/software/gone (`dv_chip`) | filter | none | Free | full | js/devices/page.js |
| INV-3B3 | List sections | Devices | live/core/software/gone cards; fact tables (value, source, confidence); modules/endpoints/interfaces | expand | scan | Free | full | js/devices/views.js |
| INV-3B4 | Measure polling rate | Mouse test | 4 s test; results banner | Measure | `devices2Poll` | Free | full | js/devices/page.js |
| INV-3B5 | Keyboard repeat controls | Change setting | delay/speed sliders | Apply, Undo | `devices2KbdSet` (read back, journaled), `devices2KbdUndo` | Journaled, undoable | full | js/devices/page.js |
| INV-3B6 | Link to Windows tab | Deep link | `openWin` (`windows-opti`/`windows` + `JylliWindowsPage.reveal`) | navigate | none | Free | full | js/devices/page.js |
| INV-3B7 | Open vendor app / Forget device | Info-only | button | open app, forget disconnected device | `devices2OpenApp`, `devices2Forget` | Free | gone | js/devices/page.js |
| INV-3B8 | Banners | Problems | fail, probe_failed, sections denied (needs admin), unsupported platform | none | n/a | Free | `dv=fail|denied|noprobe` | js/devices/page.js |

---

## 8. System > BIOS

Header: route `bios` / `bios-tuner`; **Premium** (js/shell.js:43 shows `JylliPremium.build(c,'bios')` when `!settings.isPremium`; every `bios2-*` handler returns `premium_required`); codename not stated; evidence `docs/BIOS_EVIDENCE.md`; preview `npm run preview -- --pages bios-tuner`; LANG `bios`; css `css/bios.css`, prefix `bw-`. Files `js/bios/{workstation,easy,instruments,category}.js`, `lib/bios/*`.

| ID | Item | Purpose | What it shows | Actions | IPC / API | Gate / safety | Fixture | Source |
|---|---|---|---|---|---|---|---|---|
| INV-3C0 | Premium gate | Lock | `JylliPremium.build` pitch | Get Premium | none | Premium | `tier=free` | js/shell.js:43 |
| INV-3C1 | Mode switch Easy/Workstation | Choose depth | stored `settings.biosView`, default easy | switch | `saveSettings` | Free once Premium | n/a | js/bios/* |
| INV-3C2 | Easy: PC facts + firmware status | Context | UEFI, Secure Boot, TPM, virtualization, ReBAR, hypervisor | none | `bios2Advise`, `bios2Status` | Premium | preview | js/bios/easy.js |
| INV-3C3 | Easy: presets | Bundles | "best" etc.; states available/manual | apply | `bios2Commit` via commit dialog | Commit dialog | preview | js/bios/easy.js |
| INV-3C4 | Easy: suggestions | Advice | statuses do/good/check/leave; gain/trade-off; apply or put back; manual steps; "restart to BIOS" | apply, put back, restart | `bios2Commit`, `bios2Restart` | Commit dialog | preview | js/bios/easy.js |
| INV-3C5 | Easy: "Settings that matter" | Key settings | cards with segmented writes | write | `bios2Commit` | Commit dialog | preview | js/bios/easy.js |
| INV-3C6 | Easy: myths | Education | cards | none | none | Free | preview | lib/bios/knowledge.js |
| INV-3C7 | Easy: applied panel | After write | Restart now / Undo via snapshot | click | `bios2Restart`, `bios2Restore` | Typed restore | preview | js/bios/easy.js |
| INV-3C8 | Workstation strip | Header | board, engine chip (read/write capability), identity chips (model confidence, VM, legacy, Secure Boot, unconfirmed, pending restart), search, "changed only", staged count, Commit | search, filter, Commit | `bios2Status`, `bios2Read` | n/a | preview | js/bios/workstation.js |
| INV-3C9 | Tree + grid | Settings browser | by purpose (cpu, power, memory, pcie, storage, security, boot, other) or by menu; virtualised grid, 34 px rows | stage change | `bios2Read` | tiers normal/moderate/critical/readonly (readonly: lock, no control) | preview | js/bios/workstation.js, category.js |
| INV-3D0 | Inspector | Detail | tier badge, explanation, token/offset/width/range | none | none | Free | preview | js/bios/workstation.js |
| INV-3D1 | Deck: changes | Staged diff | list | commit/discard | `bios2Commit` | see commit dialog | preview | js/bios/workstation.js |
| INV-3D2 | Deck: timeline | Snapshots | snapshots, restore, audit | Restore | `bios2Snapshots`, `bios2Audit`, `bios2Restore` | restore dialog always typed | preview | js/bios/workstation.js |
| INV-3D3 | Deck: instruments | Live sensors + RAM stress 30 s | proof in localStorage `jt_bios_proof` | Run stress | `biosRamStress` (Premium), `telemetrySubscribe/Unsubscribe`, `onTwinTelemetry` | Premium; uses old `bios-ram-stress` | preview | js/bios/instruments.js |
| INV-3D4 | Deck: doctor | Diagnose | not verified in detail | not verified | not verified | not verified | not verified | js/bios/workstation.js |
| INV-3D5 | Deck: console | Console | not verified in detail | not verified | not verified | not verified | not verified | js/bios/workstation.js |
| INV-3D6 | Write locks | Safety | `policy.WRITES_VERIFIED = { scewin:false, native:false, 'hp-wmi':true, 'lenovo-wmi':false, 'dell-wmi':false }`; only HP writable; others stage and show "commit locked" (`commitLocked` toast) | n/a | `bios2Commit` | Hard lock | n/a | lib/bios/policy |
| INV-3D7 | Commit dialog | Write confirmation | diff list, 650 ms hold "holdToWrite"; typed `WRITE` for critical tiers | commit | `bios2Commit` | Hold + typed; on battery and `typed_required` are plan refusals (nothing written) | preview | js/bios/workstation.js |
| INV-3D8 | Post-write | Verify | read-back, snapshot, boot-trial banner (armed/reverted/revert_failed), partial-failure manual list | Disarm | `bios2Trial`, `bios2TrialDisarm` | n/a | preview | js/bios/workstation.js |
| INV-3D9 | SCEWIN | AMI import | confirm-unverified screen before reading; import needs valid AMI signatures; signed/unsigned toast | import | `bios2ScewinImport` | Confirm; unverified write | preview | js/bios/workstation.js |
| INV-3E0 | Legacy `bios-*` handlers | Old | hyper-v, cstates, intel-power, ram-stress, lhm-sensors, boot-chronicle, stability-check remain in main.js | none | old channels | n/a | dead-ish | main.js |

---

## 9. System > Scheduler

Header: route `scheduler`; **Premium**; codename "Rhythm"; evidence `docs/SCHEDULER_EVIDENCE.md`; preview `/app?sc=full|first|legacy|running|failing|missed|noadmin|fail[&tier=free][&lang=fi]`, `npm run preview -- --pages scheduler --lint --noshot`; LANG `sched2`; css `css/scheduler.css`, prefix `sd-`, root `jk nt sd`. Files `js/scheduler/{pure,views,page}.js`, `lib/scheduler/*`. Receipts `%ProgramData%\JylliTool\Scheduler\runs.jsonl`; tasks `\JylliTool\Scheduler\JT_*`.

| ID | Item | Purpose | What it shows | Actions | IPC / API | Gate / safety | Fixture | Source |
|---|---|---|---|---|---|---|---|---|
| INV-3F0 | Hero + week-ahead strip | Overview | marks, bands, events, agenda, restore events | none | `sched2Scan` | Premium | full | js/scheduler/views.js |
| INV-3F1 | Findings | Hints | list | fix, dismiss | `sched2Dismiss` | Premium | failing/missed | js/scheduler/views.js |
| INV-3F2 | Banners | Problems | no admin; "away" runs missed | relaunch admin, Ack | `sched2Ack` | Premium | `sc=noadmin|missed` | js/scheduler/page.js |
| INV-3F3 | Routines list | Tasks | rows; bulk select | pause, resume, delete | `sched2Toggle`, `sched2Remove` | Delete = confirm; one change at a time (busy toast); read back | full | js/scheduler/page.js |
| INV-3F4 | Row actions | Per task | run now, toggle switch, edit, menu duplicate/history/delete, upgrade legacy `JT_*` | click | `sched2Run`, `sched2Update`, `sched2Upgrade`, `sched2History` | as above | legacy | js/scheduler/page.js |
| INV-3F5 | Starters | Templates | tuneup, signin, shaders-nvidia, shaders-amd, plus "own" | pick | `sched2Create` | Premium | first | js/scheduler/page.js |
| INV-3F6 | Composer sheet | Create/edit | new/edit/dup; steps; schedule daily/weekly/logon; conditions skipGame/acOnly/wake/catchUp; live preview | Save | `sched2Preview`, `sched2Create`, `sched2Update` | permanent step needs ack tick | full | js/scheduler/views.js |
| INV-3F7 | Step catalog | Actions | clean-temp, clean-errorlogs, clean-deliveryopt, clean-nvidia, clean-amd-shader, clean-downloads (permanent, min age 30 d), optimize-drive, free-ram, flush-dns | pick | n/a | permanent ack | full | lib/scheduler/* |
| INV-3F8 | History sheet | Receipts | per-run results | close | `sched2History` | Premium | full | js/scheduler/views.js |
| INV-3F9 | Polling | Live | run polling 3 s while running (give up after 11 min), repaint every 30 s, countdown ticks; events `onSched2Changed`, `onSched2Run` | none | events | n/a | `sc=running` | js/scheduler/page.js |
| INV-3FA | Premium gate | Lock | pitch for free users | Get Premium | none | Premium | `tier=free` | js/routes.js |

---

## 10. System > Restore ("Lifeline")

Header: route `restore` / `restore-points`; Free; codename "Lifeline"; evidence `docs/RESTORE_EVIDENCE.md`; preview `/app?rs=full|covered|uncovered|stale|empty|off|policy|noadmin|returned|failed-return|unreadable|fail[&lang=fi]`, `npm run preview -- --pages restore-points --lint --noshot`; LANG `restore2`; css `css/restore.css`, prefix `rs-`, root `jk nt rs`. Files `js/restore/{pure,views,page}.js`, `lib/restore/*`. Nav dot: `js/restore-nudge.js`, `js/restore-nudge-ui.js`, `get-restore-status`, LANG `rpNudge` (7 days = stale).

| ID | Item | Purpose | What it shows | Actions | IPC / API | Gate / safety | Fixture | Source |
|---|---|---|---|---|---|---|---|---|
| INV-3FB | Return banner | After reboot receipt | `rc_<status>T/S` | dismiss/ack | `restore2Ack` | Free | returned/failed-return | js/restore/page.js |
| INV-3FC | Stage | Verdict | verdict plus facts; state "rebooting" during restore | none | `restore2Scan`, `restore2Cached` | Free | covered/uncovered/stale/empty | js/restore/page.js |
| INV-3FD | Lifeline timeline | Visual | points on a timeline | select | scan | Free | full | js/restore/views.js |
| INV-3FE | Findings | Hints | list | act | scan | Free | policy/off | js/restore/views.js |
| INV-3FF | Filter chips | Filter | all/jylli/windows (`rs_filter`) | filter | none | Free | full | js/restore/page.js |
| INV-3G0 | Compose form | New point | label (max 40), Create | Create | `restore2Create`, `onRestore2Phase` | Disabled without admin | `rs=noadmin` | js/restore/page.js |
| INV-3G1 | List rows | Points | each row opens preview sheet | open | `restore2Preview` | Free | full | js/restore/views.js |
| INV-3G2 | Restore sheet | Roll back | preview; required ack checkbox; "Restore" enabled only after ack; "Delete point" | Restore, Delete | `restore2Restore`, `restore2Delete` | Ack, delete confirm; writes `pending` before `Restore-Computer` | full | js/restore/page.js |
| INV-3G3 | Protection toggle | System Protection | on/off | toggle | `restore2Protect` | Off = confirm | `rs=off` | js/restore/page.js |
| INV-3G4 | Storage cap | Disk quota | percent buttons | set | `restore2Storage` | Free | full | js/restore/page.js |
| INV-3G5 | Schedule | Auto points | off/1/3/7 days | set | `restore2Schedule` | Free | full | js/restore/page.js |
| INV-3G6 | Tools | Utilities | Rescan, Export (`saveTextFile`), open rstrui, protection dialog | click | `restore2Export`, `restore2Open` | Free | full | js/restore/page.js |
| INV-3G7 | Timers/events | Live | age timer 60 s; `onRestore2Changed` reload | none | events | n/a | n/a | js/restore/page.js |
| INV-3G8 | Duplicate preload block | Dead code | restore2 block listed twice (~lines 468-481 and 482-495) | none | none | dead | n/a | preload.js |

---

## 11. System > History

Header: route `history` / page `changelog`; Free; codename not stated; evidence `docs/HISTORY_EVIDENCE.md`; preview `/app?hs=full|empty|fail|undofail`; LANG `hist2` (+ `histx`); css `css/history.css`, prefix `hs-`, root `jk nt hs`. Files `js/history/{pure,views,page}.js` (page.js read; views.js and pure.js not read), `lib/history-export.js`.

| ID | Item | Purpose | What it shows | Actions | IPC / API | Gate / safety | Fixture | Source |
|---|---|---|---|---|---|---|---|---|
| INV-3H0 | Stage | Summary | eyebrow (last change ago), count title (limit 2000, "2000+"), facts today/undoable/undone; tour `history-journal` | Export CSV, Export JSON (disabled while exporting) | `history2Export({format})` | Free | full/empty | js/history/page.js:78-97 |
| INV-3H1 | Search + via select + source chips | Filter | search 150 ms debounce; via select (`P.VIAS`); chips all + sources with counts | filter | none | Free | full | js/history/page.js:44-55,108 |
| INV-3H2 | Session list | Journal | grouped sessions of entries (`V.sessions`), expandable row building a diff table on first open (`V.diff`), Show more (page size `P.PAGE`) | Undo entry, Undo batch, Undo session | `journalList({limit:2000})`, `journalUndo({target})` | Entry undo asks confirm when fidelity unresolved (`partialB`); batch/session undo always confirm; conflict -> confirm overwrite then `force:true` | full | js/history/page.js:99-120,187-203 |
| INV-3H3 | Undo result | Feedback | toast ok (fallback note), or error toast with reason (`P.undoFailure`), inline error per row; undo pulse + sound | none | `journalUndo` | n/a | `hs=undofail` | js/history/page.js:136-163 |
| INV-3H4 | Older log (collapsed) | Legacy changelog | `<details>`: legacy entries (`getChangelog`), file path (`history2Info`), tweak-diff log from localStorage `tweak_diff_log` | Flip (`applyTweak` apply/restore), view diff (`openTweakDiff`), Clear (confirm, `clearChangelog`) | `getChangelog`, `getTweakMeta`, `clearChangelog`, `history2Info` | Clear confirm; flip runs tweak's own confirmations/restore point | full | js/history/page.js:123-131,178-211 |
| INV-3H5 | Empty / loading / error | States | skeleton rows; "none" verdict; fail verdict with Retry | Retry | `journalList` | Free | `hs=empty|fail` | js/history/page.js |
| INV-3H6 | No-match state | Filter result | `JylliTab.noMatch` with clear | clear filters | none | Free | full | js/history/page.js:110-113 |
| INV-3H7 | Live reload | Sync | reloads on `onRestore2Changed` | none | `onRestore2Changed` | n/a | n/a | js/history/page.js:223 |
| INV-3H8 | Control/source name table | Names of journal sources | `pure.js` `nameOf`, `SOURCES`, `VIAS` | n/a | none | n/a | not verified | js/history/pure.js (not read) |

---

## 12. Settings page

Header: route `settings` (section `settings`); Free; codename not stated; evidence `docs/SETTINGS_EVIDENCE.md`; preview `node tools/ui-preview/serve.js 5188` + `/app?st=full|first|avail|downloading|ready|offline|dev|nolink|broken|fail[&tier=free][&lang=fi]`, `npm run preview -- --pages settings --lint`, theme `--theme liquid [--scheme light]`; LANG `settings2`; css `css/settings.css`, prefix `st-`, root `jk nt st`. Files `js/settings/page.js` (APPLY table lines 27-56), `lib/settings/schema.js`. Sections: general, appearance, sound, gaming, sensors, discord, account, privacy, about.

| ID | Item | Purpose | What it shows | Actions | IPC / API | Gate / safety | Fixture | Source |
|---|---|---|---|---|---|---|---|---|
| INV-3S0 | Top tiles | Status | version, account, startup, discord, sensors | jump to section | `getSettings` etc. | Free | full | js/settings/page.js |
| INV-3S1 | Section nav + search | Navigate | 9 sections; search focus by `/` or Ctrl+F, Esc clears; bilingual | search | none | Free | full | js/settings/page.js |
| INV-3S2 | Fingerprint banner | Hardware change | mismatches from `scanFingerprintMismatches`; dismiss stored `settings.fingerprintDismissedTs` for 7 days | Review (navigates to owning tab via `review()` map), Dismiss | `saveSettings` | Free | not verified | js/settings/page.js |
| INV-3S3 | Theme gallery | Pick theme | 9 themes (jylli, midnight, forest, violet, slate, amber, rose, neon, liquid); hover previews, `restoreTheme` on leave | choose | `JylliTheme` | selecting a theme deletes `accentColor` | `--theme` | js/settings/page.js |
| INV-3S4 | Accent picker | Custom accent | contrast note when ratio < 3 (`contrastLow`) | pick/clear | `JylliTheme.applyAccent` | Free | full | js/settings/page.js |
| INV-3S5 | Tours actions | Replay | `tours-reset`, `welcome` rows | Reset tours, Replay welcome | `JylliTour.reset`, `startOnboarding` | Free | full | js/settings/page.js |
| INV-3S6 | FPS HUD button | Configure HUD | `hud-config` row | Open | `api.openFpsHudSettings` | Premium | full | js/settings/page.js |
| INV-3S7 | Sensors block | Telemetry capabilities | groups cpu/gpu/ram/disk/net; keys cpu.load, cpu.temp.package, cpu.power, gpu0.* x8, ram.used, disk0.temp, net.rx, net.tx | none | `telemetryCapabilities` | Free | full | js/settings/page.js |
| INV-3S8 | Account block | Discord link | `authAccount`, copy Discord ID, Unlink | Unlink (confirm) | `authLogout`, `showLockScreen` | Confirm; `nolink` fixture | `st=nolink` | js/settings/page.js, index.html (`settingsUnlinkDiscord`) |
| INV-3S9 | Discord Rich Presence block | Presence rows + preview clock | 1 s presence clock; keys discordRpcEnabled and discordPresence.* | toggles/selects | `setDiscordRpc`, `discordPresenceConfig({...})` | Free | full | js/settings/page.js |
| INV-3SA | Privacy: analytics | Consent | row `analyticsConsent` | toggle | `settingsToggleAnalytics` | Free | full | js/settings/page.js |
| INV-3SB | Support bundle row | Open sheet | `support2Build` | Open sheet (see INV-3T0) | `support2Build` | Free | `sb=` | js/settings/page.js |
| INV-3SC | Backup | Export/import | export format `jylli-settings` v1; import max 256 KiB; rejection reasons unknown/invalid/not_imported/premium; confirm sheet with preview of changes; imports reject premium values; `machine` flag mentioned in preview | Export, Import | `settings2Export`, `settings2Import` | Confirm sheet; toast with undo (12 s) | full | js/settings/page.js |
| INV-3SD | Data usage | Disk footprint | buckets settings, history, backups, sessions, logs, state, cache | Open folder | `settings2Usage`, `settings2OpenData` | Free | full | js/settings/page.js |
| INV-3SE | Reset | Defaults | confirm sheet with preview of changes; settings with `reset:false` excluded | Reset | `settings2*` | Confirm; toast undo (12 s) | full | js/settings/page.js |
| INV-3SF | Update card | App updates | states idle/checking/current/available/downloading/ready/error/unsupported; `onSettings2Update` event | Check, Download, Install, What's new | `checkUpdate`, `downloadUpdate`, `installUpdate` | Free | `st=avail|downloading|ready|offline|fail` | js/settings/page.js |
| INV-3SG | Health check | Tweak health | `runTweakHealth` + `reapplyReverted` | Run, Reapply | same | Free | full | js/settings/page.js |
| INV-3SH | Build info | Version info | copy, `relaunchAdmin` | Copy, Relaunch as admin | `relaunchAdmin` | Free | `st=dev` | js/settings/page.js |
| INV-3SI | Community link | Discord invite | `https://discord.gg/jylligraffat` | Open | `openExternal` | Free | full | js/settings/page.js |
| INV-3SJ | Timers | Live | 1 s presence clock, 60 s about repaint | none | none | n/a | n/a | js/settings/page.js |
| INV-3SK | Locked premium rows | Gate | locked row shows "Get Premium" button | Get Premium | `JylliPremium.open` | Premium | `tier=free` | js/settings/page.js |
| INV-3SL | First-run/broken states | States | `st=first|broken` | n/a | n/a | n/a | preview | js/settings/page.js |

### 12.1 Support bundle sheet (js/support/sheet.js)

Header: opened from Settings Privacy; Free; LANG `support2`; css `css/support.css`, prefix `sb-`; evidence `docs/SUPPORT_EVIDENCE.md`; preview `/app?sb=ok|noticket|signedout|offline`.

| ID | Item | Purpose | What it shows | Actions | IPC / API | Gate / safety | Fixture | Source |
|---|---|---|---|---|---|---|---|---|
| INV-3T0 | Sheet | Preview bundle | section sizes, redacted preview `<pre>`, "out" notes | Close | `support2Build` | Redacted | `sb=ok` | js/support/sheet.js |
| INV-3T1 | Save | Local copy | button | Save | `support2Save` | Free | ok | js/support/sheet.js |
| INV-3T2 | Send | Send to support | button; disabled when not signed in; disabled after sent | Send | `support2Send` | Needs sign-in | `sb=signedout` | js/support/sheet.js |
| INV-3T3 | Result reasons | Errors | no_ticket, not_signed_in, rate_limited, offline, too_large, banned, busy, failed; Discord invite on `no_ticket` | Join Discord | none | n/a | `sb=noticket|offline` | js/support/sheet.js |

### 12.2 Settings table (one row per schema setting)

Columns: key | type | default | section | control | who reads it | needs restart?. "Who reads it" is partly inferred from the setter; "not verified" where not traced. Restart column: "no" means applied live by the setter; "not verified" otherwise.

| key | type | default | section | control (writer) | who reads it | needs restart? |
|---|---|---|---|---|---|---|
| `language` | enum en,fi | en | general | `setLanguage` (index.html:1609; reset:false, track:false) | `tG`/`applyI18n` everywhere | no (page rebuild) |
| `startAtLogin` | bool | false | general | `settingsToggleStartup` (1738), machine | main.js login item | not verified |
| `startInTray` | bool | false | general | `settingsToggleStartInTray` (1727; `api.setStartInTray`), machine | main.js | not verified |
| `hideOnGame` | bool | false | general | `settingsToggleHideOnGame` (1722) | main.js | not verified |
| `applyMode` | enum immediate,review | immediate | general | APPLY inline (discards `JylliStage` when immediate) | js/stage.js | no |
| `advancedMode` | bool | false | general | `toggleAdvancedMode` (1593; `Shell.refresh`) | js/shell.js | no |
| `theme` | enum 9 themes | jylli | appearance | gallery; APPLY deletes `accentColor`, `applyTheme` (1562) | JylliTheme | no |
| `accentColor` | color or null | null | appearance | picker; `applyAccent` | JylliTheme; installer accent via js/theme-sync.js | no |
| `colorScheme` | enum system,dark,light | dark | appearance | `settingsSetScheme` (1773) | JylliTheme | no |
| `motionMode` | enum snappy,default,smooth,reduced | default | appearance | `settingsSetMotionMode` (1781; `motion-*` classes on html/body) | CSS | no |
| `uiMode` | enum cinematic,balanced,light,classic | balanced | appearance | APPLY inline (`JylliWorld.apply`) | JylliWorld | no (page re-shown if `world-on` changes) |
| `visuals3d` | enum auto,full,reduced,off | auto | appearance | `JylliTwin.applySetting`; live twin-state note | JylliTwin | no |
| `uiSounds` | bool | false | sound | `settingsToggleUiSounds` (1768) | JylliSound | no |
| `toursEnabled` | bool | true | sound | `settingsToggleTours` (1764); track:false, reset:false | JylliTour | no |
| `silentModeEnabled` | bool | false | gaming | `settingsToggleSilentMode` (1673), machine | main `silentModeSync` | not verified |
| `lowResourceMode` | bool | false | gaming | `settingsToggleLowResourceMode` (1678; `api.setLowResourceMode`) | main.js | not verified |
| `thermalGuardEnabled` | bool | false | gaming | `settingsToggleThermalGuard` (1685; `api.thermalGuardSet`) | main.js, sidebar badge | not verified |
| `ariaEnabled` | bool | false | gaming | `settingsToggleAria` (1792; `ariaStart`/`ariaStop`), premium | Aria | no |
| `ariaFpsHudEnabled` | bool | false | gaming | `settingsToggleFpsHud` (1802; `api.toggleFpsHud`), premium; extra button `hud-config` | FPS HUD | no |
| `discordRpcEnabled` | bool | true | discord | `settingsToggleDiscordRpc` (1715; `api.setDiscordRpc`) | main.js presence | no |
| `discordPresence.detail` | enum full,minimal | full | discord | `api.discordPresenceConfig({detail})` | main.js presence | no |
| `discordPresence.showGame` | bool | true | discord | same | same | no |
| `discordPresence.whenHidden` | enum clear,keep | clear | discord | same | same | no |
| `discordPresence.buttons` | bool | true | discord | same | same | no |
| `analyticsConsent` | bool | false | privacy | `settingsToggleAnalytics` (1668); export:false | main.js analytics | not verified |

Schema flags: `premium` (locked row, import rejects value), `machine` (named in import preview), `reset:false`, `track:false`, `export:false`. Sections `sensors`, `account`, `about` have no schema settings (blocks only). Non-schema settings seen: `biosView`, `homeSnooze`, `fingerprintDismissedTs`.

---

## 13. Windows installer / uninstaller (tools/installer)

Header: WPF, C# 5. Files App.cs, BuildInfo.cs, Core.cs, Engine.cs, Jobs.cs, Preview.cs, SetupWindow.cs, SetupWindow.Work.cs, Strings.cs, Tests.cs, Tests.Ui.cs, Ui.xaml, gen-data.js, build.ps1, app.manifest, app.preview.manifest. Window 936x636, WindowStyle None, transparent, minimizable.

Colours/fonts (Ui.xaml:10-35): body font "Segoe UI Variable Text, Segoe UI" 13 px; `Display` "Segoe UI Variable Display, Segoe UI"; `Icons` "Segoe Fluent Icons, Segoe MDL2 Assets". Brushes: Bg #08080A, Panel #0F0F11, Card #141417, Raised #1B1B1F, S3 #232328, Line #12FFFFFF, Line2 #1CFFFFFF, Line3 #2BFFFFFF, T1 #EDEDEF, T2 #B4B4BC, T3 #8B8B96, Ok #3DD68C, OkTint #1F3DD68C, Warn #F5A524, WarnTint #14F5A524, WarnLine #47F5A524, Danger #F2555A, DangerTint #1FF2555A, DangerLine #59F2555A, Accent #8B7CF6, AccentHover #9B8EF7, OnAccent #0B0A14, AccentText #B9B0FA, AccentTint #248B7CF6, AccentLine #598B7CF6, AccentColor #8B7CF6. Accent is overridden at runtime by `ApplyAccent()` (SetupWindow.cs:135-151) from `facts.Theme` / `data.Accents` / `Palette.DefaultAccent` "#8B7CF6"; `Palette.Mix`, `OnAccent`, `AccentText` derive the rest. Accents and release notes come from `gen-data.js` (reads `WHATS_NEW` in main.js and `ACCENTS` in js/theme-sync.js).

Enums: Mode Install/Update/Repair/Downgrade/Uninstall; Step Close/Unpack/Remove/Extract/Copy/Finish; FailureKind None/InUse/Space/Unpack/Blocked/Missing/Verify/Cancelled/Unknown; PathProblem None/Empty/NotAbsolute/Network/BadCharacters/TooLong/NoDrive/DriveRoot/SystemFolder/NotWritable.

String key groups (Strings.cs, `Strings.All` key -> [en, fi]): tagline; rail_*; tip_*; w_/u_/r_/r_sub_unknown/d_/d_warn*/un_ titles and subs; b_*; installs_to, sum_*, final_folder, opt_*, app_open*, path_*; n_*, tag_*; rc_*; un_*, chk_data, data_*, changes_*; p_*, step_*, amount, elapsed, keep_open, cant_stop; feat_title, s1t..s6d, slide_n; done_*, done_un_*, f_*; e_*_t/e_* (InUse, Space, Unpack, Blocked, Missing, Verify, Cancelled, Unknown), e_un_t, e_incomplete, e_present, e_code, e_step, e_log.

Preview (Preview.cs, `#if PREVIEW`): `--scenario=<install|update|repair|downgrade|uninstall|uninstall-clean|nospace|fail> [--lang=fi] [--theme=<accent>]`, `--shot=<dir>`, `--selftest`. Build `powershell -File tools/installer/build.ps1 -Preview` -> `build/preview/Jylli-Tool-Setup-Preview.exe`. Pretend facts: update/fail have 1.6.0; repair/uninstall*/nospace have BuildInfo.Version; downgrade 1.7.0; `uninstall` has OpenChanges=3 and app running; nospace 612 MB free vs 1150 MB needed; fail = `FailureKind.InUse` at 55 %. Shots 01-20 (en and fi), 30-33 (150 % DPI, small screen), 40 amber accent, 41 midnight/blue accent.

| ID | Item | Purpose | What it shows | Actions | IPC / API | Gate / safety | Fixture | Source |
|---|---|---|---|---|---|---|---|---|
| INV-400 | Window chrome | Frameless window | 936x636, transparent, rail, tagline, tips | minimize, close (refused while busy: `cant_stop`) | n/a | close blocked mid-install | all | Ui.xaml, SetupWindow.cs |
| INV-401 | PageWelcome | First screen for every mode | title/sub per mode (w_/u_/r_/d_/un_) | primary/secondary | n/a | primary enabled when `pathProblem == None && space.Ok`; Uninstall and Downgrade always enabled | install/update/repair/downgrade/uninstall | Ui.xaml, SetupWindow.cs |
| INV-402 | NoticeRunning | App is open | notice, polled every 2 s | none | process poll | blocks/handles close step | `uninstall`, update-all-running (shot 05) | SetupWindow.cs |
| INV-403 | NoticeDowngrade | Older build warning | `d_warn*` | none | n/a | primary becomes "Open" (`b_open`), secondary "Install {0} anyway" (`b_downgrade`) | `downgrade` | SetupWindow.cs |
| INV-404 | NoticeChanges | Open changes (uninstall) | count of open changes | button to open Jylli Tool | n/a | Free | `uninstall` (OpenChanges=3) | Ui.xaml |
| INV-405 | CardLocation | Install path | path, Change, space meter (ColUsed/ColNeed/ColFree) | Change | n/a | path validation (PathProblem enum) | install, shot 02/03 | Ui.xaml |
| INV-406 | Options panel | Path and shortcuts | PathBox, Browse, Reset, desktop and start-menu checkboxes | edit | n/a | bad path blocks primary | `03-install-badpath` | Ui.xaml |
| INV-407 | CardFeatures | Feature carousel | 6 slides s1..s6 | slide dots | n/a | Free | install | Ui.xaml, Strings.cs |
| INV-408 | NoticeSpace | Not enough space | 612 MB free vs 1150 MB needed | none | n/a | blocks primary | `nospace` | Ui.xaml |
| INV-409 | CardNotes | What's new | release notes, show-all | expand | `data.WhatsNew` | Free | update | Ui.xaml |
| INV-410 | CardRepair | Repair info | `rc_*` | none | n/a | Free | `repair` | Ui.xaml |
| INV-411 | CardUninstall | Uninstall options | `chk_data` "delete my settings and history", `data_warn` (DataWarn) | tick | n/a | data deletion opt-in with warning | `uninstall` vs `uninstall-clean` | Ui.xaml |
| INV-412 | ChkLaunch | Launch after finish | checkbox | tick | n/a | hidden for Uninstall and Downgrade | install | SetupWindow.cs |
| INV-413 | BtnPrimary / BtnSecondary | Mode-specific actions | labels per mode (`b_*`) | start / open / install anyway | n/a | see INV-401 | all | SetupWindow.cs |
| INV-414 | PageProgress | Working | title, percent, elapsed, track/fill/sheen, Steps list (Close, Unpack, Remove, Extract, Copy, Finish) | none | n/a | close refused while busy | shots 12-14 | Ui.xaml |
| INV-415 | Carousel on progress | Entertainment | 5 s rotation, pauses on hover; KeepOpen note | none | n/a | Free | progress | Ui.xaml |
| INV-416 | PageDone | Success | check, facts, 1 s auto-close countdown `done_opening` | folder / close / open | n/a | Free | shots 15-17 | Ui.xaml |
| INV-417 | PageError | Failure | ErrTitle/ErrText/ErrState/ErrFacts, Log | Copy, Retry, Close | n/a | per FailureKind keys `e_*` | `fail`, shots 18-20 | Ui.xaml |
| INV-418 | Scenario `install` | Fresh install | welcome with options | Install | n/a | path + space | shots 01-03 | Preview.cs |
| INV-419 | Scenario `update` | Upgrade from 1.6.0 | notes, update CTA | Update | n/a | app running notice | shots 04-05 | Preview.cs |
| INV-420 | Scenario `repair` | Same version | repair card | Repair | n/a | Free | shot 06 | Preview.cs |
| INV-421 | Scenario `downgrade` | Older than installed (installed 1.7.0 pretend) | warning | Open or Install anyway | n/a | Free | shot 07 | Preview.cs |
| INV-422 | Scenario `uninstall` | Remove app | data checkbox, open changes, running app | Uninstall | n/a | data opt-in | shots 09-10 | Preview.cs |
| INV-423 | Scenario `uninstall-clean` | Remove without open changes | same | Uninstall | n/a | Free | shot 11 | Preview.cs |
| INV-424 | Scenario `nospace` | Insufficient disk | space notice | none | n/a | primary disabled | shot 08 | Preview.cs |
| INV-425 | Scenario `fail` | Failed update (InUse at 55 %) | error page | Retry | n/a | n/a | shots 18-20 | Preview.cs |
| INV-426 | Accent theming | Brand colour | `ApplyAccent()` overrides accent brushes | none | n/a | n/a | shots 40-41 | SetupWindow.cs:135-151 |

---

## Cross-tab observations

Overlaps
- Undo/journal: Home rewind (INV-311) and Proof Ledger "undo last" (INV-312) use `journalList`/`journalUndo`/`aoUndo`; History (INV-3H2) is the full view of the same journal; Debloat History, Startup History, Scheduler history, Cleanup history and Restore each keep their own receipts. Restore points are created from Home (`quickCreateRP`), Debloat, Diagnostics repairs and Restore itself. A redesign should decide one "receipts" surface.
- Diagnostics vs Fixes vs Home moves: Home moves "vitals"/"checkup" route to `preflight`; Diagnostics findings jump to other tabs or run repairs; Home batch/drift moves apply tweaks directly. The separate Fixes tab (`fixes2`) was not part of this scope (not verified).
- Startup vs Scheduler vs Debloat: Debloat's tasks layer, Scheduler (`\JylliTool\Scheduler\JT_*` tasks) and Startup entries all touch Windows tasks/startup; Debloat Programs overlaps with the Apps tab; Scheduler step catalog reuses Cleanup targets (clean-temp, clean-nvidia, clean-amd-shader...).
- Cleanup vs Debloat vs Startup all offer a verdict + core/lattice + lanes + receipt + hold-to-apply pattern with separate implementations.

Repeated components
- Verdict stage, chips bar, banner, sheet, switch, skeleton (nt kit) used by Startup, Restore, Devices, Processes, Scheduler, History, Settings.
- Lane cards with receipt (Cleanup, Debloat), duplicated `shareImage` canvas code in both.
- Hold-to-apply 650 ms (`JylliHold`) in Debloat, Diagnostics, BIOS; Cleanup uses its own 1200 ms `HOLD_MS`.
- Duplicate helpers (`parts`, `fmt`), `setHtml` memo.
- Premium teasers: Cleanup map/regrowth, Scheduler, BIOS, Startup Keep/Guard, Debloat Guard.

Dead or duplicate UI
- `startup2Tune`, `startup2State` in preload with no use; `debloat2Summary` not seen used; restore2 preload block duplicated; Home Aria and frame-session panels hidden; `buildDashboard` stub; old `bios-*` handlers still used by `js/bios/instruments.js`; BIOS write locks leave non-HP engines stage-only.

---

## Gaps / not verified

- Cleanup has no evidence doc; Cleanup, Processes, Devices, BIOS, History codenames are not stated in what was read.
- History: `js/history/views.js` and `js/history/pure.js` were not read (names/sources table, row layout); `lib/history-export.js` not read.
- BIOS: doctor and console deck tabs not read in detail; engine rules in `lib/bios/*` not read.
- `lib/*` engine rules (scoring, targets beyond ids, policies) and main.js IPC bodies were spot-checked only.
- Home: games carousel, dock actions and fixture coverage not traced line by line; source lines for Home rows are file-level.
- Settings: "who reads it" and "needs restart" for machine-level settings (login item, tray, silent mode, low resource, thermal guard, analytics) were not traced into main.js.
- Installer: `Engine.cs`, `Core.cs`, `Jobs.cs` internals (file operations, rollback, registry writes) were not read; scenario-to-shot mapping is from the preview list, not from running the preview.
- Nothing was run; no screenshots were taken.
