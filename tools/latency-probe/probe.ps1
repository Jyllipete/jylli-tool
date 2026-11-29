# Runs tools/latency-probe/run.js elevated (one UAC prompt) so the kernel DPC/ISR trace can be checked on this PC.
# Output: frames.jsonl, report.json and energy.xml in -Out. Nothing is changed; every trace session it starts is stopped.
param([string]$Out = (Join-Path $env:TEMP 'jylli-latency-probe'), [int]$Seconds = 20)
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$node = (Get-Command node -ErrorAction Stop).Source
New-Item -ItemType Directory -Force $Out | Out-Null
$argList = 'tools/latency-probe/run.js --out "{0}" --seconds {1}' -f $Out, $Seconds
Start-Process -FilePath $node -ArgumentList $argList -WorkingDirectory $repo -Verb RunAs -Wait -WindowStyle Hidden
Get-Content (Join-Path $Out 'report.json') -Raw
