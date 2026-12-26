# Builds JylliGuard.exe (Competitive Mode's stutter guard) with the .NET Framework 4 csc.exe that ships with Windows (C# 5).
param([string]$Out = "$PSScriptRoot\..\..\assets\guard\JylliGuard.exe")
$csc = "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
New-Item -ItemType Directory -Force -Path (Split-Path $Out) | Out-Null
& $csc /nologo /target:exe /optimize+ /platform:x64 "/out:$Out" /r:System.Core.dll /r:System.Web.Extensions.dll "$PSScriptRoot\*.cs"
if ($LASTEXITCODE -ne 0) { throw "JylliGuard build failed ($LASTEXITCODE)" }
