'use strict'
// Settings tab (js/settings). Rows reuse the older `ui` strings; this group holds what is new.
// Key families: sec_/sub_<section>, themeDesc_<theme>, up_/upT_/upS_<update status>, su_<startup state>, b_<storage bucket>,
// importErr_<reason>, rej_<reason>, age_*. A key ending _1 is the singular.
LANG.en.settings2 = {
  searchPh: 'Search settings', searchCount: '{n} matches', searchCount_1: '1 match', searchNone: 'Nothing matches “{q}”', searchNoneSub: 'Try a shorter word, or the name of the feature.', searchClear: 'Clear search',
  statusLabel: 'Status at a glance', navLabel: 'Settings sections', sheetLabel: 'Review changes',

  sec_general: 'General', sec_appearance: 'Appearance', sec_sound: 'Sound & guidance', sec_gaming: 'While gaming', sec_sensors: 'Sensors', sec_discord: 'Discord status', sec_account: 'Account', sec_privacy: 'Privacy & data', sec_about: 'Updates & about',
  sub_general: 'Language and start-up.',
  sub_appearance: 'How the app looks.',
  sub_sound: 'Interface sounds and guided tours.',
  sub_gaming: 'What Jylli Tool does while you play.',
  sub_sensors: 'What can be read on this PC, and why anything is missing. Empty boxes are normal: not every PC reports everything.',
  sub_discord: 'What your profile shows, exactly as Discord receives it.',
  sub_account: 'The Discord account this app is signed in with.',
  sub_privacy: 'What is shared, what is stored here, and how to take it with you.',
  sub_about: 'Version, updates and facts for support.',

  theme: 'Theme', themeColour: 'Theme colour', themeHint: 'The accent colour used across the app. Point at a theme to try it.',
  glassBackdrop: 'Backdrop', glassBackdropHint: 'What is behind the glass. Your wallpaper is only read on this PC, blurred, and never sent anywhere.',
  backdrop_grove: 'Grove', backdrop_dawn: 'Dawn', backdrop_tide: 'Tide', backdrop_wallpaper: 'My wallpaper',
  themeDesc_jylli: 'The signature violet', themeDesc_fern: 'Deep, calm green', themeDesc_mauve: 'Soft plum', themeDesc_ultramarine: 'Clear, strong blue', themeDesc_fog: 'Light, cool grey', themeDesc_apricot: 'Warm orange', themeDesc_moss: 'Muted olive green', themeDesc_dusk: 'Deep blue-grey', themeDesc_glass: 'A new layout: floating glass, a dock and fluid motion',
  d_language: 'The language of the app and of your Discord status.',
  d_silentMode: 'While a game session runs, Windows notifications are off, your Discord status is hidden and Jylli Tool gets a higher priority. Needs game watching to be on.',

  on: 'On', off: 'Off', premium: 'Premium', free: 'Free', getPremium: 'Get Premium', welcomeFilm: 'Play the welcome film', saved: 'Saved', saveFailed: 'Not saved. The previous value is kept.',
  retry: 'Try again', refresh: 'Refresh', repair: 'Repair', unknown: 'Unknown', cancel: 'Cancel', close: 'Close', undo: 'Undo', undone: 'Previous values restored', copied: 'Copied', copyFail: 'Could not copy',

  changedMark: 'Changed from default', changedCount: '{n} changed from default', changedCount_1: '1 changed from default',
  resetRow: 'Reset to default', resetSection: 'Reset section', resetT: 'Reset settings', resetAll: 'Reset all…', resetNone: 'Everything is already at its default.', resetCount: '{n} settings differ from a new install. Language and applied tweaks stay as they are.', resetCount_1: '1 setting differs from a new install. Language and applied tweaks stay as they are.',
  resetSheetT: 'Reset {name}', resetSheetS: '{n} settings go back to their default', resetSheetS_1: '1 setting goes back to its default', resetGo: 'Reset {n} settings', resetGo_1: 'Reset 1 setting', allSettings: 'all settings', resetDone: '{n} settings reset', resetDone_1: '1 setting reset', partialFail: '{n} could not be changed', partialFail_1: '1 could not be changed',

  startupDev: 'Only the installed app can add itself to Windows start-up.',
  startupBroken: 'Switched on, but Windows has no start-up task for Jylli Tool.',
  lowResNote: 'Applies while Jylli Tool is in the tray.',
  tAccount: 'Account', tStartup: 'Start with Windows', tVersion: 'Version',
  up_error_download: 'Download failed', up_error_install: 'Not installed', up_idle: 'Not checked yet', up_checking: 'Checking…', up_current: 'Up to date', up_available: '{v} available', up_downloading: 'Downloading {p}%', up_ready: 'Restart to update', up_error: 'Check failed', up_unsupported: 'Development build',
  su_on: 'On', su_off: 'Off', su_broken: 'Needs repair', su_dev: 'Not in this build',
  sensorsCoverage: 'readings available on this PC', sensorsCoverageAria: '{n} of {total} sensor readings available', sensorsN: '{n} of {total} readable', grpDisk: 'Disk', grpNet: 'Network',
  presenceFail: 'The Discord status could not be read.',
  acctFail: 'The account could not be read.', acctUnnamed: 'Discord account', acctPremiumS: 'Premium features are unlocked.', acctFreeS: 'Free features are unlocked.', acctNoneS: 'Sign in to unlock your features.', copyId: 'Copy Discord ID',

  backupT: 'Back up and restore', backupS: 'Save your preferences to a file, or load them here or on another PC. Account details and applied tweaks are never included.', backupExport: 'Export', backupImport: 'Import…',
  exportOk: 'Saved {n} settings', exportOk_1: 'Saved 1 setting', exportFail: 'The file could not be saved',
  importFailT: 'That file was not imported', importErr_unreadable: 'The file could not be read.', importErr_too_large: 'The file is too large to be a settings backup.', importErr_parse: 'The file is not valid JSON.', importErr_format: 'This is not a Jylli Tool settings backup.', importErr_version: 'This backup was made by a different version and cannot be read.',
  importT: 'Import settings', importS: 'From {file}', importSame: '{n} already match', importNone: 'Everything in this file already matches your settings.', importGo: 'Apply {n} changes', importGo_1: 'Apply 1 change', importDone: '{n} settings imported', importDone_1: '1 setting imported',
  rejectedT: 'Not imported', rej_unknown: 'not a setting', rej_invalid: 'value not recognised', rej_not_imported: 'chosen separately on each PC', rej_premium: 'needs Premium', machineNote: 'changes Windows on this PC',

  dataT: 'Jylli Tool data on this PC', dataS: 'Everything the app keeps in its own folder.', dataFail: 'The data folder could not be read.', dataPartial: 'The folder is very large, so only part of it was counted.', dataOpen: 'Open folder', openFail: 'The folder could not be opened',
  b_settings: 'Settings', b_history: 'Change history', b_backups: 'Undo backups', b_sessions: 'Game sessions', b_logs: 'Logs', b_state: 'Tab data', b_cache: 'App cache',

  upT_waiting: 'Waiting until you finish playing', upT_error_download: 'The download stopped', upT_error_install: 'Still on {from}', upT_idle: 'Check for a new version', upT_checking: 'Checking for updates', upT_current: 'You have the latest version', upT_available: 'Version {v} is available', upT_downloading: 'Downloading the update', upT_ready: 'Update ready to install', upT_error: 'The update check did not finish', upT_unsupported: 'Updates are off in this build',
  upS_waiting: 'Nothing restarts during a game. It installs when you close Jylli Tool.', upS_error_damaged: 'The file did not match its checksum, so it was thrown away.', upS_error_disk: 'There is not enough free space on the disk.', upS_error_install: 'The update did not install. Try again, or get the installer from the download page.', upS_idle: 'Jylli Tool also checks shortly after it starts.', upS_checking: 'Asking the release server…', upS_current: 'Nothing to install.', upS_available: 'Download it now and install when it suits you.', upS_downloading: 'You can keep using the app.', upS_ready: 'Restart now, or it installs when you quit.', upS_error_offline: 'The release server could not be reached. Check your internet connection.', upS_error_missing: 'The release server has no update information right now. Try again later.', upS_error_other: 'Something went wrong while checking. The log has the details.', upS_unsupported: 'This is a development build. The installed app updates itself.',
  upPage: 'Download page', upAmount: '{p} % · {a} of {b} MB', autoDl: 'Download updates automatically', d_autoDl: 'New versions download in the background, never during a game. You still choose when to restart.', upCheck: 'Check for updates', upDownload: 'Download', upRestart: 'Restart to update', upNotes: 'What’s new', installed: 'Installed', lastChecked: 'Last checked {t}', neverChecked: 'Not checked yet',
  age_now: 'just now', age_min: '{n} min ago', age_h: '{n} h ago', age_d: '{n} days ago', age_d_1: '1 day ago',

  healthT: 'Applied tweaks', healthS: 'Check that what you applied is still in place. Windows updates can change things back.', healthRun: 'Verify now', healthFail: 'The check could not run.', healthNone: 'No applied tweaks to check yet.', healthUnread: '{n} applied tweaks could not be read.', healthUnread_1: '1 applied tweak could not be read.',
  healthOk: 'All {n} checked tweaks are in place', healthOk_1: 'The checked tweak is in place', healthOff: '{n} tweaks are no longer in place', healthOff_1: '1 tweak is no longer in place', healthUnknown: '{n} could not be read', healthUnknown_1: '1 could not be read',

  buildT: 'This build', buildS: 'Useful when asking for help. Copying leaves your user name out of the paths.', copyDetails: 'Copy details', relaunchAdmin: 'Restart as administrator', infoFail: 'Build details could not be read.', f_os: 'System', f_run: 'Running as', f_install: 'Installed in', f_data: 'App data', runAdmin: 'Administrator', runUser: 'Standard user',
  communityT: 'Community and support', communityS: 'Ask questions and report problems on the Jylli Discord.',

  fingerprint: '{n} applied tweaks may not suit your current hardware.', fingerprint_1: '1 applied tweak may not suit your current hardware.',
  cmdSub: 'Settings · {section}',
}
