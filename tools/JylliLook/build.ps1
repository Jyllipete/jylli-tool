# Builds JylliLook.exe (the Personalize helper) with the .NET Framework 4 csc.exe that ships with Windows (C# 5).
param([string]$Out = "$PSScriptRoot\..\..\assets\look\JylliLook.exe")
$csc = "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
New-Item -ItemType Directory -Force -Path (Split-Path $Out) | Out-Null
& $csc /nologo /target:winexe /optimize+ /platform:x64 "/out:$Out" "/resource:$PSScriptRoot\..\..\lib\look\settings.json,settings.json" "/resource:$PSScriptRoot\..\..\lib\look\effects.json,effects.json" /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Core.dll /r:System.Web.Extensions.dll "$PSScriptRoot\*.cs"
if ($LASTEXITCODE -ne 0) { throw "JylliLook build failed ($LASTEXITCODE)" }
