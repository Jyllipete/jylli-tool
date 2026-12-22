'use strict'
// The only list of what the Windows tab may show or change. Every id is a TWEAKS id in main.js (test/windows-engine.test.js checks that).
//   lane   which group of the page it sits in (LANES below)       rec    part of the "recommended for most PCs" set
//   probe  how its live state is read from Windows, one check per value it writes. No probe = state cannot be read honestly ('unknown').
//   reboot the change only takes effect after a restart
//   warn   situation warnings shown on the row (LANG ui keys; `when` is 'laptop' or 'ramBelow' + n)
// Probe kinds:  r = registry value {r:path, n:name, eq | {ge} | {le}}, with optional def = what Windows does when the value is absent,
//               and mask/byte = test those bits of a number (or of one byte of a binary value) instead of the whole value
//               any = one of several ways to the same effect {any:[probe, ...]}
//               s = service start type {s, eq}   t = scheduled task state {t, n, eq}   pw = power plan setting {pw: subgroup, set, eq}
//               nofile = file must be absent {nofile} (%VARS% expanded)   x = special read {x:'memcomp' | 'appx', name}
// A probe whose service/task does not exist on this PC is left out of the match (nothing to switch); when nothing is left the switch is 'absent'.
// group = switches that write one value: the page shows them as one choice. everyday = comfort switches (the former Quality of Life tab).
const LANES = [
  { id: 'gaming', scope: 'windows' },
  { id: 'input', scope: 'windows' },
  { id: 'quiet', scope: 'windows' },
  { id: 'graphics', scope: 'windows' },
  { id: 'memory', scope: 'windows' },
  { id: 'privacy', scope: 'windows' },
  { id: 'expert', scope: 'windows' },
  { id: 'ai', scope: 'windows' },
  { id: 'updates', scope: 'windows' },
  { id: 'retired', scope: 'windows' },
  { id: 'qol-search', scope: 'qol' },
  { id: 'qol-quiet', scope: 'qol' },
  { id: 'qol-explorer', scope: 'qol' },
]

const CU = 'HKCU:\\', LM = 'HKLM:\\'
const CDM = CU + 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager'
const GCS = CU + 'System\\GameConfigStore'
const MOUSE = CU + 'Control Panel\\Mouse'
const POL = LM + 'SOFTWARE\\Policies\\Microsoft\\Windows\\'
const SRCH = CU + 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Search'
const CDMBASE = CU + 'Software\\Microsoft\\Windows\\CurrentVersion\\'
const MM = LM + 'SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management'

const EXPL = CU + 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\'
const ACC = CU + 'Control Panel\\Accessibility\\'
const CONSENT = LM + 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\'
const DEFNOTE = LM + 'SOFTWARE\\Policies\\Microsoft\\Windows Defender Security Center\\Notifications'
const TASKS = '\\Microsoft\\Windows\\', APPX = TASKS + 'Application Experience\\'

const reg = (r, n, eq, more) => ({ r, n, eq, ...more })
// The bit is cleared. def = the whole value (or byte) Windows ships with.
const bit = (r, n, mask, def, byte) => ({ r, n, eq: 0, mask, def, ...(byte === undefined ? {} : { byte }) })
const task = (t, n) => ({ t, n, eq: 'Disabled' })
const svc = (s, eq = 'Disabled') => ({ s, eq })

