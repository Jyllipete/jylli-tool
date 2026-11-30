'use strict'
// Optimize > Fixes: "does this PC look like it needs this fix?". ONE read-only PowerShell probe (JJFIXCHK: JSON line), its parser, and the
// only rules that turn what was read into a verdict per fix. Nothing here changes the PC.
// A verdict is { state: 'needed' | 'fine' | 'unknown', why, vars }. `why` is a LANG fixes2 key `chk_<why>`.
//   needed   the thing the fix writes is visibly off right now
//   fine     it was read and looks right (never claimed for something that could not be read)
//   unknown  not read, not checkable, or the reading cannot tell
// Values are read from registry, CIM and cmdlets whose output is not translated by the Windows language.
const catalog = require('./catalog')

const MARK = 'JJFIXCHK:'
const SERVICES = ['Wlansvc', 'bthserv', 'LGHUBUpdaterService', 'AudioSrv', 'AudioEndpointBuilder', 'Spooler', 'WSearch', 'wuauserv', 'BITS', 'cryptSvc']
const psq = s => "'" + String(s).replace(/'/g, "''") + "'"

function buildScript() {
  return `$ErrorActionPreference = 'SilentlyContinue'
$o = [ordered]@{}
function Get-JJValue($p, $n) { $k = Get-ItemProperty -LiteralPath $p -Name $n -EA SilentlyContinue; if ($k) { $k.$n } else { $null } }
$svc = [ordered]@{}
foreach ($n in @(${SERVICES.map(psq).join(',')})) { $s = Get-Service -Name $n -EA SilentlyContinue; if ($s) { $svc[$n] = @{ run = ($s.Status.ToString() -eq 'Running'); start = $s.StartType.ToString() } } else { $svc[$n] = $null } }
$o.svc = $svc
try { $a = @(Get-NetAdapter -Physical -EA Stop); $o.net = @($a | ForEach-Object { @{ wifi = ([string]$_.PhysicalMediaType -match '802\\.11|Wireless'); status = [string]$_.Status } }) } catch { $o.net = $null }
try { $o.inet = [bool](@(Get-NetConnectionProfile -EA Stop | Where-Object { $_.IPv4Connectivity.ToString() -eq 'Internet' -or $_.IPv6Connectivity.ToString() -eq 'Internet' }).Count) } catch { $o.inet = $null }
try { $o.bt = @(Get-PnpDevice -Class Bluetooth -PresentOnly -EA Stop).Count } catch { $o.bt = $null }
try { $pat = @(${catalog.PHANTOM_PATTERNS.map(psq).join(',')}); $o.phantom = @(Get-PnpDevice -EA Stop | Where-Object { $id = [string]$_.InstanceId; -not $_.Present -and @($pat | Where-Object { $id.ToUpper().Contains($_.ToUpper()) }).Count }).Count } catch { $o.phantom = $null }
$pw = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Power\\User\\PowerSchemes'
$act = Get-JJValue $pw 'ActivePowerScheme'
if ($act) { $k = "$pw\\$act\\2a737441-1930-4402-8d77-b2bebba308a3\\48e6b7a6-50f5-4782-a5d4-53bb8f07e226"; $o.usb = @{ ac = (Get-JJValue $k 'ACSettingIndex'); dc = (Get-JJValue $k 'DCSettingIndex') } } else { $o.usb = $null }
$o.temp = [bool](Test-Path -LiteralPath (Join-Path $env:SystemRoot 'Temp'))
try { $o.store = [bool](@(Get-AppxPackage -Name 'Microsoft.WindowsStore' -EA Stop).Count) } catch { $o.store = $null }
$o.defPolicy = Get-JJValue 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender' 'DisableAntiSpyware'
try { $m = Get-MpComputerStatus -EA Stop; $o.defender = @{ rt = [bool]$m.RealTimeProtectionEnabled; mode = [string]$m.AMRunningMode } } catch { $o.defender = $null }
$sp = Join-Path $env:SystemRoot 'System32\\spool\\PRINTERS'
try { $o.spoolFiles = @(Get-ChildItem -LiteralPath $sp -File -Force -EA Stop).Count } catch { $o.spoolFiles = $null }
$o.vanguard = [bool](Get-Service -Name vgc -EA SilentlyContinue)
$kn = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\kernel'
$o.sehopOff = (Get-JJValue $kn 'DisableExceptionChainValidation'); $o.sehop = (Get-JJValue $kn 'KernelSEHOPEnabled')
try { $o.cfg = [string](Get-ProcessMitigation -System -EA Stop).Cfg.Enable } catch { $o.cfg = $null }
$o.hvci = (Get-JJValue 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity' 'Enabled')
'${MARK}' + ($o | ConvertTo-Json -Compress -Depth 5)
`
}

/** stdout -> the facts object, or null when the probe did not finish. */
function parse(out) {
  const line = String(out || '').split(/\r?\n/).reverse().find(l => l.startsWith(MARK))
  if (!line) return null
  try { const o = JSON.parse(line.slice(MARK.length)); return o && typeof o === 'object' ? o : null } catch { return null }
}

const v = (state, why, vars) => ({ state, why, vars: vars || {} })
const needed = (why, vars) => v('needed', why, vars)
const fine = (why, vars) => v('fine', why, vars)
const unknown = (why, vars) => v('unknown', why, vars)
const num = x => (x == null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x))
const asList = x => (Array.isArray(x) ? x : x && typeof x === 'object' ? [x] : null)

