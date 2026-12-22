'use strict'
// Gaming > Replay strings added with the session actions, the chart legend and the comparison (group replay2). Older replay strings stay in en.js.
LANG.en.replay2 = {
  unknownGame: 'Unknown game', hours: '{n} h', minutes: '{n} min',
  openFolder: 'Open folder', folderFail: 'Could not open the recordings folder', openGames: 'Open Games',
  export: 'Export', exported: 'Recording saved', exportFail: 'Could not save the recording',
  delete: 'Delete', deleteT: 'Delete this recording?', deleteB: '{game}, {when}. This cannot be undone.', deleted: 'Recording deleted', deleteFail: 'Could not delete the recording',
  legend: 'Chart lines', leftAxis: 'left axis',
  cmpTitle: 'Compared with your previous {game} session', cmpWhen: 'Recorded {when}', cmpNone: 'Record this game once more to compare sessions.',
  cmpUp: '+{diff} FPS (+{pct} %), was {before}', cmpDown: '−{diff} FPS (−{pct} %), was {before}', cmpSame: 'About the same, was {before} FPS',
  cmpCaveat: 'Maps, servers and settings change frame rate too, so one pair of sessions is a hint, not proof.',
  delayLabel: 'PC delay, without mouse and monitor', delayBadge: 'PC delay {ms} ms',
  delayUp: '+{diff} ms (+{pct} %), was {before} ms', delayDown: '−{diff} ms (−{pct} %), was {before} ms', delaySame: 'About the same, was {before} ms',
  slowT: '{name} got slower', slow_low1: 'Slowest frames (1 % lows) {before} → {after} FPS (−{pct} %)', slow_avg: 'Average {before} → {after} FPS (−{pct} %)', slow_display: 'PC delay {before} → {after} ms (+{pct} %)',
  slowSince: '{b} sessions before and {a} since {date}.', slowOne: 'Only one thing changed: {what}.', slowMany: 'Several things changed, so the cause is not known: {what}.', slowUnknown: 'What changed could not be read.', slowAdvise: 'Jylli changes nothing by itself.',
  k_driver: 'graphics driver', k_build: 'Windows build', k_gameVersion: 'game version', k_res: 'screen resolution', k_hz: 'refresh rate', k_tweaks: 'applied tweaks',
}
Object.assign(LANG.en.replay2, { cmpChanged: 'Changed in between: {what}.', cmpUnchanged: 'Driver, Windows, game version, screen and tweaks were the same.' })
Object.assign(LANG.en.replay2, {"chAdded": "added: {list}", "chRemoved": "undone: {list}", "k_changes": "settings changed in Jylli", "fastT": "{name} got faster", "fast_low1": "Slowest frames (1 % lows) {before} → {after} FPS (+{pct} %)", "fast_avg": "Average {before} → {after} FPS (+{pct} %)", "fast_display": "PC delay {before} → {after} ms (−{pct} %)", "fastNote": "These are different play sessions, not a controlled test."})
