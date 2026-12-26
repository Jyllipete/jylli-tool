'use strict'
// System > History strings (group hist2). Families: via_ src_ st_ fid_ did_ uf_ (why an undo failed) c_ (names of changes that are not tweaks). `_1` = singular.
LANG.en.hist2 = {
  search: 'Search changes, keys or names', viaLabel: 'Made by', viaAll: 'Everything', chipsLabel: 'Filter by area', chipAll: 'All',
  via_manual: 'Switched by you', via_stage: 'Staged and applied', 'via_auto-opti': 'Auto-Optimize', via_spw: 'Smart Profile Wizard', via_ai: 'AI recommendation',
  'via_game-watcher': 'Game profile', via_scheduler: 'Scheduler', 'via_safety-revert': 'Safety revert', via_undo: 'Undo',
  src_tweaks: 'Tweaks', src_startup: 'Startup', src_apps: 'Apps', src_debloat: 'Debloat', src_games: 'Games', src_hardware: 'Hardware', src_fivem: 'FiveM', src_repairs: 'Repairs', src_auto: 'Auto-Optimize', src_look: 'Personalize',

  eyeLoad: 'Reading the journal', vLoad: 'Looking up every change', eyeFail: 'Not read', vFail: 'Could not read the change journal', vFailS: 'Nothing was changed. Your changes are still recorded on this PC.', retry: 'Try again',
  eyeNone: 'No changes yet', vNone: 'Nothing recorded yet', vNoneS: 'Changes you make from now on appear here with the real value before and after, ready to undo.',
  eyeLast: 'Last change {ago}', vCount: '{n} changes recorded', vCount_1: '1 change recorded',
  lead: 'Every change Jylli Tool made, with the value before and after. Undo writes the earlier values back. The journal keeps 90 days.',
  factToday: '{n} in the last 24 hours', factUndoable: '{n} can be undone', factUndone: '{n} undone',
  ago_now: 'just now', ago_m: '{n} min ago', ago_h: '{n} h ago', ago_d: '{n} days ago', ago_d_1: 'yesterday',

  exportCsv: 'Export CSV', exportJson: 'Export JSON', exportOk: 'History saved', exportOkS: '{n} entries written to {file}', exportFail: 'Could not export', exportFailS: 'The file could not be written. Try another folder.',

  did_apply: 'Applied', did_restore: 'Restored', did_undo: 'Undo record',
  st_undone: 'Undone', st_rolled: 'Rolled back by a restore point', st_left: 'Left as you set it', st_restored: 'Restore', st_marker: 'Undo',
  fid_exact: 'Exact undo', fid_part: '{n} items go to Windows defaults', fid_part_1: '1 item goes to Windows defaults', fid_partTip: 'Part of this change could not be followed exactly, so undoing it uses the tweak\'s own Restore for those parts.',
  fid_none: 'Cannot be undone', fid_noneTip: 'No earlier value was recorded for this change, so there is nothing to write back.',
  colItem: 'Setting', colKey: 'Registry key', colBefore: 'Before', colAfter: 'After', notSet: 'not set', notTracked: 'not tracked', savedCopy: 'original saved, restored on undo',
  diffLabel: 'Values changed by {name}', diffMore: '{n} more values are not shown. Export the history to see them all.', diffNone: 'No values were recorded.', diffMarker: 'This line records that an earlier change was undone.',

  undo: 'Undo', undoing: 'Undoing', reapply: 'Apply again', undoA: 'Undo {name}', reapplyA: 'Apply {name} again',
  nChanges: '{n} changes', nChanges_1: '1 change', undoBatch: 'Undo these {n}', undoBatchA: 'Undo {n} changes made together at {time}',
  sessionAt: 'Session started {time}', undoSession: 'Undo all {n} from this session', showMore: 'Show {n} more ({left} left)',
  partialT: 'Undo with Windows defaults?', partialB: 'Not every value of {name} was recorded. Those parts go back to the Windows default, which may differ from what you had.',

  undoneN: '{n} changes undone', undoneN_1: 'Change undone', undoneS: 'The earlier values were written back.', undoneFallback: 'Part of it was restored to Windows defaults.',
  undoFailed: 'Could not undo', uf_noAnswer: 'Jylli Tool got no answer. Nothing is marked as undone.', uf_nothing: 'There is nothing left here to undo.',
  uf_at: 'Stopped at: {what}. That value could not be written back.', uf_error: 'Windows reported: {what}', uf_other: 'The earlier values could not be written back. {what}',
  uf_partial: '{n} changes before it were undone.', uf_partial_1: '1 change before it was undone.',

  olderT: 'Older tweak log', olderS: 'The simple list of switches you applied or restored, kept for reference.', olderEmpty: 'The older log is empty.', olderFail: 'The older log could not be read.',
  nEntries: '{n} lines', nEntries_1: '1 line', olderPath: 'Stored in {path}', diffBtn: 'Values', diffA: 'Registry values of {name}',
  olderClear: 'Clear older log', olderClearT: 'Clear the older log?', olderClearB: 'Only this simple list is emptied. The change journal above, with its Undo, is not touched.', olderCleared: 'Older log cleared', olderClearFail: 'Could not clear the log',

  unknownChange: 'Unnamed change', c_shell: 'Right-click menu entry', c_pulseMouse: 'Pointer precision turned off', c_power_plan: 'Active power plan', c_power_timeout: 'Screen and sleep timeout', 'c_power_plan-tidy': 'Power plans tidied up', c_power_wake: 'Wake permissions', c_power_mode: 'Windows power mode',
  c_look: 'Desktop look', c_display: 'Display refresh rate', c_gpuLimit: 'GPU power limit', c_gpuCard: 'Graphics card for a game', c_gpuDriver: 'NVIDIA driver setting', c_gpuHags: 'Hardware GPU scheduling', c_priority: 'CPU priority for {name}', c_kbd: 'Keyboard repeat',
  'c_diag_enable-trim': 'Repair: TRIM turned on', 'c_diag_enable-firewall': 'Repair: firewall turned on', 'c_diag_enable-wu': 'Repair: Windows Update turned on', 'c_diag_launcher-priority': 'Repair: launcher priority', 'c_diag_restore-pagefile': 'Repair: page file managed by Windows', c_diag_memdiag: 'Repair: memory test scheduled', 'c_diag_dism-sfc': 'Repair: Windows system files', c_diag_restart: 'Restart', c_diag_runtimes: 'Repair: runtimes installed',
}

// Singular forms (used when the count is 1).
Object.assign(LANG.en.hist2, {
  exportOkS_1: "1 entry written to {file}",
  diffMore_1: "1 more value is not shown. Export the history to see it.",
})
