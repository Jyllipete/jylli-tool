'use strict'
// Scheduler tab "Rhythm" (group sched2). Key families: s_ / sh_ / sd_ / pv_<step>, lane_, g_, why_, w_ / nw_ / c_, dow / dowL<0-6>, v_<verdict>,
// st_ (status or starter), last_, nx_, cd_ / age_, fT_ / fS_ / fa_<finding>, h_ / hStep, k_ / o_ / oh_, r_<error>, t<toast>; _1 is the singular.
;(function () {
  if (typeof LANG === 'undefined') return
  LANG.en.sched2 = {
    title: 'Scheduler', loading: 'Reading your scheduled tasks', failEyebrow: 'Not read', failT: 'Could not read your scheduled tasks', failS: 'Windows did not answer. Nothing was changed.', retry: 'Try again', rescan: 'Refresh',
    footNote: 'Windows runs these itself, even when Jylli Tool is closed. Each run writes a short record that this page reads.',

    v_none: 'Nothing scheduled yet', v_healthy: '{n} routines, all healthy', v_healthy_1: '1 routine, healthy', v_attention: '{n} routines need attention', v_attention_1: '1 routine needs attention', v_paused: 'All routines are paused',
    noneT: 'Put upkeep on autopilot', noneS: 'Choose what runs and when. Pick a starting point, or build your own.',
    runningBig: 'Running', dueNow: 'Due now', untilNext: 'until {name} · {day} {time}', atStartupBig: 'At startup', atLogonBig: 'At sign-in', nothingBig: 'Nothing due', nothingS: 'Resume a routine to see its next run.',
    stActive: 'Active', stPaused: 'Paused', stFreed: 'Freed in 30 days', stRuns: 'Successful runs, 30 days',

    cd_s: '{s} s', cd_ms: '{m} min {s} s', cd_m: '{m} min', cd_hm: '{h} h {m} min', cd_dh: '{d} d {h} h', took_under: 'under a second',
    age_now: 'just now', age_min: '{n} min ago', age_hour: '{n} h ago', age_day: '{n} days ago', age_day_1: '1 day ago',

    dow0: 'Sun', dow1: 'Mon', dow2: 'Tue', dow3: 'Wed', dow4: 'Thu', dow5: 'Fri', dow6: 'Sat',
    dowL0: 'Sunday', dowL1: 'Monday', dowL2: 'Tuesday', dowL3: 'Wednesday', dowL4: 'Thursday', dowL5: 'Friday', dowL6: 'Saturday', days_all: 'Every day',

    wkTitle: 'The week ahead', wkHint: 'Select a run to find its routine', wkEmpty: 'Nothing runs at a set time this week', wkToday: 'Today', wkTomorrow: 'Tomorrow', wkNow: 'Now',
    wkMark: '{name}, {day} at {time}', wkBand: '{name}, {n} runs that day', wkBand_1: '{name}, 1 run that day', wkStartup: 'At startup', wkLogon: 'At sign-in',
    wkRestore: 'Restore point', wkRestoreMark: 'Automatic restore point, {day} at {time}', wkRestoreEvery: 'every {n} days', wkRestoreEvery_1: 'every day', wkRestoreNote: 'Set on the Restore tab. It runs while Jylli Tool is open.',

    w_startup: 'At every startup', w_startupD: '{n} min after startup', w_logon: 'At every sign-in', w_logonD: '{n} min after sign-in', w_hourly: 'Every {n} hours', w_hourly_1: 'Every hour',
    w_daily: 'Every day at {time}', w_weekly: '{days} at {time}', w_weekly2: 'Every 2 weeks: {days} at {time}', w_weekly4: 'Every 4 weeks: {days} at {time}', w_other: 'Custom schedule',
    c_catch: 'catches up if missed', c_wake: 'wakes the PC', c_game: 'skips during games', c_ac: 'mains power only',
    nw_startup: 'at startup', nw_logon: 'at sign-in', nw_hourly: 'every {n} h', nw_hourly_1: 'hourly', nw_daily: 'daily', nw_weekly: 'weekly', nameFmt: '{what}, {when}', nameMore: '{first} + {n} more', nameUnknown: 'Older task',

    's_clean-temp': 'Temporary files', 's_clean-errorlogs': 'Crash dumps and error reports', 's_clean-deliveryopt': 'Update sharing cache', 's_clean-nvidia': 'NVIDIA shader cache', 's_clean-amd-shader': 'AMD shader cache', 's_clean-downloads': 'Old downloads', 's_optimize-drive': 'Optimise the system drive', 's_free-ram': 'Free standby memory', 's_flush-dns': 'Flush DNS cache',
    'sh_clean-temp': 'Temp files', 'sh_clean-errorlogs': 'Crash dumps', 'sh_clean-deliveryopt': 'Update cache', 'sh_clean-nvidia': 'NVIDIA shaders', 'sh_clean-amd-shader': 'AMD shaders', 'sh_clean-downloads': 'Old downloads', 'sh_optimize-drive': 'Drive tune', 'sh_free-ram': 'Free memory', 'sh_flush-dns': 'DNS',
    'sd_clean-temp': 'Your temp folder and Windows’ own. Files from the last 24 hours stay.', 'sd_clean-errorlogs': 'Memory dumps and queued Windows error reports.', 'sd_clean-deliveryopt': 'Update files Windows keeps to share with other PCs.', 'sd_clean-nvidia': 'Games rebuild it, with some stutter the first time.', 'sd_clean-amd-shader': 'Games rebuild it, with some stutter the first time.', 'sd_clean-downloads': 'Files in Downloads untouched for 30 days. Deleted for good.', 'sd_optimize-drive': 'Retrim for an SSD, defragment for a hard disk.', 'sd_free-ram': 'Empties cached memory. Windows fills it again as you work.', 'sd_flush-dns': 'Clears remembered addresses so sites are looked up fresh.',
    'pv_optimize-drive': 'Runs Windows’ own optimisation on {drive}. Windows picks retrim (SSD) or defragment (hard disk).', 'pv_free-ram': 'Empties the standby memory list. No files are touched.', 'pv_flush-dns': 'Runs ipconfig /flushdns. No files are touched.',
    g_clean: 'Clean', g_speed: 'Speed', g_network: 'Network', lane_safe: 'Safe', lane_cost: 'Has a cost', lane_permanent: 'Permanent',
    why_nvidia: 'Needs an NVIDIA graphics card.', why_amd: 'Needs an AMD graphics card.', why_profile: 'Your user folder could not be found.',

    listT: 'Routines', listN: '{n} on this PC', newBtn: 'New routine', emptyT: 'No routines yet', emptyS: 'A routine is one Windows task that runs your chosen steps on a schedule.',
    selectRow: 'Select {name}', selectAll: 'Select all', selected: '{n} selected', bulkLabel: 'Selected routines', pause: 'Pause', resume: 'Resume', del: 'Delete', clear: 'Clear',
    st_ready: 'Ready', st_running: 'Running', st_paused: 'Paused', st_failed: 'Failed', legacyTag: 'Older task', upgrade: 'Upgrade',
    runNow: 'Run now', running: 'Running', edit: 'Edit', editName: 'Edit {name}', more: 'More', moreName: 'More actions for {name}', dup: 'Duplicate', hist: 'History', copyOf: '{name} copy', swPause: 'Pause {name}', swResume: 'Resume {name}',
    nx_paused: 'Paused', nx_startup: 'Next startup', nx_logon: 'Next sign-in', nx_none: 'Not due', noRecords: 'No run records',
    barsAria: 'Last {n} runs: {ok} succeeded, {bad} failed, {skip} skipped', barsAria_1: 'Last run: {ok} succeeded, {bad} failed, {skip} skipped',
    last_running: 'Running now', last_never: 'Not run yet', last_ok: 'Ran {ago} · {freed} freed', last_okPlain: 'Ran {ago}', last_game: 'Skipped {ago}: a game was running', last_skipped: 'Skipped {ago}', last_failed: 'Failed {ago}', last_failedCode: 'Failed {ago} ({code})', last_refused: 'Not started {ago}: conditions were not met', last_stopped: 'Stopped {ago} before it finished',

    awayT: 'While you were away', awayRuns: '{n} runs', awayRuns_1: '1 run', awayFreed: '{freed} freed', awayFailed: '{n} failed', awayGame: '{n} skipped for a game', awaySkipped: '{n} skipped', awayAck: 'Mark as seen',
    adminT: 'Changes need administrator rights', adminB: 'You can look, but Windows will refuse changes to these tasks.', relaunch: 'Restart as administrator',

    fT_failing: '{name} failed on its last run', fS_failing: 'Windows reported {code}. The history shows which step failed.', fa_history: 'Show history',
    fT_missed: '{name} missed {n} runs', fT_missed_1: '{name} missed a run', fS_missed: 'The PC was off or asleep at the set time. It can wake the PC to run on time.', fa_wake: 'Wake the PC for it',
    fT_legacy: '{n} tasks from the old Scheduler', fT_legacy_1: '1 task from the old Scheduler', fS_legacy: 'They have no age limits, no game check and no run history. Upgrading keeps the schedule and adds all three.', fa_upgrade: 'Upgrade',
    fT_shaderOften: 'Shader cache is cleared too often', fS_shaderOften: '{name} clears it more than once in {days} days. Games rebuild it each time, which can cause stutter.', fa_weekly: 'Make it weekly',
    fT_ramOften: 'Memory is freed very often', fS_ramOften: '{name} runs more often than every {hours} hours. Windows refills the cache anyway, so this mostly costs speed.', fa_daily: 'Make it daily',
    fT_duplicate: '{step} runs in {n} routines', fS_duplicate: 'They run on the same kind of schedule, so one is usually enough.', fa_show: 'Show',
    fT_windowsDefrag: 'Windows already optimises your drives', fS_windowsDefrag: 'Its own scheduled optimisation is on, so {name} repeats that work.', fa_pause: 'Pause routine', dismiss: 'Dismiss',

    cmpNew: 'New routine', cmpEdit: 'Edit routine', cmpDup: 'Duplicate routine', cmpSub: 'Windows runs it on its own, even when Jylli Tool is closed.', starters: 'Start from',
    st_tuneup: 'Weekly tune-up', st_tuneup_d: 'Clear temp files, crash dumps and the update cache, then flush DNS.', st_signin: 'Fresh sign-in', st_signin_d: 'A tidy temp folder and fresh DNS shortly after you sign in.', 'st_shaders-nvidia': 'Shader refresh', 'st_shaders-nvidia_d': 'Clear the NVIDIA shader cache every four weeks.', 'st_shaders-amd': 'Shader refresh', 'st_shaders-amd_d': 'Clear the AMD shader cache every four weeks.', st_custom: 'Build your own', st_custom_d: 'Choose the steps, the time and the conditions.',
    whatH: 'What should run', whenH: 'When', condH: 'Conditions', k_startup: 'Startup', k_logon: 'Sign-in', k_hourly: 'Hours', k_daily: 'Daily', k_weekly: 'Weekly',
    delayL: 'Wait first', delay0: 'No wait', minN: '{n} min', hoursL: 'Repeat every', hourN: '{n} h', timeL: 'Time', daysL: 'Days', everyL: 'Repeat', every1: 'Every week', every2: '2 weeks', every4: '4 weeks',
    o_skipGame: 'Skip while a game runs', oh_skipGame: 'Checked when the task starts. The run is recorded as skipped.', o_acOnly: 'Only on mains power', oh_acOnly: 'On a laptop it does not start on battery.', o_catchUp: 'Run later if missed', oh_catchUp: 'Runs as soon as possible after a missed time.', o_wake: 'Wake the PC to run', oh_wake: 'Wakes a sleeping PC at the set time.',
    nameL: 'Name (optional)', namePh: 'For example: Sunday cleanup',
    pvT: 'What will happen', pvPick: 'Choose at least one step to see what the routine will do.', pvRuns: 'Next runs', pvEvent: 'Runs each time this happens.', pvNoRuns: 'Set a day and time to see the next runs.', pvTouches: 'What it touches',
    pvAge: 'Only files older than {n} hours', pvAgeDays: 'Only files untouched for {n} days', pvAll: 'All files in these places', pvKeep: 'documents and photos are kept', pvMissing: 'not on this PC yet', pvMore: '{n} more places', pvGames: 'Skips when one of {n} known games is running.', pvGames_1: 'Skips when the known game is running.',
    ackL: 'I understand that files deleted from Downloads cannot be recovered.', create: 'Create routine', save: 'Save changes', saving: 'Saving and checking', cancel: 'Cancel', close: 'Close',

    histT: 'Run history', histEmpty: 'No runs recorded yet', histEmptyS: 'A record appears here after the next run.', histLegacy: 'Tasks from the old Scheduler do not record their runs. Upgrade this one to see them.', hTotal: '{n} runs · {freed} freed', hTotal_1: '1 run · {freed} freed', hCode: 'Windows result code: {code}',
    h_ok: 'Succeeded', h_failed: 'Failed', h_skipped: 'Skipped', hSkippedGame: 'Skipped: a game was running',
    hStepOk: 'Done', hStepFail: 'Failed', hStepPurge: 'Windows refused to empty the memory list', hStepApp: 'Skipped: the app was open', hStepMem: '{mb} MB of cached memory freed', hStepFreed: '{freed} freed from {n} files', hStepFreed_1: '{freed} freed from 1 file', hStepNew: '{n} newer files kept', hStepNew_1: '1 newer file kept', hStepPersonal: '{n} documents or photos kept', hStepPersonal_1: '1 document or photo kept', hStepInUse: '{n} in use', hStepInUse_1: '1 in use',

    delT: 'Delete {name}?', delTn: 'Delete {n} routines?', delB: 'Windows will stop running it. Records of past runs stay.', delBn: 'Windows will stop running them. Records of past runs stay.', delOk: 'Delete',
    tCreated: '{name} is scheduled', tSaved: 'Changes saved', tPaused: '{n} routines paused', tPaused_1: '{name} paused', tResumed: '{n} routines resumed', tResumed_1: '{name} resumed', tRemoved: '{n} routines deleted', tRemoved_1: '{name} deleted', tUpgraded: 'Upgraded. The old task was removed.',
    tStarted: 'Started {name}', tDone: '{name} finished: {freed} freed', tDonePlain: '{name} finished', tDoneFail: '{name} failed', tDoneGame: '{name} was skipped: a game is running', tDoneSkip: '{name} was skipped', tDoneNoRecord: '{name} ran, but wrote no record', tTimeout: '{name} is still running. Check back later.',

    r_no_steps: 'Choose at least one step.', r_no_days: 'Choose at least one day.', r_bad_time: 'Enter a time.', r_ack: 'Confirm the permanent deletion to continue.', r_no_kind: 'Choose when it runs.',
    r_premium_required: 'The Scheduler is a Premium feature.', r_busy: 'Another change is still being saved.', r_invalid: 'That request was not valid.', r_not_found: 'The task no longer exists.', r_legacy: 'Upgrade this task before editing it.', r_running: 'It is running right now. Try again when it has finished.',
    r_not_admin: 'Windows refused: administrator rights are needed.', r_register_failed: 'Windows could not save the task.', r_not_confirmed: 'Windows did not confirm the change. The list shows the real state.', r_unsafe_folder: 'The record folder is a link, so nothing was saved.', r_too_long: 'This routine is too large for one task. Remove a step.', r_start_failed: 'Windows could not start the task.', r_old_remains: 'The new routine was saved, but the old task could not be removed.', r_not_upgradable: 'This task cannot be upgraded. Delete it and make a new routine.', r_unread: 'Windows did not answer.', r_failed: 'That did not work.',
  }
})()

// Singular forms (used when the count is 1).
Object.assign(LANG.en.sched2, {
  pvAge_1: "Only files older than 1 hour",
  pvAgeDays_1: "Only files untouched for 1 day",
  pvMore_1: "1 more place",
  delTn_1: "Delete 1 routine?",
})
