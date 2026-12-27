'use strict'
// Every PowerShell the Scheduler runs, and the parsers for what comes back. Three kinds:
//   taskScript      what Windows runs later, as SYSTEM. It carries its own spec on the first line (the task is the source of truth) and writes a receipt.
//   register/...    how the app creates and changes the task.
//   probeScript     the ONE read-only look at the tasks.
// The renderer never reaches this text: specs come out of catalog.normalizeSpec, paths from the app's own environment, and every value is quoted.
const crypto = require('crypto')
const path = require('path')
const catalog = require('./catalog')
const targets = require('../cleanup/targets')
const occur = require('./occurrences')
const M = require('./model')
const { PERSONAL_EXT } = require('../cleanup/walk')
const { purgeScript } = require('../cpumem/actions')
const { psQuote: q, isProcessName, isJylliTaskName } = require('../validate')

const TASK_PATH = '\\JylliTool\\Scheduler\\'
const LEGACY_PATH = '\\'
// A command line may be 32 767 characters; the base64 of the task script plus the registration around it must stay well under that.
const ENCODED_LIMIT = 24000
const RUN_LIMIT_HOURS = 1
const PROBE_MARK = 'JJSCHED:', LIVE_MARK = 'JJLIVE:', OK_MARK = 'JJOK', ERR_MARK = 'JJERR:', ITEM_MARK = 'JJITEM:'
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const dataDir = env => path.win32.join((env && env.ProgramData) || 'C:\\ProgramData', 'JylliTool', 'Scheduler')
const receiptsFile = env => path.win32.join(dataDir(env), 'runs.jsonl')
const sysDrive = env => String((env && env.SystemDrive) || 'C:').slice(0, 1).toUpperCase().replace(/[^A-Z]/, 'C') || 'C'
const list = items => '@(' + items.map(q).join(',') + ')'
const b64 = (s, enc) => Buffer.from(s, enc).toString('base64')

/** exe names -> the process names Get-Process reports, deduped. Bounded in count and total length so the script stays within the command-line limit;
 *  callers put the names that matter most first. */
function processNames(exes, max = 120, maxChars = 2000) {
  const seen = new Map()
  let used = 0
  for (const e of Array.isArray(exes) ? exes : []) {
    const n = String(e || '').replace(/\.exe$/i, '')
    if (!isProcessName(n) || seen.has(n.toLowerCase())) continue
    if (used + n.length + 3 > maxChars || seen.size >= max) break
    seen.set(n.toLowerCase(), n); used += n.length + 3
  }
  return [...seen.values()]
}

/** What a sweep step touches on THIS PC: { roots, files, hours, protect, processes }. Resolved now, with the signed-in user's folders. */
function sweepPlan(step, env, fs) {
  if (step.id === 'clean-downloads') {
    const home = env && env.USERPROFILE
    return { roots: home ? [path.win32.join(home, 'Downloads')] : [], files: [], hours: step.minAgeHours, protect: false, processes: [], keepFolders: true }
  }
  const t = catalog.targetOf(step)
  return { roots: targets.resolveRoots(t, env, fs), files: targets.resolveFiles(t, env, fs), hours: t.minAgeHours || 0, protect: !!t.protectPersonal, processes: t.processes || [], keepFolders: false }
}

// The folder receipts are written to. Created (and re-locked) so that only administrators and SYSTEM can write there; a link in its place is refused.
const ensureDirPs = dir => `$dir = ${q(dir)}
if (-not (Test-Path -LiteralPath $dir)) {
  New-Item -ItemType Directory -Path $dir -Force | Out-Null
  & (Join-Path $env:SystemRoot 'System32\\icacls.exe') $dir /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)RX' | Out-Null
}`

