'use strict'
// Which card each installed game is set to use (Windows' per-program graphics preference) and what the NVIDIA driver holds for it, plus the
// driver settings that apply to all games. Reads are read-only; every write is journaled and read back. Which program belongs to a game comes
// from lib/games (only picked, learned or known executables, never a guess). Side effects come in through deps.
//   deps: { runPS, runRecorded(control, action, meta, fn(ps,cmd,note)), nv (lib/gpu/nvdrs service), library()->[{id,name,exe,running}],
//           isPremium()->bool, nvidia()->bool, now?() }
const nvdrs = require('./nvdrs')
const { DX_KEY, q } = require('../games/catalog')
const { isGameExe, buildOf } = require('../fivem/locate')

const MARK = 'JJGPG:'
const PREF = 'GpuPreference'
const CARD = { default: null, high: '2', low: '1' }          // Windows: 0 / absent = let Windows decide, 1 = power saving, 2 = high performance
const MAX_GAMES = 120

/** The per-program string keeps its other options; only GpuPreference is set or removed. null = nothing left, remove the value. */
function mergePref(existing, value) {
  const map = new Map()
  for (const part of String(existing || '').split(';')) { const i = part.indexOf('='); if (i > 0) map.set(part.slice(0, i).trim(), part.slice(i + 1).trim()) }
  if (value === null) map.delete(PREF); else map.set(PREF, value)
  return map.size ? [...map].map(([k, v]) => `${k}=${v};`).join('') : null
}
function cardOf(text) {
  const m = /(?:^|;)\s*GpuPreference\s*=\s*(\d+)/.exec(String(text || ''))
  return !m || m[1] === '0' ? 'default' : m[1] === '2' ? 'high' : m[1] === '1' ? 'low' : 'other'
}

function readScript(paths) {
  return `$ErrorActionPreference='SilentlyContinue'
$p = Get-ItemProperty -LiteralPath '${DX_KEY}'
$o = [ordered]@{}
foreach ($n in @(${paths.map(q).join(',')})) { $v = if ($p) { $p.PSObject.Properties[$n] } else { $null }; $o[$n] = if ($v) { [string]$v.Value } else { '' } }
'${MARK}' + ($o | ConvertTo-Json -Compress)
`
}
function parseRead(out) {
  const line = String(out || '').split(/\r?\n/).reverse().find(l => l.startsWith(MARK))
  if (!line) return null
  try { const o = JSON.parse(line.slice(MARK.length)); return o && typeof o === 'object' ? o : null } catch { return null }
}
function writeScript(exe, text) {
  const head = "$ErrorActionPreference='Stop'\n"
  if (text === null) return head + `Remove-ItemProperty -LiteralPath '${DX_KEY}' -Name ${q(exe)} -ErrorAction SilentlyContinue`
  return head + `if (-not (Test-Path -LiteralPath '${DX_KEY}')) { New-Item -Path '${DX_KEY}' -Force | Out-Null }\nSet-ItemProperty -LiteralPath '${DX_KEY}' -Name ${q(exe)} -Value ${q(text)} -Type String -Force`
}

const profileName = game => 'Jylli Tool - ' + String(game.name || 'game').replace(/[^\p{L}\p{N} ._()-]/gu, '').slice(0, 80)
const GLOBAL_READ = [...new Set([...nvdrs.allIds('global'), ...nvdrs.allIds('game')])]

/** readings for one profile -> { key: choice } for the settings of that scope (null = could not be read). */
function choices(values, scope) {
  const out = {}
  for (const [key, s] of Object.entries(nvdrs.SETTINGS)) {
    const r = values && values[s.id]
    // all games also shows the frame cap: every game inherits it, although this app only changes it per game
    if (s.scopes.includes(scope) || (scope === 'global' && key === 'frameCap')) out[key] = r ? nvdrs.choiceFor(key, r) : null
  }
  return out
}
const raw = (values, key) => { const r = values && values[nvdrs.SETTINGS[key].id]; return r && r.set ? r.value : null }

