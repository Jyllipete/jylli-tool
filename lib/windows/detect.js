'use strict'
// Live state: ONE read-only PowerShell script that reads what each catalog probe names, and the pure compare that turns the readings into a state.
// buildScript() / parse() / evaluate() are pure (unit-tested); index.js runs the script through deps.runPS.
// The script only reads (Get-ItemPropertyValue, Get-Service, Get-ScheduledTask, Test-Path, Get-MMAgent). It never writes anything.
const catalog = require('./catalog')

const MARK = 'JJWIN:'
const psq = s => String(s).replace(/'/g, "''")

/** The probe input for the given ids: { id: [probe, ...] } (ids without a probe are left out). */
function plan(ids) {
  const out = {}
  for (const id of ids || catalog.ids()) {
    const it = catalog.byId[id]
    if (it && it.probe && it.probe.length) out[id] = it.probe
  }
  return out
}

/** Flatten every probe to one reading request {k, ...}: de-duplicated so a key shared by several tweaks is read once. */
function requests(p) {
  const seen = new Map()
  for (const list of Object.values(p)) for (const c of list) for (const l of c.any || [c]) seen.set(keyOf(l), readReq(l))
  return [...seen.values()]
}
function keyOf(c) {
  if (c.any) return 'any|' + c.any.map(keyOf).join('&')
  if (c.r) return 'r|' + c.r + '|' + c.n
  if (c.pw) return 'p|' + c.pw + '|' + c.set
  if (c.s) return 's|' + c.s
  if (c.t) return 't|' + c.t + '|' + c.n
  if (c.nofile) return 'f|' + c.nofile
  return 'x|' + c.x + (c.name ? '|' + c.name : '')
}
function readReq(c) {
  const k = keyOf(c)
  if (c.r) return { k, a: 'r', p: c.r, n: c.n }
  if (c.s) return { k, a: 's', p: c.s }
  if (c.t) return { k, a: 't', p: c.t, n: c.n }
  if (c.nofile) return { k, a: 'f', p: c.nofile }
  if (c.pw) return { k, a: 'p', p: c.pw, n: c.set }
  return { k, a: 'x', p: c.x, ...(c.name ? { n: c.name } : {}) }
}

function buildScript(p = plan()) {
  const json = psq(JSON.stringify(requests(p)))
  return `$ErrorActionPreference='SilentlyContinue'
$q = '${json}' | ConvertFrom-Json
$o = [ordered]@{}
foreach ($i in $q) {
  $v = $null
  switch ($i.a) {
    'r' { try { $v = [string](Get-ItemPropertyValue -LiteralPath $i.p -Name $i.n -ErrorAction Stop) } catch { $v = $null } }
    'p' { $h = @([regex]::Matches((powercfg /q SCHEME_CURRENT $i.p $i.n | Out-String), '0x[0-9a-fA-F]{8}') | ForEach-Object { [Convert]::ToInt64($_.Value, 16) }); $v = if ($h.Count -ge 2) { '{0},{1}' -f $h[$h.Count - 2], $h[$h.Count - 1] } else { $null } }
    's' { $s = Get-Service -Name $i.p -ErrorAction SilentlyContinue; $v = if ($s) { [string]$s.StartType } else { 'MISSING' } }
    't' { $t = Get-ScheduledTask -TaskPath $i.p -TaskName $i.n -ErrorAction SilentlyContinue; $v = if ($t) { [string]$t.State } else { 'MISSING' } }
    'f' { $v = [string](Test-Path -LiteralPath ([Environment]::ExpandEnvironmentVariables($i.p))) }
    'x' { if ($i.p -eq 'memcomp') { $m = Get-MMAgent -ErrorAction SilentlyContinue; $v = if ($m) { [string]$m.MemoryCompression } else { $null } } elseif ($i.p -eq 'appx') { try { $v = if (Get-AppxPackage -Name $i.n -ErrorAction Stop) { 'present' } else { 'MISSING' } } catch { $v = $null } } }
  }
  $o[$i.k] = $v
}
'${MARK}' + ($o | ConvertTo-Json -Compress)
`
}

/** stdout -> { key: string|null } (null = could not read), or null when the script printed nothing usable. */
function parse(out) {
  const line = String(out || '').split(/\r?\n/).reverse().find(l => l.startsWith(MARK))
  if (!line) return null
  try { const o = JSON.parse(line.slice(MARK.length)); return o && typeof o === 'object' ? o : null } catch { return null }
}

// One probe against one reading -> 'match' | 'miss' | 'na' (service/task missing: nothing to switch) | 'unread'
function check(c, readings) {
  if (c.any) {
    const all = c.any.map(x => check(x, readings))
    return all.includes('match') ? 'match' : all.includes('unread') ? 'unread' : all.includes('miss') ? 'miss' : 'na'
  }
  let now = readings[keyOf(c)]
  if (now === undefined) return 'unread'
  if (c.x === 'appx') return now === 'MISSING' ? 'match' : now === null ? 'unread' : 'miss'   // an app that is not installed is already removed
  if (c.pw) return now === null ? 'unread' : String(now).split(',').every(v => Number(v) === c.eq) ? 'match' : 'miss'
  if (c.s || c.t) {
    if (now === 'MISSING') return 'na'
    if (now === null) return 'unread'
    return String(now).toLowerCase() === String(c.eq).toLowerCase() ? 'match' : 'miss'
  }
  if (c.nofile) return now === null ? 'unread' : now === 'False' || now === 'false' ? 'match' : 'miss'
  if (c.x === 'memcomp') return now === null ? 'unread' : now === 'False' || now === 'false' ? 'match' : 'miss'
  if (now === null) {
    if (c.def === undefined) return 'miss'   // a registry value that is not there is the Windows default
    now = String(c.def)
  } else if (c.byte !== undefined) {
    now = String(now).split(' ')[c.byte]
    if (now === undefined) return 'miss'
  }
  if (c.mask !== undefined) return (Number(now) & c.mask) === c.eq ? 'match' : 'miss'
  if (c.eq && typeof c.eq === 'object') {
    const n = Number(now)
    if (!Number.isFinite(n)) return 'miss'
    if ('ge' in c.eq) return n >= c.eq.ge ? 'match' : 'miss'
    if ('le' in c.eq) return n <= c.eq.le ? 'match' : 'miss'
  }
  return String(now) === String(c.eq) ? 'match' : 'miss'
}

/** readings -> { id: { state: 'all'|'some'|'none'|'unread', values:[{what, want, now, ok}] } } for every id that has a probe. */
function evaluate(readings, p = plan()) {
  const res = {}
  for (const [id, list] of Object.entries(p)) {
    let match = 0, miss = 0, unread = 0
    const values = []
    for (const c of list) {
      const r = readings ? check(c, readings) : 'unread'
      if (r === 'match') match++; else if (r === 'miss') miss++; else if (r === 'unread') unread++
      // any-of: show the way that is in effect, or the first one
      const shown = c.any ? c.any.find(x => readings && check(x, readings) === 'match') || c.any[0] : c
      let now = readings && readings[keyOf(shown)] !== undefined ? readings[keyOf(shown)] : null
      if (now !== null && shown.byte !== undefined) now = String(now).split(' ')[shown.byte]
      values.push({ what: label(shown), want: wantText(shown), now, ok: r === 'match' ? true : r === 'miss' ? false : null, missing: r === 'na' })
    }
    res[id] = { state: unread && !match && !miss ? 'unread' : !match && !miss ? 'na' : miss === 0 ? 'all' : match === 0 ? 'none' : 'some', values }
  }
  return res
}

function label(c) {
  if (c.r) return c.r.replace(/^HK(LM|CU):\\/, 'HK$1\\') + '\\' + c.n + (c.byte !== undefined ? ' [byte ' + c.byte + ']' : '')
  if (c.pw) return 'power plan ' + c.set + ' (AC,DC)'
  if (c.x === 'appx') return 'app ' + c.name
  if (c.s) return 'service ' + c.s
  if (c.t) return 'task ' + c.t + c.n
  if (c.nofile) return c.nofile
  return c.x === 'memcomp' ? 'memory compression' : c.x
}
function wantText(c) {
  if (c.s || c.t) return String(c.eq)
  if (c.nofile || c.x === 'appx') return 'absent'
  if (c.pw) return c.eq + ',' + c.eq
  if (c.mask !== undefined) return 'bit ' + c.mask + ' off'
  if (c.x === 'memcomp') return 'off'
  if (c.eq && typeof c.eq === 'object') return ('ge' in c.eq ? '>= ' + c.eq.ge : '<= ' + c.eq.le)
  return String(c.eq)
}

module.exports = { MARK, plan, requests, keyOf, buildScript, parse, check, evaluate }

/** { id: 'all'|'some'|'none'|'na'|'unread' } for every probed switch, or null when Windows could not be read. For the other status lists in the app. */
async function states(runPS) {
  let r = null
  try { r = await runPS(buildScript(), 60000) } catch { return null }
  const readings = r && r.out ? parse(r.out) : null
  if (!readings) return null
  return Object.fromEntries(Object.entries(evaluate(readings)).map(([id, v]) => [id, v.state]))
}
module.exports.states = states
