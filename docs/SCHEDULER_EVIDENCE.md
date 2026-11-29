# Scheduler tab "Rhythm": evidence

Engine `lib/scheduler/`, UI `js/scheduler/`, `css/scheduler.css` (prefix `sd-`), LANG group `sched2`. Premium.

A **routine** is one Windows scheduled task in `\JylliTool\Scheduler\` that runs one or more steps as SYSTEM. Its script starts with `# JJSPEC:<base64>`,
so the task itself says what it is. Every run appends one line (a **receipt**) to `%ProgramData%\JylliTool\Scheduler\runs.jsonl`. The tab shows only
those two things, read back from Windows after every change.

## What is in, and why
| Thing | Basis |
|---|---|
| Receipts written by the task | The old history read `Microsoft-Windows-TaskScheduler/Operational`, which is off on most PCs ("No history available") and matched task names as substrings. |
| Cleaning steps are `lib/cleanup/targets.js` entries | Same folders, minimum age and kept personal files as the Cleanup tab. The task script does its own walk and never enters a reparse point. The old tab wiped Temp with no age limit. |
| Old downloads (files untouched 30 days) lives here, not in Cleanup | Cleanup never clears Downloads. Kept from the old tab; Permanent lane with an explicit tick; folders stay. |
| `Optimize-Volume` with no `-Defrag` / `-ReTrim` | Windows picks the operation for the media type. The old tab forced a defragment, also on SSDs. |
| Free standby memory = `lib/cpumem/actions.js` `purgeScript()` | Same call as the CPU & Memory tab; the receipt records the measured standby drop. |
| Skip while a game runs | Process names from `lib/games/known.js`, trusted library executables and FiveM, embedded when the routine is saved. Re-save to pick up newly added games. |
| SYSTEM principal, 1 h limit, one instance | Needed for the memory purge and drive optimisation. The old tasks had no limit. |
| Name `JT_<what>_<random>` | The old tab named tasks after the action and registered with `-Force`, so a second schedule replaced the first. |
| Start boundary written without a time zone | `New-ScheduledTaskTrigger` stores UTC ("Z") on this PC, which would move a run by an hour at daylight-saving changes. |
| First start always in the future | So saving never runs a routine at once. |
| Encoded script limit 24 000 characters; the game list shrinks to fit | Command lines are limited to 32 767. Largest routine (every step) registered on a real PC. |
| Record folder re-locked on every save | Owner set to Administrators, access SYSTEM + Administrators full and Users read; a records file owned by anyone else is removed; a link in place of either folder stops the save. |
| Findings (`findings.js`) | `SHADER_MIN_DAYS` 7, `RAM_MIN_HOURS` 6. Duplicate only when the same step runs on the same kind of schedule. Windows' own `ScheduledDefrag` state is read. |
| Uninstaller removes `\JylliTool\Scheduler\JT_*` and `\JT_*` | Otherwise they keep running as SYSTEM. Only the interactive uninstall; updates run NSIS silently and keep them. |

## Known limits
- The file steps run as SYSTEM on folders the user can write to. Links are skipped when listed, but a process that swaps a folder for a link between
  listing and deleting is not blocked. The old tab (`Remove-Item -Recurse` as SYSTEM) was more exposed.
- A routine's game list and folder paths are those of the moment it was saved, for the user who saved it.
- A run that Task Scheduler refuses (on battery, PC off) writes no record; the tab shows Windows' result code.

## Verified on a real PC (2026-11-29, DESKTOP-DBONSL1, elevated, real service)
Probe; create; read back of weekly, every-2-weeks, daily, hourly, sign-in with delay and startup triggers; saving did not start a run; Run now as SYSTEM
with a receipt; exactly the two old sandbox files removed (12 288 bytes), new file and folders kept; pause, edit while paused, resume; memory purge and
drive optimisation succeeded; largest routine registered; an old-style `JT_FlushDNS` made, listed, upgraded and removed; record folder permissions after
a planted folder; every test task removed. File steps ran against a sandbox, never the real user folders.

## Not verified here
- The tab inside the running app with a Premium account (this PC's account is free); the page was checked on the preview fixture.
- Triggers actually firing at their time, "Wake the PC", the battery condition, and a skip caused by a real game.
- The uninstaller removing real tasks (its parser is unit-tested; the installer self-test passes).
- Hosts with an AMD GPU (the AMD shader step).

## Dropped, and why
- "Check Windows Updates" action: it had a label but no command.
- "Delete all / Enable all / Disable all": replaced by selection, so nothing acts on tasks you did not pick.
- Run history from the Windows event log (see above).

## Tested
`test/scheduler-engine.test.js` (specs, scripts, schedule math, receipts, model, findings, the service on a fake PC), `test/scheduler-ui.test.js`
(helpers, EN/FI parity), `test/scheduler-wiring.test.js`. Preview: `node tools/ui-preview/serve.js 5188` and
`/app?sc=full|first|legacy|running|failing|missed|noadmin|fail[&tier=free][&lang=fi]`; `npm run preview -- --pages scheduler --lint --noshot`.
