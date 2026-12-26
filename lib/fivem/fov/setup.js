'use strict'
// Puts the engine into an admin-only folder: the official zip (hash pinned in limits.js), our script files from assets/fov and
// a manifest of everything that can run. This app runs elevated, so verify() re-checks that manifest before every start and
// refuses any extra program, library or script in the folder.
//   deps: fs, path, env, dir, scripts (assets/fov/engine), download(url, file), unzip(zip, dest), lock(dir),
//         signer(file) -> { status, subject }, runInstaller(file) -> exit code, spec? (tests)
const crypto = require('crypto')
const L = require('./limits')

const MANIFEST = 'jylli-manifest.json'
const RUNNABLE = /\.(exe|dll|lua|fws)$/i
// Windows keeps a just-closed program's files locked for a moment: retry instead of failing.
const RM = { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }

/** Everything FWS may not do on its own: no update checks (their script updates travel over plain http), no hotkeys. */
const SETTINGS_XML = `<?xml version="1.0"?>
<Configuration Schema="1.0">
	<StartupSettings>
		<StartupPosition Position_X="-1" Position_Y="-1" RememberPosition="false"/>
		<StartupState FirstUse="false" 1010_FirstUse="false" LicenceAgreed="true" StartMinimized="true" StartWithWindows="false" StartUpdateCheck="false"/>
	</StartupSettings>
	<AppState CompactMode="false">
		<OpenViewports>
			<Viewport PluginNameSpace="WSGF_Plugins" ModuleNameSpace="GTAV" Focus="true"/>
		</OpenViewports>
	</AppState>
	<DisplayDetectionSettings>
		<HardwareOptions NVIDIADetection="true" AMDDetection="true" GenericDetection="true" SoftTHDetection="true"/>
	</DisplayDetectionSettings>
	<UpdateSettings>
		<CoreUpdate AutoCheck_Updates="false" AutoInstall_Updates="false" BETAOptIn="false" LastUpdateCore="0" UpdateCoreFreq="1"/>
		<PluginUpdate AutoCheck_PluginUpdates="false" AutoInstall_PluginUpdates="false" AutoInstall_MissingDeps="false" LastUpdatePlugins="0" UpdatePluginsFreq="2"/>
		<RepositoryUpdate AutoCheck_NewPlugins="false" AutoInstall_NewPlugins="false" LastUpdateRepo="0" UpdateRepoFreq="1"/>
		<Repositorys/>
	</UpdateSettings>
	<HotkeySettings EnableToggle="0" IncreaseFOV="0" DecreaseFOV="0"/>
</Configuration>
`

function create(deps) {
  const { fs, path, dir } = deps
  const exe = path.join(dir, 'FlawlessWidescreen.exe')
  const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')

  function walk(root, sub = '') {
    const out = []
    for (const e of fs.readdirSync(path.join(root, sub), { withFileTypes: true })) {
      const rel = sub ? sub + '/' + e.name : e.name
      if (e.isDirectory()) out.push(...walk(root, rel)); else out.push(rel)
    }
    return out
  }

  /** Copies file by file: fs.cpSync cannot read from inside an asar archive. */
  function copyScripts() {
    for (const rel of walk(deps.scripts)) {
      const to = path.join(dir, rel)
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.writeFileSync(to, fs.readFileSync(path.join(deps.scripts, rel)))
    }
  }

  /** 'missing' | 'ok' | 'changed' (a file differs or vanished, an extra one appeared, or a newer app ships other scripts). */
  function verify() {
    let m
    try { m = JSON.parse(fs.readFileSync(path.join(dir, MANIFEST), 'utf8')) } catch { return 'missing' }
    try {
      const files = walk(dir).filter(f => RUNNABLE.test(f))
      if (files.length !== Object.keys(m.files).length || files.some(f => sha(path.join(dir, f)) !== m.files[f])) return 'changed'
      if (walk(deps.scripts).some(f => RUNNABLE.test(f) && sha(path.join(deps.scripts, f)) !== m.files[f])) return 'changed'
    } catch { return 'changed' }
    return 'ok'
  }

  function missingRuntimes() {
    const win = deps.env.SystemRoot || 'C:\\Windows'
    return L.RUNTIMES.filter(r => L.RUNTIME_DLLS.some(d => !fs.existsSync(path.join(win, r.dir, d))))
  }

  /** Downloads and runs Microsoft's installer for each missing runtime. A file without Microsoft's signature is never run. */
  async function runtimes(tmp) {
    for (const r of missingRuntimes()) {
      const file = path.join(tmp, `vcredist_${r.id}.exe`)
      try { await deps.download(r.url, file) } catch { return { ok: false, error: 'download-failed' } }
      const sig = await deps.signer(file)
      if (!sig || sig.status !== 'Valid' || !/O=Microsoft Corporation\b/.test(sig.subject || '')) return { ok: false, error: 'runtime-unsigned' }
      const code = await deps.runInstaller(file)
      if (code !== 0 && code !== 3010 && code !== 1638) return { ok: false, error: 'runtime-failed' }
    }
    return { ok: true }
  }

  async function install() {
    const want = deps.spec || L.DOWNLOAD
    const tmp = dir + '-tmp'
    const clear = d => fs.rmSync(d, RM)
    try {
      // Both folders are removed and made again: nothing another program left there is kept.
      clear(tmp); clear(dir)
      fs.mkdirSync(tmp, { recursive: true }); await deps.lock(tmp)
      const zip = path.join(tmp, 'fws.zip')
      try { await deps.download(want.url, zip) } catch { return { ok: false, error: 'download-failed' } }
      if (sha(zip) !== want.sha256) return { ok: false, error: 'bad-hash' }
      const rt = await runtimes(tmp)
      if (!rt.ok) return rt
      fs.mkdirSync(dir, { recursive: true }); await deps.lock(dir)
      await deps.unzip(zip, dir)
      copyScripts()
      if (!fs.existsSync(exe)) return { ok: false, error: 'blocked' }   // most often an antivirus taking the unsigned program
      const files = {}
      for (const f of walk(dir).filter(x => RUNNABLE.test(x))) files[f] = sha(path.join(dir, f))
      fs.writeFileSync(path.join(dir, MANIFEST), JSON.stringify({ v: 1, files }, null, 1))
      return { ok: true }
    } catch {
      return { ok: false, error: 'failed' }
    } finally {
      try { clear(tmp) } catch { /* left for the next setup */ }
    }
  }

  /** Before a start: our settings, and no saved control state from an earlier run. */
  function prepare() {
    fs.writeFileSync(path.join(dir, 'settings.xml'), SETTINGS_XML)
    fs.rmSync(path.join(dir, 'PluginCache', 'WSGF_Plugins', 'Modules', 'GTAV', 'EnviromentState.xml'), { force: true })
  }

  function remove() {
    try { fs.rmSync(dir, RM); return { ok: true } } catch { return { ok: false, error: 'locked' } }
  }

  return { install, verify, remove, prepare, missingRuntimes, exe, dir }
}

module.exports = { create, SETTINGS_XML, MANIFEST }
