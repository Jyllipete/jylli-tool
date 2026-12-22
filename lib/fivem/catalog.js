'use strict'
// The only list of client changes the FiveM tab may make (docs/FIVEM_EVIDENCE.md says why each is in). get(id) looks the id up
// by own property, so an unknown id can never run anything. Every apply goes through the change journal (rec.ps / rec.cmd record
// the exact before and after values; rec.note records the Defender exclusion, which has its own undo handler below).
const { isGameExe } = require('./locate')
const { isStrictSubpath } = require('../paths')
const { plainOrAbsent } = require('../auto-opti/undo-handlers')
const IFEO = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options'
const LAYERS = 'HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers'
const FSO_FLAG = 'DISABLEDXMAXIMIZEDWINDOWEDMODE'

const q = s => "'" + String(s).replace(/'/g, "''") + "'"
const base = p => String(p).replace(/^.*[\\/]/, '')
const safeExe = n => /^[\w.\- ]{1,80}\.exe$/i.test(n)

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

/** The changes that are set per executable. They need the game process: setting only the launcher changes nothing in game. */
const PER_EXE = ['priority', 'io-priority', 'fso']
/** ctx: { exes: [full path], names: [exe names seen running whose path could not be read] } -> what a per-program change targets.
 *  Both lists are empty until a game process is known, so nothing is ever reported as applied to the launcher alone. */
function targets(ctx) {
  const paths = (ctx.exes || []).filter(p => safeExe(base(p)))
  const names = []
  for (const n of [...paths.map(base), ...(ctx.names || []).filter(safeExe)]) if (!names.some(x => x.toLowerCase() === n.toLowerCase())) names.push(n)
  return { names: names.some(isGameExe) ? names : [], paths: paths.some(p => isGameExe(base(p))) ? paths : [] }
}

/** IFEO PerfOptions value 3 for every target; nothing is written when any of them already holds another tab's value. */
async function setPerf(ctx, rec, deps, value) {
  const { names } = targets(ctx)
  if (!names.length) return { ok: false, error: 'no-exe' }
  for (const e of names) if (await ownedElsewhere(deps, e, value)) return { ok: false, error: 'owned-elsewhere' }
  for (const e of names) {
    const r = await rec.cmd(`reg add "${IFEO}\\${e}\\PerfOptions" /v ${value} /t REG_DWORD /d 3 /f`, 8000)
    if (r && r.ok === false) return { ok: false, error: 'reg-failed' }
  }
  return { ok: true }
}

/** ctx: { exes, names, appDir }. Names come from the folder listing or the process list, never from the renderer. */
const TWEAKS = {
  priority: {
    admin: true, restart: false, risk: 'safe',
    apply: (ctx, rec, deps) => setPerf(ctx, rec, deps, 'CpuPriorityClass'),
  },
  'io-priority': {
    admin: true, restart: false, risk: 'safe',
    apply: (ctx, rec, deps) => setPerf(ctx, rec, deps, 'IoPriority'),
  },
  fso: {
    admin: false, restart: false, risk: 'safe',
    async apply(ctx, rec) {
      const names = targets(ctx).paths
      if (!names.length) return { ok: false, error: 'no-exe' }
      const script = [
        `$k=${q(LAYERS)}`,
        'if(-not (Test-Path $k)){New-Item -Path $k -Force|Out-Null}',
        `foreach($p in @(${names.map(q).join(',')})){`,
        '  $cur=(Get-ItemProperty -Path $k -Name $p -ErrorAction SilentlyContinue).$p',
        `  if($cur -notmatch '${FSO_FLAG}'){ $v=if($cur){$cur+' ${FSO_FLAG}'}else{'~ ${FSO_FLAG}'}; Set-ItemProperty -Path $k -Name $p -Value $v -Type String }`,
        '}',
      ].join('\n')
      const r = await rec.ps(script, 10000)
      return r && r.ok === false ? { ok: false, error: 'ps-failed' } : { ok: true }
    },
  },
  gamebar: {
    admin: false, restart: false, risk: 'safe',
    async apply(ctx, rec) {
      const a = await rec.cmd('reg add "HKCU\\System\\GameConfigStore" /v GameDVR_Enabled /t REG_DWORD /d 0 /f', 6000)
      const b = await rec.cmd('reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR" /v AppCaptureEnabled /t REG_DWORD /d 0 /f', 6000)
      return (a && a.ok === false) || (b && b.ok === false) ? { ok: false, error: 'reg-failed' } : { ok: true }
    },
  },
  defender: {
    admin: true, restart: false, risk: 'confirm',
    async apply(ctx, rec, deps) {
      const dir = ctx.appDir
      if (!dir || /[\r\n"]/.test(dir)) return { ok: false, error: 'bad-path' }
      const had = await defenderHas(deps.runPS, dir)
      if (had === true) return { ok: true }
      await deps.runPS(`Add-MpPreference -ExclusionPath ${q(dir)}`, 15000)
      if (!(await defenderHas(deps.runPS, dir))) return { ok: false, error: 'defender-refused' }   // third-party AV, tamper protection, policy
      rec.note({ kind: 'fivem-defender', path: dir, before: { exists: true, value: false }, after: { exists: true, value: true } })
      return { ok: true }
    },
  },
}
const IDS = Object.keys(TWEAKS)
const get = id => (typeof id === 'string' && has(TWEAKS, id) ? TWEAKS[id] : null)
const meta = id => { const t = get(id); return t ? { id, admin: t.admin, restart: t.restart, risk: t.risk } : null }

/** The CPU & Memory tab (and Pulse) can set the same per-program value. A different value already there is theirs: this tab never overwrites it. */
async function ownedElsewhere(deps, exe, name) {
  if (!deps || !deps.runPS || !safeExe(exe)) return false
  try {
    const key = 'Registry::' + IFEO.replace('HKLM', 'HKEY_LOCAL_MACHINE') + '\\' + exe + '\\PerfOptions'
    const r = await deps.runPS("$v=(Get-ItemProperty -LiteralPath " + q(key) + " -Name " + name + " -ErrorAction SilentlyContinue)." + name + "; if($null -ne $v){'JJV:'+$v}", 8000)
    const m = String((r && r.out) || '').match(/JJV:(\d+)/)
    return !!m && Number(m[1]) !== 3
  } catch { return false }
}

async function defenderHas(runPS, dir) {
  const r = await runPS(`$p=(Get-MpPreference -ErrorAction SilentlyContinue).ExclusionPath; if($p -and ($p -contains ${q(dir)})){'JJDEF:1'}else{'JJDEF:0'}`, 12000)
  const m = r && String(r.out || '').match(/JJDEF:([01])/)
  return m ? m[1] === '1' : null
}

/** Journal undo handlers for the two changes the registry recorder cannot see: the Defender exclusion and a patched file.
 *  A file change is compared by content hash, so a same-length edit ("0" to "1") is still a recorded change. */
function handlers(deps) {
  const sha = f => require('crypto').createHash('sha1').update(deps.fs.readFileSync(f)).digest('hex')
  // The journal is user-writable and the app is elevated: only the two client files, and only from a backup we made.
  const trusted = c => /[\\/](CitizenFX\.ini|gta5_settings\.xml)$/i.test(String(c.file || '')) && !!deps.backupDir && isStrictSubpath(deps.backupDir, String(c.backup || '')) && plainOrAbsent(deps.fs, c.file)
  return {
    'fivem-file': {
      read: async c => { try { return { exists: true, value: sha(c.file) } } catch { return { exists: false } } },
      restore: async c => { if (!trusted(c)) return false; try { deps.fs.copyFileSync(c.backup, c.file); return true } catch { return false } },
    },
    'fivem-defender': {
      read: async c => { const v = await defenderHas(deps.runPS, c.path); return v == null ? { unknown: true } : { exists: true, value: v } },
      restore: async c => { await deps.runPS(`Remove-MpPreference -ExclusionPath ${q(c.path)}`, 15000); return (await defenderHas(deps.runPS, c.path)) === false },
    },
  }
}

/** One read-only script: for every change, how many of its targets are set ({ set, of }). `only` limits it to some ids (read-back
 *  after an apply or undo does not need to ask Defender about a registry value). */
function probeScript(ctx, only) {
  const want = id => !only || only.includes(id)
  const { names, paths } = targets(ctx)
  const perf = (key, value) => `$c=@($n|Where-Object{ (Get-ItemProperty -LiteralPath (Join-Path (Join-Path $ifeo $_) 'PerfOptions') -Name ${value}).${value} -eq 3 }).Count; $o.${key}=J $c $n.Count`
  return [
    "$ErrorActionPreference='SilentlyContinue'",
    '$o=[ordered]@{}',
    'function J($set,$of){ [ordered]@{ set=[int]$set; of=[int]$of } }',
    `$n=@(${names.map(q).join(',')})`,
    `$f=@(${paths.map(q).join(',')})`,
    `$ifeo='Registry::${IFEO.replace('HKLM', 'HKEY_LOCAL_MACHINE')}'`,
    want('priority') && perf('priority', 'CpuPriorityClass'),
    want('io-priority') && perf('io', 'IoPriority'),
    `$k=${q(LAYERS)}`,
    want('fso') && `$c=@($f|Where-Object{ ((Get-ItemProperty -LiteralPath $k -Name $_).$_) -match '${FSO_FLAG}' }).Count; $o.fso=J $c $f.Count`,
    want('gamebar') && "$o.gamebar=J (((Get-ItemProperty 'HKCU:\\System\\GameConfigStore').GameDVR_Enabled -eq 0) -and ((Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR').AppCaptureEnabled -eq 0)) 1",
    // Without administrator rights Defender answers "N/A: ..." instead of the list: that is "unknown", never "not excluded".
    want('defender') && (ctx.appDir ? `$d=@((Get-MpPreference).ExclusionPath); if("$d" -like 'N/A*'){ $o.defender=$null } else { $o.defender=J ($d -contains ${q(ctx.appDir)}) 1 }` : '$o.defender=J 0 0'),
    "'JJFV:'+($o|ConvertTo-Json -Compress)",
  ].filter(Boolean).join('\n')
}
/** -> { <id>: { set, of } | null (not asked or unreadable) }, or null when the script produced nothing usable. */
function parseProbe(out) {
  const m = String(out || '').match(/JJFV:(\{.*\})/)
  if (!m) return null
  try {
    const o = JSON.parse(m[1]); const r = {}
    for (const id of IDS) { const v = o[id === 'io-priority' ? 'io' : id]; r[id] = v && Number.isInteger(v.set) && Number.isInteger(v.of) ? { set: v.set, of: v.of } : null }
    return r
  } catch { return null }
}
/** applied = every target is set; null = could not be read. */
const appliedOf = c => (c ? c.of > 0 && c.set === c.of : null)

/** Old-tab tweaks that no longer exist. Restore only: the main process still holds their restore functions. */
const LEGACY = ['fivem-priority', 'fivem-io-priority', 'fivem-defender', 'fivem-hang-fix', 'fivem-gamebar', 'fivem-mouse-accel', 'fivem-power-plan',
  'fivem-network', 'fivem-mmcss', 'fivem-fso', 'fivem-gpu', 'fivem-vm', 'fivem-commandline', 'fivem-streaming-mem', 'fivem-worker-threads',
  'fivem-disable-crash-reporter', 'fivem-disable-anticheat-upload', 'fivem-disable-update-checks', 'fivem-preload-ipl', 'fivem-reduce-draw-distance']

module.exports = { TWEAKS, IDS, LEGACY, PER_EXE, get, meta, handlers, targets, probeScript, parseProbe, appliedOf }
