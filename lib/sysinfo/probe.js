'use strict'
// The one hardware read of the boot scan: a single read-only PowerShell that prints a line per part as it is read
// (`JJSYS:{"k":"cpu",...}`), so the loading screen can show each part the moment it answers. Before this the same facts took about
// fifteen PowerShell starts and over 10 s. Everything below the script is pure and unit-tested (test/sysinfo-probe.test.js).

const PREFIX = 'JJSYS:'
const GPU_CLASS = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'

// Order = what the screen wants first. Each block stands alone: one that throws prints nothing and the rest still run.
const SCRIPT = `$ErrorActionPreference = 'SilentlyContinue'
function Say($o) { [Console]::Out.WriteLine('${PREFIX}' + (ConvertTo-Json -InputObject $o -Compress -Depth 4)); [Console]::Out.Flush() }
try { Say @{ k='admin'; v=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) } } catch {}
try { $c = @(Get-CimInstance Win32_Processor -Property Name,NumberOfCores,NumberOfLogicalProcessors,MaxClockSpeed)
  if ($c.Count) { Say @{ k='cpu'; cores=($c | Measure-Object NumberOfCores -Sum).Sum; threads=($c | Measure-Object NumberOfLogicalProcessors -Sum).Sum; mhz=$c[0].MaxClockSpeed } } } catch {}
try { $m = @(Get-CimInstance Win32_PhysicalMemory -Property Capacity,ConfiguredClockSpeed,Speed,SMBIOSMemoryType)
  if ($m.Count) { Say @{ k='ram'; sticks=@($m | ForEach-Object { @{ b=$_.Capacity; clock=$_.ConfiguredClockSpeed; spd=$_.Speed; type=$_.SMBIOSMemoryType } }) } } } catch {}
try { $reg = @(Get-ChildItem '${GPU_CLASS}' | Where-Object { $_.PSChildName -match '^\\d{4}$' } | ForEach-Object {
    $p = Get-ItemProperty $_.PSPath
    $q = $p.'HardwareInformation.qwMemorySize'; $r = $p.'HardwareInformation.MemorySize'
    if ($r -is [byte[]]) { $b = [byte[]]::new(8); [Array]::Copy($r, $b, [Math]::Min($r.Length, 8)); $r = [BitConverter]::ToUInt64($b, 0) }
    @{ name=$p.DriverDesc; id=$p.MatchingDeviceId; driver=$p.DriverVersion; qw=$q; dw=$r } })
  $vc = @(Get-CimInstance Win32_VideoController -Property Name,DriverVersion,AdapterRAM,PNPDeviceID | ForEach-Object { @{ name=$_.Name; driver=$_.DriverVersion; ram=$_.AdapterRAM; id=$_.PNPDeviceID } })
  Say @{ k='gpu'; cards=$vc; reg=$reg } } catch {}
try { $b = Get-CimInstance Win32_BaseBoard -Property Manufacturer,Product; $bi = Get-CimInstance Win32_BIOS -Property SMBIOSBIOSVersion
  Say @{ k='board'; maker=$b.Manufacturer; product=$b.Product; bios=$bi.SMBIOSBIOSVersion } } catch {}
try { $o = Get-CimInstance Win32_OperatingSystem -Property Caption,BuildNumber
  Say @{ k='os'; caption=$o.Caption; build=$o.BuildNumber; laptop=[bool](Get-CimInstance Win32_Battery -Property DeviceID) } } catch {}
try { $drive = New-Object IO.DriveInfo($env:SystemDrive)
  $ns = 'root/Microsoft/Windows/Storage'
  $part = Get-CimInstance -Namespace $ns -ClassName MSFT_Partition -Property DriveLetter,DiskNumber | Where-Object { "$($_.DriveLetter)" -eq $env:SystemDrive.Substring(0,1) } | Select-Object -First 1
  $disks = @(Get-CimInstance -Namespace $ns -ClassName MSFT_PhysicalDisk -Property DeviceId,FriendlyName,BusType,MediaType,Size | ForEach-Object {
    @{ name=$_.FriendlyName; bus=$_.BusType; media=$_.MediaType; size=$_.Size; system=($null -ne $part -and "$($_.DeviceId)" -eq "$($part.DiskNumber)") } })
  $all = @(Get-CimInstance Win32_DiskDrive -Property Model,Size | ForEach-Object { @{ name=$_.Model; size=$_.Size } })
  Say @{ k='disk'; disks=$disks; drives=$all; total=$drive.TotalSize; free=$drive.TotalFreeSpace } } catch {}
Say @{ k='end' }
`

const num = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0 }
const text = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim()
const list = v => (Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : [])
const GB = 1024 ** 3
// Win32 reports these for firmware that filled nothing in; showing them would be noise.
const JUNK = /^(to be filled by o\.?e\.?m\.?|default string|system manufacturer|system product name|not applicable|none|unknown|o\.?e\.?m\.?)$/i
const clean = v => (JUNK.test(text(v)) ? '' : text(v))

const RAM_TYPES = { 18: 'DDR', 19: 'DDR', 20: 'DDR2', 21: 'DDR2', 22: 'DDR2 FB', 24: 'DDR3', 26: 'DDR4', 29: 'LPDDR3', 34: 'DDR5', 35: 'LPDDR5' }

/** NVIDIA prints 621.47 where Windows says 32.0.16.2147 (the last five digits of the last two groups). Others stay as they are. */
function driverText(version, name) {
  const v = text(version)
  if (!/nvidia|geforce|quadro|rtx|gtx/i.test(name || '')) return v
  const m = /^\d+\.\d+\.(\d+)\.(\d+)$/.exec(v)
  if (!m) return v
  const d = (m[1] + m[2].padStart(4, '0')).slice(-5)
  return d.length === 5 ? d.slice(0, 3) + '.' + d.slice(3) : v
}

