'use strict'
// Windows animations and transparency, live. Writing UserPreferencesMask alone only counts from the next sign-in, and only Windows
// knows which bits to flip, so:
//   animationsOff()  asks Windows to switch the effects off (SystemParametersInfo), then re-writes the values Windows just stored
//                    through Set-ItemProperty, after putting the old bytes back, so the journal records the exact before and after.
//   sync()           reads the registry and applies it to the running session; writes nothing, so it is right after an apply and an undo.

// name, SPI_SET code, byte of UserPreferencesMask, bit
const EFFECTS = [
  ['menu', 0x1003, 0, 0x02], ['combo', 0x1005, 0, 0x04], ['list', 0x1007, 0, 0x08], ['menuFade', 0x1013, 1, 0x02],
  ['selectionFade', 0x1015, 1, 0x04], ['tooltip', 0x1017, 1, 0x08], ['tooltipFade', 0x1019, 1, 0x10], ['clientArea', 0x1043, 4, 0x02],
]

const TYPE = `Add-Type -Namespace JT -Name Fx -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)] public struct ANIM { public uint cbSize; public int min; }
[DllImport("user32.dll", EntryPoint="SystemParametersInfo")] public static extern bool Set(uint a, uint u, IntPtr p, uint f);
[DllImport("user32.dll", EntryPoint="SystemParametersInfo")] public static extern bool Anim(uint a, uint u, ref ANIM p, uint f);
[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, string l, uint f, uint t, out IntPtr r);
'@ -ErrorAction SilentlyContinue`

const DESKTOP = 'HKCU:\\Control Panel\\Desktop'
const METRICS = DESKTOP + '\\WindowMetrics'
const setEffect = (code, on, flags) => `[void][JT.Fx]::Set(${code}, 0, [IntPtr]${on}, ${flags})`
const setMin = (on, flags) => `$a = New-Object JT.Fx+ANIM; $a.cbSize = 8; $a.min = ${on}; [void][JT.Fx]::Anim(0x0049, 8, [ref]$a, ${flags})`

/** 3 = write the user profile and tell running windows. */
function animationsOff() {
  return `${TYPE}
$d = '${DESKTOP}'; $w = '${METRICS}'
$maskBefore = (Get-ItemProperty -Path $d -Name UserPreferencesMask -ErrorAction SilentlyContinue).UserPreferencesMask
$minBefore = (Get-ItemProperty -Path $w -Name MinAnimate -ErrorAction SilentlyContinue).MinAnimate
${EFFECTS.map(e => setEffect(e[1], 0, 3)).join('\n')}
${setMin(0, 3)}
$maskAfter = (Get-ItemProperty -Path $d -Name UserPreferencesMask -ErrorAction SilentlyContinue).UserPreferencesMask
if ($maskBefore -and $maskAfter) {
  [Microsoft.Win32.Registry]::SetValue('HKEY_CURRENT_USER\\Control Panel\\Desktop', 'UserPreferencesMask', [byte[]]$maskBefore, 'Binary')
  Set-ItemProperty -Path $d -Name UserPreferencesMask -Value ([byte[]]$maskAfter) -Type Binary -Force
}
if ($null -ne $minBefore) { [Microsoft.Win32.Registry]::SetValue('HKEY_CURRENT_USER\\Control Panel\\Desktop\\WindowMetrics', 'MinAnimate', [string]$minBefore, 'String') }
Set-ItemProperty -Path $w -Name MinAnimate -Value '0' -Type String -Force`
}

/** The built-in restore: Windows' own defaults (all effects on). Journal undo puts the exact old values back instead. */
function animationsDefault() {
  return `${TYPE}
${EFFECTS.map(e => setEffect(e[1], 1, 3)).join('\n')}
${setMin(1, 3)}
Set-ItemProperty -Path '${METRICS}' -Name MinAnimate -Value '1' -Type String -Force`
}

/** 2 = tell running windows, write nothing. Also announces a theme change, which is how transparency takes effect at once. */
function sync() {
  return `${TYPE}
$m = (Get-ItemProperty -Path '${DESKTOP}' -Name UserPreferencesMask -ErrorAction SilentlyContinue).UserPreferencesMask
if ($m -and $m.Count -ge 5) {
${EFFECTS.map(e => `  [void][JT.Fx]::Set(${e[1]}, 0, [IntPtr][int](($m[${e[2]}] -band ${e[3]}) -ne 0), 2)`).join('\n')}
}
$min = (Get-ItemProperty -Path '${METRICS}' -Name MinAnimate -ErrorAction SilentlyContinue).MinAnimate
if ($null -ne $min) { ${setMin('[int]$min', 2)} }
$r = [IntPtr]::Zero
[void][JT.Fx]::SendMessageTimeout([IntPtr]0xffff, 0x001A, [IntPtr]::Zero, 'ImmersiveColorSet', 2, 2000, [ref]$r)`
}

/** Switches whose undo has to be followed by sync(). */
const NEEDS_SYNC = new Set(['visual-effects', 'transparency-off'])

module.exports = { EFFECTS, animationsOff, animationsDefault, sync, NEEDS_SYNC }
