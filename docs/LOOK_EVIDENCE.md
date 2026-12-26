# Personalize: evidence

What has been proven, where, and what has not. Code: `tools/JylliLook/`, `lib/look/`, `js/look/`.
Written 2026-12-26 on build 26300 (26H2), RTX 5070, 2560x1440 + 1920x1080, both at 100 %.

## Proven on a real desktop (throw-away probe, own test windows only, no settings changed)

| Question | Result |
|---|---|
| Acrylic sheet behind another window blurs what is behind it | yes (edge contrast 4.09 -> 0.53), also without faking the active state |
| Mica on a sheet | flat, so Mica is offered only as Windows' own title bar material |
| Tint over the sheet | works |
| Layered opacity on another process' window, then restore | blends over the sheet, restores |
| Sheet follow lag while moving | median 0.50 ms, p95 0.67 ms, max 1.09 ms |
| Idle CPU (probe loop) | 0.2-0.78 % of one core |
| GPU | 3D 7.5 -> 7.6 %, dwm 1.5 -> 1.8 % |

## Helper, read only

Built with the framework `csc.exe`, started with its own data folder and pipe: `status`, `windows` and `quit` answered; both monitors, light/dark,
accent, a wallpaper slideshow and four open programs were read correctly; exit code 0, empty log.

## App side

`npm test` and `npm run check` pass. The page was checked in the browser preview on a pretend PC (`/app?lk=…`): premium English advanced mode,
free Finnish Simple mode on "Windows 10", preset try and the countdown bar. The installer compiles with the restore step.

## Helper on the real desktop (2026-12-26, started through Explorer with its own data folder and pipe)

Dark mode was already on, a 30 minute wallpaper slideshow was running. Only a Character Map window was styled; other programs were excluded.

| Step | Result |
|---|---|
| Apply accent, accent on taskbar and titles, wallpaper | the registry values changed, no failures |
| Glass, 85 % opacity, square corners, dark title on the test window | layered, alpha 217, corner and dark mode set, one sheet |
| Trial not confirmed (8 s) | every recorded value and the window back to the start |
| Keep, then the helper stopped by force and started again | theme still kept and re-applied to the window, not in safe mode |
| `--restore` | exit 0, no helper left, no recorded value differs from the start, window clean |
| Slideshow afterwards | still a slideshow, same interval and shuffle, same folder |

## Second round on the real desktop (2026-12-26, own test windows)

| Step | Result |
|---|---|
| Light mode on, reset apps only, reset all | pass |
| Each preset, by screenshot | found the glass painted as a flat colour (see below); fixed, then the colour behind shows through |
| Active and inactive opacity, title and border colours, minimize, maximize | pass |
| Excluded program | stays solid |
| Switching at a time of day | pass |
| Switching with light/dark, pausing for a game, taskbar see-through and reset | pass |
| Idle with glass on | 0 % of one core over 30 s, 46 MB |
| Three unclean exits | everything put back, effects off |
| Sign-in entry written on keep, run by hand, removed by `--restore` | pass |

**Glass fix.** Windows draws the acrylic backdrop of a window it considers inactive as a flat colour. The phase 0 probe used a topmost
window and hid this. `Sheet.cs` now tells its own sheet it is active and shows it once more. The dark attribute is also set on dark sheets now.

## The real app (dev build, not elevated, 2026-12-26)

Passed: page and preview load, preset try, automatic put-back after 15 s, keep, accent trial and put back, undo from History, advanced
sliders, program list and a program's own rule, own theme save and delete, schedule saved, taskbar see-through, put everything back, and the
app restarting the helper with the kept theme after both were killed. Fixed on the way: "put everything back" was disabled when only window
styles were on, controls that do nothing on a solid material stayed enabled, and failed effects were never reported.

## Elevated start and restore (test VM, build 26300)

From an elevated script: the helper started through Explorer runs **not** elevated, the elevated side reads it over the pipe, a theme is kept,
and `--restore` (what the uninstaller runs) exits 0, stops the helper and leaves the values as they were.

## The installed app (test VM, a build of this branch, 2026-12-26)

| Step | Result |
|---|---|
| Silent install; the helper is in `app.asar.unpacked` | pass |
| Keep a theme with the installed helper (started through Explorer, driven by a script) | pass, sign-in entry written |
| Install again over it with `--updated`, helper running | helper file replaced, theme and entry kept |
| Reboot | helper started at sign-in, theme still on |
| Uninstall through the uninstaller's window | colours, light/dark and the sign-in entry back to the start; no helper, no files left |

## Windhawk proof (2026-12-26, test VM build 26300.9457, Windhawk 2.0.0-beta.1)

`windhawk_setup.exe`, 18,638,520 bytes, SHA-256 `c1b437e0a4684966aafa19a61f74994d069f72d602df273d7ebf7b6bc0fce4f4`.