/** Display adapters that are not a graphics card (Windows' fallback driver, remote and virtual displays). */
const FAKE_GPU = /basic|remote|virtual|mirror|parsec|meta |citrix|indirect|idd\b/i

/**
 * The graphics card to show: the real one with the most own memory. VRAM and driver always come from that same card.
 * A PC with no real card (driver missing, virtual machine) gets the name Windows gives its adapter, without VRAM or driver.
 */
function pickGpu(cards, reg) {
  const keyOf = id => { const m = /ven_([0-9a-f]{4})&dev_([0-9a-f]{4})/i.exec(id || ''); return m ? (m[1] + m[2]).toLowerCase() : '' }
  const out = list(cards).filter(c => text(c.name) && !FAKE_GPU.test(c.name)).map(c => {
    const r = list(reg).find(x => keyOf(x.id) && keyOf(x.id) === keyOf(c.id)) || list(reg).find(x => text(x.name) === text(c.name)) || {}
    // qwMemorySize is the 64-bit truth; the 32-bit values stop at 4 GB, where they say ~4095 MB for any larger card
    const bytes = num(r.qw) || num(r.dw) || num(c.ram)
    let vramMB = Math.floor(bytes / (1024 ** 2))
    if (!num(r.qw) && (vramMB === 4095 || vramMB === 4096 || vramMB === 4093)) vramMB = 0
    return { name: text(c.name), driverRaw: text(c.driver || r.driver), vramMB: vramMB >= 512 ? vramMB : 0, capped: !num(r.qw) && bytes >= 4 * GB - 4 * 1024 ** 2 }
  })
  out.sort((a, b) => b.vramMB - a.vramMB)
  const best = out[0]
  if (best) return { gpu: best.name, vramMB: best.vramMB, gpuDriver: driverText(best.driverRaw, best.name), gpus: out.map(c => c.name) }
  const names = list(cards).map(c => text(c.name)).filter(Boolean)
  const stand = names.find(n => /basic/i.test(n)) || names[0]
  return stand ? { gpu: stand, vramMB: 0, gpuDriver: '', gpus: [] } : null
}

/** One parsed line -> the sysInfo fields it fills ({} when it holds nothing usable). */
function fields(msg) {
  const out = {}
  if (!msg || typeof msg !== 'object') return out
  const set = (k, v) => { if (v) out[k] = v }
  if (msg.k === 'admin') { if (typeof msg.v === 'boolean') out.isAdmin = msg.v }
  else if (msg.k === 'cpu') { set('cpuPhysical', num(msg.cores)); set('cpuThreads', num(msg.threads)); set('cpuSpeed', num(msg.mhz)) }
  else if (msg.k === 'ram') {
    const sticks = list(msg.sticks).filter(s => num(s.b))
    if (!sticks.length) return out
    out.sticks = sticks.map(s => Math.round(num(s.b) / GB))
    out.ramGB = Math.round(sticks.reduce((a, s) => a + num(s.b), 0) / GB)   // installed, not what Windows has left over
    set('ramSpeed', Math.max(0, ...sticks.map(s => num(s.clock))))
    set('ramHz', num(sticks[0].spd))
    set('ramType', RAM_TYPES[num(sticks[0].type)])
    const speed = out.ramSpeed || out.ramHz
    if (out.ramType && speed) out.ramSpec = `${out.ramType}-${speed}`
  } else if (msg.k === 'gpu') Object.assign(out, pickGpu(msg.cards, msg.reg) || {})
  else if (msg.k === 'board') {
    set('board', [clean(msg.maker), clean(msg.product)].filter(Boolean).join(' '))
    set('biosVersion', clean(msg.bios))
  } else if (msg.k === 'os') {
    set('osCaption', text(msg.caption)); set('osBuild', text(msg.build))
    if (typeof msg.laptop === 'boolean') out.isLaptop = msg.laptop
  } else if (msg.k === 'disk') {
    const disks = list(msg.disks), sys = disks.find(d => d.system) || (disks.length === 1 ? disks[0] : null)
    const nvme = d => Number(d.bus) === 17 || /nvme/i.test(d.name || '')
    if (sys) {
      set('diskModel', clean(sys.name))
      out.diskType = nvme(sys) ? 'NVMe SSD' : Number(sys.media) === 4 ? 'SSD' : Number(sys.media) === 3 ? 'HDD' : 'SSD/HDD'
    }
    if (disks.length) out.nvme = disks.some(nvme)
    // the largest drive's size is part of the PC's signature (it has been since the first version), so it stays apart from the system drive
    const sizes = list(msg.drives).map(d => num(d.size)).filter(Boolean)
    if (sizes.length) out.diskSizeGB = Math.round(Math.max(...sizes) / GB)
    const total = num(msg.total), free = Number(msg.free)
    if (total && Number.isFinite(free)) { out.diskTotalGB = Math.floor(total / GB); out.diskUsedGB = Math.floor((total - free) / GB) }
  }
  return out
}

/** A stdout stream cut anywhere -> whole messages. Lines that are not ours, or broken, are skipped. */
function createParser(onMessage) {
  let rest = ''
  const line = l => {
    const at = l.indexOf(PREFIX)
    if (at < 0) return
    let msg
    try { msg = JSON.parse(l.slice(at + PREFIX.length).trim()) } catch { return }
    if (msg && typeof msg.k === 'string') onMessage(msg)
  }
  return {
    push(chunk) { rest += String(chunk); const parts = rest.split('\n'); rest = parts.pop(); parts.forEach(line) },
    end() { if (rest) line(rest); rest = '' },
  }
}

module.exports = { SCRIPT, PREFIX, createParser, fields, pickGpu, driverText }
