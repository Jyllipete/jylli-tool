'use strict'
// Where FiveM and GTA V are on this PC. IVPath in CitizenFX.ini is the documented source (docs/FIVEM_EVIDENCE.md); only when it
// is missing do we ask the Rockstar and Steam registry entries. No fixed drive letters. Every path is checked on disk, and a
// path that does not exist is "not found", never guessed.
// Executables: FiveM.exe is the launcher beside FiveM.app; the game itself runs as FiveM_b<build>_GTAProcess.exe, which FiveM
// writes into FiveM.app\data\cache\subprocess (docs/FIVEM_EVIDENCE.md). The service also remembers names it saw running.
const EXE_RE = /^FiveM(?:(?:_b\d+)?_GTAProcess)?\.exe$/i
const GAME_RE = /^FiveM(?:_b\d+)?_GTAProcess\.exe$/i
const isFivemExe = n => EXE_RE.test(String(n || ''))
const isGameExe = n => GAME_RE.test(String(n || ''))
/** "FiveM_b3258_GTAProcess.exe" -> 3258, anything without a build number -> null. */
const buildOf = n => { const m = String(n || '').match(/^FiveM_b(\d+)_GTAProcess\.exe$/i); return m ? Number(m[1]) : null }

// The install folder (the one that holds FiveM.exe and FiveM.app). FiveM installs into %LOCALAPPDATA%\FiveM unless it is started from an empty
// folder of the user's choice; it then writes where it last ran from to the registry. The usual folder wins when it is there, so the
// registry is only asked (LAST_RUN_SCRIPT, by the caller) when it is not.
const LAST_RUN_SCRIPT = "$ErrorActionPreference='SilentlyContinue'; 'JJLR:' + (Get-ItemProperty 'HKCU:\\Software\\CitizenFX\\FiveM').'Last Run Location'"
function parseLastRun(out) {
  const m = /^JJLR:([A-Za-z]:\\[^\r\n]*)/m.exec(String(out || ''))
  return m ? m[1].trim() : null
}
const defaultRoot = (path, env) => path.join((env && env.LOCALAPPDATA) || '', 'FiveM')
/** -> the install folder; the usual one when FiveM is not found anywhere (its paths then simply do not exist). */
function rootOf({ fs, path, env, lastRun }) {
  const has = r => { try { return fs.existsSync(path.join(r, 'FiveM.app')) } catch { return false } }
  const usual = defaultRoot(path, env)
  if (has(usual)) return usual
  const last = String(lastRun || '').replace(/[\\/]+$/, '')
  if (/^[A-Za-z]:\\/.test(last)) {
    const r = /[\\/]FiveM\.app$/i.test(last) ? path.dirname(last) : last
    if (has(r)) return r
  }
  return usual
}
/** The FiveM executables on disk: the launcher and one game file per game build. First path per name wins. */
function exesIn({ fs, path, root }) {
  const app = path.join(root, 'FiveM.app'), seen = new Set(), out = []
  for (const dir of [root, app, path.join(app, 'data', 'cache', 'subprocess')]) {
    let names = []; try { names = fs.readdirSync(dir) } catch { names = [] }
    for (const n of names) if (isFivemExe(n) && !seen.has(n.toLowerCase())) { seen.add(n.toLowerCase()); out.push(path.join(dir, n)) }
  }
  return out
}

// Running FiveM / GTA processes with their image path (path is empty when Windows does not let it be read).
const PROC_SCRIPT = [
  "$ErrorActionPreference='SilentlyContinue'",
  "Get-Process | Where-Object { $_.Name -match '^(FiveM|GTA5|GTAVLauncher|PlayGTAV|FiveM_b)' } | ForEach-Object { 'JJPR:' + $_.Name + '|' + $_.Path }",
  "'JJPR-END'",
].join('\n')
/** -> [{ name: 'x.exe', path|null }], or null when the script did not finish (never "nothing is running" by mistake). */
function parseProcesses(out) {
  const text = String(out || '')
  if (!/^JJPR-END\s*$/m.test(text)) return null
  return [...text.matchAll(/^JJPR:([^|\r\n]+)\|([^\r\n]*)/gm)].map(m => ({ name: m[1].trim() + '.exe', path: m[2].trim() || null }))
}
const REG_SCRIPT = [
  "$ErrorActionPreference='SilentlyContinue'",
  "$o=[ordered]@{}",
  "$o.rockstar=(Get-ItemProperty 'HKLM:\\SOFTWARE\\WOW6432Node\\Rockstar Games\\Grand Theft Auto V').InstallFolder",
  "$s=(Get-ItemProperty 'HKLM:\\SOFTWARE\\WOW6432Node\\Valve\\Steam').InstallPath",
  "if($s){$m=Join-Path $s 'steamapps\\appmanifest_271590.acf'; if(Test-Path $m){$l=Get-Content $m -Encoding UTF8|Where-Object{$_ -match '\"installdir\"'}|Select-Object -First 1; if($l -match '\"installdir\"\\s+\"([^\"]+)\"'){$o.steam=Join-Path (Join-Path $s 'steamapps\\common') $matches[1]}}}",
  "'JJLOC:'+($o|ConvertTo-Json -Compress)",
].join('\n')