// Folders the user marked never to be touched are read when the routine runs, not when it was made. Reading a list that can only
// make the script delete less is safe under SYSTEM.
const keptPs = file => `$skip = @()
${file ? `try { foreach ($x in (gc -LiteralPath ${q(file)} -Raw -Encoding UTF8 | ConvertFrom-Json)) { $skip += $x.TrimEnd('\\').ToLower() + '\\' } } catch { }\n` : ''}function Kept($p) { foreach ($s in $skip) { if ("$p\\".ToLower().StartsWith($s)) { return 1 } } }`

const SWEEP_PS = `function Take($f, $r, $hours, $protect) {
  if (Kept $f.FullName) { return }
  if ($protect -and ($personal -contains $f.Extension.ToLower())) { $r.personal++; return }
  if ($hours -gt 0 -and $f.LastWriteTime -gt $t0.AddHours(-$hours)) { $r.tooNew++; return }
  $n = $f.Length
  try { if ($f.IsReadOnly) { $f.IsReadOnly = $false }; [IO.File]::Delete($f.FullName); $r.freed += $n; $r.files++ } catch { $r.inUse++ }
}
function Sweep($id, $roots, $files, $hours, $protect, $prune) {
  $r = [ordered]@{ id = $id; ok = $true; freed = [int64]0; files = 0; inUse = 0; tooNew = 0; personal = 0 }
  foreach ($p in $roots) {
    $top = Get-Item -LiteralPath $p -Force
    if (-not $top -or -not $top.PSIsContainer -or ($top.Attributes -band 1024)) { continue }
    $stack = New-Object Collections.Stack; $stack.Push($top.FullName); $seen = New-Object Collections.ArrayList
    while ($stack.Count) {
      foreach ($e in @(Get-ChildItem -LiteralPath $stack.Pop() -Force)) {
        if ($e.Attributes -band 1024) { continue }
        if ($e.PSIsContainer) { $stack.Push($e.FullName); [void]$seen.Add($e.FullName) } else { Take $e $r $hours $protect }
      }
    }
    if ($prune) { for ($i = $seen.Count - 1; $i -ge 0; $i--) { if (-not (Kept $seen[$i])) { try { [IO.Directory]::Delete($seen[$i]) } catch { } } } }
  }
  foreach ($p in $files) { $e = Get-Item -LiteralPath $p -Force; if ($e -and -not $e.PSIsContainer -and -not ($e.Attributes -band 1024)) { Take $e $r $hours $protect } }
  [void]$steps.Add($r)
}`

function stepPs(step, env, fs) {
  if (catalog.isSweep(step)) {
    const p = sweepPlan(step, env, fs)
    const call = `Sweep ${q(step.id)} ${list(p.roots)} ${list(p.files)} ${p.hours} ${p.protect ? '$true' : '$false'} ${p.keepFolders ? '$false' : '$true'}`
    if (!p.processes.length) return call
    return `if (Get-Process -Name ${list(processNames(p.processes))}) { [void]$steps.Add([ordered]@{ id = ${q(step.id)}; ok = $true; skipped = 'app' }) } else { ${call} }`
  }
  if (step.id === 'optimize-drive') {
    // No -Defrag / -ReTrim: Windows picks the right operation for the drive (retrim for an SSD, defragment for a hard disk).
    return `$o = [ordered]@{ id = 'optimize-drive'; ok = $false }
try { Optimize-Volume -DriveLetter ${sysDrive(env)} -ErrorAction Stop; $o.ok = $true } catch { $o.err = [string]$_.Exception.Message }
[void]$steps.Add($o)`
  }
  if (step.id === 'free-ram') {
    return `$o = [ordered]@{ id = 'free-ram'; ok = $false; memMB = 0 }
$out = & {
${purgeScript().trim()}
}
$line = @($out) | Where-Object { [string]$_ -like 'JJPURGE:*' } | Select-Object -Last 1
if ($line) { $j = ([string]$line).Substring(8) | ConvertFrom-Json; $o.ok = ($j.status -eq 0); $o.memMB = [math]::Max(0, [int]($j.before - $j.after)) }
if (-not $o.ok) { $o.err = 'purge_failed' }
[void]$steps.Add($o)`
  }
  if (step.id === 'flush-dns') {
    return `& (Join-Path $env:SystemRoot 'System32\\ipconfig.exe') /flushdns | Out-Null
[void]$steps.Add([ordered]@{ id = 'flush-dns'; ok = ($LASTEXITCODE -eq 0) })`
  }
  throw new Error('unknown step ' + step.id)
}

