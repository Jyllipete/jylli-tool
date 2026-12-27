# Cleanup: what it removes and why

Cleanup (Clean > Cleanup; Simple, Home's Catch up, Scheduler and the guided tour use the same engine) removes only what is listed in
`lib/cleanup/targets.js` or found by a rule in `lib/cleanup/finders/`. Nothing else may be deleted. No speed or FPS gain is claimed.

## Rules of the finds

| Find | Rule | What happens | Limit | Tier |
|---|---|---|---|---|
| App caches | Folders with Chromium/Electron cache names **and** the file layout of a cache (`appcaches.js`). Sign-ins and site data are not caches. | Deleted | Programs build them again, so the space can fill up. | Free |
| Old Temp folders | A whole folder in Temp untouched for 7 days, at least 5 MB together. | Moved aside 14 days | Loose files stay under the older per-file rule. | Free |
| Old drivers | Same driver file name and provider, older version, used by no device. | `pnputil /export-driver` copy, then `pnputil /delete-driver` without `/force`, so Windows refuses one in use. | Needs administrator. The copy takes about the same room until it is freed. | Free |
| Installers | NVIDIA and AMD setup files when that version is installed; spent app updater installers. | Deleted | | Free |
| Old program versions | Versions left by updates; the newest and the running one stay. | Moved aside | | Free |
| Leftovers | Folders of programs Jylli saw installed that are gone. Saves and settings are flagged, never pre-ticked. | Moved aside | Only programs seen since this version. | Premium |
| Duplicates, unplayed games, drive map | Byte-identical files (the last copy cannot be removed); games opened through their store's own uninstall. | Recycle Bin / store | | Premium |

Never taken: the registry, Prefetch, `Windows\Installer`, Package Cache, WinSxS by hand, folders marked "never touch", links, cloud-only files.
Holding area: a rename on the same drive (never a copy), index written before each move, 14 days, then freed.
Keep clean (Premium): never during a game, on battery or while the PC is used; only categories ticked by the player.

## Proof on a real PC

2026-12-27, DESKTOP-2QHVPTT (Windows 11, RTX 5070, driver 621.47), the app from source, not elevated, own data folder, stand-in Premium
sign-in, window off screen. Claude folders were on the never-touch list; TEMP pointed at a test folder.

| Check | Result |
|---|---|
| Scan | 13 s through the app (the JylliDisk drive read alone: 824,568 files in 2.3 s). Found the NVIDIA download 4015 MB, oem24 2972 MB, oem35 2941 MB (MiB). |
| App caches (15 finds) + Discord and Steam catalog caches | The app reported 2101 MiB removed. Windows' free space rose 1623 MiB. |
| Undo | Two test folders (6 files) moved aside and put back; checksums identical. |
| Old drivers | oem24 and oem35 removed with one administrator prompt, both copies present; `pnputil` no longer lists them; the card runs 621.47 as before. |
| Game gate | Keep clean reported `active` (PC in use), `game` while a stand-in `cs2.exe` ran, `active` after it closed. |

## Open

- The 478 MiB between the app's figure and Windows' figure is not explained. Possible causes: programs that were open (Discord, Spotify) still
  holding deleted files, and other writing during the run. The receipt shows Windows' free space before and after next to its own total.
- Putting a removed driver back (`pnputil /add-driver`) has not been run.
- Not run on a real PC: Old Temp folders on the real Temp, old program versions, installers, leftovers, duplicates, game uninstall, permanent
  items, Scheduler's skip of never-touch folders (covered by a test that runs the script on a test tree).
- Scheduled tasks created before this version honour never-touch only after being saved again.
- AMD and HP/Intel drivers: the driver rule has only run on NVIDIA and was only read (not run) for a Logitech package.
