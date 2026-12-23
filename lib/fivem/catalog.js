'use strict'
// The only list of client changes the FiveM tab may make (docs/FIVEM_EVIDENCE.md says why each is in). get(id) looks the id up
// by own property, so an unknown id can never run anything. Every apply goes through the change journal (rec.ps / rec.cmd record
// the exact before and after values; rec.note records the Defender exclusion, which has its own undo handler below).
const { isGameExe, defaultRoot } = require('./locate')
const { isStrictSubpath } = require('../paths')
const { plainOrAbsent } = require('../auto-opti/undo-handlers')
const { throttleCmd, DX_KEY } = require('../games/catalog')
const Cfg = require('./cfg')
const Mods = require('./mods')
const IFEO = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options'
const LAYERS = 'HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers'
const FSO_FLAG = 'DISABLEDXMAXIMIZEDWINDOWEDMODE'

const q = s => "'" + String(s).replace(/'/g, "''") + "'"
const base = p => String(p).replace(/^.*[\\/]/, '')
const safeExe = n => /^[\w.\- ]{1,80}\.exe$/i.test(n)

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

/** The changes that are set per executable. They need the game process: setting only the launcher changes nothing in game. */
const PER_EXE = ['priority', 'io-priority', 'fso', 'throttle', 'windowed']
/** The ones that need the full path of the game executable, not just its name. */
const NEEDS_PATH = ['fso', 'throttle', 'windowed']
const DX_FLAG = 'SwapEffectUpgradeEnable'
const gamePaths = ctx => targets(ctx).paths.filter(p => isGameExe(base(p)))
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
  // Windows 11 and hybrid processors may park a game's threads on slow cores to save power; this turns that off for FiveM only.
  throttle: {
    admin: true, restart: false, risk: 'safe',
    async apply(ctx, rec, deps) {
      const paths = gamePaths(ctx)
      if (!paths.length || paths.some(p => /["\r\n]/.test(p))) return { ok: false, error: 'no-exe' }
      for (const p of paths) {
        const r = await deps.runPS(`${throttleCmd(p, true)}; if($LASTEXITCODE -eq 0){'JJOK'}`, 15000)
        if (!/JJOK/.test((r && r.out) || '')) return { ok: false, error: 'ps-failed' }
        rec.note({ kind: 'fivem-throttle', path: p, before: { exists: true, value: false }, after: { exists: true, value: true } })
      }
      return { ok: true }
    },
  },
  // "Optimisations for windowed games": the modern presentation path for a game that does not run fullscreen (Windows 11).
  windowed: {
    admin: false, restart: false, risk: 'safe',
    async apply(ctx, rec) {
      const paths = gamePaths(ctx)
      if (!paths.length) return { ok: false, error: 'no-exe' }
      const script = [
        `$k=${q(DX_KEY)}`,
        'if(-not (Test-Path $k)){New-Item -Path $k -Force|Out-Null}',
        `foreach($p in @(${paths.map(q).join(',')})){`,
        '  $cur=[string](Get-ItemProperty -Path $k -Name $p -ErrorAction SilentlyContinue).$p',
        `  if($cur -notmatch '${DX_FLAG}=1;'){ $v=($cur -replace '${DX_FLAG}=\d+;','') + '${DX_FLAG}=1;'; Set-ItemProperty -Path $k -Name $p -Value $v -Type String }`,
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
  const running = async () => { try { return !!(deps.isFivemRunning && await deps.isFivemRunning()) } catch { return false } }
  const env = deps.env || {}
  // fivem.cfg is restored key by key: FiveM rewrites the whole file on exit, so putting back an old copy would undo the player's own changes.
  const cfgOk = c => !!env.APPDATA && Cfg.KEYS.includes(c.key) && String(c.file).toLowerCase() === deps.path.join(env.APPDATA, 'CitizenFX', 'fivem.cfg').toLowerCase() && plainOrAbsent(deps.fs, c.file)
  const cfgState = c => { try { const v = Cfg.read(deps.fs.readFileSync(c.file, 'utf8'))[c.key]; return v == null ? { exists: false } : { exists: true, value: v } } catch { return { exists: false } } }
  // A mod move: only between FiveM's own folders and ours, both rebuilt here from the recorded area and name.
  const modAt = c => (env.LOCALAPPDATA ? Mods.places(deps.path, deps.path.join((deps.root && deps.root()) || defaultRoot(deps.path, env), 'FiveM.app'), c.area, c.name) : null)
  const modState = c => { const p = modAt(c); if (!p) return { unknown: true }; return { exists: true, value: deps.fs.existsSync(p.on) ? 'on' : deps.fs.existsSync(p.off) ? 'off' : 'gone' } }
  return {
    'fivem-cfg': {
      read: async c => cfgState(c),
      restore: async c => {
        if (!cfgOk(c) || await running()) return false
        try {
          const T = require('../textfile')
          const { text, encoding } = T.read(deps.fs, c.file)
          const p = Cfg.patch(text, { [c.key]: c.before && c.before.exists ? c.before.value : null })
          deps.fs.writeFileSync(c.file, p.text, encoding)
          return true
        } catch { return false }
      },
    },
    'fivem-mod': {
      read: async c => modState(c),
      restore: async c => {
        const p = modAt(c)
        if (!p || await running()) return false
        const [from, to] = c.before.value === 'on' ? [p.off, p.on] : [p.on, p.off]
        try { if (deps.fs.existsSync(to)) return false; deps.fs.mkdirSync(deps.path.dirname(to), { recursive: true }); deps.fs.renameSync(from, to); return true } catch { return false }
      },
    },
    'fivem-throttle': {
      read: async c => {
        const r = await deps.runPS("$t=(powercfg /powerthrottling list 2>&1) -join \"`n\"; if($LASTEXITCODE -eq 0){ 'JJTH:' + [int]$t.ToLower().Contains(" + q(String(c.path).toLowerCase()) + ") }", 15000)
        const m = String((r && r.out) || '').match(/JJTH:([01])/)
        return m ? { exists: true, value: m[1] === '1' } : { unknown: true }
      },
      restore: async c => {
        if (!isGameExe(base(c.path)) || /["\r\n]/.test(c.path)) return false
        const r = await deps.runPS(`${throttleCmd(c.path, false)}; if($LASTEXITCODE -eq 0){'JJOK'}`, 15000)
        return /JJOK/.test((r && r.out) || '')
      },
    },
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
    `$g=@(${gamePaths(ctx).map(q).join(',')})`,
    // powercfg only lists the exceptions to an administrator: a refusal is "unknown", never "not set".
    want('throttle') && `$t=(powercfg /powerthrottling list 2>&1) -join "\`n"; if($LASTEXITCODE -ne 0){ $o.throttle=$null } else { $c=@($g|Where-Object{ $t.ToLower().Contains($_.ToLower()) }).Count; $o.throttle=J $c $g.Count }`,
    want('windowed') && `$d=${q(DX_KEY)}; $c=@($g|Where-Object{ ([string](Get-ItemProperty -LiteralPath $d -Name $_).$_) -match '${DX_FLAG}=1;' }).Count; $o.windowed=J $c $g.Count`,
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

module.exports = { TWEAKS, IDS, LEGACY, PER_EXE, NEEDS_PATH, get, meta, handlers, targets, probeScript, parseProbe, appliedOf }
