'use strict'
// ONE read-only PowerShell scan for the BIOS tab. It only reads (CIM, registry, the firmware tables, the Windows event log, nvidia-smi).
// Each source sits in its own try block so one missing class never blanks the rest. buildScript() and parse() are pure; the service runs it.
// The identity fields keep the shape lib/bios/identity.js expects.
const smbios = require('./smbios')

const MARK = 'JJBIOS:'

const FW_CS = `using System; using System.Runtime.InteropServices; using System.Text;
public static class JjFirmware {
  [DllImport("kernel32.dll")] static extern uint GetSystemFirmwareTable(uint sig, uint id, byte[] buf, uint size);
  [DllImport("kernel32.dll")] static extern uint EnumSystemFirmwareTables(uint sig, byte[] buf, uint size);
  [DllImport("kernel32.dll")] public static extern bool GetFirmwareType(ref uint t);
  public static string Smbios() {
    uint n = GetSystemFirmwareTable(0x52534D42, 0, null, 0); if (n == 0 || n > 1048576) return null;
    byte[] b = new byte[n]; if (GetSystemFirmwareTable(0x52534D42, 0, b, n) == 0) return null;
    return Convert.ToBase64String(b);
  }
  public static string[] Acpi() {
    uint n = EnumSystemFirmwareTables(0x41435049, null, 0); if (n == 0 || n > 65536) return new string[0];
    byte[] b = new byte[n]; EnumSystemFirmwareTables(0x41435049, b, n);
    string[] r = new string[n / 4];
    for (int i = 0; i < r.Length; i++) r[i] = Encoding.ASCII.GetString(b, i * 4, 4);
    return r;
  }
}`

