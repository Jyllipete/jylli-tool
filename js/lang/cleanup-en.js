'use strict'
// Cleanup's Clean view (js/cleanup/*), added to the `cleanup2` group of en.js. Per finder: fn_ name, w_ why it can go, h_ what happens.
Object.assign(LANG.en.cleanup2, {
  segReclaim: 'Clean',
  eyeDrive: '{used} of {total} used', hScan: 'Reading your drive', lScan: 'Every folder is looked at with the same rules the cleaner uses.', lScanFiles: '{files} files read, {size} so far',
  hReady: '{size} can go', lStays: 'All of it stays gone.', lSplit: '{stays} stays gone. {refills} fills up again as you use your programs.', lNone: '{size} can be cleaned. Tick what you want.',
  hRun: '{size} cleared so far', lRun: 'Each row shows what really happened. Open files and your own files are left alone.',
  hMoved: '{size} moved aside', hNothingDone: 'Nothing was removed', lDoneHeld: '{held} more is kept 14 days, so you can undo it.', lMoved: 'It is kept 14 days, so you can undo it. The space is freed then, or when you press Free now.',
  heldNote: '{size} is kept 14 days so you can undo it. That space is freed later, or when you press Free now.',
  legendStays: 'Stays gone', legendRefills: 'Fills up again', legendOff: 'Not ticked',
  barUsed: 'Everything else', barCan: 'Can be cleaned', barFree: 'Free', segRest: '{n} smaller', stripAria: 'What can be cleaned, largest first. Press a piece to tick or untick it.',
  lane_safe: 'Ready to go', laneSub_safe: 'Caches, temporary files and left-behind copies. Nothing of yours is in them.',
  lane_review: 'Your call', laneSub_review: 'It costs you something, or only you can say whether you want it.',
  lane_permanent: 'Cannot be undone', laneSub_permanent: 'Never part of the Clean button. Press and hold the button on a row.',
  tagStays: 'Stays gone', tagBack: 'Back in about {days} days', tagRefills: 'Fills up again', tagHeld: '14 days to undo', tagUnreadable: '{n} folders could not be read',
  flag_saves: 'Holds saves or your work', flag_settings: 'Holds settings',

  fn_appcaches: '{name} cache', fn_temp: 'Old Temp folders ({n})', fn_drivers: 'Old {name} driver {version}', 'fn_installers_driver-download': '{name} driver download', fn_installers_unpacked: '{name} installer files', fn_installers_updater: '{name} update installer',
  fn_versions: '{name}: old versions', fn_leftovers: 'Left behind by {name}', short_driver: 'Driver {version}',
  gn_appcaches: 'Caches of other apps', gn_updaters: 'Installers your apps kept', gs_more: '{names} and {n} more',
  gw_appcaches: 'Recognised by what is inside them. Sign-ins, settings and saved site data are not part of them.', gw_updaters: 'The installer of the last update. The program is already updated.',
  w_appcaches: 'A browser-style cache. The program builds it again.', w_temp: 'Nothing has touched these folders for a week or more.',
  w_drivers: '{className} driver {version}. No device uses it; yours run {newer}.', 'w_installers_driver-download': 'Version {version} is already installed. This is the download it came from.',
  w_installers_unpacked: 'Files an installer unpacked and left behind.', w_installers_updater: 'The update is already installed.', w_versions: 'Updates left them behind. The newest one stays.', w_leftovers: 'The program is no longer installed. Its folders are still here.',
  h_delete: 'Deleted. The program makes a new one when it needs it.', h_hold: 'Moved aside and kept 14 days. One button puts it back.', h_driver: 'Copied aside, then removed by Windows itself. Windows refuses if it is in use. Asks for administrator permission once.',

  pPick: 'Pick a row to see what is inside and what happens to it.', pWhy: 'Why it can go', pAfter: 'What happens', pBack: 'Will it come back?', pWhere: 'Where', pBiggest: 'Largest files', pMore: 'and {n} more folders',
  pBackNo: 'No. It stays gone.', pBackUse: 'Yes, as you use the program.', pBackDays: 'Yes. About this much again in {days} days.', pBackSlow: 'Slowly: it took about {days} days to grow this big.',
  pOpen: 'Show in File Explorer', pNever: 'Never touch this folder', neverDone: 'That folder will be left alone from now on', neverTitle: 'Never touched: {n} folders', neverRemove: 'Allow again',

  holdTitle: 'Kept for restore', holdSub: '{size} waiting. It still takes up room until it is freed.', holdDays: 'Moved {date}, {n} days left', restore: 'Put back', freeNow: 'Free now', freeAll: 'Free all now',
  purgeTitle: 'Free the space now', purgeBody: '{size} will be deleted for good. It can no longer be put back.', purged: '{size} freed', restored: 'Put back where it was', restoreFail: 'Could not do that. The files are still kept.',
  hk_temp: 'Old Temp folders', hk_versions: 'Old program versions', hk_leftovers: 'Leftovers of removed programs', hk_driver: 'Old drivers', hk_drivers: 'Old driver', hk_installers: 'Installer files', hk_appcaches: 'App cache', hk_files: 'Files',

  confirmReview: 'Some of the ticked items cost something, such as a slower first launch.', confirmDriver: 'Removing old drivers asks Windows for administrator permission.',
  rHeld: 'Kept for restore', rDisk: 'Free space', rKept: '{size} kept', rFreeNow: 'Free {size} now', rNote: 'Freed numbers are measured from what was actually deleted.',
  'e_restart-pending': 'Waits for a Windows restart', 'e_admin-declined': 'Administrator permission was not given', 'e_copy-failed': 'Could not make the copy, so nothing was removed', 'e_windows-refused': 'Windows refused: it is still needed',
})
