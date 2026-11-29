'use strict'
// What Windows says about one driver file: maker, description, version and file date, read from the file itself. Read only. Pure;
// index.js runs the script. The file name is checked against a strict pattern before it goes anywhere near a script.

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,70}\.(sys|dll|exe)$/i
const MARK = 'JJLATDRV:'
const valid = name => NAME_RE.test(String(name || '')) && !String(name).includes('..')

function script(name) {
  if (!valid(name)) throw new Error('bad file name')
  return `$ErrorActionPreference='SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$n = '${name}'
$p = @("$env:SystemRoot\\System32\\drivers\\$n", "$env:SystemRoot\\System32\\$n") | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $p) {
  $d = Get-CimInstance Win32_SystemDriver | Where-Object { $_.PathName -like "*\\$n" } | Select-Object -First 1
  if ($d) { $p = $d.PathName -replace '^\\\\\\?\\?\\\\', '' -replace '^\\\\SystemRoot', $env:SystemRoot }
}
if ($p -and (Test-Path -LiteralPath $p)) {
  $f = Get-Item -LiteralPath $p
  $v = $f.VersionInfo
  Write-Output ('${MARK}' + ([ordered]@{ company = $v.CompanyName; description = $v.FileDescription; version = ($v.FileMajorPart, $v.FileMinorPart, $v.FileBuildPart, $v.FilePrivatePart -join '.'); date = $f.LastWriteTimeUtc.ToString('yyyy-MM-dd'); path = $f.FullName } | ConvertTo-Json -Compress))
} else { Write-Output '${MARK}null' }`
}

const clean = v => String(v == null ? '' : v).replace(/[®©™]|\((?:R|C|TM)\)/gi, '').replace(/\s+/g, ' ').trim().slice(0, 200)

/** { company, description, version, date, path } with empty strings for what the file does not say; { missing: true }; or null when unread. */
function parse(out) {
  const line = String(out || '').split(/\r?\n/).find(l => l.startsWith(MARK))
  if (!line) return null
  let o
  try { o = JSON.parse(line.slice(MARK.length)) } catch { return null }
  if (o === null) return { missing: true }
  return { company: clean(o.company), description: clean(o.description), version: /^0\.0\.0\.0$/.test(o.version) ? '' : clean(o.version), date: /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : '', path: clean(o.path) }
}

module.exports = { MARK, valid, script, parse }