function create(deps) {
  const now = deps.now || Date.now
  const premium = () => { try { return deps.isPremium() === true } catch { return false } }
  const nvidia = () => { try { return !deps.nvidia || deps.nvidia() === true } catch { return false } }
  let last = null, busy = false

  async function library() {
    let list = []
    try { list = (await deps.library()) || [] } catch { list = [] }
    return list.filter(g => g && g.id && g.name).slice(0, MAX_GAMES)
  }

  async function readPrefs(paths) {
    if (!paths.length) return {}
    let r = null
    try { r = await deps.runPS(readScript(paths), 30000) } catch { r = null }
    return parseRead(r && r.out)
  }

  async function state() {
    const games = await library()
    const paths = [...new Set(games.map(g => g.exe).filter(Boolean))]
    const prefs = await readPrefs(paths)
    let driver = null, driverError = null
    if (nvidia()) {
      const r = await deps.nv.read([{ exe: '', ids: GLOBAL_READ }, ...paths.map(exe => ({ exe, ids: nvdrs.allIds('game') }))])
      if (r.ok) driver = r.targets
      else driverError = r.error
    } else driverError = 'not-nvidia'
    const global = driver ? { choices: choices(driver[''].values, 'global'), frameCap: raw(driver[''].values, 'frameCap'), shaderCache: raw(driver[''].values, 'shaderCache') } : null
    const rows = games.map(g => {
      const d = driver && g.exe ? driver[g.exe] : null
      return { id: g.id, name: g.name, exe: g.exe || null, running: !!g.running, card: g.exe && prefs ? cardOf(prefs[g.exe]) : null, driver: d ? choices(d.values, 'game') : null }
    })
    const known = rows.filter(x => x.card !== null)
    last = { ok: true, games: rows, global, driverRead: !!driver, driverError, premium: premium(), when: now(),
      totals: { total: known.length, elsewhere: known.filter(x => x.card === 'low').length, unset: known.filter(x => x.card === 'default').length, high: known.filter(x => x.card === 'high').length } }
    return last
  }

  const gameById = async id => { const g = (await library()).find(x => x.id === id); return g && g.exe ? g : null }

  async function setCard({ id, card } = {}) {
    if (busy) return { ok: false, error: 'busy' }
    if (!(card in CARD)) return { ok: false, error: 'unknown-choice' }
    busy = true
    try {
      const g = await gameById(id)
      if (!g) return { ok: false, error: 'unknown-game' }
      const before = await readPrefs([g.exe])
      if (!before) return { ok: false, error: 'not-read' }
      const next = mergePref(before[g.exe], CARD[card])
      if (next === (before[g.exe] || null)) return { ok: true, unchanged: true, ...(await state()) }
      let failed = null
      await deps.runRecorded('gpu2:card:' + g.id, 'apply', { via: 'manual', batchId: 'gpu2-card-' + now() }, async ps => {
        const r = await ps(writeScript(g.exe, next))
        if (!r || r.ok === false) failed = (r && r.err) || 'write-failed'
      })
      const after = await readPrefs([g.exe])
      const verified = !!after && cardOf(after[g.exe]) === card
      if (failed || !verified) return { ok: false, error: failed ? 'write-failed' : 'not-verified' }
      return { ...(await state()), verified: true }
    } finally { busy = false }
  }

  /** scope: 'all' or a game id. key/choice must be in nvdrs.SETTINGS for that scope. Per-game driver settings are Premium. */
  async function setDriver({ scope, key, choice } = {}) {
    if (busy) return { ok: false, error: 'busy' }
    const s = nvdrs.SETTINGS[key], global = scope === 'all'
    const value = nvdrs.valueFor(key, choice)
    if (!s || value === undefined || !s.scopes.includes(global ? 'global' : 'game')) return { ok: false, error: 'unknown-choice' }
    if (!global && !premium()) return { ok: false, error: 'premium_required' }
    if (!nvidia()) return { ok: false, error: 'not-nvidia' }
    busy = true
    try {
      const game = global ? null : await gameById(scope)
      if (!global && !game) return { ok: false, error: 'unknown-game' }
      const exe = game ? game.exe : ''
      const ids = nvdrs.idsOf(key)
      const before = await deps.nv.read([{ exe, ids }])
      if (!before.ok) return { ok: false, error: before.error }
      const was = before.targets[exe].values
      if (ids.some(i => !was[i])) return { ok: false, error: 'not-read' }
      const writes = ids.map(i => ({ id: i, value, shipped: was[i].shipped }))
      let result = null
      await deps.runRecorded('gpu2:driver:' + (game ? game.id : 'all') + ':' + key, 'apply', { via: 'manual', batchId: 'gpu2-driver-' + now() }, async (ps, cmd, note) => {
        result = await deps.nv.apply([{ exe, ids, writes, create: game ? profileName(game) : undefined }])
        if (!result.ok) return
        const t = result.targets[exe]
        for (const i of ids) {
          const a = t.values[i], b = was[i]
          if (!a || (a.set === b.set && (!a.set || a.value === b.value))) continue        // nothing changed for this id: nothing to undo
          note({ kind: nvdrs.KIND, scope: exe, id: i, key, game: game ? game.name : null, profile: game ? profileName(game) : null, created: t.made,
            before: { exists: b.set, value: b.set ? b.value : null, shipped: b.shipped }, after: a.set ? { exists: true, value: a.value } : { exists: false } })
        }
      })
      if (!result || !result.ok) return { ok: false, error: (result && result.error) || 'failed' }
      const t = result.targets[exe]
      const verified = ids.every(i => { const a = t.values[i]; return !!a && (value === null ? !a.set : a.set && a.value === value) })
      if (!verified) return { ok: false, error: ids.some(i => t.writes[i] === nvdrs.NOT_ADMIN) ? 'not-admin' : 'not-verified' }
      return { ...(await state()), verified: true }
    } finally { busy = false }
  }

  return { state, setCard, setDriver, last: () => last }
}

/** FiveM's rows from the file names in FiveM.app\data\cache\subprocess. Each game build is its own program to Windows and to the
 *  driver (FiveM keeps one NVIDIA profile per file), so each gets a row, newest build first. A build downloaded later starts without
 *  the settings made here. -> [{ id, name, exe, running }] */
function fivemRows(dir, names) {
  const list = (names || []).filter(isGameExe).map(n => ({ n, b: buildOf(n) })).sort((a, b) => (b.b || 0) - (a.b || 0))
  return list.map(x => ({ id: x.b ? 'fivem-b' + x.b : 'fivem', name: list.length > 1 && x.b ? 'FiveM (build ' + x.b + ')' : 'FiveM', exe: dir.replace(/[\\/]+$/, '') + '\\' + x.n, running: false }))
}

module.exports = { fivemRows, MARK, CARD, create, mergePref, cardOf, readScript, parseRead, writeScript, profileName, choices }
