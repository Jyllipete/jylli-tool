'use strict'
// "Is an applied optimization still active?" One representative registry value per tweak: it must be a value the tweak's apply writes
// (test/tweak-verify-consistency.test.js). Tweaks using only services/bcdedit/one-time operations are omitted, and so are retired ones.
const { EXCLUSIVE } = require('../js/tweak-flags')

const GFX = 'SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers'
const VERIFY = {
  'game-dvr':                { hive: 'HKCU', path: 'System\\GameConfigStore', name: 'GameDVR_Enabled', expect: 0 },
  'visual-effects':          { hive: 'HKCU', path: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VisualEffects', name: 'VisualFXSetting', expect: 2 },
  'power-throttling':        { hive: 'HKLM', path: 'SYSTEM\\CurrentControlSet\\Control\\Power\\PowerThrottling', name: 'PowerThrottlingOff', expect: 1 },
  'tdr-delay':               { hive: 'HKLM', path: GFX, name: 'TdrDelay', expect: 10 },
  'gpu-hwsch':               { hive: 'HKLM', path: GFX, name: 'HwSchMode', expect: 2 },
  'telemetry':               { hive: 'HKLM', path: 'SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection', name: 'AllowTelemetry', expect: 0 },
  'disable-delivery-opt':    { hive: 'HKLM', path: 'SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization', name: 'DODownloadMode', expect: 0 },
  'disable-mouse-accel':     { hive: 'HKCU', path: 'Control Panel\\Mouse', name: 'MouseSpeed', expect: '0' },
  'disable-background-apps': { hive: 'HKCU', path: 'Software\\Microsoft\\Windows\\CurrentVersion\\BackgroundAccessApplications', name: 'GlobalUserDisabled', expect: 1 },
  'cortana':                 { hive: 'HKLM', path: 'SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search', name: 'AllowCortana', expect: 0 },
  'explorer-perf':           { hive: 'HKCU', path: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Serialize', name: 'StartupDelayInMSec', expect: 0 },
}

const HIVES = { HKLM: 'HKEY_LOCAL_MACHINE', HKCU: 'HKEY_CURRENT_USER' }
const q = s => "'" + String(s).replace(/'/g, "''") + "'"

/** Read-only script: "JJV:=<value>" or "JJV:absent". Anything else (error, timeout, access refused) means the value was not read. */
function readScript(v) {
  return [
    'try {',
    `  $k = Get-Item -LiteralPath ${q('Registry::' + HIVES[v.hive] + '\\' + v.path)} -ErrorAction Stop`,
    `  $x = $k.GetValue(${q(v.name)})`,
    "  if ($null -eq $x) { 'JJV:absent' } else { 'JJV:=' + $x }",
    "} catch [System.Management.Automation.ItemNotFoundException] { 'JJV:absent' }",
  ].join('\n')
}

// PowerShell returns a DWORD above 2^31 as a negative Int32 (0xFFFFFFFF reads back as -1): compare as unsigned.
const norm = x => { const n = Number(x); return String(x).trim() !== '' && Number.isFinite(n) ? (n < 0 ? n + 4294967296 : n) : String(x).trim() }

/** 'active' | 'off' | 'unknown' from a runPS result. */
function judge(v, result) {
  const m = result && result.ok ? /^JJV:(absent|=(.*))$/m.exec(String(result.out || '').replace(/\r/g, '')) : null
  if (!m) return 'unknown'
  return m[1] !== 'absent' && norm(m[2]) === norm(v.expect) ? 'active' : 'off'
}

/** The applied tweaks worth checking: verifiable, still offered, and not replaced by the other switch for the same setting. */
function toCheck(settings, isRetired = () => false) {
  const applied = id => settings['tweak_' + id] === 'applied'
  return Object.keys(VERIFY).filter(id => applied(id) && !isRetired(id) && !(EXCLUSIVE[id] && applied(EXCLUSIVE[id])))
}

/** { checked, reverted, unknown }. checked counts only values that were really read. */
async function check(settings, runPS, isRetired) {
  const reverted = [], unknown = []
  let checked = 0
  for (const id of toCheck(settings, isRetired)) {
    let state = 'unknown'
    try { state = judge(VERIFY[id], await runPS(readScript(VERIFY[id]))) } catch { /* not read */ }
    if (state === 'unknown') unknown.push(id)
    else { checked++; if (state === 'off') reverted.push(id) }
  }
  return { checked, reverted, unknown }
}

module.exports = { VERIFY, readScript, judge, toCheck, check }