function buildScript() {
  return `$ErrorActionPreference='SilentlyContinue'
function T($sb) { try { & $sb } catch { $null } }
$o = [ordered]@{}
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$o.elevated = $admin
try {
  Add-Type -TypeDefinition @'
${FW_CS}
'@ -ErrorAction Stop
  $o.smbiosB64 = [JjFirmware]::Smbios()
  $o.acpi = @([JjFirmware]::Acpi())
  $ft = [uint32]0; if ([JjFirmware]::GetFirmwareType([ref]$ft)) { $o.fwType = [int]$ft }
} catch {}
$b = T { Get-CimInstance Win32_BIOS | Select-Object -First 1 }
$bb = T { Get-CimInstance Win32_BaseBoard | Select-Object -First 1 }
$cs = T { Get-CimInstance Win32_ComputerSystem | Select-Object -First 1 }
$csp = T { Get-CimInstance Win32_ComputerSystemProduct | Select-Object -First 1 }
$enc = T { Get-CimInstance Win32_SystemEnclosure | Select-Object -First 1 }
$os = T { Get-CimInstance Win32_OperatingSystem | Select-Object -First 1 }
$reg = T { Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\BIOS' -ErrorAction Stop }
$pe = (T { Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control' -ErrorAction Stop }).PEFirmwareType
if ($pe -eq $null) { $pe = $o.fwType }
$o.uefi = $(if ($pe -ne $null) { $pe -eq 2 } else { $null })
$sb = (T { Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\SecureBoot\\State' -ErrorAction Stop }).UEFISecureBootEnabled
$o.secureBoot = $(if ($sb -ne $null) { [int]$sb -eq 1 } else { $null })
$sv = T { Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\SecureBoot\\Servicing' -ErrorAction Stop }
if ($sv) { $o.sbCert = [ordered]@{ status = [string]$sv.UEFICA2023Status; error = $(if ($sv.UEFICA2023Error -ne $null) { [int64]$sv.UEFICA2023Error } else { $null }) } }
$rd = [ordered]@{}
foreach ($n in 'BIOSVendor','BIOSVersion','BIOSReleaseDate','BaseBoardManufacturer','BaseBoardProduct','SystemManufacturer','SystemProductName','SystemFamily','SystemSKU') { if ($reg -and $reg.$n -ne $null) { $rd[$n] = [string]$reg.$n } }
$o.reg = $rd
$o.cim = [ordered]@{ biosVendor=$b.Manufacturer; biosVersion=$b.SMBIOSBIOSVersion; biosDate=$(if ($b.ReleaseDate) { $b.ReleaseDate.ToString('yyyy-MM-dd') } else { '' })
  boardVendor=$bb.Manufacturer; board=$bb.Product; boardVersion=$bb.Version; systemVendor=$cs.Manufacturer; systemModel=$cs.Model; family=$cs.SystemFamily; sku=$cs.SystemSKUNumber
  productVendor=$csp.Vendor; productName=$csp.Name }
$o.chassis = $(if ($enc) { @($enc.ChassisTypes) } else { @() })
$o.smbios = $(if ($b -and $b.SMBIOSMajorVersion -ne $null) { '' + $b.SMBIOSMajorVersion + '.' + $b.SMBIOSMinorVersion } else { $null })
$o.pcSystemType = $(if ($cs) { [int]$cs.PCSystemType } else { $null })
$o.hypervisorPresent = $(if ($cs) { [bool]$cs.HypervisorPresent } else { $null })
$o.lastBoot = $(if ($os -and $os.LastBootUpTime) { [int64]([DateTimeOffset]$os.LastBootUpTime).ToUnixTimeMilliseconds() } else { $null })
$o.build = $(if ($os) { [int]$os.BuildNumber } else { $null })
$c = T { Get-CimInstance Win32_Processor | Select-Object -First 1 }
if ($c) {
  $o.cpu = [ordered]@{ name=([string]$c.Name).Trim(); vendor=[string]$c.Manufacturer; baseMHz=[int]$c.MaxClockSpeed; cores=[int]$c.NumberOfCores; coresEnabled=$c.NumberOfEnabledCore; threads=[int]$c.NumberOfLogicalProcessors; virtFw=$c.VirtualizationFirmwareEnabled }
  $cp = T { Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0' -ErrorAction Stop }
  if ($cp.'Update Revision') { $o.cpu.revision = @($cp.'Update Revision' | ForEach-Object { [int]$_ }) }
}
# what Windows says each logical processor can do (processor power event 55, written at every boot)
$ev = T { Get-WinEvent -FilterHashtable @{ LogName='System'; ProviderName='Microsoft-Windows-Kernel-Processor-Power'; Id=55 } -MaxEvents 128 -ErrorAction Stop }
if ($ev) {
  $seen = @{}; $rows = @()
  foreach ($e in $ev) {
    $d = @{}; foreach ($x in ([xml]$e.ToXml()).Event.EventData.Data) { $d[$x.Name] = $x.'#text' }
    $k = $d.Group + ':' + $d.Number
    if ($seen.ContainsKey($k)) { continue }
    $seen[$k] = $true
    $rows += ,@([int]$d.MaximumPerformancePercent, [int]$d.PerformanceImplementation, [int]$d.NominalFrequency)
  }
  $o.perf = @($rows)
}
$o.ramCim = @(T { Get-CimInstance Win32_PhysicalMemory | ForEach-Object { [ordered]@{ slot=[string]$_.DeviceLocator; bank=[string]$_.BankLabel; mb=[int]($_.Capacity / 1MB); speedMT=[int]$_.Speed; configuredMT=[int]$_.ConfiguredClockSpeed; typeCode=[int]$_.SMBIOSMemoryType; part=([string]$_.PartNumber).Trim(); mV=$_.ConfiguredVoltage } } })
$o.gpus = @(T { Get-CimInstance Win32_VideoController | ForEach-Object { [ordered]@{ name=[string]$_.Name; pnp=([string]$_.PNPDeviceID) -replace '^(PCI\\\\VEN_[0-9A-F]{4}&DEV_[0-9A-F]{4}).*$','$1' } } })
$smi = (Get-Command nvidia-smi.exe -ErrorAction SilentlyContinue).Source
if (-not $smi -and (Test-Path "$env:SystemRoot\\System32\\nvidia-smi.exe")) { $smi = "$env:SystemRoot\\System32\\nvidia-smi.exe" }
if ($smi) {
  $txt = (& $smi -q -d MEMORY 2>$null) -join [char]10
  $bar = [regex]::Match($txt, 'BAR1 Memory Usage\\s+Total\\s*:\\s*(\\d+)\\s*MiB')
  $fb = [regex]::Match($txt, 'FB Memory Usage\\s+Total\\s*:\\s*(\\d+)\\s*MiB')
  $q = (& $smi --query-gpu=name,pcie.link.gen.max,pcie.link.gen.gpumax,pcie.link.gen.hostmax,pcie.link.width.current,pcie.link.width.max --format=csv,noheader,nounits 2>$null | Select-Object -First 1)
  $o.smi = [ordered]@{ bar1MiB=$(if ($bar.Success) { [int]$bar.Groups[1].Value } else { $null }); fbMiB=$(if ($fb.Success) { [int]$fb.Groups[1].Value } else { $null }); link=[string]$q }
}
$dg = T { Get-CimInstance -Namespace root\\Microsoft\\Windows\\DeviceGuard -ClassName Win32_DeviceGuard -ErrorAction Stop }
if ($dg) { $o.vbs = [int]$dg.VirtualizationBasedSecurityStatus; $o.hvci = (@($dg.SecurityServicesRunning) -contains 2) }
if ($admin) { $t = T { Get-Tpm -ErrorAction Stop }; if ($t) { $o.tpm = [ordered]@{ present=[bool]$t.TpmPresent; ready=[bool]$t.TpmReady } } }
$sp = T { Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power' -ErrorAction Stop }
if ($sp) { $o.postMs = $sp.FwPOSTTime; $o.fastStartup = $sp.HiberbootEnabled }
$o.battery = [bool](T { Get-CimInstance Win32_Battery | Select-Object -First 1 })
$svc = @{}; foreach ($s in @(Get-Service -Name 'vgc','EasyAntiCheat','EasyAntiCheat_EOS','BEService','FACEIT','vmcompute','vmms','LxssManager','WslService','com.docker.service' -ErrorAction SilentlyContinue)) { $svc[$s.Name] = [string]$s.StartType }
$o.services = $svc
'${MARK}' + ($o | ConvertTo-Json -Compress -Depth 6)
`
}