const encodeSpec = spec => b64(JSON.stringify(spec), 'utf8')

/** The script a routine runs. `games`: exe names that count as "a game is running". */
function taskScript({ name, spec, env, games = [], fs, gameChars }) {
  if (!isJylliTaskName(name)) throw new Error('invalid task name')
  const steps = spec.steps.map(catalog.get).filter(Boolean)
  const parts = [
    '# JJSPEC:' + encodeSpec(spec),
    `$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$task = ${q(name)}
$t0 = Get-Date
$steps = New-Object Collections.ArrayList`,
    ensureDirPs(dataDir(env)),
    `function Receipt($status, $reason) {
  $o = [ordered]@{ v = 1; task = $task; at = $t0.ToUniversalTime().ToString('o'); ms = [int64]((Get-Date) - $t0).TotalMilliseconds; status = $status; reason = $reason; steps = @($steps) }
  $line = (ConvertTo-Json $o -Compress -Depth 4) + [char]10
  $d = Get-Item -LiteralPath $dir -Force
  if (-not $d -or ($d.Attributes -band 1024)) { return }
  $f = Join-Path $dir 'runs.jsonl'
  $fi = Get-Item -LiteralPath $f -Force
  if ($fi -and ($fi.Attributes -band 1024)) { return }
  foreach ($try in 1..5) { try { [IO.File]::AppendAllText($f, $line, (New-Object Text.UTF8Encoding($false))); return } catch { Start-Sleep -Milliseconds 300 } }
}`,
  ]
  if (spec.opts.skipGame) {
    const names = processNames(games, 120, gameChars)
    parts.push(`$games = ${list(names)}
$g = Get-Process | Where-Object { $games -contains $_.ProcessName -or $_.ProcessName -match '^FiveM(_b[0-9]+)?_GTAProcess$' } | Select-Object -First 1
if ($g) { Receipt 'skipped' 'game'; exit 0 }`)
  }
  if (steps.some(catalog.isSweep)) parts.push(`$personal = ${list([...PERSONAL_EXT])}`, keptPs(env && env.JYLLI_EXCLUDE_FILE), SWEEP_PS)
  for (const s of steps) parts.push(stepPs(s, env, fs))
  parts.push(`if (@($steps | Where-Object { -not $_.ok }).Count) { Receipt 'failed' ''; exit 1 }
Receipt 'ok' ''
exit 0`)
  return parts.join('\n')
}

const encodeScript = script => b64(script, 'utf16le')

/** The encoded task for a spec. On a PC with long folder paths the game list is what gives way: the curated names come first, so those are kept longest.
 *  -> { encoded, fits } */
function encodeTask(args) {
  let encoded = ''
  for (const gameChars of [2000, 1200, 700, 350]) {
    encoded = encodeScript(taskScript({ ...args, gameChars }))
    if (encoded.length <= ENCODED_LIMIT) return { encoded, fits: true }
  }
  return { encoded, fits: false }
}

/** The spec a task carries, or null for a task that is not one of ours (or was edited beyond recognition). */
function decodeSpec(args) {
  const m = /-EncodedCommand\s+([A-Za-z0-9+/=]{16,})/i.exec(String(args || ''))
  if (!m) return null
  try {
    const script = Buffer.from(m[1], 'base64').toString('utf16le')
    const head = /^# JJSPEC:([A-Za-z0-9+/=]+)/.exec(script)
    if (!head) return null
    const raw = JSON.parse(Buffer.from(head[1], 'base64').toString('utf8'))
    const r = catalog.normalizeSpec(raw, { requireAck: false })
    return r.ok ? r.spec : null
  } catch { return null }
}

