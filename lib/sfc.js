'use strict'
// sfc prints its result in the Windows display language. Each result has a number in sfc's own message file (%SystemRoot%\System32\<lang>\sfc.exe.mui),
// the same in every language, so the printed text is matched against that file instead of against English. sfc writes UTF-16.
// The first matching row wins. Ids read from sfc.exe.mui on Windows 11.
const MESSAGES = [
  ['pending', 0x4000100D], ['pending', 0x40001007], ['corrupt', 0x4000100B], ['corrupt', 0x40001009], ['corrupt', 0x40001008], ['clean', 0x4000100A],
]

/** PowerShell that runs `sfc <arg>` and leaves clean | corrupt | pending | unknown in $sfc. */
const sfcScript = arg => String.raw`$enc=[Console]::OutputEncoding
try { [Console]::OutputEncoding=[Text.Encoding]::Unicode } catch {}
$sfcText=(& sfc ${arg} 2>&1 | Out-String)
try { [Console]::OutputEncoding=$enc } catch {}
$flat=($sfcText -replace '[\x00\s]','')
Add-Type -Namespace JT -Name Msg -MemberDefinition @'
[DllImport("kernel32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr LoadLibraryExW(string f, IntPtr h, uint flags);
[DllImport("kernel32.dll", CharSet=CharSet.Unicode)] public static extern uint FormatMessageW(uint flags, IntPtr src, uint id, uint lang, System.Text.StringBuilder b, uint n, IntPtr a);
'@
$libs=@(Get-ChildItem (Join-Path $env:SystemRoot 'System32\*\sfc.exe.mui') -EA SilentlyContinue | ForEach-Object { [JT.Msg]::LoadLibraryExW($_.FullName,[IntPtr]::Zero,2) })
$sfc='unknown'
foreach($row in @(${MESSAGES.map(([state, id]) => `@('${state}',${id})`).join(',')})){
  foreach($h in $libs){
    $b=New-Object Text.StringBuilder 2048
    if([JT.Msg]::FormatMessageW(0x0A00,$h,[uint32]$row[1],0,$b,2048,[IntPtr]::Zero)){
      # the first sentence is enough, and the rest holds paths and line breaks
      $first=(($b.ToString() -split '(?<=\.)\s',2)[0] -replace '\s','')
      if($first.Length -gt 12 -and $flat.Contains($first)){ $sfc=$row[0] }
    }
    if($sfc -ne 'unknown'){ break }
  }
  if($sfc -ne 'unknown'){ break }
}`

module.exports = { sfcScript, MESSAGES }