| Question | Result |
|---|---|
| Portable install (`/S /PORTABLE /D=`) | 3 s, 48 MB, no service, no HKLM or HKCU key |
| Runs not elevated, driven by `windhawk-cli.exe` | yes; mods download ready-built, no compiler |
| Default injection | into almost every process (cmd, svchost, sihost ...) |
| `engine.exclude=*` + `engine.include=<shell, '\|' separated>` | only explorer, Start, Search, ShellHost. Both settings need `--confirm-app-restart` |
| RAM, engine alone | `windhawk.exe` 2 MB, explorer unchanged |
| RAM, engine + 10 effects | `windhawk.exe` 2 MB, explorer +7 to +12 MB (baseline 34 MB; readings vary by about 7 MB) |
| Explorer crashes with 10 effects | none |
| First start with symbol downloads | about 10 minutes in the VM; the taskbar was **missing** for part of it |
| Start with symbols cached | taskbar back within 12 s |
| Disk after 10 effects | 298 MB, of which 240 MB debug symbols |
| Exit, restart Explorer, delete the folder | nothing left loaded, no files |

Consequences: show download progress and say the taskbar can vanish for a while; state the disk use; turn off the clock mod's web feed
(it shows a news headline by default); set update check, tray icon and toolkit hotkey off.

Effects measured: taskbar-dock-animation 1.9.3, windows-11-taskbar-styler 1.11.2, taskbar-volume-control 1.3.1, taskbar-button-click 1.0.9,
windows-11-start-menu-styler 1.8, taskbar-icon-size 1.3.11, taskbar-labels 1.6.1, taskbar-clock-customization 1.8.1,
windows-11-notification-center-styler 1.8, taskbar-auto-hide-speed 1.2. Loading without a crash is not yet proof that each one does its job.

## Not proven yet (treat as untested)

- The installed app's own window starting the helper (it needs a Discord sign-in in the VM; the same Explorer call was made by script).
- An update from the released 1.6.7 by the in-app updater.
- Glass while dragging by eye, virtual desktop and Alt+Tab flashes.
- Picture and Spotlight wallpapers, mixed display scaling, high contrast, battery, Windows 11 builds older than 26300, Windows 10.

## Windows settings (2026-12-26, test VM, `lib/look/settings.json`)

Every listed setting flipped through the helper pipe in the signed-in session, read back, then "put everything back": 46 of 49 applied,
all 49 ended as they started, helper 22 MB private with no window glass. Seen by screenshot: desktop icons hidden, taskbar auto-hidden.

- Not offered: show hidden files and Explorer's status bar (Explorer writes its own value back). Pointer trail took 1 as "off", so it is
  now a choice of off, 3, 6 and 10; that change has not been re-run.
- Only read back, not seen on screen: the other settings. Not tested: a second monitor, a real reboot, Windows 10.
- Window styles now reach only programs under the Windows folder unless `programs` is on. Unit and compile checked, not yet on screen.

## Effects through the helper (2026-12-26, test VM build 26300, snapshot app-fast, `lib/look/effects.json`)

| Step | Result |
|---|---|
| Setup from nothing (download, hash, install, 10 pinned mods, source and DLL hashes) | ready in 9 s |
| All ten effects on in one apply | no failures |
| Seen by screenshot | floating dock-style taskbar, new clock layout without web text, names on buttons |
| Helper with only effects kept | left after the two minute watch; `windhawk.exe` kept running |
| Memory, settled | engine and shell growth 5 MB, helper 24 MB while it ran |
| Trial of a smaller set, not confirmed | the kept ten effects came back |
| Put everything back | engine stopped, stock taskbar |
| Remove | folder gone, Explorer running, state back to none |

Not proven: each effect's own controls by eye, scroll for volume and middle-click, the Explorer crash guard, engine after a reboot,
`--restore` with the engine installed, the app's own window driving setup, a second monitor, a real PC. With the dock-like style and
button names on together, names are cut to a letter.

## Four more effects on a real PC (2026-12-26, DESKTOP-2QHVPTT, build 26300, two monitors, main one photographed)

Setup took 6 s. `startLeft`, `trayIcons` (volume and network hidden), `hideMaximized` and `explorerStyle` (Matter) were applied together:
Start moved to the left, both icons left the tray, a maximised window reached the bottom of the screen and the Matter style showed in a
new Explorer window (it also hides New, cut, copy, paste and the back buttons). Reset and remove brought the taskbar back, left no
`windhawk` process and no engine folder. Memory: engine and shell growth 2 MB, helper 33 MB. How long the first symbol download took was
not measured.

Not proven there: the other controls of these four, the other Explorer styles, what `hideMaximized` does on the second monitor.

## Memory with all 14 effects (2026-12-26, DESKTOP-2QHVPTT)

All 14 loaded (module list: 12 in Explorer, 2 in Start, 1 each in Search and ShellHost) and visible on the taskbar.
`windhawk.exe` 2 MB; growth in the shell processes about 4 to 13 MB, the higher figure if all of Start's growth on its first start is
ours. **Total about 6 to 15 MB, under the 40 MB limit.** Explorer's own size moved by 50 MB during both runs, so shell growth cannot be
measured live: the page now shows the engine's measured memory plus the catalog's figure per effect (about 25 MB for all 14).