function newName(steps, random = () => crypto.randomBytes(6)) {
  const slug = steps.length === 1 ? steps[0].replace(/^clean-/, '').replace(/[^a-z0-9]/gi, '') : 'routine'
  const tail = [...random()].map(b => (b % 36).toString(36)).join('').slice(0, 6)
  return `JT_${slug}_${tail}`
}

const pad = n => String(n).padStart(2, '0')
const localStamp = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00` }

/** The first start of a clock schedule: always in the future, so saving a routine never makes it run at once. */
function startAt(when, now) {
  const from = now + 60000
  const [t] = occur.after(when.kind === 'weekly' ? { ...when, every: 1 } : when, from, 1)
  return t == null ? null : localStamp(t)
}

function triggerPs(when, now) {
  if (when.kind === 'startup' || when.kind === 'logon') {
    return `$tr = New-ScheduledTaskTrigger -${when.kind === 'startup' ? 'AtStartup' : 'AtLogOn'}${when.delay ? `\n$tr.Delay = 'PT${when.delay}M'` : ''}`
  }
  const start = startAt(when, now)
  const at = `([datetime]${q(start)})`
  const make = when.kind === 'hourly' ? `New-ScheduledTaskTrigger -Once -At ${at} -RepetitionInterval (New-TimeSpan -Hours ${when.hours}) -RepetitionDuration (New-TimeSpan -Days 3650)`
    : when.kind === 'daily' ? `New-ScheduledTaskTrigger -Daily -At ${at}`
      : `New-ScheduledTaskTrigger -Weekly -WeeksInterval ${when.every} -DaysOfWeek ${when.days.map(d => DAY_NAMES[d]).join(',')} -At ${at}`
  // Without a time zone in the start boundary the task follows the PC's clock through daylight-saving changes.
  return `$tr = ${make}
$tr.StartBoundary = ${q(start)}`
}

function settingsPs(opts) {
  const flags = [`-ExecutionTimeLimit (New-TimeSpan -Hours ${RUN_LIMIT_HOURS})`, '-MultipleInstances IgnoreNew']
  if (opts.catchUp) flags.push('-StartWhenAvailable')
  if (opts.wake) flags.push('-WakeToRun')
  if (!opts.acOnly) flags.push('-AllowStartIfOnBatteries', '-DontStopIfGoingOnBatteries')
  return `$set = New-ScheduledTaskSettingsSet ${flags.join(' ')}`
}

// Every save takes the record folder back: whoever made it first, afterwards only administrators and SYSTEM can write there, and a records file that
// somebody else planted is removed. A link in place of either folder stops the save.
const lockDirPs = `$parent = Split-Path $dir -Parent
foreach ($p in @($parent, $dir)) { if ((Get-Item -LiteralPath $p -Force).Attributes -band 1024) { throw 'unsafe_folder' } }
$ic = Join-Path $env:SystemRoot 'System32\\icacls.exe'
foreach ($p in @($parent, $dir)) { & $ic $p /setowner '*S-1-5-32-544' | Out-Null; & $ic $p /reset | Out-Null }
& $ic $dir /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)RX' | Out-Null
$f = Join-Path $dir 'runs.jsonl'
if (Test-Path -LiteralPath $f) {
  $owner = (Get-Acl -LiteralPath $f).GetOwner([Security.Principal.SecurityIdentifier]).Value
  if ($owner -ne 'S-1-5-18' -and $owner -ne 'S-1-5-32-544') { Remove-Item -LiteralPath $f -Force } else { & $ic $f /reset | Out-Null }
}`

/** Create or replace a routine's task. `paused`: it was paused and stays paused. */
function registerScript({ name, spec, encoded, env, now = Date.now(), paused = false }) {
  if (!isJylliTaskName(name)) throw new Error('invalid task name')
  if (!/^[A-Za-z0-9+/=]+$/.test(encoded)) throw new Error('invalid payload')
  const exe = path.win32.join((env && env.SystemRoot) || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const where = `-TaskPath ${q(TASK_PATH)} -TaskName ${q(name)}`
  return `$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
