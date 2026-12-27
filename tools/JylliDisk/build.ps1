# Builds JylliDisk.exe (Cleanup's read-only drive reader) with the .NET Framework 4 csc.exe that ships with Windows (C# 5).
param([string]$Out = "$PSScriptRoot\..\..\assets\disk\JylliDisk.exe")
$csc = "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
New-Item -ItemType Directory -Force -Path (Split-Path $Out) | Out-Null
& $csc /nologo /target:exe /optimize+ /platform:x64 "/out:$Out" /r:System.Core.dll /r:System.Web.Extensions.dll "$PSScriptRoot\*.cs"
if ($LASTEXITCODE -ne 0) { throw "JylliDisk build failed ($LASTEXITCODE)" }