/** The services a fix repairs: disabled (or, for ones that should always run, stopped) means needed. */
function services(f, names, { running = false } = {}) {
  if (!f.svc) return unknown('unread')
  for (const n of names) {
    const s = f.svc[n]
    if (!s) return unknown('noService', { name: n })
    if (s.start === 'Disabled') return needed('svcOff', { name: n })
    if (running && !s.run) return needed('svcStopped', { name: n })
  }
  return fine(running ? 'svcRunning' : 'svcOn')
}

const RULES = {
  'fix-wifi': f => {
    const net = asList(f.net)
    if (!net) return unknown('unread')
    const wifi = net.filter(a => a.wifi)
    if (!wifi.length) return unknown('noWifi')
    if (wifi.some(a => a.status === 'Disabled')) return needed('adapterOff')
    return services(f, ['Wlansvc'], { running: true })
  },
  'fix-bluetooth': f => {
    if (num(f.bt) == null) return unknown('unread')
    // a disabled service hides the radio's devices, so the service is judged first
    const s = f.svc && f.svc.bthserv
    if (s && s.start === 'Disabled') return needed('svcOff', { name: 'bthserv' })
    if (!num(f.bt)) return unknown('noBluetooth')
    return services(f, ['bthserv'], { running: true })
  },
  'fix-usb-ghosting': f => {
    if (!f.usb) return unknown('unread')
    // an absent value is the Windows default, which is "on"
    // Not "needed": many people turn this off on purpose; it only wants fixing when it brought symptoms
    return num(f.usb.ac) === 0 || num(f.usb.dc) === 0 ? unknown('usbOff') : fine('usbOn')
  },
  // An entry for a device that is simply unplugged looks the same as a leftover one, so this is never called "needed".
  'fix-phantom-hid': f => (num(f.phantom) == null ? unknown('unread') : num(f.phantom) > 0 ? unknown('phantoms', { n: num(f.phantom) }) : fine('noPhantoms')),
  'fix-lghub-restore': f => {
    if (!f.svc) return unknown('unread')
    return f.svc.LGHUBUpdaterService ? services(f, ['LGHUBUpdaterService']) : unknown('noGhub')
  },
  'fix-2502': f => (f.temp == null ? unknown('unread') : f.temp ? unknown('tempExists') : needed('tempMissing')),
  'fix-ms-store': f => {
    const s = services(f, ['wuauserv', 'BITS', 'cryptSvc'])
    if (s.state === 'needed') return s
    if (f.store === false) return needed('noStore')
    return f.store == null || s.state !== 'fine' ? unknown('unread') : fine('storeOk')
  },
  'fix-audio': f => services(f, ['AudioSrv', 'AudioEndpointBuilder'], { running: true }),
  'fix-winsock': f => {
    const net = asList(f.net)
    if (!net || f.inet == null) return unknown('unread')
    if (!net.some(a => a.status === 'Up')) return unknown('noLink')
    return f.inet ? unknown('online') : needed('noInternet')
  },
  'fix-windows-defender': f => {
    if (num(f.defPolicy) === 1) return needed('defPolicy')
    if (!f.defender) return unknown('unread')
    if (f.defender.mode && f.defender.mode !== 'Normal') return unknown('otherAv')
    return f.defender.rt ? fine('defOn') : needed('defOff')
  },
  'fix-print-spooler': f => {
    if (num(f.spoolFiles) > 0) return needed('jobs', { n: num(f.spoolFiles) })
    const s = services(f, ['Spooler'], { running: true })
    if (s.state === 'needed') return s
    return num(f.spoolFiles) == null ? unknown('queueUnread') : s
  },
  'fix-search': f => services(f, ['WSearch'], { running: true }),
  'fix-valorant-cfg': f => {
    if (f.vanguard == null) return unknown('unread')
    if (!f.vanguard) return unknown('noVanguard')
    // only a value somebody set to "off" counts: absent values are the Windows default
    if (num(f.sehopOff) === 1 || num(f.sehop) === 0 || String(f.cfg).toUpperCase() === 'OFF') return needed('mitigationOff')
    return f.cfg == null ? unknown('unread') : fine('mitigationOk')
  },
  'fix-valorant-hvci': f => {
    if (f.vanguard == null) return unknown('unread')
    if (!f.vanguard) return unknown('noVanguard')
    // Not "needed": only some Valorant setups require Memory Integrity, and turning it on has a performance cost.
    return num(f.hvci) === 1 ? fine('hvciOn') : unknown('hvciOff')
  },
  'fix-nvidia-cp': () => unknown('launcher'),
}

/** facts (or null) -> { <fix id>: verdict } for every fix in the catalog. */
function verdicts(facts) {
  const out = {}
  for (const f of catalog.FIXES) {
    const rule = RULES[f.id]
    out[f.id] = !rule ? unknown('launcher') : !facts && f.id !== 'fix-nvidia-cp' ? unknown('unread') : rule(facts || {})
  }
  return out
}

/** The check service: one probe at a time, remembered for a minute, forgotten after a fix has run. */
function create(deps) {
  const now = deps.now || (() => Date.now())
  let last = null, inflight = null, gen = 0
  async function check({ force = false } = {}) {
    if (!force && last && now() - last.at < 60000) return last
    if (!inflight) {
      const mine = gen
      const run = (async () => {
        let r = null
        try { r = await deps.runPS(buildScript(), 45000) } catch { r = null }
        const facts = r && r.ok !== false ? parse(r.out) : null
        const res = { ok: !!facts, at: now(), verdicts: verdicts(facts) }
        if (facts && mine === gen) last = res
        return res
      })()
      inflight = run
      run.finally(() => { if (inflight === run) inflight = null })
    }
    return inflight
  }
  return { check, invalidate: () => { gen++; last = null; inflight = null }, cached: () => last }
}

module.exports = { buildScript, parse, verdicts, create, RULES, SERVICES, MARK }