${ensureDirPs(dataDir(env))}
${lockDirPs}
$act = New-ScheduledTaskAction -Execute ${q(exe)} -Argument '-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ${encoded}'
${triggerPs(spec.when, now)}
${settingsPs(spec.opts)}
$pri = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask ${where} -Action $act -Trigger $tr -Settings $set -Principal $pri${spec.label ? ' -Description ' + q(spec.label) : ''} -Force | Out-Null
${paused ? `Disable-ScheduledTask ${where} | Out-Null\n` : ''}'${OK_MARK}'
} catch { '${ERR_MARK}' + $_.Exception.Message }
`
}

/** tasks: [{ name, path }] — only our two task folders are accepted. */
function checkRefs(refs) {
  return refs.map(t => {
    if (!isJylliTaskName(t.name) || (t.path !== TASK_PATH && t.path !== LEGACY_PATH)) throw new Error('invalid task')
    return t
  })
}
function perTask(refs, command) {
  return `$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
${checkRefs(refs).map(t => `try { ${command(`-TaskPath ${q(t.path)} -TaskName ${q(t.name)}`)} | Out-Null; '${ITEM_MARK}${t.name}|ok' } catch { '${ITEM_MARK}${t.name}|' + $_.Exception.Message }`).join('\n')}
`
}
const removeScript = refs => perTask(refs, w => `Unregister-ScheduledTask ${w} -Confirm:$false`)
const toggleScript = (refs, on) => perTask(refs, w => `${on ? 'Enable' : 'Disable'}-ScheduledTask ${w}`)
const runScript = ref => perTask([ref], w => `Start-ScheduledTask ${w}`)

const DATE_PS = `function Iso($d) { if ($d -and $d.Year -gt 2000) { $d.ToUniversalTime().ToString('o') } else { '' } }`

/** Read-only: every routine of ours (and the old tab's tasks), Windows' own drive optimisation, and whether we may change tasks. */
function probeScript() {
  return `$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
${DATE_PS}
$ok = $true
try { $every = @(Get-ScheduledTask -ErrorAction Stop) } catch { $ok = $false; $every = @() }
$all = @($every | Where-Object { $_.TaskPath -eq ${q(TASK_PATH)} -or ($_.TaskPath -eq '\\' -and $_.TaskName -like 'JT_*') })
$tasks = @(foreach ($t in $all) {
  if (-not $t) { continue }
  $i = $t | Get-ScheduledTaskInfo
  $a = @($t.Actions)[0]
  [ordered]@{
    name = $t.TaskName; path = $t.TaskPath; desc = [string]$t.Description; state = [string]$t.State
    triggers = @(@($t.Triggers) | ForEach-Object { [ordered]@{ c = [string]$_.CimClass.CimClassName; s = [string]$_.StartBoundary; d = [int]$_.DaysOfWeek; w = [int]$_.WeeksInterval; di = [int]$_.DaysInterval; r = [string]$_.Repetition.Interval; delay = [string]$_.Delay } })
    wake = [bool]$t.Settings.WakeToRun; catchUp = [bool]$t.Settings.StartWhenAvailable; noBattery = [bool]$t.Settings.DisallowStartIfOnBatteries
    args = [string]$a.Arguments
    last = (Iso $i.LastRunTime); next = (Iso $i.NextRunTime); result = if ($i) { [int64]$i.LastTaskResult } else { $null }; missed = [int]$i.NumberOfMissedRuns
  }
})
$df = Get-ScheduledTask -TaskPath '\\Microsoft\\Windows\\Defrag\\' -TaskName 'ScheduledDefrag'
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
'${PROBE_MARK}' + (ConvertTo-Json -Compress -Depth 6 ([ordered]@{ ok = $ok; admin = $admin; defrag = if ($df) { [string]$df.State } else { '' }; tasks = $tasks }))
`
}

const lineOf = (out, mark) => String(out || '').split(/\r?\n/).reverse().find(l => l.startsWith(mark))
const asList = v => (Array.isArray(v) ? v : v ? [v] : [])

/** -> { admin, defragOn, tasks } or null when the read did not work (never "no tasks" by mistake). */
function parseProbe(out) {
  const line = lineOf(out, PROBE_MARK)
  if (!line) return null
  try {
    const o = JSON.parse(line.slice(PROBE_MARK.length))
    if (!o || o.ok !== true) return null
    const tasks = asList(o.tasks)
      .filter(t => t && isJylliTaskName(t.name) && (t.path === TASK_PATH || t.path === LEGACY_PATH))
      .map(t => ({ ...t, triggers: asList(t.triggers), spec: t.path === TASK_PATH ? decodeSpec(t.args) : null, args: undefined }))
    return { admin: o.admin === true, defragOn: o.defrag ? o.defrag !== 'Disabled' : null, tasks }
  } catch { return null }
}

/** Per-task results of remove / toggle / run -> Map(name -> 'ok' | error text). */
function parseItems(out) {
  const m = new Map()
  for (const l of String(out || '').split(/\r?\n/)) {
    if (!l.startsWith(ITEM_MARK)) continue
    const i = l.indexOf('|')
    if (i > 0) m.set(l.slice(ITEM_MARK.length, i), l.slice(i + 1).trim())
  }
  return m
}

function parseRegister(out) {
  if (lineOf(out, OK_MARK)) return { ok: true }
  const e = lineOf(out, ERR_MARK)
  return { ok: false, reason: e ? e.slice(ERR_MARK.length).trim().slice(0, 200) : '' }
}

/** Cheap state of one task while it runs. */
function liveScript(ref) {
  const [t] = checkRefs([ref])
  return `$ErrorActionPreference = 'SilentlyContinue'
