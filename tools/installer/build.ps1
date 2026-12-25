# Builds the branded installer (default), the branded uninstaller (-Uninstaller) or the preview (-Preview).
#   -Uninstaller  -> build\extra\Jylli Tool Uninstaller.exe        (run BEFORE electron-builder; shipped via extraFiles)
#   default       -> dist\Jylli-Tool-Installer.exe                 (run AFTER electron-builder; wraps dist\Jylli-Tool-Setup.exe)
#   -Preview      -> build\preview\Jylli-Tool-Setup-Preview.exe    (no admin, installs nothing; see Preview.cs)
# Requires the .NET Framework 4.x csc.exe that ships with Windows (C# 5) and node (gen-data.js).
param([switch]$Uninstaller, [switch]$Preview)

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$root = (Resolve-Path (Join-Path $here '..\..')).Path
$fw   = "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319"
$csc  = "$fw\csc.exe"
if (!(Test-Path $csc)) { throw "csc.exe not found at $csc" }
if ($Uninstaller -and $Preview) { throw 'use -Uninstaller or -Preview, not both' }

$version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$payload = Join-Path $root 'dist\Jylli-Tool-Setup.exe'
$unpackedDir = Join-Path $root 'dist\win-unpacked'
$wrap = !$Uninstaller -and !$Preview

if ($wrap -and !(Test-Path $payload)) { throw "dist\Jylli-Tool-Setup.exe not found - run 'npm run build' first" }
$size = [long]0
if (Test-Path $unpackedDir) {
    $size = (Get-ChildItem $unpackedDir -Recurse -File | Measure-Object Length -Sum).Sum
} elseif (Test-Path $payload) {
    $size = [long]((Get-Item $payload).Length * 3.2)
} elseif ($Preview) {
    $size = [long]420MB
}

$info = @"
namespace JylliSetup {
    static class BuildInfo {
        public const string Version = "$version";
        public const long UnpackedSize = ${size}L;
    }
}
"@
[System.IO.File]::WriteAllText((Join-Path $here 'BuildInfo.cs'), $info, (New-Object System.Text.UTF8Encoding($false)))

# Release notes and theme accents, read from the app's own sources.
$data = Join-Path $root 'build\extra\installer-data.txt'
& node (Join-Path $here 'gen-data.js') $root $data
if ($LASTEXITCODE -ne 0) { throw "gen-data.js failed (exit $LASTEXITCODE)" }

$manifest = "$here\app.manifest"
$target = 'winexe'
if ($Uninstaller) {
    $out = Join-Path $root 'build\extra\Jylli Tool Uninstaller.exe'
} elseif ($Preview) {
    $out = Join-Path $root 'build\preview\Jylli-Tool-Setup-Preview.exe'
    $manifest = "$here\app.preview.manifest"
    $target = 'exe'      # console, so --selftest can print
} else {
    $out = Join-Path $root 'dist\Jylli-Tool-Installer.exe'
}
New-Item -ItemType Directory -Force -Path (Split-Path $out) | Out-Null

$cscArgs = @(
    '/nologo', "/target:$target", '/optimize+', '/platform:x64', '/langversion:5', '/codepage:65001', '/warnaserror+',
    "/out:$out",
    "/win32manifest:$manifest",
    "/win32icon:$root\assets\icon.ico",
    "/lib:$fw\WPF",
    '/reference:PresentationFramework.dll', '/reference:PresentationCore.dll', '/reference:WindowsBase.dll',
    '/reference:System.Xaml.dll', '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll',
    '/reference:System.Web.Extensions.dll',
    "/resource:$here\Ui.xaml,ui.xaml",
    "/resource:$data,data.txt",
    "/resource:$root\assets\icon.png,icon.png"
)
# The stage beside the text (render-stage.js). The uninstaller ships inside the app and gets one still picture and no sound.
if ($Uninstaller) { $cscArgs += "/resource:$here\stage\still.bin,stage.bin" }
else {
    $cscArgs += "/resource:$here\stage\stage.bin,stage.bin"
    foreach ($wav in 'ring0','ring1','ring2','ring3','done','start') { $cscArgs += "/resource:$here\stage\$wav.wav,$wav.wav" }
}
if ($Uninstaller) { $cscArgs += '/define:UNINSTALLER' }
if ($Preview)     { $cscArgs += '/define:PREVIEW' }
if ($wrap)        { $cscArgs += "/resource:$payload,payload" }
$cscArgs += @('App.cs', 'Core.cs', 'Engine.cs', 'Jobs.cs', 'Strings.cs', 'SetupWindow.cs', 'SetupWindow.Work.cs', 'SetupWindow.Stage.cs', 'BuildInfo.cs' | ForEach-Object { Join-Path $here $_ })
if ($Preview) { $cscArgs += @('Preview.cs', 'Tests.cs', 'Tests.Ui.cs' | ForEach-Object { Join-Path $here $_ }) }

& $csc @cscArgs
if ($LASTEXITCODE -ne 0) { throw "csc failed (exit $LASTEXITCODE)" }
Write-Host "Built: $out"
