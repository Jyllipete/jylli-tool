'use strict'
// Restore points tab "Lifeline" strings (group restore2). Families: v_ vS_ (verdicts) fT_ fS_ (findings) o_ n_ (origin chip / row name) rc_ (restore receipt) r_ (failure reasons) age_ step_ chk_ sch_ know. A key with _1 is the singular.
LANG.en.restore2 = {
  title: 'Restore points', scanFailed: 'Could not read your restore points.', retry: 'Try again', rescan: 'Refresh', working: 'Working…', cancel: 'Cancel', dismiss: 'Dismiss',
  // stage
  eyeScan: 'Reading Windows', vScan: 'Checking your safety net…', vScanS: 'Asking Windows for your restore points. This takes a few seconds.',
  vFail: 'Could not read your restore points', vFailS: 'Windows did not answer. Nothing was changed.',
  eyeReady: 'Safety net',
  v_covered: 'You are covered', vS_covered: '{n} restore points, the newest {age}.', vS_covered_1: '1 restore point, made {age}.', vSAfter: '{n} Jylli changes since then are covered: a rollback to it would undo them.', vSAfter_1: '1 Jylli change since then is covered: a rollback to it would undo it.',
  v_none: 'No restore point yet', vS_none: 'Create one before you change anything. It takes under a minute and you can roll back to it if something goes wrong.',
  v_stale: 'Your newest restore point is {days} days old', vS_stale: 'A fresh point means a rollback loses less. Create one before your next change.',
  v_off: 'System Protection is off', vS_off: 'Windows is not keeping restore points for this drive, so nothing can be rolled back. Turn it on to start.', vS_off_policy: 'A Windows policy switches System Restore off. Turning protection on removes that flag and starts keeping restore points.',
  v_noadmin: 'Administrator rights needed', vS_noadmin: 'Windows only lets administrators read and create restore points. Relaunch Jylli Tool as administrator.',
  v_unknown: 'Could not check your restore points', vS_unknown: 'Windows would not list them just now, so nothing is shown as protected. Try again.',
  eyeCreate: 'Creating', vCreate: 'Creating a restore point', vCreateS: 'Windows is taking a snapshot. Please keep the app open.',
  step_check: 'Check protection', step_snapshot: 'Take the snapshot', step_verify: 'Confirm it exists',
  eyeBusy: 'Working', busyS: 'This takes a moment. Nothing else is changed.',
  eyeReboot: 'Restarting', vReboot: 'Windows is restarting into your restore point', vRebootS: 'Restore point #{seq} is being applied. After the restart, open Jylli Tool to see the result.',
  vRestoring: 'Starting the restore…', vDeleting: 'Deleting the restore point…', vProtecting: 'Turning System Protection on…', vUnprotecting: 'Turning System Protection off…', vCap: 'Setting the storage limit…',
  madeLead: 'Restore point #{seq} is created and confirmed in Windows.',
  ctaCreate: 'Create restore point', ctaFirst: 'Create the first restore point', ctaRefresh: 'Create a fresh restore point', ctaOn: 'Turn on System Protection', ctaRelaunch: 'Relaunch as administrator',
  // age
  age_now: 'just now', age_min: '{n} min ago', age_hour: '{n} h ago', age_day: '{n} days ago', age_day_1: 'yesterday', age_month: '{n} months ago', age_unknown: 'unknown',
  // facts
  fPoints: 'Restore points', fNewest: 'Newest', fUsed: 'Used of {cap}', fUsedAria: 'Storage {pct}% full', fRoom: 'Room for about', roomN: '{n} more', roomN_1: '1 more', fRoomNote: 'An estimate from the average size of your points', capNone: 'no limit',
  // lifeline
  lnTitle: 'Last 30 days', lnToday: 'Today', lnOlder: '+{n} older', lnEmpty: 'Nothing recorded in the last 30 days', lgJylli: 'Jylli restore point', lgWindows: 'Windows restore point', lgChange: 'Change Jylli made', lgSince: 'Undone by a rollback to the newest point', lnSince: 'Since the newest point', tickTip: '{n} changes', tickTip_1: '1 change',
  // list
  listT: 'Restore points', filterLabel: 'Filter by origin', listLabel: 'Restore points', chip_all: 'All', chip_jylli: 'Jylli', chip_windows: 'Windows', labelPh: 'Name (optional)', labelAria: 'Name for the new restore point',
  export: 'Export list', openRstrui: 'Windows System Restore', sideLabel: 'Protection settings',
  unreadT: 'Windows would not list the points', unreadS: 'Nothing is shown as protected until Windows answers. Try again.', unreadAdminS: 'Run Jylli Tool as administrator so Windows lets it read the points.',
  emptyT: 'No restore points yet', emptyS: 'Create the first one with the button above. It is the safety net for every change Jylli makes.',
  noMatchT: 'Nothing here', noMatchS: 'No restore points under “{f}”.', clearFilter: 'Show all',
  afterN: '{n} changes after', afterN_1: '1 change after', afterTip: 'Jylli changes recorded after this point. Rolling back would undo them.',
  o_manual: 'Manual', o_beforeTweak: 'Before a change', o_autoOpti: 'Auto-Optimize', o_firstRun: 'First launch', o_debloat: 'Debloat', o_diagnostics: 'Diagnostics', o_scheduled: 'Scheduled', o_jylli: 'Jylli Tool',
  o_installer: 'Installer', o_driver: 'Driver', o_windowsUpdate: 'Windows Update', o_restoreOp: 'Restore operation', o_windows: 'Windows',
  n_manual: 'Manual restore point', n_manual_l: '{arg}', n_beforeTweak: 'Before: {arg}', n_autoOpti: 'Before Auto-Optimize', n_firstRun: 'First launch', n_debloat: 'Before removing apps', n_diagnostics: 'Before a diagnostics repair', n_scheduled: 'Scheduled restore point', n_jylli: '{arg}', n_restoreOp: 'Made by Windows before a restore', n_unnamed: 'Restore point',
  // findings
  openProtection: 'Open System Protection', openHistory: 'Open History',
  fT_none: 'No restore point', fS_none: 'Create one before the next change.',
  fT_unprotected: '{n} older changes have no restore point behind them', fT_unprotected_1: '1 older change has no restore point behind it', fS_unprotected: 'They were made before your oldest restore point, so only the change journal can undo them. Open History to undo them one by one.', fS_unprotected_1: 'It was made before your oldest restore point, so only the change journal can undo it. Open History to undo it.',
  fT_stale: 'Your newest point is {days} days old', fS_stale: 'A fresh point means a rollback loses less.',
  fT_policy: 'A policy disables System Restore', fS_policy: 'Turning protection on removes that flag.',
  fT_vss: 'Volume Shadow Copy is disabled', fS_vss: 'Windows needs it for snapshots. Turning protection on sets it to manual start.',
  fT_storageHigh: 'Restore point storage is {pct}% full', fS_storageHigh: 'Windows will start deleting the oldest points. Raise the limit or delete points you do not need.',
  fT_capSmall: 'The storage limit is very small', fS_capSmall: 'Under 1 GB holds hardly one restore point. Pick a larger limit.',
  fT_diskLow: 'Low free disk space', fS_diskLow: 'A restore needs room to work. Free some space before you restore.',
  // protection / schedule / know
  protT: 'System Protection', protOn: 'On', protOff: 'Off', protUnknown: 'Unknown', protS: 'Lets Windows keep restore points of drive {drive}.',
  protPolicy: 'A Windows policy switches System Restore off. Turning protection on removes that flag.', protVss: 'The Volume Shadow Copy service is disabled. Turning protection on sets it to manual start.',
  capT: 'Storage limit', capS: 'The most disk space restore points may use. When it is full, Windows deletes the oldest points.', capNoneS: 'No limit is set: Windows may use all free space on the drive. Pick a limit to keep room for your files.',
  schT: 'Automatic restore points', schS: 'Create a point on a schedule, so a recent one always exists.', sch_off: 'Off', sch_day: 'Daily', sch_days3: 'Every 3 days', sch_week: 'Weekly',
  schLast: 'Last automatic: {when}', schNever: 'No automatic point yet', schNext: 'next {when}', schDue: 'due now', schRules: 'Skipped while a game runs or when on battery.',
  knowT: 'Good to know', know1T: 'What is protected', know1B: 'System files, the registry, drivers and installed programs. Your documents, photos and games are not touched.',
  know2T: 'Disk space', know2B: 'Restore points use the storage limit above. Windows removes the oldest ones when it is full.',
  know3T: 'Restoring', know3B: 'A restore restarts the PC and can take 30 minutes or more. Never turn off or restart the PC while it runs. Save your work first; open a point to see what it would undo.',
  // banner
  bnPendingT: 'Waiting for the restart into point #{seq}', bnPendingS: 'Requested {when}. The result appears here after Windows restarts.',
  rc_succeededT: 'Restore to point #{seq} finished', rc_succeededS: '{n} recorded Jylli changes were rolled back and marked as undone.', rc_succeededS_1: '1 recorded Jylli change was rolled back and marked as undone.',
  rc_failedT: 'Restore to point #{seq} failed', rc_failedS: 'Windows reports that the restore failed. Nothing was marked as undone.',
  rc_interruptedT: 'Restore to point #{seq} was interrupted', rc_interruptedS: 'Windows reports that it was interrupted (for example by a restart while it ran). Nothing was marked as undone. Windows normally puts the PC back as it was; check that your PC works as before.',
  rc_cancelledT: 'The restore to point #{seq} never started', rc_cancelledS: 'The PC did not restart after the request. Nothing was changed.',
  rc_unknownT: 'Could not confirm the restore to point #{seq}', rc_unknownS: 'Windows did not say how it went. Nothing was marked as undone; check the list of points.',
  // sheet
  shWhat: 'What rolling back would do', shChanges: 'Jylli changes made after it ({n})', shChanges_1: 'Jylli changes made after it (1)', shNoChanges: 'None recorded.', shMore: '+{n} more',
  shPrograms: 'Programs installed after it (by install date)', shNoPrograms: 'No later installs found.', shSame: '{n} installed the same day (cannot tell which came first)', shSame_1: '1 installed the same day (cannot tell which came first)',
  shFacts: 'Always true for a restore', shF1: 'Your documents, photos and games are not touched.', shF2: 'Registry, drivers, system files and programs return to how they were at that point.', shF3: 'The PC restarts and the restore runs before Windows starts. It can take 30 minutes or more: do not turn off or restart the PC while it runs.',
  shReady: 'Before you restore', chkAdmin: 'Running as administrator', chkAdminBad: 'Not running as administrator', chkPower: 'Power is not a problem', chkPowerBad: 'Running on battery. Plug in before you restore.', chkDisk: 'Enough free disk space', chkDiskBad: 'Low free disk space. A restore may fail.',
  shAck: 'I have saved my work and understand the PC will restart.', shDelete: 'Delete point', shRestore: 'Restart and restore',
  // confirms + toasts
  delT: 'Delete restore point #{seq}?', delB: 'This removes the point for good. You will not be able to roll back to it.', delOk: 'Delete point',
  offT: 'Turn System Protection off?', offB: 'Windows deletes every restore point on this drive and stops creating new ones. You will not be able to roll anything back.', offOk: 'Turn off',
  made: 'Restore point #{seq} created', makeFailed: 'The restore point was not created.', previewFailed: 'Could not read that restore point. The list was refreshed.',
  restoreFallback: 'Windows could not start the restore from here, so System Restore was opened for you.', restoreFailed: 'The restore did not start.',
  deleted: 'Restore point #{seq} deleted', deleteFailed: 'The restore point was not deleted.', protDoneOn: 'System Protection is on', protDoneOff: 'System Protection is off', protFailed: 'Could not change System Protection.',
  capDone: 'Storage limit set to {pct}%', capFailed: 'Could not set the storage limit.', schSaved: 'Saved', schFailed: 'Could not save the schedule',
  exportEmpty: 'There are no restore points to export.', exported: '{n} restore points exported', openFailed: 'Could not open that Windows tool.',
  r_not_admin: 'Run Jylli Tool as administrator.', r_not_confirmed: 'Windows did not confirm the change.', r_failed: 'Something went wrong.', r_busy: 'Another restore task is running.', r_invalid: 'Invalid request.',
  r_not_found: 'That restore point no longer exists.', r_delete_failed: 'Windows refused to delete it.', r_still_there: 'Windows still lists it.', r_error: 'Something went wrong.', r_restore_failed: 'Something went wrong.',
}

// Singular forms (used when the count is 1).
Object.assign(LANG.en.restore2, {
  age_month_1: "1 month ago",
  exported_1: "1 restore point exported",
})