const ITEMS = [
  // ── Gaming & overlays
  { id: 'game-dvr', lane: 'gaming', icon: 'gamepad', rec: true, probe: [reg(GCS, 'GameDVR_Enabled', 0), reg(CDMBASE + 'GameDVR', 'AppCaptureEnabled', 0)] },
  { id: 'game-mode-on', lane: 'gaming', icon: 'gamepad', probe: [reg(CU + 'Software\\Microsoft\\GameBar', 'AutoGameModeEnabled', 1, { def: 1 }), reg(CU + 'Software\\Microsoft\\GameBar', 'AllowAutoGameMode', 1, { def: 1 })] },
  { id: 'disable-fso', lane: 'gaming', icon: 'display', probe: [reg(GCS, 'GameDVR_FSEBehaviorMode', 2), reg(GCS, 'GameDVR_DXGIHonorFSEWindowsCompatible', 1)] },
  // ── Input & aim
  { id: 'disable-mouse-accel', lane: 'input', icon: 'computer-mouse', rec: true, probe: [reg(MOUSE, 'MouseSpeed', 0), reg(MOUSE, 'MouseThreshold1', 0), reg(MOUSE, 'MouseThreshold2', 0)] },
  { id: 'mouse-pointer-1to1', lane: 'input', icon: 'computer-mouse', probe: [reg(MOUSE, 'MouseSensitivity', 10)] },
  { id: 'sticky-keys-guard', lane: 'input', icon: 'keyboard', rec: true, probe: [bit(ACC + 'StickyKeys', 'Flags', 4, 510), bit(ACC + 'ToggleKeys', 'Flags', 4, 62), bit(ACC + 'Keyboard Response', 'Flags', 4, 126)] },
  { id: 'proximity-deny', lane: 'input', icon: 'ban', rec: true, probe: [reg(CONSENT + 'proximity', 'Value', 'Deny'), reg(CONSENT + 'bluetoothSync', 'Value', 'Deny')] },
  { id: 'usb-suspend', lane: 'input', icon: 'plug', probe: [{ pw: '2a737441-1930-4402-8d77-b2bebba308a3', set: '48e6b7a6-50f5-4782-a5d4-53bb8f07e226', eq: 0 }], warn: [{ when: 'laptop', key: 'warnLaptopPcie' }] },
  // ── Quiet background
  { id: 'disable-background-apps', lane: 'quiet', icon: 'ban', rec: true, probe: [reg(CU + 'Software\\Microsoft\\Windows\\CurrentVersion\\BackgroundAccessApplications', 'GlobalUserDisabled', 1)] },
  { id: 'disable-delivery-opt', group: 'delivery', lane: 'quiet', icon: 'arrows-turn-to-dots', rec: true, probe: [reg(POL + 'DeliveryOptimization', 'DODownloadMode', 0)] },
  { id: 'do-solo-mode', group: 'delivery', lane: 'quiet', icon: 'network-wired', probe: [reg(POL + 'DeliveryOptimization', 'DODownloadMode', 1)] },
  { id: 'compat-scanner-off', lane: 'quiet', icon: 'magnifying-glass-minus', probe: ['Microsoft Compatibility Appraiser Exp', 'Microsoft Compatibility Appraiser', 'ProgramDataUpdater', 'AitAgent'].map(n => task(APPX, n)) },
  { id: 'compat-tasks-off', lane: 'quiet', icon: 'calendar-xmark', probe: [task(APPX, 'StartupAppTask'), task(APPX, 'ProgramDataUpdater'), task(APPX, 'AitAgent'), task(TASKS + 'DiskDiagnostic\\', 'Microsoft-Windows-DiskDiagnosticDataCollector')] },
  { id: 'diag-tasks-off', lane: 'quiet', icon: 'stethoscope', probe: [task(TASKS + 'Diagnosis\\', 'Scheduled'), task(TASKS + 'DiskFootprint\\', 'Diagnostics'), task(TASKS + 'DiskDiagnostic\\', 'Microsoft-Windows-DiskDiagnosticDataCollector'), task(TASKS + 'WDI\\', 'ResolutionHost'), task(TASKS + 'Diagnosis\\', 'RecommendedTroubleshootingScanner')] },
  { id: 'diagnostics-off', lane: 'quiet', icon: 'wrench', probe: [reg(POL + 'WDI', 'ScenarioExecutionEnabled', 0), svc('WdiServiceHost'), svc('WdiSystemHost')] },
  { id: 'reality-telephony-off', lane: 'quiet', icon: 'phone-slash', probe: [svc('MixedRealityOpenXRSvc'), svc('TapiSrv'), svc('PhoneSvc')] },
  { id: 'sensor-suite-off', lane: 'quiet', icon: 'gauge', probe: [svc('SensorService'), svc('SensrSvc'), svc('SensorDataService'), svc('lfsvc')] },
  { id: 'fth-reset', lane: 'quiet', icon: 'memory' },
  // ── Graphics & display (the GPU switches moved to the GPU tab: lib/gpu/catalog.js)
  { id: 'visual-effects', lane: 'graphics', icon: 'wand-sparkles', probe: [reg(CU + 'Control Panel\\Desktop\\WindowMetrics', 'MinAnimate', '0', { def: '1' }), bit(CU + 'Control Panel\\Desktop', 'UserPreferencesMask', 2, 18, 4), reg(EXPL + 'Advanced', 'TaskbarAnimations', 0, { def: 1 })] },
  { id: 'transparency-off', lane: 'graphics', icon: 'eye', probe: [reg(CDMBASE + 'Themes\\Personalize', 'EnableTransparency', 0, { def: 1 })] },
  { id: 'widgets-off', lane: 'graphics', icon: 'table-cells-large', reboot: true, probe: [reg(LM + 'SOFTWARE\\Policies\\Microsoft\\Dsh', 'AllowNewsAndInterests', 0)] },
  // ── Memory & storage (the CPU and memory switches moved to the CPU & Memory tab: lib/cpumem/catalog.js)
  { id: 'hibernate', lane: 'memory', icon: 'moon', probe: [{ nofile: '%SystemDrive%\\hiberfil.sys' }], warn: [{ when: 'laptop', key: 'warnLaptopHibernate' }] },
  // ── Privacy & telemetry
  { id: 'telemetry', group: 'diagnostics', lane: 'privacy', icon: 'satellite-dish', probe: [reg(POL + 'DataCollection', 'AllowTelemetry', { le: 1 }), svc('DiagTrack'), svc('dmwappushservice')] },
  { id: 'telemetry-zero', group: 'diagnostics', lane: 'privacy', icon: 'satellite-dish', probe: [reg(POL + 'DataCollection', 'AllowTelemetry', 0), svc('DiagTrack'), reg(LM + 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Diagnostics\\DiagTrack', 'DiagTrackAuthorization', 0)] },
  { id: 'capability-ruleset', lane: 'privacy', icon: 'lock', probe: [reg(CU + 'Software\\Microsoft\\Windows\\CurrentVersion\\Privacy', 'TailoredExperiencesWithDiagnosticDataEnabled', 0)] },
  // ── Expert trade-offs
  { id: 'biometrics-off', lane: 'expert', icon: 'fingerprint', probe: [svc('WbioSrvc'), reg(POL.replace('Windows\\', '') + 'Biometrics', 'Enabled', 0)] },
  { id: 'bluetooth-hard-off', lane: 'expert', icon: 'bluetooth-b', probe: [svc('bthserv'), svc('BthAvctpSvc'), svc('BTAGService')] },
  // ── Quality of life
  { id: 'search-box-local', lane: 'qol-search', icon: 'magnifying-glass', rec: true, probe: [{ any: [reg(POL + 'Windows Search', 'DisableWebSearch', 1), reg(CU + 'Software\\Policies\\Microsoft\\Windows\\Explorer', 'DisableSearchBoxSuggestions', 1), reg(SRCH, 'BingSearchEnabled', 0)] }] },
  { id: 'search-cloud-off', lane: 'qol-search', icon: 'cloud', rec: true, probe: [reg(POL + 'Windows Search', 'AllowCloudSearch', 0)] },
  { id: 'cortana', group: 'cortana', lane: 'qol-search', icon: 'magnifying-glass', probe: [svc('WSearch')] },
  { id: 'cortana-blackout', group: 'cortana', lane: 'qol-search', icon: 'microphone-slash', probe: [reg(POL + 'Windows Search', 'AllowCortana', 0), reg(POL + 'Windows Search', 'AllowCortanaAboveLock', 0)] },
  { id: 'cortana-remnant-off', lane: 'qol-search', icon: 'trash', probe: [{ x: 'appx', name: 'Microsoft.549981C3F5F10' }] },
  { id: 'win-tips', lane: 'qol-quiet', icon: 'lightbulb', rec: true, probe: ['SoftLandingEnabled', 'SubscribedContent-338389Enabled', 'SubscribedContent-310093Enabled'].map(n => reg(CDM, n, 0)) },
  { id: 'nudge-blocker', lane: 'qol-quiet', icon: 'circle-xmark', rec: true, probe: ['ContentDeliveryAllowed', 'SilentInstalledAppsEnabled', 'SystemPaneSuggestionsEnabled', 'PreInstalledAppsEnabled', 'OemPreInstalledAppsEnabled', 'SubscribedContent-338388Enabled'].map(n => reg(CDM, n, 0)) },
  { id: 'boot-sound-off', lane: 'qol-quiet', icon: 'volume-xmark', rec: true, probe: [reg(LM + 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Authentication\\LogonUI\\BootAnimation', 'DisableStartupSound', 1)] },
  { id: 'security-quiet', group: 'security-notes', lane: 'qol-quiet', icon: 'bell-slash', probe: [reg(DEFNOTE, 'DisableNotifications', 1), reg(DEFNOTE, 'DisableEnhancedNotifications', 1)] },
  { id: 'security-toast-off', group: 'security-notes', lane: 'qol-quiet', icon: 'comment-slash', probe: [reg(CDMBASE + 'Notifications\\Settings\\Windows.Defender.SecurityCenter', 'Enabled', 0), reg(CDMBASE + 'Notifications\\Settings\\Windows.SystemToast.SecurityAndMaintenance', 'Enabled', 0)] },
  { id: 'explorer-perf', lane: 'qol-explorer', icon: 'folder-open', rec: true, probe: [reg(CU + 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Serialize', 'StartupDelayInMSec', 0)] },
  { id: 'cloud-sync-off', lane: 'qol-explorer', icon: 'cloud', probe: [reg(POL + 'SettingSync', 'DisableSettingSync', 2), reg(POL + 'SettingSync', 'DisableSettingSyncUserOverride', 1)] },
  // ── Added after the LuminApp comparison (docs/WINDOWS_EVIDENCE.md, Round 2)
  { id: 'activity-history-off', lane: 'privacy', icon: 'clock-rotate-left', rec: true, probe: [reg(POL + 'System', 'EnableActivityFeed', 0), reg(POL + 'System', 'PublishUserActivities', 0), reg(POL + 'System', 'UploadUserActivities', 0)] },
  { id: 'ceip-policy-off', lane: 'privacy', icon: 'chart-line', rec: true, probe: [reg(LM + 'SOFTWARE\\Policies\\Microsoft\\SQMClient\\Windows', 'CEIPEnable', 0)] },
  { id: 'typing-insights-off', lane: 'privacy', icon: 'keyboard', probe: [reg(CU + 'Software\\Microsoft\\Input\\TIPC', 'Enabled', 0), reg(CU + 'Software\\Microsoft\\Input\\Settings', 'InsightsEnabled', 0)] },
  { id: 'wer-policy-off', lane: 'privacy', icon: 'bug-slash', probe: [reg(POL + 'Windows Error Reporting', 'Disabled', 1)] },
  { id: 'appcompat-inventory-off', lane: 'privacy', icon: 'magnifying-glass-minus', probe: [reg(POL + 'AppCompat', 'DisableInventory', 1), reg(POL + 'AppCompat', 'DisableUAR', 1)] },
  { id: 'recall-off', lane: 'ai', icon: 'camera-retro', probe: [reg(POL + 'WindowsAI', 'DisableAIDataAnalysis', 1)] },
  { id: 'search-highlights-off', lane: 'qol-search', icon: 'star', rec: true, probe: [reg(POL + 'Windows Search', 'EnableDynamicContentInWSB', 0)] },
  { id: 'toasts-off', lane: 'qol-quiet', icon: 'bell-slash', probe: [reg(CDMBASE + 'PushNotifications', 'ToastEnabled', 0)] },
  { id: 'lockscreen-toasts-off', lane: 'qol-quiet', icon: 'lock', probe: [reg(CDMBASE + 'Notifications\\Settings', 'NOC_GLOBAL_SETTING_ALLOW_TOASTS_ABOVE_LOCK', 0)] },
  { id: 'cross-device-off', lane: 'qol-explorer', icon: 'mobile-screen', probe: [reg(POL + 'System', 'EnableCdp', 0), reg(POL + 'System', 'AllowCrossDeviceClipboard', 0)] },
  { id: 'long-paths-on', lane: 'qol-explorer', icon: 'route', probe: [reg(LM + 'SYSTEM\\CurrentControlSet\\Control\\FileSystem', 'LongPathsEnabled', 1)] },
  { id: 'driver-updates-off', lane: 'updates', icon: 'microchip', probe: [reg(POL + 'WindowsUpdate', 'ExcludeWUDriversInQualityUpdate', 1)] },
  { id: 'auto-restart-guard', lane: 'updates', icon: 'power-off', probe: [reg(POL + 'WindowsUpdate\\AU', 'NoAutoRebootWithLoggedOnUsers', 1)] },
  // ── Round 3: competitor comparison (docs/WINDOWS_EVIDENCE.md)
  { id: 'classic-context-menu', lane: 'qol-explorer', icon: 'list', probe: [reg(CU + 'Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32', '(default)', '')] },
  { id: 'explorer-this-pc', lane: 'qol-explorer', icon: 'folder', probe: [reg(CU + 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', 'LaunchTo', 1)] },
  { id: 'menu-delay-short', lane: 'qol-explorer', icon: 'bars', probe: [reg(CU + 'Control Panel\\Desktop', 'MenuShowDelay', { le: 100 }, { def: 400 })] },
  { id: 'taskbar-end-task', lane: 'qol-explorer', icon: 'circle-xmark', probe: [reg(EXPL + 'Advanced\\TaskbarDeveloperSettings', 'TaskbarEndTask', 1)] },
  { id: 'show-file-extensions', lane: 'qol-explorer', icon: 'file-lines', probe: [reg(EXPL + 'Advanced', 'HideFileExt', 0, { def: 1 })] },
  { id: 'bsod-no-autoreboot', lane: 'expert', icon: 'triangle-exclamation', probe: [reg(LM + 'SYSTEM\\CurrentControlSet\\Control\\CrashControl', 'AutoReboot', 0)] },
  { id: 'remote-assist-off', lane: 'updates', icon: 'headset', rec: true, probe: [reg(LM + 'SYSTEM\\CurrentControlSet\\Control\\Remote Assistance', 'fAllowToGetHelp', 0)] },
  // ── Retired: no longer offered (main.js RETIRED_TWEAKS). Listed only so an earlier apply can still be seen and restored.
  ...['defender-quiet', 'defender-core-off', 'defender-idle-priority', 'rt-scan-trim', 'large-system-cache', 'disable-paging-executive', 'tsc-sync', 'hpet', 'priority-sep', 'ntfs', 'cursor-max-rate', 'raw-aim-curve', 'split-large-caches', 'mmcss', 'bcd-tweaks', 'disable-auto-maintenance']
    .map(id => ({ id, lane: 'retired', icon: 'box-archive' })),
]

const byId = Object.fromEntries(ITEMS.map(i => [i.id, i]))
const laneOf = id => LANES.find(l => l.id === (byId[id] && byId[id].lane)) || null
const scopeOf = id => (laneOf(id) || {}).scope || null
const everyday = id => scopeOf(id) === 'qol'
const ids = scope => ITEMS.filter(i => !scope || scopeOf(i.id) === scope).map(i => i.id)
const lanes = scope => LANES.filter(l => !scope || l.scope === scope)
const isKnown = id => !!byId[id]

const exported = { LANES, ITEMS, byId, laneOf, scopeOf, everyday, ids, lanes, isKnown }
if (typeof module !== 'undefined' && module.exports) module.exports = exported
if (typeof window !== 'undefined') window.JylliWindowsCatalog = exported
