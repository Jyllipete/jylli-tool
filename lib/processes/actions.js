'use strict'
// Processes tab: the only PowerShell that ends, freezes or resumes a process. Pure: index.js runs it.
// Every process is checked before it is touched: same pid, same program name, same start time (Windows reuses pids), and (except resume)
// its real name against the protected list. One line per process, and the result is read back, never assumed:
//   JJACT:KILLED|pid|name|start      gone afterwards
//   JJACT:FROZEN|pid|name|start      Windows accepted the suspend
//   JJACT:THAWED|pid|name|start      Windows accepted the resume
//   JJACT:GONE|pid                   it was already closed
//   JJACT:MISMATCH|pid|name|start    this pid now belongs to something else: left alone
//   JJACT:PROTECTED|pid|name|start   refused
//   JJACT:DENIED|pid|name|start      Windows refused
//   JJACT:LEFT|pid|name|start        the end request was accepted but it is still running
const protect = require('./protect')

const MARK = 'JJACT:'
const MODES = ['kill', 'freeze', 'thaw']
const MAX_ITEMS = 100
const psq = s => "'" + String(s).replace(/['‘’‚‛]/g, '$&$&') + "'"

/** items: [{ pid, name?, st? }] (name = process name without .exe, st = start FILETIME string). Throws on an unknown mode. */
function actionScript(mode, items) {
  if (!MODES.includes(mode)) throw new Error('bad-mode')
  const payload = JSON.stringify((items || []).slice(0, MAX_ITEMS).map(x => ({
    id: Number.isInteger(Number(x.pid)) && Number(x.pid) > 4 ? Number(x.pid) : 0,
    name: protect.stem(x.name).slice(0, 260),
    st: /^\d{1,20}$/.test(String(x.st || '')) ? String(x.st) : '',
  })).filter(x => x.id))
  const deny = JSON.stringify(protect.NAMES)
  return `$ErrorActionPreference = 'SilentlyContinue'
$items = ConvertFrom-Json ${psq(payload)}
$deny = ConvertFrom-Json ${psq(deny)}
$mode = ${psq(mode)}
if ($mode -ne 'kill' -and -not ('JJProc.Native' -as [type])) {
  Add-Type -Namespace JJProc -Name Native -MemberDefinition @'
[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h);
[DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr h);
'@
}
foreach ($i in @($items)) {
  if (-not $i) { continue }
  $p = Get-Process -Id $i.id -EA SilentlyContinue
  if (-not $p) { '${MARK}GONE|' + $i.id; continue }
  $name = $p.ProcessName.ToLower()
  $st = ''; try { $st = $p.StartTime.ToFileTimeUtc().ToString() } catch {}
  $tail = '|' + $i.id + '|' + $p.ProcessName + '|' + $st
  if (($i.name -and $name -ne $i.name) -or ($i.st -and $st -and $st -ne $i.st)) { '${MARK}MISMATCH' + $tail; continue }
  if ($mode -ne 'thaw' -and ($i.id -le 4 -or $deny -contains $name -or $name -like 'jylli*')) { '${MARK}PROTECTED' + $tail; continue }
  try {
    if ($mode -eq 'kill') {
      Stop-Process -InputObject $p -Force -ErrorAction Stop
      $gone = $false
      for ($t = 0; $t -lt 30; $t++) {
        $q = Get-Process -Id $i.id -EA SilentlyContinue
        $qs = ''; if ($q) { try { $qs = $q.StartTime.ToFileTimeUtc().ToString() } catch {} }
        if (-not $q -or ($st -and $qs -and $qs -ne $st)) { $gone = $true; break }
        Start-Sleep -Milliseconds 100
      }
      if ($gone) { '${MARK}KILLED' + $tail } else { '${MARK}LEFT' + $tail }
    } else {
      $h = $p.Handle
      if (-not $h) { '${MARK}DENIED' + $tail; continue }
      if ($mode -eq 'freeze') { $r = [JJProc.Native]::NtSuspendProcess($h) } else { $r = [JJProc.Native]::NtResumeProcess($h) }
      if ($null -ne $r -and $r -eq 0) { if ($mode -eq 'freeze') { '${MARK}FROZEN' + $tail } else { '${MARK}THAWED' + $tail } }
      else { '${MARK}DENIED' + $tail }
    }
  } catch {
    if (Get-Process -Id $i.id -EA SilentlyContinue) { '${MARK}DENIED' + $tail } else { '${MARK}GONE|' + $i.id }
  }
}
`
}

/** stdout -> Map pid -> { status, name, st } */
function parse(out) {
  const res = new Map()
  for (const line of String(out || '').split(/\r?\n/)) {
    const m = /^JJACT:(KILLED|FROZEN|THAWED|GONE|MISMATCH|PROTECTED|DENIED|LEFT)\|(\d+)(?:\|([^|]*)\|(\d*))?$/.exec(line.trim())
    if (m) res.set(Number(m[2]), { status: m[1].toLowerCase(), name: m[3] || '', st: m[4] || '' })
  }
  return res
}

module.exports = { actionScript, parse, MODES, MAX_ITEMS, MARK }
