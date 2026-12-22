'use strict'
// Live state: ONE read-only PowerShell script. It reads what each catalog probe names, plus the facts the page draws (processor topology,
// memory modules, active power plan, VBS state). buildScript() / parse() / evaluate() are pure (unit-tested); index.js runs it through deps.runPS.
// The script only reads (registry, services, powercfg /qh, bcdedit /enum, Get-MMAgent, Get-ProcessMitigation, CIM, GetLogicalProcessorInformationEx).
// bcdedit and BitLocker need administrator rights; without them those readings stay null, which the page words as "not measured".
const catalog = require('./catalog')
const bcd = require('../bcd')

const BOOT_NAMES = ['numproc', 'truncatememory', 'removememory', 'useplatformclock', 'useplatformtick', 'disabledynamictick']
// The translated words for "no", as .NET \uXXXX escapes: the script stays plain ASCII however it reaches PowerShell.
const NO_RX = bcd.NO.replace(/[^\x00-\x7f]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))

const MARK = 'JJCM:'
const psq = s => String(s).replace(/'/g, "''")

function plan(ids) {
  const out = {}
  for (const id of ids || catalog.ids()) {
    const it = catalog.byId[id]
    if (it && it.probe && it.probe.length) out[id] = it.probe
  }
  return out
}

function keyOf(c) {
  if (c.r) return 'r|' + c.r + '|' + c.n
  if (c.s) return 's|' + c.s
  if (c.p) return 'p|' + c.p
  return 'x|' + c.x
}
function readReq(c) {
  const k = keyOf(c)
  if (c.r) return { k, a: 'r', p: c.r, n: c.n }
  if (c.s) return { k, a: 's', p: c.s }
  if (c.p) return { k, a: 'p', p: c.p }
  return { k, a: 'x', p: c.x }
}
function requests(p) {
  const seen = new Map()
  for (const list of Object.values(p)) for (const c of list) seen.set(keyOf(c), readReq(c))
  return [...seen.values()]
}

// Processor topology: one Win32 call. Lines: C|efficiencyClass|group|mask  and  L|3|sizeKB|group|mask
const TOPO_CS = `using System; using System.Runtime.InteropServices; using System.Text;
public static class JjTopo {
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool GetLogicalProcessorInformationEx(int rel, IntPtr buf, ref int len);
  public static string Read() {
    int len = 0; GetLogicalProcessorInformationEx(0xFFFF, IntPtr.Zero, ref len);
    if (len <= 0) return "";
    IntPtr p = Marshal.AllocHGlobal(len);
    try {
      if (!GetLogicalProcessorInformationEx(0xFFFF, p, ref len)) return "";
      StringBuilder sb = new StringBuilder(); int off = 0;
      while (off + 8 <= len) {
        int rel = Marshal.ReadInt32(p, off); int size = Marshal.ReadInt32(p, off + 4);
        if (size <= 0) break;
        if (rel == 0) {
          int eff = Marshal.ReadByte(p, off + 9); int gc = Marshal.ReadInt16(p, off + 30);
          for (int g = 0; g < gc; g++) sb.Append("C|" + eff + "|" + Marshal.ReadInt16(p, off + 40 + g * 16) + "|" + Marshal.ReadInt64(p, off + 32 + g * 16) + "\\n");
        } else if (rel == 2) {
          int level = Marshal.ReadByte(p, off + 8); int kb = Marshal.ReadInt32(p, off + 12) / 1024; int gc = Marshal.ReadInt16(p, off + 38);
          if (level == 3) for (int g = 0; g < gc; g++) sb.Append("L|3|" + kb + "|" + Marshal.ReadInt16(p, off + 48 + g * 16) + "|" + Marshal.ReadInt64(p, off + 40 + g * 16) + "\\n");
        }
        off += size;
      }
      return sb.ToString();
    } finally { Marshal.FreeHGlobal(p); }
  }
}`

function buildScript(p = plan()) {
  const json = psq(JSON.stringify(requests(p)))
  return `$ErrorActionPreference='SilentlyContinue'
$q = '${json}' | ConvertFrom-Json
$o = [ordered]@{}
function PwQ($spec) { $a = $spec -split ' '; $t = (powercfg /qh SCHEME_CURRENT $a[0] $a[1]) -join ' '; $m = [regex]::Matches($t, ':\\s*0x([0-9a-fA-F]+)'); if ($m.Count -ge 2) { [string][Convert]::ToInt64($m[$m.Count - 2].Groups[1].Value, 16) } else { $null } }
$scheme = $null; $g = (powercfg /getactivescheme) -join ' '; if ($g -match '([0-9a-fA-F]{8}-[0-9a-fA-F-]{27})') { $scheme = $matches[1].ToLower() }
$pw = [ordered]@{ max = (PwQ 'SUB_PROCESSOR PROCTHROTTLEMAX'); freq = (PwQ 'SUB_PROCESSOR PROCFREQMAX'); boost = (PwQ 'SUB_PROCESSOR PERFBOOSTMODE') }
# hybrid CPUs have a second pair for the performance cores (the "1" settings): the tighter cap is the one that counts
$m1 = PwQ 'SUB_PROCESSOR PROCTHROTTLEMAX1'; if ($null -ne $m1 -and $null -ne $pw.max -and [int64]$m1 -lt [int64]$pw.max) { $pw.max = $m1 }
$f1 = PwQ 'SUB_PROCESSOR PROCFREQMAX1'; if ($null -ne $f1 -and [int64]$f1 -gt 0 -and $null -ne $pw.freq -and ([int64]$pw.freq -eq 0 -or [int64]$f1 -lt [int64]$pw.freq)) { $pw.freq = $f1 }
$caps = $null
if ($null -ne $pw.max -or $null -ne $pw.freq -or $null -ne $pw.boost) {
  $c = @()
  if ($null -ne $pw.max -and [int64]$pw.max -lt 100) { $c += 'max' }
  if ($null -ne $pw.freq -and [int64]$pw.freq -gt 0) { $c += 'freq' }
  if ($null -ne $pw.boost -and [int64]$pw.boost -eq 0) { $c += 'boost' }
  $caps = if ($c.Count) { $c -join ',' } else { 'none' }
}
$boot = $null
$bl = @(bcdedit /enum '{current}' 2>$null)
if ($bl -match '^osdevice\\s') {
  $boot = [ordered]@{}
  foreach ($n in ${BOOT_NAMES.map(n => `'${n}'`).join(',')}) {
    foreach ($line in $bl) {
      if ($line -match ('^' + $n + '\\s+(\\S.*?)\\s*$')) {
        $v = $matches[1]
        if ($n -like 'use*' -or $n -eq 'disabledynamictick') { $v = if ($v -match '^(${NO_RX})$') { 'no' } else { 'yes' } }
        $boot[$n] = $v
        break
      }
    }
  }
}
$bootLimits = $null; $bootTimers = $null
if ($null -ne $boot) {
  $a = @('numproc','truncatememory','removememory' | Where-Object { $boot.Contains($_) })
  $bootLimits = if ($a.Count) { $a -join ',' } else { 'none' }
  $a = @('useplatformclock','useplatformtick','disabledynamictick' | Where-Object { $boot[$_] -eq 'yes' })
  $bootTimers = if ($a.Count) { $a -join ',' } else { 'none' }
}
foreach ($i in $q) {
  $v = $null
  switch ($i.a) {
    'r' { try { $v = [string](Get-ItemPropertyValue -LiteralPath $i.p -Name $i.n -ErrorAction Stop) } catch { $v = $null } }
    's' { $s = Get-Service -Name $i.p -ErrorAction SilentlyContinue; $v = if ($s) { [string]$s.StartType } else { 'MISSING' } }
    'p' { $v = PwQ $i.p }
    'x' {
      if ($i.p -eq 'memcomp') { $m = Get-MMAgent -ErrorAction SilentlyContinue; $v = if ($m) { [string]$m.MemoryCompression } else { $null } }
      elseif ($i.p -eq 'scheme') { $v = $scheme }
      elseif ($i.p -eq 'hvlaunch') { if ($null -ne $boot) { $v = if (($bl -join ' ') -match 'hypervisorlaunchtype\\s+(\\w+)') { $matches[1].ToLower() } else { 'auto' } } }
      elseif ($i.p -eq 'plancaps') { $v = $caps }
      elseif ($i.p -eq 'bootlimits') { $v = $bootLimits }
      elseif ($i.p -eq 'boottimers') { $v = $bootTimers }
      elseif ($i.p -eq 'pagefile') { $c = Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue; $v = if ($c) { [string]$c.AutomaticManagedPagefile } else { $null } }
      elseif ($i.p -eq 'procmit') { $m = Get-ProcessMitigation -System -ErrorAction SilentlyContinue; $v = if ($m -and $m.CFG) { [string]$m.CFG.Enable } else { $null } }
    }
  }
  $o[$i.k] = $v
}
$f = [ordered]@{ scheme = $scheme; power = $pw; boot = $boot }
$f.admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$pf = @(Get-CimInstance Win32_PageFileUsage -ErrorAction SilentlyContinue)
$mm = Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management' -ErrorAction SilentlyContinue
if ($mm) { $f.pagefile = [ordered]@{ count = $pf.Count; mb = [int](($pf | Measure-Object -Property AllocatedBaseSize -Sum).Sum); configured = @($mm.PagingFiles | Where-Object { $_ }).Count } }
$bv = Get-CimInstance -Namespace root\\CIMV2\\Security\\MicrosoftVolumeEncryption -ClassName Win32_EncryptableVolume -Filter "DriveLetter='$env:SystemDrive'" -ErrorAction SilentlyContinue
if ($bv) { $f.bitlocker = [int]$bv.ProtectionStatus }
try {
  Add-Type -TypeDefinition @'
${TOPO_CS}
'@ -ErrorAction Stop
  $f.topo = @(([JjTopo]::Read()) -split "\\n" | Where-Object { $_ })
} catch { $f.topo = @() }
$cpu = Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue | Select-Object -First 1
if ($cpu) { $f.cpu = [ordered]@{ name = [string]$cpu.Name; baseMHz = [int]$cpu.MaxClockSpeed; cores = [int]$cpu.NumberOfCores; threads = [int]$cpu.NumberOfLogicalProcessors } }
$arr = Get-CimInstance Win32_PhysicalMemoryArray -ErrorAction SilentlyContinue | Select-Object -First 1
$f.slots = if ($arr) { [int]$arr.MemoryDevices } else { 0 }
$f.sticks = @(Get-CimInstance Win32_PhysicalMemory -ErrorAction SilentlyContinue | ForEach-Object { [ordered]@{ slot = [string]$_.DeviceLocator; bank = [string]$_.BankLabel; capGB = [math]::Round($_.Capacity / 1GB); ratedMT = [int]$_.Speed; runMT = [int]$_.ConfiguredClockSpeed; type = [int]$_.SMBIOSMemoryType; part = ([string]$_.PartNumber).Trim() } })
$dg = Get-CimInstance -Namespace root\\Microsoft\\Windows\\DeviceGuard -ClassName Win32_DeviceGuard -ErrorAction SilentlyContinue
$gb = Get-ItemProperty 'HKCU:\\Software\\Microsoft\\GameBar' -ErrorAction SilentlyContinue
if ($gb -and $null -ne $gb.AutoGameModeEnabled) { $f.gameMode = [int]$gb.AutoGameModeEnabled }
if ($dg) { $f.vbs = ($dg.VirtualizationBasedSecurityStatus -eq 2); $f.hvci = (@($dg.SecurityServicesRunning) -contains 2) }
'${MARK}' + ([ordered]@{ r = $o; f = $f } | ConvertTo-Json -Compress -Depth 6)
`
}

/** stdout -> { r: {key: string|null}, f: facts } or null when the script printed nothing usable. */
function parse(out) {
  const line = String(out || '').split(/\r?\n/).reverse().find(l => l.startsWith(MARK))
  if (!line) return null
  try {
    const o = JSON.parse(line.slice(MARK.length))
    if (!o || typeof o !== 'object' || !o.r || typeof o.r !== 'object') return null
    const f = o.f && typeof o.f === 'object' ? o.f : {}
    if (!Array.isArray(f.topo)) f.topo = f.topo ? [String(f.topo)] : []
    if (!Array.isArray(f.sticks)) f.sticks = f.sticks && typeof f.sticks === 'object' ? [f.sticks] : []   // ConvertTo-Json unwraps a one-element array
    return { r: o.r, f }
  } catch { return null }
}

// One probe against one reading -> 'match' | 'miss' | 'na' (service missing) | 'unread'
function check(c, readings) {
  const now = readings[keyOf(c)]
  if (now === undefined) return 'unread'
  if (c.s) {
    if (now === 'MISSING') return 'na'
    if (now === null) return 'unread'
    return String(now).toLowerCase() === String(c.eq).toLowerCase() ? 'match' : 'miss'
  }
  if (c.p || c.x) {
    if (now === null) return 'unread'
    const a = String(now).toLowerCase()
    if ('ne' in c) return a !== String(c.ne).toLowerCase() ? 'match' : 'miss'
    return a === String(c.eq).toLowerCase() ? 'match' : 'miss'
  }
  if (now === null) return 'miss'   // a registry value that is not there is the Windows default
  if (c.eq && typeof c.eq === 'object') {
    const n = Number(now)
    if (!Number.isFinite(n)) return 'miss'
    if ('ge' in c.eq) return n >= c.eq.ge ? 'match' : 'miss'
    if ('le' in c.eq) return n <= c.eq.le ? 'match' : 'miss'
  }
  return String(now) === String(c.eq) ? 'match' : 'miss'
}

/** readings -> { id: { state: 'all'|'some'|'none'|'na'|'unread', values:[{what, want, now, ok}] } } for every id that has a probe. */
function evaluate(readings, p = plan()) {
  const res = {}
  for (const [id, list] of Object.entries(p)) {
    let match = 0, miss = 0, unread = 0
    const values = []
    for (const c of list) {
      const r = readings ? check(c, readings) : 'unread'
      if (r === 'match') match++; else if (r === 'miss') miss++; else if (r === 'unread') unread++
      values.push({ what: label(c), want: wantText(c), now: readings && readings[keyOf(c)] !== undefined ? readings[keyOf(c)] : null, ok: r === 'match' ? true : r === 'miss' ? false : null })
    }
    res[id] = { state: unread && !match && !miss ? 'unread' : !match && !miss ? 'na' : miss === 0 ? 'all' : match === 0 ? 'none' : 'some', values }
  }
  return res
}

function label(c) {
  if (c.r) return c.r.replace(/^HKLM:\\/, 'HKLM\\') + '\\' + c.n
  if (c.s) return 'service ' + c.s
  if (c.p) return 'power ' + c.p.split(' ')[1]
  return { memcomp: 'memory compression', scheme: 'power plan', hvlaunch: 'hypervisor launch', pagefile: 'page file managed by Windows', procmit: 'Control Flow Guard',
    plancaps: 'CPU caps in the power plan', bootlimits: 'boot limits', boottimers: 'forced boot timers' }[c.x] || c.x
}
function wantText(c) {
  if ('ne' in c) return 'not ' + c.ne
  if (c.eq && typeof c.eq === 'object') return 'ge' in c.eq ? '>= ' + c.eq.ge : '<= ' + c.eq.le
  return String(c.eq)
}

module.exports = { MARK, BOOT_NAMES, plan, requests, keyOf, buildScript, parse, check, evaluate, TOPO_CS }
