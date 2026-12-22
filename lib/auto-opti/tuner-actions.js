'use strict'
// What the live tuner can actually switch, and how each switch is put back. Every value that reaches a script is validated, and
// every restore also works from a saved token after a crash.
const protect = require('../processes/protect')
const compete = require('../compete/actions')
const services = require('../compete/services')

const HIGH = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c'
const ULTIMATE = 'e9a42b02-d5df-448d-aa00-03f14749eb61'
const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
// Slowing these down would be heard or seen: voice, recording, streaming, and the launcher the game talks to.
const LEAVE = /^(discord|obs|obs64|teamspeak|ts3client.*|mumble|steam|steamwebhelper|epicgameslauncher|nvcontainer|nvidia.*|amd.*|radeonsoftware|voicemeeter.*|sonar.*|streamdeck|lghub.*|icue|razer.*)$/i
const CLASSES = ['Idle', 'BelowNormal', 'Normal', 'AboveNormal', 'High']
// Moving background programs to the other cores has only been written, never run on a hybrid or dual-die V-Cache CPU: off until it has.
const BGCORES_VERIFIED = false
const psq = s => "'" + String(s).replace(/'/g, "''") + "'"

// Processes that used real CPU time over two seconds: B|pid|name|startTime
const BUSY = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
function Snap { $h = @{}; foreach ($p in Get-Process) { if ($p.Id -gt 4 -and $null -ne $p.CPU) { $h[$p.Id] = $p.CPU } }; $h }
$a = Snap; Start-Sleep -Seconds 2
Get-Process | Where-Object { $a.ContainsKey($_.Id) -and ($_.CPU - $a[$_.Id]) -gt 0.04 } | Sort-Object { $a[$_.Id] - $_.CPU } | Select-Object -First 25 | ForEach-Object {
  $st = ''; try { $st = $_.StartTime.ToFileTimeUtc().ToString() } catch {}
  if ($st) { Write-Output ('B|' + $_.Id + '|' + $_.ProcessName + '|' + $st) } }
`
const parseBusy = out => [...String(out || '').matchAll(/^B\|(\d+)\|([^|\r\n]+)\|(\d+)\s*$/gm)].map(m => ({ pid: Number(m[1]), name: m[2], st: m[3] }))

/** throttle true: run in Windows' efficiency mode. false: hand the decision back to Windows. Only the process that was listed. */
function ecoScript(items, throttle) {
  const rows = items.filter(x => compete.intId(x.pid) && /^\d+$/.test(x.st)).map(x => `@{id=${compete.intId(x.pid)};n=${psq(x.name)};st='${x.st}'}`)
  return `Add-Type -Namespace JT -Name Tune -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)] public struct PPT { public uint Version; public uint ControlMask; public uint StateMask; }
