# Decisions

Format: `YYYY-MM-DD: decision. Why.` Link the evidence doc it relates to.

- 2026-11-12: Home rebuilt as "Helm". The 3D rig stays the centerpiece; the AI advisor, weekly report and Quick Health fold into the Next Best Move and the Proof Ledger. The Jylli Index needs a measured Health pillar. Why: Home had 16 cards with competing calls to action and a slow, shallow score; the new one only shows recorded or measured things. See [[HOME_EVIDENCE]].
- 2026-11-12: CPU & Memory rebuilt as "Silicon" on the Windows/Network pattern. It owns every CPU and memory switch (moved from the Windows, Power and GPU tabs), opens free for everyone and locks only the formerly Premium switches and the Lab inline. Live numbers come from performance counters through one poller that runs only while the tab is visible. Core plans are per-game, previewed on the die map, never a global tweak. Why: the tab held one dangerous switch, a static hero and a regex-based pin; the real CPU/RAM switches were scattered across four tabs. See [[CPUMEM_EVIDENCE]].
- 2026-11-12: `lib/cpu-arch.js` read Intel mobile 1000-series models (i5-1135G7) as 1st gen, which recommended the Spectre and Memory Integrity trade-offs on a 11th gen laptop. Fixed with a regression test.
- 2026-11-29: Settings rebuilt as "Switchboard" with one schema (`lib/settings/schema.js`) and one writer table in the page. Backup, reset and the command palette all come from that schema; consent is never imported. Silent Mode moved to main. Why: the old page had switches that did nothing or the opposite, and updates never reached the user. See [[SETTINGS_EVIDENCE]].
- 2026-11-29: Latency rebuilt as "Cadence". It measures the longest single DPC and ISR routine per driver with a private kernel trace instead of the average share of CPU time, records games in the background and compares recordings. It changes nothing on the PC and links each driver to the tab that holds its settings. Why: the old tab could not name a driver (its tour said it did), restarted PowerShell every two seconds and forgot everything on reload. See [[LATENCY_EVIDENCE]].
- 2026-11-30: Processes rebuilt on lib/processes. Frozen programs are recorded on disk and resume when the game ends, when the app quits and at the next start. Resuming is never gated. Why: the old tab reported freezes that never happened and could leave a program suspended. See [[PROCESSES_EVIDENCE]].
- 2026-11-30: History shows the change journal as the only truth, with source names, search, export and honest undo errors; the older log is kept collapsed. See [[HISTORY_EVIDENCE]].
- 2026-11-30: Fixes say when they last ran and how it ended instead of "Applied". "Fullscreen Flicker Fix" was removed: it had no tweak behind it and always failed. Fixes that reset or delete something ask first. See [[TWEAK_EVIDENCE]].
- 2026-11-30: Replay can export and delete recordings and compares a session with the previous one of the same game. A change under 3 % reads as "about the same".
- 2026-11-30: Fixes show a read-only check (needed / fine / cannot tell). Things people change on purpose (USB power saving, Memory Integrity) and unplugged devices are reported but never called "needed". Why: a suggestion must not nag about a deliberate choice. See [[TWEAK_EVIDENCE]].
- 2026-11-30: Support bundle replaces "Export report": previewed, redacted in main, saved or sent to the user's own ticket. See [[SUPPORT_EVIDENCE]].
- 2026-12-22: After auditing LuminApp's changelog, build proof rather than breadth: the tuner reads delay and works in capped games, and Jylli warns when a game got slower after a change. Measuring and warnings are free, the tuner stays Premium, results stay on the PC. No BIOS writes, CPU tuning or new drivers. See [[COMPETITOR_LUMIN]] and [[TUNER_EVIDENCE]].
- 2026-12-22: GPU tab rebuilt to say what holds the card back, what to change and whether it helped. NVIDIA driver settings come from the driver's own profile store, for all games and per game. The power finder and per-game settings are Premium; the rest of the new work is free. A setting that cannot be confirmed in NVIDIA Control Panel does not ship. See [[GPU_EVIDENCE]].
- 2026-12-23: Home rebuilt around "catch up and play": one headline, a recorded score line, one button that runs only safe steps after showing them, games with launch, a slim live strip. The dial and carousel are gone. Why: the old hero repeated the score three times and most suggestions were links. See [[HOME_EVIDENCE]].
2026-12-23: The BIOS tab is rebuilt around one "BIOS visit" (list, restart, proof afterwards); Overview and History are free, the rest Premium. Why: custom-built PCs cannot be written from Windows, so the value is knowing what to change and whether it took effect.