function parseReg(out) {
  const m = String(out || '').match(/JJLOC:(\{.*\})/)
  if (!m) return {}
  try { const o = JSON.parse(m[1]); return { rockstar: typeof o.rockstar === 'string' ? o.rockstar : null, steam: typeof o.steam === 'string' ? o.steam : null } } catch { return {} }
}

/** deps: { fs, path, env, runPS, readIni(text)->{known}, root?()->install folder }. -> facts object (see the keys below). */
async function locate(deps) {
  const { fs, path, env } = deps
  const exists = p => { try { return !!p && fs.existsSync(p) } catch { return false } }
  const local = env.LOCALAPPDATA || '', roam = env.APPDATA || ''
  const root = (deps.root && deps.root()) || defaultRoot(path, env)
  const appDir = path.join(root, 'FiveM.app')
  const out = {
    installed: exists(appDir), appDir, dataDir: path.join(appDir, 'data'), logsDir: path.join(appDir, 'logs'),
    iniPath: path.join(appDir, 'CitizenFX.ini'), iniExists: false, iniText: null,
    settingsPath: path.join(roam, 'CitizenFX', 'gta5_settings.xml'), settingsExists: false,
    gtaPath: null, gtaSource: null, gtaOk: false, exes: [],
  }
  out.iniExists = exists(out.iniPath)
  // FiveM for GTAV Enhanced is a separate client (Cfx.re, early access 2026). Its install and settings paths are not documented in a source we could
  // verify, so this only reports that a folder named like it exists; this tab edits the Legacy client only.
  out.enhanced = { found: false, dirs: [] }
  for (const base of [local, roam]) {
    let names = []; try { names = base ? fs.readdirSync(base) : [] } catch { names = [] }
    for (const n of names) if (/^FiveM.*Enhanced/i.test(n)) out.enhanced.dirs.push(path.join(base, n))
  }
  out.enhanced.found = out.enhanced.dirs.length > 0
  out.settingsExists = exists(out.settingsPath)
  if (out.iniExists) { try { out.iniText = fs.readFileSync(out.iniPath, 'utf8') } catch { out.iniText = null } }

  const cands = []
  if (out.iniText && deps.readIni) { const iv = deps.readIni(out.iniText).known.find(k => k.key === 'IVPath'); if (iv && iv.value) cands.push(['ini', iv.value]) }
  if (!cands.some(c => exists(path.join(c[1], 'GTA5.exe'))) && deps.runPS) {
    let reg = {}
    try { const r = await deps.runPS(REG_SCRIPT, 8000); reg = parseReg(r && r.out) } catch { reg = {} }
    if (reg.rockstar) cands.push(['rockstar', reg.rockstar])
    if (reg.steam) cands.push(['steam', reg.steam])
  }
  for (const [src, p] of cands) if (exists(path.join(p, 'GTA5.exe'))) { out.gtaPath = p; out.gtaSource = src; out.gtaOk = true; break }
  if (!out.gtaPath && cands.length) { out.gtaPath = cands[0][1]; out.gtaSource = cands[0][0] }

  // The executables that are really on disk (the game process name carries the build number). First path per name wins.
  if (out.installed) out.exes = exesIn({ fs, path, root })
  return out
}

module.exports = { rootOf, defaultRoot, exesIn, LAST_RUN_SCRIPT, parseLastRun, locate, parseReg, REG_SCRIPT, PROC_SCRIPT, parseProcesses, isFivemExe, isGameExe, buildOf }
