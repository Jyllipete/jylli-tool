'use strict'
// Optimize > Fixes strings (group fixes2). Families: why_ (why a fix is suggested) st_ (how the last run ended) confirm_<fix id>. `_1` = singular.
// English fix descriptions live here too (LANG.en.fixDescs had none).
LANG.en.fixes2 = {
  eyeLoad: 'Checking this PC', vLoad: 'Looking for fixes that match', eyeReady: 'One-off repairs', vRec: '{n} fixes suggested for this PC', vRec_1: '1 fix suggested for this PC', vNone: 'Pick the problem you have',
  lead: 'Each fix runs once and tells you how it ended. Run one only for a problem you actually have.', factTotal: '{n} fixes', factRan: '{n} run before',
  recT: 'Suggested for this PC', recS: 'First what the check saw to be off, then hints from your hardware and games. A hint does not mean something is broken.',
  eyeCheck: 'Checking Windows', vNeed: '{n} fixes look needed', vNeed_1: '1 fix looks needed', factFine: '{n} look fine', checkFail: 'The Windows check did not finish', chkNeeded: 'Looks needed: {why}', chkFine: 'Looks fine: {why}', chkInfo: 'Cannot tell: {why}', chkNone: 'Not checked',
  chk_unread: 'could not be read', chk_noService: '{name} was not found', chk_svcOff: '{name} is disabled', chk_svcStopped: '{name} is not running', chk_svcRunning: 'its services are running', chk_svcOn: 'its services are on',
  chk_noWifi: 'no Wi-Fi adapter', chk_adapterOff: 'the Wi-Fi adapter is disabled', chk_noBluetooth: 'no Bluetooth device found', chk_usbOff: 'USB power saving is off. Run this only if you have the symptoms', chk_usbOn: 'USB power saving is on, as Windows ships it',
  chk_phantoms: '{n} entries for devices that are not connected. Run this only if you hear beeping or input stutters', chk_noPhantoms: 'no such leftover devices', chk_noGhub: 'the G HUB service was not found', chk_tempExists: 'the Temp folder exists, but its permissions are not checked', chk_tempMissing: 'the Windows Temp folder is missing',
  chk_noStore: 'the Microsoft Store app is missing', chk_storeOk: 'the Store and update services are in order', chk_noLink: 'no network connection is up', chk_online: 'the PC is online', chk_noInternet: 'connected, but Windows sees no internet',
  chk_defPolicy: 'a policy turns Defender off', chk_defOff: 'real-time protection is off', chk_defOn: 'real-time protection is on', chk_otherAv: 'another antivirus is in charge', chk_jobs: '{n} files are stuck in the print queue', chk_queueUnread: 'the print queue could not be read',
  chk_noVanguard: 'Vanguard is not installed', chk_mitigationOff: 'a protection this turns on is switched off', chk_mitigationOk: 'the protections are on', chk_hvciOff: 'Memory Integrity is off, and only some Valorant setups need it', chk_hvciOn: 'Memory Integrity is on', chk_launcher: 'this one only opens a program',
  why_usb: 'You turned off USB power saving', why_valorant: 'Valorant is installed', why_nvidia: 'This PC has an NVIDIA GPU', why_wifi: 'This PC is on Wi-Fi',
  tagReboot: 'Needs a restart', tagRp: 'Makes a restore point first', run: 'Run', runA: 'Run {name}', running: 'Running', again: 'Run again',
  ran: 'Last run {ago}: {how}', ranOld: 'Run before: {how}', st_ok: 'finished', st_partial: 'finished with errors', st_failed: 'failed',
  ago_now: 'just now', ago_m: '{n} min ago', ago_h: '{n} h ago', ago_d: '{n} days ago', ago_d_1: 'yesterday',
  confirmT: 'Run {name}?',
  'confirm_fix-wifi': 'This turns the Wi-Fi services on, resets some adapter settings to the driver defaults and resets the network stack. Your connection drops for a moment and Windows needs a restart.',
  'confirm_fix-winsock': 'This resets Windows network settings to their defaults. VPNs and some network tools may need to be set up again. Windows needs a restart.',
  'confirm_fix-phantom-hid': 'This removes input and USB devices that Windows lists but cannot find. A device that is merely unplugged is added again when you connect it.',
  'confirm_fix-print-spooler': 'This deletes every document waiting to print and restarts the print service.',
  'confirm_fix-search': 'This deletes the search index so Windows builds it again. Search results are incomplete until that finishes, which can take hours.',
  lghubT: 'Logitech G HUB is installed', lghubS: 'USB device fixes can affect G HUB. If it stops working afterwards, run "Restore Logitech G HUB".', lghubGo: 'Run anyway',
  ok: 'Finished', okS: 'Every step reported success. Check whether the problem is gone.', okReboot: 'Restart Windows to finish it.',
  partial: 'Finished with errors', partialS: 'Some steps did not work:', failed: 'The fix did not run', unknownErr: 'Windows gave no reason. The activity log has the details.',
  rpT: 'Nothing was changed', rpS: 'This fix needs a restore point first, and one could not be created.', openRestore: 'Open Restore points', openLog: 'Show activity log',
  restartNow: 'Restart now', restartT: 'Restart Windows now?', restartB: 'Windows restarts in 5 seconds. Save your work first.', restartFail: 'Could not restart. Restart Windows from the Start menu.', restarting: 'Windows is restarting',
}
Object.assign(LANG.en.fixDescs, {
  'fix-valorant-cfg': 'Turns on Control Flow Guard and exception chain validation, which Valorant\'s anti-cheat expects.',
  'fix-valorant-hvci': 'Turns on Memory Integrity (HVCI), which some Valorant setups require.',
  'fix-nvidia-cp': 'Opens the NVIDIA Control Panel directly when it cannot be found from the Start menu.',
  'fix-wifi': 'Sets the Wi-Fi services to start automatically, re-enables the adapter, resets its power and offload settings and resets the network stack.',
  'fix-bluetooth': 'Sets the Bluetooth services back to automatic start, for pairing and connection problems.',
  'fix-usb-ghosting': 'Puts USB power saving back to the Windows default when the mouse stutters, audio beeps or USB devices drop out.',
  'fix-phantom-hid': 'Removes leftover input and USB devices from uninstalled software, which can cause beeping and input stutter at start-up.',
  'fix-lghub-restore': 'Turns the Logitech G HUB service and its start-up entry back on if they were disabled.',
  'fix-2502': 'Fixes Windows Installer errors 2502 and 2503 by restoring the Temp folders and their permissions.',
  'fix-ms-store': 'Re-registers the Microsoft Store and sets Windows Update and its related services back to automatic.',
  'fix-audio': 'Restarts the Windows audio services and re-registers the audio libraries, for no sound or crackling.',
  'fix-winsock': 'Resets Winsock and TCP/IP when the internet stopped working after changes to network settings.',
  'fix-windows-defender': 'Turns Microsoft Defender and its real-time protection back on and starts a quick scan.',
  'fix-print-spooler': 'Clears stuck print jobs and restarts the print service.',
  'fix-search': 'Restarts Windows Search and rebuilds its index when the Start menu finds nothing.',
})

// Singular forms (used when the count is 1).
Object.assign(LANG.en.fixes2, {
  factTotal_1: "1 fix",
})
