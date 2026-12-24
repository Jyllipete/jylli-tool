'use strict'
// System > Processes strings (group proc2). Families: view_ bn_ bnS_ v_ vS_ prot_ ok_ okS_ part_ fail_ why_. `_1` = singular.
LANG.en.proc2 = {
  view_programs: 'Programs', view_all: 'All processes', filter: 'Search by name or PID', refresh: 'Refresh', pause: 'Pause updates', unpause: 'Resume updates', retry: 'Try again',
  tableCaption: 'Running programs with CPU and memory use. The column headers sort the list.', colProgram: 'Program', colProcess: 'Process', colRam: 'Memory', colState: 'State', colActions: 'Actions',
  countPrograms: '{n} programs', countProcesses: '{n} processes', countFiltered: '{n} of {total} shown', showAll: 'Show all {n}', showLess: 'Show fewer',

  eyeScan: 'Reading this PC', eyeFail: 'Not read', eyeLive: 'Live', eyeGame: 'A game is running: reading less often', eyePaused: 'Updates paused',
  vScan: 'Looking at what is running', vScanS: 'Reading every process once. Nothing is changed.',
  vFail: 'Could not read the running programs', vFailS: 'Windows did not answer. Nothing was changed.',
  v_calm: 'Nothing is straining this PC', vS_calm: 'End a program that is stuck, or freeze one that gets in the way of a game. Frozen programs wake up on their own afterwards.',
  v_cpu: '{name} is using {pct}% of the CPU', vS_cpu: 'The processor is close to full. Freeze the program to pause it, or end it if it is stuck.',
  v_ram: 'Memory is {pct}% full', vS_ram: '{name} holds the most, {mem}. Freezing does not free memory; closing the program does.',
  v_frozen: '{n} programs are frozen', v_frozen_1: '{name} is frozen', vS_frozen: 'Frozen programs use no CPU. They resume when your game closes, when Jylli Tool quits, or when you press Resume.',
  factProcs: '{n} processes',

  railT: 'Busy right now', railS: 'Freeze pauses a program without closing it. Leave anything you don\'t recognise.', railNone: 'Nothing you can freeze is using {pct}% of the CPU or more.',
  liveFrozen: 'Frozen: {names}', liveNoneFrozen: 'No programs are frozen.',

  freeze: 'Freeze', resume: 'Resume', end: 'Close', protected: 'Protected', close: 'Close', cancel: 'Cancel', running: 'Running', resumeAll: 'Resume all',
  freezeA: 'Freeze {name}', freezeLockedA: 'Freeze {name} (Premium)', resumeA: 'Resume {name}', endA: 'Close {name}', detailsA: 'Details about {name}',
  tagFrozen: 'Frozen', tagSuspended: 'Suspended', tagSuspendedTip: 'Paused by Windows or another tool, not by Jylli Tool', nProcesses: '{n} processes', processList: 'Processes of this program', moreProcesses: '{n} more processes are not listed.',
  prot_system: 'A Windows process. Ending or freezing it can hang the desktop, the sound or the whole PC.',
  prot_security: 'Part of Windows security. Jylli Tool never ends or freezes it.',
  prot_anticheat: 'Anti-cheat software. Ending or freezing it can close your game or flag your account.',
  prot_self: 'Part of Jylli Tool.',
  aboutApp: '{role} by {vendor}.', aboutUnknown: 'Jylli Tool does not know this program. Search its name before you end it.',

  killT: 'Close {name}?', killS: '{n} parts of the program close at once. Anything you have not saved is lost.', killS_1: 'The program closes at once. Anything you have not saved is lost.',
  killKept: '{n} protected processes are left running.', killKept_1: '1 protected process is left running.', killUnknown: 'Jylli Tool does not know this program. End it only if you know what it is.', killGo: 'End now',

  ok_kill: '{name} ended', okS_kill: 'Windows confirmed it closed.', ok_freeze: '{name} frozen', okS_freeze: 'It resumes when your game closes or when Jylli Tool quits.',
  ok_thaw: '{n} processes resumed', ok_thaw_1: 'Process resumed', okS_thaw: 'Running normally again.', nothingFrozen: 'Nothing was frozen',
  part_kill: 'Ended {n} of {total} processes', part_freeze: 'Froze {n} of {total} processes', part_thaw: 'Resumed {n} of {total} processes',
  fail_kill: 'Could not end {name}', fail_freeze: 'Could not freeze {name}', fail_thaw: 'Could not resume',
  why_protected: 'It is protected, so Jylli Tool left it alone.', why_denied: 'Windows refused. The program may need higher rights, or protects itself.', why_gone: 'It had already closed.',
  why_mismatch: 'The program changed since the list was read, so it was left alone. Try again.', why_left: 'Windows accepted the request but it is still running.',
  why_failed: 'Windows did not answer in time.', why_invalid: 'There was nothing it could act on.', why_noSave: 'Jylli Tool could not record the change, so nothing was frozen.',
  premiumT: 'Freezing is a Premium feature', premiumS: 'Ending programs and resuming frozen ones stay free.',

  bn_stale: 'Could not refresh', bnS_stale: 'The list shows the last successful reading.',
  bn_frozen: '{n} processes are frozen', bn_frozen_1: '1 process is frozen', bnS_frozen: 'They resume when your game closes or when Jylli Tool quits.',
  bn_admin: 'Not running as administrator', bnS_admin: 'Windows may refuse to end or freeze some programs.',
  bn_cpu: 'CPU use could not be read', bnS_cpu: 'The Windows performance counters did not answer. Memory and actions still work.',
}

// Singular forms (used when the count is 1).
Object.assign(LANG.en.proc2, {
  countPrograms_1: "1 program",
  countProcesses_1: "1 process",
  factProcs_1: "1 process",
  nProcesses_1: "1 process",
  moreProcesses_1: "1 more process is not listed.",
})