${DATE_PS}
$t = Get-ScheduledTask -TaskPath ${q(t.path)} -TaskName ${q(t.name)}
if ($t) { $i = $t | Get-ScheduledTaskInfo; '${LIVE_MARK}' + (ConvertTo-Json -Compress ([ordered]@{ state = [string]$t.State; result = [int64]$i.LastTaskResult; last = (Iso $i.LastRunTime) })) } else { '${LIVE_MARK}{"state":"Missing"}' }
`
}
function parseLive(out) {
  const line = lineOf(out, LIVE_MARK)
  if (!line) return null
  try { return JSON.parse(line.slice(LIVE_MARK.length)) } catch { return null }
}

const trigClass = { startup: /BootTrigger$/, logon: /LogonTrigger$/, hourly: /TimeTrigger$/, daily: /DailyTrigger$/, weekly: /WeeklyTrigger$/ }
const dayMask = days => days.reduce((a, d) => a | (1 << d), 0)

/** Does the task Windows reports fire the way the spec says? */
function triggerMatches(when, triggers) {
  if (!Array.isArray(triggers) || triggers.length !== 1) return false
  const t = triggers[0]
  if (!trigClass[when.kind].test(String(t.c || ''))) return false
  if (when.kind === 'startup' || when.kind === 'logon') return String(t.delay || '') === (when.delay ? `PT${when.delay}M` : '')
  if (when.kind === 'hourly') return t.r === `PT${when.hours}H`
  if (M.clock(t.s) !== when.time) return false
  return when.kind === 'daily' || (Number(t.d) === dayMask(when.days) && Number(t.w) === when.every)
}

module.exports = {
  TASK_PATH, LEGACY_PATH, ENCODED_LIMIT, RUN_LIMIT_HOURS, DAY_NAMES, dataDir, receiptsFile, sysDrive, processNames, sweepPlan, taskScript, encodeScript, encodeTask, encodeSpec, decodeSpec,
  newName, startAt, triggerPs, settingsPs, registerScript, removeScript, toggleScript, runScript, probeScript, parseProbe, parseItems, parseRegister, liveScript, parseLive, triggerMatches,
}