[DllImport("kernel32.dll", SetLastError=true)] public static extern bool SetProcessInformation(IntPtr h, int cls, ref PPT info, int size);
'@
foreach ($i in @(${rows.join(',')})) {
  $p = Get-Process -Id $i.id -ErrorAction SilentlyContinue
  if (-not $p -or $p.ProcessName -ne $i.n) { continue }
  try { if ($p.StartTime.ToFileTimeUtc().ToString() -ne $i.st) { continue } } catch { continue }
  $s = New-Object JT.Tune+PPT; $s.Version = 1; $s.ControlMask = ${throttle ? 1 : 0}; $s.StateMask = ${throttle ? 1 : 0}
  try { if ([JT.Tune]::SetProcessInformation($p.Handle, 4, [ref]$s, 12)) { Write-Output ('E|' + $i.id) } } catch {}
}`
}

const rowsOf = items => items.filter(x => compete.intId(x.pid) && /^\d+$/.test(x.st))
const stillThere = `  $p = Get-Process -Id $i.id -ErrorAction SilentlyContinue
  if (-not $p -or $p.ProcessName -ne $i.n) { continue }
  try { if ($p.StartTime.ToFileTimeUtc().ToString() -ne $i.st) { continue } } catch { continue }`

/** The processors each listed program may run on now: A|pid|mask. */
function affinityReadScript(items) {
  const rows = rowsOf(items).map(x => `@{id=${compete.intId(x.pid)};n=${psq(x.name)};st='${x.st}'}`)
  return `foreach ($i in @(${rows.join(',')})) {
${stillThere}
  try { Write-Output ('A|' + $i.id + '|' + [int64]$p.ProcessorAffinity) } catch {}
}`
}

/** items: [{ pid, name, st, aff }]. Each goes to `mask`, or back to its own `aff` when mask is null. */
function affinityScript(items, mask) {
  const rows = rowsOf(items).map(x => ({ x, to: mask == null ? x.aff : mask })).filter(r => /^-?\d+$/.test(String(r.to)))
    .map(({ x, to }) => `@{id=${compete.intId(x.pid)};n=${psq(x.name)};st='${x.st}';to=[int64]'${to}'}`)
  return `foreach ($i in @(${rows.join(',')})) {
${stillThere}
  try { $p.ProcessorAffinity = [IntPtr]$i.to; Write-Output ('E|' + $i.id) } catch {}
}`
}

const prioScript = (g, to) => `$p = Get-Process -Id ${compete.intId(g.pid)} -ErrorAction SilentlyContinue
if (-not $p -or $p.ProcessName -ne ${psq(g.name)}) { Write-Output 'P|GONE'; exit }
try { $p.PriorityClass = '${to}'; $p.Refresh(); Write-Output ('P|' + $p.PriorityClass) } catch { Write-Output 'P|DENIED' }`

/**
 * deps: { runPS(script, ms), runCmd(cmd, ms), onBattery() -> bool, corePlans() -> { kinds }, pinnedRule(exe) -> bool,
 * pin({ exe, kind }), unpin({ exe }), bgMask() -> { mask }|null, power: lib/gpu-power-limit.js service, powerOptIn() -> bool }
 */
function create(deps) {
  const activePlan = async () => { const m = GUID.exec(String((await deps.runCmd('powercfg /getactivescheme', 8000)).out || '')); return m ? m[0].toLowerCase() : null }
  const lookup = async exe => { const s = compete.lookupScript(exe); return s ? compete.parseLookup((await deps.runPS(s, 10000)).out) : null }
  const gameName = g => String(g.exe || '').replace(/\.exe$/i, '').toLowerCase()
  const busyOthers = async game => parseBusy((await deps.runPS(BUSY, 15000)).out)
    .filter(p => !protect.isProtected(p.name, p.pid) && !LEAVE.test(p.name) && p.name.toLowerCase() !== gameName(game) && !/_gtaprocess$|^fivem/i.test(p.name) && !/^(powershell|pwsh|presentmon.*)$/i.test(p.name))
    .slice(0, 8)
  const bgMask = () => { const m = (deps.bgCoresVerified ?? BGCORES_VERIFIED) && deps.bgMask ? deps.bgMask() : null; return m && /^\d+$/.test(m.mask) && BigInt(m.mask) < (1n << 63n) ? m.mask : null }
  const searchRunning = async () => /Running/.test(String((await deps.runPS("(Get-Service -Name 'WSearch' -ErrorAction SilentlyContinue).Status", 8000)).out))
  const powerState = async () => (deps.power && deps.powerOptIn && deps.powerOptIn() ? deps.power.get() : null)
  const unrecorded = () => null        // a test switches many times: History gets no entry, the sentinel file still restores it
  const coreKind = () => { const k = (deps.corePlans() || {}).kinds || []; return k.includes('vcache') ? 'vcache' : k.includes('pcores') ? 'pcores' : null }

  const LEVER = {
    powerplan: {
      async capture() {
        if (deps.onBattery()) return null
        const guid = await activePlan()
        return !guid || guid === HIGH || guid === ULTIMATE ? null : { guid }
      },
      async apply() { await deps.runCmd(`powercfg /setactive ${HIGH}`, 8000); return (await activePlan()) === HIGH },
      async restore(t) {
        if (!GUID.test(String(t.guid))) return true
        if ((await activePlan()) !== HIGH) return true        // the player picked another plan since: leave it
        await deps.runCmd(`powercfg /setactive ${String(t.guid).match(GUID)[0]}`, 8000)
        return (await activePlan()) === String(t.guid).toLowerCase()
      },
    },
    background: {
      async capture(game) { const list = await busyOthers(game); return list.length ? { list } : null },
      async apply(game, t) { return /E\|\d+/.test(String((await deps.runPS(ecoScript(t.list, true), 15000)).out)) },
      async restore(t) { const r = await deps.runPS(ecoScript(Array.isArray(t.list) ? t.list : [], false), 15000); return r.ok !== false },
    },
    bgcores: {
      async capture(game) {
        const mask = bgMask()
        if (!mask) return null
        const list = await busyOthers(game)
        if (!list.length) return null
        const own = new Map([...String((await deps.runPS(affinityReadScript(list), 10000)).out || '').matchAll(/^A\|(\d+)\|(-?\d+)\s*$/gm)].map(m => [Number(m[1]), m[2]]))
        const known = list.filter(p => own.has(p.pid)).map(p => ({ ...p, aff: own.get(p.pid) }))
        return known.length ? { mask, list: known } : null
      },
      async apply(game, t) { return /E\|\d+/.test(String((await deps.runPS(affinityScript(t.list, t.mask), 15000)).out)) },
      async restore(t) { const r = await deps.runPS(affinityScript(Array.isArray(t.list) ? t.list : [], null), 15000); return r.ok !== false },
    },
    search: {
      async capture() { return (await searchRunning()) ? { names: ['WSearch'] } : null },
      async apply(game, t) { return services.parsePaused((await deps.runPS(services.pauseScript(t.names), 30000)).out).length > 0 },
      async restore(t) {
        const script = services.resumeScript(t.names)
        return !script || /JJSVC-UP:/.test(String((await deps.runPS(script, 30000)).out))
      },
    },
    gpupower: {
      async capture() {
        const g = await powerState()
        // only from the driver's default: a limit the player set themselves is left alone
        if (!g || !g.supported || g.needsAdmin || g.active || g.current !== g.default || !(g.max > g.current)) return null
        return { watts: g.max }
      },
      async apply(game, t) { return !!(await deps.power.set({ watts: t.watts, confirmAboveDefault: true, via: 'tuner', record: unrecorded })).ok },
      async restore(t) {
        const g = await deps.power.get()
        if (!g.active || g.current !== t.watts) return true        // already put back, or changed since: leave it
        return !!(await deps.power.reset('tuner', unrecorded)).ok
      },
    },
    priority: {
      async capture(game) { const g = await lookup(game.exe); return g && g.cls === 'Normal' ? { pid: g.pid, name: g.name, cls: g.cls } : null },
      async apply(game, t) { return /P\|High/.test(String((await deps.runPS(prioScript(t, 'High'), 10000)).out)) },
      async restore(t) {
        if (!compete.intId(t.pid) || !CLASSES.includes(t.cls)) return true
        return !/P\|DENIED/.test(String((await deps.runPS(prioScript(t, t.cls), 10000)).out))
      },
    },
    cores: {
      async capture(game) { const kind = coreKind(); return kind && game.exe && !deps.pinnedRule(game.exe) ? { exe: game.exe, kind } : null },
      async apply(game, t) { const r = await deps.pin({ exe: t.exe, kind: t.kind }); return !!(r && r.ok && r.processes > 0) },
      async restore(t) { const r = await deps.unpin({ exe: t.exe }); return !!(r && r.ok) },
    },
  }

  return {
    /** Which levers make sense on this PC right now (the rules in tuner.js then decide which may touch this game). */
    async available() {
      const out = ['background']
      if (!deps.onBattery()) { const g = await activePlan(); if (g && g !== HIGH && g !== ULTIMATE) out.unshift('powerplan') }
      if (bgMask()) out.push('bgcores')
      if (await searchRunning()) out.push('search')
      const g = await powerState()
      if (g && g.supported && !g.needsAdmin) out.push('gpupower')
      out.push('priority')
      if (coreKind()) out.push('cores')
      return out
    },
    capture: (lever, game) => (LEVER[lever] ? LEVER[lever].capture(game) : Promise.resolve(null)),
    apply: (lever, game, token) => LEVER[lever].apply(game, token),
    restore: (lever, token) => (LEVER[lever] ? LEVER[lever].restore(token || {}) : Promise.resolve(true)),
  }
}

module.exports = { create, parseBusy, ecoScript, affinityScript, HIGH, LEAVE, BGCORES_VERIFIED }