## 2026-12-26: Liquid Glass may change the layout
The one theme that is more than colour: rail + dock, one glass window over a static scene (`js/glass/`, `css/lg-*.css`, all scoped to `:root[data-glass]`, so switching away restores the normal shell). Large surfaces use translucent tints over a pre-painted backdrop, not live blur (the 2026-12-09 removal was about blur cost, dark-only and layering). Home tiles and dock icons are neutral glass: the owner rejected vivid colours the same day. Evidence: `docs/GLASS_EVIDENCE.md`.

## 2026-12-26: One control system

- One switch, one slider and one checkbox everywhere. A switch acts at once and lands on what was read back; a checkbox only picks from a list or confirms. A slider that needs Apply shows the value in use now. Why: twelve switch styles and four sliders had drifted apart, and several showed a state the PC did not have.

## 2026-12-25: First launch is one unbroken shot

- One 3D object from the installer to Home, on one black stage. The language is chosen on the sign-in screen's first frame; the boot scan's mark unfolds into the instrument that setup is built around.
- Setup changes nothing on the PC. It shows up to three read findings and offers "Make my PC faster", which lists its changes first. The restore point and the file check no longer run by themselves.
- Cut: the priorities and boldness questions, the background ledger, the first-moves list and the administrator card.
- The Premium film plays after setup.
- The installer shows pictures rendered ahead of time from the app's own lock (`tools/installer/render-stage.js`), because WPF cannot draw it well live. Run it again if the lock changes, and commit `tools/installer/stage/`.

## 2026-12-24: Simple and Advanced views

- Simple is the default for a new install; a profile that finished first launch before stays Advanced. This reverses, for Simple only, the 2026-12-08 decision to show every tab to everyone.
- The view only changes what is shown (`settings.experienceMode`, rules in `js/mode.js`). It never writes another setting.
- Simple has Home, Speed up, Games, Clean up, Fix a problem and Settings (`js/simple/`). Every tab has a plain-words page there; single technical switches stay in Advanced, one click away.
- "Make my PC faster" runs Auto-Optimize in Maximum mode (Safe on a free account) and never sends a typed confirmation, so Windows protection stays on.
- A locked choice in Simple shows one quiet "Premium" label. No banners, no price. This replaces "no Premium pitch in Simple".
- Discord sign-in stays required. Tours are offered once on Home and otherwise run from "Show me around".
- Background: [[UX_AUDIT]], [[UX_PLAN]].

## 2026-12-26 Personalize (Windows customization)
- A small helper (`JylliLook.exe`), not the elevated app, changes the look: it must react to window events and outlive the app, and needs no admin rights.
- No code is injected into other programs, so there is no clear or blurred taskbar with solid icons, no blur strength, and no glass under fully solid text. The page says so.
- Every change is a 15 second trial counted down by the helper. Originals are saved before the first change and restored on reset and uninstall.
- It starts at sign-in through the HKCU Run value `JylliLook` (not a scheduled task), only while a kept theme needs it.
- Window styles touch only Windows' own windows unless the user switches programs on (Pete, 2026-12-26). Presets, schedules and imported themes follow the same default.
- Background memory stays at most 40 MB in total, and anything that raises it says so beside it. If Windows can do something itself, that is how Jylli does it.
- Windhawk is an opt-in part (Pete, 2026-12-26): downloaded on first use, only mods Jylli has pinned in `lib/look/effects.json`, kept to the shell processes. It replaces the "no injected code" line for that part only. It is not released until Windhawk 2.0 is stable or Pete says to ship the beta.
- Effects are never anti-cheat claims: the page says only that nothing is loaded into games.
- Nilesoft Shell is not bundled: it replaces the right-click menu, the Windows tab already offers the classic menu, and it was not tested.


## 2026-12-26 Premium shows what it opened
- Every Premium feature has its own one-line mark in the theme accent on graphite (no gold, crown or gem), and it stays after first use in a quiet form. One Premium page lists all of them with their real state. Why: after buying, the PREMIUM labels disappeared and most of the roughly 35 features were never named. See [[PREMIUM_EVIDENCE]].
- Gates did not change; the mark and the page only describe them.
- The Premium sidebar item sits at the bottom above Settings, lit until first opened and plain after. Why: it is a reference page and should not take a slot among the sections used every day; fading or moving it after use would look disabled or broken.
