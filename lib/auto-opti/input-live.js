'use strict'
// Makes the mouse and accessibility values that are in the registry take effect now. Writing the registry alone only counts from
// the next sign-in. Reads and applies; it never writes a value, so it is equally right after an apply and after an undo.

function script() {
  return `Add-Type -Namespace JT -Name InputLive -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)] public struct FLAGS { public int cbSize; public int dwFlags; }
[StructLayout(LayoutKind.Sequential)] public struct FILTER { public int cbSize; public int dwFlags; public int wait; public int delay; public int repeat; public int bounce; }
[DllImport("user32.dll", EntryPoint="SystemParametersInfo")] public static extern bool Arr(int a, int b, int[] c, int d);
[DllImport("user32.dll", EntryPoint="SystemParametersInfo")] public static extern bool Flags(int a, int b, ref FLAGS c, int d);
[DllImport("user32.dll", EntryPoint="SystemParametersInfo")] public static extern bool Filter(int a, int b, ref FILTER c, int d);
'@ -ErrorAction SilentlyContinue
$m = Get-ItemProperty 'HKCU:\\Control Panel\\Mouse' -ErrorAction SilentlyContinue
if ($m) { [void][JT.InputLive]::Arr(0x0004, 0, [int[]]@([int]$m.MouseThreshold1, [int]$m.MouseThreshold2, [int]$m.MouseSpeed), 2) }
foreach ($x in @(@{ k = 'StickyKeys'; set = 0x003B }, @{ k = 'ToggleKeys'; set = 0x0035 })) {
  $f = (Get-ItemProperty ('HKCU:\\Control Panel\\Accessibility\\' + $x.k) -ErrorAction SilentlyContinue).Flags
  if ($null -ne $f) { $s = New-Object JT.InputLive+FLAGS; $s.cbSize = 8; $s.dwFlags = [int]$f; [void][JT.InputLive]::Flags($x.set, 8, [ref]$s, 2) }
}
$f = (Get-ItemProperty 'HKCU:\\Control Panel\\Accessibility\\Keyboard Response' -ErrorAction SilentlyContinue).Flags
if ($null -ne $f) { $s = New-Object JT.InputLive+FILTER; $s.cbSize = 24; if ([JT.InputLive]::Filter(0x0032, 24, [ref]$s, 0)) { $s.dwFlags = [int]$f; [void][JT.InputLive]::Filter(0x0033, 24, [ref]$s, 2) } }`
}

module.exports = { script }