const arr = v => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v])

/** stdout -> the raw scan (tables parsed, the base64 blob dropped) or null when the script printed nothing usable. */
function parse(out) {
  const line = String(out || '').split(/\r?\n/).reverse().find(l => l.startsWith(MARK))
  if (!line) return null
  let o
  try { o = JSON.parse(line.slice(MARK.length)) } catch { return null }
  if (!o || typeof o !== 'object') return null
  let tables = null
  if (typeof o.smbiosB64 === 'string') { try { tables = smbios.parse(Buffer.from(o.smbiosB64, 'base64')) } catch {} }
  delete o.smbiosB64   // holds serial numbers; only the parsed fields go on
  o.tables = tables
  o.acpi = arr(o.acpi).map(String)
  o.ramCim = arr(o.ramCim).filter(x => x && typeof x === 'object')
  o.gpus = arr(o.gpus).filter(x => x && typeof x === 'object')
  // [[max %, implementation, nominal MHz]]; a single row comes through unwrapped
  const perf = arr(o.perf)
  o.perf = perf.length === 3 && typeof perf[0] === 'number' ? [perf] : perf.filter(Array.isArray)
  o.virtFw = o.cpu && typeof o.cpu.virtFw === 'boolean' ? o.cpu.virtFw : null
  return o
}

module.exports = { MARK, buildScript, parse }
