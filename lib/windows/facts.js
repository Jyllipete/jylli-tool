'use strict'
// "This Windows": version, build, edition, when it started, the newest installed update and whether a restart is pending.
// One read-only script, run together with the switch probe. A value that cannot be read is null and the page leaves it out.

const MARK = 'JJFACT:'

// Home and Pro end of servicing, from Microsoft Learn "Windows 11 Home and Pro" lifecycle (read 2026-12-22). Other editions have other dates.
const SUPPORT_END = { '23H2': '2025-11-11', '24H2': '2026-10-13', '25H2': '2027-10-12', '26H1': '2028-03-14', '26H2': '2028-10-09' }

function script() {
  return `$f = [ordered]@{}
$cv = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion' -ErrorAction SilentlyContinue
if ($cv) { $f.version = [string]$cv.DisplayVersion; $f.build = [string]$cv.CurrentBuildNumber; $f.ubr = [string]$cv.UBR; $f.edition = [string]$cv.EditionID }
$h = Get-HotFix -ErrorAction SilentlyContinue | Where-Object { $_.InstalledOn } | Sort-Object InstalledOn | Select-Object -Last 1
if ($h) { $f.updateAt = $h.InstalledOn.ToString('yyyy-MM-dd') }
$f.restartPending = [bool]((Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired') -or (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending'))
'${MARK}' + ($f | ConvertTo-Json -Compress)
`
}

/** stdout -> raw facts, or null. */
function parse(out) {
  const line = String(out || '').split(/\r?\n/).reverse().find(l => l.startsWith(MARK))
  if (!line) return null
  try { const o = JSON.parse(line.slice(MARK.length)); return o && typeof o === 'object' ? o : null } catch { return null }
}

/** raw + boot time -> what the page shows. */
function describe(raw, { bootAt = null, now = Date.now() } = {}) {
  if (!raw) return null
  const str = v => (typeof v === 'string' && v.trim() ? v.trim() : null)
  const build = str(raw.build), ubr = str(raw.ubr), version = str(raw.version), edition = str(raw.edition)
  const homePro = !!edition && /^(Core|Professional)/i.test(edition)
  const end = homePro && version && SUPPORT_END[version.toUpperCase()] ? SUPPORT_END[version.toUpperCase()] : null
  return {
    name: build ? (Number(build) >= 22000 ? 'Windows 11' : 'Windows 10') : null,
    version, edition, build: build ? build + (ubr ? '.' + ubr : '') : null,
    supportEnd: end, supportOver: end ? now > Date.parse(end + 'T23:59:59') : false,
    updateAt: str(raw.updateAt), restartPending: raw.restartPending === true, bootAt: bootAt || null,
  }
}

module.exports = { MARK, SUPPORT_END, script, parse, describe }
