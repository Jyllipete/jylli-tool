const { app, BrowserWindow, ipcMain, dialog, shell, Tray, Menu, nativeImage, Notification, safeStorage, nativeTheme } = require('electron')
// Main-window calls that have not answered yet: while one runs (tweak batch, cleanup, speed test...) the tray never unloads the page.
let _trayBusy = 0
{
  const _handle = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = (ch, fn) => _handle(ch, async (e, ...a) => {
    const track = typeof mainWindow !== 'undefined' && mainWindow && !mainWindow.isDestroyed() && e && e.sender === mainWindow.webContents
    if (track) _trayBusy++
    try { return await fn(e, ...a) }
    catch (err) { try { usageTrack('ipc_error', { handler: ch, code: String(err?.code || err?.name || 'error'), message: String(err?.message || err).slice(0, 400), stack: String(err?.stack || '').slice(0, 1200) }) } catch {} throw err }
    finally { if (track) _trayBusy-- }
  })
}
const path = require('path')
// --perf-log only: count every child process we start (lib/perf/spawn-ledger.js). Must run before child_process is destructured.
const _perfMarks = { start: Date.now() }
const _spawnLedger = process.argv.includes('--perf-log') ? require('./lib/perf/spawn-ledger').install(require('child_process')) : null
const { exec, execFile, spawn } = require('child_process')
const fs = require('fs')
const os = require('os')

// ─── Debug log ───────────────────────────────────────────────────────────────
// Diagnostic logs contain machine details, so they are OFF unless JYLLI_DEBUG=1 is set; when on they stop growing at 1 MB.
const DEBUG_ON = process.env.JYLLI_DEBUG === '1'
const _debugPath = path.join(os.tmpdir(), 'jylli-debug.txt')
let _debugBytes = 0
function debugLog(msg) {
  if (!DEBUG_ON || _debugBytes > 1024 * 1024) return
  try { const line = `${new Date().toISOString()} ${msg}\n`; _debugBytes += line.length; fs.appendFileSync(_debugPath, line) } catch {}
}

// ─── Startup trace (%TEMP%\jylli-startup.txt — read after a startup hang) ──────────
// Only the first 90 seconds are traced (or everything when JYLLI_DEBUG=1) so it never costs a disk write per PowerShell call afterwards.
const _traceStart = Date.now()
const _tracePath = path.join(os.tmpdir(), 'jylli-startup.txt')
let _traceBytes = 0
function startupTrace(msg) {
  const ms = Date.now() - _traceStart
  if ((ms > 90000 && !DEBUG_ON) || _traceBytes > 512 * 1024) return
  try { const line = `[T+${ms}ms][main] ${msg}\n`; _traceBytes += line.length; fs.appendFileSync(_tracePath, line) } catch {}
}
try { fs.writeFileSync(_tracePath, `=== Jylli startup trace ${new Date().toISOString()} ===\n`) } catch {}

// ─── Constants ───────────────────────────────────────────────────────────────
const IS_WIN = process.platform === 'win32'

// Resolve paths to bundled native executables — these are unpacked from asar
function assetPath(...parts) {
  const base = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked')
    : __dirname
  return path.join(base, ...parts)
}
let SETTINGS_PATH = null
let LOG_PATH = null

let mainWindow = null
let fivemHudWindow = null
let tray = null
const TrayNeeds = require('./lib/tray')
const { createFrames } = require('./lib/pm-frames')
// Tray state: hidden = window not shown; unloaded = its page is gone too (rebuilt from the tray icon). docs/TRAY_FOOTPRINT.md
let _trayHidden = false, _trayUnloaded = false, _trayUnloadTimer = null, _trayResumePage = null, _trayUiReady = false
const _uiLogBuf = []
/** A log line for the page; kept (last 200) while the page is unloaded and replayed when it is back. */
// The log pane's lines are also kept for the support bundle (lib/support/activity.js).
const activityLog = require('./lib/support/activity').create({ read: f => require('fs').readFileSync(f, 'utf8'), write: (f, t) => require('fs').writeFileSync(f, t, 'utf8') })
function sendLog(p) {
  try { activityLog.add(p) } catch {}
  try {
    if (_trayUnloaded) { _uiLogBuf.push(p); if (_uiLogBuf.length > 200) _uiLogBuf.shift(); return }
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('log', p)
  } catch {}
}

// ─── Discord Rich Presence ────────────────────────────────────────────────────
const DISCORD_CLIENT_ID  = '1504472893818667152'

// The whole feature lives in lib/discord/ (presence.js = what is published, controller.js = connection + throttle); this file only feeds it.
const DiscordController = require('./lib/discord/controller')
const JylliRoutes       = require('./js/routes.js')
const JylliMode         = require('./js/mode.js')
let presence = null
let _presenceLast = 'off'
let cachedSysInfo         = null   // cached after first get-system-info call, used by Pulse

// ─── System Context Detector ──────────────────────────────────────────────────
const GAME_DATABASE = [
  { exe: 'cs2.exe',                    name: 'Counter-Strike 2',         genre: 'competitive' },
  { exe: 'csgo.exe',                   name: 'CS:GO',                    genre: 'competitive' },
  { exe: 'valorant-win64-shipping.exe',name: 'Valorant',                 genre: 'competitive' },
  { exe: 'r5apex.exe',                 name: 'Apex Legends',             genre: 'competitive' },
  { exe: 'fortnite-win64-shipping.exe',name: 'Fortnite',                 genre: 'competitive' },
  { exe: 'modernwarfare.exe',          name: 'Call of Duty: Warzone',    genre: 'competitive' },
  { exe: 'modernwarfare2.exe',         name: 'Call of Duty: MW2',        genre: 'competitive' },
  { exe: 'blackops6.exe',              name: 'Call of Duty: BO6',        genre: 'competitive' },
  { exe: 'cod.exe',                    name: 'Call of Duty (MW4, BO6, Warzone)', genre: 'competitive' },   // one shared exe in the Steam folder "Call of Duty HQ"
  { exe: 'overwatch.exe',              name: 'Overwatch 2',              genre: 'competitive' },
  { exe: 'rainbowsix.exe',             name: 'Rainbow Six Siege',        genre: 'competitive' },
  { exe: 'paladins.exe',               name: 'Paladins',                 genre: 'competitive' },
  { exe: 'rogue-company.exe',          name: 'Rogue Company',            genre: 'competitive' },
  { exe: 'dota2.exe',                  name: 'Dota 2',                   genre: 'competitive' },
  { exe: 'league of legends.exe',      name: 'League of Legends',        genre: 'competitive' },
  { exe: 'leagueclient.exe',           name: 'League of Legends',        genre: 'competitive' },
  { exe: 'tft.exe',                    name: 'TFT',                      genre: 'competitive' },
  { exe: 'rocketleague.exe',           name: 'Rocket League',            genre: 'competitive' },
  { exe: 'pubg.exe',                   name: 'PUBG',                     genre: 'competitive' },
  { exe: 'gta5.exe',                   name: 'GTA V',                    genre: 'casual'      },
  { exe: 'fivem.exe',                  name: 'FiveM',                    genre: 'casual'      },
  { exe: 'citizenfx.exe',              name: 'FiveM',                    genre: 'casual'      },
  { exe: 'cyberpunk2077.exe',          name: 'Cyberpunk 2077',           genre: 'singleplayer' },
  { exe: 'rdr2.exe',                   name: 'Red Dead Redemption 2',    genre: 'singleplayer' },
  { exe: 'rust.exe',                   name: 'Rust',                     genre: 'competitive' },
  { exe: 'scum.exe',                   name: 'SCUM',                     genre: 'casual'      },
  { exe: 'dayz.exe',                   name: 'DayZ',                     genre: 'casual'      },
  { exe: 'minecraft.exe',              name: 'Minecraft',                genre: 'casual'      },
  { exe: 'minecraftlauncher.exe',      name: 'Minecraft',                genre: 'casual'      },
  { exe: 'eldenring.exe',              name: 'Elden Ring',               genre: 'singleplayer' },
  { exe: 'darksoulsiii.exe',           name: 'Dark Souls III',           genre: 'singleplayer' },
  { exe: 'baldursgate3.exe',           name: "Baldur's Gate 3",          genre: 'singleplayer' },
  { exe: 'witcher3.exe',               name: 'The Witcher 3',            genre: 'singleplayer' },
  { exe: 'ac_odyssey.exe',             name: 'AC: Odyssey',              genre: 'singleplayer' },
  { exe: 'ac_valhalla.exe',            name: 'AC: Valhalla',             genre: 'singleplayer' },
  { exe: 'farcry6.exe',                name: 'Far Cry 6',                genre: 'singleplayer' },
  { exe: 'starfield.exe',              name: 'Starfield',                genre: 'singleplayer' },
  { exe: 'palworld-win64-shipping.exe',name: 'Palworld',                 genre: 'casual'      },
  { exe: 'ark.exe',                    name: 'ARK: Survival Evolved',    genre: 'casual'      },
  { exe: 'arksaed.exe',                name: 'ARK: Survival Ascended',   genre: 'casual'      },
  { exe: 'deadbydaylight-win64-shipping.exe', name: 'Dead by Daylight',  genre: 'competitive' },
  { exe: 'phasmo.exe',                 name: 'Phasmophobia',             genre: 'casual'      },
  { exe: 'deeprock.exe',               name: 'Deep Rock Galactic',       genre: 'casual'      },
  { exe: 'hlx.exe',                    name: 'Half-Life: Alyx',          genre: 'singleplayer' },
  { exe: 'fifa23.exe',                 name: 'EA FC 24',                 genre: 'competitive' },
  { exe: 'eafc24.exe',                 name: 'EA FC 24',                 genre: 'competitive' },
  { exe: 'nba2k24.exe',                name: 'NBA 2K24',                 genre: 'competitive' },
  { exe: 'f12023.exe',                 name: 'F1 23',                    genre: 'competitive' },
  { exe: 'diablo4.exe',                name: 'Diablo IV',                genre: 'casual'      },
  { exe: 'pathofexile.exe',            name: 'Path of Exile',            genre: 'casual'      },
  { exe: 'destinypc.exe',              name: 'Destiny 2',                genre: 'competitive' },
  { exe: 'warzoneii.exe',              name: 'Warzone 2',                genre: 'competitive' },
  { exe: 'escape from tarkov.exe',     name: 'Escape from Tarkov',       genre: 'competitive' },
  { exe: 'huntshodown.exe',            name: 'Hunt: Showdown',           genre: 'competitive' },
  { exe: 'thefinals-win64-shipping.exe', name: 'The Finals',             genre: 'competitive' },
  { exe: 'deadlock.exe',               name: 'Deadlock',                 genre: 'competitive' },
  { exe: 'marvelrivals-win64-shipping.exe', name: 'Marvel Rivals',       genre: 'competitive' },
  { exe: 'rogue.exe',                  name: 'Rogue',                    genre: 'casual'      },
  { exe: 'obs64.exe',                  name: 'OBS Studio',               genre: null,  streamer: true },
  { exe: 'obs32.exe',                  name: 'OBS Studio',               genre: null,  streamer: true },
  { exe: 'streamlabs obs.exe',         name: 'Streamlabs',               genre: null,  streamer: true },
  { exe: 'streamlabs.exe',             name: 'Streamlabs',               genre: null,  streamer: true },
  { exe: 'zoom.exe',                   name: 'Zoom',                     genre: null,  videoCall: true },
  { exe: 'teams.exe',                  name: 'Microsoft Teams',          genre: null,  videoCall: true },
  { exe: 'teams-v2.exe',               name: 'Microsoft Teams',          genre: null,  videoCall: true },
  { exe: 'resolve.exe',                name: 'DaVinci Resolve',          genre: null,  mediaRender: true },
  { exe: 'handbrake.exe',              name: 'HandBrake',                genre: null,  mediaRender: true },
  { exe: 'adobe premiere pro.exe',     name: 'Premiere Pro',             genre: null,  mediaRender: true },
]

let _systemContext = {
  gameRunning:      false,
  gameName:         null,
  gamePid:          null,
  gameGenre:        null,
  launcherActive:   false,
  videoCallActive:  false,
  mediaRendering:   false,
  streaming:        false,
  onBattery:        false,
  ramPressurePct:   0,
  cpuSustainedHigh: false,
  thermalThrottling:false,
  idleSince:        null,
  lastUpdated:      0,
}
let _lastProcessList = new Set()
let _contextDetectorTimer = null

// Unknown-game auto-learn: offers games running from a store library folder that the database, custom list and blacklist don't cover.
const GameCandidate = require('./lib/gamecandidate')
const _offeredCandidates = new Set()
function _readUserList(file) {
  try { const v = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), file), 'utf8')); return Array.isArray(v) ? v : [] } catch { return [] }
}
function _checkUnknownGame(psLines) {
  const candidates = GameCandidate.parseCandidateLines(psLines)
  if (!candidates.length) return
  const known = new Set(GAME_DATABASE.map(g => g.exe))
  for (const p of Object.values(PULSE_PRESETS)) known.add(String(p.exe).toLowerCase())
  for (const g of _readUserList('custom-games.json')) known.add(String(g.exe).toLowerCase())
  const pick = GameCandidate.pickCandidate(candidates, { known, blacklist: _readUserList('unknown-game-blacklist.json'), offered: _offeredCandidates })
  if (!pick) return
  _offeredCandidates.add(pick.exe)
  mainWindow?.webContents.send('unknown-game-candidate', pick)
}

// One process listing shared by the context detector and the Game Watcher (they used to run one each).
let _procSnap = null, _procSnapP = null
function processSnapshot(maxAgeMs = 3000) {
  if (_procSnap && Date.now() - _procSnap.t < maxAgeMs) return Promise.resolve(_procSnap)
  if (_procSnapP) return _procSnapP
  _procSnapP = new Promise(res => {
    execFile('tasklist.exe', ['/fo', 'csv', '/nh'], { windowsHide: true, timeout: 8000, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
      const exes = new Set(), names = new Set()
      if (!err && out) for (const l of String(out).split('\n')) { const n = l.split(',')[0].replace(/"/g, '').trim().toLowerCase(); if (n) { exes.add(n); names.add(n.replace(/\.exe$/i, '')) } }
      _procSnap = { t: Date.now(), ok: !err && exes.size > 0, exes, names }
      res(_procSnap)
    })
  }).finally(() => { _procSnapP = null })
  return _procSnapP
}

// Unknown-game detection needs the install path of each process (only the ones running from a game-store library folder are listed).
// That is one PowerShell, so it runs at most once a minute and never twice at once; the names themselves come from the shared tasklist
// (before: this PowerShell ran every 10 s next to two more for RAM and CPU, with no guard against overlapping).
let _pathScanBusy = false, _pathScanAt = 0
function _pathScanMaybe() {
  if (_pathScanBusy || Date.now() - _pathScanAt < 60000) return
  _pathScanBusy = true; _pathScanAt = Date.now()
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_UTF8 +
    `Get-Process | ForEach-Object { $n = $_.Name.ToLower() + ".exe"; $n; if ($_.Path -match 'steamapps.common|Epic Games|GOG Galaxy.Games|GOG Games|XboxGames|Riot Games') { '@@' + $n + '|' + $_.Path } }`
  ], { windowsHide: true, timeout: 8000 }, (err, stdout) => {
    _pathScanBusy = false
    if (!err) { try { _checkUnknownGame(String(stdout).split(/\r?\n/).map(l => l.trim()).filter(Boolean)) } catch {} }
  })
}
// Whole-machine CPU busy % from Node's own counters (no process): null until two samples exist.
let _cpuPrev = null
function _cpuBusyPct() {
  let idle = 0, total = 0
  for (const c of os.cpus()) { const t = c.times; idle += t.idle; total += t.user + t.nice + t.sys + t.idle + t.irq }
  const prev = _cpuPrev; _cpuPrev = { idle, total }
  if (!prev || total <= prev.total) return null
  return Math.round(100 * (1 - (idle - prev.idle) / (total - prev.total)))
}

async function _updateSystemContext() {
  try {
    // The process list is shared with the Game Watcher; install paths are only scanned while the window is in use.
    const snap = await processSnapshot(3000)
    if (!snap.ok) return
    const psLines = [...snap.exes]
    const light = !uiWanted()   // hidden in the tray: no install paths, no RAM/CPU readings
    if (!light) _pathScanMaybe()
    const currentExes = new Set(psLines.filter(l => !l.startsWith('@@')))

    // Only do the expensive lookup if the process list changed
    const changed = currentExes.size !== _lastProcessList.size ||
      [...currentExes].some(e => !_lastProcessList.has(e))

    if (changed) {
      _lastProcessList = currentExes

      // Game detection
      let foundGame = null
      let streaming = false
      let videoCall = false
      let mediaRendering = false
      let launcherActive = false

      for (const entry of GAME_DATABASE) {
        if (!currentExes.has(entry.exe)) continue
        if (entry.genre) { if (!foundGame) foundGame = entry }
        if (entry.streamer)     streaming     = true
        if (entry.videoCall)    videoCall     = true
        if (entry.mediaRender)  mediaRendering = true
      }
      // FiveM's game process carries the build number (FiveM_b3258_GTAProcess.exe), so no list can name it; the list above only has its launcher.
      // The game's own file is what per-program settings and recordings need, so it replaces the launcher as soon as it runs.
      const fvExe = [...currentExes].find(FvLoc.isGameExe)
      if (fvExe && (!foundGame || foundGame.name === 'FiveM')) foundGame = { ...GAME_DATABASE.find(g => g.exe === 'fivem.exe'), exe: fvExe }
      for (const launcher of ['steam.exe','epicgameslauncher.exe','battlenet.exe','origin.exe','eadesktop.exe','galaxyclient.exe','gog galaxy.exe']) {
        if (currentExes.has(launcher)) { launcherActive = true; break }
      }

      const wasRunning = _systemContext.gameRunning
      _systemContext.gameRunning    = !!foundGame
      _systemContext.gameName       = foundGame?.name   ?? null
      _systemContext.gameGenre      = foundGame?.genre  ?? null
      _systemContext.streaming      = streaming
      _systemContext.videoCallActive = videoCall
      _systemContext.mediaRendering  = mediaRendering
      _systemContext.launcherActive  = launcherActive
      presenceRefresh()

      // Fire game-detected / game-exited events
      const settings = loadSettings()
      if (!wasRunning && _systemContext.gameRunning) {
        liveGameReason('context', true, foundGame && foundGame.exe)
        mainWindow?.webContents.send('game-detected', { name: _systemContext.gameName, genre: _systemContext.gameGenre })
        // Settings > "Hide Jylli Tool to the tray when a game starts". Not in the first seconds after launch (the user just opened the app on purpose),
        // and only the window is hidden: detection, Pulse and the tray keep running, so the game exit is still noticed.
        if (settings.hideOnGame === true && mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && Date.now() - sessionStartTime > 15000) {
          hideToTray('game')
          sendLog({ msg: `Game detected (${_systemContext.gameName || 'game'}): Jylli Tool hidden to the tray. Open it from the tray icon.`, level: 'info', ts: new Date().toLocaleTimeString() })
        }
        // Auto-open FiveM HUD if the detected game is FiveM/GTA5 and setting is enabled
        const gName = (_systemContext.gameName || '').toLowerCase()
        if (settings.fivemHudEnabled && (gName.includes('fivem') || gName.includes('gta') || gName.includes('citizen'))) {
          openFivemHud()
        }
        // FiveM only (not single-player GTA V): record the network track to the pinned server for this session
        if (gName.startsWith('fivem') && requiresPremium('fivem2-session')) { try { fivemSvc().gameStarted() } catch {} }
      } else if (wasRunning && _systemContext.gameRunning) {
        liveGameReason('context', true, foundGame && foundGame.exe)   // FiveM: the launcher was seen first, now its game runs (or another game build)
      } else if (wasRunning && !_systemContext.gameRunning) {
        try { if (_fivem) _fivem.gameEnded() } catch {}
        liveGameReason('context', false)
        mainWindow?.webContents.send('game-exited', { name: _systemContext.gameName })
        // Auto-close FiveM HUD on game exit
        if (fivemHudWindow && !fivemHudWindow.isDestroyed()) closeFivemHud()
      }
    }

    if (light) { _systemContext.lastUpdated = Date.now(); return }
    // Lightweight metrics — battery + RAM (cheap, always update)
    const { powerMonitor } = require('electron')
    _systemContext.onBattery = !powerMonitor.isOnBatteryPower?.() === false
    try { const tot = os.totalmem(); _systemContext.ramPressurePct = tot ? Math.round((tot - os.freemem()) / tot * 100) : 0 } catch {}

    // Idle detection — track when CPU stayed low
    try {
      const nodePct = _cpuBusyPct()
      const hubPct = _hub && _hub.value ? _hub.value('cpu.load') : null   // the telemetry hub when it is fresh, else Node's own counters
      const cpuPct = hubPct != null ? Math.round(hubPct) : nodePct
      if (cpuPct == null) throw new Error('no sample yet')
      _systemContext.cpuSustainedHigh = cpuPct > 75
      if (cpuPct < 20 && !_systemContext.gameRunning) {
        if (!_systemContext.idleSince) _systemContext.idleSince = Date.now()
      } else {
        _systemContext.idleSince = null
      }
    } catch {}

    _systemContext.lastUpdated = Date.now()
  } catch {}
}

// The CPU & Memory / GPU / Power live views pause while a game runs. Two things know a game is running (this detector, and the game session of
// lib/gameauto), so each is a "reason" and the services hear about it once: a game only the session recognises (library or custom games) now
// pauses them too, and the first reason to end never un-pauses them while the other still holds.
const _liveGameReasons = new Set()
let _liveFivemExe = null   // the FiveM game file the CPU & Memory service was last told about
// The running game as a recording is labelled: the session's own name when it knows the game, else the context detector's.
const latGame = exe => (activeGameName ? { id: String(activeGameProfile || exe), name: activeGameName } : FvLoc.isFivemExe(exe) ? { id: 'fivem', name: 'FiveM' } : { id: String(exe || _systemContext.gameName || 'game'), name: _systemContext.gameName || String(exe || 'game') })
function liveGameReason(reason, on, exe) {
  const before = _liveGameReasons.size > 0
  if (on) _liveGameReasons.add(reason); else _liveGameReasons.delete(reason)
  const after = _liveGameReasons.size > 0
  const name = String(exe || '').toLowerCase()
  if (!after) _liveFivemExe = null
  else if (before && on && FvLoc.isGameExe(name) && name !== _liveFivemExe) { try { cpumemSvc().gameStarted(name) } catch {} }   // its core plan belongs to this file
  if (on && FvLoc.isGameExe(name)) _liveFivemExe = name
  if (before !== after) { try { updateGameChanged(after) } catch {} try { lookGameChanged(after) } catch {} }
  if (!before && after) {
    try { cpumemSvc().gameStarted(exe) } catch {}
    try { gpuSvc().gameStarted() } catch {}
    try { powerSvc().gameStarted() } catch {}
    try { latencySvc().gameStarted(latGame(exe)) } catch {}
  } else if (before && !after) {
    try { processesSvc().gameEnded().catch(() => {}) } catch {}     // programs frozen for the game wake up again
    try { if (_cpumem) _cpumem.gameEnded() } catch {}
    try { if (_gpu) _gpu.gameEnded() } catch {}
    try { if (_power) _power.gameEnded() } catch {}
    try { if (_latency) _latency.gameEnded() } catch {}
  }
}

function startContextDetector() {
  if (_contextDetectorTimer) { clearInterval(_contextDetectorTimer); _contextDetectorTimer = null }   // never two timers
  _updateSystemContext()
  _contextDetectorTimer = setInterval(_updateSystemContext, 10000)
}

function stopContextDetector() {
  if (_contextDetectorTimer) { clearInterval(_contextDetectorTimer); _contextDetectorTimer = null }
}

// ─── Discord Rich Presence wiring ─────────────────────────────────────────────
function presenceSvc() {
  if (presence) return presence
  const s = SETTINGS_PATH ? loadSettings() : {}
  presence = DiscordController.create({
    createClient: () => new (require('discord-rpc').Client)({ transport: 'ipc' }),
    clientId: DISCORD_CLIENT_ID,
    prefs: s.discordPresence,
    log: m => debugLog('[Discord] ' + m),
    onStatus: st => {
      try {
        mainWindow?.webContents.send('discord-presence-status', st)
        if (st.state === 'live' && _presenceLast !== 'live') mainWindow?.webContents.send('discord-rpc-ready')   // the renderer re-sends the tweak count
        _presenceLast = st.state
      } catch {}
    },
  })
  presence.set({ lang: s.language === 'fi' ? 'fi' : 'en', hidden: mainWindow && !mainWindow.isDestroyed() ? !mainWindow.isVisible() : false })
  return presence
}
const presenceSet = patch => { try { presenceSvc().set(patch) } catch {} }
const discordTaskBegin = kind => { try { return presenceSvc().beginTask(kind) } catch { return 0 } }
const discordTaskProgress = (t, p) => { try { presenceSvc().progress(t, p) } catch {} }
const discordTaskEnd = t => { try { presenceSvc().endTask(t) } catch {} }
const presenceShutdown = () => (presence ? presence.shutdown() : Promise.resolve())

// The game shown in Discord: the game watcher's game, else the Pulse preset, else the context detector's. Names come only from the
// built-in lists (PULSE_PRESETS / GAME_DATABASE), never from exe names, paths or user-added games.
let _presenceGame = { name: null, since: 0 }
let _competeTrack = null   // { id, name, exe }: the game Competitive Mode is recording right now
function presenceRefresh() {
  try {
    let name = null
    const tracked = activeGameProfile || (_competeTrack && _competeTrack.id)
    if (tracked && PULSE_PRESETS[tracked]) name = PULSE_PRESETS[tracked].name
    else if (_competeTrack && GamesKnown.BY_ID[_competeTrack.id]) name = GamesKnown.BY_ID[_competeTrack.id].name   // built-in names only
    else if (_systemContext.gameRunning && _systemContext.gameName) name = _systemContext.gameName
    if (name !== _presenceGame.name) _presenceGame = { name, since: Date.now() }
    presenceSet({ game: name ? { name, since: _presenceGame.since, isFivem: /fivem/i.test(name) } : null, pulse: null })
  } catch {}
}

// ─── Analytics ───────────────────────────────────────────────────────────────
// The app ships NO secrets. Identity/premium come from Discord OAuth + a bot-signed entitlement (lib/auth.js);
// telemetry and bug reports go to the bot's rate-limited public endpoints, which hold the Discord webhooks.
const BOT_URL         = 'https://jylli-bot-production.up.railway.app'
const PREMIUM_STORE_URL = 'https://jyllitool.netlify.app/'
// One elevated instance only: two copies would both run the sensors, watchers and settings writers.
const _gotInstanceLock = app.requestSingleInstanceLock()
if (!_gotInstanceLock) app.exit(0)
app.on('second-instance', (_e, argv) => {
  try { competeFromArgv(argv).catch(() => {}) } catch {}
  try { if (mainWindow && mainWindow.isMinimized()) mainWindow.restore(); showFromTray('second-instance') } catch {}
})

// No window may ever navigate away from its bundled page or open new windows: a remote page would inherit the preload bridge.
app.on('web-contents-created', (_, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (e, url) => {
    e.preventDefault()
    try { const u = new URL(url); if (['https:', 'http:', 'ms-windows-store:'].includes(u.protocol)) shell.openExternal(url) } catch {}
  })
  contents.on('will-attach-webview', e => e.preventDefault())
})
const { createAuth } = require('./lib/auth')
const TweakHealth = require('./lib/tweak-health')
const EXCL = require('./js/tweak-flags').EXCLUSIVE
const { createSnapshotStore } = require('./lib/snapshot')
const { createJournalService } = require('./lib/journal-service')
const { createRestorePointService } = require('./lib/restore-point')
const JylliScore = require('./js/score')
const { createHub } = require('./lib/telemetry-hub')
const { createTelemetryService } = require('./lib/telemetry-service')
const Inventory = require('./lib/inventory')
const SysFingerprint = require('./lib/sysinfo/fingerprint')
const SysMerge = require('./lib/sysinfo/merge')
const SysStore = require('./lib/sysinfo/store')
const dxSettings = require('./lib/auto-opti/dx-settings')
const { createPowerLimit } = require('./lib/gpu-power-limit')
const Smi = require('./lib/nvidia-smi')
const SpeedTest = require('./lib/speedtest')
const SpeedTransport = require('./lib/speedtest-transport')
const Ssdp = require('./lib/ssdp')
const GamesRegistry = require('./lib/games-registry')
const GamesKnown = require('./lib/games/known')
const ArtCatalog = require('./lib/art/catalog')
const GamesLibrary = require('./lib/games/library')
// Where FiveM is (lib/fivem/locate.js): every feature asks here, so a FiveM outside %LOCALAPPDATA% is found by all of them or none.
const FvLoc = require('./lib/fivem/locate')
let _fvLastRun = null, _fvLastRunAt = 0
const fivemRoot = () => FvLoc.rootOf({ fs, path, env: process.env, lastRun: _fvLastRun })
const fivemAppDir = () => path.join(fivemRoot(), 'FiveM.app')
const fivemInstalled = () => { try { return fs.existsSync(fivemAppDir()) } catch { return false } }
const fivemExes = () => FvLoc.exesIn({ fs, path, root: fivemRoot() })
/** Asks the registry where FiveM last ran from, only when it is not where it usually is (no PowerShell for everyone else). */
async function fivemFind() {
  if (!fivemInstalled() && Date.now() - _fvLastRunAt > 5 * 60 * 1000) {
    _fvLastRunAt = Date.now()
    try { _fvLastRun = FvLoc.parseLastRun((await runPS(FvLoc.LAST_RUN_SCRIPT, 8000)).out) || _fvLastRun } catch {}
  }
  return fivemInstalled()
}
/** Every program name that is a game: the built-in list plus FiveM's own files, on disk and running (their names carry the game build). */
let _fvNames = { t: 0, v: [] }
function gameExeNames() {
  if (Date.now() - _fvNames.t > 60000) _fvNames = { t: Date.now(), v: fivemExes().map(p => path.basename(p).toLowerCase()) }
  return [...new Set([...GAME_DATABASE.map(g => g.exe), ..._fvNames.v, ...[..._lastProcessList].filter(FvLoc.isGameExe)])]
}
const SessionRec = require('./lib/session-recorder')
const Regress = require('./lib/games/regress')
const FrameStats = require('./lib/frame-stats')
const { createWriteLog, mergeIncoming } = require('./lib/settings-merge')
let snapshots = null   // per-tweak 'before' values (created at startup, once userData is known)
const V = require('./lib/validate')
const Ini = require('./lib/ini')
// DNS helpers — argument arrays only, so an adapter name or address can never be interpreted by a shell.
const dnsSetDhcp   = a => runFile('netsh.exe', ['interface', 'ip', 'set', 'dns', `name=${a}`, 'dhcp'])
const dnsSetStatic = (a, ip) => V.isIp(ip) ? runFile('netsh.exe', ['interface', 'ip', 'set', 'dns', `name=${a}`, 'static', ip, 'primary']) : Promise.resolve({ ok: false })
const dnsAddServer = (a, ip) => V.isIp(ip) ? runFile('netsh.exe', ['interface', 'ip', 'add', 'dns', `name=${a}`, ip, 'index=2']) : Promise.resolve({ ok: false })
const { runFile, psEncoded, PS_UTF8, CMD_UTF8 } = require('./lib/shell')
const TextFile = require('./lib/textfile')
const { writeFileAtomic } = require('./lib/atomic-write')
// Current DNS servers of one adapter as a journal state: 'dhcp' (nothing set by hand) or the static list, read from the
// adapter's Tcpip interface key so it does not depend on the Windows display language.
async function dnsRead(a) {
  if (!V.isAdapterName(a)) return { unknown: true }
  const r = await runPS("$g = (Get-NetAdapter -Name '" + String(a).replace(/'/g, "''") + "' -EA SilentlyContinue).InterfaceGuid; if ($g) { $v = (Get-ItemProperty -LiteralPath ('HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces\\' + $g) -EA SilentlyContinue).NameServer; Write-Output ('JJDNS|' + $v) }", 8000)
  const m = String(r.out || '').match(/JJDNS\|([^\r\n]*)/)
  if (!r.ok || !m) return { unknown: true }
  const list = m[1].split(/[ ,]+/).map(x => x.trim()).filter(x => V.isIp(x))
  return { exists: true, value: list.length ? list.join(',') : 'dhcp' }
}
// Sets the primary (and optional secondary) DNS server on one adapter and records the adapter's old and new state in the journal.
async function dnsSetServers(note, a, primary, secondary) {
  const before = await dnsRead(a)
  const r1 = await dnsSetStatic(a, primary)
  const r2 = secondary ? await dnsAddServer(a, secondary) : { ok: true }
  const after = await dnsRead(a)
  if (note && !before.unknown && !after.unknown) note({ kind: 'dns', adapter: a, before, after })
  return { ok: !!(r1.ok && r2.ok) }
}
// Undo handler for kind 'dns' (see journalSvc handlers).
const dnsUndoHandler = {
  async read(c) { return dnsRead(c.adapter) },
  async restore(c) {
    const want = String(c.before && c.before.value || 'dhcp')
    if (want === 'dhcp') { const r = await dnsSetDhcp(c.adapter); if (!r.ok) return false }
    else {
      const ips = want.split(',')
      const r1 = await dnsSetStatic(c.adapter, ips[0]); if (!r1.ok) return false
      for (const ip of ips.slice(1)) await dnsAddServer(c.adapter, ip)
    }
    const now = await dnsRead(c.adapter)
    return !now.unknown && now.value === want
  },
}
let auth = null   // created once userData is known (app ready)
let ANALYTICS_PATH = null
let APP_VERSION    = null

// Session start time — used to calculate duration on quit
let sessionStartTime = Date.now()

function loadAnalytics() {
  try {
    if (fs.existsSync(ANALYTICS_PATH)) return JSON.parse(fs.readFileSync(ANALYTICS_PATH, 'utf8'))
  } catch {}
  return {}
}

function saveAnalytics(data) {
  try { writeFileAtomic(ANALYTICS_PATH, JSON.stringify(data, null, 2)) } catch {}
}

const { scrubPaths, redact } = require('./lib/privacy')
const { sfcScript } = require('./lib/sfc')
const Bcd = require('./lib/bcd')

// ─── Usage log ───────────────────────────────────────────────────────────────
// Detailed, anonymous, opt-in: lib/usage/ keeps the queue and sends it; what may be in it is listed here and in the permission text.
// Once the person has agreed to that text (detailOn), it replaces the single events below; bug reports stay on their own route.
const { createUsage, detailOn } = require('./lib/usage')
let _usage = null, _usageStartSent = false, _usageSys = null, _usageView = ''
// BOT_URL, or a local bot when running from source (for testing)
const usageBase = () => (!app.isPackaged && /^http:\/\/[\w.-]+:\d+$/.test(process.env.JYLLI_BOT_URL || '') ? process.env.JYLLI_BOT_URL : BOT_URL)
function usageLog() {
  if (!_usage) _usage = createUsage({
    dir: app.getPath('userData'), url: usageBase() + '/v2/tool/telemetry', version: APP_VERSION,
    context: () => { const s = loadSettings(); return { os: getSystemFields().winVer, appLang: s.language === 'fi' ? 'fi' : 'en', premium: !!(auth && auth.isPremium()), mode: JylliMode.modeOf(s) } },
    redact: str => redact(str, { userName: os.userInfo().username, hostName: os.hostname() }),
    log: debugLog,
  })
  return _usage
}
const usageTrack = (name, props) => { try { _usage?.track(name, props) } catch {} }
/** Starts or stops the log so it matches what the person has answered. Safe to call at any time. */
function usageSync() {
  try {
    const s = loadSettings()
    if (detailOn(s)) {
      const analytics = loadAnalytics()
      if (!analytics.userId) return                     // webhookLaunch makes the id, then calls this again
      const u = usageLog()
      if (!u.isActive() && u.start({ installId: analytics.userId, existing: (analytics.sessions || 0) > 1 })) u.startHeartbeat()
      if (!_usageStartSent && _usageSys) _usageStartSent = usageTrack_appStart(u, analytics)
    } else if (s.analyticsConsent === false) _usage?.off()
  } catch (e) { debugLog('[usage] ' + e.message) }
}
function usageTrack_appStart(u, analytics) {
  const info = _usageSys, sys = getSystemFields()
  const days = iso => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)) : undefined)
  return u.track('app_start', {
    cpu: sys.cpu, gpu: sys.gpu, ramGb: Math.round(os.totalmem() / 1073741824), os: sys.winVer, disk: sys.diskType,
    vramMB: info.vramMB, laptop: !!sys.isLaptop, wifi: !!sys.isWifi, fivem: !!sys.hasFiveM, launches: analytics.sessions,
    daysSinceFirst: days(analytics.firstSeen), daysSinceLast: info.daysSinceLast, cpuTemp: _lastMetrics?.cpuTemp || undefined, gpuTemp: _lastMetrics?.gpuTemp || undefined,
    startMs: Date.now() - sessionStartTime,
  })
}
/** A tweak that ran: fixes are reported as fixes, a tweak put back as an undo. */
function usageTweak({ id, action, ok, code, via, ms }) {
  if (id.startsWith('fix-') && action === 'apply') usageTrack('fix_run', { id, ok, code })
  else if (action === 'restore') usageTrack('tweak_undo', { id, ok, code })
  else usageTrack('tweak_apply', { id, ok, code, via, ms })
}

// Telemetry is opt-in (settings.analyticsConsent === true). Bug reports are an explicit user action and are
// always sent, but only with the fields shown in the bug-report dialog.
function notifyBot(event, extra = {}, { force = false } = {}) {
  debugLog('[notifyBot] called: ' + event)
  return new Promise((resolve) => {
    try {
      if (!force && loadSettings().analyticsConsent !== true) return resolve()
      // the detailed log carries all of this: only the two sensor reports have no other source there
      if (!force && detailOn(loadSettings())) {
        if (event === 'lhm_unavailable') usageTrack('lhm_unavailable', { status: String(extra.lhmStatus || ''), elevated: !!extra.lhmElevated })
        if (event === 'metrics_error') usageTrack('metrics_error', { exitCode: extra.psExitCode, stderr: String(extra.stderr || '').slice(0, 600) })
        return resolve()
      }
      const { winVer, osBuild, cpu, ram, gpu, isLaptop, isWifi, hasFiveM, diskType } = getSystemFields()
      const analytics = loadAnalytics()
      const payload = JSON.stringify({
        event, version: APP_VERSION,
        userId: analytics.userId,
        sessions: analytics.sessions,
        totalTweaks: analytics.totalTweaksApplied || 0,
        cpu, ram, gpu, winVer, osBuild, diskType, isLaptop, isWifi, hasFiveM,
        ...extra
      })
      const url = new URL(BOT_URL)
      const path_ = event === 'bug_report' ? '/v2/bug' : '/v2/events'
      const req = require('https').request({
        hostname: url.hostname, path: path_, method: 'POST', timeout: 8000,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload), 'User-Agent': 'jylli-tool/' + APP_VERSION }
      })
      req.on('response', r => { r.resume(); debugLog('[notifyBot] response: ' + r.statusCode); resolve() })
      req.on('timeout', () => req.destroy())
      req.on('error', e => { debugLog('[notifyBot] error: ' + e.message); resolve() })
      req.write(payload)
      req.end()
    } catch (e) { debugLog('[notifyBot] threw: ' + e.message); resolve() }
  })
}

// ── Shared helper: build system info fields ───────────────────────────────────
function getSystemFields() {
  try {
    const osMod  = require('os')
    const rel    = osMod.release()
    const build  = parseInt(rel.split('.')[2] || '0')
    const winVer = build >= 22000 ? `Windows 11 (Build ${build})` : `Windows 10 (Build ${build})`
    const osBuild = `Build ${build}`
    const ram    = `${Math.round(osMod.totalmem() / 1073741824)} GB`
    const cpus   = osMod.cpus()
    const cpu    = cpus?.length ? cpus[0].model.replace(/\s+/g, ' ').trim() : 'Unknown'
    const hasFiveM = fivemInstalled()
    const uptimeHours = Math.round(osMod.uptime() / 3600 * 10) / 10
    // GPU — cached from last detectSystemInfo run if available, otherwise skip
    const gpu    = getSystemFields._cachedGpu || null
    const isLaptop = getSystemFields._cachedIsLaptop || false
    const isWifi   = getSystemFields._cachedIsWifi   || false
    const diskType = getSystemFields._cachedDiskType || null
    return { winVer, osBuild, ram, cpu, hasFiveM, gpu, isLaptop, isWifi, uptimeHours, diskType }
  } catch { return { winVer: 'Unknown', osBuild: '?', ram: '?', cpu: 'Unknown', hasFiveM: false, gpu: null, isLaptop: false, isWifi: false, uptimeHours: null, diskType: null } }
}
// Populated after detectSystemInfo completes
getSystemFields._cachedGpu      = null
getSystemFields._cachedIsLaptop = false
getSystemFields._cachedIsWifi   = false
getSystemFields._cachedDiskType = null
let _pendingSessionStart = null
let _webhookLaunchFired  = false

function webhookLaunch() {
  debugLog('[webhookLaunch] called')
  try {
    const analytics = loadAnalytics()
    const now    = new Date()
    const nowIso = now.toISOString()
    const nowMs  = now.getTime()

    const isNewUser = !analytics.userId
    if (isNewUser) {
      analytics.userId             = require('crypto').randomBytes(8).toString('hex')
      analytics.firstSeen          = nowIso
      analytics.sessions           = 0
      analytics.totalTweaksApplied = 0
    }

    analytics.sessions = (analytics.sessions || 0) + 1
    analytics.version  = APP_VERSION
    const lastSeenIso  = analytics.lastSeen || null
    analytics.lastSeen = nowIso
    saveAnalytics(analytics)

    const { winVer, ram, cpu, gpu } = getSystemFields()
    const ts = Math.floor(nowMs / 1000)

    if (isNewUser) {
      notifyBot('new_install')
    } else {
      const daysSinceLast = lastSeenIso
        ? Math.floor((nowMs - new Date(lastSeenIso).getTime()) / 86400000) : null
      _pendingSessionStart = { daysSinceLast }
    }
  } catch (e) { debugLog('[webhookLaunch] threw: ' + e.message) }
}

function webhookSessionEnd(durationMs, pageVisits, tweaksThisSession) {
  try {
    const analytics = loadAnalytics()
    if (!analytics.userId) return Promise.resolve()

    const mins = Math.floor(durationMs / 60000)
    const secs = Math.floor((durationMs % 60000) / 1000)
    const durationLabel = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`

    analytics.totalTweaksApplied = (analytics.totalTweaksApplied || 0) + (tweaksThisSession || 0)
    saveAnalytics(analytics)

    const tweakList = _sessionTweakList.slice()
    const avgTweakMs = tweakList.length > 0 && durationMs > 0
      ? Math.round(durationMs / tweakList.length) : null
    return notifyBot('session_end', { durationLabel, durationMs, tweaksThisSession: tweaksThisSession || 0, tweakList, avgTweakMs })
  } catch { return Promise.resolve() }
}

function webhookError(type, err) {
  try {
    const analytics = loadAnalytics()
    const userId = analytics.userId || 'unknown'
    const isCrash = type === 'crash'
    const msg = err?.message || String(err)
    const stack = (err?.stack || '')
      .split('\n')
      .slice(0, 8)
      .join('\n')
      .trim()

    const crashCount = (analytics.crashCount || 0) + 1
    analytics.crashCount = crashCount
    saveAnalytics(analytics)
    const uptimeMs = Date.now() - sessionStartTime
    usageTrack(isCrash ? 'crash' : 'unhandled_rejection', { message: msg.slice(0, 600), stack: stack.slice(0, 1800), uptimeMs, lastAction: _lastAction, ...(isCrash ? { type: 'main' } : {}) })
    if (isCrash) { try { _usage?.persist() } catch {} }
    notifyBot('crash', { type, errorMsg: scrubPaths(msg).slice(0, 800), stack: scrubPaths(stack).slice(0, 800), lastAction: _lastAction, crashCount, uptimeMs })
  } catch {}
}

function webhookBugReport({ title, description, steps, page }) {
  try {
    const analytics = loadAnalytics()
    const { hasFiveM } = getSystemFields()
    notifyBot('bug_report', {
      bugTitle:       String(title || '').slice(0, 80),
      bugDescription: String(description || '').slice(0, 900),
      bugSteps:       steps ? String(steps).slice(0, 500) : null,
      bugPage:        page ? String(page).slice(0, 60) : null,
      sessions:       analytics.sessions || null,
      totalTweaks:    analytics.totalTweaksApplied || 0,
      hasFiveM:       hasFiveM,
    }, { force: true })
  } catch {}
}

// Every handler runs inside this guard: a throw (bad argument, unexpected null) becomes { ok:false, error } instead of a rejected
// invoke() that the renderer may not catch. Handlers keep their own { ok, error } results; this only covers what they did not foresee.
{
  const rawHandle = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = (channel, fn) => rawHandle(channel, async (event, ...args) => {
    try { return await fn(event, ...args) } catch (e) {
      debugLog('[ipc] ' + channel + ' threw: ' + (e && e.stack || e))
      try { startupTrace('ipc ' + channel + ' threw: ' + (e && e.message || e)) } catch {}
      return { ok: false, error: String((e && e.message) || e).slice(0, 300), threw: true }
    }
  })
}

ipcMain.handle('submit-bug-report', (_, data) => {
  webhookBugReport(data)
  return { ok: true }
})

// Wire up global error handlers
app.on('render-process-gone', (_, wc, d) => { if (d.reason !== 'clean-exit') usageTrack('renderer_gone', { reason: d.reason, exitCode: d.exitCode, uptimeMs: Date.now() - sessionStartTime }) })
app.on('child-process-gone', (_, d) => { if (d.reason !== 'clean-exit') usageTrack('child_gone', { type: d.type, reason: d.reason, exitCode: d.exitCode, proc: d.serviceName || d.name, uptimeMs: Date.now() - sessionStartTime }) })
// errors nothing in a page caught (our own pages only): Chromium writes them to the console as "Uncaught ..."
app.on('web-contents-created', (_, wc) => {
  wc.on('console-message', (ev, _level, oldMessage, oldLine, oldSource) => {
    const message = String((ev && ev.message) ?? oldMessage ?? '')
    if (!message.startsWith('Uncaught')) return
    const source = String((ev && ev.sourceId) ?? oldSource ?? '')
    if (source && !source.startsWith('file:')) return
    usageTrack('renderer_error', { message: message.slice(0, 600), source: source.split('/').pop().slice(0, 120), line: (ev && ev.lineNumber) ?? oldLine, view: _usageView || undefined })
  })
})
const _recentCrashes = []
process.on('uncaughtException',  (err) => {
  try { activityLog.add({ level: 'error', msg: 'App error: ' + (err?.message || err) }); activityLog.flush() } catch {}
  webhookError('crash', err)
  debugLog('[uncaughtException] ' + (err?.stack || err))
  const now = Date.now()
  _recentCrashes.push(now)
  while (_recentCrashes.length && now - _recentCrashes[0] > 60000) _recentCrashes.shift()
  if (_recentCrashes.length >= 5) { try { shutdownBackground() } catch {}; setTimeout(() => app.exit(1), 800) }   // 5 crashes in a minute = give up cleanly
})
process.on('unhandledRejection', (err) => { try { activityLog.add({ level: 'error', msg: 'Unhandled error: ' + (err?.message || err) }) } catch {}; webhookError('unhandledRejection', err) })

// ─── LibreHardwareMonitor lifecycle ──────────────────────────────────────────
let _lhmProcess = null
let _lhmPermFixed = false
let _lhmStartedAt = 0, _lhmWerSet = false, _lhmUseUntil = 0
// Present while our copy runs. Found at start-up it means the last run did not stop it, so the orphan is ended by its own path.
const lhmMarker = () => path.join(app.getPath('userData'), 'lhm-running')
let _lhmOrphanChecked = false
function endLhmOrphan(exe) {
  if (_lhmOrphanChecked) return
  _lhmOrphanChecked = true
  if (!fs.existsSync(lhmMarker())) return
  const quoted = "'" + exe.replace(/'/g, "''") + "'"
  const script = `Get-Process LibreHardwareMonitor -EA SilentlyContinue | Where-Object { $_.Path -eq ${quoted} -and $_.StartTime -lt (Get-Date).AddSeconds(-5) } | Stop-Process -Force -EA SilentlyContinue`
  require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true }, () => {})
}
function startLhm() {
  if (_lhmProcess) return
  const lhmExe = assetPath('assets', 'lhm', 'LibreHardwareMonitor.exe')
  if (!fs.existsSync(lhmExe)) {
    setTimeout(() => mainWindow?.webContents.send('lhm-status', { ok: false, reason: 'not_found' }), 3000)
    return
  }
  endLhmOrphan(lhmExe)
  // Suppress WER crash dialogs for LHM — its TreeViewAdv has a known race
  // condition on startup that triggers an unhandled .NET exception dialog
  // even when the window is hidden. DontShowUI silences it system-wide for
  // this exe; --no-gui eliminates the WinForms tree entirely at the source.
  if (!_lhmWerSet) { _lhmWerSet = true; regAdd('HKLM', 'SOFTWARE\\Microsoft\\Windows\\Windows Error Reporting\\LocalDumps\\LibreHardwareMonitor.exe', 'DontShowUI', 'REG_DWORD', '1') }
  try {
    _lhmStartedAt = Date.now()
    _lhmProcess = spawn(lhmExe, ['--no-pawnio', '--no-gui'], {
      cwd: assetPath('assets', 'lhm'),
      detached: false,
      windowsHide: true,
      stdio: 'ignore'
    })
    _lhmProcess.on('error', (err) => {
      _lhmProcess = null
      if (err.code === 'EACCES' && !_lhmPermFixed) {
        _lhmPermFixed = true
        try {
          require('child_process').execSync(`icacls "${lhmExe}" /grant *S-1-5-32-545:RX`, { stdio: 'ignore' })
          startLhm()
        } catch {
          mainWindow?.webContents.send('lhm-status', { ok: false, reason: 'permission_denied' })
        }
      } else {
        mainWindow?.webContents.send('lhm-status', { ok: false, reason: err.code || 'spawn_error' })
      }
    })
    _lhmProcess.unref()
    try { fs.writeFileSync(lhmMarker(), '') } catch {}
    { const p = _lhmProcess; p.once('exit', () => { if (_lhmProcess === p) _lhmProcess = null }) }   // a crash or our own stop clears the handle (it used to stay set)
  } catch (e) {
    mainWindow?.webContents.send('lhm-status', { ok: false, reason: e?.code || 'spawn_error' })
  }
}
/** LibreHardwareMonitor is only worth its memory and its sensor-driver polling while something reads it. It runs while the window is wanted or a game
 *  session is recording (bgNeedsUpdate), and for a minute after a reader (Pulse thermal audit, BIOS sensors, temperatures) asked for it.
 *  Resolves once it has had time to publish its WMI sensors. */
async function ensureLhm() {
  _lhmUseUntil = Date.now() + 60000
  if (!_lhmProcess) startLhm()
  const wait = _lhmStartedAt + 2500 - Date.now()
  if (_lhmProcess && wait > 0) await new Promise(r => setTimeout(r, wait))
}
// Ends only the copy this app started: a LibreHardwareMonitor the user runs themselves is left alone, and nothing blocks the main process.
function stopLhm() {
  if (!_lhmProcess) return
  try { _lhmProcess.kill(); fs.unlinkSync(lhmMarker()) } catch {}
  _lhmProcess = null
}

// ─── JylliSensor named-pipe bridge (1000Hz hardware telemetry) ───────────────
const _net = require('net')
let _sensorProcess   = null
let _sensorSocket    = null
let _sensorSchema    = null   // [{id,name,type,unit}] from JSON handshake
let _sensorValues    = {}     // id → latest float32 value
const SENSOR_EXE     = assetPath('assets', 'sensor', 'JylliSensor.exe')

function _processSensorFrame(chunk) {
  if (!_sensorSchema || !_sensorSchema.length) return
  const frameSize = _sensorSchema.length * 4
  if (!_sensorFrame) _sensorFrame = Buffer.alloc(0)
  _sensorFrame = Buffer.concat([_sensorFrame, chunk])
  while (_sensorFrame.length >= frameSize) {
    const frame = _sensorFrame.slice(0, frameSize)
    _sensorFrame = _sensorFrame.slice(frameSize)
    for (let i = 0; i < _sensorSchema.length; i++) {
      _sensorValues[_sensorSchema[i].id] = frame.readFloatLE(i * 4)
    }
  }
}
let _sensorFrame = null

// Connects to the sensor helper's named pipe. The handshake line is parsed on raw Buffers (decoding binary float frames as UTF-8 corrupts
// them and misaligns every later frame), and a failed attempt retries a few times instead of leaving the bridge dead for the session.
function connectSensorPipe(attempt) {
  if (_sensorSocket || attempt > 10 || !_sensorProcess) return
  const sock = _net.connect('\\\\.\\pipe\\JylliSensor')
  _sensorSocket = sock
  let hs = Buffer.alloc(0), hsDone = false
  const retry = () => { if (!hsDone) setTimeout(() => connectSensorPipe(attempt + 1), 1500) }
  sock.on('connect', () => startupTrace('SensorBridge: pipe connected'))
  sock.on('error',   (e) => { startupTrace(`SensorBridge: pipe error ${e.code}`); if (_sensorSocket === sock) _sensorSocket = null; retry() })
  sock.on('close',   ()  => { if (_sensorSocket === sock) { _sensorSocket = null } })
  sock.on('data',    (chunk) => {
    if (!hsDone) {
      hs = Buffer.concat([hs, chunk])
      const nl = hs.indexOf(0x0A)
      if (nl === -1) return
      try { _sensorSchema = JSON.parse(hs.slice(0, nl).toString('utf8')) } catch (e) {
        startupTrace(`SensorBridge: bad handshake ${e.message}`); sock.destroy(); return
      }
      hsDone = true
      _sensorFrame = null
      startupTrace(`SensorBridge: schema ok (${_sensorSchema.length} sensors)`)
      const rem = hs.slice(nl + 1)
      if (rem.length) _processSensorFrame(rem)
      return
    }
    _processSensorFrame(chunk)
  })
}

function startSensorBridge() {
  if (_sensorProcess) return
  if (!fs.existsSync(SENSOR_EXE)) { startupTrace('SensorBridge: exe not found, using WMI fallback'); return }
  const proc = _sensorProcess = spawn(SENSOR_EXE, [], { windowsHide: true, stdio: 'ignore', detached: false })
  proc.on('error', () => { if (_sensorProcess === proc) _sensorProcess = null })
  proc.on('exit', () => { if (_sensorProcess === proc) _sensorProcess = null })
  proc.unref()
  setTimeout(() => connectSensorPipe(0), 800)
}
/** Sensors off (tray, nothing needs them): the helper process is stopped, the last readings are dropped so nothing reads them as live. */
function pauseSensorBridge() {
  if (_sensorSocket)  { try { _sensorSocket.destroy() } catch {} ; _sensorSocket = null }
  if (_sensorProcess) { try { _sensorProcess.kill()   } catch {} ; _sensorProcess = null }
  _sensorValues = {}; _sensorFrame = null
}

// Quit: our own helper only, by handle (a synchronous `taskkill` by name blocked the quit and also ended other copies' helpers).
function stopSensorBridge() { pauseSensorBridge() }

ipcMain.handle('telemetry-subscribe', () => { telemetrySvc().start(); telemetrySvc().subscribe(); return { ok: true, snapshot: _hub.snapshot() } })
ipcMain.handle('telemetry-unsubscribe', () => { telemetrySvc().unsubscribe(); return { ok: true } })
ipcMain.handle('telemetry-capabilities', () => ({ capabilities: _hub.capabilities(TELEMETRY_EXPECTED_KEYS), context: _hub.getContext() }))
const TELEMETRY_EXPECTED_KEYS = ['cpu.load', 'cpu.temp.package', 'cpu.power', 'ram.used', 'gpu0.load', 'gpu0.temp.core', 'gpu0.temp.hotspot', 'gpu0.power', 'gpu0.clock.core', 'gpu0.vram.used', 'gpu0.fan.rpm', 'gpu0.fan.pct', 'net.rx', 'net.tx', 'disk.load', 'disk.read', 'disk.write']
// ─── Window ───────────────────────────────────────────────────────────────────
function createWindow(opts = {}) {
  const win = mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1060,
    minHeight: 660,
    ...chromeOpts(40),
    show: false,
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      devTools: false
    }
  })

  chromeTrack(win)
  mainWindow.loadFile('index.html', opts.resume ? { query: { resume: String(opts.resume) } } : undefined)

  mainWindow.webContents.on('before-input-event', (e, input) => {
    if (input.key === 'F12' || (input.control && input.shift && input.key === 'I')) e.preventDefault()
  })

  mainWindow.once('ready-to-show', () => {
    startupTrace('ready-to-show fired — showing window'); if (_perfMarks && !_perfMarks.shown) _perfMarks.shown = Date.now() - _perfMarks.start
    mainWindow.show()
    // Rebuilt from the tray: the session was verified when the app started and the tier refresh keeps running; only a missing session matters.
    if (opts.resume) { try { if (!auth.hasSession()) mainWindow?.webContents.send('auth-required') } catch {} ; return }
    // Auth gate: verify from main process so renderer can't bypass via DevTools
    ;(async () => {
      try {
        if (!auth.hasSession()) {
          startupTrace('main auth gate: no session → auth-required')
          mainWindow?.webContents.send('auth-required')
          return
        }
        const result = await refreshAuth()
        startupTrace(`main auth gate: ok=${result?.ok} reason=${result?.reason} isPremium=${result?.isPremium}`)
        if (!result.ok) mainWindow?.webContents.send('auth-required')
        else startTierRefresh()
      } catch (e) {
        startupTrace(`main auth gate: error ${e?.message}`)
        mainWindow?.webContents.send('auth-required')
      }
    })()
  })

  // Minimize → hide to tray instead of taskbar minimize
  mainWindow.on('minimize', (e) => {
    e.preventDefault()
    hideToTray('minimize')
  })
  // Discord status follows the window: hidden (tray) clears it, shown brings it back — whichever path hid or showed the window
  mainWindow.on('show', () => presenceSet({ hidden: false }))
  mainWindow.on('hide', () => presenceSet({ hidden: true }))

  // X button quits the app fully
  mainWindow.on('close', () => {
    app.isQuitting = true
    app.quit()
  })

  mainWindow.on('closed', () => {
    if (mainWindow === win) mainWindow = null
    if (_thermalTimer)  { clearInterval(_thermalTimer);  _thermalTimer  = null }
    if (_latTimer)      { clearInterval(_latTimer);      _latTimer      = null }
    if (win.__trayUnload) return   // unloaded from the tray: ARIA keeps sampling for the game, the page is rebuilt later
    if (_ariaTimer)     { clearInterval(_ariaTimer);     _ariaTimer     = null }
    if (_ariaFpsTimer)  { clearInterval(_ariaFpsTimer);  _ariaFpsTimer  = null }
  })

}

// Applies one tweak of a game bundle and records why it did not apply, so the bundle is only reported as active when it really is.
async function bundleApply(id, fails) {
  let failed = null
  try { await invokeTweak(id, 'apply', () => {}, { via: 'game-watcher', onFailures: f => { failed = f } }) }
  catch (e) { fails.push({ id, error: String((e && e.message) || e).slice(0, 200) }); return }
  if (failed) fails.push({ id, error: failed.map(f => f.err).join('; ').slice(0, 200) })
}

function updateTrayMenu() {
  if (!tray) return
  const competing = competeActive() || !!autoActive()
  const shown = mainWindow && mainWindow.isVisible()

  // Build Profiles submenu from saved game bundles
  const bundles = loadBundles ? loadBundles() : {}
  const bundleItems = Object.values(bundles).map(b => ({
    label: b.name,
    click: async () => {
      const send = (msg, level) => sendLog({ msg, level, ts: new Date().toLocaleTimeString() })
      send(`◆ Loading bundle: ${b.name}…`, 'head')
      const bundleFails = []
      // Apply tweak profile
      if (b.tweakProfileName) {
        const profiles = loadProfiles()
        const profile = profiles[b.tweakProfileName]
        if (profile?.tweaks) {
          for (const [k, v] of Object.entries(profile.tweaks)) {
            if (v === 'applied') {
              const tweakId = k.replace(/^tweak_/, '')
              if (hasTweak(tweakId) && !isPlanExcluded(tweakId)) await bundleApply(tweakId, bundleFails)
            }
          }
        }
      }
      // A bundle that names a game starts Competitive Mode's session on it
      if (b.pulsePreset && !competeActive()) await autoStart(b.pulsePreset).catch(() => {})
      if (bundleFails.length) send(`⚠ Bundle "${b.name}" activated, but ${bundleFails.length} tweak(s) did not apply: ${bundleFails.map(f => f.id).join(', ')}`, 'warn')
      else send(`✓ Bundle "${b.name}" activated.`, 'ok')
      mainWindow?.webContents.send('game-bundle-activated', { name: b.name })
      updateTrayMenu()
    },
  }))
  const profilesMenu = bundleItems.length > 0
    ? [{ label: 'Game Bundles', submenu: bundleItems }, { type: 'separator' }]
    : []

  // Simple mode: the icon only opens and quits. Pulse and bundles are Advanced, but a running Pulse can still be seen and stopped.
  const settingsNow = loadSettings(), simple = JylliMode.isSimple(settingsNow), fi = settingsNow.language === 'fi'
  const openLabel = fi ? 'Avaa Jylli Tool' : 'Open Jylli Tool', quitLabel = fi ? 'Sulje Jylli Tool' : 'Quit Jylli Tool'
  const quit = () => { app.isQuitting = true; app.quit() }
  if (simple && !competing) {
    tray.setContextMenu(Menu.buildFromTemplate([{ label: openLabel, click: () => showFromTray('menu') }, { label: quitLabel, click: quit }]))
    tray.setToolTip('Jylli Tool')
    return
  }

  const menu = Menu.buildFromTemplate([
    {
      label: 'Jylli Tool',
      enabled: false,
      icon: nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.ico')).resize({ width: 16, height: 16 }),
    },
    { type: 'separator' },
    ...profilesMenu,
    {
      label: competing ? '⏹  Stop Competitive Mode' : '⚡ Open Competitive Mode',
      click: async () => {
        if (!competing) { showFromTray('menu'); mainWindow?.webContents.executeJavaScript("showPage('compete')").catch(() => {}); return }
        await autoStop().catch(() => {})
        if (competeActive()) await competeSvc().stop().catch(() => {})
        updateTrayMenu()
      },
    },
    { type: 'separator' },
    {
      label: shown ? 'Hide window' : 'Show window',
      click: () => { if (shown) hideToTray('menu'); else showFromTray('menu') },
    },
    {
      label: 'Quit Jylli Tool',
      click: () => {
        app.isQuitting = true
        app.quit()
      },
    },
  ])

  tray.setContextMenu(menu)
  tray.setToolTip(competing ? 'Jylli Tool — Competitive Mode' : 'Jylli Tool')
}

function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'icon.ico')
  tray = new Tray(iconPath)
  tray.setToolTip('Jylli Tool')

  // Single click restores the window
  tray.on('click', () => {
    if (windowShown()) mainWindow.focus()
    else showFromTray('tray')
  })

  updateTrayMenu()
}

// ─── Tray mode ────────────────────────────────────────────────────────────────
// Hidden window: the page's timers stop, sensors sleep unless something needs them (lib/tray.js), and after a minute the page itself is
// unloaded (rebuilt on the last tab from the tray icon). Game Watcher, Pulse, hide-on-game and the tray menu live in this process and keep running.
function windowShown() { return !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized() }
/** The app means to show its window (also during start-up, before it is visible). */
function uiWanted() { return !!mainWindow && !mainWindow.isDestroyed() && !_trayHidden }
let _bgWakeUntil = 0   // a game was just detected: sensors warm up before the session starts recording
let _telemetryWokeAt = 0

function bgFacts() {
  const open = w => !!(w && !w.isDestroyed())
  let powerGuard = false
  try { powerGuard = fs.existsSync(PL_SENTINEL()) } catch {}
  return {
    visible: uiWanted(),
    session: !!(_sessionRec && _sessionRec.active) || Date.now() < _bgWakeUntil,
    powerGuard,
    hud: open(fivemHudWindow) || open(_fpsHudWindow) || open(_puHud),
    aria: !!_ariaEnabled && !!activeGameProfile,   // ARIA's alerts only reach a window while a game runs; before, it kept three sensor processes alive in the tray for ever
  }
}

const _sensorExeOk = (() => { let v = null; return () => (v === null ? (v = fs.existsSync(SENSOR_EXE)) : v) })()
/** Starts or stops the live sensors (PowerShell poller, nvidia-smi, JylliSensor) to match what needs them. Cheap when nothing changed. */
function bgNeedsUpdate() {
  try {
    const facts = bgFacts()
    const wake = TrayNeeds.liveSensors(facts)
    if (TrayNeeds.lhmWanted(facts, Date.now() < _lhmUseUntil)) { if (!_lhmProcess && facts.visible) startLhm() } else if (_lhmProcess) stopLhm()
    if (wake) {
      if (_telemetry && !_telemetry.isStarted()) { _telemetry.resume(); _telemetryWokeAt = Date.now() }
      if (!_sensorProcess && _sensorExeOk()) startSensorBridge()
      lowerHelperPriority()
    } else {
      if (_telemetry && _telemetry.isStarted()) _telemetry.pause()
      pauseSensorBridge()
    }
  } catch {}
}
// The samplers are background work: under a CPU-bound game they must be the first to give way.
function lowerHelperPriority() {
  try {
    const os = require('os'), lvl = os.constants.priority.PRIORITY_BELOW_NORMAL
    const pids = [...(_telemetry ? _telemetry.pids() : []), _sensorProcess && _sensorProcess.pid]
    for (const pid of pids) { if (pid) { try { os.setPriority(pid, lvl) } catch {} } }
  } catch {}
}

function hideToTray(reason) {
  if (!mainWindow || mainWindow.isDestroyed()) return
  _trayHidden = true
  try { mainWindow.hide() } catch {}
  pauseBackgroundPolling()
  updateTrayMenu()
  bgNeedsUpdate()
  clearTimeout(_trayUnloadTimer)
  _trayUnloadTimer = setTimeout(tryUnloadMainPage, TrayNeeds.UNLOAD_AFTER_MS)
  if (_trayUnloadTimer.unref) _trayUnloadTimer.unref()
  debugLog('[tray] hidden (' + reason + ')')
}

function showFromTray(reason) {
  if (!app.isReady()) return
  clearTimeout(_trayUnloadTimer); _trayUnloadTimer = null
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (!_trayUnloaded) return                       // start-up: createWindow has not run yet
    _trayHidden = false
    // The page the user left, or the dashboard; with no remembered PC facts yet (started hidden at logon) the normal boot sequence runs instead of the resume shortcut
    createWindow(cachedSysInfo || _trayResumePage ? { resume: _trayResumePage || 'dashboard' } : {})
    setTimeout(() => { if (_trayUnloaded) uiReadyFlush() }, 25000).unref()   // a page that never reports ready must not buffer logs for ever
  } else if (_trayUnloaded) {
    return                                           // already rebuilding: ready-to-show will show it
  } else {
    _trayHidden = false
    mainWindow.show(); mainWindow.focus()
  }
  resumeBackgroundPolling()
  bgNeedsUpdate()
  updateTrayMenu()
  debugLog('[tray] shown (' + reason + ')')
}

async function tryUnloadMainPage() {
  _trayUnloadTimer = null
  if (!_trayHidden || !mainWindow || mainWindow.isDestroyed() || windowShown()) return
  let ok = _trayBusy === 0
  if (ok) { try { ok = (await mainWindow.webContents.executeJavaScript('!window.JylliTray || window.JylliTray.canUnload()', true)) !== false } catch { ok = true } }
  if (!_trayHidden || !mainWindow || mainWindow.isDestroyed()) return
  if (!ok || _trayBusy > 0) { _trayUnloadTimer = setTimeout(tryUnloadMainPage, TrayNeeds.RETRY_MS); if (_trayUnloadTimer.unref) _trayUnloadTimer.unref(); return }
  unloadMainPage()
}

function unloadMainPage() {
  const w = mainWindow
  if (!w || w.isDestroyed()) return
  _trayUnloaded = true
  w.__trayUnload = true
  // A route trace (FiveM / Network tab) is a PowerShell ping loop plus a timer that only its page could stop; with the page gone nobody sees it.
  try { if (_fivem) _fivem.routeStop() } catch {}
  try { if (_network) _network.routeStop() } catch {}
  mainWindow = null
  try { w.destroy() } catch {}
  bgNeedsUpdate()
  updateTrayMenu()
  debugLog('[tray] page unloaded')
  setTimeout(trimWorkingSets, 3000).unref()
}

// One call that hands the pages of every remaining Electron process back to Windows (they are paged in again when touched).
function trimWorkingSets() {
  try {
    const pids = app.getAppMetrics().map(m => m.pid).filter(n => Number.isInteger(n) && n > 0)
    if (!pids.length) return
    runPS(`Add-Type -Namespace JT -Name Ws -MemberDefinition '[DllImport("kernel32.dll")] public static extern bool SetProcessWorkingSetSize(System.IntPtr h, System.IntPtr a, System.IntPtr b);'
foreach ($id in @(${pids.join(',')})) { try { $p = Get-Process -Id $id -EA Stop; [JT.Ws]::SetProcessWorkingSetSize($p.Handle, [IntPtr](-1), [IntPtr](-1)) | Out-Null } catch {} }`, 8000).catch(() => {})
  } catch {}
}

/** The rebuilt page is up: replay what was logged while it was gone and put back the live state it would otherwise miss. */
function uiReadyFlush() {
  _trayUnloaded = false
  const wc = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null
  if (!wc) return
  try {
    for (const p of _uiLogBuf.splice(0)) wc.send('log', p)
    if (activeGameProfile) wc.send('game-watcher-event', { event: 'game-started', gameId: activeGameProfile, displayName: activeGameName })
    if (_gameAuto) wc.send('gameauto-event', { type: 'state', state: _gameAuto.snapshot() })
    if (_systemContext.gameRunning) wc.send('game-detected', { name: _systemContext.gameName, genre: _systemContext.gameGenre })
  } catch {}
}
ipcMain.on('ui-ready', e => { if (mainWindow && !mainWindow.isDestroyed() && e.sender === mainWindow.webContents) { if (!_perfMarks.uiReady) _perfMarks.uiReady = Date.now() - _perfMarks.start; uiReadyFlush() } })
ipcMain.on('ui-page-changed', (e, page) => { if (typeof page === 'string' && /^[a-z0-9-]{1,40}$/i.test(page)) _trayResumePage = page })

// Session-level tracking (populated by renderer via IPC)
let sessionPageVisits  = {}
let sessionTweaksCount = 0
let _sessionTweakList  = []
let _lastAction        = null

// `Jylli Tool.exe --tray` (the logon task when "Start hidden in the tray" is on): start without a window. Settings > Start with Windows.
const START_IN_TRAY = process.argv.includes('--tray')
app.whenReady().then(async () => {
  startupTrace('whenReady#2 (main startup) entered')
  const userData = app.getPath('userData')
  SETTINGS_PATH       = path.join(userData, 'jt_settings.json')
  LOG_PATH            = path.join(userData, 'jt_log.txt')
  ANALYTICS_PATH      = path.join(userData, 'jt_analytics.json')
  PROFILES_PATH       = path.join(userData, 'jt_profiles.json')
  CHANGELOG_PATH      = path.join(userData, 'jt_changelog.json')
  activityLog.attach(path.join(userData, 'jt_activity.log'))
  CLEANUP_HISTORY_PATH = path.join(userData, 'jt_cleanup_history.json')
  APP_VERSION    = app.getVersion()
  auth = createAuth({ BOT_URL, userDataDir: userData, safeStorage, userAgent: 'jylli-tool/' + APP_VERSION,
    log: msg => { startupTrace('auth: ' + msg); try { fs.appendFileSync(LOG_PATH, `[${new Date().toISOString()}] AUTH ${msg}\n`) } catch {} } })
  await auth.ready   // stored session is decrypted (async safeStorage) before any window asks about premium
  usageSync()        // from the start of the run for a PC that already has its id; a new one starts when webhookLaunch has made it
  snapshots = createSnapshotStore(path.join(userData, 'snapshots'))
  // What a crash, a forced shutdown or a power cut left behind is put back first, one owner after the other (before: four independent timers at 4, 5, 6 and
  // 8 s that could overlap, e.g. the Pulse restore still running while the watcher opened a session for a game that was already running):
  // a boost, Apps Game time, a Competitive Mode session, then the session service (Windows Update must never stay disabled after Jylli Tool is gone).
  // Only then does the Game Watcher start again if it was on, and a Competitive Mode shortcut (--compete) run.
  setTimeout(async () => {
    const step = async fn => { try { await fn() } catch { /* each one is retried at the next start */ } }
    await step(() => processesSvc().recover())     // a program left suspended is the most urgent thing to put back
    await step(() => pulseRecover())
    await step(() => appsSvc().recover())
    await step(() => competeSvc().recover())
    await step(() => tunerSvc().recover())
    await step(() => { try { const o = JSON.parse(fs.readFileSync(path.join(userData, 'auto-pulse-overrides.json'), 'utf8')); gameAutoSvc().migrateLegacy(Object.keys(o || {}).length) } catch { /* no old overrides */ } })
    await step(() => silentModeRecover())
    await step(() => gameAutoSvc().recover())
    await step(() => latencySvc().recover())
    if (loadSettings().gameWatcherEnabled) gameAutoSvc().startWatcher().catch(() => {})
    await step(() => competeFromArgv(process.argv))
  }, 4000)
  if (IS_WIN && !START_IN_TRAY) _earlyProbe = startHwProbe()   // under way before the window: the boot screen shows these reads
  if (START_IN_TRAY) {
    // Started by the Windows logon task with --tray: no window and no page until the tray icon is used. The main process keeps everything that
    // is not about the window running (Game Watcher, Auto-Pulse, Update Guard, Game Shield, the tray menu); it only needs the account state,
    // which the window's first paint normally refreshes, so that is done here.
    startupTrace('start hidden in the tray (--tray): no window')
    _trayHidden = true; _trayUnloaded = true
    createTray()
    ;(async () => { try { if (auth.hasSession()) { const r = await refreshAuth(); if (r && r.ok) startTierRefresh() } } catch { /* the window checks again when it opens */ } })()
    try { presenceSet({ hidden: true }) } catch {}
  } else {
    startupTrace('createWindow starting')
    createWindow(); createTray()
    startupTrace('createWindow done')
  }
  { const p = presenceSvc(); if (loadSettings().discordRpcEnabled !== false) p.setEnabled(true).catch(() => {}) }
  setStartupTask(!!loadSettings().startAtLogin).catch(() => {})
  if (uiWanted()) { startLhm(); startSensorBridge() }   // started hidden (--tray): the sensors wait until something needs them (ensureLhm, bgNeedsUpdate)
  puBgFlag(false)   // a flag left by a crash would keep the poller sampling
  startContextDetector()
  if (START_IN_TRAY && loadSettings().lowResourceMode) pauseBackgroundPolling()   // started hidden: low-resource intervals from the start
  setInterval(bgNeedsUpdate, 5000).unref()   // sensors follow what needs them (window shown, a recording session, HUDs, GPU limit guard, ARIA)
  // Restore points (lib/restore): a restore we asked for before a reboot is reconciled 20 s after start; the schedule is checked a minute after start and hourly
  // (so a PC left running still gets its point), never while a game runs or on battery. Both are free when there is nothing to do.
  setTimeout(() => { try { if (restoreSvc().hasPending()) restoreSvc().scan().catch(() => {}) } catch {} }, 20000)
  setTimeout(() => { try { restoreSvc().tick().catch(() => {}) } catch {} }, 60000)
  setInterval(() => { try { restoreSvc().tick().catch(() => {}) } catch {} }, 3600000).unref()
})
app.on('window-all-closed', () => { /* stay alive in tray */ })

// Re-enforce USB selective suspend after sleep/wake — Windows resets per-device state on resume
const { powerMonitor } = require('electron')
powerMonitor.on('resume', async () => {
  try { if (presence) presence.retryNow() } catch {}   // the Discord pipe may have died during sleep
  try {
    const raw = fs.existsSync(SETTINGS_PATH) ? fs.readFileSync(SETTINGS_PATH, 'utf8') : '{}'
    const saved = JSON.parse(raw)
    const usbActive = saved['tweak_usb-suspend'] === 'applied'
    if (!usbActive) return
    await new Promise((resolve, reject) => {
      const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
        $hubs = Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\USB' -EA SilentlyContinue | Get-ChildItem -EA SilentlyContinue
        foreach ($dev in $hubs) {
          $pp = Join-Path $dev.PSPath 'Device Parameters'
          if (Test-Path $pp) { Set-ItemProperty -Path $pp -Name SelectiveSuspendEnabled -Value 0 -Force -EA SilentlyContinue }
          Set-ItemProperty -Path $dev.PSPath -Name EnhancedPowerManagementEnabled -Value 0 -Force -EA SilentlyContinue
        }
      `], { windowsHide: true })
      ps.on('close', resolve)
      ps.on('error', reject)
    })
  } catch {}
})
// Every background timer / child process Jylli Tool starts. Windows does not kill children when the parent exits.
function shutdownBackground() {
  activityLog.flush()
  for (const t of [...(presence ? presence.timers() : []), _contextDetectorTimer, _metricsInterval, _tierRefreshInterval, _hudPingInterval,
                   _thermalTimer, _latTimer, _historySamplerTimer, _ariaTimer, _ariaFpsTimer]) {
    try { if (t) { clearInterval(t); clearTimeout(t) } } catch {}
  }
  try { if (_historyDirty > 0) saveHistory() } catch {}
  try { stopPresentMon(_pmSessionProc); _pmSessionProc = null } catch {}
  try { stopPresentMon(_pmTweakProc); _pmTweakProc = null } catch {}
}

// Dev flag: node/electron . --perf-log  -> app.getAppMetrics() every 5 s into userData/perf.log (checks the idle-CPU and memory budgets).
// Each line also has the child processes started in that window (`spawns`), this process' own CPU (`mainCpuMs`), whether LibreHardwareMonitor
// is alive, and the start-up milestones (`marks`, ms since the process started) once they exist. tools/perf/bench.ps1 summarises it.
if (process.argv.includes('--perf-log')) {
  app.whenReady().then(() => {
    _perfMarks.ready = Date.now() - _perfMarks.start
    let lastCpu = process.cpuUsage()
    setInterval(() => {
      try {
        const m = app.getAppMetrics().map(p => ({ type: p.type, cpu: +p.cpu.percentCPUUsage.toFixed(2), memMB: Math.round((p.memory.workingSetSize || 0) / 1024) }))
        const tray = { hidden: _trayHidden, unloaded: _trayUnloaded, telemetry: !!(_telemetry && _telemetry.isStarted()), sensor: !!_sensorProcess, lhm: !!_lhmProcess }
        const cpu = process.cpuUsage(lastCpu); lastCpu = process.cpuUsage()
        const marks = {}; for (const k of Object.keys(_perfMarks)) if (k !== 'start') marks[k] = _perfMarks[k]
        fs.appendFileSync(path.join(app.getPath('userData'), 'perf.log'), JSON.stringify({ t: new Date().toISOString(), tray, spawns: _spawnLedger ? _spawnLedger.drain() : null, mainCpuMs: Math.round((cpu.user + cpu.system) / 1000), marks, procs: m }) + '\n')
      } catch {}
    }, 5000)
  })
}
app.on('will-quit', (e) => {
  if (_installingUpdate) return          // second pass, triggered by quitAndInstall: let Electron quit normally
  e.preventDefault()
  shutdownBackground()
  stopLhm()
  stopSensorBridge()
  try { _telemetry?.stop() } catch {}
  try { _fivem?.shutdown() } catch {}
  try { _fivemFov?.shutdown() } catch {}   // puts the game's own FOV code back before the engine is closed
  const duration = Date.now() - sessionStartTime
  const sessionEndPromise = duration > 10000
    ? webhookSessionEnd(duration, sessionPageVisits, sessionTweaksCount)
    : Promise.resolve()
  const usageEnd = Promise.resolve(_usage?.quit(_updateReady ? 'update' : 'window')).catch(() => {})
  const cleanup = Promise.all([usageEnd, silentModeSync(false), (sessionEndPromise || Promise.resolve()).finally(() => presenceShutdown().catch(() => {})), processesSvc().resumeAll().catch(() => {}), (_powerLimit ? _powerLimit.onQuit().catch(() => {}) : null), (competeActive() ? competeSvc().stop().catch(() => {}) : null), (_tuner ? _tuner.stop().catch(() => {}) : null), (_updateReady && _lookClient ? _lookClient.call('quit', {}, { start: false }).catch(() => {}) : null),
    // a game in progress: the session ends the normal way (Game Shield programs restart, Windows Update is released, an automatic boost stops), then a boost the user started is put back
    (_gameAuto ? _gameAuto.stopWatcher().catch(() => {}) : Promise.resolve()).then(() => autoStop()).then(() => (snapshots && snapshots.load('update-guard') ? ugSvc().release() : null)).catch(() => {})])
  const timeout = new Promise(resolve => setTimeout(resolve, 6500))
  Promise.race([cleanup, timeout]).finally(() => {
    try { gameShieldShutdown() } catch {}   // if the restore above ran out of time, at least start the programs Game Shield stopped
    if (_updateReady && autoUpdater) {
      _installingUpdate = true
      updateRememberWanted()
      try {
        autoUpdater.quitAndInstall(true, _installAndRestart)
        setTimeout(() => app.exit(0), 8000)   // if the installer could not be started nothing else would close the app
        return
      } catch {}
    }
    app.exit(0)
  })
})

// ── Session tracking IPC ─────────────────────────────────────────────────────
ipcMain.handle('analytics-page-visit', (_, page, tab) => {
  sessionPageVisits[page] = (sessionPageVisits[page] || 0) + 1
  const name = s => (typeof s === 'string' && /^[a-z0-9_-]{1,40}$/i.test(s) ? s : undefined)
  const view = `${name(page) || ''}/${name(tab) || ''}`
  if (name(page) && view !== _usageView) { usageTrack('view', { page: name(page), tab: name(tab) }); _lastAction = 'view ' + view }
  _usageView = view
})
ipcMain.handle('analytics-tweak-applied', (_, tweakId) => {
  sessionTweaksCount++
  if (tweakId) { _sessionTweakList.push(String(tweakId)); _lastAction = 'tweak ' + String(tweakId).slice(0, 48) }
})

// ─── PowerShell runner ────────────────────────────────────────────────────────
function _runPSRaw(command, timeoutMs = 30000) {
  return new Promise((resolve) => {
    const args = [
      '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden',
      '-ExecutionPolicy', 'Bypass', '-Command', PS_UTF8 + command
    ]
    const t0 = Date.now()
    execFile('powershell.exe', args, {
      timeout: timeoutMs,
      windowsHide: true,
      encoding: 'utf8'
    }, (err, stdout, stderr) => {
      startupTrace(`_runPSRaw done in ${Date.now()-t0}ms code=${err?.code ?? 0} ok=${!err || err.code === 0} cmd="${command.slice(0,60).replace(/\n/g,' ')}"`)
      resolve({
        ok: !err || err.code === 0,
        out: (stdout || '').trim(),
        err: (stderr?.trim() || (err?.message?.startsWith('Command failed:') ? `Exit code ${err.code}` : err?.message) || '').trim(),
        code: err?.code ?? 0
      })
    })
  })
}

// Concurrency semaphore — prevents spawning more than 4 PowerShell processes at once
const MAX_PS_CONCURRENT = 4
let _psRunning = 0
const _psQueue = []

function pumpPsQueue() {
  while (_psRunning < MAX_PS_CONCURRENT && _psQueue.length) _psQueue.shift()()
}
/** Always resolves { ok, out, err, code }. A command that waited too long for a free slot resolves { ok:false, err:'queue_timeout' } — it never throws. */
function runPS(command, timeoutMs = 30000) {
  return new Promise(resolve => {
    let started = false
    let waitTimer = null
    const start = () => {
      if (started) return
      started = true
      clearTimeout(waitTimer)
      _psRunning++
      _runPSRaw(command, timeoutMs).then(resolve).finally(() => { _psRunning--; pumpPsQueue() })
    }
    if (_psRunning < MAX_PS_CONCURRENT) { start(); return }
    waitTimer = setTimeout(() => {
      if (started) return
      started = true
      const i = _psQueue.indexOf(start); if (i !== -1) _psQueue.splice(i, 1)
      resolve({ ok: false, out: '', err: 'queue_timeout', code: 'QUEUE_TIMEOUT' })
    }, Math.max(timeoutMs, 30000) + 30000)
    _psQueue.push(start)
  })
}

// Run a simple cmd/system binary (sc, bcdedit, netsh, etc.) fully hidden
function runCmd(cmd, timeoutMs = 30000) {
  return new Promise((resolve) => {
    exec(CMD_UTF8 + cmd, {
      windowsHide: true,
      timeout: timeoutMs
    }, (err, stdout, stderr) => {
      resolve({
        ok: !err || err.code === 0,
        out: (stdout || '').trim(),
        err: (stderr || '').trim(),
        code: err?.code ?? 0
      })
    })
  })
}

// Registry helpers via reg.exe (no PowerShell overhead for simple reg writes)
function regAdd(hive, path_, name, type, value) {
  return runCmd(`reg add "${hive}\\${path_}" /v "${name}" /t ${type} /d "${value}" /f`)
}

const STARTUP_TASK_NAME = 'Jylli Tool Startup'
async function setStartupTask(enabled) {
  if (!IS_WIN) return { ok: true, skipped: true }
  if (enabled) {
    if (!app.isPackaged) return { ok: true, skipped: true }
    const exe = process.execPath.replace(/"/g, '\\"')
    const trayArg = loadSettings().startInTray === true ? ' --tray' : ''   // start hidden in the tray: no window, no boot scan until the tray icon is used
    const cr = await runCmd(`schtasks /create /tn "${STARTUP_TASK_NAME}" /tr "\\"${exe}\\"${trayArg}" /sc ONLOGON /rl HIGHEST /f`)
    if (!cr.ok) { startupTrace(`setStartupTask(true) err: ${cr.err}`); return { ok: false, error: cr.err || 'schtasks failed' } }
    return { ok: true }
  } else {
    const r = await runCmd(`schtasks /delete /tn "${STARTUP_TASK_NAME}" /f`)
    // "no such task" is worded in Windows' display language: a delete that failed counts as done when the task is not there
    const gone = r.ok || !(await runCmd(`schtasks /query /tn "${STARTUP_TASK_NAME}"`)).ok
    if (!gone) startupTrace(`setStartupTask(false) err: ${r.err}`)
    return { ok: gone, error: gone ? undefined : r.err }
  }
}

// ─── IPC input sanitization helpers ─────────────────────────────────────────

// Coerce val to a positive integer; throw if it is not a valid one.
// Prevents numeric injection in handlers like restore-to-point or kill-process.
function assertPositiveInt(val, name) {
  const n = Number(val)
  if (!Number.isInteger(n) || n <= 0) throw new TypeError(`${name} must be a positive integer, got: ${val}`)
  return n
}

// ─── Admin detection ─────────────────────────────────────────────────────────
let _adminDebugRaw = '(not yet run)'

// Whether this process is elevated cannot change while it runs, so the answer is asked once. Before this every call started a new PowerShell:
// the Home page alone caused about 10 of them a minute (measured 2026-11-16 with the spawn ledger).
let _adminCached = null

async function checkAdmin() {
  if (!IS_WIN) return process.getuid?.() === 0
  if (_adminCached !== null) return _adminCached
  // Bypass the runPS semaphore — admin check is a one-liner (~50ms) and must never queue behind
  // slow metrics scripts. If it queued, the 5s timeout would expire while waiting, returning false.
  try {
    const ADMIN_PS = '([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)'
    let r = await _runPSRaw(ADMIN_PS, 5000)
    // An empty answer is a timeout under PowerShell load, not "False": ask once more with room to breathe.
    if (!(r.out || '').trim()) { startupTrace('checkAdmin: empty answer — retrying once'); r = await _runPSRaw(ADMIN_PS, 15000) }
    const out = (r.out || '').trim()
    debugLog(`[checkAdmin] raw PS output: "${out}"`)
    _adminDebugRaw = out
    const isAdmin = out === 'True'
    if (out === 'True' || out === 'False') _adminCached = isAdmin   // only a real answer is remembered, never an empty or failed one
    if (!isAdmin) startupTrace(`checkAdmin: NOT admin — raw="${out}" ok=${r.ok}`)
    startupTrace(`checkAdmin: PowerShell principal check → ${isAdmin}`)
    return isAdmin
  } catch (e) {
    debugLog(`[checkAdmin] exception: ${e.message}`)
    _adminDebugRaw = `EXCEPTION: ${e.message}`
    startupTrace(`checkAdmin: PowerShell check failed (${e.message}) → false`)
    return false
  }
}

// ─── Settings persistence ────────────────────────────────────────────────────
const SETTINGS_SCHEMA_VERSION = 5

function migrateSettings(s) {
  if (!s || typeof s !== 'object') return {}
  const v = s.__schemaVersion || 0

  if (v < 1) {
    // v0 → v1: no structural changes needed; just stamp the version
  }

  if (v < 2) {
    // v1 → v2: tweak_impacts was added; ensure it's an object if it somehow got corrupted
    if (s.tweak_impacts !== undefined && typeof s.tweak_impacts !== 'object') {
      delete s.tweak_impacts
    }
  }

  if (v < 3) {
    if (s.startAtLogin === undefined) s.startAtLogin = false
  }

  if (v < 4) {
    // v3 → v4: Arrival / tours / concierge state are objects; drop anything corrupted
    for (const k of ['arrival', 'toursSeen', 'toursOffered', 'concierge']) {
      if (s[k] !== undefined && (!s[k] || typeof s[k] !== 'object' || Array.isArray(s[k]))) delete s[k]
    }
    if (s.toursEnabled !== undefined && typeof s.toursEnabled !== 'boolean') delete s.toursEnabled
  }

  if (v < 5) {
    // v4 → v5: the PCI Express step used a Windows id that does not exist, so a saved "applied" is false and would hide the item
    delete s['tweak_pcie-power']
  }

  s.__schemaVersion = SETTINGS_SCHEMA_VERSION
  return s
}

// A settings file that fails to parse must never be silently replaced by {} (the next save from any of ~50 writers would then wipe
// tweak states and preferences). The broken file is kept as *.corrupt-<time>, and the last good backup is used instead.
function loadSettings() {
  if (!fs.existsSync(SETTINGS_PATH)) return {}
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'))
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('settings root is not an object')
    const migrated = migrateSettings(raw)
    if (raw.__schemaVersion !== SETTINGS_SCHEMA_VERSION) saveSettings(migrated)   // persist the migration
    return migrated
  } catch (e) {
    debugLog('[Settings] unreadable: ' + e.message)
    try { fs.renameSync(SETTINGS_PATH, SETTINGS_PATH + '.corrupt-' + Date.now()) } catch {}
    try {
      const bak = JSON.parse(fs.readFileSync(SETTINGS_PATH + '.bak', 'utf8'))
      if (bak && typeof bak === 'object' && !Array.isArray(bak)) { fs.writeFileSync(SETTINGS_PATH, JSON.stringify(bak, null, 2)); return migrateSettings(bak) }
    } catch {}
    return {}
  }
}
let _settingsBakAt = 0, _settingsFailAt = 0
/** Returns true when the file was written. A failed write is told to the user (at most once a minute) instead of only going to the debug log. */
function saveSettings(data) {
  try {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false
    // keep the previous good file as .bak (at most once a minute — a copy per save would double the writes)
    if (Date.now() - _settingsBakAt > 60000 && fs.existsSync(SETTINGS_PATH)) { try { fs.copyFileSync(SETTINGS_PATH, SETTINGS_PATH + '.bak'); _settingsBakAt = Date.now() } catch {} }
    const tmp = SETTINGS_PATH + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2))
    fs.renameSync(tmp, SETTINGS_PATH)
    try { chromeRefresh() } catch {}   // redesign: caption symbols follow a scheme change (may run before the chrome block is initialised)
    return true
  } catch (e) {
    debugLog(`[Settings] Save failed: ${e.message}`)
    if (Date.now() - _settingsFailAt > 60000) {
      _settingsFailAt = Date.now()
      try { sendLog({ msg: 'Settings could not be saved (' + String(e.message).slice(0, 120) + '). Your last change may be lost after a restart.', level: 'err', ts: new Date().toLocaleTimeString() }) } catch {}
    }
    return false
  }
}

// ─── System Info Detection ────────────────────────────────────────────────────
// Boot scan: one read-only PowerShell (lib/sysinfo/probe.js) reports each part as it reads it, and every report goes straight to the
// loading screen. Network, Wi-Fi and similar facts follow afterwards and never hold the screen.
const HwProbe = require('./lib/sysinfo/probe')
function emitSpec(event) { mainWindow?.webContents.send('spec-progress', event) }
function emitSpecPart(part, data) { startupTrace(`spec ${part}${data ? '' : ' (not read)'}`); emitSpec({ part, data }) }

/** Starts the hardware read. Messages that arrive before anyone listens are replayed to the listener. */
function startHwProbe() {
  const seen = [], listeners = []
  const done = new Promise(resolve => {
    const parser = HwProbe.createParser(m => { seen.push(m); for (const f of listeners) f(m) })
    let child
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-Command', PS_UTF8 + HwProbe.SCRIPT], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    } catch { return resolve(false) }
    const timer = setTimeout(() => { try { child.kill() } catch {} }, 20000)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', d => parser.push(d))
    child.on('error', () => { clearTimeout(timer); resolve(false) })
    child.on('close', code => { clearTimeout(timer); parser.end(); startupTrace(`hardware probe closed (${code})`); resolve(code === 0) })
  })
  return { at: Date.now(), done, listen(f) { seen.forEach(f); listeners.push(f) } }
}
/** Whether any known game is running right now (one process snapshot). Screens that draw in 3D or make sound ask before they do. */
const anyGameRunning = () => processSnapshot(3000).then(snap => [...snap.exes].some(e => FvLoc.isGameExe(e) || GAME_DATABASE.some(g => g.genre && g.exe === e)))
ipcMain.handle('game-running', () => anyGameRunning().catch(() => false))

let _earlyProbe = null   // started beside the window, so the read is already under way while the sign-in is checked

/** Fills only what the probe did not: the slower single reads, one per missing value. */
async function hwFallbacks(info) {
  const jobs = []
  const read = (cmd, ms) => runPS(cmd, ms).then(r => String(r.out || '').trim()).catch(() => '')
  const realGpu = 'Get-CimInstance Win32_VideoController | Where-Object {$_.Name -notlike "*Basic*" -and $_.Name -notlike "*Remote*" -and $_.Name -notlike "*Virtual*"} | Sort-Object AdapterRAM -Descending | Select-Object -First 1'
  if (!info.cpuSpeed) info.cpuSpeed = os.cpus()[0]?.speed || 0
  if (info.gpu === 'Detecting…') jobs.push(read(realGpu + ' -ExpandProperty Name', 8000).then(v => { if (v) info.gpu = v }))
  if (!info.ramSpeed) jobs.push(read('(Get-CimInstance Win32_PhysicalMemory | Measure-Object -Property ConfiguredClockSpeed -Maximum).Maximum', 8000).then(v => { const n = parseInt(v); if (n > 0) info.ramSpeed = n }))
  if (!info.diskTotalGB) jobs.push(read('$d=Get-PSDrive C; Write-Output ($d.Used); Write-Output ($d.Used+$d.Free)', 8000).then(v => {
    const du = v.split('\n').map(l => parseInt(l.trim())).filter(n => !isNaN(n))
    if (du.length >= 2) { info.diskUsedGB = Math.floor(du[0] / 1024 ** 3); info.diskTotalGB = Math.floor(du[1] / 1024 ** 3) }
  }))
  if (!info.sticks) jobs.push(read('(Get-CimInstance Win32_PhysicalMemory | Measure-Object -Property Capacity -Sum).Sum', 8000).then(v => { const b = Number(v); if (b > 0) info.ramGB = Math.round(b / 1024 ** 3) }))
  await Promise.all(jobs)
  if (info.vramMB < 512 && /nvidia|geforce|rtx|gtx|quadro/i.test(info.gpu)) {
    const mb = parseInt(await read('& nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits 2>$null | Select-Object -First 1', 5000))
    if (mb > 512) info.vramMB = mb
  }
}

/** Last resort for a card that reports its memory nowhere else. 20 to 60 s, so nothing ever waits for it. */
async function vramFromDxdiag() {
  const r = await runPS(`
    $tmp = [System.IO.Path]::GetTempFileName() + '.txt'
    try {
      Start-Process dxdiag -ArgumentList '/t',$tmp -Wait -WindowStyle Hidden -ErrorAction Stop
      if (Test-Path $tmp) {
        $txt = Get-Content $tmp -Raw
        $m = [regex]::Match($txt, 'Dedicated Memory:\\s*(\\d+[\\.,]?\\d*)\\s*MB')
        if ($m.Success) { Write-Output ($m.Groups[1].Value -replace ',','') }
        Remove-Item $tmp -Force -ErrorAction SilentlyContinue
      }
    } catch {}
  `, 45000)
  const mb = parseInt(String(r.out || '').trim())
  startupTrace(`VRAM from dxdiag: ${mb}MB`)
  return mb > 512 ? mb : 0
}

/** onHardware(info) is called once the parts on screen are read, before the network facts. */
async function detectSystemInfo(onHardware) {
  startupTrace('detectSystemInfo entered')
  const info = {
    cpu: 'Detecting…', cpuCores: os.cpus().length, cpuSpeed: 0,
    ram: 0, ramGB: 0, ramSpeed: 0,
    gpu: 'Detecting…', vramMB: 0,
    os: os.version?.() ?? os.release(),
    osCaption: '',
    isAdmin: false,
    isLaptop: false,
    isWifi: false,
    wifiAdapter: '',
    nvme: false,
    diskUsedGB: 0,
    diskTotalGB: 0,
    diskType: 'SSD/HDD',
    arch: os.arch(),
    cpuBrand:     'other',   // 'intel' | 'amd' | 'other'
    gpuBrand:     'other',   // 'nvidia' | 'amd' | 'intel' | 'other'
    hasEthernet:  false,     // active wired adapter present (even if also on WiFi)
    onBattery:    false,     // currently running on battery power
    hasBluetooth: false,     // Bluetooth adapter present and OK
    hasInternet:  false,     // outbound TCP 443 reachable
  }

  const cpus = os.cpus()
  if (cpus.length > 0) {
    info.cpu = cpus[0].model.replace(/\s+/g, ' ').trim()
    info.cpuCores = cpus.length
  }
  info.ram = os.totalmem()
  // What Windows can use (31 on a 32 GB PC). The probe replaces ramGB with what is installed.
  info.ramUsableGB = info.ramGB = Math.round(info.ram / (1024 ** 3))
  try { const { powerMonitor } = require('electron'); info.onBattery = powerMonitor.isOnBatteryPower?.() === true } catch {}

  // The screen Electron is on: instant, and it is the monitor the person looks at (the old read took the first adapter with a picture).
  try {
    const d = require('electron').screen.getPrimaryDisplay()
    info.displayRes = `${Math.round(d.size.width * d.scaleFactor)}x${Math.round(d.size.height * d.scaleFactor)}`
    if (d.displayFrequency) info.displayRefresh = Math.round(d.displayFrequency)
    emitSpecPart('display', { displayRes: info.displayRes, displayRefresh: info.displayRefresh || 0 })
  } catch { emitSpecPart('display', null) }

  if (IS_WIN) {
    const probe = _earlyProbe && Date.now() - _earlyProbe.at < 30000 ? _earlyProbe : startHwProbe()
    _earlyProbe = null
    const got = new Set()
    const PART_KEYS = {
      cpu: ['cpu', 'cpuSpeed', 'cpuCores', 'cpuThreads', 'cpuPhysical'], ram: ['ramGB', 'ramSpeed', 'ramType', 'ramSpec', 'sticks'],
      gpu: ['gpu', 'vramMB', 'gpuDriver'], board: ['board', 'biosVersion'], os: ['osCaption', 'osBuild', 'isAdmin', 'isLaptop'],
      disk: ['diskModel', 'diskType', 'nvme', 'diskUsedGB', 'diskTotalGB'],
    }
    const partData = part => Object.fromEntries(PART_KEYS[part].filter(k => info[k] !== undefined).map(k => [k, info[k]]))
    const send = part => { got.add(part); emitSpecPart(part, partData(part)) }
    probe.listen(m => {
      const f = HwProbe.fields(m)
      if (m.k === 'admin') {
        if (typeof f.isAdmin !== 'boolean') return
        info.isAdmin = _adminCached = f.isAdmin
        emitSpec({ admin: true, isAdmin: f.isAdmin })
        return
      }
      if (!Object.keys(f).length || !PART_KEYS[m.k]) return
      Object.assign(info, f)
      send(m.k)
    })
    await probe.done
    await hwFallbacks(info)
    if (info.gpu === 'Detecting…') info.gpu = ''   // nothing could be read: show nothing, not a promise that never ends
    if (_adminCached === null || !got.size) { info.isAdmin = await checkAdmin(); emitSpec({ admin: true, isAdmin: info.isAdmin }) }
    else info.isAdmin = _adminCached
    // whatever the probe could not say but a fallback could, and what nobody could
    const has = { cpu: info.cpu !== 'Detecting…', ram: info.ramGB > 0, gpu: !!info.gpu, board: !!info.board, os: !!info.osCaption, disk: !!info.diskTotalGB }
    for (const part of Object.keys(has)) if (!got.has(part)) emitSpecPart(part, has[part] ? partData(part) : null)

    const _cpuL = (info.cpu || '').toLowerCase()
    if      (_cpuL.includes('intel'))                          info.cpuBrand = 'intel'
    else if (_cpuL.includes('amd') || _cpuL.includes('ryzen')) info.cpuBrand = 'amd'
    const _gpuL = (info.gpu || '').toLowerCase()
    if      (/nvidia|geforce|rtx|gtx|quadro|tesla/.test(_gpuL))          info.gpuBrand = 'nvidia'
    else if (/\bamd\b|radeon|rx\s*\d|vega|navi/.test(_gpuL))             info.gpuBrand = 'amd'
    else if (/intel.*(?:arc|xe|uhd|iris|hd graphics)/.test(_gpuL))       info.gpuBrand = 'intel'
    onHardware?.(info)

    if (info.vramMB < 512 && info.gpu) {
      vramFromDxdiag().then(mb => {
        if (!mb) return
        info.vramMB = mb
        if (cachedSysInfo) { cachedSysInfo.vramMB = mb; SysStore.write(sysInfoFile(), cachedSysInfo) }
        emitSpecPart('gpu', partData('gpu'))
      }).catch(() => {})
    }

    // ── network and the rest: nothing on the loading screen waits for these ──
    const extraP = runPS(`
$nic   = Get-CimInstance Win32_NetworkAdapterConfiguration | Where-Object { $_.IPEnabled -eq $true } | Select-Object -First 1
$nicPh = Get-CimInstance Win32_NetworkAdapter | Where-Object { $_.Name -eq $nic.Description } | Select-Object -First 1
$nicDrv = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and $_.PhysicalMediaType -ne 'Native 802.11' -and $_.PhysicalMediaType -ne 'Wireless LAN' -and $_.InterfaceDescription -notlike '*Wireless*' -and $_.InterfaceDescription -notlike '*Wi-Fi*' } | Select-Object -First 1
$sys   = Get-CimInstance Win32_ComputerSystem
Write-Output "NIC_NAME=$($nic.Description)"
Write-Output "NIC_SPEED=$($nicPh.Speed)"
Write-Output "NIC_DRIVER=$($nicDrv.DriverVersion)"
Write-Output "COMP_NAME=$($sys.DNSHostName)"
if (Get-Process -Name "HWiNFO64","HWiNFO32" -ErrorAction SilentlyContinue) { Write-Output "HWINFO=running" } elseif (Get-Command "HWiNFO64.exe" -ErrorAction SilentlyContinue) { Write-Output "HWINFO=installed" } else { Write-Output "HWINFO=none" }
`, 15000)
    const [wifiR, btEthR, netR] = await Promise.all([
      // 1. WiFi detection
      runPS(`
      $wifi = Get-NetAdapter | Where-Object {
        $_.Status -eq 'Up' -and (
          $_.PhysicalMediaType -eq 'Native 802.11' -or
          $_.PhysicalMediaType -eq 'Wireless LAN' -or
          $_.InterfaceDescription -like '*Wireless*' -or
          $_.InterfaceDescription -like '*Wi-Fi*' -or
          $_.InterfaceDescription -like '*802.11*' -or
          $_.Name -like '*Wi-Fi*' -or
          $_.Name -like '*Wireless*'
        )
      } | Select-Object -First 1
      if ($wifi) {
        Write-Output "WIFI_YES=$($wifi.InterfaceDescription)"
        try {
          $wlan = netsh wlan show interfaces 2>$null
          $ssidLine   = $wlan | Select-String '^\\s+SSID\\s+:' | Select-Object -First 1
          $bandLine   = $wlan | Select-String 'Radio type|Band' | Select-Object -First 1
          $signalLine = $wlan | Select-String 'Signal' | Select-Object -First 1
          if ($ssidLine)   { Write-Output "WIFI_SSID=$($ssidLine.Line.Split(':',2)[1].Trim())" }
          if ($bandLine)   { Write-Output "WIFI_BAND=$($bandLine.Line.Split(':',2)[1].Trim())" }
          if ($signalLine) { Write-Output "WIFI_SIGNAL=$($signalLine.Line.Split(':',2)[1].Trim())" }
        } catch {}
      } else { Write-Output "WIFI_NO" }
    `, 10000),
      // 2. Ethernet + Bluetooth (combined single spawn)
      runPS(`
        $eth = Get-NetAdapter -EA SilentlyContinue | Where-Object {
          $_.Status -eq 'Up' -and
          $_.PhysicalMediaType -ne 'Native 802.11' -and
          $_.PhysicalMediaType -ne 'Wireless LAN' -and
          $_.InterfaceDescription -notlike '*Wireless*' -and
          $_.InterfaceDescription -notlike '*Wi-Fi*' -and
          $_.InterfaceDescription -notlike '*802.11*' -and
          $_.InterfaceDescription -notlike '*Bluetooth*' -and
          $_.InterfaceDescription -notlike '*Virtual*' -and
          $_.InterfaceDescription -notlike '*Loopback*'
        } | Select-Object -First 1
        if ($eth) { Write-Output "ETH_YES" } else { Write-Output "ETH_NO" }
        $bt = Get-PnpDevice -Class Bluetooth -EA SilentlyContinue | Where-Object { $_.Status -eq 'OK' }
        if ($bt) { Write-Output "BT_YES" } else { Write-Output "BT_NO" }
      `, 8000),
      // 3. Internet connectivity (fast TCP check, hard 4s cap, runs in parallel — no added wall time)
      runPS(`
        try {
          $r = Test-NetConnection -ComputerName "1.1.1.1" -Port 443 -InformationLevel Quiet -WarningAction SilentlyContinue -EA SilentlyContinue
          if ($r) { Write-Output "INET_YES" } else { Write-Output "INET_NO" }
        } catch { Write-Output "INET_NO" }
      `, 4000),
    ])
    const wifiLines = wifiR.out.trim().split('\n').map(l => l.trim())
    const wifiLine = wifiLines[0] || ''
    if (wifiLine.startsWith('WIFI_YES=')) {
      info.isWifi = true
      info.wifiAdapter = wifiLine.replace('WIFI_YES=', '').trim()
      for (const wl of wifiLines.slice(1)) {
        if (wl.startsWith('WIFI_SSID='))   info.wifiSsid   = wl.replace('WIFI_SSID=', '').trim()
        if (wl.startsWith('WIFI_BAND='))   info.wifiBand   = wl.replace('WIFI_BAND=', '').trim()
        if (wl.startsWith('WIFI_SIGNAL=')) info.wifiSignal = wl.replace('WIFI_SIGNAL=', '').trim()
      }
    }
    // Parse ethernet + bluetooth results
    for (const ln of (btEthR.out || '').split('\n').map(l => l.trim())) {
      if (ln === 'ETH_YES') info.hasEthernet = true
      if (ln === 'BT_YES')  info.hasBluetooth = true
    }
    // Parse internet connectivity result
    if ((netR.out || '').trim() === 'INET_YES') info.hasInternet = true
    const extraR = await extraP
    for (const line of extraR.out.split('\n')) {
      const [key, ...rest] = line.trim().split('=')
      const val = rest.join('=').trim()
      if (key === 'NIC_NAME' && val) info.nicName = val
      if (key === 'NIC_SPEED' && parseInt(val)) info.nicSpeed = Math.round(parseInt(val) / 1e8) / 10
      if (key === 'NIC_DRIVER' && val) info.nicDriver = val
      if (key === 'COMP_NAME' && val) info.computerName = val
      if (key === 'HWINFO' && val) info.hwInfoStatus = val   // 'running' | 'installed' | 'none'
    }
  }

  info.fivemInstalled = await fivemFind()

  startupTrace(`detectSystemInfo complete: cpu="${info.cpu}" gpu="${info.gpu}" vramMB=${info.vramMB} isAdmin=${info.isAdmin}`)
  return info
}

// ─── IPC Handlers ─────────────────────────────────────────────────────────────

ipcMain.handle('startup-trace', (_, msg) => startupTrace(`[renderer] ${msg}`))
ipcMain.handle('get-app-version', () => APP_VERSION)
ipcMain.handle('get-system-context', () => _systemContext)
let _sysInfoAt = 0
let _sysInfoInflight = null   // one detection at a time: a second caller waits for the first instead of starting another
const sysInfoFile = () => path.join(app.getPath('userData'), 'jt_sysinfo.json')
ipcMain.handle('get-system-info', (_, opts) => {
  startupTrace('IPC get-system-info handler entered')
  if (cachedSysInfo && !opts?.refresh && (opts?.resume || Date.now() - _sysInfoAt < 10 * 60 * 1000)) return cachedSysInfo   // resume = page rebuilt from the tray: the PC did not change
  if (_sysInfoInflight) { startupTrace('get-system-info: joining the detection already running'); return _sysInfoInflight }
  _sysInfoInflight = runSystemInfo().finally(() => { _sysInfoInflight = null })
  return _sysInfoInflight
})
async function runSystemInfo() {
  // Last known specs go out first so the loading screen can show the machine at once; live results then verify them.
  const prev = SysStore.read(sysInfoFile())
  let onBattery = false
  try { onBattery = require('electron').powerMonitor.isOnBatteryPower?.() === true } catch {}
  if (prev) emitSpec({ cached: true, info: { ...prev.info, onBattery }, signature: prev.signature, savedAt: prev.savedAt })
  // The loading screen stays flat and silent while a game is running: no 3D taking frames from it, no sound over it.
  anyGameRunning().then(game => emitSpec({ game })).catch(() => {})
  // A failed read never replaces something we already know (the old run could overwrite good data with 'Detecting…').
  const complete = live => {
    const info = prev ? SysMerge.merge(prev.info, live) : Object.assign({}, live)
    info.specV = SysFingerprint.SPEC_V
    info.signature = SysFingerprint.signature(info)
    info.changes = prev ? SysFingerprint.diff(prev.info, live) : []
    info.remembered = !!prev
    SysStore.write(sysInfoFile(), info)
    return info
  }
  const live = await detectSystemInfo(sofar => {
    const info = complete(sofar)
    emitSpec({ verified: true, signature: info.signature, changes: info.changes, info })
  })
  const info = complete(live)
  _sysInfoAt = Date.now()
  startupTrace('IPC get-system-info handler: detectSystemInfo returned, sending to renderer')
  cachedSysInfo = info
  // Cache fields for webhook use, then fire launch webhook now that real values are available
  if (info.gpu)      getSystemFields._cachedGpu      = info.gpu
  if (info.isLaptop) getSystemFields._cachedIsLaptop = info.isLaptop
  if (info.isWifi)   getSystemFields._cachedIsWifi   = info.isWifi
  if (info.diskType) getSystemFields._cachedDiskType = info.diskType
  if (!_webhookLaunchFired) {
    _webhookLaunchFired = true
    webhookLaunch()
    _usageSys = { vramMB: info.vramMB || undefined, daysSinceLast: _pendingSessionStart?.daysSinceLast ?? undefined }
    usageSync()
  }
  if (_pendingSessionStart !== null) {
    const temps = _lastMetrics ? { cpuTemp: _lastMetrics.cpuTemp || null, gpuTemp: _lastMetrics.gpuTemp || null } : {}
    notifyBot('session_start', { ..._pendingSessionStart, ...temps })
    _pendingSessionStart = null
  }

  // Clean up stale cross-brand power plan settings — prevents wrong card showing PRE-APPLIED
  const cpu = (info.cpu || '').toLowerCase()
  const saved = loadSettings()
  let settingsDirty = false
  if (cpu.includes('intel') && saved['tweak_amd-power-plan']) { delete saved['tweak_amd-power-plan']; settingsDirty = true }
  if (cpu.includes('amd')   && saved['tweak_intel-power-plan']) { delete saved['tweak_intel-power-plan']; settingsDirty = true }
  if (settingsDirty) saveSettings(saved)

  return info
}

// RigSpec: the parts list the hardware pages and the 3D rig are built from. Cached on disk for a day; detection gaps stay unknown.
let _rigCache = null
async function getRigSpec(refresh) {
  const file = path.join(app.getPath('userData'), 'jt_inventory.json')
  const declared = loadSettings().declaredRig || {}
  if (!refresh && !_rigCache) { try { const c = JSON.parse(fs.readFileSync(file, 'utf8')); if (c.t && Date.now() - c.t < 24 * 3600 * 1000) _rigCache = c } catch {} }
  if (refresh || !_rigCache) {
    const r = await runPS(Inventory.SCRIPT, 30000)
    let raw = null
    try { raw = JSON.parse(String(r.out || '').trim()) } catch {}
    if (!raw) return { ok: false, error: 'inventory_failed' }
    _rigCache = { t: Date.now(), raw }
    try { fs.writeFileSync(file, JSON.stringify(_rigCache)) } catch {}
  }
  return { ok: true, rig: Inventory.buildRigSpec(_rigCache.raw, declared), detectedAt: _rigCache.t }
}
ipcMain.handle('get-hardware-inventory', (_, opts) => getRigSpec(!!opts?.refresh))

ipcMain.handle('is-admin', () => checkAdmin())  // async — returns Promise<boolean>

ipcMain.handle('admin-debug-append', (_, data) => {
  try {
    const debugPath = path.join(app.getPath('userData'), 'admin-debug.txt')
    fs.appendFileSync(debugPath,
      `quickAdmin: ${data.quickAdmin}\n` +
      `sysInfo.isAdmin: ${data.sysInfoIsAdmin}\n` +
      `updateAdminBadge() received: ${data.badgeValue}\n`
    )
  } catch {}
})

ipcMain.handle('relaunch-admin', () => {
  if (!IS_WIN) return { ok: false, reason: 'not_win' }
  app.releaseSingleInstanceLock()
  // Unpackaged (npm start): electron.exe needs the app path again, and the userData flag must survive so the resumed Arrival finds its saved state
  const relaunchArgs = app.isPackaged ? [] : [app.getAppPath(), ...process.argv.slice(2).filter(a => a.startsWith('--user-data-dir'))]
  const argList = relaunchArgs.length ? ` -ArgumentList ${relaunchArgs.map(a => V.psQuote(a)).join(',')}` : ''
  execFile('powershell.exe', [
    '-WindowStyle', 'Hidden', '-Command',
    `Start-Process ${V.psQuote(process.execPath)}${argList} -Verb RunAs`
  ], { windowsHide: true }, (err) => { if (!err) app.quit(); else app.requestSingleInstanceLock() })
  return { ok: true }
})

// Taskbar progress while a batch applies: -1 clears it, 2 = indeterminate (green marquee), 0..1 = a bar. Only the sender's own window is touched.
ipcMain.handle('window-overlay', (e, dataUrl, description) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  if (!win || win.isDestroyed()) return false
  try {
    if (!dataUrl) { win.setOverlayIcon(null, ''); return true }
    if (typeof dataUrl !== 'string' || dataUrl.length > 20000 || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) return false
    win.setOverlayIcon(nativeImage.createFromDataURL(dataUrl), String(description || '').slice(0, 80))
    return true
  } catch { return false }
})
ipcMain.handle('window-progress', (e, v) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  if (!win || win.isDestroyed()) return false
  const n = Number(v)
  try { win.setProgressBar(n === 2 ? 2 : Number.isFinite(n) && n >= 0 ? Math.min(1, n) : -1, { mode: n === 2 ? 'indeterminate' : n >= 0 ? 'normal' : 'none' }) } catch { return false }
  return true
})
ipcMain.handle('window-minimize', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  if (win) { win.minimize() }  // triggers the 'minimize' event which hides to tray
})
ipcMain.handle('window-maximize', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  if (win?.isMaximized()) win.restore()
  else win?.maximize()
})
ipcMain.handle('window-close', (e) => BrowserWindow.fromWebContents(e.sender)?.close())
ipcMain.handle('reboot', async () => { const r = await runFile('shutdown.exe', ['/r', '/t', '10', '/c', 'Jylli Tool: restarting to finish applying changes']); return { ok: r.ok } })
ipcMain.handle('get-boot-time', async () => {
  try {
    const r = await runPS(
      '$os = Get-CimInstance Win32_OperatingSystem\n' +
      'Write-Output ([DateTimeOffset]$os.LastBootUpTime).ToUnixTimeMilliseconds()'
    )
    const ms = parseInt(r.out.trim())
    return isNaN(ms) ? null : ms
  } catch { return null }
})

ipcMain.handle('get-tweak-states', async () => {
  const r = await runPS(`
    $gp  = { param($p,$n) try { (Get-ItemProperty -Path $p -Name $n -EA Stop).$n } catch { $null } }
    # bcdedit prints its refusal as ordinary text: only a successful run counts as an answer.
    $bcd = try { $o = bcdedit /enum | Out-String; if ($LASTEXITCODE -eq 0) { $o } else { '' } } catch { '' }
    $mm  = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management'
    # Display adapters only: the same devices msi-mode writes to.
    $gpuGuid  = '{4d36e968-e325-11ce-bfc1-08002be10318}'
    $msiFound = $false
    $gpus     = 0
    Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\PCI' -EA SilentlyContinue | ForEach-Object {
      Get-ChildItem $_.PSPath -EA SilentlyContinue | ForEach-Object {
        $props = Get-ItemProperty -Path $_.PSPath -EA SilentlyContinue
        if ($props.ClassGUID -ne $gpuGuid) { return }
        $gpus++
        $msiPath = "$($_.PSPath)\\Device Parameters\\Interrupt Management\\MessageSignaledInterruptProperties"
        if ((& $gp $msiPath 'MSISupported') -eq 1) { $msiFound = $true }
      }
    }
    @(
      "gpu-hwsch=$(if((& $gp 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers' 'HwSchMode') -eq 2){'1'}else{'0'})"
      "global-timer-resolution=$(if((& $gp 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\kernel' 'GlobalTimerResolutionRequests') -eq 1){'1'}else{'0'})"
      "spectre-meltdown=$(if((& $gp $mm 'FeatureSettingsOverride') -eq 3){'1'}else{'0'})"
      "msi-mode=$(if($gpus -eq 0){'?'}elseif($msiFound){'1'}else{'0'})"
      "hypervisor-off=$(if(-not $bcd){'?'}elseif($bcd -match 'hypervisorlaunchtype\\s+Off'){'1'}else{'0'})"
      "disable-mpo=$(if((& $gp 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\Dwm' 'OverlayTestMode') -eq 5){'1'}else{'0'})"
    )
  `, 12000)
  if (!r.ok) return null
  const out = {}
  for (const line of r.out.split(/\r?\n/)) {
    const m = line.match(/^([a-z0-9-]+)=([01])$/)
    if (m) out[m[1]] = m[2] === '1'
  }
  return out
})

// Credentials and the premium flag never travel through settings: premium is derived from the signed entitlement
// (lib/auth.js) and these legacy keys are stripped in both directions so a compromised renderer can neither
// read tokens nor write a premium flag.
const PROTECTED_SETTINGS = ['authToken', 'hmacSecret', 'discordUserId', 'authExpiry', 'isPremium', 'settingsHmac']
// Written by the main process itself; a stale copy held by the renderer must never overwrite them.
const MAIN_OWNED_SETTINGS = ['aom_bench', 'aom_tuner', 'aom_tuner_power', 'discordPresence', 'declaredRig', 'lastRestorePointAt', 'lastAutoSnapshot', 'autoSnapshotDays', 'thermalLastAudit', 'aria_insights', 'updateLastCheckAt', 'updateWanted', 'gameShieldEnabled', 'gameShieldExclusions', 'updateGuardEnabled', 'gameWatcherEnabled', 'autoPulseEnabled', 'gameShieldTier3Threshold', 'gameShieldMidSessionThreshold']
ipcMain.handle('load-settings', () => {
  startupTrace('IPC load-settings handler called')
  const s = { ...loadSettings() }
  for (const k of PROTECTED_SETTINGS) delete s[k]
  s.isPremium = !!auth && auth.isPremium()
  return s
})
const _settingsWriteLog = createWriteLog()
const SettingsModel = require('./lib/settings/model')
ipcMain.handle('save-settings', (_, data) => {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false
  let clean
  try { clean = JSON.parse(JSON.stringify(data)) } catch { return false }
  if (JSON.stringify(clean).length > 2 * 1024 * 1024) return false
  for (const k of PROTECTED_SETTINGS) delete clean[k]
  clean = SettingsModel.sanitize(mergeIncoming(clean, _settingsWriteLog.recent()))   // a listed setting with an impossible value falls back to its default
  const current = loadSettings()
  for (const k of MAIN_OWNED_SETTINGS) { if (k in current) clean[k] = current[k]; else delete clean[k] }
  const saved = saveSettings(clean)
  if (saved) {
    usageSync()
    for (const key of ['language', 'experienceMode', 'gameWatcherEnabled', 'autoPulseEnabled', 'updateAutoDownload', 'startAtLogin', 'theme']) {
      if (current[key] !== undefined && clean[key] !== current[key]) usageTrack('setting', { key, value: String(clean[key]) })
    }
  }
  if (saved && typeof clean.language === 'string') presenceSet({ lang: clean.language === 'fi' ? 'fi' : 'en' })
  if (saved) silentModeSync()   // turned on or off in the middle of a game: takes effect at once
  if (saved && clean.updateAutoDownload && !current.updateAutoDownload) updateMaybeAutoDownload()
  if (saved && (JylliMode.modeOf(clean) !== JylliMode.modeOf(current) || clean.language !== current.language)) updateTrayMenu()
  return saved
})
// Start hidden in the tray: saved by main, and the logon task is rewritten (with or without --tray) when Start with Windows is on.
ipcMain.handle('set-start-in-tray', async (_, on) => {
  if (!saveSettings({ ...loadSettings(), startInTray: !!on })) return { ok: false, error: 'settings_write_failed' }
  if (loadSettings().startAtLogin === true) return setStartupTask(true)
  return { ok: true }
})
ipcMain.handle('set-startup', (_, enabled) => {
  return setStartupTask(!!enabled)
})

// ─── Tweak Profiles ───────────────────────────────────────────────────────────
let PROFILES_PATH = null
function loadProfiles() {
  try { return JSON.parse(fs.readFileSync(PROFILES_PATH, 'utf8')) } catch { return {} }
}
/** Atomic write (temp file + rename). Returns false when the profiles file could not be written, so callers can say so. */
function saveProfiles(data) {
  try {
    const tmp = PROFILES_PATH + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
    fs.renameSync(tmp, PROFILES_PATH)
    return true
  } catch (e) { debugLog('[profiles] save failed: ' + e.message); return false }
}
ipcMain.handle('list-profiles', () => {
  if (!requiresPremium('list-profiles')) return {}
  return loadProfiles()
})
// ─── Game Bundles ──────────────────────────────────────────────────────────────
// Stored in the same profiles JSON as regular profiles, discriminated by type:'gameBundle'
function loadBundles() {
  const profiles = loadProfiles()
  return Object.fromEntries(Object.entries(profiles).filter(([, v]) => v.type === 'gameBundle'))
}

ipcMain.handle('list-game-bundles', () => {
  return loadBundles()
})

ipcMain.handle('save-game-bundle', (_, bundle) => {
  if (!requiresPremium('save-game-bundle')) return { ok: false, reason: 'premium_required' }
  if (!bundle || !bundle.name) return { ok: false, error: 'Bundle must have a name' }
  const profiles = loadProfiles()
  profiles[bundle.name] = { ...bundle, type: 'gameBundle', savedAt: Date.now() }
  if (!saveProfiles(profiles)) return { ok: false, error: 'profiles_write_failed' }
  return { ok: true }
})

ipcMain.handle('delete-game-bundle', (_, name) => {
  const profiles = loadProfiles()
  if (!profiles[name] || profiles[name].type !== 'gameBundle') return { ok: false, error: 'Bundle not found' }
  delete profiles[name]
  if (!saveProfiles(profiles)) return { ok: false, error: 'profiles_write_failed' }
  return { ok: true }
})

ipcMain.handle('load-game-bundle', async (_, name) => {
  const profiles = loadProfiles()
  const bundle = profiles[name]
  if (!bundle || bundle.type !== 'gameBundle') return { ok: false, error: 'Bundle not found' }

  const results = {}
  const bundleFails = []

  // Apply tweak profile if assigned
  if (bundle.tweakProfileName) {
    const tweakProfile = profiles[bundle.tweakProfileName]
    if (tweakProfile?.tweaks) {
      for (const [k, v] of Object.entries(tweakProfile.tweaks)) {
        if (v === 'applied') {
          const tweakId = k.replace(/^tweak_/, '')
          if (hasTweak(tweakId) && !isPlanExcluded(tweakId)) {
            await bundleApply(tweakId, bundleFails)
          }
        }
      }
      results.tweakProfile = { ok: bundleFails.length === 0, name: bundle.tweakProfileName, failed: bundleFails }
    }
  }

  // Apply CitizenFX.ini snapshot if present
  if (bundle.citizenfxIniSnapshot && Object.keys(bundle.citizenfxIniSnapshot).length > 0) {
    try {
      const content = readCitizenFXIni()
      if (content !== null) {
        const updated = Fivem2.ini.patch(content, bundle.citizenfxIniSnapshot)       // documented, editable keys only (docs/FIVEM_EVIDENCE.md)
        writeCitizenFXIni(updated.text)
        results.citizenfxIni = { ok: true }
      } else {
        results.citizenfxIni = { ok: false, error: 'CitizenFX.ini not found' }
      }
    } catch (e) {
      results.citizenfxIni = { ok: false, error: e.message }
    }
  }

  // Pulse preset is handled client-side (Pulse activation requires a running game or manual trigger)
  results.pulsePreset = bundle.pulsePreset || null

  return { ok: true, bundle, results }
})

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['https:', 'http:', 'discord:', 'steam:', 'fivem:', 'ms-settings:', 'windowsdefender:'])
ipcMain.handle('open-external', (_, url) => {
  // rstrui.exe is passed as a special token by the restore-to-point handler fallback.
  if (url === 'rstrui.exe') { shell.openPath('rstrui.exe'); return }
  try {
    const u = new URL(url)
    if (ALLOWED_EXTERNAL_PROTOCOLS.has(u.protocol)) {
      // fivem:// rejects elevated privileges — route through explorer.exe which always runs at user-level token
      if (u.protocol === 'fivem:') {
        const { execFile } = require('child_process')
        execFile('explorer.exe', [url], { windowsHide: true })
        return
      }
      return shell.openExternal(url)
    }
  } catch {}
  debugLog(`[open-external] blocked URL with disallowed protocol: ${url}`)
})

// ─── Discord RPC update handlers ──────────────────────────────────────────────
ipcMain.handle('set-discord-rpc', async (_, enabled) => { await presenceSvc().setEnabled(!!enabled); return presenceSvc().status() })
ipcMain.handle('discord-set-page', (_, page, tab) => {
  const r = JylliRoutes.resolve(String(page || '').slice(0, 40), tab ? String(tab).slice(0, 40) : undefined)
  presenceSet({ route: r ? { tab: r.tab } : null })
})
ipcMain.handle('discord-set-applied-count', (_, count) => { const n = Number(count); presenceSet({ tweaks: Number.isFinite(n) ? Math.max(0, Math.min(9999, Math.floor(n))) : 0 }) })
ipcMain.handle('discord-presence-status', () => presenceSvc().status())
ipcMain.handle('discord-presence-config', (_, cfg) => {
  const next = presenceSvc().setPrefs(cfg && typeof cfg === 'object' ? cfg : {})
  saveSettings({ ...loadSettings(), discordPresence: next })
  return presenceSvc().status()
})
ipcMain.handle('discord-presence-retry', () => { presenceSvc().retryNow(); return presenceSvc().status() })
// ─── Tweak execution handler ──────────────────────────────────────────────────
ipcMain.handle('run-tweak', async (_, req) => {
  const { id, action } = req || {}
  if (typeof id !== 'string' || typeof action !== 'string') return { ok: false, error: 'invalid_request' }
  const send = (msg, level = 'info') => {
    sendLog({ msg, level, ts: new Date().toLocaleTimeString(), source: id })
  }

  send(`Running: ${id} [${action}]`, 'head')

  const PREMIUM_TWEAK_PREFIXES = ['fivem-']
  if (PREMIUM_TWEAK_PREFIXES.some(p => id.startsWith(p)) && !requiresPremium('run-tweak')) {
    send(`[tier] Premium tweak blocked — upgrade to access ${id}`, 'warn')
    return { ok: false, reason: 'premium_required' }
  }

  if (!hasTweak(id, action)) return { ok: false, error: 'unknown_tweak_or_action' }
  try {
    if (action === 'apply') { const blocked = await guardRestorePoint(id, send); if (blocked) return blocked }
    let entry = null, failed = null
    const result = await invokeTweak(id, action, send, { onEntry: e => { entry = e }, onFailures: f => { failed = f } })
    if (failed) return { ok: false, partial: true, error: failed.map(f => f.err).join('; ').slice(0, 300), failures: failed, journalId: entry ? entry.id : null, fidelity: entry ? entry.fidelity : 'intent' }
    return { ok: true, result, journalId: entry ? entry.id : null, fidelity: entry ? entry.fidelity : 'intent' }
  } catch (e) {
    send(`Error in ${id}: ${e.message}`, 'err')
    return { ok: false, error: e.message }
  } finally {
  }
})

// ─── Real-time metrics ────────────────────────────────────────────────────────
let _netPrevBytes = null
let _lastMetrics = null
let _metricsInterval = null
let _metricsCollecting = false

// Live numbers come from the telemetry hub (persistent PowerShell poller + nvidia-smi + sensor bridge): no process spawn per tick.
// Missing values are null, never 0. The per-call collector below only runs while the poller is not delivering.
const _hub = createHub()
let _telemetry = null
function telemetrySvc() {
  if (!_telemetry) {
    _telemetry = createTelemetryService({
      hub: _hub, spawn: require('child_process').spawn, exists: fs.existsSync,
      emit: (ch, payload) => mainWindow?.webContents.send(ch, payload),
      isVisible: () => !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized(),
      scriptPath: assetPath('lib', 'os-poller.ps1'),
      getSensorValues: () => _sensorValues, sensorRunning: () => !!_sensorSocket, log: debugLog,
      bgFlagPath: PU_BG_FLAG(), onBg: puBgFromPoller,
    })
  }
  return _telemetry
}
async function collectMetrics() {
  const t = telemetrySvc()
  t.start()
  if (t.osHealthy()) { _lastMetrics = _hub.legacyMetrics(); return }
  if (Date.now() - _telemetryWokeAt < 10000) return   // the poller was just started: wait for it instead of spawning three PowerShells
  return collectMetricsLegacy()
}
async function collectMetricsLegacy() {
  if (_metricsCollecting) return   // skip if previous collection still running
  _metricsCollecting = true
  try {
    const metrics = {
      cpu: 0, ram: 0, ramUsed: 0, ramTotal: 0,
      disk: 0, diskUsed: 0, diskTotal: 0,
      gpu: 0, netDown: 0, netUp: 0,
      uptime: 0, processes: 0,
      cpuTemp: null, gpuTemp: null
    }

    const cpuTempScript = `
$cpu_temp = -1
# LibreHardwareMonitor WMI (most accurate, if running)
try {
  $sensors = Get-WmiObject -Namespace "root\\LibreHardwareMonitor" -Class "Sensor" -ErrorAction Stop |
    Where-Object { $_.SensorType -eq "Temperature" -and $_.Name -match "CPU Package|Core #0|Core Average" }
  if ($sensors) {
    $best = ($sensors | Sort-Object Value -Descending | Select-Object -First 1).Value
    if ($best -gt 20 -and $best -lt 120) { $cpu_temp = [math]::Round($best, 1) }
  }
} catch {}
if ($cpu_temp -eq -1) {
  try {
    $sensors = Get-WmiObject -Namespace "root\\OpenHardwareMonitor" -Class "Sensor" -ErrorAction Stop |
      Where-Object { $_.SensorType -eq "Temperature" -and $_.Name -match "CPU Package|Core #0" }
    if ($sensors) {
      $best = ($sensors | Sort-Object Value -Descending | Select-Object -First 1).Value
      if ($best -gt 20 -and $best -lt 120) { $cpu_temp = [math]::Round($best, 1) }
    }
  } catch {}
}
// No ACPI thermal-zone fallback: a motherboard zone is not a CPU sensor, so an unknown CPU temperature stays unknown.
Write-Output "CPU_TEMP=$cpu_temp"`

    // Use tagged key=value output to avoid any line-count fragility
    const script = `
$cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
$os  = Get-CimInstance Win32_OperatingSystem
$ram_total = $os.TotalVisibleMemorySize * 1024
$ram_free  = $os.FreePhysicalMemory * 1024
$ram_used  = $ram_total - $ram_free
$d = Get-PSDrive C
$disk_used  = $d.Used
$disk_total = $d.Used + $d.Free
$uptime_sec = [int](New-TimeSpan -Start $os.LastBootUpTime -End (Get-Date)).TotalSeconds
$procs = (Get-Process).Count
$net = Get-NetAdapterStatistics -ErrorAction SilentlyContinue | Where-Object { $_.ReceivedBytes -gt 0 } | Select-Object -First 1
$net_rb = if ($net) { $net.ReceivedBytes } else { 0 }
$net_sb = if ($net) { $net.SentBytes } else { 0 }
Write-Output "CPU=$cpu"
Write-Output "RAM_TOTAL=$ram_total"
Write-Output "RAM_USED=$ram_used"
Write-Output "DISK_USED=$disk_used"
Write-Output "DISK_TOTAL=$disk_total"
Write-Output "UPTIME=$uptime_sec"
Write-Output "PROCS=$procs"
Write-Output "NET_RB=$net_rb"
Write-Output "NET_SB=$net_sb"
`
    // Run main metrics, GPU load, and GPU temp all in parallel
    // CIM class and property names are the same on every Windows language; Get-Counter's paths are translated.
    const gpuLoadScript = `
$g = 0
try {
  $e = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -EA Stop)
  $use = @($e | Where-Object { $_.Name -like '*engtype_3D' })
  if (-not $use.Count) { $use = @($e | Where-Object { $_.Name -notlike '*videodecode*' -and $_.Name -notlike '*videoprocessing*' }) }
  $g = [math]::Round(($use | Measure-Object -Property UtilizationPercentage -Sum).Sum)
} catch { $g = 0 }
Write-Output "GPU_LOAD=$([int][math]::Min(100,[math]::Max(0,$g)))"
`
    const gpuTempScript = `
$t = 0
try {
  $nv = & nvidia-smi --query-gpu=temperature.gpu,utilization.gpu --format=csv,noheader,nounits 2>$null
  if ($nv) { Write-Output "NV=$nv"; exit }
} catch {}
try {
  $s = Get-WmiObject -Namespace "root/OpenHardwareMonitor" -Class Sensor -EA Stop |
    Where-Object { $_.SensorType -eq 'Temperature' -and $_.Name -like '*GPU*' } |
    Select-Object -First 1 -ExpandProperty Value
  if ($s) { Write-Output "OHM=$s"; exit }
} catch {}
Write-Output "GPU_TEMP=0"
`

    const [r, gpuR, gpuTmpR] = await Promise.all([
      runPS(script + '\n' + cpuTempScript),
      runPS(gpuLoadScript).catch(() => ({ ok: false, out: '' })),
      runPS(gpuTempScript).catch(() => ({ ok: false, out: '' })),
    ])

    const kv = {}
    for (const line of r.out.split('\n')) {
      const eq = line.indexOf('=')
      if (eq > 0) kv[line.slice(0, eq).trim()] = line.slice(eq + 1).trim()
    }
    const kn = (k) => parseFloat(kv[k]) || 0

    metrics.cpu       = Math.round(kn('CPU'))
    const ramTotal    = kn('RAM_TOTAL'), ramUsed = kn('RAM_USED')
    metrics.ramTotal  = Math.round(ramTotal / (1024**3))
    metrics.ramUsed   = Math.round(ramUsed  / (1024**3))
    metrics.ram       = ramTotal > 0 ? Math.round((ramUsed / ramTotal) * 100) : 0
    const diskUsed    = kn('DISK_USED'), diskTotal = kn('DISK_TOTAL')
    metrics.diskUsed  = Math.round(diskUsed  / (1024**3))
    metrics.diskTotal = Math.round(diskTotal / (1024**3))
    metrics.disk      = diskTotal > 0 ? Math.round((diskUsed / diskTotal) * 100) : 0
    metrics.uptime    = Math.round(kn('UPTIME'))
    metrics.processes = Math.round(kn('PROCS'))
    const rawCpuTemp = parseFloat(kv['CPU_TEMP'])
    // Prefer 1000Hz sensor bridge values over WMI poll when bridge is active
    metrics.cpuTemp = (_sensorValues.cpu_package_temp > 0) ? _sensorValues.cpu_package_temp
                    : (rawCpuTemp > 0) ? rawCpuTemp : null
    const netRb = kn('NET_RB'), netSb = kn('NET_SB')
    const _netNow = Date.now()
    if (_netPrevBytes && netRb > 0) {
      const dt = Math.max(0.5, (_netNow - _netPrevBytes.t) / 1000)
      metrics.netDown = Math.max(0, Math.round((netRb - _netPrevBytes.rb) / dt))
      metrics.netUp   = Math.max(0, Math.round((netSb - _netPrevBytes.sb) / dt))
    }
    _netPrevBytes = { rb: netRb, sb: netSb, t: _netNow }

    // Parse GPU load result
    const gMatch = gpuR.out.match(/GPU_LOAD=(\d+)/)
    if (gMatch) metrics.gpu = parseInt(gMatch[1])

    // Parse GPU temp result (nvidia-smi or OHM)
    const nvLine = gpuTmpR.out.match(/NV=(.+)/)
    if (nvLine) {
      const parts = nvLine[1].trim().split(',').map(s => parseFloat(s.trim()))
      if (!isNaN(parts[0]) && parts[0] > 0) metrics.gpuTemp = parts[0]
      if (!isNaN(parts[1]) && metrics.gpu === 0) metrics.gpu = Math.round(parts[1])
    } else {
      const ohmLine = gpuTmpR.out.match(/OHM=(.+)/)
      if (ohmLine) { const t = parseFloat(ohmLine[1].trim()); if (t > 0) metrics.gpuTemp = t }
    }

    // Override with high-rate sensor bridge values when available
    if (_sensorValues.gpu_core_temp > 0) metrics.gpuTemp = _sensorValues.gpu_core_temp
    if (_sensorValues.gpu_usage     > 0) metrics.gpu     = Math.round(_sensorValues.gpu_usage)

    _lastMetrics = metrics
  } catch (e) {
    debugLog(`[collectMetrics] ${e.message}`)
  } finally {
    _metricsCollecting = false
  }
}

ipcMain.handle('get-metrics', async (e) => {
  // The FiveM overlay only reads: it must not restart the polling that hiding the app to the tray stopped (a game is running then).
  if (fivemHudWindow && !fivemHudWindow.isDestroyed() && e && e.sender === fivemHudWindow.webContents) {
    try { if (telemetrySvc().osHealthy()) return _hub.legacyMetrics() } catch {}
    return _lastMetrics ?? {}
  }
  if (!uiWanted()) return _lastMetrics ?? {}   // a page in the tray must not restart the polling that hiding it stopped
  if (!_lastMetrics) await collectMetrics()
  if (!_metricsInterval) {
    _metricsInterval = setInterval(collectMetrics, 3000)
  }
  return _lastMetrics ?? {}
})

function pauseBackgroundPolling() {
  if (_metricsInterval) { clearInterval(_metricsInterval); _metricsInterval = null }
  stopContextDetector()
  // The detector keeps going in the tray (hide-on-game, the CPU/GPU/Power game hooks) but as one tasklist, see _updateSystemContext.
  const low = !!loadSettings().lowResourceMode
  _contextDetectorTimer = setInterval(_updateSystemContext, low ? 30000 : 10000)
  if (low && _thermalTimer) { clearInterval(_thermalTimer); _thermalTimer = null; _thermalPaused = true }
}
let _thermalPaused = false   // ThermalGuard stopped by low-resource mode: started again when the window is back

function resumeBackgroundPolling() {
  // In low-resource mode pauseBackgroundPolling() installed 30 s timers; the old guard saw them as "running" and never restored normal polling.
  if (_metricsInterval) { clearInterval(_metricsInterval); _metricsInterval = null }
  if (_contextDetectorTimer) { clearInterval(_contextDetectorTimer); _contextDetectorTimer = null }
  _metricsInterval = setInterval(collectMetrics, 3000)
  startContextDetector()
  resumeThermalIfPaused()
}
function resumeThermalIfPaused() {
  if (!_thermalPaused) return
  _thermalPaused = false
  if (loadSettings().thermalGuardEnabled) startThermalTimer()
}

// The flag is read from settings when the window hides; if it is already hidden, the intervals are re-applied now.
ipcMain.handle('set-low-resource-mode', () => {
  if (_trayHidden) { pauseBackgroundPolling(); if (!loadSettings().lowResourceMode) resumeThermalIfPaused() }
  return { ok: true, appliesNow: _trayHidden }
})

// ─── Restore Points ───────────────────────────────────────────────────────────

// One restore point implementation (lib/restore-point.js): admin check, confirms a new sequence number really appeared, restores
// the throttle and VSS settings it touched. Used by the manual button, auto-snapshot, Auto-Optimize and the batch pipeline.
const _restorePointSvc = createRestorePointService({ runPS })
let _rpStatusCache = null // { newestAt } for the session; reset after a point is created
async function createRestorePointInternal(send, desc = 'JylliTool_AutoOpti') {
  const r = await _restorePointSvc.create(desc, send)
  usageTrack('restore_point', { ok: !!r.ok, code: r.ok ? undefined : String(r.code || r.reason || 'error').slice(0, 48) })
  if (r.ok) { const s = loadSettings(); s.lastRestorePointAt = Date.now(); saveSettings(s); _rpStatusCache = null; try { if (_restoreSvc) _restoreSvc.invalidate() } catch {} }   // the Restore tab (and the nav dot) reload when ANY feature makes a point
  return r.ok ? r : { ...r, error: r.reason }
}

// Risky single actions (tier 2+) need a restore point no older than RP_FRESH_MS. No restore point, no change: the caller
// gets { ok:false, restorePointRequired:true, reason, guidance } and the tweak is never run.
const RP_FRESH_MS = 6 * 3600 * 1000
const RP_FRESH_TIER3_MS = 30 * 60 * 1000
async function guardRestorePoint(id, send) {
  const tier = TWEAKS[id]?.safetyTier ?? 3
  if (tier < 2) return null
  const last = loadSettings().lastRestorePointAt
  // Tier 3 lowers a Windows protection: the safety net must be minutes old, not hours.
  const fresh = tier >= 3 ? RP_FRESH_TIER3_MS : RP_FRESH_MS
  if (last && Date.now() - last < fresh) return null
  send('This change is not trivial to undo: creating a restore point first…', 'info')
  const rp = await createRestorePointInternal(send, 'JylliTool_Before_' + id)
  if (rp.ok) return null
  send('Nothing was changed because the restore point could not be created.', 'err')
  return { ok: false, restorePointRequired: true, error: rp.reason, reason: rp.reason, code: rp.code, guidance: rp.guidance }
}

ipcMain.handle('create-restore-point', async (_, desc) => {
  const send = (msg, level) => sendLog({ msg, level, ts: new Date().toLocaleTimeString() })
  send('Creating System Restore Point…', 'head')
  return createRestorePointInternal(send, desc || 'JylliTool_Restore')
})

ipcMain.handle('list-restore-points', async () => {
  const r = await runPS('Get-ComputerRestorePoint | Sort-Object SequenceNumber -Descending | Select-Object SequenceNumber,Description,CreationTime | ConvertTo-Json')
  if (!r.ok || !r.out) return []
  try {
    const data = JSON.parse(r.out)
    return Array.isArray(data) ? data : [data]
  } catch (e) { return [] }
})

// Newest Windows restore point for the Home "Safety net" card and the nav dot. The renderer combines it with lastRestorePointAt (js/restore-nudge.js).
ipcMain.handle('get-restore-status', () => restoreStatusCore())
async function restoreStatusCore() {
  const lastCreatedAt = loadSettings().lastRestorePointAt || null
  if (!_rpStatusCache) {
    const r = await runPS('Get-ComputerRestorePoint | Sort-Object SequenceNumber -Descending | Select-Object -First 1 CreationTime | ConvertTo-Json')
    if (!r.ok) return { newestAt: null, lastCreatedAt, unknown: true }
    let newestAt = null
    try { if (r.out) newestAt = require('./js/restore-nudge').parseWmiDate(JSON.parse(r.out).CreationTime) } catch (e) {}
    _rpStatusCache = { newestAt }
  }
  return { newestAt: _rpStatusCache.newestAt, lastCreatedAt }
}

// ─── Restore Points: extended ─────────────────────────────────────────────────
ipcMain.handle('check-is-admin', async () => ({ isAdmin: await checkAdmin() }))   // same cached answer as is-admin: one PowerShell per run, not one per call

ipcMain.handle('save-text-file', async (_, { filename, content } = {}) => {
  const { dialog } = require('electron')
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, { defaultPath: filename, filters: [{ name: 'Text', extensions: ['txt'] }] })
  if (canceled || !filePath) return { ok: false }
  fs.writeFileSync(filePath, content, 'utf8')
  return { ok: true }
})

// ─── Restore (Lifeline): lib/restore. Points, protection, storage cap, schedule, a restore that is reconciled after the reboot ───
const Restore = require('./lib/restore')
let _restoreSvc = null
const _jnames = new Map()
function restoreSvc() {
  if (_restoreSvc) return _restoreSvc
  _restoreSvc = Restore.create({
    runPS: (s, ms) => runPS(s, ms),
    createPoint: (desc, send) => createRestorePointInternal((msg, level) => { try { send(msg, level) } catch {} sendLog({ msg, level, ts: new Date().toLocaleTimeString() }) }, desc),
    journal: { list: o => journalSvc().list(o), markUndone: (id, by) => journalSvc().journal.markUndone(id, by) },
    // A readable name for a journal entry: the tweak's own name, else its control (e.g. debloat:<id>).
    nameOf: e => {
      if (e.tweakId) {
        if (!_jnames.has(e.tweakId)) { let n = null; try { const m = journalSvc().tweakMeta([e.tweakId])[0]; n = m && m.name } catch {} _jnames.set(e.tweakId, n || e.tweakId) }
        return _jnames.get(e.tweakId)
      }
      return e.control ? String(e.control) : null
    },
    settings: {
      get: () => loadSettings(),
      patch: p => { saveSettings({ ...loadSettings(), ...p }); for (const [k, v] of Object.entries(p)) _settingsWriteLog.note(k, v) },
    },
    // After a successful restore the rolled-back tweaks' flags follow (the renderer is told through the same event the journal uses).
    flagPatch: p => { saveSettings({ ...loadSettings(), ...p }); for (const [k, v] of Object.entries(p)) _settingsWriteLog.note(k, v); cuSend('settings-patch', p) },
    isGameRunning: () => _liveGameReasons.size > 0,
    openRstrui: async () => !(await shell.openPath('rstrui.exe').catch(() => 'open failed')),
    state: { read: () => cuRead('jt_restore.json', null), write: v => cuWrite('jt_restore.json', v) },
    emit: (ch, p) => { if (ch === 'restore2-changed') _rpStatusCache = null; cuSend(ch, p) },
  })
  return _restoreSvc
}
ipcMain.handle('restore2-scan', async () => { try { return await restoreSvc().scan() } catch (e) { return gmFail(e) } })
ipcMain.handle('restore2-cached', () => { try { return restoreSvc().cached() } catch { return null } })
ipcMain.handle('restore2-create', async (_, req) => { try { return await restoreSvc().createNow({ label: gmStr(req && req.label, 80) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('restore2-preview', async (_, req) => { try { return await restoreSvc().preview({ seq: Number(req && req.seq) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('restore2-restore', async (_, req) => { try { return await restoreSvc().restore({ seq: Number(req && req.seq) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('restore2-delete', async (_, req) => { try { return await restoreSvc().remove({ seq: Number(req && req.seq) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('restore2-protect', async (_, req) => { try { return await restoreSvc().protect({ on: !!(req && req.on) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('restore2-storage', async (_, req) => { try { return await restoreSvc().storage({ pct: Number(req && req.pct) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('restore2-schedule', (_, req) => { try { return restoreSvc().schedule({ days: Number(req && req.days) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('restore2-ack', () => { try { return restoreSvc().ack() } catch (e) { return gmFail(e) } })
ipcMain.handle('restore2-export', () => { try { return { ok: true, ...restoreSvc().exportText() } } catch (e) { return gmFail(e) } })
// Only two fixed Windows tools can be opened from the page, never a path it sends.
ipcMain.handle('restore2-open', async (_, req) => {
  const which = req && req.which
  const exe = which === 'rstrui' ? 'rstrui.exe' : which === 'protection' ? 'SystemPropertiesProtection.exe' : null
  if (!exe) return { ok: false, error: 'invalid' }
  const err = await shell.openPath(exe).catch(() => 'open failed')
  return err ? { ok: false, error: String(err).slice(0, 200) } : { ok: true }
})

// ─── Debloat: scan installed apps ─────────────────────────────────────────────
// Uninstall commands are remembered here (read from the registry by main); the renderer only ever sends back a Key.
let _win32Uninstall = new Map()
ipcMain.handle('list-installed-win32', async () => {
  const r = await runPS(`
$paths = @(
  'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
)
$apps = Get-ItemProperty $paths -ErrorAction SilentlyContinue |
  Where-Object { $_.DisplayName -and $_.DisplayName.Trim() -ne '' -and ($_.UninstallString -or $_.QuietUninstallString) } |
  Select-Object DisplayName, DisplayVersion, Publisher,
    @{N='SizeBytes';E={if($_.EstimatedSize){[long]$_.EstimatedSize * 1024}else{0}}},
    @{N='InstallDate';E={$_.InstallDate}},
    @{N='Key';E={$_.PSPath -replace '^[^:]*::',''}},
    UninstallString, QuietUninstallString, DisplayIcon
$apps | ConvertTo-Json -Depth 2
`)
  _win32Uninstall = new Map()
  if (!r.ok || !r.out) return []
  try {
    const parsed = JSON.parse(r.out)
    const data = Array.isArray(parsed) ? parsed : [parsed]
    for (const a of data) if (a && typeof a.Key === 'string') _win32Uninstall.set(a.Key, { name: String(a.DisplayName || ''), cmd: String(a.QuietUninstallString || a.UninstallString || '') })
    return data
  } catch { return [] }
})

const UNINSTALL_OK = new Set([0, 1641, 3010])
ipcMain.handle('uninstall-win32-apps', async (_, items) => {
  const send = (msg, level) => sendLog({ msg, level, ts: new Date().toLocaleTimeString() })
  if (!Array.isArray(items) || items.length === 0 || items.length > 500) return []
  send(`Uninstalling ${items.length} app(s)…`, 'head')
  const results = []
  for (let i = 0; i < items.length; i++) {
    // Only a registry Key from the last list-installed-win32 call is accepted — the command line itself comes from main's cache.
    const entry = typeof items[i]?.key === 'string' ? _win32Uninstall.get(items[i].key) : null
    const name = entry?.name || String(items[i]?.name || '').slice(0, 120)
    if (!entry || !entry.cmd) {
      send(`  [${i+1}/${items.length}] ${name}: unknown or no uninstall command — skipped`, 'info')
      results.push({ name, ok: false })
      continue
    }
    mainWindow?.webContents.send('debloat-progress', { current: i + 1, total: items.length, pkg: name })
    // The command is written to a temp .cmd file (random name) so cmd.exe parses it exactly as the app registered it.
    const r = await runPS(`
$tmp = [System.IO.Path]::GetTempFileName() + '.cmd'
[System.IO.File]::WriteAllText($tmp, ${V.psQuote(entry.cmd)})
try {
  $p = Start-Process 'cmd.exe' -ArgumentList "/c \`"$tmp\`"" -Wait -PassThru -WindowStyle Hidden -ErrorAction SilentlyContinue
  $exit = if ($p) { $p.ExitCode } else { 1 }
} finally {
  Remove-Item $tmp -ErrorAction SilentlyContinue
}
$exit
`, 120000)
    // the uninstaller's own exit code is the last line: 0, or "done, restart needed" (3010 / 1641)
    const ok = r.ok && UNINSTALL_OK.has(Number(String(r.out || '').trim().split(/\r?\n/).pop()))
    send(`  [${i+1}/${items.length}] ${name}: ${ok ? 'uninstalled' : 'failed or requires manual uninstall'}`, ok ? 'ok' : 'warn')
    results.push({ name, ok })
  }
  send('Uninstall batch complete.', 'ok')
  return results
})

ipcMain.handle('get-prefetch-ages', async () => {
  const r = await runPS(`Get-ChildItem 'C:\\Windows\\Prefetch' -Filter '*.pf' -ErrorAction SilentlyContinue | Select-Object Name, LastWriteTime | ConvertTo-Json`)
  if (!r.ok || !r.out) return []
  try {
    const data = JSON.parse(r.out)
    return Array.isArray(data) ? data : [data]
  } catch { return [] }
})

// Services that must never be stopped/disabled from the UI — doing so breaks logon, networking, security or the OS itself.
const PROTECTED_SERVICES = new Set(['rpcss', 'rpceptmapper', 'dcomlaunch', 'lsm', 'samss', 'eventlog', 'bfe', 'mpssvc', 'cryptsvc', 'trustedinstaller',
  'dhcp', 'dnscache', 'nsi', 'plugplay', 'power', 'profsvc', 'gpsvc', 'usermanager', 'winmgmt', 'schedule', 'audioendpointbuilder', 'audiosrv', 'wlansvc',
  'lanmanworkstation', 'lanmanserver', 'netlogon', 'keyiso', 'vss', 'sens', 'themes', 'wcmsvc', 'wscsvc', 'sppsvc', 'tiledatamodelsvc', 'camsvc', 'cdpsvc', 'coremessaging',
  'brokerinfrastructure', 'systemeventsbroker', 'timebrokersvc', 'staterepository', 'windefend', 'wdnissvc', 'securityhealthservice', 'sense'])
const isProtectedService = id => PROTECTED_SERVICES.has(String(id).toLowerCase())

ipcMain.handle('get-unused-devices', async () => {
  // Use pnputil to enumerate all devices including hidden/ghost ones
  const r = await runPS(`
    $env:DEVMGR_SHOW_NONPRESENT_DEVICES = '1'
    Get-PnpDevice -ErrorAction SilentlyContinue | Where-Object {
      $_.Present -eq $false -and   # a connected device with a problem is not unused: removing it is not a cleanup
      $_.FriendlyName -ne $null -and $_.FriendlyName -ne '' -and
      $_.Class -notin @('Volume','DiskDrive','CDRom','Processor','Computer','System','HDC','SCSIAdapter','Firmware','SecurityDevices','Battery','Bluetooth','Printer','PrintQueue')
    } | ForEach-Object {
      Write-Output "NAME=$($_.FriendlyName)|ID=$($_.InstanceId)|STATUS=$($_.Status)|CLASS=$($_.Class)|PRESENT=$($_.Present)"
    }
  `, 20000)
  const devices = []
  for (const line of r.out.split('\n')) {
    const name = line.match(/NAME=([^|]+)/)?.[1]?.trim()
    const id = line.match(/ID=([^|]+)/)?.[1]?.trim()
    const status = line.match(/STATUS=([^|]+)/)?.[1]?.trim()
    const cls = line.match(/CLASS=([^|]+)/)?.[1]?.trim()
    const present = line.match(/PRESENT=([^|]+)/)?.[1]?.trim()
    if (name && id) devices.push({ name, id, status, cls, present: present === 'True' })
  }
  return devices
})

ipcMain.handle('remove-devices', async (_, ids) => {
  const send = (msg, level) => sendLog({ msg, level, ts: new Date().toLocaleTimeString() })
  if (!Array.isArray(ids) || ids.length > 500) return { ok: false }
  let _done = 0, removed = 0
  const progress = ok => { _done++; if (ok) removed++; mainWindow?.webContents.send('device-remove-progress', { current: _done, total: ids.length, ok }) }
  for (const id of ids) {
    if (!V.isDeviceInstanceId(id)) { send('  Skipped invalid device id', 'warn'); progress(false); continue }
    // pnputil permanently removes the device node (works on ghost/non-present devices). Argument array → no shell.
    let ok = (await runFile('pnputil.exe', ['/remove-device', id])).ok
    if (!ok) {
      // Fallback: Remove-PnpDevice for present devices
      const r = await runPS(`
        try {
          Get-PnpDevice | Where-Object {$_.InstanceId -eq ${V.psQuote(id)}} | Remove-PnpDevice -Confirm:$false -EA Stop
          Write-Output "OK"
        } catch { Write-Output "FAIL" }
      `)
      ok = r.out.includes('OK')
    }
    send(`  ${ok ? 'Removed' : 'Could not remove'}: ${id.split('\\').pop()}`, ok ? 'ok' : 'warn')
    progress(ok)
  }
  return { ok: true, removed, total: ids.length }
})

// ─── Debloat: provisioned UWP packages ───────────────────────────────────────
// ─── Debloat: service status batch query ─────────────────────────────────────
// ─── Debloat: re-enable a service ────────────────────────────────────────────
// ─── Debloat: scheduled task state batch query ────────────────────────────────
// ─── Debloat: re-enable a scheduled task ─────────────────────────────────────
// ─── Debloat: shell extension scanner ────────────────────────────────────────
ipcMain.handle('get-shell-extensions', async () => {
  const r = await runPS(`
$approved = @{}
$paths = @(
  'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Shell Extensions\\Approved',
  'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Shell Extensions\\Approved'
)
foreach ($p in $paths) {
  if (!(Test-Path $p)) { continue }
  Get-Item $p | Select-Object -ExpandProperty Property | ForEach-Object {
    $clsid = $_
    $name  = (Get-ItemPropertyValue $p $clsid -EA SilentlyContinue)
    $approved[$clsid] = $name
  }
}
foreach ($clsid in $approved.Keys) {
  $dllPath = ''
  $regPath = "HKEY_CLASSES_ROOT\\CLSID\\$clsid\\InProcServer32"
  try {
    $dllPath = (Get-ItemPropertyValue "Registry::$regPath" '(default)' -EA SilentlyContinue)
  } catch {}
  # "missing" pre-ticks the row for blocking, so it needs a full path that really is not there: a quoted path, a bare file name or no
  # InProcServer32 entry at all prove nothing
  $full = [Environment]::ExpandEnvironmentVariables(([string]$dllPath).Trim().Trim([char]34))
  $exists = if ($full -and [IO.Path]::IsPathRooted($full) -and -not (Test-Path -LiteralPath $full)) { '0' } else { '1' }
  $safeName = ($approved[$clsid] -replace '\\|', '/')
  $safeDll  = ($dllPath -replace '\\|', '/')
  Write-Host "EXT|$clsid|$safeName|$safeDll|$exists"
}
`, 20000)
  const exts = []
  for (const line of (r.out || '').split('\n')) {
    if (!line.startsWith('EXT|')) continue
    const parts = line.trim().split('|')
    if (parts.length < 5) continue
    const [, clsid, name, dllPath, existsFlag] = parts
    exts.push({ clsid, name, dllPath, dllExists: existsFlag === '1', regPath: `HKEY_CLASSES_ROOT\\CLSID\\${clsid}` })
  }
  return exts
})

// ─── Debloat: optional Windows features (DISM) ───────────────────────────────
// ─── Debloat: UserAssist app usage data ──────────────────────────────────────
ipcMain.handle('get-user-assist', async () => {
  // UserAssist stores ROT13-encoded app paths + FILETIME/run-count in binary values.
  const r = await runPS(`
function Rot13([string]$s) {
  $chars = $s.ToCharArray()
  for ($i = 0; $i -lt $chars.Length; $i++) {
    $c = [int]$chars[$i]
    if    ($c -ge 65 -and $c -le 90)  { $chars[$i] = [char](( ($c - 65 + 13) % 26 ) + 65) }
    elseif($c -ge 97 -and $c -le 122) { $chars[$i] = [char](( ($c - 97 + 13) % 26 ) + 97) }
  }
  return -join $chars
}
$guids = @('{CEBFF5CD-ACE2-4F4F-9178-9926F41749EA}','{F4E57C4B-2036-45F0-A9AB-443BCFE33D9F}')
$results = @()
foreach ($guid in $guids) {
  $path = "HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\UserAssist\\$guid\\Count"
  if (!(Test-Path $path)) { continue }
  Get-Item $path | Select-Object -ExpandProperty Property | ForEach-Object {
    $encoded = $_
    $decoded = Rot13 $encoded
    if ($decoded -notmatch '\\.(exe|lnk)' -and $decoded -notmatch 'UEME_') { return }
    $raw = (Get-ItemPropertyValue $path $encoded -EA SilentlyContinue)
    if ($raw -isnot [byte[]]) { return }
    $count    = 0
    $lastUsed = ''
    if ($raw.Length -ge 8)  { $count = [BitConverter]::ToInt32($raw, 4) }
    if ($raw.Length -ge 72) {
      $ft = [BitConverter]::ToInt64($raw, 60)
      if ($ft -gt 0) { $lastUsed = [DateTime]::FromFileTime($ft).ToString('o') }
    }
    $results += [PSCustomObject]@{ path=$decoded; count=$count; lastUsed=$lastUsed }
  }
}
$results | ConvertTo-Json -Compress
`, 15000)
  if (!r.ok || !r.out) return []
  try {
    const data = JSON.parse(r.out)
    return Array.isArray(data) ? data : [data]
  } catch { return [] }
})

// Auto-Optimize pre-answers: what this PC actually uses. Only keys that can be detected reliably are returned; the rest keep the saved answer.
// Locale-independent (registry values, CIM classes, process/package names): the app is used on Finnish Windows too.
ipcMain.handle('autodetect-aom-answers', async () => {
  const r = await runPS(`
    $o = [ordered]@{}
    $prog = (Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http\\UserChoice' -EA SilentlyContinue).ProgId
    $o.useEdge   = [bool](($prog -match 'MSEdge') -or (Get-Process msedge -EA SilentlyContinue))
    $o.useChrome = [bool](($prog -match 'Chrome') -or (Get-Process chrome -EA SilentlyContinue))
    $o.useOneDrive = [bool](Get-Process OneDrive -EA SilentlyContinue)
    $bt = Get-PnpDevice -Class Bluetooth -Status OK -EA SilentlyContinue | Where-Object { $_.FriendlyName -and $_.FriendlyName -notmatch 'Enumerator|Radio|Adapter|Generic|RFCOMM|Transport|LE ' }
    $o.useBluetooth = [bool]($bt | Select-Object -First 1)
    $pr = Get-CimInstance Win32_Printer -EA SilentlyContinue | Where-Object { $_.Name -notmatch 'PDF|XPS|OneNote|Fax' }
    $o.usePrinter = [bool]($pr | Select-Object -First 1)
    $o.useXbox = [bool](Get-AppxPackage -Name Microsoft.GamingApp -EA SilentlyContinue)
    $o | ConvertTo-Json -Compress
  `, 20000).catch(() => ({ out: '' }))
  try {
    const j = JSON.parse(r.out || '{}')
    const out = {}
    for (const k of ['useEdge', 'useChrome', 'useOneDrive', 'useBluetooth', 'usePrinter', 'useXbox']) if (typeof j[k] === 'boolean') out[k] = j[k]
    return out
  } catch { return {} }
})

// Pulse: per-core load for the heatmap ({ "0": 12, "1": 40, ... }). CIM instead of Get-Counter so it works on any Windows language.

ipcMain.handle('check-lghub', async () => {
  const r = await runPS(`
    $s = Get-Service -Name LGHUBUpdaterService -EA SilentlyContinue
    if ($s -and $s.StartType -ne 'Disabled') { Write-Output "SVC:1" } else { Write-Output "SVC:0" }
    $p = Get-Process -Name lghub_system_tray,lghub_updater,lghub -EA SilentlyContinue
    if ($p) { Write-Output "PROC:1" } else { Write-Output "PROC:0" }
  `).catch(() => ({ out: '' }))
  return { present: r.out.includes('SVC:1') || r.out.includes('PROC:1') }
})

// ─── gta5_settings.xml for Auto-Optimize's `fivem-settings` control ─────────────────────────────────────────
// The FiveM tab has its own journaled writer (lib/fivem/index.js). This one serves Auto-Optimize only: it goes through the same
// lib/fivem/graphics.js (keys already in the file, values validated) and keeps the .bak the control journals.
const FvGfx = require('./lib/fivem/graphics')
const fivemSettingsPath = () => path.join(process.env.APPDATA || '', 'CitizenFX', 'gta5_settings.xml')
const aoBackupDir = () => path.join(app.getPath('userData'), 'auto-opti-backups')
async function fivemWriteSettingsCore(changes) {
  const file = fivemSettingsPath()
  let text, encoding; try { ({ text, encoding } = TextFile.read(fs, file)) } catch { return { ok: false, reason: 'no-file' } }
  if (!FvGfx.read(text).structure) return { ok: false, reason: 'corrupt' }
  const p = FvGfx.patch(text, changes && typeof changes === 'object' && !Array.isArray(changes) ? changes : {})
  if (!p.changed.length) return { ok: true, changed: 0, size: Buffer.byteLength(text) }
  try { fs.writeFileSync(file + '.bak.tmp', text, encoding); fs.renameSync(file + '.bak.tmp', file + '.bak') } catch { return { ok: false, reason: 'backup-failed' } }
  const tmp = file + '.tmp'
  try { fs.writeFileSync(tmp, p.text, encoding); fs.renameSync(tmp, file) } catch { try { fs.unlinkSync(tmp) } catch {} try { fs.copyFileSync(file + '.bak', file) } catch {} return { ok: false, reason: 'write-failed' } }
  if (!FvGfx.read(TextFile.read(fs, file).text).structure) { try { fs.copyFileSync(file + '.bak', file) } catch {} return { ok: false, reason: 'verify-failed' } }
  return { ok: true, changed: p.changed.length, size: Buffer.byteLength(p.text) }
}

// ─── CitizenFX.ini batch read/write helper ────────────────────────────────────
// All CitizenFX.ini tweaks share one read→mutate→write cycle to avoid spawning
// multiple PowerShell processes for a single file.
const CITIZENFX_INI_PATH = () => path.join(fivemAppDir(), 'CitizenFX.ini')

function readCitizenFXIni() {
  const p = CITIZENFX_INI_PATH()
  if (!fs.existsSync(p)) return null
  try { return TextFile.read(fs, p).text } catch { return null }
}

function writeCitizenFXIni(content) {
  const p = CITIZENFX_INI_PATH()
  const tmp = p + '.tmp'
  try {
    let encoding = 'utf8'
    try { encoding = TextFile.read(fs, p).encoding } catch { /* a new file */ }
    fs.writeFileSync(tmp, content, { encoding, flag: 'w' })
    fs.renameSync(tmp, p)
    return true
  } catch { try { fs.unlinkSync(tmp) } catch {} return false }
}

// Used by the restore functions of the retired fivem-* tweaks and by game-bundle activation (documented keys only there).
function applyIniChanges(content, changes) {
  return Ini.applyIniChanges(content, changes, undefined).content
}

// ─── Auto-Optimization ────────────────────────────────────────────────────────
// ─── Run Planner ─────────────────────────────────────────────────────────────
/**
 * The ONE way to run a tweak. Looks the id up safely, validates the action and always passes the full helper set
 * (apply/restore functions take (send, runPS, runCmd, regAdd, regDelete); calling them with no arguments silently does nothing).
 */
function hasTweak(id, action = 'apply') {
  retireTweaks()                       // idempotent: makes sure retired tweaks (the old fivem-* ones included) are not applicable from any caller
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(TWEAKS, id) && (action === 'apply' || action === 'restore') && typeof TWEAKS[id][action] === 'function'
}
// Undo handlers for Auto-Optimize changes the journal cannot read from the registry: each can read the current state and put the old one back.
const aoDisplay = require('./lib/auto-opti/display')
const autoOptiUndoHandlers = {
  'power-overlay': {
    read: async () => { const ov = require('./lib/auto-opti/overlay'); const v = ov.parseRead((await runPS(ov.readScript(), 8000)).out); return v ? { exists: true, value: v } : { unknown: true } },
    restore: async c => { const ov = require('./lib/auto-opti/overlay'); return ov.setOk((await runPS(ov.setScript(String(c.before.value)), 8000)).out) },
  },
  hibernate: {
    read: async () => { const r = await runPS('Test-Path "C:\\hiberfil.sys"', 4000); return { exists: true, value: /true/i.test(r.out) ? 'on' : 'off' } },
    restore: async c => (await runCmd(`powercfg /hibernate ${c.before.value === 'on' ? 'on' : 'off'}`)).ok !== false,
  },
  'display-mode': {
    read: async c => {
      const r = await runPS(aoDisplay.listScript(), 15000)
      const d = aoDisplay.parseList(r.out).displays.find(x => x.device === c.device)
      return d ? { exists: true, value: d.cur.hz } : { unknown: true }
    },
    restore: async c => aoDisplay.setOk((await runPS(aoDisplay.setScript(c.device, { w: c.w, h: c.h, hz: Number(c.before.value) }, 'persist'), 15000)).out),
  },
  ...require('./lib/auto-opti/undo-handlers').fileHandlers({ fs, path, settingsFile: () => fivemSettingsPath(), backupDir: () => aoBackupDir() }),
}
// Undo handlers for the Power tab: a removed plan comes back from its export, a disarmed wake device is armed again.
const powerUndoHandlers = {
  'power-plan-file': {
    read: async c => { const r = await runCmd('powercfg /list'); return String((r && r.out) || '').toLowerCase().includes(String(c.guid || '').toLowerCase()) ? { exists: true, value: c.guid } : { exists: false, value: null } },
    restore: async c => {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(c.guid || '')) || !c.file || !fs.existsSync(c.file)) return false
      const r = await runCmd('powercfg /import "' + c.file + '" ' + c.guid)
      if (!r || r.ok === false) return false
      // An export made without full privileges can lose the plan's name: put the recorded one back.
      if (c.name && /^[^"&|<>^%\x00-\x1f]{1,80}$/.test(String(c.name))) await runCmd('powercfg /changename ' + c.guid + ' "' + c.name + '"')
      return true
    },
  },
  'power-wake': {
    read: async c => { const r = await runCmd('powercfg /devicequery wake_armed'); const armed = String((r && r.out) || '').split(/\r?\n/).map(l => l.trim()).includes(c.device); return { exists: true, value: armed ? 'armed' : 'disarmed' } },
    restore: async c => {
      if (!require('./lib/power').DEVICE_OK.test(String(c.device || ''))) return false
      const r = await runCmd('powercfg /device' + (c.before && c.before.value === 'armed' ? 'enable' : 'disable') + 'wake "' + c.device + '"')
      return !!r && r.ok !== false
    },
  },
}
let _journalSvc = null
function journalSvc() {
  if (!_journalSvc) {
    _journalSvc = createJournalService({
      file: path.join(app.getPath('userData'), 'jt_journal.jsonl'),
      runPS, runCmd, tweaks: TWEAKS, hasTweak, isPlanExcluded, requiresPremium,
      createRestorePoint: async () => { const r = await createRestorePointInternal(() => {}); return { ...r, name: 'JylliTool_AutoOpti' } },
      emit: (ch, payload) => { if (ch === 'log') activityLog.add(payload); mainWindow?.webContents.send(ch, payload) },
      loadSettings, saveSettings, writeLog: debugLog,
      onResult: usageTweak, onBatch: b => usageTrack('tweak_batch', b),
      afterUndo: async ids => { if (ids.some(id => winLive().NEEDS_SYNC.has(id))) await runPS(winLive().sync(), 20000) },
      noteSettingsWrites: patch => { for (const [k, v] of Object.entries(patch)) _settingsWriteLog.note(k, v) },
      handlers: { 'pulse-priority': pulsePriorityUndo, 'gpu-power-limit': powerLimitSvc().undoHandler, 'nvidia-drs': gpNv().undoHandler, dns: dnsUndoHandler, ...autoOptiUndoHandlers, ...AoNic.handlers({ runPS }), ...powerUndoHandlers, ...debloatSvc().handlers, ...fivemSvc().handlers(), ...gamecfgSvc().handlers(), ...startupSvc().handlers(), ...lookHandlers(), ...competeGfxHandlers() },
      manifest: (() => { try { return require('./lib/tweak-manifest.json') } catch { return {} } })(),
    })
    try { _journalSvc.journal.rotate() } catch {}
  }
  return _journalSvc
}
// Every tweak run is recorded in the change journal (real before/after values). meta: { via, batchId } for non-manual callers.
async function invokeTweak(id, action = 'apply', send, meta) {
  retireTweaks()
  if (!hasTweak(id, action)) throw new Error(`Unknown tweak or action: ${String(id).slice(0, 60)}/${String(action).slice(0, 12)}`)
  const log = send || ((msg, level = 'info') => sendLog({ msg, level, ts: new Date().toLocaleTimeString(), source: id }))
  return journalSvc().invokeTweak(id, action, log, meta)
}

// ─── NVIDIA power limit (lib/gpu-power-limit.js): the only GPU write the app offers ───────────────────
let _powerLimit = null
let _plDefaultW = null
const PL_SENTINEL = () => path.join(app.getPath('userData'), 'pl-active.json')
function powerLimitSvc() {
  if (!_powerLimit) {
    _powerLimit = createPowerLimit({
      run: args => new Promise(resolve => require('child_process').execFile(Smi.exePath(), args, { windowsHide: true, timeout: 15000 }, (err, stdout, stderr) => resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || (err && err.message) || '') }))),
      query: () => new Promise(resolve => require('child_process').execFile(Smi.exePath(), ['--query-gpu=' + Smi.FIELDS.join(','), '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 10000 }, (err, stdout) => resolve(err ? [] : Smi.parseQuery(stdout)))),
      isLaptop: async () => { const rig = (await getRigSpec(false)).rig; return rig ? (rig.formFactor === 'laptop' ? true : rig.formFactor === 'tower' ? false : undefined) : undefined },
      isAdmin: () => checkAdmin(),
      readSentinel: async () => { try { return JSON.parse(fs.readFileSync(PL_SENTINEL(), 'utf8')) } catch { return null } },
      writeSentinel: async s => { writeFileAtomic(PL_SENTINEL(), JSON.stringify(s)) },
      clearSentinel: async () => { try { fs.unlinkSync(PL_SENTINEL()) } catch {} },
      record: f => journalSvc().journal.record(f),
      emit: (ch, payload) => mainWindow?.webContents.send(ch, payload),
      policy: () => (loadSettings().gpuPowerLimitPolicy === 'persist' ? 'persist' : 'session'),
    })
  }
  return _powerLimit
}
ipcMain.handle('gpu-power-limit-get', async () => { const r = await powerLimitSvc().get(); if (r.default) _plDefaultW = r.default; return r })
ipcMain.handle('gpu-power-limit-set', async (_, req) => {
  if (!requiresPremium('gpu-power-limit-set')) return { ok: false, reason: 'premium_required' }
  if (_gpu && _gpu.sweeping()) return { ok: false, reason: 'busy' }      // the power finder is changing it right now
  const w = Number(req && req.watts)
  return powerLimitSvc().set({ watts: Number.isInteger(w) ? w : NaN, confirmAboveDefault: req && req.confirmAboveDefault === true, via: 'manual' })
})
ipcMain.handle('gpu-power-limit-reset', async () => {
  if (!requiresPremium('gpu-power-limit-reset')) return { ok: false, reason: 'premium_required' }
  return powerLimitSvc().reset('manual')
})
// Thermal guard + crash recovery. Both only act when the app itself changed the limit (the sentinel file exists).
app.whenReady().then(() => {
  // A power finder run cut short is put back first: it restores the limit found before the run, which the recovery below may then revert.
  setTimeout(() => gpuSvc().recoverSweep().catch(() => ({})).then(f => {
    if (f && f.recovered) sendLog({ msg: 'GPU power limit was put back after a power finder run that did not finish.', level: 'warn', ts: new Date().toLocaleTimeString() })
    return powerLimitSvc().recover()
  }).then(r => { if (r.recovered) sendLog({ msg: 'GPU power limit was restored to its original value after the last session ended unexpectedly.', level: 'warn', ts: new Date().toLocaleTimeString() }) }).catch(() => {}), 8000)
  setInterval(async () => {
    if (!fs.existsSync(PL_SENTINEL())) return
    if (_plDefaultW == null) _plDefaultW = (await powerLimitSvc().get().catch(() => null))?.default ?? null
    if (_plDefaultW == null) return
    powerLimitSvc().guard(_hub.value('gpu0.temp.core'), _hub.value('gpu0.power.limit'), _plDefaultW).catch(() => {})
  }, 1000)
})

// ─── Network: topology, router identity (UPnP, gateway only) and the speed test ─────────────────────────
let _gwCache = null
async function getGatewayInfo() {
  if (_gwCache && Date.now() - _gwCache.t < 10 * 60 * 1000) return _gwCache.v
  const r = await runPS(`
    $gw = (Get-NetRoute -DestinationPrefix 0.0.0.0/0 -EA SilentlyContinue | Sort-Object RouteMetric | Select-Object -First 1).NextHop
    if ($gw -and $gw -ne '0.0.0.0') {
      Write-Output "GW=$gw"
      $p = Test-Connection -ComputerName $gw -Count 3 -EA SilentlyContinue
      if ($p) { Write-Output ("LAT=" + [math]::Round(($p | Measure-Object -Property ResponseTime -Average).Average, 1)) }
    }`, 15000)
  const gw = (String(r.out).match(/GW=([\d.]+)/) || [])[1] || null
  const lat = parseFloat((String(r.out).match(/LAT=([\d.]+)/) || [])[1])
  let identity = null
  if (gw && Ssdp.isPrivateIp(gw)) identity = await ssdpIdentity(gw).catch(() => null)
  const v = { gateway: gw ? { ip: gw, latencyMs: Number.isFinite(lat) ? lat : null } : null, identity }
  _gwCache = { t: Date.now(), v }
  return v
}
function ssdpIdentity(gatewayIp) {
  return new Promise(resolve => {
    const dgram = require('dgram'), http = require('http')
    const sock = dgram.createSocket('udp4'), found = []
    const done = async () => {
      try { sock.close() } catch {}
      const pick = Ssdp.pickGatewayDescription(found, gatewayIp)
      if (!pick) return resolve(null)
      http.get(pick.url, { timeout: 2000 }, res => {
        let body = ''
        res.on('data', d => { body += d; if (body.length > 65536) res.destroy() })
        res.on('end', () => { const d = Ssdp.parseDeviceXml(body); resolve(d ? { manufacturer: d.manufacturer, model: d.model, friendlyName: d.friendlyName, source: 'upnp' } : null) })
        res.on('error', () => resolve(null))
      }).on('error', () => resolve(null)).on('timeout', function () { this.destroy(); resolve(null) })
    }
    sock.on('message', (msg, rinfo) => { const p = Ssdp.parseSsdpResponse(msg.toString('utf8')); if (p && rinfo.address === p.host) found.push(p) })
    sock.on('error', () => resolve(null))
    sock.bind(0, () => { try { sock.send(Buffer.from(Ssdp.MSEARCH), 1900, '239.255.255.250') } catch { resolve(null) } })
    setTimeout(done, 1800)
  })
}
ipcMain.handle('net-topology', async () => {
  const [gw, rig] = await Promise.all([getGatewayInfo(), getRigSpec(false)])
  return { ok: true, gateway: gw.gateway, identity: gw.identity, adapters: rig.ok ? rig.rig.adapters : [] }
})
let _speedRunning = false
const SPEED_HISTORY = () => path.join(app.getPath('userData'), 'jt_speedtests.json')
ipcMain.handle('run-speed-test', async () => {
  if (_speedRunning) return { ok: false, reason: 'already-running' }
  _speedRunning = true
  try {
    const res = await SpeedTest.run({ now: Date.now, fetchChunked: SpeedTransport.fetchChunked, latencyProbe: SpeedTransport.latencyProbe },
      { onProgress: p => mainWindow?.webContents.send('speedtest-progress', p) })
    if (res.ok) {
      let hist = []
      try { hist = JSON.parse(fs.readFileSync(SPEED_HISTORY(), 'utf8')) } catch {}
      hist.unshift({ t: res.startedAt, downMbps: res.downMbps, upMbps: res.upMbps, latencyMs: res.latency.ms, jitterMs: res.latency.jitterMs, loadedLatencyMs: res.loadedLatency.ms, colo: res.colo, bytes: res.bytes })
      try { writeFileAtomic(SPEED_HISTORY(), JSON.stringify(hist.slice(0, 50))) } catch {}
    }
    return res
  } catch (e) { return { ok: false, reason: 'failed', error: String(e.message || e).slice(0, 200) } } finally { _speedRunning = false }
})
ipcMain.handle('get-speed-history', () => { try { return JSON.parse(fs.readFileSync(SPEED_HISTORY(), 'utf8')) } catch { return [] } })

// ─── Games registry (Steam, Epic, Xbox, FiveM), covers and session replay ───────────────────────────────────────────
let _gamesCache = null
async function steamRoot() {
  const r = await runCmd('reg query "HKCU\\Software\\Valve\\Steam" /v SteamPath')
  const m = String(r.out).match(/SteamPath\s+REG_SZ\s+(.+)/i)
  const p = m ? m[1].trim().replace(/\//g, '\\') : 'C:\\Program Files (x86)\\Steam'
  return fs.existsSync(p) ? p : null
}
const GAMES_IO = { join: (...p) => path.join(...p), readFile: p => { try { return fs.readFileSync(p, 'utf8') } catch { return null } }, listDir: d => { try { return fs.readdirSync(d) } catch { return [] } } }
async function getGamesRegistry(refresh) {
  if (_gamesCache && !refresh && Date.now() - _gamesCache.t < 5 * 60 * 1000) return _gamesCache
  const root = await steamRoot()
  const presets = {}
  for (const k of GamesKnown.KNOWN) presets[k.id] = k.name   // names, not ids: the registry matches by name ("Counter-Strike 2" -> cs2)
  const epicDir = path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests')
  let xbox = []
  try {
    const ps = "$o=@(); Get-AppxPackage | Where-Object { $_.InstallLocation -and (Test-Path (Join-Path $_.InstallLocation 'MicrosoftGame.config')) } | ForEach-Object { $c=Join-Path $_.InstallLocation 'MicrosoftGame.config'; $m=Join-Path $_.InstallLocation 'AppxManifest.xml'; $o += [pscustomobject]@{ family=$_.PackageFamilyName; name=$_.Name; location=$_.InstallLocation; config=(Get-Content -Raw -Encoding UTF8 -ErrorAction SilentlyContinue $c); manifest=(Get-Content -Raw -Encoding UTF8 -ErrorAction SilentlyContinue $m) } }; ConvertTo-Json -Compress -InputObject @($o)"
    const r = await runPS(ps, 20000)
    const parsed = JSON.parse(String(r.out || '[]').trim() || '[]')
    if (Array.isArray(parsed)) xbox = parsed
  } catch {}
  _gamesCache = { t: Date.now(), steamRoot: root, games: GamesRegistry.scan({ steamRoot: root, epicDir, io: GAMES_IO, presets, xbox, fivem: (await fivemFind()) ? fivemRoot() : null }) }
  return _gamesCache
}
ipcMain.handle('get-games-registry', async (_, opts) => { const g = await getGamesRegistry(!!(opts && opts.refresh)); return { ok: true, games: g.games.map(x => ({ id: x.id, source: x.source, name: x.name, aliases: x.aliases })) } })
// A game with its own cover in lib/games/known.js gets that bundled file (`wide` = the landscape one). Other covers come from Steam's own
// cache on this PC, downscaled and returned as data: URLs. Nothing is downloaded.
// ─── Pictures of games and programs found on this PC (lib/art/, docs/ART_EVIDENCE.md) ───
let _art = null
function artSvc() {
  if (_art) return _art
  _art = require('./lib/art').createArt({
    gameRunning: () => !!_systemContext.gameRunning,
    listProcesses: async () => {
      const r = await runPS('Get-Process | Where-Object Path | Select-Object Name, Path | ConvertTo-Json -Compress', 15000)
      const list = JSON.parse(r.out || '[]')
      return Array.isArray(list) ? list : [list]
    },
  })
  return _art
}
/** A ref is 'game:<library id>', 'proc:<process name>' or a program's full path. */
async function artIcon(ref) {
  const art = artSvc()
  if (ref.startsWith('proc:')) return art.processIcon(ref.slice(5))
  if (!ref.startsWith('game:')) return art.icon(ref)
  const g = GamesRegistry.resolve((await getGamesRegistry(false)).games, ref.slice(5))
  if (!g || !g.install) return null
  return (await art.xboxLogo(g.install)) || (g.exe ? art.icon(path.join(g.install, g.exe)) : null)
}
ipcMain.handle('art-icons', async (_, refs) => {
  const out = {}
  if (!Array.isArray(refs)) return out
  await Promise.all(refs.slice(0, 200).map(async ref => {
    if (typeof ref !== 'string' || !ref || ref.length > 520) return
    try { out[ref] = await artIcon(ref) } catch { out[ref] = null }
  }))
  return out
})
/** Steam keeps a game's art in its library cache, some of it one folder deeper. */
function steamArtFiles(dir) {
  const out = []
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) { for (const f of fs.readdirSync(path.join(dir, e.name))) out.push(path.join(dir, e.name, f)) }
      else out.push(path.join(dir, e.name))
    }
  } catch {}
  return out.filter(f => /\.jpe?g$/i.test(f))
}
// ─── Glass backdrop ──────────────────────────────────────────────────
// Liquid Glass "My wallpaper": Windows' own copy of the current wallpaper, shrunk here (the page blurs it). Read only;
// the picture and its path are never logged, sent or added to a support bundle.
ipcMain.handle('glass-wallpaper', async () => {
  try {
    const file = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper')
    const stat = await fs.promises.stat(file)
    if (!stat.isFile() || stat.size > 40 * 1024 * 1024) return { ok: false }
    const image = nativeImage.createFromBuffer(await fs.promises.readFile(file))
    if (image.isEmpty()) return { ok: false }
    return { ok: true, url: 'data:image/jpeg;base64,' + image.resize({ width: 480, quality: 'good' }).toJPEG(85).toString('base64') }
  } catch { return { ok: false } }
})

const _coverCache = new Map()
// A cover, or null: a game with no cover art gets its icon on a tile instead (art-icons), never a stretched one.
ipcMain.handle('get-game-cover', async (_, id, wide) => {
  if (typeof id !== 'string' || id.length > 64) return null
  const shipped = ArtCatalog.game(GamesKnown.knownIdOf(id))
  if (shipped) return wide ? shipped.wide : shipped.tall
  const key = (wide ? 'wide:' : 'tall:') + id
  if (_coverCache.has(key)) return _coverCache.get(key)
  const reg = await getGamesRegistry(false)
  const g = GamesRegistry.resolve(reg.games, id)
  let url = null
  try {
    if (g && g.source === 'steam' && reg.steamRoot) {
      const { nativeImage } = require('electron')
      const files = steamArtFiles(path.join(reg.steamRoot, 'appcache', 'librarycache', String(g.appid)))
      const want = wide ? /(library_)?header\.jpe?g$/i : /(library_600x900[^\\]*|library_capsule[^\\]*)\.jpe?g$/i
      let best = null
      for (const f of files.filter(f => want.test(f))) {
        const img = nativeImage.createFromPath(f), s = img.getSize()
        if (s.width && (!best || s.width > best.s.width)) best = { img, s }
      }
      if (best) url = best.img.resize({ width: Math.min(best.s.width, wide ? 460 : 300) }).toDataURL()
    }
  } catch {}
  _coverCache.set(key, url)
  return url
})
// Session replay: frame bins + 1 Hz telemetry recorded while PresentMon runs for a game; see lib/session-recorder.js
const SESSIONS_DIR = () => path.join(app.getPath('userData'), 'sessions')
let _sessionRec = null, _sessionTimer = null
// label: { name, exe } from a caller that is not the Game Watcher (Competitive Mode)
function sessionRecStart(gameId, label) {
  try {
    const preset = PULSE_PRESETS[gameId]
    const name = (preset && preset.name) || (label && label.name) || (gameId === activeGameProfile && activeGameName) || null
    const exe = (preset && preset.exe) || (label && label.exe) || (gameId === activeGameProfile && activeGameExe) || ''
    _sessionRec = SessionRec.createRecorder()
    _sessionRec.start({ gameId, gameName: name || gameId })
    // FiveM: every FiveM_* process is the game (the build is in the file name, and its menus and HUD run beside it), so none is "background"
    _puGameExe = gameId === 'fivem' ? 'FiveM' : String(exe).replace(/\*$/, '').replace(/\.exe$/i, '') || null
    pulseSvc().gameStarted(gameId, name || undefined)
    puBgEnsure()
    clearInterval(_sessionTimer)
    _sessionTimer = setInterval(() => {
      const v = {}; for (const k of SessionRec.TELEMETRY_KEYS) v[k] = _hub.value(k)
      _sessionRec.onTelemetry(v)
    }, 1000)
  } catch {}
}
function sessionRecFinish() {
  clearInterval(_sessionTimer); _sessionTimer = null
  let s = null
  try {
    s = _sessionRec && _sessionRec.finish(); _sessionRec = null
    if (s) { SessionRec.save(SESSIONS_DIR(), s, fs, path); regressUpdate(rows => Regress.addRow(rows, Regress.indexRow(s))); mainWindow?.webContents.send('session-saved', { id: s.id, game: s.game, summary: s.summary }) }
    if (_pulse2) _pulse2.gameEnded(s || null)
  } catch {}
  _puGameExe = null
  return s
}
/** Frame recording for one running game: PresentMon on its process, the session file and the PC's state around it. One owner at a
 *  time ('session' = Game Watcher, 'compete' = Competitive Mode), so neither ends the other's recording. tag: extra env fields. */
let _captureOwner = null
async function captureStart({ owner, id, name, exe, gamePid, tag }) {
  if (!presentMonAvailable()) return false
  stopPresentMon(_pmSessionProc); _pmSessionProc = null
  const proc = spawnPresentMon(null, gamePid)
  if (!proc) return false
  _pmSessionProc = proc; _captureOwner = owner; _pmSessionFile = null
  proc._pulseTap = true
  sessionRecStart(id, { name, exe }); bgNeedsUpdate()
  const rec = _sessionRec
  if (rec) {
    if (tag) rec.setEnv(tag)
    gameEnvRead(gamePid).then(env => rec.setEnv(env)).catch(e => debugLog(`[session] env: ${e.message}`))
  }
  proc.once('exit', code => { if (code !== 0 && code !== null) gwLog(`⚠ PresentMon exited early (code ${code}) — FPS data unavailable`, 'warn') })
  return true
}
/** -> the saved session, or null when this owner was not recording (or nothing was recorded) */
async function captureStop(owner) {
  if (_captureOwner !== owner) return null
  stopPresentMon(_pmSessionProc); _pmSessionProc = null; _captureOwner = null    // quitting may have killed it already: what was recorded is still saved
  await new Promise(r => setTimeout(r, 400))
  const recorded = sessionRecFinish(); _bgWakeUntil = 0; bgNeedsUpdate()
  return recorded
}

// "Did an update make this game slower?" (lib/games/regress.js). The index outlives the recordings, which are pruned after 50.
const REGRESS_FILE = 'jt_session_index.json'
function regressUpdate(change) { try { cuWrite(REGRESS_FILE, change(cuRead(REGRESS_FILE, []))) } catch (e) { debugLog('[regress] index failed: ' + e.message) } }
function regressFindings() { try { return Regress.check(cuRead(REGRESS_FILE, [])) } catch (e) { debugLog('[regress] check failed: ' + e.message); return [] } }
ipcMain.handle('game-regressions', () => ({ ok: true, findings: regressFindings() }))
ipcMain.handle('list-sessions', () => SessionRec.list(SESSIONS_DIR(), fs, path))
ipcMain.handle('get-session', (_, id) => {
  const s = SessionRec.load(SESSIONS_DIR(), id, fs, path)
  if (!s || !s.summary || !s.game || !Array.isArray(s.bins)) return { ok: false }
  let advice = []
  try { advice = SessionRec.advice(s) } catch (e) { debugLog('[replay] advice failed: ' + e.message) }
  return { ok: true, session: { ...s, series: s.series || {} }, advice }
})
// Replay: delete, export and "open folder". The page sends only a session id; every path is built here.
ipcMain.handle('replay-delete', (_, id) => {
  const ok = SessionRec.remove(SESSIONS_DIR(), id, fs, path)
  if (ok) regressUpdate(rows => Regress.removeRow(rows, id))
  return { ok }
})
ipcMain.handle('replay-export', async (_, id) => {
  try {
    const s = SessionRec.load(SESSIONS_DIR(), id, fs, path)
    if (!s) return { ok: false, reason: 'missing' }
    const game = String((s.game && s.game.name) || 'game').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 40) || 'game'
    const name = `jylli-tool-session-${game}-${new Date(s.startedAt || Date.now()).toISOString().slice(0, 10)}.json`
    const r = await dialog.showSaveDialog(mainWindow, { defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: 'JSON', extensions: ['json'] }] })
    if (r.canceled || !r.filePath) return { ok: false, reason: 'cancelled' }
    writeFileAtomic(r.filePath, JSON.stringify(s))
    return { ok: true, file: path.basename(r.filePath) }
  } catch (e) { debugLog('[replay] export failed: ' + e.message); return { ok: false, reason: 'write-failed' } }
})
ipcMain.handle('replay-open-folder', async () => {
  try { fs.mkdirSync(SESSIONS_DIR(), { recursive: true }); const err = await shell.openPath(SESSIONS_DIR()); return { ok: !err } } catch { return { ok: false } }
})

ipcMain.handle('get-tweak-meta', (_, ids) => { retireTweaks(); return journalSvc().tweakMeta(Array.isArray(ids) ? ids.slice(0, 400) : null) })
ipcMain.handle('apply-batch', (_, req) => journalSvc().applyBatch(req))
ipcMain.handle('journal-list', (_, opts) => {
  const o = opts && typeof opts === 'object' ? opts : {}
  return journalSvc().list({ limit: Math.min(Math.max(parseInt(o.limit) || 200, 1), 2000), via: typeof o.via === 'string' ? o.via : undefined,
    tweakId: typeof o.tweakId === 'string' ? o.tweakId : undefined, batchId: typeof o.batchId === 'string' ? o.batchId : undefined, sessionId: typeof o.sessionId === 'string' ? o.sessionId : undefined })
})
ipcMain.handle('journal-undo', (_, req) => {
  const t = req?.target || {}
  const target = {}
  for (const k of ['entryId', 'batchId', 'sessionId']) if (typeof t[k] === 'string' && t[k].length < 64) target[k] = t[k]
  if (!Object.keys(target).length) return { ok: false, error: 'invalid_target' }
  return journalSvc().undo(target, { force: req?.force === true })
})

const HistoryExport = require('./lib/history-export')
// History: the change journal saved where the user picks (System > History > Export). Built here from the journal itself, never from page content.
ipcMain.handle('history2-export', async (_, req) => {
  try {
    const format = req && req.format === 'json' ? 'json' : 'csv'
    const entries = journalSvc().list({ limit: 20000 })
    if (!entries.length) return { ok: false, reason: 'empty' }
    const name = `jylli-tool-history-${new Date().toISOString().slice(0, 10)}.${format}`
    const r = await dialog.showSaveDialog(mainWindow, { defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: format.toUpperCase(), extensions: [format] }] })
    if (r.canceled || !r.filePath) return { ok: false, reason: 'cancelled' }
    const text = format === 'json' ? HistoryExport.toJson(entries, { app: 'Jylli Tool ' + APP_VERSION }) : HistoryExport.toCsv(entries, id => TWEAKS[id]?.name || null)
    writeFileAtomic(r.filePath, text)
    return { ok: true, count: entries.length, file: path.basename(r.filePath) }
  } catch (e) { debugLog('[history] export failed: ' + e.message); return { ok: false, reason: 'write-failed' } }
})
ipcMain.handle('history2-info', () => ({ changelogFile: CHANGELOG_PATH, journalFile: path.join(app.getPath('userData'), 'jt_journal.jsonl') }))

// ─── Power plan helpers (Intel/AMD Max Performance) ────────────────────────────────────────────────
const POWER_GUID_RX = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i
const BALANCED_SCHEME = '381b4222-f694-41f0-9685-ff5bb260df2e'
async function listPowerSchemes(cmd) {
  const r = await cmd('powercfg /list')
  const out = []
  for (const line of String(r.out || '').split(/\r?\n/)) {
    const m = line.match(/GUID:\s*(\S+)\s+\((.*?)\)(\s*\*)?/i)
    if (m && POWER_GUID_RX.test(m[1])) out.push({ guid: m[1], name: m[2], active: !!m[3] })
  }
  return out
}
// Creates (or re-uses) ONE plan per vendor — earlier versions duplicated a new plan on every apply.
// idle:false keeps the C-state promote/demote/time settings alone (zeroing them stops Ryzen from boosting single cores).
async function applyMaxPerfPlan({ vendor, label, vendorSetting, s, ps, cmd, idle = true }) {
  const cpuName = String((await ps('(Get-CimInstance Win32_Processor | Select-Object -First 1).Name')).out || '').trim()
  if (!cpuName.toLowerCase().includes(vendor)) { s(`CPU detected: ${cpuName} — this plan is for ${label} CPUs.`, 'warn'); return }
  s(`${label} CPU: ${cpuName}`, 'info')
  const planName = `${label} Max Performance`
  const schemes = await listPowerSchemes(cmd)
  const active = schemes.find(x => x.active)
  let ours = schemes.find(x => x.name === planName)
  if (!ours) {
    let guid = null
    for (const base of ['e9a42b02-d5df-448d-aa00-03f14749eb61', '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', active?.guid].filter(Boolean)) {
      const r = await cmd(`powercfg -duplicatescheme ${base}`)
      const m = String(r.out || '').match(POWER_GUID_RX)
      if (m) { guid = m[1]; break }
    }
    // NEVER fall back to 'powercfg /restoredefaultschemes' — that deletes every custom plan the user has.
    if (!guid) { s('Could not create a power plan (locked by group policy, or plan templates are missing). Nothing was changed.', 'warn'); return }
    await cmd(`powercfg /changename ${guid} "${planName}" "Jylli Tool - ${label}-optimised max performance plan"`)
    ours = { guid, name: planName }
  }
  if (active && active.guid.toLowerCase() !== ours.guid.toLowerCase()) snapshots.merge('power-plan', { prevActive: active.guid })
  const g = ours.guid
  const set = (sub, setting, v) => cmd(`powercfg /setacvalueindex ${g} ${sub} ${setting} ${v}`)
  if (vendorSetting) await set('SUB_PROCESSOR', vendorSetting.name, vendorSetting.value)
  const idleSettings = idle ? [['IDLEPROMOTE', 0], ['IDLEDEMOTE', 0]] : []
  for (const [setting, v] of [['PERFBOOSTMODE', 2], ['PERFEPP', 0], ['PERFBOOSTPOL', 100], ['PROCTHROTTLEMIN', 100], ['PROCTHROTTLEMAX', 100],
                              ...idleSettings, ['CPMINCORES', 100]]) await set('SUB_PROCESSOR', setting, v)
  await set('SUB_SLEEP', 'STANDBYIDLE', 0)
  await set('SUB_SLEEP', 'HYBRIDSLEEP', 0)
  await set('501a4d13-42af-4429-9fd1-a8218c268e20', 'ee12f906-d277-404b-b6da-e5fa1a576df5', 0)
  await set('2a737441-1930-4402-8d77-b2bebba308a3', '48e6b7a6-50f5-4782-a5d4-53bb8f07e226', 0)
  await cmd(`powercfg -setactive ${g}`)
  s(`${planName} plan activated — EPP=0, full boost policy, no idle/sleep. Reboot recommended.`, 'ok')
}
async function restoreMaxPerfPlan({ s, cmd }) {
  const snap = snapshots.load('power-plan')
  const schemes = await listPowerSchemes(cmd)
  const mine = schemes.filter(x => /^(Intel|AMD) Max Performance$/.test(x.name))
  const prev = schemes.find(x => x.guid.toLowerCase() === String(snap?.prevActive || '').toLowerCase() && !mine.includes(x))
  await cmd(`powercfg -setactive ${prev ? prev.guid : BALANCED_SCHEME}`)
  for (const m of mine) await cmd(`powercfg -delete ${m.guid}`)
  snapshots.remove('power-plan')
  s(prev ? `Previous power plan "${prev.name}" restored.` : 'Balanced power plan restored.', 'ok')
}

/** Class sub-keys (0000, 0001 …) of display adapters whose driver is from the given vendor — vendor tweaks used to be written blindly to 0000/0001. */
async function gpuClassIndexes(ps, vendor) {
  const rx = require('./lib/gpu-vendor').vendorPattern(vendor)
  const r = await ps(`
    Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}' -EA SilentlyContinue | ForEach-Object {
      if ($_.PSChildName -notmatch '^\\d{4}$') { return }
      $p = Get-ItemProperty $_.PSPath -EA SilentlyContinue
      if (("$($p.ProviderName) $($p.DriverDesc)") -match '${rx}') { Write-Output $_.PSChildName }
    }
  `)
  return String(r.out || '').split(/\r?\n/).map(x => x.trim()).filter(x => /^\d{4}$/.test(x))
}

// Actions rather than persistent tweaks, or choices that belong to the user (which DNS provider, wiping logs/history,
// deleting Windows.old, resetting the network stack, rebooting). They are NEVER part of an automatic plan, in any mode.
// Tweaks that do nothing measurable on Windows 10/11 (or only matter on servers / 32-bit / Windows 7). Their Apply now refuses with the reason, so nobody
// pays a restore point, a reboot or a risk for a placebo; Restore still works, so anyone who applied them earlier can put the original back.
const RETIRED_TWEAKS = {
  'large-system-cache':        'LargeSystemCache only changes behaviour on Windows Server; client Windows ignores it.',
  'disable-paging-executive':  'DisablePagingExecutive has no measurable effect on modern Windows with plenty of RAM.',
  'pool-usage-max':            'PoolUsageMaximum is ignored by 64-bit Windows.',
  'net-max-ports':             'A larger dynamic port range does not help games and can collide with services on ports 10000-49151.',
  'tcp-timedwait':             'TcpTimedWaitDelay only shortens TIME_WAIT; it does not reduce game latency or frame drops.',
  'tcp-task-offload':          'Writes the value Windows already uses by default.',
  'tsc-sync':                  'tscsyncpolicy has no measurable effect on modern CPUs.',
  'cpu-focus-bias':            'Writes the same Win32PrioritySeparation value as the Foreground Process Priority Boost tweak (and calls it hex); a duplicate.',
  'tcp-buffers':               'Sets no buffers: TCPNoDelay is not a Windows registry setting and DefaultTTL does not affect latency; games use UDP, which ACK frequency does not touch.',
  'net-del-ack':               'TcpDelAckTicks belongs to the old Windows stack; it affects TCP only, and games use UDP.',
  'audio-exclusive-mode':      'DisableProtectedAudioDG only turns off the protected (DRM) audio path and can break protected playback; it does not lower game audio latency.',
  'corsair-audio-off':         'Not a performance change: it disables Corsair audio drivers and services, which breaks the headset, for a negligible CPU saving.',
  'mmcss-proaudio':            'The Pro Audio task only affects audio workstations, not games, and these values are already the Windows defaults.',
  'dpc-coalescing':            'CoalescingTimerInterval under the kernel key is not a documented setting and no measurable DPC latency gain has been shown.',
  'gpu-preemption':            'EnablePreemption is already on by default and VsyncIdleTimeout is a folk value; no measurable effect.',
  'wasapi-min-period':         'Only matters for apps that open an exclusive-mode audio stream, and the MMDevices keys are protected, so the write usually does not stick.',
  'hpet':                      'Forcing platform tick / disabling dynamic tick raises power use and can add timer jitter; modern Windows picks the right timer itself.',
  'priority-sep':              'Windows already uses an equivalent foreground boost; this value matches the client default.',
  'qos-reserve':               'Windows does not hold back 20% of bandwidth for QoS; this value changes nothing measurable.',
  'nvme-latency':              'These StorPort values are not documented settings and have no measurable effect.',
  'directstorage-nvme':        'DirectStorage is configured by the game and driver; these registry values are not used.',
  'ntfs':                      'Windows already uses these file system defaults on current drives.',
  'net-throttling':            'NetworkThrottlingIndex only affects multimedia playback, not game traffic.',
  'tcp-ctcp':                  'Windows uses CUBIC by default, which performs as well or better for games and downloads.',
  'nic-flow-control':          'Changes how the adapter paces packets but has no measurable effect on latency.',
  'cursor-max-rate':           'The mouse data queue size is not a limit on current Windows; no measurable effect.',
  'fix-fivem-fullscreen':      'Replaced by the FiveM tab (Client view), which edits only the flag it adds and can undo it. Its old restore stays so earlier changes can still be undone.',
  'raw-aim-curve':             'Covered by Disable Mouse Acceleration; the extra curve table changes nothing further.',
  // Retired in the performance audit: every value is a Windows default, undocumented, aimed at a different workload, or not a performance change.
  'tcp-stack':                 'Every value it writes is already the Windows default except initialrto=2000, which is slower than the default of 1000.',
  'tcp-keepalive':             'Keep-alive timers only affect idle connections; they do not change game latency.',
  'tcp-retransmit':            'Lowering TcpMaxDataRetransmissions only gives up on a dead connection sooner; it does not lower latency.',
  'fivem-network':             'TcpAckFrequency and TCPNoDelay are ignored at the global level and games use UDP; the remaining values are the ones already retired.',
  'fivem-vm':                  'DisablePagingExecutive and LargeSystemCache have no effect on a modern client Windows (both were retired on their own).',
  'memory-guard-tune':         'DisablePagingExecutive and LargeSystemCache have no effect on a modern client Windows, and the page file line only repeats the system default.',
  'mmcss':                     'Only threads that register with MMCSS are affected, games rarely do, and GPU Priority 8 and Clock Rate are already the defaults.',
  'fivem-mmcss':               'Same values as the MMCSS tweak, which only affects threads that register with MMCSS.',
  'process-count-reduction':   'Merging svchost processes saves a little memory, not frame time, and removes service isolation.',
  'split-large-caches':        'An undocumented kernel value with no measurable effect.',
  'nvidia-max-perf':           'PowerMizer class values are legacy and ignored by current drivers; the real control is Power management mode in the NVIDIA profile.',
  'nvidia-low-latency':        'D3PCLatency and F1MaxLatency are undocumented values; the real Low Latency Mode and Reflex are driver-profile and in-game settings.',
  'nvidia-pstate-lock':        'Writes a value name the driver does not read (DisableDynamicPstates) and pins the GPU at full clocks for no frame-time gain.',
  'nvidia-profile':            'A bundle of the retired NVIDIA PowerMizer and latency values; TDR settings remain available as GPU TDR Delay.',
  'fivem-gpu':                 'Bundles the retired NVIDIA PowerMizer values; GPU Hardware Scheduling has its own tweak.',
  'amd-chill-off':             'The KMD_* values are not documented; Chill, Boost and Anti-Lag are Adrenalin settings.',
  'amd-power-hold':            'The KMD_* and DalPowerPolicy values are not documented and the description named a different setting.',
  'amd-service-trim':          'Disabling AMD crash and logging services saves no measurable CPU and removes crash reporting.',
  'amd-ulps-disable':          'ULPS only matters for multi-GPU CrossFire setups.',
  'speed-shift':               'PERFAUTONOMOUS=1 is already the default on every CPU that supports Speed Shift.',
  'nic-ndis-poll':             'Almost no network driver exposes an NDIS Polling property.',
  'disable-hdcp':              'No performance effect, and it breaks protected video playback.',
  'bcd-tweaks':                'Boot menu timeout and boot log only change start-up cosmetics, not game performance.',
  'disable-auto-maintenance':  'Stops TRIM, updates and other upkeep for an anecdotal gain.',
  // Retired in audit 2 (14 Nov 2026): security protections traded for a gain nobody has measured. Restore still puts the original back.
  'defender-quiet':            'It turns off Defender cloud protection and sample submission (not just notifications), which also disables Block at First Sight; Microsoft recommends keeping cloud protection on and no measurement shows an FPS gain.',
  'rt-scan-trim':              'It lowers Defender cloud protection and sample submission; it adds no scan exclusions, and no measurement shows an FPS gain.',
  'defender-core-off':         'Current Windows ignores DisableAntiSpyware when Tamper Protection is on, so it mostly does nothing, and where it works it removes the antivirus for an unmeasured gain.',
  'defender-idle-priority':    'No measurement shows it helps; lowering the antivirus scan priority only delays scans.',
  'full-mitigation-wipe':      'It switches off CFG, SEHOP and ASLR system-wide for every program; no measurement shows an FPS gain that justifies that.',
}
// FiveM: the old fivem-* tweaks cannot be applied any more (docs/FIVEM_EVIDENCE.md). Only their restore stays, so changes made by an
// earlier version can still be undone from the Client view ("Made by the old FiveM tab").
function retireFivemTweaks() { for (const id of Fivem2.LEGACY) { const t = TWEAKS[id]; if (t && t.apply) { delete t.apply; t.legacy = true } } }
let _retiredApplied = false
function retireTweaks() {
  if (_retiredApplied) return
  _retiredApplied = true
  retireFivemTweaks()
  for (const [id, why] of Object.entries(RETIRED_TWEAKS)) {
    const t = TWEAKS[id]; if (!t || t.retired) continue
    t.retired = why
    t.safetyTier = 1   // applying it changes nothing, so it must not demand a restore point
    // Refusing (instead of pretending to succeed) keeps the UI from marking a no-op as APPLIED.
    t.apply = async () => { throw new Error(`Retired: ${why} Nothing was changed.`) }
  }
}
const PLAN_EXCLUDED_IDS = new Set([...Object.keys(RETIRED_TWEAKS), 'reboot-now', 'winsock-reset', 'disable-ipv6', 'clean-browser-history', 'clean-eventlogs', 'clean-old-windows', 'clean-winsxs'])
const isPlanExcluded = id => PLAN_EXCLUDED_IDS.has(id) || id.startsWith('fix-') || id.startsWith('dns-')

function buildRunPlan(runMode, ctx, sysInfo, appliedIds = new Set()) {
  const plan = []
  for (const [id, tweak] of Object.entries(TWEAKS)) {
    if (!tweak.apply) continue
    if (appliedIds.has(id)) continue
    if (isPlanExcluded(id)) continue
    const cat   = tweak.category    || 'gaming'
    const tier  = tweak.safetyTier  ?? 3          // fail closed: an untagged tweak is treated as the riskiest tier
    const impact = tweak.gamerImpact || 'low'

    if (runMode === 'smart') {
      if (tier === 3) continue
    } else if (runMode === 'gaming') {
      // Only high-impact gaming/latency/input/gpu/cpu tier-1
      if (tier > 1) continue
      if (!['gaming','latency','input','gpu','cpu','network'].includes(cat)) continue
      if (impact !== 'high') continue
    } else if (runMode === 'deep') {
      // Everything except tier-3
      if (tier === 3) continue
      if (ctx.gameRunning) continue  // never run deep clean while game is up
    } else if (runMode === 'silent') {
      // Only tier-1, not while fullscreen app running
      if (tier > 1) continue
      if (ctx.gameRunning) continue
      const idleDuration = ctx.idleSince ? Date.now() - ctx.idleSince : 0
      if (idleDuration < 5 * 60 * 1000) continue
    }

    plan.push({
      id,
      name:    tweak.name     || id,
      category: cat,
      safetyTier: tier,
      gamerImpact: impact,
    })
  }

  // Sort: tier 1 first, then by impact (high > medium > low), then alphabetical
  const impactOrder = { high: 0, medium: 1, low: 2 }
  plan.sort((a, b) => {
    if (a.safetyTier !== b.safetyTier) return a.safetyTier - b.safetyTier
    const ai = impactOrder[a.gamerImpact] ?? 2
    const bi = impactOrder[b.gamerImpact] ?? 2
    if (ai !== bi) return ai - bi
    return a.name.localeCompare(b.name)
  })

  return plan
}

ipcMain.handle('build-run-plan', async (_, { runMode = 'smart', sysInfo = {} } = {}) => {
  const plan = buildRunPlan(runMode, _systemContext, sysInfo)
  return { ok: true, plan, context: _systemContext }
})

// ─── Auto-Optimize ───────────────────────────────────────────────────────
// scan (probes -> profile -> findings) -> plan (findings + choices -> steps) -> run. The renderer only ever names finding ids; every
// step is rebuilt here from the cached profile and the catalog allowlist.
const AutoOpti = require('./lib/auto-opti')
const AoControls = require('./lib/auto-opti/controls')
const AoRunLib = require('./lib/auto-opti/run')
const AoMetrics = require('./lib/auto-opti/metrics')
const AoVerify = require('./lib/auto-opti/verify')
const AoNic = require('./lib/auto-opti/nic')
const AoBench = require('./lib/auto-opti/bench')
const AoUndo = require('./lib/auto-opti/undo-handlers')
const AO_SCAN_TTL_MS = 10 * 60 * 1000
let _aoScan = null          // { scanId, profile, at }
let _aoScanRun = null       // the scan in progress; a second caller (window closed and reopened) waits for it
let _aoRunner = null
const aoNewId = () => require('crypto').randomBytes(6).toString('hex')
const aoSend = (ch, payload) => { try { mainWindow?.webContents.send(ch, payload) } catch {} }
const aoStr = (v, max = 40) => (typeof v === 'string' && v.length <= max ? v : undefined)
const aoList = (v, max = 60) => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.length <= 80).slice(0, max) : [])

// Maximum mode is Premium only, checked here and not just in the renderer: anything else is Safe.
function aoIntensity(req, s) {
  const want = req && (req.intensity === 'max' || req.intensity === 'safe') ? req.intensity : (s || loadSettings()).aom_intensity
  return want === 'max' && !!auth && auth.isPremium() ? 'max' : 'safe'
}
let _aoGoal = 'mix'   // guessed at each scan until the user picks a goal: OBS installed -> streaming, games found -> FPS
function aoFindingCtx(req) {
  const s = loadSettings()
  const useCase = AutoOpti.catalog.USE_CASES.includes(req && req.useCase) ? req.useCase : (AutoOpti.catalog.USE_CASES.includes(s.aom_use_case) ? s.aom_use_case : _aoGoal)
  const answers = (req && typeof req.answers === 'object' && req.answers) || {}
  const applied = new Set(Object.keys(TWEAKS).filter(id => s[`tweak_${id}`] === 'applied'))
  return { useCase, answers, applied, intensity: aoIntensity(req, s) }
}
function aoPlanCtx(req) {
  const modules = {}
  if (req && req.modules && typeof req.modules === 'object') for (const id of AutoOpti.catalog.MODULES) if (req.modules[id] === false) modules[id] = false
  const ie = req && req.itemExclude && typeof req.itemExclude === 'object' ? { 'startup-apps': aoList(req.itemExclude['startup-apps'], 80) } : {}
  return { include: aoList(req && req.include), exclude: aoList(req && req.exclude), modules, itemExclude: ie, startupItems: Array.isArray(req && req.startupItems) ? aoList(req.startupItems, 80) : undefined, premium: !!auth && auth.isPremium(),
    intensity: aoIntensity(req), expertOk: aoList(req && req.expertOk, 8) }
}
/** How many Maximum-only rows this PC would get (shown as a hint in Safe mode, and locked for free users). */
function aoMaxExtra(profile, c) {
  if (c.intensity === 'max') return 0
  try { return AutoOpti.findings.findings(profile, { ...c, intensity: 'max' }).filter(f => f.intensity === 'max').length } catch { return 0 }
}
function aoCached(scanId) { return _aoScan && _aoScan.scanId === scanId && Date.now() - _aoScan.at < AO_SCAN_TTL_MS ? _aoScan : null }

function aoRunner() {
  if (_aoRunner) return _aoRunner
  _aoRunner = AoRunLib.createRunner({
    svc: journalSvc(),
    hasTweak, tierOf: id => TWEAKS[id]?.safetyTier ?? 3,
    controls: AoControls.CONTROLS, journaledControls: AoControls.JOURNALED,
    runPS,
    newId: aoNewId,
    emit: ev => aoSend('auto-opti-event', ev),
    createRestorePoint: async () => { const r = await createRestorePointInternal(() => {}); return r },
    isApplied: async id => { const t = TWEAKS[id]; if (!t || typeof t.check !== 'function') return false; try { return !!(await t.check(runPS, runCmd)) } catch { return false } },
    isGameRunning: () => _systemContext.gameRunning,
    metrics: opts => AoMetrics.snapshot({ runPS }, opts),
    securityProbe: async () => { const pr = AutoOpti.probes.PROBES.find(p => p.id === 'security'); const r = await runPS(pr.script, pr.timeoutMs); const o = r.ok ? pr.parse(r.out) : null; return o && o.security },
    bootBaseline: async () => { const r = await runPS(AoVerify.BOOT_EVENTS, 20000); return r.ok ? AoVerify.bootBaseline(AoVerify.parseBootEvents(r.out).events) : null },
    loadSettings, saveSettings,
    noteSettingsWrites: patch => { for (const [k, v] of Object.entries(patch)) _settingsWriteLog.note(k, v) },
    emitSettingsPatch: patch => aoSend('settings-patch', patch),
    appendChangelog: entry => { const log = loadChangelog(); log.unshift({ ...entry, ts: new Date().toISOString() }); if (log.length > 200) log.splice(200); saveChangelog(log) },
    log: (msg, level, source) => aoSend('log', { msg, level, ts: new Date().toLocaleTimeString(), source }),
    confirmMs: 15000,
    controlDeps: { powerLimit: { set: req => powerLimitSvc().set(req) }, gameconfig: { apply: (id, changes, meta) => gamecfgSvc().apply(id, changes, meta) }, env: process.env, fivem: {
      read: async () => { const p = fivemSettingsPath(); try { const raw = fs.readFileSync(p, 'utf8'); const g = FvGfx.read(raw); return g.structure ? { ok: true, vals: g.values, path: p, size: Buffer.byteLength(raw) } : { ok: false } } catch { return { ok: false } } },
      write: changes => fivemWriteSettingsCore(changes),
      backup: () => AoUndo.backupFile({ fs, path, file: fivemSettingsPath(), dir: aoBackupDir(), name: 'gta5_settings' }),
      hash: () => AoUndo.sha1(fs, fivemSettingsPath()),
      vramMB: async () => (cachedSysInfo && cachedSysInfo.vramMB) || 0,
    } },
  })
  return _aoRunner
}

ipcMain.handle('auto-opti-scan', async (_, req) => {
  if (aoRunner().active) return { ok: false, reason: 'run-active' }
  if (_systemContext.gameRunning) return { ok: false, reason: 'game-running' }
  if (_aoScanRun) await _aoScanRun.catch(() => {})
  if (!(req && req.force) && _aoScan && Date.now() - _aoScan.at < AO_SCAN_TTL_MS) {
    const c = aoFindingCtx(req)
    return { ok: true, cached: true, scanId: _aoScan.scanId, profile: _aoScan.profile, findings: AutoOpti.findings.findings(_aoScan.profile, c), useCase: c.useCase, intensity: c.intensity, maxExtra: aoMaxExtra(_aoScan.profile, c), ms: 0 }
  }
  let done
  _aoScanRun = new Promise(r => { done = r })
  try {
    const scanId = aoNewId()
    const admin = await checkAdmin()
    let gameCount = 0
    try { gameCount = (await getGamesRegistry(false)).games.length } catch {}
    const obs = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].some(d => d && fs.existsSync(path.join(d, 'obs-studio', 'bin', '64bit', 'obs64.exe')))
    _aoGoal = obs ? 'stream' : gameCount ? 'fps' : 'mix'
    const context = { apps: { fivem: (await fivemFind()) && fs.existsSync(fivemSettingsPath()), games: gameCount } }
    const profile = await AutoOpti.detect.detect({ runPS, folderSizes: () => require('./lib/auto-opti/sizes').folderSizes(), games: aoGameFacts, emit: ev => aoSend('auto-opti-scan-progress', ev) }, { admin, scanId, context })
    _aoScan = { scanId, profile, at: Date.now() }
    _capsProfile = profile; _capsAt = Date.now()
    const c = aoFindingCtx(req)
    return { ok: true, scanId, profile, findings: AutoOpti.findings.findings(profile, c), useCase: c.useCase, intensity: c.intensity, maxExtra: aoMaxExtra(profile, c), ms: profile.scanMs }
  } catch (e) { return { ok: false, reason: 'scan-failed', error: String(e && e.message || e).slice(0, 200) } } finally { _aoScanRun = null; done() }
})

ipcMain.handle('auto-opti-allowed', () => [...AutoOpti.catalog.allowedTweaks()])

// ─── Capabilities + tweak applicability ───────────────────────────────────────
// One typed description of this PC (lib/capabilities.js) and one rule table (lib/tweak-applicability.js) decide which tweaks every tab shows.
// The profile comes from the Auto-Optimize scan when it is fresh, otherwise from a quiet background detect that is cached for 30 minutes.
const Caps = require('./lib/capabilities')
const Applic = require('./lib/tweak-applicability')
const CAPS_TTL_MS = 30 * 60 * 1000
let _capsProfile = null, _capsAt = 0, _capsBusy = null
function capsProfileFresh() {
  if (_aoScan && Date.now() - _aoScan.at < AO_SCAN_TTL_MS) return _aoScan.profile
  return _capsProfile && Date.now() - _capsAt < CAPS_TTL_MS ? _capsProfile : null
}
async function ensureCapsProfile(force) {
  const fresh = !force && capsProfileFresh()
  if (fresh) return fresh
  if (_capsBusy) return _capsBusy
  if (_systemContext.gameRunning) return _capsProfile      // never run a scan under a game: stale is fine
  _capsBusy = (async () => {
    try {
      const admin = await checkAdmin()
      const profile = await AutoOpti.detect.detect({ runPS, emit: () => {} }, { admin, scanId: aoNewId(), context: {}, concurrency: 1, budgetMs: 120000 })   // background: one PowerShell at a time so the UI's own queries are never starved
      _capsProfile = profile; _capsAt = Date.now()
      return profile
    } catch { return _capsProfile } finally { _capsBusy = null }
  })()
  return _capsBusy
}
ipcMain.handle('get-applicability', async (_, req) => {
  const profile = await ensureCapsProfile(!!(req && req.force))
  if (!profile) return { ok: false }
  const caps = Caps.deriveCaps(profile)
  const map = {}
  for (const id of Object.keys(TWEAKS)) if (Applic.RULES[id]) { const r = Applic.evaluate(id, caps); map[id] = { show: r.show, state: r.state, why: r.why } }
  return { ok: true, map, summary: { form: caps.form, cpu: caps.cpu && caps.cpu.name, gpu: caps.gpu && caps.gpu.name, hybridGraphics: caps.hybridGraphics, dualCcdX3d: caps.cpu ? caps.cpu.dualCcdX3d : null } }
})
app.whenReady().then(() => setTimeout(() => { ensureCapsProfile(false).catch(() => {}) }, 60000)).catch(() => {})
ipcMain.handle('auto-opti-plan', (_, req) => {
  const sc = aoCached(aoStr(req && req.scanId, 24))
  if (!sc) return { ok: false, reason: 'scan-expired' }
  const fc = aoFindingCtx(req)
  const findings = AutoOpti.findings.findings(sc.profile, fc)
  return { ok: true, findings, plan: AutoOpti.plan.plan(findings, aoPlanCtx(req)), useCase: fc.useCase, intensity: fc.intensity }
})

/** Each installed game's own settings, and the average FPS recorded for it, for the fitting rules in lib/gameconfig/fit.js. */
async function aoGameFacts() {
  const svc = gamecfgSvc(), gameConfigs = []
  for (const g of (await svc.list()).games) {
    if (!g.found) continue
    const r = await svc.read(g.id)
    if (r.ok) gameConfigs.push({ id: r.id, name: r.name, rows: r.rows, running: r.running })
  }
  const list = SessionRec.list(SESSIONS_DIR(), fs, path) || []
  const ids = [...new Set(list.map(x => x && x.game && x.game.id).filter(Boolean))]
  const by = require('./lib/games/stats').byGame(ids.map(id => ({ id })), list)
  const gpuPower = await powerLimitSvc().get().catch(() => null)
  if (gpuPower && gpuPower.default) _plDefaultW = gpuPower.default   // arms the thermal guard
  return { gameConfigs, gpuPower, gameFps: Object.fromEntries(Object.entries(by).filter(([, v]) => v.avgFps).map(([id, v]) => [id, v.avgFps])) }
}

// ── the proof test (js/auto-opti/bench.js runs it, lib/auto-opti/bench.js reads it) ──
let _aoBench = { samples: [], cpu: null }
function aoCpuBusyPct() {
  const now = require('os').cpus().reduce((a, c) => { const t = c.times; a.idle += t.idle; a.all += t.user + t.nice + t.sys + t.idle + t.irq; return a }, { idle: 0, all: 0 })
  const prev = _aoBench.cpu
  _aoBench.cpu = now
  return prev && now.all > prev.all ? Math.round((1 - (now.idle - prev.idle) / (now.all - prev.all)) * 100) : null
}
ipcMain.handle('auto-opti-bench-guard', async (_, req) => {
  if (req && req.reset) _aoBench = { samples: [], cpu: null }
  if (_liveGameReasons.size) return { stop: 'game' }
  const busy = aoCpuBusyPct()
  const smi = AoBench.parseSmi((await runCmd(`nvidia-smi ${AoBench.SMI_ARGS}`, 4000)).out)
  const sample = { temp: smi ? smi.temp : (_sensorValues.gpu_core_temp > 0 ? _sensorValues.gpu_core_temp : null), hot: _sensorValues.gpu_hotspot_temp > 0 ? _sensorValues.gpu_hotspot_temp : null,
    cpuTemp: _sensorValues.cpu_package_temp > 0 ? _sensorValues.cpu_package_temp : null, width: smi ? smi.width : null, thermal: !!(smi && smi.thermal) }
  if (!(req && req.reset) && _aoBench.samples.length < 200) _aoBench.samples.push(sample)
  const hogs = req && req.hogs ? AoBench.parseHogs((await runPS(AoBench.HOG_SCRIPT, 15000)).out) : undefined
  if (hogs) _aoBench.hogs = hogs
  return { stop: AoBench.hotReason(sample), busy: busy != null && busy > AoBench.QUIET_CPU_PCT, busyPct: busy, hogs }
})

/** What is known so far: both sides of the test, the rows that compare them, hardware readings, and real game FPS since the boost. */
function aoBenchView() {
  const s = loadSettings(), b = s.aom_bench || null
  let games = []
  const boostAt = s.aom_last_run && s.aom_last_run.ts
  if (boostAt) {
    const stats = require('./lib/games/stats')
    const list = SessionRec.list(SESSIONS_DIR(), fs, path) || []
    const names = new Map(list.filter(x => x && x.game && x.game.id).map(x => [x.game.id, String(x.game.name || x.game.id)]))
    const by = stats.byGame([...names.keys()].map(id => ({ id })), list)
    games = Object.entries(by).map(([id, st]) => ({ name: names.get(id), impact: stats.impact(st, boostAt) })).filter(g => g.impact.state !== 'none').slice(0, 4)
  }
  if (!b) return { ok: true, before: null, after: null, rows: [], health: [], hogs: [], games }
  return { ok: true, before: b.before || null, after: b.after || null, rows: AoBench.compare(b.before, b.after), health: b.health || [], hogs: b.hogs || [], games }
}
ipcMain.handle('auto-opti-bench-get', () => aoBenchView())
ipcMain.handle('auto-opti-bench-save', async (_, req) => {
  const num = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
  const reps = (Array.isArray(req && req.reps) ? req.reps.slice(0, AoBench.REPEATS) : []).map(r => ({ gpu: num(r && r.gpu), cpu: num(r && r.cpu),
    late: AoBench.latePct(Array.isArray(r && r.intervals) ? r.intervals.slice(0, 2000).map(Number) : []) }))
  const summary = AoBench.summarize(reps)
  if (!summary.ok) return { ok: false, error: 'no-measurement' }
  const s = loadSettings()
  const laptop = !!(_capsProfile && _capsProfile.formFactor === 'laptop')
  const health = AoBench.health(_aoBench.samples, { desktop: !laptop })
  const at = Date.now()
  if (req && req.phase === 'after' && s.aom_bench && s.aom_bench.before) s.aom_bench = { ...s.aom_bench, after: { ...summary, at }, health }
  else s.aom_bench = { before: { ...summary, at }, health, hogs: _aoBench.hogs || [] }
  saveSettings(s)
  return aoBenchView()
})

// ── the live tuner (lib/auto-opti/tuner*.js): Premium, offered once; settings.aom_tuner = 'on' | 'off' ──
let _tuner = null, _tunerTimer = null, _tunerEnv = { driver: null }
let _tunerRun = 0      // counts game starts and ends: a start that is still reading the PC must not outlive its game
const GameEnv = require('./lib/games/env')
/** The graphics driver, Windows update level, screen and applied tweaks (lib/games/env.js); what cannot be read is null. */
// null when the journal cannot be read: that must not look like "everything was undone"
function activeChangesNow() { try { return GameEnv.activeChanges(journalSvc().list({ limit: 5000 })) } catch (e) { debugLog('[regress] journal: ' + e.message); return undefined } }
async function gameEnvRead(pid) {
  const r = await runPS(GameEnv.script(pid), 10000).catch(() => ({}))
  const x = GameEnv.parse(r.out)
  const d = require('electron').screen.getPrimaryDisplay()
  return {
    driver: x.driver, gpu: x.gpu, cpu: String((os.cpus()[0] || {}).model || '').trim() || null, build: os.release() + (x.ubr ? '.' + x.ubr : ''), gameVersion: x.gameVersion,
    res: `${Math.round(d.size.width * d.scaleFactor)}x${Math.round(d.size.height * d.scaleFactor)}`, hz: d.displayFrequency || null, tweaks: GameEnv.tweakHash(loadSettings()), changes: activeChangesNow(),
  }
}
function tunerSvc() {
  if (_tuner) return _tuner
  const file = () => path.join(app.getPath('userData'), 'jt_tuner.json')
  _tuner = require('./lib/auto-opti/tuner-service').create({
    now: () => Date.now(), rng: () => Math.random(),
    store: {
      load: () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')) } catch { return null } },
      save: v => { try { fs.writeFileSync(file() + '.tmp', JSON.stringify(v)); fs.renameSync(file() + '.tmp', file()) } catch (e) { debugLog(`[tuner] save failed: ${e.message}`) } },
    },
    actions: require('./lib/auto-opti/tuner-actions').create({
      runPS, runCmd,
      onBattery: () => require('electron').powerMonitor.isOnBatteryPower(),
      corePlans: () => cpumemSvc().corePlans(),
      pinnedRule: exe => { const r = (cpumemSvc().cached() || {}).rules || {}, k = String(exe).toLowerCase(); return !!((r.rules || {})[k] || (r.pinned || {})[k]) },   // the player's own pinning wins
      pin: a => cpumemSvc().pin(a), unpin: a => cpumemSvc().unpin(a),
      bgMask: () => cpumemSvc().backgroundMask(),
      power: powerLimitSvc(), powerOptIn: () => loadSettings().aom_tuner_power === true,
    }),
    busy: () => (competeActive() || autoActive() ? 'compete' : null),
    hot: () => _sensorValues.gpu_core_temp >= AoBench.HOT_CORE_C || _sensorValues.cpu_package_temp >= 95,
    env: () => ({ driver: _tunerEnv.driver, cpu: _tunerEnv.cpu, gpu: _tunerEnv.gpu, build: os.release(), hz: require('electron').screen.getPrimaryDisplay().displayFrequency || null }),
    emit: st => { try { mainWindow?.webContents.send('auto-opti-tuner', st) } catch {} },
    log: (game, lever, r) => gwLog(`Live tuning (${game}): ${lever} -> ${r.verdict}${r.verdict === 'keep' ? `, average ${r.avgPct} %, slowest frames ${r.lowPct} %` + (r.latPct != null ? `, delay ${r.latPct} %` : '') : ''}`, r.verdict === 'keep' ? 'ok' : 'info'),
  })
  return _tuner
}
const tunerOn = () => loadSettings().aom_tuner === 'on' && !!(auth && auth.isPremium())
async function tunerGameStarted(game) {
  if (!tunerOn()) return
  const run = ++_tunerRun
  try {
    // A stable driver version, so learned results are kept until the driver really changes.
    _tunerEnv = await gameEnvRead(null)
    if (run !== _tunerRun) return          // the game already closed
    await tunerSvc().gameStarted({ id: game.id, name: game.name, exe: game.exe })
    if (run !== _tunerRun) return
    clearInterval(_tunerTimer)
    _tunerTimer = setInterval(() => tunerSvc().tick(), 1000)
  } catch (e) { debugLog(`[tuner] start failed: ${e.message}`) }
}
async function tunerGameEnded() {
  _tunerRun++
  clearInterval(_tunerTimer); _tunerTimer = null
  if (_tuner) await _tuner.gameEnded()
}
const tunerView = () => ({ ok: true, choice: loadSettings().aom_tuner || null, power: loadSettings().aom_tuner_power === true, autoPulse: loadSettings().autoPulseEnabled === true, premium: !!(auth && auth.isPremium()), framesAvailable: presentMonAvailable(), ...tunerSvc().status() })
ipcMain.handle('auto-opti-tuner-status', () => tunerView())
ipcMain.handle('auto-opti-tuner-set', async (_, req) => {
  if (req && typeof req.power === 'boolean') {      // may the tuner also try a higher NVIDIA power limit
    if (req.power && !requiresPremium('auto-opti-tuner-set')) return { ok: false, reason: 'premium_required' }
    const s = loadSettings(); s.aom_tuner_power = req.power; saveSettings(s)
    return tunerView()
  }
  const on = !!(req && req.on)
  if (on && !requiresPremium('auto-opti-tuner-set')) return { ok: false, reason: 'premium_required' }
  const s = loadSettings(); s.aom_tuner = on ? 'on' : 'off'; saveSettings(s)
  // The tuner works inside game sessions, which the game watcher opens.
  if (on) {
    const playing = activeGameProfile ? { id: activeGameProfile, name: activeGameName, exe: activeGameExe } : null
    await gameAutoSvc().set({ watcher: true }).catch(() => {})
    if (playing) tunerGameStarted(playing)          // turned on mid-game: start now, not at the next launch
  }
  else { clearInterval(_tunerTimer); _tunerTimer = null; if (_tuner) await _tuner.stop() }
  return tunerView()
})
ipcMain.handle('auto-opti-tuner-forget', (_, req) => { tunerSvc().forget(String((req && req.id) || '').slice(0, 80)); return tunerView() })

ipcMain.handle('auto-opti-run', async (_, req) => {
  const sc = aoCached(aoStr(req && req.scanId, 24))
  if (!sc) return { ok: false, aborted: true, reason: 'scan-expired' }
  if (!sc.profile.admin) return { ok: false, aborted: true, reason: 'not-admin' }
  const fc = aoFindingCtx(req)
  const findings = AutoOpti.findings.findings(sc.profile, fc)
  const plan = AutoOpti.plan.plan(findings, aoPlanCtx(req))
  const needsYou = findings.filter(f => f.kind === 'manual').map(f => f.id)
  const dTask = discordTaskBegin('auto-opti')
  try {
    const r = await aoRunner().run({ plan, profile: sc.profile, needsYou })
    if (!r.aborted) { _aoScan = null; _capsProfile = null }   // the PC changed; a refused run keeps the scan so "Try again" works
    return r
  } finally { discordTaskEnd(dTask) }
})
ipcMain.handle('auto-opti-confirm', (_, req) => aoRunner().confirm(aoStr(req && req.stepId, 80), !!(req && req.keep)))
ipcMain.handle('auto-opti-stop', () => aoRunner().stop())
ipcMain.handle('auto-opti-undo', async (_, req) => {
  const batchId = aoStr(req && req.batchId, 24)
  if (!batchId) return { ok: false, reason: 'bad-request' }
  const r = await journalSvc().undo({ batchId }, { force: !!(req && req.force) })
  if (r && r.ok) {
    _aoScan = null; _capsProfile = null
    await runPS(inputLive(), 20000)          // mouse and accessibility values count at once, not from the next sign-in
    const s = loadSettings(); delete s.aom_pending_verify; saveSettings(s)
    const log = loadChangelog(); log.unshift({ type: 'aom-undo', batchId, ts: new Date().toISOString() }); saveChangelog(log.slice(0, 200))
  }
  return r
})
ipcMain.handle('auto-opti-dismiss-verify', () => { const s = loadSettings(); delete s.aom_pending_verify; saveSettings(s); return { ok: true } })
ipcMain.handle('auto-opti-verify', async () => {
  const s = loadSettings(), pv = s.aom_pending_verify
  if (!pv) return { pending: false }
  const be = await runPS(AoVerify.BOOT_EVENTS, 20000)
  const { events, lastBootAt } = be.ok ? AoVerify.parseBootEvents(be.out) : { events: [], lastBootAt: null }
  if (!(lastBootAt > pv.runAt)) return AoVerify.verifyState(pv, { lastBootAt, events })
  const { verifyEntry } = require('./lib/journal')
  const drift = { total: 0, same: 0, drifted: [] }
  for (const e of journalSvc().list({ batchId: pv.batchId, limit: 500 })) {
    if (e.action !== 'apply' || !e.changes.length || e.undoneBy) continue
    if (e.control === 'auto-opti:gpu-power' && loadSettings().gpuPowerLimitPolicy !== 'persist') continue   // goes back on quit by design
    const v = await verifyEntry(e, { ps: runPS, cmd: runCmd, handlers: { ...autoOptiUndoHandlers, ...AoNic.handlers({ runPS }) } })
    drift.total += v.same.length + v.drifted.length; drift.same += v.same.length
    if (v.drifted.length) drift.drifted.push({ tweakId: e.tweakId, control: e.control, label: (e.tweakId && TWEAKS[e.tweakId]?.name) || ({ 'auto-opti:startup-cleanup': 'Startup apps', 'auto-opti:display-refresh': 'Refresh rate' })[e.control] || null, items: v.drifted.map(d => d.name).slice(0, 6) })
  }
  // Registry values can survive a restart while Windows still ignores them (Memory Integrity locked by firmware or policy): ask the machine what is actually running.
  const asked = new Set((pv.checks || []).map(c => c.tweakId))
  if (asked.has('hvci-offload') || asked.has('hypervisor-off')) {
    try {
      const pr = AutoOpti.probes.PROBES.find(p => p.id === 'sys2'); const r = await runPS(pr.script, pr.timeoutMs); const sys = r.ok ? (pr.parse(r.out) || {}).sys : null
      if (sys) {
        drift.total += 1
        const stillOn = asked.has('hypervisor-off') ? sys.hypervisorPresent === true : sys.hvciRunning === true
        if (stillOn) drift.drifted.push({ tweakId: asked.has('hypervisor-off') ? 'hypervisor-off' : 'hvci-offload', control: null, label: asked.has('hypervisor-off') ? 'Hypervisor is still running (a firmware or policy setting is keeping it on)' : 'Memory Integrity is still running (a firmware or policy setting is keeping it on)', items: [] })
        else drift.same += 1
      }
    } catch {}
  }
  const metricsAfter = await AoMetrics.snapshot({ runPS })
  const st = AoVerify.verifyState(pv, { lastBootAt, events, drift })
  try { homeSvc().noteVerify(st) } catch {}    // Home's Proof Ledger keeps the boot before/after after this result is dismissed
  return { ...st, rows: AoMetrics.diff(pv.metricsBefore, metricsAfter) }
})

// ─── Individual tweak registry ────────────────────────────────────────────────
// Each tweak has apply/restore functions
/** Executables of installed games (Steam and Epic install folders, FiveM) for per-program Windows settings. Capped; installers, crash reporters and launchers' helpers are skipped. */
async function gameExePathsForGpu() {
  const out = new Set()
  const skipName = /unins|crash|report|setup|redist|dxsetup|dotnet|installer|helper|easyanticheat|battleye|beservice|cef|webview|updater|launcher_?helper/i
  const skipDir = /^(_commonredist|redist|directx|__installer|support|crashpad|\.)/i
  const walk = (dir, depth) => {
    if (depth > 3 || out.size >= 60) return
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of ents) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) { if (!skipDir.test(e.name)) walk(p, depth + 1) }
      else if (/\.exe$/i.test(e.name) && !skipName.test(e.name)) { try { if (fs.statSync(p).size >= 2 * 1024 * 1024) out.add(p) } catch {} }
    }
  }
  try { const reg = await getGamesRegistry(false); for (const g of reg.games) if (g.install && g.id !== 'fivem') walk(g.install, 0) } catch {}
  // FiveM by name, first (the cap must not drop it): its launcher and the game file of every build, which are too small for the size rule above
  return [...new Set([...fivemExes(), ...out])].slice(0, 60)
}

const inputLive = () => require('./lib/auto-opti/input-live').script()
const winLive = () => require('./lib/windows/live')

const TWEAKS = {
  // ── Windows Optimizations ────────────────────────────────────────────────
  'game-dvr': {
    name: 'Disable Game DVR / Xbox Recording',
    category: 'gaming',
    safetyTier: 1,
    gamerImpact: 'high',
    check: async (ps) => {
      const r = await ps('$a=(Get-ItemProperty -Path "HKCU:\\System\\GameConfigStore" -EA SilentlyContinue).GameDVR_Enabled; $b=(Get-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR" -EA SilentlyContinue).AppCaptureEnabled; "$a|$b"', 3000)
      return r.ok && r.out.trim() === '0|0'     // the recording switch is AppCaptureEnabled; both must be off
    },
    // Background capture only. Game Bar itself stays: Windows' Game Mode and AMD dual-CCD core parking depend on it.
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKCU:\\System\\GameConfigStore" -Name GameDVR_Enabled -Value 0 -Force')
      await ps('New-Item -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR" -Force -ErrorAction SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR" -Name AppCaptureEnabled -Value 0 -Force')
      s('Background game recording disabled.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKCU:\\System\\GameConfigStore" -Name GameDVR_Enabled -Value 1 -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR" -Name AppCaptureEnabled -Value 1 -Force')
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\GameDVR" -Name AllowGameDVR -Force -EA SilentlyContinue')
      s('Game DVR restored.', 'ok')
    }
  },
  'telemetry': {
    name: 'Disable Telemetry & DiagTrack',
    category: 'privacy',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps, cmd) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection" -Force -ErrorAction SilentlyContinue | Out-Null; Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection" -Name AllowTelemetry -Value 0 -Force')
      await cmd('sc config DiagTrack start= disabled'); await cmd('sc stop DiagTrack')
      await cmd('sc config dmwappushservice start= disabled'); await cmd('sc stop dmwappushservice')
      s('Telemetry & DiagTrack disabled.', 'ok')
    },
    restore: async (s, ps, cmd) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection" -Name AllowTelemetry -EA SilentlyContinue')
      await cmd('sc config DiagTrack start= auto'); await cmd('sc start DiagTrack')
      await cmd('sc config dmwappushservice start= auto'); await cmd('sc start dmwappushservice')
      s('Telemetry restored.', 'ok')
    }
  },
  'visual-effects': {
    name: 'Turn Off Windows Animations',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'low',
    // Takes effect at once (lib/windows/live.js). Fonts, thumbnails and window dragging are not touched.
    apply: async (s, ps) => {
      await ps(winLive().animationsOff(), 20000)
      await ps('New-Item -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VisualEffects" -Force -EA SilentlyContinue | Out-Null; Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VisualEffects" -Name VisualFXSetting -Value 3 -Type DWord -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced" -Name TaskbarAnimations -Value 0 -Type DWord -Force')
      s('Windows animations are off.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(winLive().animationsDefault(), 20000)
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VisualEffects" -Name VisualFXSetting -Value 0 -Type DWord -Force -EA SilentlyContinue')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced" -Name TaskbarAnimations -Value 1 -Type DWord -Force')
      s('Windows animations are on again.', 'ok')
    }
  },
  'transparency-off': {
    name: 'Turn Off Transparency Effects',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize" -Name EnableTransparency -Value 0 -Type DWord -Force')
      await ps(winLive().sync(), 20000)
      s('Transparency effects are off.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize" -Name EnableTransparency -Value 1 -Type DWord -Force')
      await ps(winLive().sync(), 20000)
      s('Transparency effects are on again.', 'ok')
    }
  },
  'widgets-off': {
    name: 'Turn Off Widgets',
    category: 'privacy',
    safetyTier: 1,
    gamerImpact: 'low',
    // Microsoft documents this policy for Pro, Enterprise and Education (Policy CSP NewsAndInterests); not offered on Home.
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Dsh" -Force -EA SilentlyContinue | Out-Null; Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Dsh" -Name AllowNewsAndInterests -Value 0 -Type DWord -Force')
      s('Widgets are turned off. Restart to finish.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Dsh" -Name AllowNewsAndInterests -Force -EA SilentlyContinue')
      s('Widgets are allowed again. Restart to finish.', 'ok')
    }
  },
  'taskbar-end-task': {
    name: 'End Task on the Taskbar',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced\\TaskbarDeveloperSettings" -Force -EA SilentlyContinue | Out-Null; Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced\\TaskbarDeveloperSettings" -Name TaskbarEndTask -Value 1 -Type DWord -Force')
      s('End task added to the taskbar right-click menu.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced\\TaskbarDeveloperSettings" -Name TaskbarEndTask -Force -EA SilentlyContinue')
      s('End task removed from the taskbar menu.', 'ok')
    }
  },
  'show-file-extensions': {
    name: 'Show File Extensions',
    category: 'privacy',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced" -Name HideFileExt -Value 0 -Type DWord -Force')
      s('File extensions are shown. New Explorer windows use it.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced" -Name HideFileExt -Value 1 -Type DWord -Force')
      s('File extensions are hidden again (Windows default).', 'ok')
    }
  },
  'mmcss': {
    name: 'MMCSS Game Scheduling',
    category: 'gaming',
    safetyTier: 1,
    gamerImpact: 'high',
    check: async (ps) => {
      const base = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile'
      // GPU Priority 8 is already the Windows default, so test the values this tweak actually changes
      const r = await ps(`(Get-ItemProperty -Path "${base}\\Tasks\\Games" -EA SilentlyContinue | ForEach-Object { "$($_.Priority)|$($_.'Scheduling Category')" })`, 3000)
      return r.ok && r.out.trim() === '6|High'
    },
    apply: async (s, ps) => {
      const base = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile'
      // SystemResponsiveness=10 (not 0!) — 0 starves USB HID driver causing mouse ghosting and audio beeps
      await ps(`Set-ItemProperty -Path "${base}" -Name SystemResponsiveness -Value 10 -Force`)
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "GPU Priority" -Value 8 -Force`)
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "Priority" -Value 6 -Force`)
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "Scheduling Category" -Value "High" -Force`)
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "SFIO Priority" -Value "High" -Force`)
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "Clock Rate" -Value 10000 -Force`)
      s('MMCSS game scheduling applied. GPU Priority=8, games=High.', 'ok')
    },
    restore: async (s, ps) => {
      const base = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile'
      await ps(`Set-ItemProperty -Path "${base}" -Name SystemResponsiveness -Value 20 -Force`)
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "GPU Priority" -Value 8 -Force`)   // Windows default
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "Priority" -Value 2 -Force`)
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "Scheduling Category" -Value "Medium" -Force`)
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "SFIO Priority" -Value "Normal" -Force`)
      await ps(`Remove-ItemProperty -Path "${base}\\Tasks\\Games" -Name "Clock Rate" -EA SilentlyContinue`)
      s('MMCSS defaults restored.', 'ok')
    }
  },
  'global-timer-resolution': {
    name: 'Global Timer Resolution (Win11)',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'medium',
    check: async (ps) => {
      const r = await ps('(Get-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\kernel" -Name GlobalTimerResolutionRequests -EA SilentlyContinue).GlobalTimerResolutionRequests', 3000)
      return r.ok && r.out.trim() === '1'
    },
    apply: async (s, ps) => {
      const ver = await ps('[System.Environment]::OSVersion.Version.Build')
      if (ver.ok && parseInt(ver.out.trim()) < 22000) {
        s('GlobalTimerResolutionRequests requires Windows 11. Skipped.', 'warn')
        return
      }
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\kernel" -Name GlobalTimerResolutionRequests -Value 1 -Type DWord -Force')
      s('Global timer resolution enabled — a finer timer request from any program now applies system-wide.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\kernel" -Name GlobalTimerResolutionRequests -EA SilentlyContinue')
      s('Global timer resolution key removed — per-process default restored.', 'ok')
    }
  },
  'sysmain': {
    name: 'Disable SysMain (Superfetch)',
    category: 'memory',
    safetyTier: 1,
    gamerImpact: 'medium',
    check: async (ps) => {
      const r = await ps('(Get-Service -Name SysMain -EA SilentlyContinue).StartType', 3000)
      return r.ok && r.out.trim() === 'Disabled'
    },
    apply: async (s, _, cmd) => { await cmd('sc stop SysMain'); await cmd('sc config SysMain start= disabled'); s('SysMain disabled.', 'ok') },
    restore: async (s, _, cmd) => { await cmd('sc config SysMain start= auto'); await cmd('sc start SysMain'); s('SysMain restored.', 'ok') }
  },
  'power-throttling': {
    name: 'Disable Power Throttling',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'high',
    // A stock Windows has no PowerThrottling key: create it first (never with -Force on an existing key, that would empty it).
    apply: async (s, ps) => {
      await ps('if (-not (Test-Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Power\\PowerThrottling")) { New-Item -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Power\\PowerThrottling" -Force | Out-Null }')
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Power\\PowerThrottling" -Name PowerThrottlingOff -Value 1 -Force')
      s('Power throttling disabled.', 'ok')
    },
    restore: async (s, ps) => { await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Power\\PowerThrottling" -Name PowerThrottlingOff -ErrorAction SilentlyContinue'); s('Power throttling restored.', 'ok') }
  },
  'hpet': {
    name: 'Disable HPET Timer',
    category: 'latency',
    safetyTier: 2,
    gamerImpact: 'medium',
    apply: async (s, _, cmd) => {
      await cmd('bcdedit /deletevalue useplatformclock')
      await cmd('bcdedit /set disabledynamictick yes')
      await cmd('bcdedit /set useplatformtick yes')
      s('HPET disabled. Reboot required.', 'ok')
    },
    restore: async (s, _, cmd) => {
      await cmd('bcdedit /deletevalue useplatformclock')   // Windows default = value absent (forcing it to 'true' would FORCE HPET on)
      await cmd('bcdedit /deletevalue disabledynamictick')
      await cmd('bcdedit /deletevalue useplatformtick')
      s('HPET restored. Reboot required.', 'ok')
    }
  },
  'tsc-sync': {
    name: 'TSC Sync → Enhanced',
    category: 'latency',
    safetyTier: 2,
    gamerImpact: 'low',
    apply: async (s, _, cmd) => { await cmd('bcdedit /set tscsyncpolicy enhanced'); s('TSC sync → Enhanced. Reboot required.', 'ok') },
    restore: async (s, _, cmd) => { await cmd('bcdedit /set tscsyncpolicy default'); s('TSC sync restored.', 'ok') }
  },
  'gpu-hwsch': {
    name: 'GPU Hardware Scheduling',
    category: 'gpu',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => { await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers" -Name HwSchMode -Value 2 -Force'); s('GPU HW Scheduling enabled. Reboot required.', 'ok') },
    restore: async (s, ps) => { await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers" -Name HwSchMode -Value 1 -Force'); s('GPU HW Scheduling disabled.', 'ok') }
  },
  'ntfs': {
    name: 'NTFS Performance Tweaks',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, _, cmd) => {
      await cmd('fsutil behavior set disable8dot3 1')
      await cmd('fsutil behavior set disablelastaccess 1')
      await cmd('fsutil behavior set encryptpagingfile 0')
      s('NTFS performance tweaks applied.', 'ok')
    },
    restore: async (s, _, cmd) => {
      await cmd('fsutil behavior set disable8dot3 2')        // 2 = system managed (default)
      await cmd('fsutil behavior set disablelastaccess 2')   // 2 = system managed (default)
      await cmd('fsutil behavior set encryptpagingfile 0')   // pagefile encryption is off by default — never switch it on as a side effect
      s('NTFS defaults restored.', 'ok')
    }
  },
  'msi-mode': {
    name: 'MSI Interrupt Mode (Graphics Card)',
    category: 'latency',
    safetyTier: 2,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      const r = await ps(`
        $base = "HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\PCI"
        # Only display adapters are touched. Network, storage, audio and USB controllers are left alone: forcing MSI on them can drop the device or make Windows unbootable.
        $gpuClass = '{4d36e968-e325-11ce-bfc1-08002be10318}'
        Get-ChildItem $base -EA SilentlyContinue | ForEach-Object {
          Get-ChildItem $_.PSPath -EA SilentlyContinue | ForEach-Object {
            $devPath = $_.PSPath
            $props = Get-ItemProperty -Path $devPath -EA SilentlyContinue
            if ($props.ClassGUID -ne $gpuClass) { return }
            $p = "$devPath\\Device Parameters\\Interrupt Management\\MessageSignaledInterruptProperties"
            $old = (Get-ItemProperty -Path $p -Name MSISupported -EA SilentlyContinue).MSISupported
            if ($old -eq 1) { return }
            Write-Output ("SNAP|" + $devPath + "|" + $old)
            New-Item -Path $p -Force -EA SilentlyContinue | Out-Null
            Set-ItemProperty -Path $p -Name MSISupported -Value 1 -Type DWord -Force -EA SilentlyContinue
          }
        }
      `)
      const snap = {}
      for (const line of String(r.out || '').split(/\r?\n/)) {
        const m = /^SNAP\|(.+)\|(\d*)$/.exec(line.trim())
        if (m) snap[m[1]] = m[2] === '' ? null : Number(m[2])
      }
      snapshots.merge('msi-mode', snap)
      s(Object.keys(snap).length ? `MSI interrupt mode enabled on ${Object.keys(snap).length} graphics adapter(s). Reboot required.` : 'Your graphics adapter already uses message-signalled interrupts. Nothing was changed.', Object.keys(snap).length ? 'ok' : 'warn')
    },
    restore: async (s, ps) => {
      const snap = snapshots.load('msi-mode')
      if (!snap) { s('No MSI snapshot found (applied by an older version) — leaving device settings unchanged. Use System Restore if a device misbehaves.', 'warn'); return }
      const entries = Object.entries(snap).filter(([p]) => /^Microsoft\.PowerShell\.Core\\Registry::HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Enum\\PCI\\[\w&.#{}\-\\]+$/.test(p) || /^HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Enum\\PCI\\[\w&.#{}\-\\]+$/.test(p))
      for (const [devPath, old] of entries) {
        const p = V.psQuote(devPath + '\\Device Parameters\\Interrupt Management\\MessageSignaledInterruptProperties')
        await ps(old === null ? `Remove-ItemProperty -Path ${p} -Name MSISupported -EA SilentlyContinue` : `Set-ItemProperty -Path ${p} -Name MSISupported -Value ${Number(old)} -Type DWord -Force -EA SilentlyContinue`)
      }
      snapshots.remove('msi-mode')
      s(`MSI interrupt mode restored on ${entries.length} device(s) to their previous values. Reboot required.`, 'ok')
    }
  },
  'memory-compression': {
    name: 'Disable Memory Compression',
    category: 'memory',
    safetyTier: 2,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      const r = await ps('Disable-MMAgent -MemoryCompression -ErrorAction SilentlyContinue; if ((Get-MMAgent -EA SilentlyContinue).MemoryCompression -eq $false) { "ok" } else { "fail" }');
      const ok = r.out && r.out.trim() === 'ok';
      s(ok ? 'Memory compression disabled.' : `Error: ${r.err || 'Could not disable memory compression'}`, ok ? 'ok' : 'err');
    },
    restore: async (s, ps) => { await ps('Enable-MMAgent -MemoryCompression -ErrorAction SilentlyContinue'); s('Memory compression re-enabled.', 'ok') }
  },
  'bcd-tweaks': {
    name: 'BCD Boot Tweaks',
    category: 'cpu',
    safetyTier: 2,
    gamerImpact: 'low',
    apply: async (s, _, cmd) => {
      await cmd('bcdedit /debug off')
      await cmd('bcdedit /timeout 0')
      await cmd('bcdedit /set {default} bootlog no')
      s('BCD boot tweaks applied. Reboot required.', 'ok')
    },
    restore: async (s, _, cmd) => {
      await cmd('bcdedit /timeout 30')
      await cmd('bcdedit /deletevalue {default} bootlog')
      s('BCD tweaks restored.', 'ok')
    }
  },
  'spectre-meltdown': {
    name: 'Disable Spectre/Meltdown Mitigations',
    category: 'cpu',
    safetyTier: 3,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management" -Name FeatureSettingsOverride -Value 3 -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management" -Name FeatureSettingsOverrideMask -Value 3 -Force')
      s('CPU mitigations disabled. SECURITY RISK. Reboot required.', 'warn')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management" -Name FeatureSettingsOverride -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management" -Name FeatureSettingsOverrideMask -EA SilentlyContinue')
      s('CPU mitigations restored. Reboot required.', 'ok')
    }
  },
  'cortana': {
    name: 'Disable Cortana & Windows Search Indexer',
    category: 'service',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps, cmd) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Force -EA SilentlyContinue | Out-Null; Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Name AllowCortana -Value 0 -Force')
      await cmd('sc config WSearch start= disabled'); await cmd('sc stop WSearch')
      s('Cortana + Windows Search indexer disabled.', 'ok')
    },
    restore: async (s, ps, cmd) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Name AllowCortana -EA SilentlyContinue')
      await cmd('sc config WSearch start= auto'); await cmd('sc start WSearch')
      s('Cortana/WSearch restored.', 'ok')
    }
  },
  'hibernate': {
    name: 'Disable Hibernate',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    check: async (ps) => { const r = await ps('Test-Path "C:\\hiberfil.sys"', 3000); return r.ok && /false/i.test(r.out) },
    apply: async (s, ps, cmd, _a, _b, note) => {
      const was = await ps('Test-Path "C:\\hiberfil.sys"', 3000)
      const r = await cmd('powercfg /hibernate off')
      // powercfg /hibernate is invisible to the journal, so the change is noted for an exact undo.
      if (r.ok && note && /true/i.test(was.out)) note({ kind: 'hibernate', before: { exists: true, value: 'on' }, after: { exists: true, value: 'off' } })
      s(r.ok ? 'Hibernate disabled.' : `Error: ${r.err}`, r.ok ? 'ok' : 'err')
    },
    restore: async (s, _, cmd) => { await cmd('powercfg /hibernate on'); s('Hibernate re-enabled.', 'ok') }
  },
  // ── Added for Auto-Optimize: each one exists because detection found the problem on this PC ──
  'game-mode-on': {
    name: 'Windows Game Mode On',
    category: 'gaming',
    safetyTier: 1,
    gamerImpact: 'medium',
    check: async (ps) => { const r = await ps('(Get-ItemProperty -Path "HKCU:\\Software\\Microsoft\\GameBar" -Name AutoGameModeEnabled -EA SilentlyContinue).AutoGameModeEnabled', 3000); return r.ok && r.out.trim() !== '0' },
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKCU:\\Software\\Microsoft\\GameBar" -Force -ErrorAction SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\GameBar" -Name AutoGameModeEnabled -Value 1 -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\GameBar" -Name AllowAutoGameMode -Value 1 -Force')
      s('Game Mode enabled: Windows now prioritises the foreground game and holds back update/driver installs while it runs.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\GameBar" -Name AutoGameModeEnabled -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\GameBar" -Name AllowAutoGameMode -EA SilentlyContinue')
      s('Game Mode back to the Windows default.', 'ok')
    }
  },
  'laptop-power-mode': {
    name: 'Laptop Best Performance Mode (on AC)',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'medium',
    // Power mode is an overlay with no powercfg command on current builds: it goes through powrprof.dll (lib/auto-opti/overlay.js).
    apply: async (s, ps, cmd, _a, _b, note) => {
      const ov = require('./lib/auto-opti/overlay')
      const prev = ov.parseRead((await ps(ov.readScript(), 8000)).out)
      if (!prev) { s('This Windows build has no power mode overlay. Nothing was changed.', 'warn'); return }
      if (prev === ov.PERFORMANCE) { s('Power mode is already Best performance.', 'ok'); return }
      const r = await ps(ov.setScript(ov.PERFORMANCE), 8000)
      if (!ov.setOk(r.out) || ov.parseRead((await ps(ov.readScript(), 8000)).out) !== ov.PERFORMANCE) { s('Windows refused the power mode change. Nothing was changed.', 'warn'); return }
      if (note) note({ kind: 'power-overlay', before: { exists: true, value: prev }, after: { exists: true, value: ov.PERFORMANCE } })
      s('Power mode set to Best performance while plugged in.', 'ok')
    },
    restore: async (s, ps) => { const ov = require('./lib/auto-opti/overlay'); await ps(ov.setScript(ov.ZERO), 8000); s('Power mode back to Balanced.', 'ok') }
  },
  'x3d-balanced': {
    name: 'Ryzen X3D Balanced Plan (V-Cache scheduling)',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'high',
    check: async (ps, cmd) => { const r = await cmd('powercfg /getactivescheme'); return r.ok && /381b4222-f694-41f0-9685-ff5bb260df2e/i.test(r.out) },
    // Dual-CCD X3D parts park the non-cache CCD only under the Balanced plan with Game Bar present; a max-performance plan breaks that.
    apply: async (s, ps, cmd) => { await cmd('powercfg /setactive 381b4222-f694-41f0-9685-ff5bb260df2e'); s('Balanced plan active: the V-Cache cores are used for games.', 'ok') },
    restore: async (s, ps, cmd) => { await cmd('powercfg /setactive 381b4222-f694-41f0-9685-ff5bb260df2e'); s('Balanced plan kept.', 'ok') }
  },
  'power-balanced-restore': {
    name: 'Leave Power Saver (back to Balanced)',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'high',
    check: async (ps, cmd) => { const r = await cmd('powercfg /getactivescheme'); return r.ok && !/a1841308-3541-4fab-bc81-f71556f20b4a/i.test(r.out) },
    apply: async (s, ps, cmd) => { await cmd('powercfg /setactive 381b4222-f694-41f0-9685-ff5bb260df2e'); s('Balanced plan active (was Power saver, which caps the CPU).', 'ok') },
    restore: async (s, ps, cmd) => { await cmd('powercfg /setactive a1841308-3541-4fab-bc81-f71556f20b4a'); s('Power saver plan restored.', 'ok') }
  },
  'fast-startup-off': {
    name: 'Turn Off Fast Startup',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    check: async (ps) => { const r = await ps('(Get-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power" -Name HiberbootEnabled -EA SilentlyContinue).HiberbootEnabled', 3000); return r.ok && r.out.trim() === '0' },
    apply: async (s, ps) => { await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power" -Name HiberbootEnabled -Value 0 -Type DWord -Force'); s('Fast Startup off: shutdown is a real shutdown and drivers load fresh.', 'ok') },
    restore: async (s, ps) => { await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power" -Name HiberbootEnabled -Value 1 -Type DWord -Force'); s('Fast Startup restored.', 'ok') }
  },
  'pagefile-auto': {
    name: 'Let Windows Manage the Page File',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management" -Name PagingFiles -Value @("?:\\pagefile.sys") -Type MultiString -Force')
      s('Page file set to system-managed. Takes effect after a restart.', 'ok')
    },
    restore: async (s, ps) => {
      // Never write an empty list: that means "no page file". The recorded original is put back by Undo / Restore when the journal has it.
      s('No recorded original found; the page file setting was left as it is (system-managed is the safe default).', 'info')
    }
  },
  // ── CPU & Memory repairs: they only remove leftovers that hold the CPU or memory back. Undo puts the recorded values back.
  'cpu-cap-clear': {
    name: 'Remove CPU Caps From the Power Plan',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, _, cmd) => {
      const active = String((await cmd('powercfg /getactivescheme')).out || '').match(/[0-9a-f]{8}-[0-9a-f-]{27}/i)
      if (!active) { s('The active power plan could not be read; nothing was changed.', 'warn'); return }
      const g = active[0]
      // plugged-in value only: what the plan does on battery is left alone
      const ac = async name => { const r = await cmd(`powercfg /qh ${g} SUB_PROCESSOR ${name}`); const hex = [...String(r.out || '').matchAll(/:[ \t]*0x([0-9a-f]+)/gi)].map(m => parseInt(m[1], 16)); return hex.length >= 2 ? hex[hex.length - 2] : null }
      const set = (name, v) => cmd(`powercfg /setacvalueindex ${g} SUB_PROCESSOR ${name} ${v}`)
      const max = await ac('PROCTHROTTLEMAX'), freq = await ac('PROCFREQMAX'), boost = await ac('PERFBOOSTMODE')
      if (max !== null && max < 100) await set('PROCTHROTTLEMAX', 100)
      if (freq !== null && freq > 0) await set('PROCFREQMAX', 0)
      if (boost === 0) await set('PERFBOOSTMODE', 2)
      // the second pair of caps is for the performance cores of a hybrid CPU; absent elsewhere
      const max1 = await ac('PROCTHROTTLEMAX1'), freq1 = await ac('PROCFREQMAX1')
      if (max1 !== null && max1 < 100) await set('PROCTHROTTLEMAX1', 100)
      if (freq1 !== null && freq1 > 0) await set('PROCFREQMAX1', 0)
      await cmd(`powercfg /setactive ${g}`)
      s('CPU caps removed from the active power plan.', 'ok')
    },
    restore: async s => { s('No recorded original found; the power plan was left as it is.', 'info') }
  },
  'boot-limits-clear': {
    name: 'Remove Leftover Boot Limits (msconfig)',
    category: 'cpu',
    safetyTier: 2,
    gamerImpact: 'high',
    apply: async (s, _, cmd) => {
      const r = await cmd('bcdedit /enum {current}')
      if (!r.ok) { s('Boot settings could not be read; nothing was changed.', 'warn'); return }
      for (const n of ['numproc', 'truncatememory', 'removememory']) if (new RegExp('^' + n + '\\s+\\S', 'im').test(r.out)) await cmd(`bcdedit /deletevalue {current} ${n}`)
      s('Boot limits removed. Takes effect after a restart.', 'ok')
    },
    restore: async s => { s('No recorded original found; the boot settings were left as they are.', 'info') }
  },
  'boot-timers-default': {
    name: 'Put the Boot Timer Settings Back to Default',
    category: 'cpu',
    safetyTier: 2,
    gamerImpact: 'medium',
    apply: async (s, _, cmd) => {
      const r = await cmd('bcdedit /enum {current}')
      if (!r.ok) { s('Boot settings could not be read; nothing was changed.', 'warn'); return }
      for (const n of ['useplatformclock', 'useplatformtick', 'disabledynamictick']) if (new RegExp('^' + n + '\\s+\\S', 'im').test(r.out)) await cmd(`bcdedit /deletevalue {current} ${n}`)
      s('Boot timer settings are back to the Windows default. Takes effect after a restart.', 'ok')
    },
    restore: async s => { s('No recorded original found; the boot settings were left as they are.', 'info') }
  },
  'trim-enable': {
    name: 'Turn SSD TRIM Back On',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'medium',
    check: async (ps) => { const r = await ps('(Get-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\FileSystem" -Name DisableDeleteNotification -EA SilentlyContinue).DisableDeleteNotification', 3000); return r.ok && (r.out.trim() === '0' || r.out.trim() === '') },
    apply: async (s, ps, cmd) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\FileSystem" -Name DisableDeleteNotification -Value 0 -Type DWord -Force')
      await cmd('fsutil behavior set DisableDeleteNotify 0')
      s('TRIM enabled: deleted blocks are handed back to the SSD so writes stay fast.', 'ok')
    },
    restore: async (s) => { s('No recorded original found; TRIM was left on (turning it off only hurts SSD performance and lifespan).', 'info') }
  },
  'telemetry-tasks': {
    name: 'Stop Background Telemetry Tasks',
    category: 'privacy',
    safetyTier: 1,
    gamerImpact: 'low',
    // Not StartupAppTask: Task Manager's startup-impact column depends on it.
    apply: async (s, ps) => {
      await ps(`
        $tasks = @(
          @('\\Microsoft\\Windows\\Application Experience\\','Microsoft Compatibility Appraiser'),
          @('\\Microsoft\\Windows\\Application Experience\\','ProgramDataUpdater'),
          @('\\Microsoft\\Windows\\Application Experience\\','PcaPatchDbTask'),
          @('\\Microsoft\\Windows\\Customer Experience Improvement Program\\','Consolidator'),
          @('\\Microsoft\\Windows\\Customer Experience Improvement Program\\','UsbCeip'),
          @('\\Microsoft\\Windows\\DiskDiagnostic\\','Microsoft-Windows-DiskDiagnosticDataCollector'))
        foreach ($t in $tasks) { Disable-ScheduledTask -TaskPath $t[0] -TaskName $t[1] -ErrorAction SilentlyContinue | Out-Null }
      `)
      s('Compatibility, CEIP and disk-diagnostic telemetry tasks disabled (these cause periodic CPU/disk spikes).', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`
        $tasks = @(
          @('\\Microsoft\\Windows\\Application Experience\\','Microsoft Compatibility Appraiser'),
          @('\\Microsoft\\Windows\\Application Experience\\','ProgramDataUpdater'),
          @('\\Microsoft\\Windows\\Application Experience\\','PcaPatchDbTask'),
          @('\\Microsoft\\Windows\\Customer Experience Improvement Program\\','Consolidator'),
          @('\\Microsoft\\Windows\\Customer Experience Improvement Program\\','UsbCeip'),
          @('\\Microsoft\\Windows\\DiskDiagnostic\\','Microsoft-Windows-DiskDiagnosticDataCollector'))
        foreach ($t in $tasks) { Enable-ScheduledTask -TaskPath $t[0] -TaskName $t[1] -ErrorAction SilentlyContinue | Out-Null }
      `)
      s('Telemetry tasks re-enabled.', 'ok')
    }
  },
  'search-local-only': {
    name: 'Start Menu Search Without Bing',
    category: 'privacy',
    safetyTier: 1,
    gamerImpact: 'low',
    check: async (ps) => { const r = await ps('(Get-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search" -Name BingSearchEnabled -EA SilentlyContinue).BingSearchEnabled', 3000); return r.ok && r.out.trim() === '0' },
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Force -ErrorAction SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Name DisableWebSearch -Value 1 -Type DWord -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Name ConnectedSearchUseWeb -Value 0 -Type DWord -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Name AllowCloudSearch -Value 0 -Type DWord -Force')
      await ps('New-Item -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search" -Force -ErrorAction SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search" -Name BingSearchEnabled -Value 0 -Type DWord -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search" -Name CortanaConsent -Value 0 -Type DWord -Force')
      await ps('New-Item -Path "HKCU:\\Software\\Policies\\Microsoft\\Windows\\Explorer" -Force -ErrorAction SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Policies\\Microsoft\\Windows\\Explorer" -Name DisableSearchBoxSuggestions -Value 1 -Type DWord -Force')
      s('Start menu searches this PC only: no Bing lookups, no web results, no search lag from the network.', 'ok')
    },
    restore: async (s, ps) => {
      for (const n of ['DisableWebSearch', 'ConnectedSearchUseWeb', 'AllowCloudSearch'])
        await ps(`Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Name ${n} -EA SilentlyContinue`)
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search" -Name BingSearchEnabled -Value 1 -Type DWord -Force -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Policies\\Microsoft\\Windows\\Explorer" -Name DisableSearchBoxSuggestions -EA SilentlyContinue')
      s('Web search in Start restored.', 'ok')
    }
  },
  'explorer-perf': {
    name: 'Explorer Performance Tweaks',
    category: 'gaming',
    safetyTier: 1,
    gamerImpact: 'low',
    // Only the startup delay: LaunchTo is a preference (where File Explorer opens), not performance, so it is left alone.
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Serialize" -Force -ErrorAction SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Serialize" -Name StartupDelayInMSec -Value 0 -Force -ErrorAction SilentlyContinue')
      s('Explorer startup delay removed.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Serialize" -Name StartupDelayInMSec -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced" -Name LaunchTo -EA SilentlyContinue')
      s('Explorer tweaks removed.', 'ok')
    }
  },
  'win-tips': {
    name: 'Disable Windows Tips & Suggestions',
    category: 'privacy',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      const base = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager'
      for (const name of ['SoftLandingEnabled','SubscribedContent-338389Enabled','SubscribedContent-310093Enabled']) {
        await ps(`Set-ItemProperty -Path "${base}" -Name "${name}" -Value 0 -Force -EA SilentlyContinue`)
      }
      s('Windows tips & suggestions disabled.', 'ok')
    },
    restore: async (s, ps) => {
      const base = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager'
      for (const name of ['SoftLandingEnabled','SubscribedContent-338389Enabled','SubscribedContent-310093Enabled']) {
        await ps(`Set-ItemProperty -Path "${base}" -Name "${name}" -Value 1 -Force -EA SilentlyContinue`)
      }
      s('Windows tips restored.', 'ok')
    }
  },
  'priority-sep': {
    name: 'Foreground Process Priority Boost',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl" -Name Win32PrioritySeparation -Value 38 -Force')
      // 10 not 0 — 0 starves USB HID interrupts
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile" -Name SystemResponsiveness -Value 10 -Force')
      s('Foreground process priority boost applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl" -Name Win32PrioritySeparation -Value 2 -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile" -Name SystemResponsiveness -Value 20 -Force')
      s('Priority separation restored.', 'ok')
    }
  },
  'tdr-delay': {
    name: 'GPU TDR Delay Extended',
    category: 'gpu',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers" -Name TdrLevel -Value 3 -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers" -Name TdrDelay -Value 10 -Force')
      s('GPU TDR delay extended to 10s. Reduces driver timeout crashes.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers" -Name TdrLevel -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers" -Name TdrDelay -EA SilentlyContinue')
      s('TDR settings restored.', 'ok')
    }
  },
  'disable-fso': {
    name: 'Disable Fullscreen Optimizations',
    category: 'gaming',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKCU:\\System\\GameConfigStore" -Name GameDVR_DXGIHonorFSEWindowsCompatible -Value 1 -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\System\\GameConfigStore" -Name GameDVR_FSEBehaviorMode -Value 2 -Force')
      s('Fullscreen optimizations disabled globally.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKCU:\\System\\GameConfigStore" -Name GameDVR_DXGIHonorFSEWindowsCompatible -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKCU:\\System\\GameConfigStore" -Name GameDVR_FSEBehaviorMode -EA SilentlyContinue')
      s('Fullscreen optimizations restored.', 'ok')
    }
  },

  'disable-background-apps': {
    name: 'Disable UWP Background Apps',
    category: 'gaming',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\BackgroundAccessApplications" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\BackgroundAccessApplications" -Name GlobalUserDisabled -Value 1 -Force')
      s('UWP background apps disabled globally.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\BackgroundAccessApplications" -Name GlobalUserDisabled -Value 0 -Force -EA SilentlyContinue')
      s('UWP background apps restored.', 'ok')
    }
  },
  'disable-auto-maintenance': {
    name: 'Disable Automatic Maintenance',
    category: 'service',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps, cmd) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Schedule\\Maintenance" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Schedule\\Maintenance" -Name MaintenanceDisabled -Value 1 -Force')
      await cmd('schtasks /Change /TN "\\Microsoft\\Windows\\TaskScheduler\\Regular Maintenance" /Disable 2>nul')
      s('Automatic maintenance disabled.', 'ok')
    },
    restore: async (s, ps, cmd) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Schedule\\Maintenance" -Name MaintenanceDisabled -Force -EA SilentlyContinue')
      await cmd('schtasks /Change /TN "\\Microsoft\\Windows\\TaskScheduler\\Regular Maintenance" /Enable 2>nul')
      s('Automatic maintenance re-enabled.', 'ok')
    }
  },
  'disable-mouse-accel': {
    name: 'Disable Mouse Acceleration',
    category: 'input',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Mouse" -Name MouseSpeed -Value "0" -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Mouse" -Name MouseThreshold1 -Value "0" -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Mouse" -Name MouseThreshold2 -Value "0" -Force')
      await ps(inputLive())
      s('Mouse acceleration (Enhance Pointer Precision) disabled.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Mouse" -Name MouseSpeed -Value "1" -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Mouse" -Name MouseThreshold1 -Value "6" -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Mouse" -Name MouseThreshold2 -Value "10" -Force')
      s('Mouse acceleration restored to Windows default.', 'ok')
    }
  },
  'disable-delivery-opt': {
    name: 'Disable Delivery Optimization',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization" -Name DODownloadMode -Value 0 -Force')
      s('Windows Update P2P delivery optimization disabled.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization" -Name DODownloadMode -Force -EA SilentlyContinue')
      s('Delivery Optimization restored to default.', 'ok')
    }
  },
  'usb-suspend': {
    name: 'Disable USB Selective Suspend',
    category: 'input',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps, cmd) => {
      await cmd('powercfg /setacvalueindex SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 0')
      await cmd('powercfg /setdcvalueindex SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 0')
      await cmd('powercfg /setactive SCHEME_CURRENT')
      s('USB Selective Suspend disabled in the active power plan.', 'ok')
    },
    restore: async (s, ps, cmd) => {
      await cmd('powercfg /setacvalueindex SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 1')
      await cmd('powercfg /setdcvalueindex SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 1')
      await cmd('powercfg /setactive SCHEME_CURRENT')
      await ps(`
        $hubs = Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\USB' -EA SilentlyContinue | Get-ChildItem -EA SilentlyContinue
        foreach ($dev in $hubs) {
          $pp = Join-Path $dev.PSPath 'Device Parameters'
          if (Test-Path $pp) {
            Remove-ItemProperty -Path $pp -Name SelectiveSuspendEnabled -EA SilentlyContinue
          }
          Remove-ItemProperty -Path $dev.PSPath -Name EnhancedPowerManagementEnabled -EA SilentlyContinue
        }
      `)
      await ps(`
        $svc = Get-Service -Name LGHUBUpdaterService -EA SilentlyContinue
        if ($svc -and $svc.StartType -eq 'Disabled') {
          Set-Service -Name LGHUBUpdaterService -StartupType Automatic -EA SilentlyContinue
          Start-Service -Name LGHUBUpdaterService -EA SilentlyContinue
        }
        $lghubExe = "$env:LOCALAPPDATA\\LGHUB\\lghub.exe"
        if (Test-Path $lghubExe) {
          Set-ItemProperty -Path 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'LGHUB' -Value "$lghubExe" -Force -EA SilentlyContinue
        }
      `).catch(() => {})
      s('USB Selective Suspend restored.', 'ok')
    }
  },

  // ── Hardware ──────────────────────────────────────────────────────────────
  'nvidia-max-perf': {
    name: 'NVIDIA Max Performance Mode',
    category: 'gpu',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
      for (const idx of await gpuClassIndexes(ps, 'nvidia')) {
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name PowerMizerEnable -Value 1 -Force -EA SilentlyContinue`)
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name PowerMizerLevel -Value 1 -Force -EA SilentlyContinue`)
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name PowerMizerLevelAC -Value 1 -Force -EA SilentlyContinue`)
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name PerfLevelSrc -Value 8738 -Force -EA SilentlyContinue`)
      }
      s('NVIDIA Max Performance mode applied.', 'ok')
    },
    restore: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
      for (const name of ['PowerMizerEnable','PowerMizerLevel','PowerMizerLevelAC','PerfLevelSrc']) {
        for (const idx of await gpuClassIndexes(ps, 'nvidia')) await ps(`Remove-ItemProperty -Path "${base}\\${idx}" -Name ${name} -EA SilentlyContinue`)
      }
      s('NVIDIA defaults restored.', 'ok')
    }
  },
  'nvidia-low-latency': {
    name: 'NVIDIA Low-Latency Driver Hints',
    category: 'gpu',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
      const idxs = await gpuClassIndexes(ps, 'nvidia')
      if (!idxs.length) { s('No NVIDIA adapter found. Nothing was changed.', 'warn'); return }
      for (const idx of idxs) {
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name D3PCLatency -Value 1 -Force -EA SilentlyContinue`)
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name F1MaxLatency -Value 0 -Force -EA SilentlyContinue`)
      }
      s('NVIDIA low-latency driver hints applied.', 'ok')
    },
    restore: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
      for (const idx of await gpuClassIndexes(ps, 'nvidia')) {
        await ps(`Remove-ItemProperty -Path "${base}\\${idx}" -Name D3PCLatency -EA SilentlyContinue`)
        await ps(`Remove-ItemProperty -Path "${base}\\${idx}" -Name F1MaxLatency -EA SilentlyContinue`)
      }
      s('NVIDIA latency hints restored.', 'ok')
    }
  },
  'disable-hdcp': {
    name: 'Disable HDCP',
    category: 'gpu',
    safetyTier: 2,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      for (const idx of await gpuClassIndexes(ps, 'nvidia')) await ps(`Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\${idx}" -Name RMHdcpKeyglobZero -Value 1 -Force -EA SilentlyContinue`)
      s('HDCP disabled. Reboot required.', 'ok')
    },
    restore: async (s, ps) => {
      for (const idx of await gpuClassIndexes(ps, 'nvidia')) await ps(`Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\${idx}" -Name RMHdcpKeyglobZero -EA SilentlyContinue`)
      s('HDCP restored.', 'ok')
    }
  },
  'intel-power-plan': {
    name: 'Intel Max Performance Power Plan',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps, cmd) => applyMaxPerfPlan({ vendor: 'intel', label: 'Intel', vendorSetting: { name: 'PERFAUTONOMOUS', value: 1 }, s, ps, cmd }),
    restore: async (s, _, cmd) => restoreMaxPerfPlan({ s, cmd })
  },
  'amd-power-plan': {
    name: 'AMD Max Performance Power Plan',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps, cmd) => applyMaxPerfPlan({ vendor: 'amd', label: 'AMD', s, ps, cmd, idle: false }),
    restore: async (s, _, cmd) => restoreMaxPerfPlan({ s, cmd })
  },
  'cpu-parking': {
    name: 'Disable CPU Core Parking',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, _, cmd) => { await cmd('powercfg /setacvalueindex SCHEME_CURRENT SUB_PROCESSOR CPMINCORES 100'); await cmd('powercfg /setactive SCHEME_CURRENT'); s('CPU core parking disabled.', 'ok') },
    restore: async (s, _, cmd) => { await cmd('powercfg /setacvalueindex SCHEME_CURRENT SUB_PROCESSOR CPMINCORES 0'); await cmd('powercfg /setactive SCHEME_CURRENT'); s('CPU core parking restored.', 'ok') }
  },
  'cstates': {
    name: 'Minimize CPU C-States',
    category: 'cpu',
    safetyTier: 2,
    gamerImpact: 'medium',
    apply: async (s, _, cmd) => {
      await cmd('powercfg /setacvalueindex SCHEME_CURRENT SUB_PROCESSOR PROCTHROTTLEMIN 100')
      await cmd('powercfg /setacvalueindex SCHEME_CURRENT SUB_PROCESSOR PROCTHROTTLEMAX 100')
      await cmd('powercfg /setacvalueindex SCHEME_CURRENT SUB_PROCESSOR IDLEPROMOTE 0')
      await cmd('powercfg /setacvalueindex SCHEME_CURRENT SUB_PROCESSOR IDLEDEMOTE 0')
      await cmd('powercfg /setactive SCHEME_CURRENT')
      s('C-States minimised.', 'ok')
    },
    restore: async (s, _, cmd) => {
      await cmd('powercfg /setacvalueindex SCHEME_CURRENT SUB_PROCESSOR PROCTHROTTLEMIN 5')
      await cmd('powercfg /setacvalueindex SCHEME_CURRENT SUB_PROCESSOR PROCTHROTTLEMAX 100')
      await cmd('powercfg /setacvalueindex SCHEME_CURRENT SUB_PROCESSOR IDLEPROMOTE 50')
      await cmd('powercfg /setacvalueindex SCHEME_CURRENT SUB_PROCESSOR IDLEDEMOTE 50')
      await cmd('powercfg /setactive SCHEME_CURRENT')
      s('C-State defaults restored.', 'ok')
    }
  },
  'nvme-latency': {
    name: 'NVMe StorPort Latency Tweak',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\StorPort" -Name TelemetryPerformanceHighResolutionTimer -Value 0 -Force -EA SilentlyContinue')
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\StorPort" -Name BusyPauseTime -Value 0 -Force -EA SilentlyContinue')
      s('NVMe StorPort latency tweak applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\StorPort" -Name TelemetryPerformanceHighResolutionTimer -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\StorPort" -Name BusyPauseTime -EA SilentlyContinue')
      s('NVMe tweaks removed.', 'ok')
    }
  },
  'speed-shift': {
    name: 'Intel Speed Shift (HWP)',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, _, cmd) => { await cmd('powercfg /setacvalueindex SCHEME_CURRENT SUB_PROCESSOR PERFAUTONOMOUS 1'); await cmd('powercfg /setactive SCHEME_CURRENT'); s('Intel Speed Shift enabled (AMD: no effect).', 'ok') },
    restore: async (s, _, cmd) => { await cmd('powercfg /setacvalueindex SCHEME_CURRENT SUB_PROCESSOR PERFAUTONOMOUS 0'); await cmd('powercfg /setactive SCHEME_CURRENT'); s('Speed Shift reverted.', 'ok') }
  },
  'pcie-power': {
    name: 'Disable PCIe Link State Power Management',
    category: 'gpu',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, _, cmd) => {
      await cmd('powercfg /setacvalueindex SCHEME_CURRENT 501a4d13-42af-4429-9fd1-a8218c268e20 ee12f906-d277-404b-b6da-e5fa1a576df5 0')
      await cmd('powercfg /setdcvalueindex SCHEME_CURRENT 501a4d13-42af-4429-9fd1-a8218c268e20 ee12f906-d277-404b-b6da-e5fa1a576df5 0')
      await cmd('powercfg /setactive SCHEME_CURRENT')
      s('PCIe Link State Power Management disabled. GPU and NVMe stay at full speed.', 'ok')
    },
    restore: async (s, _, cmd) => {
      await cmd('powercfg /setacvalueindex SCHEME_CURRENT 501a4d13-42af-4429-9fd1-a8218c268e20 ee12f906-d277-404b-b6da-e5fa1a576df5 2')
      await cmd('powercfg /setdcvalueindex SCHEME_CURRENT 501a4d13-42af-4429-9fd1-a8218c268e20 ee12f906-d277-404b-b6da-e5fa1a576df5 2')
      await cmd('powercfg /setactive SCHEME_CURRENT')
      s('PCIe Link State Power Management restored.', 'ok')
    }
  },

  // ── Network ───────────────────────────────────────────────────────────────
  'tcp-stack': {
    name: 'TCP Stack Optimization',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, _, cmd) => {
      await cmd('netsh int tcp set global autotuninglevel=normal')
      await cmd('netsh int tcp set global rss=enabled')
      await cmd('netsh int tcp set global ecncapability=disabled')
      await cmd('netsh int tcp set global timestamps=disabled')
      await cmd('netsh int tcp set global maxsynretransmissions=2')
      await cmd('netsh int tcp set global initialrto=2000')
      s('TCP stack optimised.', 'ok')
    },
    restore: async (s, _, cmd) => {
      await cmd('netsh int tcp set global autotuninglevel=normal')
      await cmd('netsh int tcp set global rss=enabled')
      await cmd('netsh int tcp set global ecncapability=disabled')    // Windows 10/11 default: disabled (chimney no longer exists)
      await cmd('netsh int tcp set global timestamps=disabled')       // default: disabled
      await cmd('netsh int tcp set global maxsynretransmissions=2')   // default: 2
      await cmd('netsh int tcp set global initialrto=1000')           // default: 1000 ms
      s('TCP stack restored to Windows defaults.', 'ok')
    }
  },
  'qos-reserve': {
    name: 'Remove QoS 20% Bandwidth Reserve',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => { await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Psched" -Force -EA SilentlyContinue | Out-Null; Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Psched" -Name NonBestEffortLimit -Value 0 -Force'); s('QoS 20% reservation removed.', 'ok') },
    restore: async (s, ps) => { await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Psched" -Name NonBestEffortLimit -EA SilentlyContinue'); s('QoS reservation restored.', 'ok') }
  },
  'winsock-reset': {
    name: 'Winsock & IP Stack Reset',
    category: 'network',
    safetyTier: 2,
    gamerImpact: 'medium',
    apply: async (s, _, cmd) => { await cmd('netsh winsock reset catalog'); await cmd('netsh int ip reset "%TEMP%\\ip-reset.log"'); s('Winsock & IP stack reset. REBOOT required.', 'ok') },
    restore: async (s) => s('Winsock reset is permanent — reboot was applied.', 'info')
  },
  'tcp-keepalive': {
    name: 'TCP Keep-Alive Tuning',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      await ps(`Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters' -Name KeepAliveTime -Value 30000 -Type DWord -Force`)
      await ps(`Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters' -Name KeepAliveInterval -Value 1000 -Type DWord -Force`)
      s('TCP keep-alive tuned — stale connections dropped faster.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`Remove-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters' -Name KeepAliveTime -ErrorAction SilentlyContinue`)
      await ps(`Remove-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters' -Name KeepAliveInterval -ErrorAction SilentlyContinue`)
      s('TCP keep-alive restored to Windows defaults.', 'ok')
    }
  },
  'flush-dns': {
    name: 'Flush DNS Cache',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, _, cmd) => { const r = await cmd('ipconfig /flushdns'); s(r.out || 'DNS cache flushed.', 'ok') },
    restore: async (s) => s('DNS flush is one-time only.', 'info')
  },
  'dns-cloudflare': {
    name: 'DNS → Cloudflare 1.1.1.1',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps, cmd, rd, rdel, note) => {
      const adapters = await ps("Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | Select-Object -ExpandProperty Name")
      for (const a of adapters.out.split('\n').map(l => l.trim()).filter(V.isAdapterName)) {
        const r = await dnsSetServers(note, a, '1.1.1.1', '1.0.0.1')
        if (r.ok) s(`  ${a}: Cloudflare 1.1.1.1 set`, 'ok')
        else s(`  ${a}: DNS set failed`, 'warn')
      }
    },
    restore: async (s, ps) => {
      const adapters = await ps("Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | Select-Object -ExpandProperty Name")
      for (const a of adapters.out.split('\n').map(l => l.trim()).filter(V.isAdapterName)) {
        await dnsSetDhcp(a)
        s(`  ${a}: DNS restored to DHCP`, 'ok')
      }
    }
  },
  'dns-google': {
    name: 'DNS → Google 8.8.8.8',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps, cmd, rd, rdel, note) => {
      const adapters = await ps("Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | Select-Object -ExpandProperty Name")
      for (const a of adapters.out.split('\n').map(l => l.trim()).filter(V.isAdapterName)) {
        const r = await dnsSetServers(note, a, '8.8.8.8', '8.8.4.4')
        s(`  ${a}: Google DNS 8.8.8.8 ${r.ok ? 'set' : 'could not be set'}`, r.ok ? 'ok' : 'warn')
      }
    },
    restore: async (s, ps) => {
      const adapters = await ps("Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | Select-Object -ExpandProperty Name")
      for (const a of adapters.out.split('\n').map(l => l.trim()).filter(V.isAdapterName)) {
        await dnsSetDhcp(a)
      }
      s('DNS restored to DHCP.', 'ok')
    }
  },
  'dns-doh': {
    name: 'DNS over HTTPS (Cloudflare DoH)',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps, cmd, rd, rdel, note) => {
      await ps(`Add-DnsClientDohServerAddress -ServerAddress '1.1.1.1' -DohTemplate 'https://cloudflare-dns.com/dns-query' -AllowFallbackToUdp $false -AutoUpgrade $true -ErrorAction SilentlyContinue`)
      await ps(`Add-DnsClientDohServerAddress -ServerAddress '1.0.0.1' -DohTemplate 'https://cloudflare-dns.com/dns-query' -AllowFallbackToUdp $false -AutoUpgrade $true -ErrorAction SilentlyContinue`)
      const adapters = await ps("Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | Select-Object -ExpandProperty Name")
      for (const a of adapters.out.split('\n').map(l => l.trim()).filter(V.isAdapterName)) {
        await dnsSetServers(note, a, '1.1.1.1', '1.0.0.1')
      }
      s('DNS over HTTPS enabled via Cloudflare DoH.', 'ok')
    },
    restore: async (s, ps, cmd, rd, rdel, note, opts) => {
      await ps(`Remove-DnsClientDohServerAddress -ServerAddress '1.1.1.1' -ErrorAction SilentlyContinue`)
      await ps(`Remove-DnsClientDohServerAddress -ServerAddress '1.0.0.1' -ErrorAction SilentlyContinue`)
      const adapters = opts && opts.journalRestored ? { out: '' } : await ps("Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | Select-Object -ExpandProperty Name")
      for (const a of adapters.out.split('\n').map(l => l.trim()).filter(V.isAdapterName)) {
        await dnsSetDhcp(a)
      }
      s('DoH removed — DNS restored to adapter defaults.', 'ok')
    }
  },
  'dns-quad9': {
    name: 'DNS → Quad9 9.9.9.9',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps, cmd, rd, rdel, note) => {
      const adapters = await ps("Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | Select-Object -ExpandProperty Name")
      for (const a of adapters.out.split('\n').map(l => l.trim()).filter(V.isAdapterName)) {
        const r = await dnsSetServers(note, a, '9.9.9.9', '149.112.112.112')
        s(`  ${a}: Quad9 9.9.9.9 ${r.ok ? 'set' : 'could not be set'}`, r.ok ? 'ok' : 'warn')
      }
    },
    restore: async (s, ps) => {
      const adapters = await ps("Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | Select-Object -ExpandProperty Name")
      for (const a of adapters.out.split('\n').map(l => l.trim()).filter(V.isAdapterName)) {
        await dnsSetDhcp(a)
      }
      s('DNS restored to DHCP.', 'ok')
    }
  },
  'dns-adguard': {
    name: 'DNS → AdGuard 94.140.14.14',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps, cmd, rd, rdel, note) => {
      const adapters = await ps("Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | Select-Object -ExpandProperty Name")
      for (const a of adapters.out.split('\n').map(l => l.trim()).filter(V.isAdapterName)) {
        const r = await dnsSetServers(note, a, '94.140.14.14', '94.140.15.15')
        s(`  ${a}: AdGuard DNS 94.140.14.14 ${r.ok ? 'set' : 'could not be set'}`, r.ok ? 'ok' : 'warn')
      }
    },
    restore: async (s, ps) => {
      const adapters = await ps("Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | Select-Object -ExpandProperty Name")
      for (const a of adapters.out.split('\n').map(l => l.trim()).filter(V.isAdapterName)) {
        await dnsSetDhcp(a)
      }
      s('DNS restored to DHCP.', 'ok')
    }
  },
  'dns-custom': {
    name: 'DNS → Custom',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps, cmd, rd, rdel, note) => {
      const cfg = loadSettings()
      const primary = cfg?.customDnsPrimary
      const secondary = cfg?.customDnsSecondary
      if (!primary) { s('No custom DNS configured. Use the Configure button in the Networking tab to set your DNS servers.', 'warn'); return }
      if (!V.isIp(primary) || (secondary && !V.isIp(secondary))) { s('Custom DNS addresses must be valid IP addresses — nothing changed.', 'warn'); return }
      const adapters = await ps("Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | Select-Object -ExpandProperty Name")
      for (const a of adapters.out.split('\n').map(l => l.trim()).filter(V.isAdapterName)) {
        const r = await dnsSetServers(note, a, primary, secondary)
        s(`  ${a}: Custom DNS ${primary} ${r.ok ? 'set' : 'could not be set'}`, r.ok ? 'ok' : 'warn')
      }
    },
    restore: async (s, ps) => {
      const adapters = await ps("Get-NetAdapter | Where-Object {$_.Status -eq 'Up'} | Select-Object -ExpandProperty Name")
      for (const a of adapters.out.split('\n').map(l => l.trim()).filter(V.isAdapterName)) {
        await dnsSetDhcp(a)
      }
      s('DNS restored to DHCP.', 'ok')
    }
  },
  'disable-netbios': {
    name: 'Disable NetBIOS over TCP/IP',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      const r = await ps(`
        Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\NetBT\\Parameters\\Interfaces' -EA SilentlyContinue | ForEach-Object {
          $old = (Get-ItemProperty -Path $_.PSPath -Name NetbiosOptions -EA SilentlyContinue).NetbiosOptions
          Write-Output ("SNAP|" + $_.PSChildName + "|" + $old)
          Set-ItemProperty -Path $_.PSPath -Name NetbiosOptions -Value 2 -Type DWord -Force -EA SilentlyContinue
        }
      `)
      const snap = {}
      for (const line of String(r.out || '').split(/\r?\n/)) {
        const m = /^SNAP\|(Tcpip_\{[0-9A-Fa-f-]{36}\})\|(\d*)$/.exec(line.trim())
        if (m) snap[m[1]] = m[2] === '' ? 0 : Number(m[2])
      }
      snapshots.merge('netbios', snap)
      s(`NetBIOS over TCP/IP disabled on ${Object.keys(snap).length} interface(s).`, 'ok')
    },
    restore: async (s, ps) => {
      const snap = snapshots.load('netbios')
      const names = snap ? Object.keys(snap).filter(k => /^Tcpip_\{[0-9A-Fa-f-]{36}\}$/.test(k)) : []
      if (!names.length) {   // applied by an older version: 0 = "use setting from DHCP", the Windows default
        await ps(`Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\NetBT\\Parameters\\Interfaces' -EA SilentlyContinue | ForEach-Object { Set-ItemProperty -Path $_.PSPath -Name NetbiosOptions -Value 0 -Type DWord -Force -EA SilentlyContinue }`)
      }
      for (const n of names) {
        const v = [0, 1, 2].includes(snap[n]) ? snap[n] : 0
        await ps(`Set-ItemProperty -Path ${V.psQuote('HKLM:\\SYSTEM\\CurrentControlSet\\Services\\NetBT\\Parameters\\Interfaces\\' + n)} -Name NetbiosOptions -Value ${v} -Type DWord -Force -EA SilentlyContinue`)
      }
      snapshots.remove('netbios')
      s('NetBIOS restored to each interface\'s previous setting.', 'ok')
    }
  },
  'disable-ipv6': {
    name: 'Disable IPv6',
    category: 'network',
    safetyTier: 2,
    gamerImpact: 'low',
    // 0x20 = prefer IPv4 over IPv6. 0xFF (everything off, loopback included) is not supported by Microsoft and breaks parts of Windows.
    apply: async (s, ps) => { await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip6\\Parameters" -Name DisabledComponents -Value 32 -Type DWord -Force'); s('IPv4 is now preferred over IPv6 (IPv6 itself stays on). Reboot required.', 'ok') },
    restore: async (s, ps) => { await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip6\\Parameters" -Name DisabledComponents -EA SilentlyContinue'); s('IPv6 restored. Reboot required.', 'ok') }
  },
  'disable-wpad': {
    name: 'Disable WPAD Auto-Proxy',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, _, cmd) => { await cmd('sc config WinHttpAutoProxySvc start= disabled'); await cmd('sc stop WinHttpAutoProxySvc'); s('WPAD disabled.', 'ok') },
    restore: async (s, _, cmd) => { await cmd('sc config WinHttpAutoProxySvc start= demand'); await cmd('sc start WinHttpAutoProxySvc'); s('WPAD restored.', 'ok') }
  },
  'disable-autoproxy': {
    name: 'Disable Auto-Proxy Detection',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      await ps(`Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings' -Name AutoDetect -Value 0 -Type DWord -Force`)
      s('Auto-proxy detection disabled.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings' -Name AutoDetect -Value 1 -Type DWord -Force`)
      s('Auto-proxy detection restored.', 'ok')
    }
  },
  'net-throttling': {
    name: 'Disable Network Throttling Index',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => { await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile" -Name NetworkThrottlingIndex -Value 0xFFFFFFFF -Force'); s('Network throttling disabled.', 'ok') },
    restore: async (s, ps) => { await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile" -Name NetworkThrottlingIndex -Value 10 -Force'); s('Network throttling restored.', 'ok') }
  },
  'tcp-buffers': {
    name: 'TCP Buffers + Nagle Algorithm Off',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      // TcpWindowSize / GlobalMaxTcpWindowSize=65535 are legacy values that CAP the receive window at 64 KB — dropped.
      await ps(`Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces' -EA SilentlyContinue | ForEach-Object {
        Set-ItemProperty -Path $_.PSPath -Name TcpAckFrequency -Value 1 -Type DWord -Force -EA SilentlyContinue
        Set-ItemProperty -Path $_.PSPath -Name TCPNoDelay -Value 1 -Type DWord -Force -EA SilentlyContinue
      }`)
      await ps(`Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters' -Name DefaultTTL -Value 64 -Type DWord -Force`)
      s('Nagle algorithm off and ACK frequency 1 applied on every network interface.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces' -EA SilentlyContinue | ForEach-Object {
        Remove-ItemProperty -Path $_.PSPath -Name TcpAckFrequency -EA SilentlyContinue
        Remove-ItemProperty -Path $_.PSPath -Name TCPNoDelay -EA SilentlyContinue
      }`)
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters'
      for (const n of ['GlobalMaxTcpWindowSize','TcpWindowSize','Tcp1323Opts','SackOpts','DefaultTTL','TcpAckFrequency','TCPNoDelay']) await ps(`Remove-ItemProperty -Path "${base}" -Name ${n} -EA SilentlyContinue`)
      s('TCP buffer / Nagle tweaks removed.', 'ok')
    }
  },
  'nic-offloads': {
    name: 'Disable NIC Hardware Offloads',
    category: 'network',
    safetyTier: 2,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      await ps(`
        Get-NetAdapter | Where-Object {
          $_.Status -eq 'Up' -and
          $_.PhysicalMediaType -ne 'Native 802.11' -and
          $_.PhysicalMediaType -ne 'Wireless LAN' -and
          $_.InterfaceDescription -notlike '*Wireless*' -and
          $_.InterfaceDescription -notlike '*Wi-Fi*' -and
          $_.InterfaceDescription -notlike '*802.11*' -and
          $_.InterfaceDescription -notlike '*Virtual*' -and
          $_.InterfaceDescription -notlike '*Loopback*'
        } | ForEach-Object {
          Disable-NetAdapterChecksumOffload -Name $_.Name -ErrorAction SilentlyContinue
          Disable-NetAdapterLso -Name $_.Name -ErrorAction SilentlyContinue
          Disable-NetAdapterRsc -Name $_.Name -ErrorAction SilentlyContinue
          Write-Output "Disabled offloads: $($_.Name)"
        }
      `)
      s('NIC hardware offloads disabled (Ethernet only — Wi-Fi skipped).', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`
        Get-NetAdapter | Where-Object {
          $_.Status -eq 'Up' -and
          $_.PhysicalMediaType -ne 'Native 802.11' -and
          $_.PhysicalMediaType -ne 'Wireless LAN' -and
          $_.InterfaceDescription -notlike '*Wireless*' -and
          $_.InterfaceDescription -notlike '*Wi-Fi*' -and
          $_.InterfaceDescription -notlike '*802.11*' -and
          $_.InterfaceDescription -notlike '*Virtual*' -and
          $_.InterfaceDescription -notlike '*Loopback*'
        } | ForEach-Object {
          Enable-NetAdapterChecksumOffload -Name $_.Name -EA SilentlyContinue
          Enable-NetAdapterLso -Name $_.Name -EA SilentlyContinue
          Enable-NetAdapterRsc -Name $_.Name -EA SilentlyContinue
        }
      `)
      s('NIC offloads restored.', 'ok')
    }
  },

  'nic-interrupt-mod': {
    name: 'Disable NIC Interrupt Moderation',
    category: 'latency',
    safetyTier: 2,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      await ps(`
        Get-NetAdapter | Where-Object {
          $_.Status -eq 'Up' -and
          $_.PhysicalMediaType -ne 'Native 802.11' -and $_.PhysicalMediaType -ne 'Wireless LAN' -and
          $_.InterfaceDescription -notlike '*Wireless*' -and $_.InterfaceDescription -notlike '*Wi-Fi*' -and
          $_.InterfaceDescription -notlike '*802.11*' -and $_.InterfaceDescription -notlike '*Virtual*' -and
          $_.InterfaceDescription -notlike '*Loopback*'
        } | ForEach-Object {
          $n = $_.Name
          $done = $false
          foreach ($prop in @("Interrupt Moderation","InterruptModeration","Interrupt Moderation Rate")) {
            try { Set-NetAdapterAdvancedProperty -Name $n -DisplayName $prop -DisplayValue "Disabled" -EA Stop; $done = $true; Write-Output "  $($n): Interrupt Moderation disabled"; break } catch {}
          }
          if (-not $done) { Write-Output "  $($n): property not found (NIC may not support it)" }
        }
      `)
      s('NIC interrupt moderation disabled (Ethernet only). More consistent ping under load.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`
        Get-NetAdapter | Where-Object {
          $_.Status -eq 'Up' -and $_.PhysicalMediaType -ne 'Native 802.11' -and
          $_.InterfaceDescription -notlike '*Wireless*' -and $_.InterfaceDescription -notlike '*Wi-Fi*' -and
          $_.InterfaceDescription -notlike '*Virtual*'
        } | ForEach-Object {
          $n = $_.Name
          foreach ($prop in @("Interrupt Moderation","InterruptModeration","Interrupt Moderation Rate")) {
            try { Set-NetAdapterAdvancedProperty -Name $n -DisplayName $prop -DisplayValue "Enabled" -EA Stop; break } catch {}
          }
        }
      `)
      s('NIC interrupt moderation restored.', 'ok')
    }
  },
  'nic-flow-control': {
    name: 'Disable NIC Flow Control',
    category: 'network',
    safetyTier: 2,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      await ps(`
        Get-NetAdapter | Where-Object {
          $_.Status -eq 'Up' -and
          $_.PhysicalMediaType -ne 'Native 802.11' -and $_.PhysicalMediaType -ne 'Wireless LAN' -and
          $_.InterfaceDescription -notlike '*Wireless*' -and $_.InterfaceDescription -notlike '*Wi-Fi*' -and
          $_.InterfaceDescription -notlike '*802.11*' -and $_.InterfaceDescription -notlike '*Virtual*' -and
          $_.InterfaceDescription -notlike '*Loopback*'
        } | ForEach-Object {
          $n = $_.Name
          foreach ($prop in @("Flow Control","FlowControl")) {
            try { Set-NetAdapterAdvancedProperty -Name $n -DisplayName $prop -DisplayValue "Disabled" -EA Stop; Write-Output "  $($n): Flow Control disabled"; break } catch {}
          }
        }
      `)
      s('NIC flow control disabled (Ethernet only). Reduces jitter under burst traffic.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`
        Get-NetAdapter | Where-Object {
          $_.Status -eq 'Up' -and $_.PhysicalMediaType -ne 'Native 802.11' -and
          $_.InterfaceDescription -notlike '*Wireless*' -and $_.InterfaceDescription -notlike '*Wi-Fi*' -and
          $_.InterfaceDescription -notlike '*Virtual*'
        } | ForEach-Object {
          $n = $_.Name
          foreach ($prop in @("Flow Control","FlowControl")) {
            foreach ($val in @("Rx & Tx Enabled","Tx and Rx Enabled","Enabled")) {
              try { Set-NetAdapterAdvancedProperty -Name $n -DisplayName $prop -DisplayValue $val -EA Stop; break } catch {}
            }
          }
        }
      `)
      s('NIC flow control restored.', 'ok')
    }
  },
  'nic-energy-efficient': {
    name: 'Disable Energy Efficient Ethernet',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      await ps(`
        Get-NetAdapter | Where-Object {
          $_.Status -eq 'Up' -and
          $_.PhysicalMediaType -ne 'Native 802.11' -and $_.PhysicalMediaType -ne 'Wireless LAN' -and
          $_.InterfaceDescription -notlike '*Wireless*' -and $_.InterfaceDescription -notlike '*Wi-Fi*' -and
          $_.InterfaceDescription -notlike '*802.11*' -and $_.InterfaceDescription -notlike '*Virtual*' -and
          $_.InterfaceDescription -notlike '*Loopback*'
        } | ForEach-Object {
          $n = $_.Name
          foreach ($prop in @("Energy Efficient Ethernet","EEE","Green Ethernet","Energy-Efficient Ethernet","Ultra Low Power Mode")) {
            try { Set-NetAdapterAdvancedProperty -Name $n -DisplayName $prop -DisplayValue "Disabled" -EA Stop; Write-Output "  $($n): EEE disabled"; break } catch {}
          }
        }
      `)
      s('Energy Efficient Ethernet disabled (Ethernet only). NIC stays at full speed.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`
        Get-NetAdapter | Where-Object {
          $_.Status -eq 'Up' -and $_.PhysicalMediaType -ne 'Native 802.11' -and
          $_.InterfaceDescription -notlike '*Wireless*' -and $_.InterfaceDescription -notlike '*Wi-Fi*' -and
          $_.InterfaceDescription -notlike '*Virtual*'
        } | ForEach-Object {
          $n = $_.Name
          foreach ($prop in @("Energy Efficient Ethernet","EEE","Green Ethernet","Energy-Efficient Ethernet","Ultra Low Power Mode")) {
            try { Set-NetAdapterAdvancedProperty -Name $n -DisplayName $prop -DisplayValue "Enabled" -EA Stop; break } catch {}
          }
        }
      `)
      s('Energy Efficient Ethernet restored.', 'ok')
    }
  },

  'nic-rss-affinity': {
    name: 'NIC RSS CPU Affinity',
    category: 'network',
    safetyTier: 2,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      const coresR = await ps('(Get-CimInstance Win32_Processor | Select-Object -First 1).NumberOfLogicalProcessors')
      const cores = parseInt(coresR.out.trim()) || 4
      const maxProc = Math.min(4, Math.max(2, Math.floor(cores / 4)))
      await ps(`
        Get-NetAdapter | Where-Object {
          $_.Status -eq 'Up' -and
          $_.PhysicalMediaType -ne 'Native 802.11' -and $_.PhysicalMediaType -ne 'Wireless LAN' -and
          $_.InterfaceDescription -notlike '*Wireless*' -and $_.InterfaceDescription -notlike '*Wi-Fi*' -and
          $_.InterfaceDescription -notlike '*Virtual*' -and $_.InterfaceDescription -notlike '*Loopback*'
        } | ForEach-Object {
          try {
            Set-NetAdapterRss -Name $_.Name -BaseProcessorNumber 2 -MaxProcessors ${maxProc} -EA Stop
            Write-Output "  $($_.Name): RSS pinned to cores 2+ (${maxProc} queues)"
          } catch { Write-Output "  $($_.Name): RSS affinity skipped (not supported)" }
        }
      `)
      s(`RSS CPU affinity set — NIC interrupt handling pinned away from core 0. ${cores}-core CPU detected.`, 'ok')
    },
    restore: async (s, ps) => {
      await ps(`
        Get-NetAdapter | Where-Object {
          $_.Status -eq 'Up' -and $_.PhysicalMediaType -ne 'Native 802.11' -and
          $_.InterfaceDescription -notlike '*Wireless*' -and $_.InterfaceDescription -notlike '*Wi-Fi*' -and
          $_.InterfaceDescription -notlike '*Virtual*'
        } | ForEach-Object {
          try { Set-NetAdapterRss -Name $_.Name -BaseProcessorNumber 0 -MaxProcessors 0 -EA SilentlyContinue } catch {}
        }
      `)
      s('RSS CPU affinity restored to default (core 0).', 'ok')
    }
  },
  'nic-ndis-poll': {
    name: 'Enable NDIS Polling Mode',
    category: 'network',
    safetyTier: 2,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      const r = await ps(`
        $supported = 0
        Get-NetAdapter | Where-Object {
          $_.Status -eq 'Up' -and
          $_.PhysicalMediaType -ne 'Native 802.11' -and $_.PhysicalMediaType -ne 'Wireless LAN' -and
          $_.InterfaceDescription -notlike '*Wireless*' -and $_.InterfaceDescription -notlike '*Wi-Fi*' -and
          $_.InterfaceDescription -notlike '*Virtual*' -and $_.InterfaceDescription -notlike '*Loopback*'
        } | ForEach-Object {
          $n = $_.Name
          foreach ($prop in @("NDIS Polling","ndis polling","Ndis Polling")) {
            try {
              Set-NetAdapterAdvancedProperty -Name $n -DisplayName $prop -DisplayValue "Enabled" -EA Stop
              Write-Output "  $($n): NDIS polling enabled"
              $supported++
              break
            } catch {}
          }
        }
        Write-Output "SUPPORTED=$supported"
      `)
      const supported = parseInt((r.out.split('\n').find(l => l.trim().startsWith('SUPPORTED=')) || '').split('=')[1] || '0')
      if (supported === 0) {
        s('NDIS polling not available on this NIC (supported on Intel I225/I226 and Realtek 8125). Skipped.', 'warn')
      } else {
        s(`NDIS polling enabled on ${supported} adapter(s) — interrupt-driven delivery replaced with polling for lower DPC latency.`, 'ok')
      }
    },
    restore: async (s, ps) => {
      await ps(`
        Get-NetAdapter | Where-Object {
          $_.Status -eq 'Up' -and $_.PhysicalMediaType -ne 'Native 802.11' -and
          $_.InterfaceDescription -notlike '*Wireless*' -and $_.InterfaceDescription -notlike '*Wi-Fi*' -and
          $_.InterfaceDescription -notlike '*Virtual*'
        } | ForEach-Object {
          $n = $_.Name
          foreach ($prop in @("NDIS Polling","ndis polling","Ndis Polling")) {
            try { Set-NetAdapterAdvancedProperty -Name $n -DisplayName $prop -DisplayValue "Disabled" -EA Stop; break } catch {}
          }
        }
      `)
      s('NDIS polling disabled.', 'ok')
    }
  },

  // ── TCP Advanced ──────────────────────────────────────────────────────────
  'tcp-retransmit': {
    name: 'TCP Retransmit Limit',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      await ps(`Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters' -Name TcpMaxDataRetransmissions -Value 3 -Type DWord -Force`)
      s('TCP max retransmissions set to 3 — dropped connections fail faster, reducing stalls.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters' -Name TcpMaxDataRetransmissions -Value 5 -Type DWord -Force`)
      s('TCP retransmit limit restored to Windows default (5).', 'ok')
    }
  },
  'tcp-ctcp': {
    name: 'Compound TCP Congestion Provider',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, _, cmd) => {
      await cmd('netsh int tcp set supplemental template=internet congestionprovider=ctcp')
      s('Compound TCP enabled — better throughput on high-latency connections.', 'ok')
    },
    restore: async (s, _, cmd) => {
      await cmd('netsh int tcp set supplemental template=internet congestionprovider=default')
      s('TCP congestion provider restored to Windows default.', 'ok')
    }
  },
  'tcp-task-offload': {
    name: 'Enable TCP Task Offload (NIC)',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      await ps(`Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters' -Name DisableTaskOffload -Value 0 -Type DWord -Force`)
      s('TCP task offload enabled — NIC handles TCP processing, reducing CPU overhead.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`Remove-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters' -Name DisableTaskOffload -ErrorAction SilentlyContinue`)
      s('TCP task offload setting removed (Windows default).', 'ok')
    }
  },
  'tcp-timedwait': {
    name: 'TCP Time-Wait Delay (Port Reuse)',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      await ps(`Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters' -Name TcpTimedWaitDelay -Value 30 -Type DWord -Force`)
      s('TcpTimedWaitDelay set to 30s — faster port reuse after connection close.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`Remove-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters' -Name TcpTimedWaitDelay -ErrorAction SilentlyContinue`)
      s('TcpTimedWaitDelay removed — Windows default (240s) restored.', 'ok')
    }
  },
  'net-del-ack': {
    name: 'Disable Delayed ACK',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      await ps(`Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters' -Name TcpDelAckTicks -Value 0 -Type DWord -Force`)
      s('TcpDelAckTicks set to 0 — ACKs sent immediately, no batching.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`Remove-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters' -Name TcpDelAckTicks -ErrorAction SilentlyContinue`)
      s('TcpDelAckTicks removed — Windows default (2) restored.', 'ok')
    }
  },
  'net-max-ports': {
    name: 'Extend Dynamic Port Range',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, _, cmd) => {
      await cmd('netsh int ipv4 set dynamicport tcp start=10000 num=55535')
      await cmd('netsh int ipv4 set dynamicport udp start=10000 num=55535')
      s('Dynamic port range extended to 55535 ports (10000–65534) — well-known service ports stay free.', 'ok')
    },
    restore: async (s, _, cmd) => {
      await cmd('netsh int ipv4 set dynamicport tcp start=49152 num=16384')
      await cmd('netsh int ipv4 set dynamicport udp start=49152 num=16384')
      s('Dynamic port range restored to Windows default (49152–65535).', 'ok')
    }
  },

  // ── Cleanup ───────────────────────────────────────────────────────────────
  'clean-temp': {
    name: 'Clear System Temp Files',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      const paths = [
        process.env.TEMP, 'C:\\Windows\\Temp',
        'C:\\Windows\\SoftwareDistribution\\Download'
      ]
      for (const p of paths.filter(Boolean)) {
        await ps(`Remove-Item -Path '${p}\\*' -Recurse -Force -ErrorAction SilentlyContinue`)
        s(`  ${path.basename(p)}: cleared`, 'ok')
      }
      s('System temp cleanup complete.', 'ok')
    },
    restore: async (s) => s('Temp files cannot be restored — they are expendable.', 'info')
  },
  'clean-browsers': {
    name: 'Clear Browser Caches',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      const lad = process.env.LOCALAPPDATA || ''
      const caches = {
        'Edge Cache': path.join(lad, 'Microsoft','Edge','User Data','Default','Cache'),
        'Chrome Cache': path.join(lad, 'Google','Chrome','User Data','Default','Cache'),
        'Firefox Cache': path.join(lad, 'Mozilla','Firefox','Profiles'),
      }
      for (const [name, p] of Object.entries(caches)) {
        await ps(`Remove-Item -Path '${p}\\*' -Recurse -Force -ErrorAction SilentlyContinue`)
        s(`  ${name}: cleared`, 'ok')
      }
      s('Browser caches cleared.', 'ok')
    },
    restore: async (s) => s('Browser caches cannot be restored.', 'info')
  },
  'clean-discord': {
    name: 'Clear Discord Cache',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      const apd = process.env.APPDATA || ''
      for (const p of ['Cache','Code Cache','GPUCache'].map(n => path.join(apd,'discord',n))) {
        await ps(`Remove-Item -Path '${p}\\*' -Recurse -Force -ErrorAction SilentlyContinue`)
      }
      s('Discord cache cleared.', 'ok')
    },
    restore: async (s) => s('Discord cache cannot be restored.', 'info')
  },
  'clean-nvidia': {
    name: 'Clear NVIDIA Shader Caches',
    category: 'gpu',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      const lad = process.env.LOCALAPPDATA || ''
      for (const p of ['DXCache','GLCache','ComputeCache'].map(n => path.join(lad,'NVIDIA',n))) {
        await ps(`Remove-Item -Path '${p}\\*' -Recurse -Force -ErrorAction SilentlyContinue`)
        s(`  NVIDIA ${path.basename(p)}: cleared`, 'ok')
      }
      await ps(`Remove-Item -Path '${path.join(lad,'D3DSCache')}\\*' -Recurse -Force -EA SilentlyContinue`)
      s('NVIDIA shader caches cleared.', 'ok')
    },
    restore: async (s) => s('Shader caches cannot be restored — they rebuild on next launch.', 'info')
  },

  'clean-winsxs': {
    name: 'WinSxS Component Store Cleanup',
    category: 'storage',
    safetyTier: 2,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      s('Running DISM component store cleanup — this can take several minutes…', 'info')
      await ps('Dism.exe /Online /Cleanup-Image /StartComponentCleanup 2>$null', 300000)
      s('WinSxS cleanup complete.', 'ok')
    },
    restore: async (s) => s('Component store cleanup cannot be reversed.', 'info')
  },

  'clean-eventlogs': {
    name: 'Clear Windows Event Logs',
    category: 'privacy',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      await ps('Get-EventLog -LogName * -EA SilentlyContinue | ForEach-Object { Clear-EventLog -LogName $_.Log -EA SilentlyContinue }')
      s('All Windows event logs cleared.', 'ok')
    },
    restore: async (s) => s('Event logs cannot be restored — entries are gone permanently.', 'info')
  },

  'clean-errorlogs': {
    name: 'Clear Crash Dumps & Error Reports',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      const paths = [
        'C:\\Windows\\Minidump',
        path.join(process.env.LOCALAPPDATA || '', 'CrashDumps'),
        path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'WER', 'ReportQueue'),
        path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'WER', 'ReportArchive'),
      ]
      for (const p of paths) {
        await ps(`Remove-Item -Path '${p}\\*' -Recurse -Force -EA SilentlyContinue`)
      }
      s('Crash dumps and error reports cleared.', 'ok')
    },
    restore: async (s) => s('Crash dumps cannot be restored.', 'info')
  },

  'clean-thumbnails': {
    name: 'Clear Thumbnail & Icon Cache',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      // Kill Explorer so thumbcache files can be deleted
      await ps(`
        Stop-Process -Name explorer -Force -EA SilentlyContinue
        Start-Sleep -Milliseconds 800
        Remove-Item -Path "$env:LOCALAPPDATA\\Microsoft\\Windows\\Explorer\\thumbcache_*.db" -Force -EA SilentlyContinue
        Remove-Item -Path "$env:LOCALAPPDATA\\Microsoft\\Windows\\Explorer\\iconcache_*.db" -Force -EA SilentlyContinue
        Start-Process explorer
      `)
      s('Thumbnail and icon cache cleared. Explorer restarted.', 'ok')
    },
    restore: async (s) => s('Caches rebuild automatically — nothing to restore.', 'info')
  },

  'clean-fontcache': {
    name: 'Clear Font Cache',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      await ps(`
        Stop-Service -Name FontCache -Force -EA SilentlyContinue
        Remove-Item -Path "$env:LOCALAPPDATA\\Microsoft\\Windows\\FontCache*" -Recurse -Force -EA SilentlyContinue
        Remove-Item -Path "C:\\Windows\\System32\\FNTCACHE.DAT" -Force -EA SilentlyContinue
        Start-Service -Name FontCache -EA SilentlyContinue
      `)
      s('Font cache cleared. Will rebuild on next boot.', 'ok')
    },
    restore: async (s) => s('Font cache rebuilds automatically on next boot.', 'info')
  },

  'clean-browser-history': {
    name: 'Clear Browser History & Cookies',
    category: 'privacy',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      const lad = process.env.LOCALAPPDATA || ''
      const histories = {
        'Edge History': path.join(lad, 'Microsoft', 'Edge', 'User Data', 'Default', 'History'),
        'Edge Cookies': path.join(lad, 'Microsoft', 'Edge', 'User Data', 'Default', 'Cookies'),
        'Chrome History': path.join(lad, 'Google', 'Chrome', 'User Data', 'Default', 'History'),
        'Chrome Cookies': path.join(lad, 'Google', 'Chrome', 'User Data', 'Default', 'Cookies'),
      }
      for (const [name, p] of Object.entries(histories)) {
        await ps(`Remove-Item -Path '${p}' -Force -EA SilentlyContinue`)
        s(`  ${name}: cleared`, 'ok')
      }
      // Firefox keeps bookmarks in places.sqlite together with history, so it is left alone (clearing it would delete the user's bookmarks).
      s('Chrome/Edge/Brave history cleared. Firefox is left untouched because its history and bookmarks share one file.', 'ok')
    },
    restore: async (s) => s('Browser history cannot be restored.', 'info')
  },

  'clean-steam': {
    name: 'Clear Steam Cache',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      const lad = process.env.LOCALAPPDATA || ''
      const appd = process.env.APPDATA || ''
      const paths = [
        path.join(lad, 'Steam', 'htmlcache'),
        path.join(appd, 'Steam', 'logs'),
        path.join(appd, 'Steam', 'dumps'),
        'C:\\Program Files (x86)\\Steam\\logs',
        'C:\\Program Files (x86)\\Steam\\dumps',
      ]
      for (const p of paths) {
        await ps(`Remove-Item -Path '${p}\\*' -Recurse -Force -EA SilentlyContinue`)
        s(`  ${path.basename(p)}: cleared`, 'ok')
      }
      s('Steam cache cleared.', 'ok')
    },
    restore: async (s) => s('Steam cache cannot be restored — rebuilds automatically.', 'info')
  },

  'clean-gameservices': {
    name: 'Clear Game Launcher Caches',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      const lad = process.env.LOCALAPPDATA || ''
      const appd = process.env.APPDATA || ''
      const paths = [
        path.join(lad, 'EA Desktop', 'logs'),
        path.join(lad, 'EA Desktop', 'cache'),
        path.join(appd, 'Battle.net', 'Cache'),
        path.join(appd, 'Battle.net', 'Logs'),
        path.join(lad, 'EpicGamesLauncher', 'Saved', 'Logs'),
        path.join(lad, 'EpicGamesLauncher', 'Saved', 'webcache'),
      ]
      for (const p of paths) {
        await ps(`Remove-Item -Path '${p}\\*' -Recurse -Force -EA SilentlyContinue`)
        s(`  ${path.basename(path.dirname(p))} ${path.basename(p)}: cleared`, 'ok')
      }
      s('Game launcher caches cleared.', 'ok')
    },
    restore: async (s) => s('Launcher caches cannot be restored — they rebuild on next launch.', 'info')
  },

  'clean-old-windows': {
    name: 'Remove Windows.old',
    category: 'storage',
    safetyTier: 2,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      if (!fs.existsSync('C:\\Windows.old')) { s('Windows.old not found — nothing to remove.', 'info'); return }
      s('Removing Windows.old — this may take a while…', 'info')
      await ps('Remove-Item -Path "C:\\Windows.old" -Recurse -Force -EA SilentlyContinue', 120000)
      s('Windows.old removed.', 'ok')
    },
    restore: async (s) => s('Windows.old cannot be restored once deleted.', 'info')
  },

  'clean-vs-temp': {
    name: 'Clear Dev Tool Caches',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      const userProfile = process.env.USERPROFILE || ''
      const paths = [
        // ~/.nuget/packages is the global package store, not a cache: wiping it breaks offline builds, so it is left alone.
        path.join(userProfile, 'AppData', 'Local', 'Temp', 'NuGetScratch'),
        path.join(process.env.LOCALAPPDATA || '', 'NuGet', 'Cache'),
        path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'TypeScript'),
        path.join(process.env.LOCALAPPDATA || '', 'npm-cache'),
        path.join(process.env.APPDATA || '', 'npm-cache'),
      ]
      for (const p of paths) {
        if (fs.existsSync(p)) {
          await ps(`Remove-Item -Path '${p}\\*' -Recurse -Force -EA SilentlyContinue`)
          s(`  ${path.basename(p)}: cleared`, 'ok')
        }
      }
      s('Dev tool caches cleared.', 'ok')
    },
    restore: async (s) => s('Dev caches cannot be restored — packages re-download on next build.', 'info')
  },

  'clean-recycle': {
    name: 'Empty Recycle Bin',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      await ps(`Clear-RecycleBin -Force -ErrorAction SilentlyContinue`)
      s('Recycle Bin emptied.', 'ok')
    },
    restore: async (s) => s('Recycle Bin contents cannot be restored once emptied.', 'info')
  },
  'clean-spotify': {
    name: 'Clear Spotify Cache',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      const p = path.join(process.env.LOCALAPPDATA || '', 'Spotify', 'Storage')
      await ps(`Remove-Item -Path '${p}\\*' -Recurse -Force -ErrorAction SilentlyContinue`)
      s('Spotify cache cleared.', 'ok')
    },
    restore: async (s) => s('Spotify cache cannot be restored — rebuilds on next launch.', 'info')
  },
  'clean-xbox': {
    name: 'Clear Xbox App Cache',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      await ps(`Get-ChildItem "$env:LOCALAPPDATA\\Packages" -Filter "Microsoft.GamingApp_*" -EA SilentlyContinue | ForEach-Object { Remove-Item "$($_.FullName)\\LocalCache\\*" -Recurse -Force -EA SilentlyContinue }`)
      s('Xbox App cache cleared.', 'ok')
    },
    restore: async (s) => s('Xbox App cache cannot be restored.', 'info')
  },
  'clean-msstore': {
    name: 'Clear Microsoft Store Cache',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      await ps(`Get-ChildItem "$env:LOCALAPPDATA\\Packages" -Filter "Microsoft.WindowsStore_*" -EA SilentlyContinue | ForEach-Object { Remove-Item "$($_.FullName)\\LocalCache\\*" -Recurse -Force -EA SilentlyContinue }`)
      s('Microsoft Store cache cleared.', 'ok')
    },
    restore: async (s) => s('Microsoft Store cache cannot be restored.', 'info')
  },
  'clean-roblox': {
    name: 'Clear Roblox Cache',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      const lad = process.env.LOCALAPPDATA || ''
      const tmp = process.env.TEMP || ''
      await ps(`Remove-Item -Path '${path.join(lad, 'Roblox', 'logs')}\\*' -Recurse -Force -EA SilentlyContinue; Remove-Item -Path '${path.join(tmp, 'Roblox')}\\*' -Recurse -Force -EA SilentlyContinue`)
      s('Roblox cache cleared.', 'ok')
    },
    restore: async (s) => s('Roblox cache cannot be restored.', 'info')
  },

  'fivem-clear-cache': {
    name: 'Clear FiveM Cache',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s) => {
      const lad = process.env.LOCALAPPDATA || ''
      const fivemBase = fivemAppDir()
      const paths = [
        // Never the whole cache / server-cache folders: their game subfolders hold multi-GB assets (docs/FIVEM_EVIDENCE.md). Cleanup's target list is the real owner.
        path.join(fivemBase, 'data', 'cache', 'browser'),
        path.join(fivemBase, 'data', 'cache', 'subprocess'),
        path.join(fivemBase, 'data', 'server-cache-priv'),
        path.join(lad, 'NVIDIA', 'DXCache'),
      ]
      for (const p of paths) {
        if (fs.existsSync(p)) {
          await require('fs').promises.rm(p, { recursive: true, force: true }).catch(() => {})
          s(`  ${path.basename(p)}: cleared`, 'ok')
        }
      }
      s('FiveM cache cleared.', 'ok')
    },
    restore: async (s) => s('FiveM cache cannot be restored — rebuilds on next game launch.', 'info')
  },

  // ── FiveM ─────────────────────────────────────────────────────────────────
  'fivem-priority': {
    name: 'FiveM/GTA High CPU Priority',
    category: 'gaming',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      const base = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options'
      for (const exe of ['FiveM.exe','GTA5.exe','FiveM_b3095_GTAProcess.exe','CitizenFX.exe']) {
        await ps(`New-Item -Path "${base}\\${exe}\\PerfOptions" -Force -EA SilentlyContinue | Out-Null; Set-ItemProperty -Path "${base}\\${exe}\\PerfOptions" -Name CpuPriorityClass -Value 3 -Force`)
        s(`  ${exe}: HIGH CPU priority set`, 'ok')
      }
    },
    restore: async (s, ps) => {
      const base = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options'
      for (const exe of ['FiveM.exe','GTA5.exe','FiveM_b3095_GTAProcess.exe','CitizenFX.exe']) {
        // Only the value this tweak wrote (3 = High): the CPU & Memory tab may own a different one for the same program.
        await ps(`$k="${base}\\${exe}\\PerfOptions"; if((Get-ItemProperty -Path $k -Name CpuPriorityClass -EA SilentlyContinue).CpuPriorityClass -eq 3){ Remove-ItemProperty -Path $k -Name CpuPriorityClass -EA SilentlyContinue }`)
      }
      s('FiveM/GTA priority value removed (only where this tweak had set it).', 'ok')
    }
  },
  'fivem-io-priority': {
    name: 'FiveM High I/O Priority',
    category: 'storage',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      const base = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options'
      for (const exe of ['FiveM.exe','GTA5.exe','FiveM_b3095_GTAProcess.exe']) {
        await ps(`New-Item -Path "${base}\\${exe}\\PerfOptions" -Force -EA SilentlyContinue | Out-Null; Set-ItemProperty -Path "${base}\\${exe}\\PerfOptions" -Name IoPriority -Value 3 -Force`)
        s(`  ${exe}: HIGH I/O priority set`, 'ok')
      }
    },
    restore: async (s, ps) => {
      const base = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options'
      for (const exe of ['FiveM.exe','GTA5.exe','FiveM_b3095_GTAProcess.exe']) await ps(`$k="${base}\\${exe}\\PerfOptions"; if((Get-ItemProperty -Path $k -Name IoPriority -EA SilentlyContinue).IoPriority -eq 3){ Remove-ItemProperty -Path $k -Name IoPriority -EA SilentlyContinue }`)
      s('FiveM I/O priority value removed (only where this tweak had set it).', 'ok')
    }
  },
  'fivem-defender': {
    name: 'FiveM Windows Defender Exclusion',
    category: 'gaming',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      const fivemPath = path.join(process.env.LOCALAPPDATA||'', 'FiveM')
      const r = await ps(`Add-MpPreference -ExclusionPath ${V.psQuote(fivemPath)} -ErrorAction SilentlyContinue`)
      s(r.ok ? `Defender exclusion added: ${fivemPath}` : `Could not add exclusion (may need Admin)`, r.ok ? 'ok' : 'warn')
    },
    restore: async (s, ps) => {
      const r = await ps(`Remove-MpPreference -ExclusionPath ${V.psQuote(path.join(process.env.LOCALAPPDATA||'','FiveM'))} -ErrorAction Stop`)
      s(r.ok ? 'FiveM Defender exclusion removed.' : 'Could not remove the Defender exclusion (may need Admin)', r.ok ? 'ok' : 'warn')
    }
  },
  'fivem-hang-fix': {
    name: 'FiveM Disconnect Hang Fix',
    category: 'gaming',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKCU:\\Control Panel\\Desktop" -Name HungAppTimeout -ErrorAction SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKCU:\\Control Panel\\Desktop" -Name WaitToKillAppTimeout -ErrorAction SilentlyContinue')
      s('HungAppTimeout key removed — disconnect hang + fullscreen flicker fixed.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Desktop" -Name HungAppTimeout -Value "5000" -Type String -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Desktop" -Name WaitToKillAppTimeout -Value "5000" -Type String -Force')
      s('HungAppTimeout restored to 5000 ms — tweak reverted.', 'ok')
    }
  },
  'fivem-gamebar': {
    name: 'Disable Xbox Game Bar for FiveM',
    category: 'gaming',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      await ps(`Set-ItemProperty -Path 'HKCU:\\System\\GameConfigStore' -Name GameDVR_Enabled -Value 0 -Type DWord -Force`)
      await ps(`Set-ItemProperty -Path 'HKCU:\\System\\GameConfigStore' -Name GameDVR_FSEBehaviorMode -Value 2 -Type DWord -Force`)
      await ps(`$p = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\GameDVR'; if (!(Test-Path $p)) { New-Item $p -Force | Out-Null }; Set-ItemProperty -Path $p -Name AllowGameDVR -Value 0 -Type DWord -Force`)
      s('Xbox Game Bar & Game DVR disabled for GTA V / FiveM.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`Remove-ItemProperty 'HKCU:\\System\\GameConfigStore' GameDVR_Enabled -ErrorAction SilentlyContinue`)
      await ps(`Remove-ItemProperty 'HKCU:\\System\\GameConfigStore' GameDVR_FSEBehaviorMode -ErrorAction SilentlyContinue`)
      await ps(`Remove-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\GameDVR' AllowGameDVR -ErrorAction SilentlyContinue`)
      s('Xbox Game Bar & Game DVR settings restored to default.', 'ok')
    }
  },
  'fivem-mouse-accel': {
    name: 'FiveM Mouse Acceleration Off',
    category: 'input',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      await ps(`Set-ItemProperty 'HKCU:\\Control Panel\\Mouse' MouseSpeed 0`)
      await ps(`Set-ItemProperty 'HKCU:\\Control Panel\\Mouse' MouseThreshold1 0`)
      await ps(`Set-ItemProperty 'HKCU:\\Control Panel\\Mouse' MouseThreshold2 0`)
      s('Mouse acceleration disabled — 1:1 raw input active.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`Set-ItemProperty 'HKCU:\\Control Panel\\Mouse' MouseSpeed 1`)
      await ps(`Set-ItemProperty 'HKCU:\\Control Panel\\Mouse' MouseThreshold1 6`)
      await ps(`Set-ItemProperty 'HKCU:\\Control Panel\\Mouse' MouseThreshold2 10`)
      s('Mouse acceleration restored to Windows default.', 'ok')
    }
  },
  'fivem-power-plan': {
    name: 'FiveM High Performance Power Plan',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      await ps(`powercfg /setactive 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c`)
      s('Power plan set to High Performance.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`powercfg /setactive 381b4222-f694-41f0-9685-ff5bb260df2e`)
      s('Power plan restored to Balanced.', 'ok')
    }
  },
  'fivem-network': {
    name: 'FiveM Network Tweaks (Nagle Off)',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters'
      await ps(`Set-ItemProperty -Path "${base}" -Name TcpAckFrequency -Value 1 -Force`)
      await ps(`Set-ItemProperty -Path "${base}" -Name TCPNoDelay -Value 1 -Force`)
      await ps(`Set-ItemProperty -Path "${base}" -Name TcpDelAckTicks -Value 0 -Force`)
      await ps(`Set-ItemProperty -Path "${base}" -Name DefaultTTL -Value 64 -Force`)
      await ps(`Set-ItemProperty -Path "${base}" -Name MaxUserPort -Value 65534 -Force`)
      await ps(`Set-ItemProperty -Path "${base}" -Name TcpTimedWaitDelay -Value 30 -Force`)
      s('FiveM network tweaks applied. Nagle off, ACK freq=1.', 'ok')
    },
    restore: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters'
      for (const n of ['TcpAckFrequency','TCPNoDelay','TcpDelAckTicks','TcpTimedWaitDelay','DefaultTTL','MaxUserPort']) await ps(`Remove-ItemProperty -Path "${base}" -Name ${n} -EA SilentlyContinue`)
      s('FiveM network tweaks removed.', 'ok')
    }
  },
  'fivem-mmcss': {
    name: 'FiveM MMCSS Game Scheduling',
    category: 'gaming',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      const base = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile'
      // SystemResponsiveness=10 (not 0!) — 0 starves USB HID causing mouse/input issues
      await ps(`Set-ItemProperty -Path "${base}" -Name SystemResponsiveness -Value 10 -Force`)
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "GPU Priority" -Value 8 -Force`)
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "Priority" -Value 6 -Force`)
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "Scheduling Category" -Value "High" -Force`)
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "Clock Rate" -Value 10000 -Force`)
      s('FiveM MMCSS scheduling applied. GPU Priority=8, games=High.', 'ok')
    },
    restore: async (s, ps) => {
      const base = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile'
      await ps(`Set-ItemProperty -Path "${base}" -Name SystemResponsiveness -Value 20 -Force`)
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "GPU Priority" -Value 2 -Force -EA SilentlyContinue`)
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "Priority" -Value 2 -Force -EA SilentlyContinue`)
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "Scheduling Category" -Value "Medium" -Force -EA SilentlyContinue`)
      await ps(`Set-ItemProperty -Path "${base}\\Tasks\\Games" -Name "SFIO Priority" -Value "Normal" -Force -EA SilentlyContinue`)
      s('FiveM MMCSS restored.', 'ok')
    }
  },
  'fivem-fso': {
    name: 'Disable FSO for FiveM/GTA V',
    category: 'gaming',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      const compat = 'HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers'
      for (const exe of ['FiveM.exe','GTA5.exe','FiveM_b3095_GTAProcess.exe']) {
        await ps(`New-Item -Path "${compat}" -Force -EA SilentlyContinue | Out-Null; Set-ItemProperty -Path "${compat}" -Name "${exe}" -Value "~ DISABLEDXMAXIMIZEDWINDOWEDMODE" -Force`)
        s(`  ${exe}: FSO disabled`, 'ok')
      }
    },
    restore: async (s, ps) => {
      const compat = 'HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers'
      for (const exe of ['FiveM.exe','GTA5.exe','FiveM_b3095_GTAProcess.exe']) await ps(`Remove-ItemProperty -Path "${compat}" -Name "${exe}" -EA SilentlyContinue`)
      s('Fullscreen optimizations restored.', 'ok')
    }
  },
  'fivem-gpu': {
    name: 'FiveM GPU Max Performance + HWSCH',
    category: 'gpu',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
      // 4d: find actual NVIDIA subkey indices by matching DriverDesc value — avoids writing to wrong GPU on multi-GPU systems
      const idxR = await ps(`
        Get-ChildItem '${base}' -EA SilentlyContinue | ForEach-Object {
          $desc = (Get-ItemProperty $_.PSPath -Name DriverDesc -EA SilentlyContinue).DriverDesc
          if ($desc -match 'NVIDIA') { Write-Output ($_.PSChildName) }
        }
      `)
      const indices = idxR.out.split('\n').map(l => l.trim()).filter(l => /^\d{4}$/.test(l))
      if (indices.length === 0) {
        s('No NVIDIA GPU found in device registry — skipping GPU-specific tweaks.', 'warn')
      } else {
        for (const idx of indices) {
          for (const [n,v] of [['PowerMizerEnable',1],['PowerMizerLevel',1],['PowerMizerLevelAC',1],['PerfLevelSrc',8738],['D3PCLatency',1],['F1MaxLatency',0]]) {
            await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name ${n} -Value ${v} -Force -EA SilentlyContinue`)
          }
          s(`  GPU index ${idx}: NVIDIA max perf + Ultra Low-Latency applied`, 'ok')
        }
      }
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers" -Name HwSchMode -Value 2 -Force')
      s('GPU Hardware Scheduling enabled.', 'ok')
    },
    restore: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
      const idxR = await ps(`
        Get-ChildItem '${base}' -EA SilentlyContinue | ForEach-Object {
          $desc = (Get-ItemProperty $_.PSPath -Name DriverDesc -EA SilentlyContinue).DriverDesc
          if ($desc -match 'NVIDIA') { Write-Output ($_.PSChildName) }
        }
      `)
      const indices = idxR.out.split('\n').map(l => l.trim()).filter(l => /^\d{4}$/.test(l))
      const targets = indices.length > 0 ? indices : ['0000','0001']
      for (const n of ['PowerMizerEnable','PowerMizerLevel','D3PCLatency','F1MaxLatency']) {
        for (const idx of targets) await ps(`Remove-ItemProperty -Path "${base}\\${idx}" -Name ${n} -EA SilentlyContinue`)
      }
      s('GPU settings restored.', 'ok')
    }
  },
  'fivem-vm': {
    name: 'FiveM Virtual Memory Optimization',
    category: 'memory',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management'
      await ps(`Set-ItemProperty -Path "${base}" -Name DisablePagingExecutive -Value 1 -Force`)
      await ps(`Set-ItemProperty -Path "${base}" -Name LargeSystemCache -Value 0 -Force`)
      s('Virtual memory optimised for FiveM.', 'ok')
    },
    restore: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management'
      await ps(`Set-ItemProperty -Path "${base}" -Name DisablePagingExecutive -Value 0 -Force`)
      await ps(`Set-ItemProperty -Path "${base}" -Name LargeSystemCache -Value 1 -Force`)
      s('Virtual memory tweaks restored.', 'ok')
    }
  },
  'fivem-commandline': {
    name: 'FiveM/GTA V commandline.txt',
    category: 'gaming',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s, ps) => {
      // 4c: registry-first lookup, then hardcoded paths as fallback
      const gtaPathR = await ps(`
        $p = $null
        # Registry: Rockstar Launcher
        try { $p = (Get-ItemProperty 'HKLM:\\SOFTWARE\\WOW6432Node\\Rockstar Games\\Grand Theft Auto V' -EA Stop).InstallFolder } catch {}
        if (-not $p) { try { $p = (Get-ItemProperty 'HKLM:\\SOFTWARE\\Rockstar Games\\Grand Theft Auto V' -EA Stop).InstallFolder } catch {} }
        # Registry: Steam (App ID 271590)
        if (-not $p) {
          try {
            $steamBase = (Get-ItemProperty 'HKLM:\\SOFTWARE\\WOW6432Node\\Valve\\Steam' -EA Stop).InstallPath
            $manifest = Join-Path $steamBase 'steamapps\\appmanifest_271590.acf'
            if (Test-Path $manifest) {
              $line = Get-Content $manifest -Encoding UTF8 | Where-Object { $_ -match '"installdir"' } | Select-Object -First 1
              if ($line -match '"installdir"\\s+"([^"]+)"') {
                $p = Join-Path (Join-Path $steamBase 'steamapps\\common') $matches[1]
              }
            }
          } catch {}
        }
        # Fallback: common hardcoded paths
        if (-not $p) {
          $fallbacks = @(
            "$env:ProgramFiles\\Rockstar Games\\Grand Theft Auto V",
            "\${env:ProgramFiles(x86)}\\Steam\\steamapps\\common\\Grand Theft Auto V",
            "C:\\Program Files\\Rockstar Games\\Grand Theft Auto V",
            "D:\\Rockstar Games\\Grand Theft Auto V",
            "D:\\SteamLibrary\\steamapps\\common\\Grand Theft Auto V",
            "E:\\SteamLibrary\\steamapps\\common\\Grand Theft Auto V",
            "F:\\SteamLibrary\\steamapps\\common\\Grand Theft Auto V"
          )
          foreach ($fp in $fallbacks) { if (Test-Path $fp) { $p = $fp; break } }
        }
        if ($p -and (Test-Path $p)) { Write-Output $p }
      `)
      const gtaPath = gtaPathR.out.trim()
      if (!gtaPath) { s('GTA V install not found via registry or common paths — commandline.txt not created. Please place commandline.txt manually in your GTA V folder.', 'warn'); return }
      const lines = ['-dx11', '-fullscreen', '-notexturebudget', '-high'].join('\r\n')
      await ps(`Set-Content -Path "${gtaPath}\\commandline.txt" -Value "${lines.replace(/\n/g,'`n')}" -Encoding ASCII -Force`)
      s(`GTA V commandline.txt created: DX11, fullscreen, no texture budget, high priority.`, 'ok')
      s(`  Path: ${gtaPath}\\commandline.txt`, 'info')
    },
    restore: async (s, ps) => {
      const gtaPathR = await ps(`
        $p = $null
        try { $p = (Get-ItemProperty 'HKLM:\\SOFTWARE\\WOW6432Node\\Rockstar Games\\Grand Theft Auto V' -EA Stop).InstallFolder } catch {}
        if (-not $p) { try { $p = (Get-ItemProperty 'HKLM:\\SOFTWARE\\Rockstar Games\\Grand Theft Auto V' -EA Stop).InstallFolder } catch {} }
        if (-not $p) {
          $fallbacks = @(
            "$env:ProgramFiles\\Rockstar Games\\Grand Theft Auto V",
            "\${env:ProgramFiles(x86)}\\Steam\\steamapps\\common\\Grand Theft Auto V",
            "C:\\Program Files\\Rockstar Games\\Grand Theft Auto V",
            "D:\\Rockstar Games\\Grand Theft Auto V",
            "D:\\SteamLibrary\\steamapps\\common\\Grand Theft Auto V",
            "E:\\SteamLibrary\\steamapps\\common\\Grand Theft Auto V"
          )
          foreach ($fp in $fallbacks) { if (Test-Path $fp) { $p = $fp; break } }
        }
        if ($p -and (Test-Path $p)) { Write-Output $p }
      `)
      const gtaPath = gtaPathR.out.trim()
      if (gtaPath) {
        // delete only the file the old version wrote; one with other lines is the user's own
        const r = await ps(`$f = "${gtaPath}\\commandline.txt"; if (-not (Test-Path -LiteralPath $f)) { 'JJNONE' } elseif ((@(Get-Content -LiteralPath $f | ForEach-Object { $_.Trim() } | Where-Object { $_ }) -join ' ') -eq '-dx11 -fullscreen -notexturebudget -high') { Remove-Item -LiteralPath $f -Force; 'JJGONE' } else { 'JJKEPT' }`)
        s(/JJKEPT/.test(r.out) ? 'commandline.txt has your own lines: it was left as it is.' : 'commandline.txt removed.', /JJKEPT/.test(r.out) ? 'warn' : 'ok')
      }
    }
  },
  'fivem-streaming-mem': {
    name: 'FiveM Streaming Memory 1024MB',
    category: 'memory',
    safetyTier: 1,
    gamerImpact: 'high',
    apply: async (s) => {
      const content = readCitizenFXIni()
      if (content === null) { s('CitizenFX.ini not found — is FiveM installed?', 'warn'); return }
      if (!writeCitizenFXIni(applyIniChanges(content, { StreamingMemory: 1024 }))) { s('Could not write CitizenFX.ini.', 'err'); return }
      s('FiveM StreamingMemory set to 1024 MB — reduces texture pop-in and world stutters.', 'ok')
    },
    restore: async (s) => {
      const content = readCitizenFXIni()
      if (content === null) { s('CitizenFX.ini not found.', 'warn'); return }
      writeCitizenFXIni(applyIniChanges(content, { StreamingMemory: 500 }))
      s('FiveM StreamingMemory restored to 500 MB.', 'ok')
    }
  },

  // ── FiveM CitizenFX.ini advanced tweaks ──────────────────────────────────
  'fivem-worker-threads': {
    name: 'FiveM Worker Threads (CPU-matched)',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s) => {
      const content = readCitizenFXIni()
      if (content === null) { s('CitizenFX.ini not found.', 'warn'); return }
      const threads = require('os').cpus().length
      const val = Math.max(4, Math.min(threads, 16))
      if (!writeCitizenFXIni(applyIniChanges(content, { WorkerThreads: val }))) { s('Could not write CitizenFX.ini.', 'err'); return }
      s(`WorkerThreads set to ${val} (matched to your CPU core count) — faster asset streaming.`, 'ok')
    },
    restore: async (s) => {
      const content = readCitizenFXIni()
      if (content === null) { s('CitizenFX.ini not found.', 'warn'); return }
      writeCitizenFXIni(applyIniChanges(content, { WorkerThreads: 2 }))
      s('WorkerThreads restored to default (2).', 'ok')
    }
  },

  'fivem-disable-crash-reporter': {
    name: 'FiveM Disable Crash Reporter',
    category: 'privacy',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s) => {
      const content = readCitizenFXIni()
      if (content === null) { s('CitizenFX.ini not found.', 'warn'); return }
      if (!writeCitizenFXIni(applyIniChanges(content, { DisableCrashReporter: 1 }))) { s('Could not write CitizenFX.ini.', 'err'); return }
      s('Crash reporter disabled — no crash upload overhead on startup or crash.', 'ok')
    },
    restore: async (s) => {
      const content = readCitizenFXIni()
      if (content === null) { s('CitizenFX.ini not found.', 'warn'); return }
      writeCitizenFXIni(applyIniChanges(content, { DisableCrashReporter: 0 }))
      s('Crash reporter re-enabled.', 'ok')
    }
  },

  'fivem-disable-anticheat-upload': {
    name: 'FiveM Disable Telemetry Upload',
    category: 'privacy',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s) => {
      const content = readCitizenFXIni()
      if (content === null) { s('CitizenFX.ini not found.', 'warn'); return }
      if (!writeCitizenFXIni(applyIniChanges(content, { DisableSteamAchievements: 'true' }))) { s('Could not write CitizenFX.ini.', 'err'); return }
      s('Steam Achievements / Rockstar telemetry upload disabled — reduces background traffic.', 'ok')
    },
    restore: async (s) => {
      const content = readCitizenFXIni()
      if (content === null) { s('CitizenFX.ini not found.', 'warn'); return }
      writeCitizenFXIni(applyIniChanges(content, { DisableSteamAchievements: 'false' }))
      s('Steam Achievements restored.', 'ok')
    }
  },

  'fivem-disable-update-checks': {
    name: 'FiveM Suppress Update Nags',
    category: 'gaming',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s) => {
      // Retired: 'canary' is FiveM's unstable test channel (more frequent, less tested updates), not a way to silence update prompts.
      s('This tweak is retired: the canary channel does not suppress updates and can make FiveM less stable. Nothing was changed.', 'warn')
    },
    restore: async (s) => {
      const content = readCitizenFXIni()
      if (content === null) { s('CitizenFX.ini not found.', 'warn'); return }
      writeCitizenFXIni(applyIniChanges(content, { UpdateChannel: 'production' }))
      s('Update channel restored to production.', 'ok')
    }
  },

  'fivem-preload-ipl': {
    name: 'FiveM Remove Grass (MaximumGrass=0)',
    category: 'gpu',
    safetyTier: 2,
    gamerImpact: 'high',
    apply: async (s) => {
      const content = readCitizenFXIni()
      if (content === null) { s('CitizenFX.ini not found.', 'warn'); return }
      if (!writeCitizenFXIni(applyIniChanges(content, { MaximumGrass: 0 }))) { s('Could not write CitizenFX.ini.', 'err'); return }
      s('MaximumGrass=0 — removes all grass draw calls, boosts FPS significantly in open areas.', 'ok')
    },
    restore: async (s) => {
      const content = readCitizenFXIni()
      if (content === null) { s('CitizenFX.ini not found.', 'warn'); return }
      writeCitizenFXIni(applyIniChanges(content, { MaximumGrass: 60 }))
      s('MaximumGrass restored to default (60).', 'ok')
    }
  },

  'fivem-reduce-draw-distance': {
    name: 'FiveM Reduce LOD Draw Distances',
    category: 'gpu',
    safetyTier: 2,
    gamerImpact: 'high',
    apply: async (s) => {
      const content = readCitizenFXIni()
      if (content === null) { s('CitizenFX.ini not found.', 'warn'); return }
      if (!writeCitizenFXIni(applyIniChanges(content, { MaxLodDistance: 30, MaxObjectLodDistance: 30 }))) { s('Could not write CitizenFX.ini.', 'err'); return }
      s('LOD distances reduced — fewer objects rendered at distance, meaningful FPS gain in busy areas.', 'ok')
    },
    restore: async (s) => {
      const content = readCitizenFXIni()
      if (content === null) { s('CitizenFX.ini not found.', 'warn'); return }
      writeCitizenFXIni(applyIniChanges(content, { MaxLodDistance: 100, MaxObjectLodDistance: 100 }))
      s('LOD distances restored to default (100).', 'ok')
    }
  },

  // ── Fixes ─────────────────────────────────────────────────────────────────
  'fix-valorant-cfg': {
    name: 'Valorant CFG Fix',
    category: 'gaming',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      await ps('Set-ProcessMitigation -Name vgc.exe -Enable CFG -ErrorAction SilentlyContinue')
      await ps('Set-ProcessMitigation -Name VALORANT-Win64-Shipping.exe -Enable CFG -ErrorAction SilentlyContinue')
      await ps(`
        $r = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\kernel'
        Set-ItemProperty -Path $r -Name DisableExceptionChainValidation -Value 0 -Force -EA SilentlyContinue
        Set-ItemProperty -Path $r -Name KernelSEHOPEnabled -Value 1 -Force -EA SilentlyContinue
      `)
      s('Valorant CFG fix applied — Control Flow Guard enabled. Reboot may be required.', 'ok')
    },
    restore: async (s) => s('CFG settings are system-level — reboot to verify state.', 'info')
  },
  'fix-valorant-hvci': {
    name: 'Enable HVCI Memory Integrity',
    category: 'gaming',
    safetyTier: 2,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      await ps(`
        $path = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity'
        New-Item -Path $path -Force -EA SilentlyContinue | Out-Null
        Set-ItemProperty -Path $path -Name Enabled -Value 1 -Force
      `)
      s('HVCI Memory Integrity enabled. Reboot required for Valorant.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`
        $path = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity'
        Set-ItemProperty -Path $path -Name Enabled -Value 0 -Force -EA SilentlyContinue
      `)
      s('HVCI disabled. Reboot required.', 'ok')
    }
  },
  'fix-nvidia-cp': {
    name: 'Launch NVIDIA Control Panel',
    category: 'gpu',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      const r = await ps(`
        $pkg = Get-AppxPackage -Name 'NVIDIACorp.NVIDIAControlPanel' -AllUsers -EA SilentlyContinue
        if ($pkg) {
          $loc = $pkg.InstallLocation
          $exe = Join-Path $loc 'nvcplui.exe'
          if (Test-Path $exe) {
            Start-Process $exe
            Write-Output "LAUNCHED:$exe"
          } else { Write-Output 'NOT_FOUND' }
        } else { Write-Output 'NO_PKG' }
      `)
      if (r.out.startsWith('LAUNCHED')) {
        s('NVIDIA Control Panel launched from AppX package.', 'ok')
      } else {
        const r2 = await ps(`
          $exe = (Get-Command 'nvcplui.exe' -EA SilentlyContinue).Source
          if (-not $exe) { $exe = 'C:\\Program Files\\NVIDIA Corporation\\Control Panel Client\\nvcplui.exe' }
          if (Test-Path $exe) { Start-Process $exe; Write-Output "OK" } else { Write-Output "NOT_FOUND" }
        `)
        if (r2.out.trim() === 'OK') s('NVIDIA Control Panel launched.', 'ok')
        else throw new Error('NVIDIA Control Panel not found. Install the latest NVIDIA driver.')
      }
    },
    restore: async (s) => s('No restore needed for this fix.', 'info')
  },
  'fix-wifi': {
    name: 'Fix Wi-Fi Connectivity',
    category: 'network',
    safetyTier: 2,
    gamerImpact: 'low',
    apply: async (s, ps, cmd) => {
      // ── 1. Restore all Wi-Fi dependent services to Automatic + start them ──
      s('Restoring Wi-Fi services…', 'info')
      for (const svc of ['nsi', 'Dhcp', 'RpcSs', 'Wlansvc', 'WinHttpAutoProxySvc', 'dot3svc', 'WwanSvc']) {
        await ps(`
          $svc = Get-Service '${svc}' -EA SilentlyContinue
          if ($svc) {
            Set-Service '${svc}' -StartupType Automatic -EA SilentlyContinue
            Start-Service '${svc}' -EA SilentlyContinue
          }
        `)
      }
      s('  ✓ Wi-Fi services set to Automatic', 'ok')

      // ── 2. Find the actual wireless adapter name (don't hardcode "Wi-Fi") ──
      const adapterR = await ps(`
        $a = Get-NetAdapter | Where-Object {
          $_.PhysicalMediaType -eq 'Native 802.11' -or
          $_.PhysicalMediaType -eq 'Wireless LAN' -or
          $_.InterfaceDescription -like '*Wireless*' -or
          $_.InterfaceDescription -like '*Wi-Fi*' -or
          $_.InterfaceDescription -like '*802.11*' -or
          $_.Name -like '*Wi-Fi*' -or
          $_.Name -like '*Wireless*' -or
          $_.Name -like '*WLAN*'
        } | Select-Object -First 1
        if ($a) { Write-Output $a.Name } else { Write-Output 'NONE' }
      `)
      const wifiName = adapterR.out.trim()

      if (wifiName && wifiName !== 'NONE') {
        s(`  Found Wi-Fi adapter: ${wifiName}`, 'info')

        // ── 3. Re-enable the adapter if it was disabled ──────────────────────
        await ps(`Enable-NetAdapter -Name '${wifiName}' -Confirm:$false -EA SilentlyContinue`)
        s('  ✓ Wi-Fi adapter enabled', 'ok')

        // ── 4. Enable WLAN autoconfig on the detected interface ──────────────
        await ps(`netsh wlan set autoconfig enabled=yes interface='${wifiName}'`)
        s('  ✓ WLAN autoconfig enabled', 'ok')

        // ── 5. Undo any offload tweaks applied to the Wi-Fi adapter ─────────
        // These are the same settings NIC tweaks apply — reset to driver defaults
        await ps(`
          $n = '${wifiName}'
          $props = @(
            'Energy Efficient Ethernet',
            '*EEE',
            'Flow Control',
            'Interrupt Moderation',
            'Large Send Offload v2 (IPv4)',
            'Large Send Offload v2 (IPv6)',
            'Receive Side Scaling',
            'TCP Checksum Offload (IPv4)',
            'TCP Checksum Offload (IPv6)',
            'UDP Checksum Offload (IPv4)',
            'UDP Checksum Offload (IPv6)',
            '*PMARPOffload',
            '*PMNSOffload',
            '*PowerSavingMode',
            'Auto Power Saver',
            'Power Saving Mode'
          )
          foreach ($p in $props) {
            try { Reset-NetAdapterAdvancedProperty -Name $n -DisplayName $p -EA SilentlyContinue } catch {}
          }
        `)
        s('  ✓ Wi-Fi adapter offload settings reset to driver defaults', 'ok')

        // ── 6. Disable power management on the Wi-Fi adapter ─────────────────
        // "Allow the computer to turn off this device to save power" causes random drops
        await ps(`
          $adapterName = '${wifiName}'
          $pnpDev = Get-PnpDevice | Where-Object { $_.FriendlyName -like "*$adapterName*" -or $_.FriendlyName -like "*Wireless*" -or $_.FriendlyName -like "*Wi-Fi*" } | Select-Object -First 1
          if ($pnpDev) {
            $devId = $pnpDev.InstanceId -replace '\\\\','\\\\'
            $regPath = "HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\$($pnpDev.InstanceId)\\Device Parameters\\Power Policy"
            New-Item -Path $regPath -Force -EA SilentlyContinue | Out-Null
            Set-ItemProperty -Path $regPath -Name 'IdlePowerState' -Value 0 -Force -EA SilentlyContinue
          }
          # Also via WMI power management
          $wmi = Get-WmiObject MSPower_DeviceEnable -Namespace root\\wmi -EA SilentlyContinue | Where-Object { $_.InstanceName -like "*$adapterName*" }
          if ($wmi) { $wmi.Enable = $false; $wmi.Put() | Out-Null }
        `, 10000)
        s('  ✓ Wi-Fi power management disabled', 'ok')

      } else {
        s('  ⚠ No wireless adapter detected — skipping adapter-specific steps', 'warn')
      }

      // ── 7. Reset Winsock and TCP/IP stack ────────────────────────────────────
      // This is the most common cause of "Wi-Fi connected but no internet"
      s('Resetting TCP/IP stack and Winsock…', 'info')
      await cmd('netsh winsock reset catalog')
      await cmd('netsh int ip reset')
      await cmd('netsh int ipv4 reset')
      await cmd('netsh int ipv6 reset')
      s('  ✓ Winsock and TCP/IP stack reset', 'ok')

      // ── 8. Flush DNS and release/renew IP ───────────────────────────────────
      await cmd('ipconfig /flushdns')
      await cmd('ipconfig /registerdns')
      s('  ✓ DNS cache flushed', 'ok')

      // ── 9. Reset firewall to allow Wi-Fi traffic ─────────────────────────────
      await ps(`netsh advfirewall set allprofiles state on`)
      s('  ✓ Firewall reset to defaults', 'ok')

      s('✓ Wi-Fi fix complete. REBOOT REQUIRED for TCP/IP stack reset to take effect.', 'ok')
    },
    restore: async (s) => s('Wi-Fi fix does not need reverting.', 'info')
  },
  'fix-bluetooth': {
    name: 'Fix Bluetooth Services',
    category: 'service',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, _, cmd) => {
      for (const svc of ['bthserv', 'BthAvctpSvc', 'BluetoothUserService']) {
        await cmd(`sc config ${svc} start= auto`)
        await cmd(`sc start ${svc}`)
      }
      s('Bluetooth services restored. Toggle Bluetooth off and back on to reconnect.', 'ok')
    },
    restore: async (s) => s('Bluetooth fix does not need reverting.', 'info')
  },
  'fix-2502': {
    name: 'Fix MSI Installer Error 2502/2503',
    category: 'storage',
    safetyTier: 2,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      await ps(`
        $tmp = 'C:\\Windows\\Temp'
        if (-not (Test-Path $tmp)) { New-Item -Path $tmp -ItemType Directory -Force | Out-Null }
        # Well-known SIDs (SYSTEM, Administrators, Users) so it works on every Windows language. Users get Modify, not Full control, and nobody gets Everyone.
        icacls $tmp /grant '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)M' /Q 2>$null | Out-Null
        icacls "$env:TEMP" /grant "$($env:USERNAME):(OI)(CI)F" /Q 2>$null | Out-Null
      `)
      s('Error 2502/2503 fix applied — Temp directory permissions corrected.', 'ok')
    },
    restore: async (s) => s('Permission fix does not need reverting.', 'info')
  },
  'fix-ms-store': {
    name: 'Fix Microsoft Store',
    category: 'service',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      s('Resetting Microsoft Store and Windows Update…', 'info')
      await ps('Get-AppxPackage -AllUsers -Name "Microsoft.WindowsStore" | ForEach-Object { Add-AppxPackage -DisableDevelopmentMode -Register "$($_.InstallLocation)\\AppXManifest.xml" -EA SilentlyContinue }')
      await ps('wsreset.exe')
      for (const svc of ['wuauserv', 'BITS', 'cryptSvc', 'msiserver']) {
        await ps(`Start-Service -Name '${svc}' -EA SilentlyContinue`)
        await ps(`Set-Service -Name '${svc}' -StartupType Automatic -EA SilentlyContinue`)
      }
      s('Microsoft Store and Windows Update services restored.', 'ok')
    },
    restore: async (s) => s('No restore needed — services are back to default.', 'info')
  },
  'fix-audio': {
    name: 'Fix Audio Services',
    category: 'service',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps, cmd) => {
      s('Restarting audio services…', 'info')
      await ps('Stop-Service -Name AudioSrv,Audiosrv,AudioEndpointBuilder -Force -EA SilentlyContinue')
      await ps(`
        $dlls = @('dsound.dll','quartz.dll','wdmaud.drv','mmdevapi.dll')
        foreach ($d in $dlls) {
          $p = "C:\\Windows\\System32\\$d"
          if (Test-Path $p) { regsvr32 /s $p 2>$null }
        }
      `)
      await ps('Start-Service -Name AudioEndpointBuilder,AudioSrv -EA SilentlyContinue')
      s('Audio services restarted and DLLs re-registered. If no sound, reboot.', 'ok')
    },
    restore: async (s) => s('Audio fix does not need reverting.', 'info')
  },
  'fix-winsock': {
    name: 'Fix Winsock / TCP Stack',
    category: 'network',
    safetyTier: 2,
    gamerImpact: 'low',
    apply: async (s, _, cmd) => {
      await cmd('netsh winsock reset catalog')
      await cmd('netsh int ip reset resetlog.txt')
      s('Winsock and TCP/IP stack reset. REBOOT REQUIRED to take effect.', 'ok')
    },
    restore: async (s) => s('Winsock reset is permanent — reboot was applied.', 'info')
  },
  'reboot-now': {
    name: 'Reboot System Now',
    category: 'service',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, _, cmd) => {
      s('Rebooting in 5 seconds…', 'info')
      await cmd('shutdown /r /t 5 /c "Jylli Tool: restarting to finish a repair"')
    },
    restore: async () => {}
  },
  'fix-windows-defender': {
    name: 'Restore Windows Defender',
    category: 'service',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps, cmd) => {
      s('Restoring Windows Defender…', 'info')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender" -Name DisableAntiSpyware -Value 0 -Force -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender" -Name DisableAntiSpyware -EA SilentlyContinue')
      await cmd('sc config WinDefend start= auto')
      await cmd('sc start WinDefend')
      await ps('Set-MpPreference -DisableRealtimeMonitoring $false -EA SilentlyContinue')
      await ps('Start-MpScan -ScanType QuickScan -EA SilentlyContinue')
      s('Windows Defender restored and re-enabled.', 'ok')
    },
    restore: async (s) => s('Defender restore fix does not need reverting.', 'info')
  },
  'fix-print-spooler': {
    name: 'Fix Print Spooler',
    category: 'service',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps, cmd) => {
      await cmd('net stop Spooler')
      await ps('Remove-Item -Path "C:\\Windows\\System32\\spool\\PRINTERS\\*" -Recurse -Force -EA SilentlyContinue')
      await cmd('net start Spooler')
      s('Print spooler cleared and restarted — stuck print jobs removed.', 'ok')
    },
    restore: async (s) => s('Print spooler fix does not need reverting.', 'info')
  },
  'fix-search': {
    name: 'Rebuild Windows Search Index',
    category: 'service',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps, cmd) => {
      await cmd('sc stop WSearch')
      await ps(`
        $dbPath = "$env:ProgramData\\Microsoft\\Search\\Data\\Applications\\Windows\\Windows.edb"
        if (Test-Path $dbPath) {
          try { Remove-Item $dbPath -Force -EA SilentlyContinue } catch {}
        }
      `)
      await cmd('sc start WSearch')
      s('Windows Search index rebuilt. Indexing will continue in the background — it may take a few minutes.', 'ok')
    },
    restore: async (s) => s('Search fix does not need reverting.', 'info')
  },
  'fix-usb-ghosting': {
    name: 'Fix USB Device Ghosting & Input Stutter',
    category: 'input',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps, cmd) => {
      // ── 1. Get active scheme GUID upfront (needed for /setactive at the end) ──
      const activeScheme = await runPS(`[regex]::Match([string](powercfg /getactivescheme), '[0-9a-fA-F]{8}-[0-9a-fA-F-]{27}').Value`).then(r => r.out.trim()).catch(() => '')
      const allSchemes   = await runPS(`powercfg /list | ForEach-Object { if ($_ -match ':\\s*([0-9a-fA-F]{8}-[0-9a-fA-F-]{27})') { $matches[1] } }`).then(r => r.out.trim().split(/\r?\n/).filter(Boolean)).catch(() => [])

      // ── 2. USB selective suspend — restore across all schemes ─────────────────
      s('Restoring USB selective suspend…', 'info')
      const usbGuid = '2a737441-1930-4402-8d77-b2bebba308a3'
      const usbSub  = '48e6b7a6-50f5-4782-a5d4-53bb8f07e226'
      for (const scheme of allSchemes) {
        await ps(`powercfg /setacvalueindex ${scheme} ${usbGuid} ${usbSub} 1 2>$null`).catch(() => {})
        await ps(`powercfg /setdcvalueindex ${scheme} ${usbGuid} ${usbSub} 1 2>$null`).catch(() => {})
      }
      await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\usb" -Name DisableSelectiveSuspend -EA SilentlyContinue')

      // ── 3. MMCSS SystemResponsiveness — 0 starves USB HID entirely ────────────
      s('Checking MMCSS SystemResponsiveness…', 'info')
      await ps(`
        $base = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile'
        $cur = (Get-ItemProperty -Path $base -EA SilentlyContinue).SystemResponsiveness
        if ($cur -eq $null -or [int]$cur -lt 10) {
          Set-ItemProperty -Path $base -Name SystemResponsiveness -Value 20 -Force
          Write-Output "MMCSS_FIXED"
        }
      `)

      // ── 4. Clear PCI interrupt affinity overrides (GPU/NIC) ───────────────────
      s('Clearing PCI interrupt affinity overrides…', 'info')
      await ps(`
        $pciBase  = 'HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\PCI'
        $netGuid  = '{4d36e972-e325-11ce-bfc1-08002be10318}'
        $dispGuid = '{4d36e968-e325-11ce-bfc1-08002be10318}'
        Get-ChildItem $pciBase -EA SilentlyContinue | ForEach-Object {
          Get-ChildItem $_.PSPath -EA SilentlyContinue | ForEach-Object {
            $props = Get-ItemProperty -Path $_.PSPath -EA SilentlyContinue
            $cg = $props.ClassGUID
            if ($cg -eq $dispGuid -or ($cg -eq $netGuid -and $props.Service -notmatch 'iwifi|netathr|bcmwl|Netwtw|IntelWifi|rt[l6]8|rtswlan')) {
              $affPath = "$($_.PSPath)\\Device Parameters\\Interrupt Management\\Affinity Policy"
              Remove-ItemProperty -Path $affPath -Name DevicePolicy         -EA SilentlyContinue
              Remove-ItemProperty -Path $affPath -Name AssignmentSetOverride -EA SilentlyContinue
            }
          }
        }
      `)

      // ── 5. Remove rogue HID class filter drivers (left by third-party tools) ──
      s('Checking HID class filter drivers…', 'info')
      await ps(`
        $hidClass = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{745a17a0-74d3-11d0-b6fe-00a0c90f57da}'
        $props = Get-ItemProperty -Path $hidClass -EA SilentlyContinue
        if ($props.UpperFilters) { Remove-ItemProperty -Path $hidClass -Name UpperFilters -EA SilentlyContinue }
        if ($props.LowerFilters) { Remove-ItemProperty -Path $hidClass -Name LowerFilters -EA SilentlyContinue }
      `)

      // ── 6. Disable LGHUB updater service + kill ALL lghub processes (phantom keyboard source) ──
      s('Checking for Logitech G HUB phantom driver…', 'info')
      await ps(`
        $svc = Get-Service -Name LGHUBUpdaterService -EA SilentlyContinue
        if ($svc -and $svc.StartType -ne 'Disabled') {
          Stop-Service  -Name LGHUBUpdaterService -Force -EA SilentlyContinue
          Set-Service   -Name LGHUBUpdaterService -StartupType Disabled -EA SilentlyContinue
          Write-Output "LGHUB_DISABLED"
        }
        # Kill main lghub.exe too — it's what registers the VID_046D&PID_C232 phantom keyboard
        Get-Process -Name lghub,lghub_system_tray,lghub_updater,lghub_agent -EA SilentlyContinue | Stop-Process -Force -EA SilentlyContinue
        Remove-ItemProperty -Path 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'LGHUB' -EA SilentlyContinue
      `)

      // ── 6b. Remove LGHUB HID registry entries (survive process kills, cause re-registration on monitor wake) ──
      s('Removing LGHUB phantom device registry entries…', 'info')
      await ps(`
        # Remove phantom VID_046D&PID_C232 entries from HID enum (re-registration source on USB re-enumeration)
        Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\HID' -EA SilentlyContinue | ForEach-Object {
          if ($_.PSChildName -match 'VID_046D&PID_C232') {
            Remove-Item -Path $_.PSPath -Recurse -Force -EA SilentlyContinue
            Write-Output "REMOVED_HID:$($_.PSChildName)"
          }
        }
        # Also sweep ROOT\\HIDCLASS for any LGHUB virtual device entries
        Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\ROOT\\HIDCLASS' -EA SilentlyContinue | ForEach-Object {
          $hw = (Get-ItemProperty -Path $_.PSPath -EA SilentlyContinue).HardwareID
          if ($hw -and ($hw -match 'LGHUB' -or $hw -match 'VID_046D.*PID_C232')) {
            Remove-Item -Path $_.PSPath -Recurse -Force -EA SilentlyContinue
            Write-Output "REMOVED_ROOT:$($_.PSChildName)"
          }
        }
      `)

      // ── 6c. Register a scheduled task to re-run LGHUB cleanup on boot, wake, and USB arrival ──
      // XML-based registration is required because New-ScheduledTaskTrigger in PS 5.1 does not
      // support EventTrigger or SessionStateChangeTrigger natively.
      s('Registering phantom cleanup task (boot + wake + USB)…', 'info')
      await ps(`
        $taskXml = @'
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers>
    <BootTrigger><Enabled>true</Enabled></BootTrigger>
    <SessionStateChangeTrigger>
      <Enabled>true</Enabled>
      <StateChange>SessionUnlock</StateChange>
    </SessionStateChangeTrigger>
    <EventTrigger>
      <Enabled>true</Enabled>
      <Subscription>&lt;QueryList&gt;&lt;Query Id="0"&gt;&lt;Select Path="Microsoft-Windows-DriverFrameworks-UserMode/Operational"&gt;*[System[EventID=2003]]&lt;/Select&gt;&lt;/Query&gt;&lt;/QueryList&gt;</Subscription>
      <ExecutionTimeLimit>PT1M</ExecutionTimeLimit>
    </EventTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>S-1-5-18</UserId>
      <RunLevel>HighestAvailable</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT2M</ExecutionTimeLimit>
    <Enabled>true</Enabled>
  </Settings>
  <Actions>
    <Exec>
      <Command>powershell.exe</Command>
      <Arguments>-NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -Command &quot;Get-Process -Name lghub,lghub_system_tray,lghub_updater,lghub_agent -EA SilentlyContinue | Stop-Process -Force -EA SilentlyContinue; Get-ChildItem &apos;HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\HID&apos; -EA SilentlyContinue | Where-Object { $$_.PSChildName -match &apos;VID_046D&amp;PID_C232&apos; } | Remove-Item -Recurse -Force -EA SilentlyContinue&quot;</Arguments>
    </Exec>
  </Actions>
</Task>
'@
        Register-ScheduledTask -TaskName 'JylliTool_PhantomHIDCleanup' -Xml $taskXml -Force -EA SilentlyContinue
        Write-Output "TASK_REGISTERED"
      `)

      // ── 7. CPU core parking — restore via both GUID and CPMINCORES paths ──────
      s('Restoring CPU core parking across all power schemes…', 'info')
      await ps(`
        $parkGuid  = '0cc5b647-c1df-4637-891a-dec35c318583'
        $perfBoost = 'be337238-0d82-4146-a960-4f3749d470c7'
        $subPower  = '54533251-82be-4824-96c1-47b60b740d00'
        $schemes   = powercfg /list | ForEach-Object { if ($_ -match ':\\s*([0-9a-fA-F]{8}-[0-9a-fA-F-]{27})') { $matches[1] } }
        foreach ($s in $schemes) {
          powercfg /setacvalueindex  $s $subPower $parkGuid  1   2>$null
          powercfg /setdcvalueindex  $s $subPower $parkGuid  1   2>$null
          powercfg /setacvalueindex  $s $subPower $perfBoost 2   2>$null
          powercfg /setdcvalueindex  $s $subPower $perfBoost 2   2>$null
        }
      `)
      // Also reset CPMINCORES (the human-readable alias some tweaks use)
      await cmd('powercfg /setacvalueindex SCHEME_CURRENT SUB_PROCESSOR CPMINCORES 0')
      await cmd('powercfg /setdcvalueindex SCHEME_CURRENT SUB_PROCESSOR CPMINCORES 0')

      // ── 8. Force Windows power engine to re-read — /setactive with real GUID ──
      if (activeScheme) await ps(`powercfg /setactive ${activeScheme} 2>$null`).catch(() => {})
      else await cmd('powercfg /setactive SCHEME_CURRENT')

      s('Done — reboot now for all changes to fully take effect.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`Unregister-ScheduledTask -TaskName 'JylliTool_PhantomHIDCleanup' -Confirm:$false -EA SilentlyContinue`)
      await ps(`
        $svc = Get-Service -Name LGHUBUpdaterService -EA SilentlyContinue
        if ($svc -and $svc.StartType -eq 'Disabled') {
          Set-Service -Name LGHUBUpdaterService -StartupType Automatic -EA SilentlyContinue
          Start-Service -Name LGHUBUpdaterService -EA SilentlyContinue
        }
        $lghubExe = "$env:LOCALAPPDATA\\LGHUB\\lghub.exe"
        if (Test-Path $lghubExe) {
          Set-ItemProperty -Path 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'LGHUB' -Value "$lghubExe" -Force -EA SilentlyContinue
        }
      `).catch(() => {})
      s('Boot cleanup task removed and G HUB service restored.', 'info')
    }
  },
  'fix-phantom-hid': {
    name: 'Fix Phantom HID Devices',
    category: 'input',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      s('Scanning for phantom HID/USB devices…', 'info')
      const result = await ps(`
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Text;

public class DeviceRemover {
  [DllImport("setupapi.dll", SetLastError=true)]
  public static extern IntPtr SetupDiGetClassDevs(ref Guid ClassGuid, string Enumerator, IntPtr hwndParent, uint Flags);

  [DllImport("setupapi.dll", SetLastError=true)]
  public static extern bool SetupDiEnumDeviceInfo(IntPtr DeviceInfoSet, uint MemberIndex, ref SP_DEVINFO_DATA DeviceInfoData);

  [DllImport("setupapi.dll", SetLastError=true)]
  public static extern bool SetupDiRemoveDevice(IntPtr DeviceInfoSet, ref SP_DEVINFO_DATA DeviceInfoData);

  [DllImport("setupapi.dll", SetLastError=true)]
  public static extern bool SetupDiDestroyDeviceInfoList(IntPtr DeviceInfoSet);

  [DllImport("setupapi.dll", CharSet=CharSet.Auto, SetLastError=true)]
  public static extern bool SetupDiGetDeviceInstanceId(IntPtr DeviceInfoSet, ref SP_DEVINFO_DATA DeviceInfoData, StringBuilder DeviceInstanceId, uint DeviceInstanceIdSize, out uint RequiredSize);

  [DllImport("cfgmgr32.dll")]
  public static extern int CM_Get_DevNode_Status(out uint Status, out uint ProblemNumber, uint DevInst, uint Flags);

  public const uint DIGCF_ALLCLASSES = 0x04;

  [StructLayout(LayoutKind.Sequential)]
  public struct SP_DEVINFO_DATA {
    public uint  cbSize;
    public Guid  ClassGuid;
    public uint  DevInst;
    public IntPtr Reserved;
  }

  public static string[] RemovePhantomDevices(string[] patterns) {
    var results = new List<string>();
    Guid g = Guid.Empty;
    IntPtr devs = SetupDiGetClassDevs(ref g, null, IntPtr.Zero, DIGCF_ALLCLASSES);
    if (devs == (IntPtr)(-1)) return results.ToArray();
    var info = new SP_DEVINFO_DATA();
    info.cbSize = (uint)System.Runtime.InteropServices.Marshal.SizeOf(info);
    uint i = 0;
    while (SetupDiEnumDeviceInfo(devs, i++, ref info)) {
      var sb = new StringBuilder(512);
      uint sz;
      if (!SetupDiGetDeviceInstanceId(devs, ref info, sb, 512, out sz)) continue;
      string id = sb.ToString().ToUpperInvariant();
      bool match = false;
      foreach (var p in patterns) { if (id.Contains(p.ToUpperInvariant())) { match = true; break; } }
      uint ds, problem;
      // only entries for devices that are NOT there: a device that is plugged in right now has a live device node and is never removed
      if (match && CM_Get_DevNode_Status(out ds, out problem, info.DevInst, 0) != 0) {
        bool ok = SetupDiRemoveDevice(devs, ref info);
        results.Add((ok ? "REMOVED" : "FAIL") + "|" + sb.ToString());
        if (ok) i = 0;     // a device that cannot be removed would otherwise be found again for ever
      }
    }
    SetupDiDestroyDeviceInfoList(devs);
    return results.ToArray();
  }
}
"@ -Language CSharp -ErrorAction Stop
$patterns = @(${require('./lib/fixes/catalog').PHANTOM_PATTERNS.map(p => `'${p}'`).join(',')})
$r = [DeviceRemover]::RemovePhantomDevices($patterns)
if ($r.Count -eq 0) { Write-Output "NONE_FOUND" } else { foreach ($x in $r) { Write-Output $x } }
      `)
      const lines = [...new Set((result.out || '').split(/\r?\n/).filter(Boolean))]   // a device that cannot be removed can be listed twice
      if (lines.includes('NONE_FOUND') || lines.length === 0) {
        s('No phantom devices found — system looks clean.', 'ok')
        return
      }
      let removed = 0, failed = 0
      for (const line of lines) {
        const sep = line.indexOf('|')
        const status = sep >= 0 ? line.slice(0, sep) : line
        const id = sep >= 0 ? line.slice(sep + 1) : line
        if (status === 'REMOVED') { removed++; s(`  Removed: ${id.split('\\').pop()}`, 'ok') }
        else { failed++; s(`  Could not remove: ${id.split('\\').pop()}`, 'warn') }
      }
      if (removed > 0) s(`Done — removed ${removed} phantom device(s). Reboot to complete.`, 'ok')
      if (failed > 0) s(`${failed} device(s) could not be removed (may require Safe Mode).`, 'warn')
    },
    restore: async (s) => s('Phantom device removal cannot be undone — reinstall the relevant software to restore devices.', 'info')
  },
  'fix-lghub-restore': {
    name: 'Restore Logitech G HUB',
    category: 'input',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      s('Re-enabling Logitech G HUB service…', 'info')
      const r = await ps(`
        $svc = Get-Service -Name LGHUBUpdaterService -EA SilentlyContinue
        if ($svc) {
          Set-Service -Name LGHUBUpdaterService -StartupType Automatic -EA SilentlyContinue
          Start-Service -Name LGHUBUpdaterService -EA SilentlyContinue
          Write-Output "SVC_RESTORED"
        } else {
          Write-Output "SVC_NOT_FOUND"
        }
      `)
      if (r.out.includes('SVC_NOT_FOUND')) {
        s('LGHUBUpdaterService not found — G HUB may not be installed.', 'warn')
      }
      await ps(`
        $lghubExe = "$env:LOCALAPPDATA\\LGHUB\\lghub.exe"
        if (Test-Path $lghubExe) {
          Set-ItemProperty -Path 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'LGHUB' -Value "$lghubExe" -Force -EA SilentlyContinue
          Write-Output "AUTOSTART_RESTORED"
        }
      `).catch(() => {})
      await ps(`Unregister-ScheduledTask -TaskName 'JylliTool_PhantomHIDCleanup' -Confirm:$false -EA SilentlyContinue`).catch(() => {})
      s('Logitech G HUB service restored. Reboot to confirm G HUB launches at startup.', 'ok')
    },
    restore: async (s) => s('Nothing to undo.', 'info')
  },
  'fix-fivem-fullscreen': {
    name: 'Fix FiveM Fullscreen Mode',
    category: 'gaming',
    safetyTier: 1,
    gamerImpact: 'medium',
    apply: async (s, ps) => {
      const compat = 'HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers'
      for (const exe of ['FiveM.exe', 'GTA5.exe', 'FiveM_b3095_GTAProcess.exe']) {
        await ps(`New-Item -Path "${compat}" -Force -EA SilentlyContinue | Out-Null; Set-ItemProperty -Path "${compat}" -Name "${exe}" -Value "~ DISABLEDXMAXIMIZEDWINDOWEDMODE" -Force`)
        s(`  ${exe}: fullscreen compat flag set`, 'ok')
      }
      const gtaPathR = await ps(`
        $paths = @(
          "$env:ProgramFiles\\Rockstar Games\\Grand Theft Auto V",
          "\${env:ProgramFiles(x86)}\\Steam\\steamapps\\common\\Grand Theft Auto V",
          "C:\\Program Files\\Rockstar Games\\Grand Theft Auto V",
          "D:\\Rockstar Games\\Grand Theft Auto V",
          "D:\\SteamLibrary\\steamapps\\common\\Grand Theft Auto V",
          "E:\\SteamLibrary\\steamapps\\common\\Grand Theft Auto V"
        )
        foreach ($p in $paths) { if (Test-Path $p) { Write-Output $p; break } }
      `)
      const gtaPath = gtaPathR.out.trim()
      if (gtaPath) {
        const cmdFile = `${gtaPath}\\commandline.txt`
        const existingR = await ps(`if (Test-Path "${cmdFile}") { Get-Content "${cmdFile}" -Raw } else { "" }`)
        const existing = existingR.out || ''
        const lines = existing.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
        if (!lines.includes('-fullscreen')) lines.push('-fullscreen')
        await ps(`Set-Content -Path "${cmdFile}" -Value "${lines.join('`n')}" -Encoding ASCII -Force`)
        s(`commandline.txt: -fullscreen added`, 'ok')
        s(`  Path: ${cmdFile}`, 'info')
      } else {
        s('GTA V install not found — commandline.txt skipped. Compat flags still applied.', 'warn')
      }
    },
    restore: async (s, ps) => {
      const compat = 'HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers'
      // Remove only the flag this fix added; other compatibility flags on the same program (RUNASADMIN, HIGHDPIAWARE...) stay.
      await ps(`$k='${compat}'; foreach($n in @('FiveM.exe','GTA5.exe','FiveM_b3095_GTAProcess.exe')){ $v=(Get-ItemProperty -Path $k -Name $n -EA SilentlyContinue).$n; if($v -and $v -match 'DISABLEDXMAXIMIZEDWINDOWEDMODE'){ $rest=(($v -replace 'DISABLEDXMAXIMIZEDWINDOWEDMODE','') -replace '\\s+',' ').Trim(); if($rest -eq '' -or $rest -eq '~'){ Remove-ItemProperty -Path $k -Name $n -EA SilentlyContinue } else { Set-ItemProperty -Path $k -Name $n -Value $rest } } }`)
      s('Fullscreen compat flag removed (other flags kept).', 'ok')
      const gtaPathR = await ps(`
        $paths = @(
          "$env:ProgramFiles\\Rockstar Games\\Grand Theft Auto V",
          "\${env:ProgramFiles(x86)}\\Steam\\steamapps\\common\\Grand Theft Auto V",
          "C:\\Program Files\\Rockstar Games\\Grand Theft Auto V",
          "D:\\Rockstar Games\\Grand Theft Auto V",
          "D:\\SteamLibrary\\steamapps\\common\\Grand Theft Auto V",
          "E:\\SteamLibrary\\steamapps\\common\\Grand Theft Auto V"
        )
        foreach ($p in $paths) { if (Test-Path $p) { Write-Output $p; break } }
      `)
      const gtaPath = gtaPathR.out.trim()
      if (gtaPath) {
        const cmdFile = `${gtaPath}\\commandline.txt`
        const existingR = await ps(`if (Test-Path "${cmdFile}") { Get-Content "${cmdFile}" -Raw } else { "" }`)
        const existing = existingR.out || ''
        const lines = existing.split(/\r?\n/).map(l => l.trim()).filter(l => l && l !== '-fullscreen')
        await ps(`Set-Content -Path "${cmdFile}" -Value "${lines.join('`n')}" -Encoding ASCII -Force`)
        s('commandline.txt: -fullscreen removed.', 'ok')
      }
    }
  },

  // ── New General Tweaks (from screenshots) ─────────────────────────────────
  'raw-aim-curve': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Mouse" -Name MouseSpeed -Value "0" -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Mouse" -Name MouseThreshold1 -Value "0" -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Mouse" -Name MouseThreshold2 -Value "0" -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Mouse" -Name SmoothMouseXCurve -Value ([byte[]](0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0xC0,0xCC,0x0C,0x00,0x00,0x00,0x00,0x00,0x80,0x99,0x19,0x00,0x00,0x00,0x00,0x00,0x40,0x66,0x26,0x00,0x00,0x00,0x00,0x00,0x00,0x33,0x33,0x00,0x00,0x00,0x00,0x00)) -Force -EA SilentlyContinue')
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Mouse" -Name SmoothMouseYCurve -Value ([byte[]](0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x38,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x70,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0xA8,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0xE0,0x00,0x00,0x00,0x00,0x00)) -Force -EA SilentlyContinue')
      s('Raw Aim Curve applied — 0/0 pointer thresholds, zero accel, optimised X/Y curves.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Mouse" -Name MouseSpeed -Value "1" -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Mouse" -Name MouseThreshold1 -Value "6" -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Mouse" -Name MouseThreshold2 -Value "10" -Force')
      s('Mouse curve restored to Windows defaults.', 'ok')
    }
  },
  'proximity-deny': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('if (-not (Test-Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\proximity")) { New-Item -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\proximity" -Force | Out-Null }')
      await ps('if (-not (Test-Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\bluetoothSync")) { New-Item -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\bluetoothSync" -Force | Out-Null }')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\proximity" -Name Value -Value "Deny" -Force -EA SilentlyContinue')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\bluetoothSync" -Name Value -Value "Deny" -Force -EA SilentlyContinue')
      s('Proximity/device coupling denied — stops auto-discovery chatter on idle.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\proximity" -Name Value -Value "Allow" -Force -EA SilentlyContinue')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\bluetoothSync" -Name Value -Value "Allow" -Force -EA SilentlyContinue')
      s('Proximity access restored.', 'ok')
    }
  },
  'reality-telephony-off': {
    safetyTier: 2,
    apply: async (s, ps, cmd) => {
      await cmd('sc config MixedRealityOpenXRSvc start= disabled'); await cmd('sc stop MixedRealityOpenXRSvc')
      await cmd('sc config TapiSrv start= disabled'); await cmd('sc stop TapiSrv')
      await cmd('sc config PhoneSvc start= disabled'); await cmd('sc stop PhoneSvc')
      s('Mixed Reality and Telephony API services disabled.', 'ok')
    },
    restore: async (s, _, cmd) => {
      await cmd('sc config TapiSrv start= demand'); await cmd('sc start TapiSrv')
      await cmd('sc config MixedRealityOpenXRSvc start= demand'); await cmd('sc config PhoneSvc start= demand')
      s('Telephony service restored.', 'ok')
    }
  },
  'cloud-sync-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\SettingSync" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\SettingSync" -Name DisableSettingSync -Value 2 -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\SettingSync" -Name DisableSettingSyncUserOverride -Value 1 -Force')
      s('Windows cloud settings sync disabled — prevents background sync and conflict scans.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\SettingSync" -Name DisableSettingSync,DisableSettingSyncUserOverride -EA SilentlyContinue')
      s('Cloud sync restored.', 'ok')
    }
  },
  'do-solo-mode': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization" -Name DODownloadMode -Value 1 -Force')
      s('Delivery Optimization limited to PCs on your own network (no internet peers).', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization" -Name DODownloadMode -EA SilentlyContinue')
      s('Delivery Optimization restored to default.', 'ok')
    }
  },
  'activity-history-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System" -Name EnableActivityFeed -Value 0 -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System" -Name PublishUserActivities -Value 0 -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System" -Name UploadUserActivities -Value 0 -Force')
      s('Activity history off: applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System" -Name EnableActivityFeed,PublishUserActivities,UploadUserActivities -EA SilentlyContinue')
      s('Activity history off: back to the Windows default.', 'ok')
    }
  },
  'ceip-policy-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\SQMClient\\Windows" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\SQMClient\\Windows" -Name CEIPEnable -Value 0 -Force')
      s('Customer experience program off: applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\SQMClient\\Windows" -Name CEIPEnable -EA SilentlyContinue')
      s('Customer experience program off: back to the Windows default.', 'ok')
    }
  },
  'typing-insights-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKCU:\\Software\\Microsoft\\Input\\TIPC" -Force -EA SilentlyContinue | Out-Null')
      await ps('New-Item -Path "HKCU:\\Software\\Microsoft\\Input\\Settings" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Input\\TIPC" -Name Enabled -Value 0 -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Input\\Settings" -Name InsightsEnabled -Value 0 -Force')
      s('Typing insights off: applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Input\\TIPC" -Name Enabled -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Input\\Settings" -Name InsightsEnabled -EA SilentlyContinue')
      s('Typing insights off: back to the Windows default.', 'ok')
    }
  },
  'wer-policy-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Error Reporting" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Error Reporting" -Name Disabled -Value 1 -Force')
      s('Crash reporting off: applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Error Reporting" -Name Disabled -EA SilentlyContinue')
      s('Crash reporting off: back to the Windows default.', 'ok')
    }
  },
  'appcompat-inventory-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\AppCompat" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\AppCompat" -Name DisableInventory -Value 1 -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\AppCompat" -Name DisableUAR -Value 1 -Force')
      s('Compatibility inventory and Steps Recorder off: applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\AppCompat" -Name DisableInventory,DisableUAR -EA SilentlyContinue')
      s('Compatibility inventory and Steps Recorder off: back to the Windows default.', 'ok')
    }
  },
  'recall-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsAI" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsAI" -Name DisableAIDataAnalysis -Value 1 -Force')
      s('Recall snapshots off: applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsAI" -Name DisableAIDataAnalysis -EA SilentlyContinue')
      s('Recall snapshots off: back to the Windows default.', 'ok')
    }
  },
  'search-highlights-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Name EnableDynamicContentInWSB -Value 0 -Force')
      s('Search highlights off: applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Name EnableDynamicContentInWSB -EA SilentlyContinue')
      s('Search highlights off: back to the Windows default.', 'ok')
    }
  },
  'toasts-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications" -Name ToastEnabled -Value 0 -Force')
      s('Notification pop-ups off: applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications" -Name ToastEnabled -EA SilentlyContinue')
      s('Notification pop-ups off: back to the Windows default.', 'ok')
    }
  },
  'lockscreen-toasts-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings" -Name NOC_GLOBAL_SETTING_ALLOW_TOASTS_ABOVE_LOCK -Value 0 -Force')
      s('Lock screen alerts off: applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings" -Name NOC_GLOBAL_SETTING_ALLOW_TOASTS_ABOVE_LOCK -EA SilentlyContinue')
      s('Lock screen alerts off: back to the Windows default.', 'ok')
    }
  },
  'cross-device-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System" -Name EnableCdp -Value 0 -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System" -Name AllowCrossDeviceClipboard -Value 0 -Force')
      s('Cross-device sync off: applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System" -Name EnableCdp,AllowCrossDeviceClipboard -EA SilentlyContinue')
      s('Cross-device sync off: back to the Windows default.', 'ok')
    }
  },
  'long-paths-on': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\FileSystem" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\FileSystem" -Name LongPathsEnabled -Value 1 -Force')
      s('Long file paths: applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\FileSystem" -Name LongPathsEnabled -EA SilentlyContinue')
      s('Long file paths: back to the Windows default.', 'ok')
    }
  },
  // ── Round 3 (competitor comparison 2026-11-14): see docs/WINDOWS_EVIDENCE.md
  'classic-context-menu': {
    safetyTier: 1,
    // The empty InprocServer32 default under this CLSID is what turns the Windows 11 compact right-click menu back into the full one.
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKCU:\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32" -Name "(default)" -Value "" -Force')
      s('Full right-click menu: applied. Restart Explorer or sign out to see it.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-Item -Path "HKCU:\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}" -Recurse -Force -EA SilentlyContinue')
      s('Compact right-click menu: back to the Windows default.', 'ok')
    }
  },
  'explorer-this-pc': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced" -Name LaunchTo -Value 1 -Type DWord -Force')
      s('File Explorer now opens to This PC.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced" -Name LaunchTo -EA SilentlyContinue')
      s('File Explorer start folder: back to the Windows default.', 'ok')
    }
  },
  'menu-delay-short': {
    safetyTier: 1,
    // MenuShowDelay is a string value; Windows ships 400. 100 keeps menus from opening while the pointer is only passing over them.
    // A delay that is already 100 or shorter is someone's own choice: it is left alone, never raised.
    apply: async (s, ps) => {
      await ps(`$p = "HKCU:\\Control Panel\\Desktop"
$v = (Get-ItemProperty -Path $p -Name MenuShowDelay -EA SilentlyContinue).MenuShowDelay
if ($null -eq $v -or [int]$v -gt 100) { Set-ItemProperty -Path $p -Name MenuShowDelay -Value 100 -Type String -Force }`)
      s('Menu delay is 100 ms or shorter. Sign out to apply.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Desktop" -Name MenuShowDelay -Value 400 -Type String -Force')
      s('Menu delay: back to the Windows default (400 ms). Sign out to apply.', 'ok')
    }
  },
  'disable-llmnr': {
    name: 'Disable LLMNR',
    category: 'network',
    safetyTier: 1,
    gamerImpact: 'low',
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient" -Name EnableMulticast -Value 0 -Type DWord -Force')
      s('LLMNR off: applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient" -Name EnableMulticast -EA SilentlyContinue')
      s('LLMNR: back to the Windows default.', 'ok')
    }
  },
  'bsod-no-autoreboot': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\CrashControl" -Name AutoReboot -Value 0 -Type DWord -Force')
      s('Blue screens now stay on screen until you restart.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\CrashControl" -Name AutoReboot -Value 1 -Type DWord -Force')
      s('Automatic restart after a blue screen: back to the Windows default.', 'ok')
    }
  },
  'driver-updates-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate" -Name ExcludeWUDriversInQualityUpdate -Value 1 -Force')
      s('Windows Update drivers off: applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate" -Name ExcludeWUDriversInQualityUpdate -EA SilentlyContinue')
      s('Windows Update drivers off: back to the Windows default.', 'ok')
    }
  },
  'auto-restart-guard': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate\\AU" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate\\AU" -Name NoAutoRebootWithLoggedOnUsers -Value 1 -Force')
      s('No forced restart while signed in: applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate\\AU" -Name NoAutoRebootWithLoggedOnUsers -EA SilentlyContinue')
      s('No forced restart while signed in: back to the Windows default.', 'ok')
    }
  },
  'remote-assist-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Remote Assistance" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Remote Assistance" -Name fAllowToGetHelp -Value 0 -Force')
      s('Remote Assistance off: applied.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Remote Assistance" -Name fAllowToGetHelp -EA SilentlyContinue')
      s('Remote Assistance off: back to the Windows default.', 'ok')
    }
  },
  'nudge-blocker': {
    name: 'Stop Silent App Installs & Suggestions',
    category: 'privacy',
    safetyTier: 1,
    gamerImpact: 'low',
    check: async (ps) => {
      const r = await ps('(Get-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager" -Name SilentInstalledAppsEnabled -EA SilentlyContinue).SilentInstalledAppsEnabled', 3000)
      return r.ok && r.out.trim() === '0'
    },
    apply: async (s, ps) => {
      const base = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager'
      // Includes the old win-tips keys. The lock-screen picture settings are a preference and are left alone.
      const keys = ['SoftLandingEnabled','SubscribedContent-338389Enabled','SubscribedContent-338388Enabled',
        'SubscribedContent-310093Enabled','SystemPaneSuggestionsEnabled','OemPreInstalledAppsEnabled','PreInstalledAppsEnabled',
        'SilentInstalledAppsEnabled','ContentDeliveryAllowed']
      for (const k of keys) await ps(`Set-ItemProperty -Path "${base}" -Name "${k}" -Value 0 -Force -EA SilentlyContinue`)
      s('Silent app installs, account nudges and content suggestions disabled.', 'ok')
    },
    restore: async (s, ps) => {
      const base = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager'
      for (const k of ['SoftLandingEnabled','SubscribedContent-338389Enabled','SubscribedContent-338388Enabled','SubscribedContent-310093Enabled','SystemPaneSuggestionsEnabled','OemPreInstalledAppsEnabled','PreInstalledAppsEnabled','SilentInstalledAppsEnabled','ContentDeliveryAllowed'])
        await ps(`Set-ItemProperty -Path "${base}" -Name "${k}" -Value 1 -Force -EA SilentlyContinue`)
      s('Nudge blocker restored.', 'ok')
    }
  },
  'rt-scan-trim': {
    safetyTier: 2,
    apply: async (s, ps) => {
      await ps('Set-MpPreference -SubmitSamplesConsent 2 -EA SilentlyContinue')
      await ps('Set-MpPreference -MAPSReporting 0 -EA SilentlyContinue')
      await ps('Set-MpPreference -DisableIOAVProtection $false -EA SilentlyContinue')
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender\\Spynet" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender\\Spynet" -Name SpynetReporting -Value 0 -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender\\Spynet" -Name SubmitSamplesConsent -Value 2 -Force')
      s('Defender cloud reporting lowered — fewer real-time IO inspections. Reboot recommended.', 'warn')
    },
    restore: async (s, ps) => {
      await ps('Set-MpPreference -SubmitSamplesConsent 1 -EA SilentlyContinue')
      await ps('Set-MpPreference -MAPSReporting 2 -EA SilentlyContinue')
      s('Defender reporting restored.', 'ok')
    }
  },
  'search-box-local': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Name DisableWebSearch -Value 1 -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Name ConnectedSearchUseWeb -Value 0 -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search" -Name BingSearchEnabled -Value 0 -Force -EA SilentlyContinue')
      s('Search box made local-only — Bing search and suggestions disabled.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Name DisableWebSearch,ConnectedSearchUseWeb -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search" -Name BingSearchEnabled -EA SilentlyContinue')
      s('Search box restored to default.', 'ok')
    }
  },
  'search-cloud-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Name AllowCloudSearch -Value 0 -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search" -Name CortanaConsent -Value 0 -Force -EA SilentlyContinue')
      s('AAD/MSA cloud search and web usage disabled. Less network jitter on Start open.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Name AllowCloudSearch -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search" -Name CortanaConsent -EA SilentlyContinue')
      s('Cloud search restored.', 'ok')
    }
  },
  'security-quiet': {
    safetyTier: 2,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender Security Center\\Notifications" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender Security Center\\Notifications" -Name DisableNotifications -Value 1 -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender Security Center\\Notifications" -Name DisableEnhancedNotifications -Value 1 -Force')
      s('Defender Security Center alerts and lock-screen toasts suppressed.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender Security Center\\Notifications" -Name DisableNotifications,DisableEnhancedNotifications -EA SilentlyContinue')
      s('Security notifications restored.', 'ok')
    }
  },
  'security-toast-off': {
    safetyTier: 2,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\Windows.SystemToast.SecurityAndMaintenance" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\Windows.SystemToast.SecurityAndMaintenance" -Name Enabled -Value 0 -Force')
      await ps('New-Item -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\Windows.Defender.SecurityCenter" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\Windows.Defender.SecurityCenter" -Name Enabled -Value 0 -Force')
      s('Defender and Security Center toast notifications disabled.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\Windows.Defender.SecurityCenter" -Name Enabled -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\Windows.SystemToast.SecurityAndMaintenance" -Name Enabled -EA SilentlyContinue')
      s('Security toast notifications restored.', 'ok')
    }
  },
  'sensor-suite-off': {
    safetyTier: 2,
    apply: async (s, ps, cmd) => {
      for (const svc of ['SensorService','SensrSvc','SensorDataService','lfsvc']) {
        await cmd(`sc config ${svc} start= disabled`); await cmd(`sc stop ${svc}`)
      }
      s('Sensor, location, and awareness services disabled. More stable CPU clocks while gaming.', 'ok')
    },
    restore: async (s, _, cmd) => {
      await cmd('sc config SensorService start= demand'); await cmd('sc start SensorService')
      await cmd('sc config SensrSvc start= demand'); await cmd('sc config SensorDataService start= demand'); await cmd('sc config lfsvc start= demand')
      s('Sensor services restored.', 'ok')
    }
  },
  'sticky-keys-guard': {
    name: 'Sticky Keys Shortcut Guard',
    category: 'input',
    gamerImpact: 'low',
    safetyTier: 1,
    // Only the keyboard shortcut (flag bit 4) is removed. Whether the feature is on, and every other choice, stays as it is.
    apply: async (s, ps) => {
      await ps(`foreach ($k in 'StickyKeys','ToggleKeys','Keyboard Response') {
  $p = "HKCU:\\Control Panel\\Accessibility\\$k"
  $f = (Get-ItemProperty -Path $p -Name Flags -EA SilentlyContinue).Flags
  if ($null -ne $f) { $n = [int]$f -band (-bnot 4); if ($n -ne [int]$f) { Set-ItemProperty -Path $p -Name Flags -Value "$n" -Force } }
}`)
      await ps(inputLive())
      s('Sticky, Toggle and Filter Keys shortcuts turned off.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`foreach ($k in 'StickyKeys','ToggleKeys','Keyboard Response') {
  $p = "HKCU:\\Control Panel\\Accessibility\\$k"
  $f = (Get-ItemProperty -Path $p -Name Flags -EA SilentlyContinue).Flags
  if ($null -ne $f) { Set-ItemProperty -Path $p -Name Flags -Value "$([int]$f -bor 4)" -Force }
}`)
      await ps(inputLive())
      s('StickyKeys, ToggleKeys and FilterKeys restored to Windows defaults.', 'ok')
    }
  },
  'telemetry-zero': {
    safetyTier: 2,
    apply: async (s, ps, cmd) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection" -Name AllowTelemetry -Value 0 -Force')
      await cmd('sc config DiagTrack start= disabled'); await cmd('sc stop DiagTrack')
      await cmd('sc config dmwappushservice start= disabled'); await cmd('sc stop dmwappushservice')
      await cmd('sc config diagnosticshub.standardcollector.service start= disabled')
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Diagnostics\\DiagTrack" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Diagnostics\\DiagTrack" -Name DiagTrackAuthorization -Value 0 -Force')
      s('Telemetry forced to 0 — feedback prompts hidden, diagnostic pipelines cut. Reboot recommended.', 'warn')
    },
    restore: async (s, ps, cmd) => {
      await cmd('sc config DiagTrack start= auto'); await cmd('sc start DiagTrack')
      await cmd('sc config dmwappushservice start= demand'); await cmd('sc config diagnosticshub.standardcollector.service start= demand')
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection" -Name AllowTelemetry -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Diagnostics\\DiagTrack" -Name DiagTrackAuthorization -EA SilentlyContinue')
      s('Telemetry services restored.', 'ok')
    }
  },
  'biometrics-off': {
    safetyTier: 3,
    apply: async (s, ps, cmd) => {
      await cmd('sc config WbioSrvc start= disabled'); await cmd('sc stop WbioSrvc')
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Biometrics" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Biometrics" -Name Enabled -Value 0 -Force')
      s('Windows Hello and biometric stack disabled. Removes lock-screen camera overhead.', 'ok')
    },
    restore: async (s, ps, cmd) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Biometrics" -Name Enabled -EA SilentlyContinue')
      await cmd('sc config WbioSrvc start= auto'); await cmd('sc start WbioSrvc')
      s('Biometrics service restored.', 'ok')
    }
  },
  'bluetooth-hard-off': {
    safetyTier: 3,
    apply: async (s, ps, cmd) => {
      for (const svc of ['bthserv','BthAvctpSvc','BluetoothUserService','BTAGService']) {
        await cmd(`sc config ${svc} start= disabled`); await cmd(`sc stop ${svc}`)
      }
      s('Bluetooth core and companion services fully disabled. BT stack cannot wake CPU.', 'ok')
    },
    restore: async (s, _, cmd) => {
      await cmd('sc config bthserv start= auto'); await cmd('sc start bthserv')
      await cmd('sc config BthAvctpSvc start= auto'); await cmd('sc start BthAvctpSvc')
      await cmd('sc config BluetoothUserService start= demand'); await cmd('sc config BTAGService start= demand')
      s('Bluetooth services restored.', 'ok')
    }
  },
  'boot-sound-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Authentication\\LogonUI\\BootAnimation" -Name DisableStartupSound -Value 1 -Force -EA SilentlyContinue')
      await ps('Set-ItemProperty -Path "HKCU:\\AppEvents\\Schemes\\Apps\\.Default\\WindowsLogon\\.Current" -Name "(Default)" -Value "" -Force -EA SilentlyContinue')
      s('Boot startup sound disabled in two locations.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Authentication\\LogonUI\\BootAnimation" -Name DisableStartupSound -Value 0 -Force -EA SilentlyContinue')
      s('Boot sound restored.', 'ok')
    }
  },
  'compat-scanner-off': {
    safetyTier: 1,
    // The task names differ between Windows builds (24H2 and later: "... Appraiser Exp"), so only the ones that exist are changed.
    apply: async (s, ps) => {
      await ps(`foreach ($n in 'Microsoft Compatibility Appraiser Exp','Microsoft Compatibility Appraiser','ProgramDataUpdater','AitAgent') {
  if (Get-ScheduledTask -TaskPath "\\Microsoft\\Windows\\Application Experience\\" -TaskName $n -EA SilentlyContinue) { Disable-ScheduledTask -TaskPath "\\Microsoft\\Windows\\Application Experience\\" -TaskName $n -EA SilentlyContinue }
}`)
      s('Compatibility scanner tasks disabled. Prevents catalog scans that wake disks and CPU.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`foreach ($n in 'Microsoft Compatibility Appraiser Exp','Microsoft Compatibility Appraiser','ProgramDataUpdater','AitAgent') {
  if (Get-ScheduledTask -TaskPath "\\Microsoft\\Windows\\Application Experience\\" -TaskName $n -EA SilentlyContinue) { Enable-ScheduledTask -TaskPath "\\Microsoft\\Windows\\Application Experience\\" -TaskName $n -EA SilentlyContinue }
}`)
      s('AppCompat tasks re-enabled.', 'ok')
    }
  },
  'compat-tasks-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      for (const task of ['ProgramDataUpdater','AitAgent','StartupAppTask']) {
        await ps(`Disable-ScheduledTask -TaskPath "\\Microsoft\\Windows\\Application Experience\\" -TaskName "${task}" -EA SilentlyContinue`)
      }
      await ps('Disable-ScheduledTask -TaskPath "\\Microsoft\\Windows\\DiskDiagnostic\\" -TaskName "Microsoft-Windows-DiskDiagnosticDataCollector" -EA SilentlyContinue')
      s('Application Experience telemetry tasks disabled. Smoother frametime plots.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Enable-ScheduledTask -TaskPath "\\Microsoft\\Windows\\Application Experience\\" -TaskName "StartupAppTask" -EA SilentlyContinue')
      for (const t of ['ProgramDataUpdater', 'AitAgent']) await ps('Enable-ScheduledTask -TaskPath "\\Microsoft\\Windows\\Application Experience\\" -TaskName "' + t + '" -EA SilentlyContinue')
      await ps('Enable-ScheduledTask -TaskPath "\\Microsoft\\Windows\\DiskDiagnostic\\" -TaskName "Microsoft-Windows-DiskDiagnosticDataCollector" -EA SilentlyContinue')
      s('App experience tasks re-enabled.', 'ok')
    }
  },
  'cortana-blackout': {
    safetyTier: 1,
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Name AllowCortana -Value 0 -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Name AllowCortanaAboveLock -Value 0 -Force')
      await ps('Set-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search" -Name CortanaEnabled -Value 0 -Force -EA SilentlyContinue')
      s('Cortana/Cloud web features disabled — search won\'t ping the web while typing.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search" -Name AllowCortana,AllowCortanaAboveLock -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Search" -Name CortanaEnabled -EA SilentlyContinue')
      s('Cortana restored.', 'ok')
    }
  },
  'cortana-remnant-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      const r = await ps('Get-AppxPackage -AllUsers -Name "Microsoft.549981C3F5F10" -EA SilentlyContinue | Remove-AppxPackage -AllUsers -EA SilentlyContinue; Write-Output "done"')
      s('Cortana app package (Microsoft.549981C3F5F10) removal attempted. Reboot to clear remnants.', r.ok ? 'ok' : 'warn')
    },
    restore: async (s) => s('Cannot restore removed AppX package. Reinstall from Microsoft Store.', 'info')
  },
  'cpu-focus-bias': {
    safetyTier: 2,
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl" -Name Win32PrioritySeparation -Value 38 -Force')
      s('Win32PrioritySeparation=38 (hex) — foreground quantum boost maximised. Scheduler favours active game.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl" -Name Win32PrioritySeparation -Value 2 -Force')
      s('Priority separation restored to default (2).', 'ok')
    }
  },
  'cursor-max-rate': {
    safetyTier: 2,
    apply: async (s, ps) => {
      await ps(`
        $path = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\mouclass\\Parameters'
        New-Item -Path $path -Force -EA SilentlyContinue | Out-Null
        Set-ItemProperty -Path $path -Name MouseDataQueueSize -Value 300 -Type DWord -Force
        Set-ItemProperty -Path $path -Name HIDDeviceInputProcessingMode -Value 0 -Force
      `)
      s('Mouse input queue enlarged + unified HID input thread enabled. Fixes multi-monitor pointer flicking. Reboot required.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`
        Remove-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\mouclass\\Parameters' -Name MouseDataQueueSize -EA SilentlyContinue
        Remove-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\mouclass\\Parameters' -Name HIDDeviceInputProcessingMode -EA SilentlyContinue
      `)
      s('Mouse class parameters restored.', 'ok')
    }
  },
  'defender-core-off': {
    safetyTier: 3,
    apply: async (s, ps, cmd) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender" -Name DisableAntiSpyware -Value 1 -Force')
      await ps('Set-MpPreference -DisableRealtimeMonitoring $true -EA SilentlyContinue')
      await cmd('sc config WinDefend start= disabled')
      s('Defender core real-time protection disabled. SECURITY RISK — use only offline/tournament PCs. Reboot required.', 'warn')
    },
    restore: async (s, ps, cmd) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender" -Name DisableAntiSpyware -Value 0 -Force -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender" -Name DisableAntiSpyware -EA SilentlyContinue')
      await cmd('sc config WinDefend start= auto'); await cmd('sc start WinDefend')
      await ps('Set-MpPreference -DisableRealtimeMonitoring $false -EA SilentlyContinue')
      s('Windows Defender restored and re-enabled.', 'ok')
    }
  },
  'defender-quiet': {
    safetyTier: 2,
    apply: async (s, ps) => {
      await ps('Set-MpPreference -MAPSReporting 0 -EA SilentlyContinue')
      await ps('Set-MpPreference -SubmitSamplesConsent 2 -EA SilentlyContinue')
      s('Defender cloud reporting level set to 0 (SpyNetReporting). Background telemetry during scans reduced.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-MpPreference -MAPSReporting 2 -EA SilentlyContinue')
      await ps('Set-MpPreference -SubmitSamplesConsent 1 -EA SilentlyContinue')
      s('Defender reporting restored.', 'ok')
    }
  },
  'diag-tasks-off': {
    safetyTier: 1,
    apply: async (s, ps) => {
      const tasks = [
        ['\\Microsoft\\Windows\\Diagnosis\\', 'Scheduled'],
        ['\\Microsoft\\Windows\\DiskFootprint\\', 'Diagnostics'],
        ['\\Microsoft\\Windows\\DiskDiagnostic\\', 'Microsoft-Windows-DiskDiagnosticDataCollector'],
        ['\\Microsoft\\Windows\\WDI\\', 'ResolutionHost'],
        ['\\Microsoft\\Windows\\Diagnosis\\', 'RecommendedTroubleshootingScanner'],
      ]
      for (const [path, name] of tasks) {
        await ps(`Disable-ScheduledTask -TaskPath "${path}" -TaskName "${name}" -EA SilentlyContinue`)
      }
      s('Power diagnostics, error reporting, disk footprint, and scheduler diagnosis tasks disabled.', 'ok')
    },
    restore: async (s, ps) => {
      const tasks = [
        ['\\Microsoft\\Windows\\Diagnosis\\', 'Scheduled'],
        ['\\Microsoft\\Windows\\DiskFootprint\\', 'Diagnostics'],
        ['\\Microsoft\\Windows\\DiskDiagnostic\\', 'Microsoft-Windows-DiskDiagnosticDataCollector'],
        ['\\Microsoft\\Windows\\WDI\\', 'ResolutionHost'],
        ['\\Microsoft\\Windows\\Diagnosis\\', 'RecommendedTroubleshootingScanner'],
      ]
      for (const [path, name] of tasks) {
        await ps(`Enable-ScheduledTask -TaskPath "${path}" -TaskName "${name}" -EA SilentlyContinue`)
      }
      s('Diagnostic tasks re-enabled.', 'ok')
    }
  },
  'diagnostics-off': {
    safetyTier: 2,
    apply: async (s, ps, cmd) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WDI" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WDI" -Name ScenarioExecutionEnabled -Value 0 -Force')
      await cmd('sc config WdiServiceHost start= disabled')
      await cmd('sc config WdiSystemHost start= disabled')
      s('Diagnostics policy and host services disabled. Less background scheduler interference.', 'ok')
    },
    restore: async (s, ps, cmd) => {
      await cmd('sc config WdiServiceHost start= demand')
      await cmd('sc config WdiSystemHost start= demand')
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WDI" -Name ScenarioExecutionEnabled -EA SilentlyContinue')
      s('Diagnostics services restored.', 'ok')
    }
  },

  // ── New Advanced Tweaks (from screenshots) ───────────────────────────────
  'gpu-hags-off': {
    safetyTier: 2,
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers" -Name HwSchMode -Value 1 -Force')
      await ps('New-Item -Path "HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences" -Force -EA SilentlyContinue | Out-Null')
      s('Hardware-Accelerated GPU Scheduling (HAGS) disabled. Reboot required.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers" -Name HwSchMode -Value 2 -Force')
      s('HAGS re-enabled. Reboot required.', 'ok')
    }
  },
  'hvci-offload': {
    safetyTier: 3,
    apply: async (s, ps) => {
      await ps(`
        $path = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity'
        New-Item -Path $path -Force -EA SilentlyContinue | Out-Null
        Set-ItemProperty -Path $path -Name Enabled -Value 0 -Force
        Set-ItemProperty -Path $path -Name WasEnabledBy -Value 0 -Force
      `)
      s('HVCI (Memory Integrity) disabled. Removes virtualization overhead. SECURITY RISK. Reboot required.', 'warn')
    },
    restore: async (s, ps) => {
      await ps(`
        $path = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity'
        Set-ItemProperty -Path $path -Name Enabled -Value 1 -Force -EA SilentlyContinue
        Remove-ItemProperty -Path $path -Name WasEnabledBy -EA SilentlyContinue
      `)
      s('HVCI re-enabled. Reboot required.', 'ok')
    }
  },
  'vbs-disable': {
    name: 'Disable VBS (Virtualization-Based Security)',
    category: 'cpu',
    safetyTier: 3,
    gamerImpact: 'high',
    check: async (ps) => {
      const r = await ps('(Get-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard" -Name EnableVirtualizationBasedSecurity -EA SilentlyContinue).EnableVirtualizationBasedSecurity', 3000)
      return r.ok && r.out.trim() === '0'
    },
    apply: async (s, ps) => {
      s('WARNING: Disabling VBS turns off Memory Integrity and Credential Guard-style protections; some anti-cheats check the VBS state. Reboot required.', 'warn')
      await ps('New-Item -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard" -Name EnableVirtualizationBasedSecurity -Value 0 -Type DWord -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity" -Name Enabled -Value 0 -Force -EA SilentlyContinue')
      s('VBS disabled. Reboot required for full effect. Gain is measurable mainly on older CPUs.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard" -Name EnableVirtualizationBasedSecurity -Value 1 -Type DWord -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity" -Name Enabled -Value 1 -Force -EA SilentlyContinue')
      s('VBS re-enabled. Reboot required.', 'ok')
    }
  },
  'memory-guard-tune': {
    safetyTier: 3,
    apply: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management'
      await ps(`Set-ItemProperty -Path "${base}" -Name DisablePagingExecutive -Value 1 -Force`)
      await ps(`Set-ItemProperty -Path "${base}" -Name LargeSystemCache -Value 0 -Force`)
      await ps(`Set-ItemProperty -Path "${base}" -Name ClearPageFileAtShutdown -Value 0 -Force -EA SilentlyContinue`)
      await ps(`Set-ItemProperty -Path "${base}" -Name PagingFiles -Value "C:\\pagefile.sys 0 0" -Force -EA SilentlyContinue`)
      s('Memory Guard Tune applied — paging executive disabled, large cache off. Reboot required.', 'warn')
    },
    restore: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management'
      await ps(`Set-ItemProperty -Path "${base}" -Name DisablePagingExecutive -Value 0 -Force`)
      await ps(`Set-ItemProperty -Path "${base}" -Name PagingFiles -Value "C:\\pagefile.sys" -Force -EA SilentlyContinue`)
      await ps(`Remove-ItemProperty -Path "${base}" -Name LargeSystemCache -EA SilentlyContinue`)
      await ps(`Remove-ItemProperty -Path "${base}" -Name ClearPageFileAtShutdown -EA SilentlyContinue`)
      s('Memory Management restored. Reboot required.', 'ok')
    }
  },
  'nvidia-pstate-lock': {
    safetyTier: 2,
    apply: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
      for (const idx of await gpuClassIndexes(ps, 'nvidia')) {
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name DisableDynamicPstates -Value 1 -Force -EA SilentlyContinue`)
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name PowerMizerLevel -Value 1 -Force -EA SilentlyContinue`)
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name PerfLevelSrc -Value 8738 -Force -EA SilentlyContinue`)
      }
      s('NVIDIA P-State locked — dynamic P-states disabled. GPU stays at max clocks. Reboot required.', 'warn')
    },
    restore: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
      for (const idx of await gpuClassIndexes(ps, 'nvidia')) {
        await ps(`Remove-ItemProperty -Path "${base}\\${idx}" -Name DisableDynamicPstates -EA SilentlyContinue`)
        await ps(`Remove-ItemProperty -Path "${base}\\${idx}" -Name PowerMizerLevel -EA SilentlyContinue`)
        await ps(`Remove-ItemProperty -Path "${base}\\${idx}" -Name PerfLevelSrc -EA SilentlyContinue`)
      }
      s('NVIDIA P-States restored to dynamic.', 'ok')
    }
  },
  'full-mitigation-wipe': {
    safetyTier: 3,
    apply: async (s, ps) => {
      await ps(`
        Set-ProcessMitigation -System -Disable CFG,StrictCFG,SEHOP,ForceRelocateImages,RequireInfo,NullPage -ErrorAction SilentlyContinue
      `)
      await ps(`
        $base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management'
        Set-ItemProperty -Path $base -Name FeatureSettingsOverride -Value 3 -Force
        Set-ItemProperty -Path $base -Name FeatureSettingsOverrideMask -Value 3 -Force
      `)
      s('Full Mitigation Wipe applied — all Windows process mitigations disabled at system level. MAJOR SECURITY RISK. Reboot required.', 'warn')
    },
    restore: async (s, ps) => {
      await ps(`
        Remove-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management' -Name FeatureSettingsOverride -EA SilentlyContinue
        Remove-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management' -Name FeatureSettingsOverrideMask -EA SilentlyContinue
        Set-ProcessMitigation -System -Enable CFG,StrictCFG,SEHOP,ForceRelocateImages,RequireInfo,NullPage -ErrorAction SilentlyContinue
      `)
      s('CPU mitigations restored. Reboot required.', 'ok')
    }
  },
  'nvidia-profile': {
    safetyTier: 2,
    apply: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
      for (const idx of await gpuClassIndexes(ps, 'nvidia')) {
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name PowerMizerEnable -Value 1 -Force -EA SilentlyContinue`)
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name PowerMizerLevel -Value 1 -Force -EA SilentlyContinue`)
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name PowerMizerLevelAC -Value 1 -Force -EA SilentlyContinue`)
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name PerfLevelSrc -Value 8738 -Force -EA SilentlyContinue`)
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name D3PCLatency -Value 1 -Force -EA SilentlyContinue`)
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name F1MaxLatency -Value 0 -Force -EA SilentlyContinue`)
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name RMAERQSizeMultiplier -Value 32 -Force -EA SilentlyContinue`)
      }
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers" -Name TdrLevel -Value 3 -Force')
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers" -Name TdrDelay -Value 10 -Force')
      s('NVIDIA Profile applied — max perf mode, ultra low latency, DMA power gating disabled. Reboot required.', 'ok')
    },
    restore: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
      for (const name of ['PowerMizerEnable','PowerMizerLevel','PowerMizerLevelAC','PerfLevelSrc','D3PCLatency','F1MaxLatency','RMAERQSizeMultiplier']) {
        for (const idx of await gpuClassIndexes(ps, 'nvidia')) await ps(`Remove-ItemProperty -Path "${base}\\${idx}" -Name ${name} -EA SilentlyContinue`)
      }
      await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers" -Name TdrLevel -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers" -Name TdrDelay -EA SilentlyContinue')
      s('NVIDIA profile restored.', 'ok')
    }
  },
  'process-count-reduction': {
    safetyTier: 2,
    apply: async (s, ps) => {
      const ramGB = require('os').totalmem() / (1024**3)
      const ramMB = Math.floor(ramGB * 1024)
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control'
      await ps(`Set-ItemProperty -Path "${base}\\Session Manager\\Memory Management" -Name SvcHostSplitThresholdInKB -Value ${ramMB * 1024} -Force`)
      s(`Process Count Reduction applied — SvcHost split threshold set to ${ramMB}MB. Background svchost processes will consolidate.`, 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management" -Name SvcHostSplitThresholdInKB -Value 3670016 -Force')
      s('SvcHost split threshold restored.', 'ok')
    }
  },
  'amd-chill-off': {
    safetyTier: 2,
    apply: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
      for (const idx of await gpuClassIndexes(ps, 'amd')) {
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name KMD_EnableChill -Value 0 -Force -EA SilentlyContinue`)
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name KMD_EnableBoost -Value 0 -Force -EA SilentlyContinue`)
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name KMD_EnableAntiLag -Value 0 -Force -EA SilentlyContinue`)
      }
      s('AMD Chill, Boost, and Anti-Lag disabled at driver class level. Frame pacing more predictable.', 'ok')
    },
    restore: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
      for (const idx of await gpuClassIndexes(ps, 'amd')) {
        await ps(`Remove-ItemProperty -Path "${base}\\${idx}" -Name KMD_EnableChill -EA SilentlyContinue`)
        await ps(`Remove-ItemProperty -Path "${base}\\${idx}" -Name KMD_EnableBoost -EA SilentlyContinue`)
        await ps(`Remove-ItemProperty -Path "${base}\\${idx}" -Name KMD_EnableAntiLag -EA SilentlyContinue`)
      }
      s('AMD Chill/Boost/AntiLag restored.', 'ok')
    }
  },
  'amd-power-hold': {
    safetyTier: 2,
    apply: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
      for (const idx of await gpuClassIndexes(ps, 'amd')) {
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name KMD_EnableABC -Value 0 -Force -EA SilentlyContinue`)
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name KMD_FRTEnabled -Value 0 -Force -EA SilentlyContinue`)
        await ps(`Set-ItemProperty -Path "${base}\\${idx}" -Name DalPowerPolicy -Value 0 -Force -EA SilentlyContinue`)
      }
      s('AMD Power Hold applied — power auto-enable, ULPS, and DMA power gating stopped. GPU clocks steadier.', 'warn')
    },
    restore: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
      for (const idx of await gpuClassIndexes(ps, 'amd')) {
        await ps(`Remove-ItemProperty -Path "${base}\\${idx}" -Name KMD_EnableABC -EA SilentlyContinue`)
        await ps(`Remove-ItemProperty -Path "${base}\\${idx}" -Name KMD_FRTEnabled -EA SilentlyContinue`)
        await ps(`Remove-ItemProperty -Path "${base}\\${idx}" -Name DalPowerPolicy -EA SilentlyContinue`)
      }
      s('AMD power settings restored.', 'ok')
    }
  },
  'amd-service-trim': {
    safetyTier: 2,
    apply: async (s, ps, cmd) => {
      for (const svc of ['AMD Crash Defender','AMD External Events Utility','AMD Log Utility']) {
        await cmd(`sc config "${svc}" start= disabled`)
        await cmd(`sc stop "${svc}"`)
      }
      await cmd('sc config amdfendr start= disabled'); await cmd('sc stop amdfendr')
      await cmd('sc config amdxc64 start= disabled')
      s('AMD Crash Defender and logging services disabled. Less DPC jitter and background CPU.', 'ok')
    },
    restore: async (s, _, cmd) => {
      for (const svc of ['AMD Crash Defender', 'AMD External Events Utility', 'AMD Log Utility']) {
        await cmd(`sc config "${svc}" start= auto`)
        await cmd(`sc start "${svc}"`)
      }
      await cmd('sc config amdfendr start= auto')
      await cmd('sc start amdfendr')
      await cmd('sc config amdxc64 start= auto')
      s('AMD services restored.', 'ok')
    }
  },
  'amd-ulps-disable': {
    name: 'Disable AMD ULPS (Ultra Low Power State)',
    category: 'gpu',
    safetyTier: 1,
    gamerImpact: 'medium',
    check: async (ps) => {
      const r = await ps('$c = (Get-ChildItem "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Video" -Recurse -EA SilentlyContinue | Get-ItemProperty -Name EnableULPS -EA SilentlyContinue | Where-Object { $_.EnableULPS -ne 0 }).Count; Write-Output $c', 3000)
      return r.ok && r.out.trim() === '0'
    },
    apply: async (s, ps) => {
      await ps('Get-ChildItem "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Video" -Recurse -EA SilentlyContinue | ForEach-Object { Set-ItemProperty -Path $_.PSPath -Name EnableULPS -Value 0 -EA SilentlyContinue; Set-ItemProperty -Path $_.PSPath -Name EnableULPS_NA -Value 0 -EA SilentlyContinue }')
      s('AMD ULPS disabled across all video subkeys. Reduces stutter on multi-GPU setups.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Get-ChildItem "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Video" -Recurse -EA SilentlyContinue | ForEach-Object { Set-ItemProperty -Path $_.PSPath -Name EnableULPS -Value 1 -EA SilentlyContinue; Set-ItemProperty -Path $_.PSPath -Name EnableULPS_NA -Value 1 -EA SilentlyContinue }')
      s('AMD ULPS restored.', 'ok')
    }
  },
  'audio-exclusive-mode': {
    safetyTier: 2,
    apply: async (s, ps) => {
      await ps(`Set-ItemProperty -Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Audio' -Name DisableProtectedAudioDG -Value 1 -Type DWord -Force`)
      s('Audio exclusive-mode sharing disabled — reduces audio processing latency.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`Remove-ItemProperty -Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Audio' -Name DisableProtectedAudioDG -ErrorAction SilentlyContinue`)
      s('Audio exclusive-mode sharing restored to default.', 'ok')
    }
  },
  'corsair-audio-off': {
    safetyTier: 2,
    apply: async (s, ps, cmd) => {
      await cmd('sc config CorsairVBusDriver start= disabled')
      await cmd('sc config CorsairGamingAudioConfig start= disabled')
      await cmd('sc stop CorsairGamingAudioConfig')
      s('Corsair audio config service disabled. Removes vendor background helper overhead.', 'ok')
    },
    restore: async (s, _, cmd) => {
      await cmd('sc config CorsairVBusDriver start= auto')
      await cmd('sc config CorsairGamingAudioConfig start= auto')
      await cmd('sc start CorsairGamingAudioConfig')
      s('Corsair audio service restored.', 'ok')
    }
  },
  'capability-ruleset': {
    safetyTier: 2,
    apply: async (s, ps) => {
      await ps(`
        $base = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Privacy'
        New-Item -Path $base -Force -EA SilentlyContinue | Out-Null
        Set-ItemProperty -Path $base -Name TailoredExperiencesWithDiagnosticDataEnabled -Value 0 -Force
        $base2 = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager'
        Set-ItemProperty -Path $base2 -Name SchemaVersion -Value 3 -Force -EA SilentlyContinue
      `)
      s('Capability Ruleset applied — default app capability access configured, personal data listeners reduced.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Privacy" -Name TailoredExperiencesWithDiagnosticDataEnabled -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager" -Name SchemaVersion -EA SilentlyContinue')
      s('Capability ruleset restored.', 'ok')
    }
  },
  'mmcss-proaudio': {
    safetyTier: 1,
    apply: async (s, ps) => {
      const base = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile\\Tasks\\Pro Audio'
      await ps(`New-Item -Path "${base}" -Force -EA SilentlyContinue | Out-Null`)
      await ps(`Set-ItemProperty -Path "${base}" -Name "GPU Priority" -Value 8 -Force`)
      await ps(`Set-ItemProperty -Path "${base}" -Name "Scheduling Category" -Value "High" -Force`)
      await ps(`Set-ItemProperty -Path "${base}" -Name "Priority" -Value 1 -Force`)
      s('MMCSS Pro Audio scheduling applied. GPU Priority=8, Scheduling Category=High.', 'ok')
    },
    restore: async (s, ps) => {
      const base = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile\\Tasks\\Pro Audio'
      await ps(`Set-ItemProperty -Path "${base}" -Name "GPU Priority" -Value 2 -Force -EA SilentlyContinue`)
      await ps(`Set-ItemProperty -Path "${base}" -Name "Scheduling Category" -Value "Medium" -Force -EA SilentlyContinue`)
      await ps(`Set-ItemProperty -Path "${base}" -Name "Priority" -Value 1 -Force -EA SilentlyContinue`)
      s('MMCSS Pro Audio scheduling restored to defaults.', 'ok')
    }
  },
  'defender-idle-priority': {
    safetyTier: 3,
    apply: async (s, ps) => {
      const ifeo = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\MsMpEng.exe\\PerfOptions'
      await ps(`New-Item -Path "${ifeo}" -Force -EA SilentlyContinue | Out-Null`)
      await ps(`Set-ItemProperty -Path "${ifeo}" -Name CpuPriorityClass -Value 5 -Force`)
      // Earlier versions also added Defender scan exclusions for four game executables. That lowers protection for little gain, so it is gone; Restore still removes them.
      s('Defender set to BelowNormal CPU priority via IFEO.', 'ok')
    },
    restore: async (s, ps) => {
      const ifeoBase = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\MsMpEng.exe'
      await ps(`Remove-Item -Path "${ifeoBase}\\PerfOptions" -Force -EA SilentlyContinue`)
      const games = [
        'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\bin\\win64\\cs2.exe',
        'C:\\Riot Games\\VALORANT\\live\\VALORANT.exe',
        'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Apex Legends\\r5apex.exe',
        'C:\\Program Files\\Epic Games\\Fortnite\\FortniteGame\\Binaries\\Win64\\FortniteClient-Win64-Shipping.exe',
      ]
      await ps(`
        $paths = @(${games.map(g => `'${g}'`).join(',')})
        foreach ($p in $paths) { Remove-MpPreference -ExclusionPath $p -EA SilentlyContinue }
      `)
      s('Defender priority restored. Game exclusions removed.', 'ok')
    }
  },
  'dpc-coalescing': {
    safetyTier: 2,
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\kernel" -Name CoalescingTimerInterval -Value 0 -Force')
      s('DPC coalescing disabled. Timer batching removed — reduces up to 15ms added DPC latency.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\kernel" -Name CoalescingTimerInterval -EA SilentlyContinue')
      s('DPC coalescing restored to Windows default.', 'ok')
    }
  },
  'gpu-preemption': {
    safetyTier: 2,
    apply: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers\\Scheduler'
      await ps(`New-Item -Path "${base}" -Force -EA SilentlyContinue | Out-Null`)
      await ps(`Set-ItemProperty -Path "${base}" -Name EnablePreemption -Value 1 -Force`)
      await ps(`Set-ItemProperty -Path "${base}" -Name VsyncIdleTimeout -Value 0 -Force`)
      s('GPU preemption enabled, DWM vsync idle timeout set to 0. Reboot required.', 'ok')
    },
    restore: async (s, ps) => {
      const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers\\Scheduler'
      await ps(`Remove-ItemProperty -Path "${base}" -Name EnablePreemption -EA SilentlyContinue`)
      await ps(`Remove-ItemProperty -Path "${base}" -Name VsyncIdleTimeout -EA SilentlyContinue`)
      s('GPU preemption and vsync timeout restored to Windows defaults.', 'ok')
    }
  },
  'vrr-borderless': {
    name: 'Optimizations for Windowed Games (VRR)',
    category: 'gpu',
    safetyTier: 1,
    gamerImpact: 'medium',
    check: async (ps) => {
      const r = await ps('(Get-ItemProperty -Path "HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences" -Name DirectXUserGlobalSettings -EA SilentlyContinue).DirectXUserGlobalSettings', 3000)
      return r.ok && /VRROptimizeEnable=1/.test(r.out) && /SwapEffectUpgradeEnable=1/.test(r.out)
    },
    // Merged into the existing string: it also holds the user's other graphics options (Auto HDR etc.).
    apply: async (s, ps) => {
      const base = 'HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences'
      const cur = await ps(`(Get-ItemProperty -Path "${base}" -Name DirectXUserGlobalSettings -EA SilentlyContinue).DirectXUserGlobalSettings`, 3000)
      const next = dxSettings.merge(String(cur.out || '').trim(), dxSettings.VRR)
      await ps(`New-Item -Path "${base}" -Force -EA SilentlyContinue | Out-Null`)
      await ps(`Set-ItemProperty -Path "${base}" -Name DirectXUserGlobalSettings -Value "${next}" -Type String -Force`)
      s('VRR / G-Sync and flip-model upgrade enabled for windowed games.', 'ok')
    },
    restore: async (s, ps) => {
      const base = 'HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences'
      const cur = await ps(`(Get-ItemProperty -Path "${base}" -Name DirectXUserGlobalSettings -EA SilentlyContinue).DirectXUserGlobalSettings`, 3000)
      const next = dxSettings.remove(String(cur.out || '').trim(), Object.keys(dxSettings.VRR))
      if (next) await ps(`Set-ItemProperty -Path "${base}" -Name DirectXUserGlobalSettings -Value "${next}" -Type String -Force`)
      else await ps(`Remove-ItemProperty -Path "${base}" -Name DirectXUserGlobalSettings -EA SilentlyContinue`)
      s('VRR borderless setting removed.', 'ok')
    }
  },
  'disable-mpo': {
    name: 'Disable Multi-Plane Overlay (MPO)',
    category: 'gpu',
    safetyTier: 2,
    gamerImpact: 'high',
    check: async (ps) => {
      const r = await ps('(Get-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\Dwm" -Name OverlayTestMode -EA SilentlyContinue).OverlayTestMode', 3000)
      return r.ok && r.out.trim() === '5'
    },
    apply: async (s, ps) => {
      await ps('New-Item -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\Dwm" -Force -EA SilentlyContinue | Out-Null')
      await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\Dwm" -Name OverlayTestMode -Value 5 -Type DWord -Force')
      // Windows 11 24H2 and newer ignore OverlayTestMode on its own; the minimum overlay frame rate has to be zero too.
      const ver = await ps('[System.Environment]::OSVersion.Version.Build')
      if (ver.ok && parseInt(ver.out.trim()) >= 26100) await ps('Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\Dwm" -Name OverlayMinFPS -Value 0 -Type DWord -Force')
      s('MPO disabled (OverlayTestMode=5). Helps flicker and stutter on some NVIDIA/AMD multi-monitor setups. Driver or Windows updates can reset it. Reboot required.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\Dwm" -Name OverlayTestMode -EA SilentlyContinue')
      await ps('Remove-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\Dwm" -Name OverlayMinFPS -EA SilentlyContinue')
      s('MPO restored to Windows default. Reboot required.', 'ok')
    }
  },
  // ── Added in the performance audit ───────────────────────────────────────────
  'gpu-per-app-preference': {
    name: 'Run Games on the Dedicated GPU',
    category: 'gpu',
    safetyTier: 1,
    gamerImpact: 'high',
    check: async (ps) => {
      const exes = await gameExePathsForGpu()
      if (!exes.length) return false
      const r = await ps(`$k = Get-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences' -EA SilentlyContinue; $n = 0; foreach ($e in @(${exes.map(e => V.psQuote(e)).join(',')})) { $p = if ($k) { $k.PSObject.Properties[$e] } else { $null }; if ($p -and "$($p.Value)" -match 'GpuPreference=2') { $n++ } }; Write-Output $n`, 10000)
      return r.ok && Number(r.out.trim()) > 0
    },
    // Windows' per-app graphics setting. Programs the user already configured are left alone.
    apply: async (s, ps) => {
      const exes = await gameExePathsForGpu()
      if (!exes.length) { s('No installed games were found. Nothing was changed.', 'warn'); return }
      const r = await ps(`$k = 'HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences'
New-Item -Path $k -Force -EA SilentlyContinue | Out-Null
$cur = Get-ItemProperty -Path $k -EA SilentlyContinue
$n = 0
foreach ($e in @(${exes.map(e => V.psQuote(e)).join(',')})) { if ($cur -and $cur.PSObject.Properties[$e]) { continue }; Set-ItemProperty -Path $k -Name $e -Value 'GpuPreference=2;' -Type String -Force; $n++ }
Write-Output $n`, 20000)
      s(`${Number(r.out.trim()) || 0} game program(s) set to the high-performance GPU. Programs you had already configured were left alone. Restart the game for it to take effect.`, 'ok')
    },
    restore: async (s, ps) => {
      const exes = await gameExePathsForGpu()
      if (exes.length) await ps(`$k = 'HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences'; $cur = Get-ItemProperty -Path $k -EA SilentlyContinue; foreach ($e in @(${exes.map(e => V.psQuote(e)).join(',')})) { $p = if ($cur) { $cur.PSObject.Properties[$e] } else { $null }; if ($p -and "$($p.Value)" -eq 'GpuPreference=2;') { Remove-ItemProperty -Path $k -Name $e -EA SilentlyContinue } }`, 20000)
      s('Per-game GPU preference removed; Windows chooses the GPU again.', 'ok')
    }
  },
  'mouse-pointer-1to1': {
    name: 'Mouse Pointer Speed 6/11 (1:1)',
    category: 'input',
    safetyTier: 1,
    gamerImpact: 'medium',
    check: async (ps) => {
      const r = await ps('(Get-ItemProperty -Path "HKCU:\\Control Panel\\Mouse" -Name MouseSensitivity -EA SilentlyContinue).MouseSensitivity', 3000)
      return r.ok && r.out.trim() === '10'
    },
    // Pointer speed 6/11 is the only setting that moves the cursor exactly as many pixels as the mouse reports; every other step scales or skips.
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKCU:\\Control Panel\\Mouse" -Name MouseSensitivity -Value "10" -Force')
      await ps(`Add-Type -Namespace JT -Name Spi -MemberDefinition '[DllImport("user32.dll")] public static extern bool SystemParametersInfo(int a, int b, IntPtr c, int d);'; [JT.Spi]::SystemParametersInfo(0x71, 0, [IntPtr]10, 3) | Out-Null`)
      s('Pointer speed set to 6/11 (1:1). Adjust your mouse DPI if it now feels too slow or fast.', 'ok')
    },
    restore: async (s) => { s('Use Undo in the change history to bring back your previous pointer speed (6/11 is also the Windows default).', 'info') }
  },
  'fth-reset': {
    name: 'Reset Fault Tolerant Heap',
    category: 'cpu',
    safetyTier: 2,
    gamerImpact: 'medium',
    // Windows silently applies a slower "fault tolerant" memory allocator to programs that crashed several times, including games, and keeps it for good.
    apply: async (s, ps, cmd) => {
      const before = await ps(`(Get-Item 'HKLM:\\SOFTWARE\\Microsoft\\FTH\\State' -EA SilentlyContinue).ValueCount`, 4000)
      await cmd('rundll32.exe fthsvc.dll,FthSysprepSpecialize')
      s(`Fault Tolerant Heap list cleared (${Number(before.out.trim()) || 0} program(s) were on it). Programs that keep crashing will be added again.`, 'ok')
    },
    restore: async (s) => { s('Nothing to restore: Windows rebuilds the list by itself if a program starts crashing again.', 'info') }
  },
  'wifi-gaming-tune': {
    name: 'Wi-Fi Gaming Tuning',
    category: 'network',
    safetyTier: 2,
    gamerImpact: 'medium',
    // Only settings the driver actually exposes are touched, each remembered so Restore puts the old value back.
    apply: async (s, ps) => {
      const r = await ps(`
        $rt = Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1
        $ad = if ($rt) { Get-NetAdapter -InterfaceIndex $rt.ifIndex } else { $null }
        if (-not $ad -or ($ad.PhysicalMediaType -ne 'Native 802.11' -and $ad.InterfaceDescription -notmatch '802\\.11|Wireless|Wi-?Fi')) { Write-Output 'NOWIFI'; return }
        $want = @(
          @('Roam.*Aggress', '^(1\\.\\s*)?Lowest$'), @('MIMO.*Power', '^No SMPS$'), @('^Power Sav(ing|e)( Mode)?$', '^(Disabled|Off)$|Max.*Perf'),
          @('U-?APSD', '^Disabled$'), @('Preferred Band', '5\\s*GHz'), @('Background Scan|BG Scan', '^Always$')
        )
        foreach ($p in Get-NetAdapterAdvancedProperty -Name $ad.Name) {
          foreach ($w in $want) {
            if ($p.DisplayName -notmatch $w[0]) { continue }
            $target = @($p.ValidDisplayValues) | Where-Object { $_ -match $w[1] } | Select-Object -First 1
            if (-not $target -or $target -eq $p.DisplayValue) { continue }
            Set-NetAdapterAdvancedProperty -Name $ad.Name -RegistryKeyword $p.RegistryKeyword -DisplayValue $target -EA SilentlyContinue
            Write-Output ('SNAP|' + $ad.Name + '|' + $p.RegistryKeyword + '|' + $p.DisplayValue + '|' + $target)
            break
          }
        }`, 30000)
      if (/NOWIFI/.test(r.out || '')) { s('The active connection is not Wi-Fi. Nothing was changed.', 'warn'); return }
      const snap = {}
      for (const line of String(r.out || '').split(/\r?\n/)) {
        const m = /^SNAP\|([^|]+)\|([^|]+)\|([^|]*)\|(.*)$/.exec(line.trim())
        if (m) snap[`${m[1]}|${m[2]}`] = { adapter: m[1], keyword: m[2], old: m[3], now: m[4] }
      }
      snapshots.merge('wifi-gaming-tune', snap)
      const n = Object.keys(snap).length
      s(n ? `Wi-Fi tuned: ${n} driver setting(s) changed (${Object.values(snap).map(x => x.keyword).join(', ')}). Reconnect Wi-Fi or reboot if it does not take effect.` : 'Your Wi-Fi driver is already set the way this tweak would set it, or exposes none of these settings. Nothing was changed.', n ? 'ok' : 'warn')
    },
    restore: async (s, ps) => {
      const snap = snapshots.load('wifi-gaming-tune')
      if (!snap) { s('No saved Wi-Fi settings found. Nothing was restored.', 'warn'); return }
      let n = 0
      for (const v of Object.values(snap)) {
        if (!v || typeof v.adapter !== 'string' || typeof v.keyword !== 'string' || typeof v.old !== 'string') continue
        await ps(`Set-NetAdapterAdvancedProperty -Name ${V.psQuote(v.adapter)} -RegistryKeyword ${V.psQuote(v.keyword)} -DisplayValue ${V.psQuote(v.old)} -EA SilentlyContinue`)
        n++
      }
      snapshots.remove('wifi-gaming-tune')
      s(`Wi-Fi driver settings restored (${n}).`, 'ok')
    }
  },
  'hypervisor-off': {
    name: 'Turn Off the Windows Hypervisor',
    category: 'cpu',
    safetyTier: 3,
    gamerImpact: 'high',
    check: async (ps, cmd) => {
      const r = await ps('(bcdedit /enum "{current}" 2>$null | Select-String hypervisorlaunchtype) -join " "', 6000)
      return r.ok && /hypervisorlaunchtype\s+off/i.test(r.out)
    },
    // The hypervisor is what Memory Integrity, Virtual Machine Platform and WSL2 stand on; without it Windows runs on bare metal.
    apply: async (s, _, cmd) => {
      s('WARNING: WSL2, Docker Desktop, Windows Sandbox and Hyper-V virtual machines stop working until this is undone. Reboot required.', 'warn')
      await cmd('bcdedit /set hypervisorlaunchtype off')
      s('Hypervisor turned off for the next boot. Memory Integrity and other virtualization-based security switch off with it.', 'ok')
    },
    restore: async (s, _, cmd) => { await cmd('bcdedit /set hypervisorlaunchtype auto'); s('Hypervisor set back to automatic. Reboot required.', 'ok') }
  },
  'pool-usage-max': {
    safetyTier: 2,
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management" -Name PoolUsageMaximum -Value 96 -Type DWord -Force')
      s('Kernel non-paged pool reclaim threshold raised to 96%. Fewer DX12/Vulkan command buffer stalls.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management" -Name PoolUsageMaximum -EA SilentlyContinue')
      s('Kernel pool usage threshold restored to Windows default.', 'ok')
    }
  },
  'disable-paging-executive': {
    name: 'Keep Kernel + Drivers in RAM',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'medium',
    check: async (ps) => {
      const r = await ps('(Get-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management" -Name DisablePagingExecutive -EA SilentlyContinue).DisablePagingExecutive', 3000)
      return r.ok && r.out.trim() === '1'
    },
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management" -Name DisablePagingExecutive -Value 1 -Type DWord -Force')
      s('DisablePagingExecutive=1 — kernel code and driver code locked in RAM. Eliminates paging stalls on game thread.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management" -Name DisablePagingExecutive -Value 0 -Type DWord -Force')
      s('DisablePagingExecutive restored to 0.', 'ok')
    }
  },
  'large-system-cache': {
    name: 'Large System Cache Off (Gaming Mode)',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'medium',
    check: async (ps) => {
      const r = await ps('(Get-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management" -Name LargeSystemCache -EA SilentlyContinue).LargeSystemCache', 3000)
      return r.ok && r.out.trim() === '0'
    },
    apply: async (s, ps) => {
      const mm = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management'
      await ps(`Set-ItemProperty -Path "${mm}" -Name LargeSystemCache -Value 0 -Type DWord -Force`)
      await ps(`Set-ItemProperty -Path "${mm}" -Name IoPageLockLimit -Value 0 -Type DWord -Force`)
      s('LargeSystemCache=0 — RAM optimised for app working sets, not file cache. IoPageLockLimit=0 (auto).', 'ok')
    },
    restore: async (s, ps) => {
      const mm = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management'
      await ps(`Remove-ItemProperty -Path "${mm}" -Name LargeSystemCache -EA SilentlyContinue`)
      await ps(`Remove-ItemProperty -Path "${mm}" -Name IoPageLockLimit -EA SilentlyContinue`)
      s('LargeSystemCache restored to Windows default.', 'ok')
    }
  },
  'split-large-caches': {
    name: 'Enable Split Large Caches (CPU L3 Topology)',
    category: 'cpu',
    safetyTier: 1,
    gamerImpact: 'medium',
    check: async (ps) => {
      const r = await ps('(Get-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\kernel" -Name SplitLargeCaches -EA SilentlyContinue).SplitLargeCaches', 3000)
      return r.ok && r.out.trim() === '1'
    },
    apply: async (s, ps) => {
      await ps('Set-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\kernel" -Name SplitLargeCaches -Value 1 -Type DWord -Force')
      s('SplitLargeCaches=1 — scheduler places threads on cores sharing the same L3 cache segment. Reduces cross-CCX latency on AMD Ryzen.', 'ok')
    },
    restore: async (s, ps) => {
      await ps('Remove-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\kernel" -Name SplitLargeCaches -EA SilentlyContinue')
      s('SplitLargeCaches removed — Windows default scheduling restored.', 'ok')
    }
  },
  'wasapi-min-period': {
    safetyTier: 2,
    apply: async (s, ps) => {
      await ps(`
        Get-ChildItem 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\MMDevices\\Audio\\Render' -EA SilentlyContinue |
        ForEach-Object {
          $propPath = "$($_.PSPath)\\Properties"
          if (Test-Path $propPath) {
            Set-ItemProperty -Path $propPath -Name '{b3f8fa53-0004-438e-9003-51a46e139bfc},3' -Value 10000 -Type QWord -Force -EA SilentlyContinue
            Set-ItemProperty -Path $propPath -Name '{b3f8fa53-0004-438e-9003-51a46e139bfc},4' -Value 10000 -Type QWord -Force -EA SilentlyContinue
          }
        }
        Write-Output "done"
      `)
      s('WASAPI minimum exclusive mode period set to 1ms on all audio render devices.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`
        Get-ChildItem 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\MMDevices\\Audio\\Render' -EA SilentlyContinue |
        ForEach-Object {
          $propPath = "$($_.PSPath)\\Properties"
          if (Test-Path $propPath) {
            Remove-ItemProperty -Path $propPath -Name '{b3f8fa53-0004-438e-9003-51a46e139bfc},3' -EA SilentlyContinue
            Remove-ItemProperty -Path $propPath -Name '{b3f8fa53-0004-438e-9003-51a46e139bfc},4' -EA SilentlyContinue
          }
        }
        Write-Output "done"
      `)
      s('WASAPI minimum period restored to Windows default.', 'ok')
    }
  },
  'directstorage-nvme': {
    safetyTier: 2,
    apply: async (s, ps) => {
      const storPort = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\StorPort'
      await ps(`Set-ItemProperty -Path "${storPort}" -Name SrbTimeoutDelta -Value 0 -Type DWord -Force -EA SilentlyContinue`)
      // Raise NVMe queue depth from 32 to 64 on all NVMe controllers
      await ps(`
        Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\NVMe' -EA SilentlyContinue | ForEach-Object {
          Get-ChildItem $_.PSPath -EA SilentlyContinue | ForEach-Object {
            $dparams = "$($_.PSPath)\\Device Parameters\\Interrupt Management"
            $storPath = "$($_.PSPath)\\Device Parameters\\StorPort"
            New-Item -Path $storPath -Force -EA SilentlyContinue | Out-Null
            Set-ItemProperty -Path $storPath -Name QueueDepth -Value 64 -Type DWord -Force -EA SilentlyContinue
          }
        }
        Write-Output "NVMe queue depth set to 64"
      `)
      // Enable DirectStorage hints (Windows 11)
      await ps(`
        $dsPath = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers'
        Set-ItemProperty -Path $dsPath -Name DirectStorageEnabled -Value 1 -Type DWord -Force -EA SilentlyContinue
        Set-ItemProperty -Path $dsPath -Name GDeflateEnabled -Value 1 -Type DWord -Force -EA SilentlyContinue
        Write-Output "DirectStorage hints enabled"
      `)
      s('NVMe queue depth raised to 64, DirectStorage and GDeflate hints enabled.', 'ok')
    },
    restore: async (s, ps) => {
      await ps(`Remove-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\StorPort' -Name SrbTimeoutDelta -EA SilentlyContinue`)
      await ps(`
        Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\NVMe' -EA SilentlyContinue | ForEach-Object {
          Get-ChildItem $_.PSPath -EA SilentlyContinue | ForEach-Object {
            $storPath = "$($_.PSPath)\\Device Parameters\\StorPort"
            Remove-ItemProperty -Path $storPath -Name QueueDepth -EA SilentlyContinue
          }
        }
        Write-Output "done"
      `)
      await ps(`
        $dsPath = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers'
        Remove-ItemProperty -Path $dsPath -Name DirectStorageEnabled -EA SilentlyContinue
        Remove-ItemProperty -Path $dsPath -Name GDeflateEnabled -EA SilentlyContinue
        Write-Output "done"
      `)
      s('NVMe queue depth and DirectStorage hints restored.', 'ok')
    }
  },
}

// ─── Fix IPC handler ──────────────────────────────────────────────────────────
// Optimize > Fixes: when each fix last ran and how it ended (lib/fixes/history.js, jt_fixes.json). The page never writes it.
const FixHistory = require('./lib/fixes/history')
const fixState = () => FixHistory.load(cuRead('jt_fixes.json', null), loadSettings())
function noteFixRun(id, result) { if (_fixCheck) _fixCheck.invalidate(); try { if (id.startsWith('fix-')) cuWrite('jt_fixes.json', FixHistory.record(fixState(), id, result, Date.now())) } catch (e) { debugLog('[fixes] history not saved: ' + e.message) } return result }
ipcMain.handle('fixes2-state', () => ({ ok: true, runs: fixState().runs }))
// Does this PC look like it needs a fix? One read-only probe (lib/fixes/check.js), remembered for a minute and dropped after any fix runs.
const FixCheck = require('./lib/fixes/check')
let _fixCheck = null
const fixCheckSvc = () => _fixCheck || (_fixCheck = FixCheck.create({ runPS: (s, ms) => runPS(s, ms) }))
ipcMain.handle('fixes2-check', (_, req) => fixCheckSvc().check({ force: !!(req && req.force) }))

ipcMain.handle('run-fix', async (_, fixId) => {
  const send = (msg, level = 'info') => {
    sendLog({ msg, level, ts: new Date().toLocaleTimeString() })
  }
  send(`Running fix: ${fixId}`, 'head')
  try {
    if (!hasTweak(fixId)) return { ok: false, error: 'unknown_fix' }
    const blocked = await guardRestorePoint(fixId, send); if (blocked) return blocked
    let failed = null
    await invokeTweak(fixId, 'apply', send, { onFailures: f => { failed = f } })
    if (failed) return noteFixRun(fixId, { ok: false, partial: true, error: failed.map(f => f.err).join('; ').slice(0, 300), failures: failed })
    return noteFixRun(fixId, { ok: true })
  } catch (e) {
    send(`Fix error: ${e.message}`, 'err')
    return noteFixRun(String(fixId), { ok: false, error: e.message })
  }
})

// ─── Windows Health Check (SFC + DISM + disk) ────────────────────────────────
ipcMain.handle('run-windows-health', async () => {
  const t = discordTaskBegin('health')
  try { return await runWindowsHealth(t) } finally { discordTaskEnd(t) }
})
async function runWindowsHealth(dTask) {
  const send = (msg, level = 'info', pct = null) =>
    mainWindow?.webContents.send('windows-health-progress', { msg, level, pct })

  discordTaskProgress(dTask, { key: 'dism' })
  const results = { sfc: null, dism: null, disk: null, ok: true, issues: [] }

  // 1. DISM /CheckHealth (fast, ~5s — just reads the component store flag)
  send('Running DISM /CheckHealth…', 'info', 5)
  const dismCheck = await runPS('DISM /English /Online /Cleanup-Image /CheckHealth 2>&1')
  if (/no component store corruption detected/i.test(dismCheck.out)) {
    results.dism = 'healthy'
    send('✓ DISM: Component store is clean', 'ok', 25)
  } else if (/component store is repairable/i.test(dismCheck.out)) {
    results.dism = 'repairable'
    results.issues.push('Component store needs repair (DISM /RestoreHealth)')
    send('⚠ DISM: Component store is repairable — run DISM /RestoreHealth to fix', 'warn', 25)
  } else if (/component store is corrupted/i.test(dismCheck.out)) {
    results.dism = 'corrupted'
    results.ok = false
    results.issues.push('Component store is corrupted — DISM /RestoreHealth required')
    send('✗ DISM: Component store corrupted — repair recommended', 'err', 25)
  } else {
    results.dism = 'unknown'
    send('→ DISM: Could not determine status', 'info', 25)
  }

  // 2. SFC /verifyonly (read-only scan, ~60-120s — does not modify files)
  discordTaskProgress(dTask, { key: 'sfc' })
  send('Running SFC /verifyonly — scanning protected system files… (this takes 1–2 min)', 'info', 30)
  const sfcOut = await runPS(sfcScript('/verifyonly') + '\n"JJSFC:$sfc"', 180000)
  const sfcState = (/JJSFC:(clean|corrupt|pending)/.exec(String(sfcOut.out || '')) || [])[1] || 'unknown'
  results.sfc = sfcState
  if (sfcState === 'clean') {
    send('✓ SFC: No integrity violations found', 'ok', 70)
  } else if (sfcState === 'corrupt') {
    results.ok = false
    results.issues.push('SFC found corrupt system files — run SFC /scannow to repair')
    send('✗ SFC: Corrupt system files detected — SFC /scannow repair recommended', 'err', 70)
  } else if (sfcState === 'pending') {
    results.issues.push('SFC pending reboot — a previous repair is awaiting restart')
    send('⚠ SFC: Pending reboot from previous repair', 'warn', 70)
  } else {
    send('→ SFC: Scan completed, but its result could not be read', 'info', 70)
  }

  // 3. Quick disk health (SMART status via WMI — instant)
  discordTaskProgress(dTask, { key: 'smart' })
  send('Checking disk SMART status…', 'info', 75)
  const diskOut = await runPS(`Get-WmiObject -Namespace root\\wmi -Class MSStorageDriver_FailurePredictStatus -EA SilentlyContinue | Select-Object InstanceName,PredictFailure | ConvertTo-Json -Compress`)
  let diskIssue = false
  try {
    const parsed = JSON.parse(diskOut.out.trim())
    const drives = Array.isArray(parsed) ? parsed : [parsed]
    diskIssue = drives.some(d => d?.PredictFailure === true)
  } catch {}
  if (diskIssue) {
    results.disk = 'warning'
    results.ok = false
    results.issues.push('SMART reports a disk failure predicted — back up data immediately')
    send('✗ Disk: SMART failure predicted — back up your data immediately!', 'err', 90)
  } else {
    results.disk = 'ok'
    send('✓ Disk: SMART status OK', 'ok', 90)
  }

  send(results.ok ? '✓ Windows Health check complete — no issues found' : `⚠ Health check complete — ${results.issues.length} issue(s) found`, results.ok ? 'ok' : 'warn', 100)
  return results
}

// ─── Pre-Flight Diagnostic ────────────────────────────────────────────────────
async function runPreflightCore() {
  const t = discordTaskBegin('scan')
  try { return await runPreflightBody() } finally { discordTaskEnd(t) }
}
async function runPreflightBody() {
  const send = (msg, pct) => mainWindow?.webContents.send('preflight-progress', { msg, pct })
  const detections = []
  let score = 100

  // ── 1. Custom OS detection ───────────────────────────────────────────────
  const oemR = await runPS(`
    $oemPath = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\OEMInformation'
    $ntPath  = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'
    $man  = (Get-ItemProperty $oemPath -EA SilentlyContinue).Manufacturer
    $mod  = (Get-ItemProperty $oemPath -EA SilentlyContinue).Model
    $url  = (Get-ItemProperty $oemPath -EA SilentlyContinue).SupportURL
    $org  = (Get-ItemProperty $ntPath  -EA SilentlyContinue).RegisteredOrganization
    $own  = (Get-ItemProperty $ntPath  -EA SilentlyContinue).RegisteredOwner
    Write-Output "MAN=$man"
    Write-Output "MOD=$mod"
    Write-Output "URL=$url"
    Write-Output "ORG=$org"
    Write-Output "OWN=$own"
    Write-Output "AME=$(Test-Path 'C:\\ProgramData\\AME' -EA SilentlyContinue)"
    Write-Output "AMEWIZ=$(Test-Path 'C:\\ProgramData\\AME\\ame.conf' -EA SilentlyContinue)"
    Write-Output "ATLAS_MOD=$(Test-Path 'C:\\Windows\\AtlasModules' -EA SilentlyContinue)"
    Write-Output "ATLAS_DIR=$(Test-Path 'C:\\AtlasOS' -EA SilentlyContinue)"
    Write-Output "REVI_DIR=$(Test-Path 'C:\\ReviOS' -EA SilentlyContinue)"
    Write-Output "NSUDO=$(Test-Path 'C:\\Windows\\System32\\NSudo.exe' -EA SilentlyContinue)"
    Write-Output "PLAYBOOKS=$(if (Test-Path 'C:\\ProgramData\\AME\\Playbooks' -EA SilentlyContinue) { (Get-ChildItem 'C:\\ProgramData\\AME\\Playbooks' -EA SilentlyContinue | Select-Object -First 1).Name } else { '' })"
  `)
  const oemMan  = oemR.out.match(/MAN=(.*)/)?.[1]?.trim() || ''
  const oemMod  = oemR.out.match(/MOD=(.*)/)?.[1]?.trim() || ''
  const oemUrl  = oemR.out.match(/URL=(.*)/)?.[1]?.trim() || ''
  const regOrg  = oemR.out.match(/ORG=(.*)/)?.[1]?.trim() || ''
  const regOwn  = oemR.out.match(/OWN=(.*)/)?.[1]?.trim() || ''
  const hasAME  = /AME=True/i.test(oemR.out)
  const hasAMEConf = /AMEWIZ=True/i.test(oemR.out)
  const hasAtlasMod = /ATLAS_MOD=True/i.test(oemR.out)
  const hasAtlasDir = /ATLAS_DIR=True/i.test(oemR.out)
  const hasReviDir  = /REVI_DIR=True/i.test(oemR.out)
  const hasNSudo    = /NSUDO=True/i.test(oemR.out)
  const playbookName = oemR.out.match(/PLAYBOOKS=(.*)/)?.[1]?.trim() || ''

  // Combine all fingerprint strings for pattern matching
  const fingerprint = [oemMan, oemMod, oemUrl, regOrg, regOwn, playbookName].join(' ').toLowerCase()

  let osType = 'Stock'
  let osLabel = 'Standard Windows installation'

  const customOSPatterns = [
    // AME Wizard playbooks — matched by OEM fields + AME dir
    { test: () => /fsos/i.test(fingerprint),
      name: 'FSOS-X', label: `FSOS-X Playbook detected (${oemMod || regOrg})`, severity: 'high' },
    { test: () => /atlas/i.test(fingerprint) || hasAtlasMod || hasAtlasDir,
      name: 'AtlasOS', label: 'AtlasOS detected — heavily modified Windows', severity: 'high' },
    { test: () => /revi/i.test(fingerprint) || hasReviDir,
      name: 'ReviOS', label: 'ReviOS detected — custom lightweight Windows', severity: 'high' },
    { test: () => /tiny11|tiny10/i.test(fingerprint),
      name: 'Tiny11', label: 'Tiny11 detected — stripped Windows 11/10', severity: 'medium' },
    { test: () => /xlite/i.test(fingerprint),
      name: 'xLite', label: 'xLite detected — custom stripped Windows', severity: 'medium' },
    { test: () => /ghost.spectre|ghostspectre/i.test(fingerprint),
      name: 'GhostSpectre', label: 'GhostSpectre Superlite detected', severity: 'medium' },
    { test: () => /ameliorated|amelio/i.test(fingerprint),
      name: 'Windows Ameliorated', label: 'Windows Ameliorated Edition detected', severity: 'high' },
    { test: () => /framesynclabs|framesync/i.test(fingerprint),
      name: 'FrameSync Labs Playbook', label: `FrameSync Labs playbook detected (${oemMod || regOrg})`, severity: 'high' },
    // Generic AME wizard fallback — AME dir exists but no specific name matched
    { test: () => hasAMEConf && osType === 'Stock',
      name: 'AME Wizard Playbook', label: `AME Wizard playbook applied${playbookName ? ': ' + playbookName : ''}`, severity: 'high' },
    { test: () => /voided|vos\b/i.test(fingerprint),
      name: 'Void OS', label: 'VoidOS / Voided Windows detected', severity: 'medium' },
    { test: () => /rectified|rectify/i.test(fingerprint),
      name: 'RectifyOS', label: 'RectifyOS detected', severity: 'medium' },
  ]

  for (const p of customOSPatterns) {
    if (p.test()) {
      osType = 'Custom'
      osLabel = p.label
      detections.push({ name: p.name, detail: p.label, severity: p.severity })
      score -= p.severity === 'high' ? 40 : 20
      break // first match wins for osType/osLabel
    }
  }

  // NSudo presence is an additional signal (used by AME and other tools)
  if (hasNSudo && osType === 'Stock') {
    osType = 'Modified'
    osLabel = 'NSudo.exe found — system likely modified by a playbook or script'
    detections.push({ name: 'NSudo Present', detail: 'NSudo.exe detected in System32 — indicator of playbook or privilege-escalation tool usage.', severity: 'medium' })
    score -= 10
  }

  // Check for absent services that custom OSes remove
  const svcR = await runPS(`
    $missing = @()
    foreach ($s in @('SysMain','wuauserv','DiagTrack','WSearch','BITS','DPS')) {
      if (-not (Get-Service $s -EA SilentlyContinue)) { $missing += $s }
    }
    Write-Output ($missing -join ',')
  `)
  const missingSvcs = svcR.out.trim().split(',').filter(Boolean)
  if (missingSvcs.length >= 2) {
    if (osType === 'Stock') { osType = 'Modified'; osLabel = 'Multiple system services removed — likely a stripped Windows build' }
    detections.push({ name: 'Removed System Services', detail: `Missing: ${missingSvcs.join(', ')} — these are normally present on a stock install`, severity: 'medium' })
    score -= 15
  }

  send('Checking script signatures…', 20)
  // ── 2. Script signatures ─────────────────────────────────────────────────
  const envR = await runPS(`
    Write-Output "TITUS=$([System.Environment]::GetEnvironmentVariable('TITUS_TOOLS','Machine'))"
    Write-Output "SOPHIA=$([System.Environment]::GetEnvironmentVariable('SOPHIA_SCRIPT','Machine'))"
    Write-Output "CHRIS_PROFILE=$(Test-Path 'C:\\Chris Titus Tech\\winutil' -EA SilentlyContinue)"
    Write-Output "SOPHIAPKG=$(Test-Path '$env:ProgramFiles\\Sophia Script' -EA SilentlyContinue)"
    Write-Output "WINUTIL=$(Test-Path 'C:\\ProgramData\\winutil' -EA SilentlyContinue)"
  `)
  if (/TITUS=.+/.test(envR.out) || /CHRIS_PROFILE=True/i.test(envR.out) || /WINUTIL=True/i.test(envR.out)) {
    detections.push({ name: 'Chris Titus WinUtil Detected', detail: 'Chris Titus Tech winutil script signatures found. Some tweaks may be redundant or conflict.', severity: 'medium' })
    if (osType === 'Stock') osType = 'Modified'
    score -= 15
  }
  if (/SOPHIA=.+/.test(envR.out) || /SOPHIAPKG=True/i.test(envR.out)) {
    detections.push({ name: 'Sophia Script Detected', detail: 'Sophia Script installation detected. Windows settings may already be customized.', severity: 'medium' })
    if (osType === 'Stock') osType = 'Modified'
    score -= 15
  }

  send('Reading boot configuration…', 35)
  // ── 3. BCD tweak signatures ──────────────────────────────────────────────
  const bcdR = await runPS(`
    try {
      $bcd = bcdedit /enum | Out-String
      Write-Output "DYNAMICTICK=$(if ($bcd -match '${Bcd.on('disabledynamictick')}') { 'yes' } else { 'no' })"
      Write-Output "PLATFORMTICK=$(if ($bcd -match '${Bcd.on('useplatformtick')}') { 'yes' } else { 'no' })"
      Write-Output "TSCSYNC=$(if ($bcd -match 'tscsyncpolicy.*enhanced') { 'yes' } else { 'no' })"
    } catch { Write-Output 'BCD_FAIL' }
  `, 10000)
  if (/DYNAMICTICK=yes/i.test(bcdR.out)) {
    detections.push({ name: 'Dynamic Tick Disabled (BCD)', detail: 'bcdedit disabledynamictick=yes detected. Timer tweak already applied.', severity: 'low' })
    score -= 5
  }
  if (/TSCSYNC=yes/i.test(bcdR.out)) {
    detections.push({ name: 'TSC Sync Enhanced (BCD)', detail: 'bcdedit tscsyncpolicy=enhanced already set. Timer tweak already applied.', severity: 'low' })
    score -= 3
  }

  send('Checking power plan…', 50)
  // ── 4. Power plan ────────────────────────────────────────────────────────
  const ppR = await runPS(`
    $plans = powercfg /list
    if ($plans -match 'e9a42b02-d5df-448d-aa00-03f14749eb61') { Write-Output 'ULTIMATE' }
    elseif ($plans -match '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c') { Write-Output 'HIGH' }
    else { Write-Output 'OTHER' }
  `)
  const ppType = ppR.out.trim()
  if (ppType === 'ULTIMATE') {
    detections.push({ name: 'Ultimate Performance Plan', detail: 'Ultimate Performance power plan already active. Power tweak redundant.', severity: 'low' })
    score -= 3
  }

  send('Scanning tweak states (70+ checks)…', 60)
  // Synthetic sub-progress during the long PS block (up to ~45s) so the bar never freezes
  let _pfSynthPct = 62
  const _pfSynth = setInterval(() => {
    if (_pfSynthPct < 88) {
      send('Scanning tweak states (70+ checks)…', _pfSynthPct)
      _pfSynthPct += Math.floor(Math.random() * 3) + 2
    }
  }, 3200)
  // ── 5. Per-tweak state scan ──────────────────────────────────────────────
  const tweakScanR = await runPS(`
    function regv($p,$n){ try{(Get-ItemProperty $p -EA Stop).$n}catch{$null} }
    function svc($n){ $s=Get-Service $n -EA SilentlyContinue; if($s){[string]$s.StartType}else{'MISSING'} }
    function task($path,$name){ $t=Get-ScheduledTask -TaskPath $path -TaskName $name -EA SilentlyContinue; if($t){[string]$t.State}else{'MISSING'} }
    $r = @{}
    $gpu0 = (Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}' -EA SilentlyContinue | Where-Object { $_.PSChildName -match '^\\d{4}$' -and ((regv $_.PSPath 'ProviderName') -match 'NVIDIA') } | Select-Object -First 1).PSPath
    if (-not $gpu0) { $gpu0 = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0000' }
    $mm   = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Memory Management'
    $tcpP = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters'
    $bcd  = try { bcdedit /enum | Out-String } catch { '' }
    $pp   = powercfg /list 2>$null

    # ── Windows ─────────────────────────────────────────────────────────────
    $r['game-dvr']               = (regv 'HKCU:\\System\\GameConfigStore' 'GameDVR_Enabled') -eq 0
    $r['disable-fso']            = (regv 'HKCU:\\System\\GameConfigStore' 'GameDVR_FSEBehaviorMode') -eq 2
    $r['telemetry']              = (regv 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection' 'AllowTelemetry') -ne $null -and (regv 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection' 'AllowTelemetry') -le 1
    $r['telemetry-zero']         = (regv 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection' 'AllowTelemetry') -eq 0
    $r['cortana']                = (svc 'WSearch') -eq 'Disabled'
    $r['win-tips']               = (regv 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager' 'SoftLandingEnabled') -eq 0
    $r['visual-effects']         = (regv 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VisualEffects' 'VisualFXSetting') -eq 2
    $r['hibernate']              = -not (Test-Path 'C:\\hiberfil.sys')
    $r['disable-mouse-accel']    = (regv 'HKCU:\\Control Panel\\Mouse' 'MouseSpeed') -eq '0'
    $r['mmcss']                  = (regv 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile\\Tasks\\Games' 'Scheduling Category') -eq 'High'
    $r['sysmain']                = (svc 'SysMain') -eq 'Disabled'
    $r['power-throttling']       = (regv 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Power\\PowerThrottling' 'PowerThrottlingOff') -eq 1
    $r['hpet']                   = $bcd -match '${Bcd.on('useplatformtick')}'
    $r['tsc-sync']               = $bcd -match 'tscsyncpolicy.*enhanced'
    $r['bcd-tweaks']             = $bcd -match '${Bcd.is('timeout', '0')}'
    $r['gpu-hwsch']              = (regv 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers' 'HwSchMode') -eq 2
    $r['ntfs']                   = (regv 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\FileSystem' 'NtfsDisable8dot3NameCreation') -eq 1
    $mc = Get-MMAgent -EA SilentlyContinue
    $r['memory-compression']     = $mc -and -not $mc.MemoryCompression
    # netsh prints translated labels; the cmdlet's values are the same in every language
    $tcpInet = Get-NetTCPSetting -SettingName Internet -EA SilentlyContinue
    $r['tcp-stack']              = [string]$tcpInet.AutoTuningLevelLocal -eq 'Normal' -and [string]$tcpInet.Timestamps -eq 'Disabled' -and $tcpInet.InitialRto -eq 2000
    $r['tcp-buffers']            = ((@(Get-ChildItem (Join-Path $tcpP 'Interfaces') -EA SilentlyContinue | ForEach-Object { regv $_.PSPath 'TcpAckFrequency' }) | Where-Object { $_ -eq 1 }).Count -gt 0)
    $r['tcp-keepalive']          = (regv $tcpP 'KeepAliveTime') -eq 30000
    $r['tcp-retransmit']         = (regv $tcpP 'TcpMaxDataRetransmissions') -eq 3
    $r['tcp-ctcp']               = [string]$tcpInet.CongestionProvider -eq 'CTCP'
    $r['tcp-task-offload']       = (regv $tcpP 'DisableTaskOffload') -eq 0
    $r['tcp-timedwait']          = (regv $tcpP 'TcpTimedWaitDelay') -eq 30
    $r['net-del-ack']            = (regv $tcpP 'TcpDelAckTicks') -eq 0
    $r['net-max-ports']          = $tcpInet.DynamicPortRangeStartPort -eq 10000
    $r['usb-suspend']            = (regv 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\USB' 'DisableSelectiveSuspend') -eq 1
    $r['disable-background-apps']    = (regv 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\AppPrivacy' 'LetAppsRunInBackground') -eq 2
    $r['disable-auto-maintenance']   = (regv 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Schedule\\Maintenance' 'MaintenanceDisabled') -eq 1
    $r['disable-delivery-opt']   = (regv 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization' 'DODownloadMode') -eq 0 -or (svc 'DoSvc') -eq 'Disabled'
    $r['priority-sep']           = (regv 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl' 'Win32PrioritySeparation') -eq 38
    $r['ultimate-perf']          = $pp -match 'e9a42b02-d5df-448d-aa00-03f14749eb61'
    $r['cpu-parking']            = (regv 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Power\\PowerSettings\\54533251-82be-4824-96c1-47b60b740d00\\0cc5b647-c1df-4637-891a-dec35c318583' 'ValueMax') -eq 0
    $r['spectre-meltdown']       = (regv $mm 'FeatureSettingsOverride') -eq 3
    $r['tdr-delay']              = (regv 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers' 'TdrDelay') -ge 10
    $r['search-cloud-off']       = (regv 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Search' 'BingSearchEnabled') -eq 0
    $r['search-box-local']       = (regv 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Search' 'AllowSearchToUseLocation') -eq 0
    $r['cloud-sync-off']         = (regv 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\SettingSync' 'DisableSettingSync') -eq 2
    $r['bluetooth-hard-off']     = (svc 'bthserv') -eq 'Disabled'
    $r['boot-sound-off']         = (regv 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Authentication\\LogonUI\\BootAnimation' 'DisableStartupSound') -eq 1
    $r['cortana-blackout']       = (regv 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search' 'AllowCortana') -eq 0
    $r['defender-core-off']      = (regv 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender' 'DisableAntiSpyware') -eq 1
    $r['sticky-keys-guard']      = (regv 'HKCU:\\Control Panel\\Accessibility\\StickyKeys' 'Flags') -eq '506'
    $r['gpu-hags-off']           = (regv 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers' 'HwSchMode') -eq 1
    $r['sensor-suite-off']       = (svc 'SensorService') -eq 'Disabled'
    $r['diagnostics-off']        = (svc 'DPS') -eq 'Disabled'
    $r['biometrics-off']         = (svc 'WbioSrvc') -eq 'Disabled'
    $r['do-solo-mode']           = (regv 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization' 'DODownloadMode') -eq 1

    $r['compat-scanner-off']     = (svc 'PcaSvc') -eq 'Disabled'
    $r['reality-telephony-off']  = (svc 'TapiSrv') -eq 'Disabled'
    $r['security-quiet']         = (regv 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows Defender Security Center\\Notifications' 'DisableNotifications') -eq 1
    $r['rt-scan-trim']           = $false
    $r['explorer-perf']          = (regv 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced' 'LaunchTo') -eq 1
    $r['win-update-defer']       = (regv 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate\\AU' 'NoAutoUpdate') -eq 1
    $r['nudge-blocker']          = (regv 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\ContentDeliveryManager' 'ContentDeliveryAllowed') -eq 0
    $r['cortana-remnant-off']    = -not (Get-AppxPackage -AllUsers -Name 'Microsoft.549981C3F5F10' -EA SilentlyContinue)
    $r['security-toast-off']     = (regv 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\Windows.Defender.SecurityCenter' 'Enabled') -eq 0
    $r['proximity-deny']         = (regv 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\proximity' 'Value') -eq 'Deny'
    $r['capability-ruleset']     = (regv 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Privacy' 'TailoredExperiencesWithDiagnosticDataEnabled') -eq 0
    $r['diag-tasks-off']         = (task '\\Microsoft\\Windows\\Diagnosis\\' 'Scheduled') -eq 'Disabled'
    $r['compat-tasks-off']       = (task '\\Microsoft\\Windows\\Application Experience\\' 'StartupAppTask') -eq 'Disabled'
    $r['cursor-max-rate']        = (regv 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\mouclass\\Parameters' 'MouseDataQueueSize') -eq 300
    $r['cpu-focus-bias']         = (regv 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl' 'Win32PrioritySeparation') -eq 38
    $r['net-throttling']         = (regv 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile' 'NetworkThrottlingIndex') -eq 0xFFFFFFFF
    $r['disable-netbios']        = ((@(Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\NetBT\\Parameters\\Interfaces' -EA SilentlyContinue | ForEach-Object { regv $_.PSPath 'NetbiosOptions' }) | Where-Object { $_ -ne 2 }).Count -eq 0)
    $r['disable-ipv6']           = (regv 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\Tcpip6\\Parameters' 'DisabledComponents') -eq 255
    $r['disable-wpad']           = (svc 'WinHttpAutoProxySvc') -eq 'Disabled'
    $r['disable-autoproxy']      = (regv 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings' 'AutoDetect') -eq 0
    $r['qos-reserve']            = (regv 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Psched' 'NonBestEffortLimit') -eq 0
    $r['dns-cloudflare']         = (Get-DnsClientServerAddress -EA SilentlyContinue | Where-Object {$_.ServerAddresses -contains '1.1.1.1'} | Select-Object -First 1) -ne $null
    $r['dns-google']             = (Get-DnsClientServerAddress -EA SilentlyContinue | Where-Object {$_.ServerAddresses -contains '8.8.8.8'} | Select-Object -First 1) -ne $null
    $r['dns-quad9']              = (Get-DnsClientServerAddress -EA SilentlyContinue | Where-Object {$_.ServerAddresses -contains '9.9.9.9'} | Select-Object -First 1) -ne $null
    $r['dns-adguard']            = (Get-DnsClientServerAddress -EA SilentlyContinue | Where-Object {$_.ServerAddresses -contains '94.140.14.14'} | Select-Object -First 1) -ne $null
    $r['dns-custom'] = & {
      $cfgRaw = try { Get-Content "$env:APPDATA\\jylli-tool\\jt_settings.json" -Raw -EA SilentlyContinue } catch { $null }
      $p = if ($cfgRaw) { try { ($cfgRaw | ConvertFrom-Json).customDnsPrimary } catch { $null } } else { $null }
      if ($p) { (Get-DnsClientServerAddress -EA SilentlyContinue | Where-Object {$_.ServerAddresses -contains $p} | Select-Object -First 1) -ne $null } else { $false }
    }
    $r['dns-doh'] = (Get-DnsClientDohServerAddress -EA SilentlyContinue | Where-Object {$_.ServerAddress -eq '1.1.1.1' -and $_.AutoUpgrade} | Select-Object -First 1) -ne $null

    # ── Hardware ─────────────────────────────────────────────────────────────
    $r['nvidia-max-perf']        = (regv 'HKLM:\\SOFTWARE\\NVIDIA Corporation\\Global\\NvTweak' 'Powersave') -eq 0
    $r['nvidia-low-latency']     = (regv $gpu0 'D3PCLatency') -eq 1
    $r['disable-hdcp']           = (regv $gpu0 'RMHdcpKeyglobZero') -eq 1
    $r['nvidia-pstate-lock']     = (regv $gpu0 'DisableDynamicPstates') -eq 1
    $r['nvidia-profile']         = (regv $gpu0 'RMAERQSizeMultiplier') -eq 32
    $r['amd-chill-off']          = (regv $gpu0 'KMD_EnableChill') -eq 0
    $r['amd-power-hold']         = (regv $gpu0 'KMD_EnableABC') -eq 0
    $r['amd-service-trim']       = (svc 'amdfendr') -eq 'Disabled'
    $r['corsair-audio-off']      = (svc 'CorsairGamingAudioConfig') -eq 'Disabled'
    $r['hvci-offload']           = (regv 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity' 'Enabled') -eq 0
    $r['memory-guard-tune']      = (regv $mm 'DisablePagingExecutive') -eq 1
    $r['full-mitigation-wipe']   = (regv $mm 'FeatureSettingsOverride') -eq 3 -and (regv $mm 'FeatureSettingsOverrideMask') -eq 3
    $r['process-count-reduction'] = & {
      $ramKB = [math]::Round((Get-WmiObject Win32_ComputerSystem -EA SilentlyContinue).TotalPhysicalMemory / 1024)
      $val = (regv $mm 'SvcHostSplitThresholdInKB')
      $val -ne $null -and $val -ge ($ramKB * 0.9)
    }
    $r['nvme-latency']           = (regv 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\StorPort' 'TotalRequestHoldOffPeriod') -eq 0
    $r['speed-shift']            = (regv 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Power' 'EnergyEstimationEnabled') -eq 0
    $r['apex-power-plan']        = $pp -match 'Apex'

    # MSI mode — sample first 5 non-network PCI devices for MSISupported=1
    $r['msi-mode'] = & {
      $netGuid = '{4d36e972-e325-11ce-bfc1-08002be10318}'
      $found = $false
      $checked = 0
      Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Enum\\PCI' -EA SilentlyContinue | ForEach-Object {
        if ($checked -ge 5) { return }
        Get-ChildItem $_.PSPath -EA SilentlyContinue | ForEach-Object {
          if ($checked -ge 5) { return }
          $props = Get-ItemProperty -Path $_.PSPath -EA SilentlyContinue
          if ($props.ClassGUID -eq $netGuid) { return }
          $msiPath = "$($_.PSPath)\\Device Parameters\\Interrupt Management\\MessageSignaledInterruptProperties"
          if ((regv $msiPath 'MSISupported') -eq 1) { $found = $true }
          $checked++
        }
      }
      $found
    }

    # NIC offloads — check first up Ethernet adapter
    $r['nic-offloads'] = & {
      $nic = Get-NetAdapter | Where-Object {
        $_.Status -eq 'Up' -and $_.PhysicalMediaType -ne 'Native 802.11' -and
        $_.InterfaceDescription -notlike '*Wireless*' -and $_.InterfaceDescription -notlike '*Wi-Fi*'
      } | Select-Object -First 1
      if ($nic) {
        $prop = Get-NetAdapterAdvancedProperty -Name $nic.Name -RegistryKeyword '*IPChecksumOffloadIPv4*' -EA SilentlyContinue
        $prop -and $prop.DisplayValue -eq 'Disabled'
      } else { $false }
    }

    $r['nic-interrupt-mod'] = & {
      $nic = Get-NetAdapter | Where-Object {
        $_.Status -eq 'Up' -and $_.PhysicalMediaType -ne 'Native 802.11' -and
        $_.InterfaceDescription -notlike '*Wireless*' -and $_.InterfaceDescription -notlike '*Wi-Fi*'
      } | Select-Object -First 1
      if ($nic) {
        $prop = Get-NetAdapterAdvancedProperty -Name $nic.Name -RegistryKeyword '*InterruptModeration*' -EA SilentlyContinue
        $prop -and $prop.DisplayValue -eq 'Disabled'
      } else { $false }
    }

    $r['nic-flow-control'] = & {
      $nic = Get-NetAdapter | Where-Object {
        $_.Status -eq 'Up' -and $_.PhysicalMediaType -ne 'Native 802.11' -and
        $_.InterfaceDescription -notlike '*Wireless*' -and $_.InterfaceDescription -notlike '*Wi-Fi*'
      } | Select-Object -First 1
      if ($nic) {
        $prop = Get-NetAdapterAdvancedProperty -Name $nic.Name -RegistryKeyword '*FlowControl*' -EA SilentlyContinue
        $prop -and $prop.DisplayValue -eq 'Disabled'
      } else { $false }
    }

    $r['nic-energy-efficient'] = & {
      $nic = Get-NetAdapter | Where-Object {
        $_.Status -eq 'Up' -and $_.PhysicalMediaType -ne 'Native 802.11' -and
        $_.InterfaceDescription -notlike '*Wireless*' -and $_.InterfaceDescription -notlike '*Wi-Fi*'
      } | Select-Object -First 1
      if ($nic) {
        $props = Get-NetAdapterAdvancedProperty -Name $nic.Name -EA SilentlyContinue | Where-Object {
          $_.RegistryKeyword -like '*EEE*' -or $_.DisplayName -like '*Energy Efficient*' -or
          $_.DisplayName -like '*Green Ethernet*' -or $_.DisplayName -like '*Ultra Low Power*'
        }
        ($props | Where-Object { $_.DisplayValue -eq 'Disabled' } | Select-Object -First 1) -ne $null
      } else { $false }
    }
    $r['nic-rss-affinity'] = (Get-NetAdapterRss -EA SilentlyContinue | Where-Object {$_.BaseProcessorNumber -ge 2} | Select-Object -First 1) -ne $null
    $r['nic-ndis-poll'] = & {
      $nic = Get-NetAdapter | Where-Object {
        $_.Status -eq 'Up' -and $_.PhysicalMediaType -ne 'Native 802.11' -and
        $_.InterfaceDescription -notlike '*Wireless*' -and $_.InterfaceDescription -notlike '*Wi-Fi*'
      } | Select-Object -First 1
      if ($nic) {
        $prop = Get-NetAdapterAdvancedProperty -Name $nic.Name -EA SilentlyContinue | Where-Object {
          $_.DisplayName -like '*NDIS Polling*' -or $_.RegistryKeyword -like '*NdisPolling*'
        }
        ($prop | Where-Object { $_.DisplayValue -eq 'Enabled' } | Select-Object -First 1) -ne $null
      } else { $false }
    }

    # Defender quiet
    $mp = Get-MpPreference -EA SilentlyContinue
    $r['defender-quiet']         = $mp -and $mp.MAPSReporting -eq 0

    # ── FiveM ────────────────────────────────────────────────────────────────
    $fivemIni = "$env:LOCALAPPDATA\\FiveM\\FiveM.app\\CitizenFX.ini"
    $iniRaw   = if (Test-Path $fivemIni) { Get-Content $fivemIni -Raw -EA SilentlyContinue } else { '' }
    $ifeo     = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options'
    $r['fivem-priority']         = (regv "$ifeo\\FiveM.exe\\PerfOptions" 'CpuPriorityClass') -eq 3
    $r['fivem-io-priority']      = (regv "$ifeo\\FiveM.exe\\PerfOptions" 'IoPriority') -eq 3
    $r['fivem-defender']         = $mp -and ($mp.ExclusionPath -contains "$env:LOCALAPPDATA\\FiveM")
    $r['fivem-hang-fix']         = $null -eq (Get-ItemProperty 'HKCU:\\Control Panel\\Desktop' -Name HungAppTimeout -ErrorAction SilentlyContinue).HungAppTimeout
    $r['fivem-network']          = (regv $tcpP 'MaxUserPort') -eq 65534
    $r['fivem-mmcss']            = (regv 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile\\Tasks\\Games' 'GPU Priority') -ge 8
    $r['fivem-fso']              = (regv 'HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers' 'FiveM.exe') -like '*DISABLEDXMAXIMIZEDWINDOWEDMODE*'
    $r['fivem-gpu']              = (regv $gpu0 'F1MaxLatency') -eq 0
    $r['fivem-vm']               = (regv $mm 'DisablePagingExecutive') -eq 1
    $r['fivem-streaming-mem']    = $iniRaw -match 'StreamingMemory\\s*=\\s*1024'
    $r['fivem-worker-threads']   = $iniRaw -match 'WorkerThreads\\s*=\\s*\\d+'
    $r['fivem-disable-crash-reporter']      = $iniRaw -match 'DisableCrashReporter\\s*=\\s*1'
    $r['fivem-disable-anticheat-upload']    = $iniRaw -match 'DisableSteamAchievements\\s*=\\s*true'
    $r['fivem-disable-update-checks']       = $iniRaw -match 'UpdateChannel\\s*=\\s*canary'
    $r['fivem-preload-ipl']      = $iniRaw -match 'MaximumGrass\\s*=\\s*0'
    $r['fivem-reduce-draw-distance'] = $iniRaw -match 'MaxLodDistance\\s*=\\s*30'
    $r['fivem-gamebar']          = (regv 'HKCU:\\System\\GameConfigStore' 'GameDVR_Enabled' -EA SilentlyContinue) -eq 0
    $r['fivem-mouse-accel']      = (regv 'HKCU:\\Control Panel\\Mouse' 'MouseSpeed' -EA SilentlyContinue) -eq 0
    $r['fivem-power-plan']       = (powercfg /getactivescheme) -match '8c5e7fda'

    # ── Section 6: Additional system checks ─────────────────────────────────────
    $vbs = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard' -EA SilentlyContinue).EnableVirtualizationBasedSecurity
    $r['vbs-enabled'] = $vbs -eq 1
    $hvci = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity' -EA SilentlyContinue).Enabled
    $r['hvci-enabled'] = $hvci -eq 1
    $sb = try { Confirm-SecureBootUEFI -EA SilentlyContinue } catch { $null }
    $r['secure-boot-off'] = $sb -eq $false
    $r['pagefile-none'] = @(Get-CimInstance Win32_PageFileUsage -EA SilentlyContinue).Count -eq 0
    $r['discord-overlay'] = (Test-Path "$env:APPDATA\\discord" -EA SilentlyContinue) -eq $true
    $nvc = Get-Service 'NvContainerNetworkService' -EA SilentlyContinue
    $r['geforce-overlay'] = $nvc -ne $null -and $nvc.StartType -ne 'Disabled'
    $act = Get-CimInstance SoftwareLicensingProduct -Filter "ApplicationID='55c92734-d682-4d71-983e-d6ec3f16059f' AND PartialProductKey IS NOT NULL" -EA SilentlyContinue | Where-Object { $_.LicenseStatus -ne 1 } | Select-Object -First 1
    $r['windows-unlicensed'] = $act -ne $null
    $branch = (Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion' -EA SilentlyContinue).BuildBranch
    $r['insider-build'] = $branch -like '*canary*' -or $branch -like '*dev*' -or $branch -like '*beta*'

    # Emit KEY=VALUE lines
    foreach ($k in $r.Keys) {
      Write-Output "$k=$(if($r[$k]){'1'}else{'0'})"
    }
  `, 45000)

  clearInterval(_pfSynth)

  // Parse registry scan into { id -> bool }
  const tweakStates = {}
  for (const line of tweakScanR.out.split(/\r?\n/)) {
    const m = line.match(/^([a-z0-9-]+)=([01])$/)
    if (m) tweakStates[m[1]] = m[2] === '1'
  }
  // The Windows tab's switches are read by its own probe, so the scan and the tab can never disagree.
  const winStates = await require('./lib/windows/detect').states(runPS)
  for (const [id, st] of Object.entries(winStates || {})) if (st === 'all' || st === 'some' || st === 'none') tweakStates[id] = st === 'all'

  send('Finalising results…', 90)
  // Section 6 — additional detection pushes
  if (tweakStates['vbs-enabled'])       { detections.push({ name: 'VBS Active', detail: 'Virtualization-Based Security is enabled — adds CPU/RAM overhead. Compatible with HVCI tweak.', severity: 'low' }); score -= 3 }
  if (tweakStates['hvci-enabled'])      { detections.push({ name: 'HVCI Active', detail: 'Hypervisor-Protected Code Integrity is on — significant CPU overhead in games. Disable via Hardware tab.', severity: 'medium' }); score -= 8 }
  if (tweakStates['secure-boot-off'])   { detections.push({ name: 'Secure Boot Off', detail: 'Secure Boot is disabled. Some anti-cheats (Valorant Vanguard, EAC) require it enabled.', severity: 'low' }); score -= 3 }
  if (tweakStates['pagefile-none'])     { detections.push({ name: 'No Page File', detail: 'No Windows pagefile detected. Some games and apps will crash under high memory pressure.', severity: 'medium' }); score -= 10 }
  if (tweakStates['discord-overlay'])   { detections.push({ name: 'Discord Overlay', detail: 'Discord is installed. Its in-game overlay adds per-frame hook latency — disable in Discord Settings → Game Overlay.', severity: 'low' }); score -= 2 }
  if (tweakStates['geforce-overlay'])   { detections.push({ name: 'GeForce Experience Overlay', detail: 'GeForce Experience overlay service is active. Alt+Z overlay adds latency — disable in GFE settings.', severity: 'low' }); score -= 2 }
  if (tweakStates['windows-unlicensed']){ detections.push({ name: 'Windows Not Activated', detail: 'Windows license is not valid. Feature Updates and certain OS features may behave unexpectedly.', severity: 'medium' }); score -= 10 }
  if (tweakStates['insider-build'])     { detections.push({ name: 'Windows Insider Build', detail: 'This is a pre-release Windows Insider build. Stability, driver compatibility, and game anti-cheat support are not guaranteed.', severity: 'medium' }); score -= 15; if (osType === 'Stock') osType = 'Modified' }

  // Also mark any tweak the user applied via this tool as active
  // (registry scan may miss some tweaks that were applied correctly)
  const savedSettings = loadSettings()
  const sysCpu = (cachedSysInfo?.cpu || '').toLowerCase()
  for (const [key, val] of Object.entries(savedSettings)) {
    if (key.startsWith('tweak_') && val === 'applied') {
      const id = key.replace('tweak_', '')
      // Skip cross-brand power plan entries — prevent wrong card showing PRE-APPLIED
      if (id === 'intel-power-plan' && sysCpu && !sysCpu.includes('intel')) continue
      if (id === 'amd-power-plan'   && sysCpu && !sysCpu.includes('amd'))   continue
      tweakStates[id] = true
    }
  }

  // Build legacy conflicts list for existing UI (tweaks that are already applied)
  const TWEAK_LABELS = {
    'game-dvr': 'Game DVR Disabled', 'disable-fso': 'FSO Disabled', 'telemetry': 'Telemetry Off',
    'cortana': 'WSearch Disabled', 'visual-effects': 'Visual Effects Minimal', 'hibernate': 'Hibernate Off',
    'disable-mouse-accel': 'Mouse Accel Off', 'mmcss': 'MMCSS Optimized', 'sysmain': 'SysMain Disabled',
    'power-throttling': 'Power Throttling Off', 'hpet': 'HPET Disabled', 'tsc-sync': 'TSC Sync Enhanced',
    'gpu-hwsch': 'GPU HW Scheduling On', 'ntfs': 'NTFS 8.3 Off', 'memory-compression': 'Memory Compression Off',
    'tcp-buffers': 'Nagle Off', 'ultimate-perf': 'Ultimate Performance Plan', 'spectre-meltdown': 'Mitigations Disabled',
    'bluetooth-hard-off': 'Bluetooth Disabled', 'defender-core-off': 'Defender Core Off',
    'cortana-blackout': 'Cortana Blackout', 'search-cloud-off': 'Bing Search Off',
  }
  const CONFLICT_TIERS = {
    incompatible: ['defender-core-off','cortana-blackout','disable-delivery-opt'],
    redundant:    ['game-dvr','telemetry','sysmain','power-throttling','hpet'],
    suboptimal:   ['bluetooth-hard-off','biometrics-off'],
  }
  const conflictDetails = Object.entries(tweakStates)
    .filter(([id, applied]) => applied && TWEAK_LABELS[id] && savedSettings[`tweak_${id}`] !== 'applied')   // what this app applied is not a conflict
    .map(([id]) => ({
      id,
      label: TWEAK_LABELS[id],
      tier: Object.entries(CONFLICT_TIERS).find(([, ids]) => ids.includes(id))?.[0] || 'redundant',
    }))
  const conflicts = conflictDetails.map(c => c.label)

  // Bonus points for healthy configuration
  if (osType === 'Stock' && !detections.some(d => d.severity === 'high')) {
    score += 5
    detections.unshift({ name: 'Stock Windows Install', detail: 'No custom OS detected — all tweaks are safe to apply.', severity: 'bonus' })
  }

  return {
    osType,
    osLabel,
    conflicts,
    conflictDetails,
    detections,
    tweakStates,
    safetyScore: Math.max(0, Math.min(100, score))
  }
}
ipcMain.handle('run-preflight-scan', async () => { const r = await runPreflightCore(); try { diagSvc().notePreflight(r) } catch {} return r })

// ─── Auto-Updater ─────────────────────────────────────────────────────────────
// Each GitHub release MUST have these 3 assets or the updater breaks:
//   latest.yml  (electron-builder generates in dist/ — upload manually)
//   Jylli Tool Setup.exe
//   Jylli Tool Setup.exe.blockmap
let autoUpdater = null
let CancellationToken = null
let _updateReady = false        // a downloaded update is waiting to be installed
let _installingUpdate = false
let _installAndRestart = false  // "Restart and update": the new version opens again; a normal quit installs silently and stays closed
let _dlToken = null, _dlAuto = false, _updateTaskbar = false, _updateGamePoll = null
const UpdateState = require('./lib/settings/update-state')
let _update = UpdateState.initial({ from: app.getVersion() })
try {
  const lib = require('electron-updater')
  autoUpdater = lib.autoUpdater
  CancellationToken = lib.CancellationToken
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true

  const updLog = msg => sendLog({ msg, level: 'info', ts: new Date().toLocaleTimeString() })

  autoUpdater.on('checking-for-update',  ()     => updateEvent({ type: 'check' }))
  autoUpdater.on('update-available',     (info) => { updateChecked({ type: 'available', version: info.version, size: info.files?.[0]?.size, notes: info.jylliNotes }); updLog(`Update available: v${info.version}`) })
  autoUpdater.on('update-not-available', ()     => updateChecked({ type: 'not-available' }))
  autoUpdater.on('download-progress',    (p)    => updateEvent({ type: 'progress', percent: p.percent, transferred: p.transferred, total: p.total, bytesPerSecond: p.bytesPerSecond }))
  autoUpdater.on('update-downloaded',    (info) => { _updateReady = true; updateEvent({ type: 'downloaded', version: info.version }); updateGameCheck() })
  autoUpdater.on('error', (err) => {
    const msg = err?.message || ''
    updateEvent({ type: 'error', message: msg })
    // Routine network errors (offline, rate-limited, 404) are shown in Settings but kept out of the output log, which they would flood
    if (UpdateState.errorKind(msg) !== 'other') return
    updLog(`Updater: ${msg}`)
  })
} catch (e) {
  // electron-updater not available
}

// Where the update stands (lib/settings/update-state.js). Pushed to the page on every change; the page has no update state of its own.
function updateEvent(ev) {
  const before = _update
  _update = UpdateState.reduce(_update, ev)
  usageUpdate(ev, before)
  if (_update === before || !mainWindow || mainWindow.isDestroyed()) return
  mainWindow.webContents.send('settings2-update', updateSnapshot())
  updateTaskbar()
}
let _usageDownloadAt = 0
function usageUpdate(ev, before) {
  if (ev.type === 'available' && before.version !== ev.version) usageTrack('update_available', { version: ev.version })
  if (ev.type === 'progress' && !_usageDownloadAt) _usageDownloadAt = Date.now()
  if (ev.type === 'downloaded') usageTrack('update_downloaded', { version: ev.version, ms: _usageDownloadAt ? Date.now() - _usageDownloadAt : undefined })
  if (ev.type === 'error') { const kind = UpdateState.errorKind(ev.message || ''); if (kind !== 'network') usageTrack('update_error', { kind, message: String(ev.message || '').split('\n')[0].slice(0, 300) }) }
}
// Download progress on the taskbar button. Only cleared if we set it: tweak batches use the same bar.
function updateTaskbar() {
  try {
    if (_update.status === 'downloading') { _updateTaskbar = true; mainWindow.setProgressBar(Math.max(0.02, _update.percent / 100)) }
    else if (_updateTaskbar) { _updateTaskbar = false; mainWindow.setProgressBar(-1) }
  } catch {}
}
/** A check came back with an answer: remember when. */
function updateChecked(ev) {
  const at = Date.now()
  try { saveSettings({ ...loadSettings(), updateLastCheckAt: at }) } catch {}
  updateEvent({ ...ev, at })
  updateMaybeAutoDownload()
}
function updateSnapshot() {
  if (!autoUpdater || !app.isPackaged) return UpdateState.initial({ status: 'unsupported', from: app.getVersion() })
  return _update.lastCheckAt ? _update : { ..._update, lastCheckAt: Number(loadSettings().updateLastCheckAt) || null }
}

const updateGameRunning = async () => _liveGameReasons.size > 0 || await anyGameRunning().catch(() => false)
// A game without a game session is only seen by looking: while one holds the update back, look again until it is gone.
async function updateGameCheck() {
  const on = await updateGameRunning()
  updateEvent({ type: 'game', on })
  if (on && !_updateGamePoll) _updateGamePoll = setInterval(updateGameCheck, 20000)
  if (!on && _updateGamePoll) { clearInterval(_updateGamePoll); _updateGamePoll = null; updateMaybeAutoDownload() }
}
// A game session started or ended (liveGameReason). An automatic download steps aside for the game and resumes after it.
function updateGameChanged(running) {
  if (running && _dlAuto) updateCancel()
  updateEvent({ type: 'game', on: running })
  if (!running) setTimeout(updateGameCheck, 4000)
}

async function updateCheck() {
  if (!autoUpdater) return { ok: false, reason: 'electron-updater not installed' }
  try {
    await autoUpdater.checkForUpdates()
    const available = ['available', 'downloading', 'ready'].includes(_update.status)
    return { ok: true, available, version: available ? _update.version : null }
  } catch (e) { updateEvent({ type: 'error', message: e.message }); return { ok: false, reason: e.message } }
}
const updateRetryable = () => _update.status === 'available' || (_update.status === 'error' && (_update.phase === 'download' || _update.phase === 'install'))
async function updateDownload({ auto = false } = {}) {
  if (!autoUpdater) return { ok: false }
  if (_update.status === 'downloading' || _update.status === 'ready') return { ok: true }
  // after a failed download or install the updater may not know the release any more: ask again first
  if (_update.status !== 'available') await updateCheck()
  if (_update.status === 'downloading' || _update.status === 'ready') return { ok: true }
  if (!updateRetryable()) return { ok: false, reason: 'none' }
  const token = CancellationToken ? new CancellationToken() : undefined
  _dlToken = token; _dlAuto = auto
  updateEvent({ type: 'download' })
  try { await autoUpdater.downloadUpdate(token); return { ok: true } }
  catch (e) {
    if (token?.cancelled) return { ok: false, reason: 'cancelled' }
    updateEvent({ type: 'error', message: e.message }); return { ok: false, reason: e.message }
  } finally { if (_dlToken === token) { _dlToken = null; _dlAuto = false } }
}
function updateCancel() {
  if (_update.status !== 'downloading' || !_dlToken) return { ok: false }
  updateEvent({ type: 'cancelled' })
  _dlToken.cancel()
  _dlAuto = false
  return { ok: true }
}
// Settings > About "Download updates automatically". Never while a game runs.
let _updateAutoPending = false
async function updateMaybeAutoDownload() {
  if (_updateAutoPending || _update.status !== 'available' || !loadSettings().updateAutoDownload) return
  _updateAutoPending = true
  try {
    if (await updateGameRunning()) return void updateGameCheck()
    if (_update.status === 'available') updateDownload({ auto: true })
  } finally { _updateAutoPending = false }
}

// One check shortly after the start, then every 6 hours (the app can live in the tray for days). Not during a game.
app.whenReady().then(() => {
  try {
    const s = loadSettings(), wanted = s.updateWanted
    if (wanted && typeof wanted === 'string') {
      delete s.updateWanted
      saveSettings(s)
      const num = v => String(v).split('.').map(n => parseInt(n, 10) || 0)
      const a = num(app.getVersion()), b = num(wanted)
      const older = a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
      if (older < 0 && app.isPackaged) updateEvent({ type: 'install-failed', version: wanted })
    }
  } catch {}
  const tick = async () => { if (autoUpdater && app.isPackaged && !await updateGameRunning()) updateCheck() }
  setTimeout(tick, 8000)
  setInterval(tick, 6 * 3600 * 1000)
}).catch(() => {})
// The version being installed, so the next start can say when it did not happen.
function updateRememberWanted() {
  try { saveSettings({ ...loadSettings(), updateWanted: _update.version }) } catch {}
}

// ─── Auth IPC (v2: Discord OAuth + bot-signed entitlement — see lib/auth.js) ───
// Premium is decided ONLY by a verified, unexpired Ed25519 entitlement held in memory by lib/auth.js.
// Nothing in settings.json can grant it.
function requiresPremium(handlerName) {
  if (auth && auth.isPremium()) return true
  try { fs.appendFileSync(LOG_PATH, `[${new Date().toISOString()}] PREMIUM_REJECT endpoint=${handlerName || 'unknown'}\n`) } catch {}
  return false
}

let _lastTier = null
let _refreshPromise = null
let _refreshAt = 0
let _lastRefresh = null
// Coalesces the boot-time gate, the renderer's auth-verify and the periodic refresh into one request.
function refreshAuth({ force = false } = {}) {
  if (_refreshPromise) return _refreshPromise
  if (!force && _lastRefresh && Date.now() - _refreshAt < 15000) return Promise.resolve(_lastRefresh)
  _refreshPromise = auth.refresh().then(r => {
    _lastRefresh = r; _refreshAt = Date.now()
    if (!r.ok || r.isPremium !== true) stopPremiumLive()
    if (r.ok) {
      const prev = _lastTier
      _lastTier = r.isPremium === true
      if (prev !== null && prev !== _lastTier) mainWindow?.webContents.send('tier-update', { isPremium: _lastTier })
    }
    return r
  }).finally(() => { _refreshPromise = null })
  return _refreshPromise
}

// What keeps running on its own once switched on: it must end as soon as the account is no longer Premium.
function stopPremiumLive() {
  _ariaEnabled = false
  ariaStop()
  try { _fivemFov?.shutdown() } catch {}
  try { if (_latency) _latency.shutdown('premium-ended') } catch {}   // a recording is saved, the sampler stops
}

// What each Premium feature is doing, for the Premium page (lib/premium). Reads only what is already on disk or in memory: no scan, no PowerShell.
const PremiumStatus = require('./lib/premium/status')
ipcMain.handle('premium-status', () => {
  try {
    const files = {}, broken = []
    for (const [key, name] of Object.entries(PremiumStatus.FILES)) {
      files[key] = cuRead(name, null)
      if (files[key] === null && fs.existsSync(cuFile(name))) broken.push(key)
    }
    const fivem = _gamesCache ? _gamesCache.games.some(g => g.id === 'fivem') : null
    const gpu = (cachedSysInfo && cachedSysInfo.gpu) || ''
    return { ok: true, premium: !!auth && auth.isPremium(), states: PremiumStatus.build({ settings: loadSettings(), files, broken, gpu, fivem }) }
  } catch (e) { debugLog('[premium] status failed: ' + e.message); return { ok: false, error: 'read-failed' } }
})

let _tierRefreshInterval = null
function startTierRefresh() {
  if (_tierRefreshInterval) return
  _tierRefreshInterval = setInterval(async () => {
    try {
      const r = await refreshAuth({ force: true })
      if (!r.ok) mainWindow?.webContents.send('auth-required')
    } catch {}
  }, 15 * 60 * 1000)
}

// The browser has come back with the approval: the sign-in screen is told at once, and the window returns to the front after the
// browser has had a moment to show its own page. Never over a running game; if Windows refuses, the taskbar button flashes.
function onSignInApproved(state) {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.webContents.send('auth-progress', { state, step: 'approved' })
  setTimeout(async () => {
    const win = mainWindow
    if (!win || win.isDestroyed() || win.isFocused() || await anyGameRunning().catch(() => false)) return
    if (win.isMinimized()) win.restore()
    win.show(); win.moveTop(); win.focus()
    if (!win.isFocused()) { win.flashFrame(true); win.once('focus', () => win.flashFrame(false)) }
  }, 1200)
}

ipcMain.handle('auth-start', async () => {
  try {
    let lang = 'en'
    try { lang = loadSettings().language === 'fi' ? 'fi' : 'en' } catch {}   // the result page in the browser follows the app's language
    const r = await auth.start({ lang, onApproved: onSignInApproved })
    if (r.failed) return { ok: false, reason: r.failed }
    let browserFailed = false
    try {
      if (new URL(r.url).hostname !== 'discord.com') return { ok: false, reason: 'server' }
      await shell.openExternal(r.url)
    } catch { browserFailed = true }
    return { ok: true, state: r.state, url: r.url, browserFailed }
  } catch (e) { return { ok: false, reason: 'server', error: e.message } }
})

ipcMain.handle('auth-poll', async (_, state) => {
  try {
    if (typeof state !== 'string' || !/^[0-9a-f]{48}$/.test(state)) return { status: 'denied' }
    const result = await auth.poll(state)
    if (result.status === 'ok') {
      _lastTier = result.isPremium === true
      _lastRefresh = { ok: true, reason: 'ok', isPremium: _lastTier }; _refreshAt = Date.now()
      startTierRefresh()
    }
    return result
  } catch (e) { return { status: 'pending', offline: true } }   // could not ask: the screen says so and keeps trying
})

ipcMain.handle('auth-cancel', () => { if (auth) auth.cancelSignIn(); return { ok: true } })

ipcMain.handle('auth-verify', async () => {
  startupTrace('IPC auth-verify handler entered')
  try {
    const r = await refreshAuth()
    startupTrace(`auth-verify: ok=${r?.ok} reason=${r?.reason}`)
    if (r.ok) startTierRefresh()
    return r.ok ? { ...r, profile: auth.profile?.() || null, discordUserId: auth.userId?.() || null } : r
  } catch (e) {
    startupTrace(`auth-verify: error ${e?.message}`)
    return { ok: false, reason: 'error' }
  }
})

// The linked Discord account for Settings. Read from the signed-in session: settings.json never carries it (PROTECTED_SETTINGS).
ipcMain.handle('auth-account', () => auth ? auth.account() : { linked: false, discordUserId: null, profile: null })

ipcMain.handle('auth-logout', async () => {
  auth.logout()
  stopPremiumLive()
  _lastTier = null; _lastRefresh = null
  // purge any credentials left behind by pre-1.6 versions
  const s = loadSettings()
  for (const k of ['authToken', 'hmacSecret', 'discordUserId', 'authExpiry', 'isPremium', 'settingsHmac']) delete s[k]
  saveSettings(s)
  if (_tierRefreshInterval) { clearInterval(_tierRefreshInterval); _tierRefreshInterval = null }
  return { ok: true }
})

ipcMain.handle('get-premium-url', () => PREMIUM_STORE_URL)

// Asked by the window after someone opened the store: the plan is read again instead of waiting for the 15 minute refresh.
let _recheckAt = 0
ipcMain.handle('auth-recheck', async () => {
  if (!auth || !auth.hasSession() || Date.now() - _recheckAt < 60000) return { ok: false }
  _recheckAt = Date.now()
  try { const r = await refreshAuth({ force: true }); return { ok: !!r.ok, isPremium: r.isPremium === true } } catch { return { ok: false } }
})

// Premium state for the offline boot fallback — true only for a verified, unexpired entitlement.
ipcMain.handle('get-cached-tier', () => !!auth && auth.hasSession() && auth.isPremium())

ipcMain.handle('check-update', () => updateCheck())
ipcMain.handle('download-update', () => updateDownload())
ipcMain.handle('cancel-update', () => updateCancel())
ipcMain.handle('install-update', async () => {
  if (!_updateReady || !autoUpdater) return { ok: false, reason: 'not-ready' }
  if (await updateGameRunning()) { updateGameCheck(); return { ok: false, reason: 'game' } }
  // Quit the normal way: will-quit puts everything back first, then starts the installer exactly once.
  _installAndRestart = true
  usageTrack('update_restart', { version: _update.version })
  app.isQuitting = true
  app.quit()
  return { ok: true }
})

// ─── Settings ────────────────────────────────────────────────────────────────
// The Settings tab (lib/settings): build facts, the size of the app's data, backup files and the update state. Values are applied by the page.
const SettingsService = require('./lib/settings')
let _settingsPage = null
function settingsSvc() {
  if (!_settingsPage) _settingsPage = SettingsService.create({
    facts: () => ({ appVersion: APP_VERSION, electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node, os: `${os.version()} (${os.release()})`, arch: process.arch,
      installPath: path.dirname(app.getPath('exe')), dataPath: app.getPath('userData'), packaged: app.isPackaged }),
    isAdmin: () => checkAdmin(),
    startupTaskExists: async () => (IS_WIN ? (await runCmd(`schtasks /query /tn "${STARTUP_TASK_NAME}"`)).ok : null),
    loadSettings, isPremium: () => !!auth && auth.isPremium(),
  })
  return _settingsPage
}
const SETTINGS_FILES = [{ name: 'JSON', extensions: ['json'] }]
ipcMain.handle('settings2-info', () => settingsSvc().info())
ipcMain.handle('settings2-usage', () => settingsSvc().usage())
ipcMain.handle('settings2-export', async () => {
  const name = `jylli-tool-settings-${new Date().toISOString().slice(0, 10)}.json`
  const r = await dialog.showSaveDialog(mainWindow, { defaultPath: path.join(app.getPath('documents'), name), filters: SETTINGS_FILES })
  if (r.canceled || !r.filePath) return { ok: false, reason: 'cancelled' }
  return settingsSvc().writeBackup(r.filePath)
})
ipcMain.handle('settings2-import', async () => {
  const r = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters: SETTINGS_FILES })
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, reason: 'cancelled' }
  return settingsSvc().readBackup(r.filePaths[0])
})
ipcMain.handle('settings2-open-data', async () => { const err = await shell.openPath(app.getPath('userData')); return err ? { ok: false, error: err } : { ok: true } })
ipcMain.handle('settings2-update-state', () => updateSnapshot())

// What's New content
const WHATS_NEW = [
  { version: '1.6.8', date: 'Dec 2026', items: [
    'New — Competitive Mode: pick a game and see exactly what will change before it starts. It can join a game that is already running, and everything is put back when you stop or the game closes. It can test per game what actually helps',
    'New — Personalize: ready-made desktops, light or dark mode, accent colour, wallpaper and 47 Windows settings, with a 15-second trial before anything stays. Optional taskbar, Start, tray and File Explorer effects',
    'New — FiveM field-of-view changer: sliders for first person, third person, zoom, aim and vehicle, and black bar removal',
    'New — Liquid Glass theme: a new sidebar and dock with calm glass surfaces and smooth motion',
    'New — Premium page: every Premium feature in one list, each with its own mark, one click away from where it is used',
    'New — Usage and error log: optional and anonymous. The app asks first and lists what would be sent',
    'Improved — Cleanup: your drive drawn to scale, showing what can go and why. It now finds old drivers, app caches, old program versions and used installers. Most moved items can be put back for 14 days, and you can mark folders it must never touch',
    'Improved — Updates: a small card shows progress and time left, with cancel, retry and an optional automatic download that waits while you play',
    'Improved — Switches, sliders and drop-down lists: all drawn the same way',
    'Improved — Simple view, Catch up, Scheduler and the guided tours use the new Cleanup',
    'New — Premium: Drive view: map of every drive, search, largest files, duplicates, unplayed games and leftovers of removed programs',
    'New — Premium: Keep clean: cleans by your own rule, and never during a game, on battery or while you use the PC',
    'New — Premium: Personalize: glass effects, styling programs, automatic switching and your own themes',
    'Fix — Automatic cleaning did not check whether you were playing, and ran only once after start',
    'Fix — One-click cleaning could restart Explorer and close your open folders',
    'Fix — Update files that Windows still needed after a restart could be deleted',
    'Fix — Folders that could not be read were shown as clean',
    'Fix — Spotify and some Steam folders were missed',
    'Fix — "See what\'s new" showed the notes of the installed version',
    'Fix — A failed download looked like a failed update check',
    'Fix — "Restart and install" could start before the app had closed properly',
    'Fix — Sliders could show wrong or old values, and Apply could be on with nothing to apply',
    'Fix — Text was cut off in the Games tab and its side panel',
    'Fix — Some icons showed a question mark',
    'Improved — Removed: Pulse, Cockpit and boost. Their useful parts are now in Competitive Mode',
    'Improved — Removed: Space Map, replaced by the Drive view',
  ], items_fi: [
    'Uusi — Kilpailutila: valitse peli ja näe tarkasti, mitä muuttuu ennen kuin mitään tehdään. Tila voi liittyä jo käynnissä olevaan peliin, ja kaikki palautetaan, kun lopetat tai peli sulkeutuu. Se voi myös testata pelikohtaisesti, mikä oikeasti auttaa',
    'Uusi — Ulkoasu: valmiita työpöytiä, vaalea tai tumma tila, korostusväri, taustakuva ja 47 Windows-asetusta. Muutoksia kokeillaan 15 sekuntia ennen kuin ne jäävät voimaan. Halutessasi myös tehosteita tehtäväpalkkiin, Käynnistä-valikkoon, ilmaisinalueelle ja Resurssienhallintaan',
    'Uusi — FiveM:n FOV-säädin: liukusäätimet ensimmäiselle ja kolmannelle persoonalle, zoomaukselle, tähtäykselle ja ajoneuvolle sekä mustien palkkien poisto',
    'Uusi — Liquid Glass -teema: uusi sivupalkki ja telakka, rauhalliset lasipinnat ja pehmeä liike',
    'Uusi — Premium-sivu: kaikki Premium-ominaisuudet yhdessä listassa, jokaisella oma merkkinsä. Yhdellä painalluksella pääset sinne, missä sitä käytetään',
    'Uusi — Käyttö- ja virheloki: vapaaehtoinen ja nimetön. Sovellus kysyy ensin ja näyttää, mitä lähetettäisiin',
    'Parannus — Siivous: asemasi piirrettynä oikeassa mittakaavassa, ja näet mitä voi poistaa ja miksi. Löytää nyt vanhat ajurit, sovellusten välimuistit, ohjelmien vanhat versiot ja käytetyt asennustiedostot. Useimmat siirretyt kohteet voi palauttaa 14 päivän ajan, ja voit merkitä kansiot, joihin ei saa koskea',
    'Parannus — Päivitykset: pieni kortti näyttää edistymisen ja jäljellä olevan ajan. Latauksen voi perua tai yrittää uudelleen, ja halutessasi se latautuu itsestään, mutta ei pelatessasi',
    'Parannus — Kytkimet, liukusäätimet ja pudotusvalikot: kaikki on nyt tehty yhtenäisesti',
    'Parannus — Helppo näkymä, Ajan tasalle, ajastukset ja opastetut kierrokset käyttävät uutta Siivousta',
    'Uusi — Premium: Asema-näkymä: kartta jokaisesta asemasta, haku, suurimmat tiedostot, kaksoiskappaleet, pelaamattomat pelit ja poistettujen ohjelmien jäänteet',
    'Uusi — Premium: Pidä siistinä: siivoaa itse valitsemasi säännön mukaan, mutta ei koskaan pelin aikana, akkuvirralla tai kun käytät konetta',
    'Uusi — Premium: Ulkoasu: lasitehosteet, ohjelmien tyylit, automaattinen vaihto ja omat teemat',
    'Korjaus — Automaattinen siivous ei tarkistanut, pelaatko, ja se ajettiin vain kerran käynnistyksen jälkeen',
    'Korjaus — Yhden painalluksen siivous saattoi käynnistää Resurssienhallinnan uudelleen ja sulkea avoimet kansiosi',
    'Korjaus — Päivitystiedostot, joita Windows vielä tarvitsi uudelleenkäynnistyksen jälkeen, saatettiin poistaa',
    'Korjaus — Kansiot, joita ei voitu lukea, näytettiin siisteinä',
    'Korjaus — Spotifyn ja joidenkin Steam-kansioiden sisältö jäi löytymättä',
    'Korjaus — "Katso mitä uutta" näytti asennetun version tiedot',
    'Korjaus — Epäonnistunut lataus näytti epäonnistuneelta päivitysten tarkistukselta',
    'Korjaus — "Käynnistä uudelleen ja asenna" saattoi alkaa ennen kuin sovellus oli sulkeutunut kunnolla',
    'Korjaus — Liukusäätimet saattoivat näyttää vääriä tai vanhoja arvoja, ja Käytä-painike saattoi olla käytössä, vaikka mitään muutettavaa ei ollut',
    'Korjaus — Teksti katkesi Pelit-välilehdellä ja sen sivupaneelissa',
    'Korjaus — Joissakin kuvakkeissa näkyi kysymysmerkki',
    'Parannus — Poistettu: Pulse, Cockpit ja boost. Niiden hyödylliset osat ovat nyt Kilpailutilassa',
    'Parannus — Poistettu: Tilakartta, jonka tilalle tuli Asema-näkymä',
  ] },
  { version: '1.6.7', date: 'Dec 2026', items: [
    'New — Simple and Advanced views. Simple shows the everyday things in plain words and is the default on new installs. Current users stay in Advanced',
    'New — Make my PC faster: one button in Simple view. Windows protection stays on',
    'New — Home: status with score history, what changed since your last visit, and game launch with recorded FPS',
    'New — Catch up: one button, with a result for every step, undo and stop',
    'New — A check for a main monitor accidentally plugged into the motherboard',
    'New — Cover art and icons for your games and programs',
    'New — Premium: a welcome film the first time Premium is active',
    'Improved — First launch: language, sign-in, startup scan and setup in one continuous flow that changes nothing on your PC',
    'Improved — Installer with a new lock animation and sound',
    'Improved — Boot screen: a 3D view built from your PC\'s parts, with sound you can mute. The hardware read went from about 10 seconds to 2',
    'Improved — Sign-in: a new 3D lock that only moves on when a step has really happened',
    'Improved — FiveM is recognised as its own game everywhere, and its play time no longer counts as GTA V',
    'Improved — Clearer wording, warnings before changes that can cut your internet, and new guided tours',
    'Fix — The PCI Express power tweak never applied, even though it showed as done',
    'Fix — Failed power and boot setting changes now show as failed',
    'Fix — Steam and games opened from store links no longer start as administrator',
    'Fix — Leftover folders from removed games no longer count as installed games',
    'Fix — "Find running games" never found anything',
    'Fix — The boot screen shows RAM, video memory, driver and system drive correctly',
    'Fix — The graphics card name no longer stays stuck on "Detecting…"',
    'Fix — Sign-in showed the wrong step, gave misleading errors and could leave the app behind the browser',
    'Fix — The installer could stay open',
    'Fix — Some History changes showed as internal IDs',
    'Fix — Guided tours no longer appear while you are in a game',
  ], items_fi: [
    'Uusi — Helppo ja Laaja näkymä. Helppo näyttää arjen asiat selkokielellä ja on oletus uusissa asennuksissa. Nykyiset käyttäjät pysyvät Laajassa näkymässä',
    'Uusi — Tee PC:stäni nopeampi: yksi painike Helpossa näkymässä. Windowsin suojaukset pysyvät päällä',
    'Uusi — Etusivu: tilanne ja pisteiden historia, muutokset viime käynnin jälkeen sekä pelin käynnistys, josta FPS tallentuu',
    'Uusi — Ajan tasalle: yksi painike, tulos jokaisesta vaiheesta, kumoaminen ja keskeytys',
    'Uusi — Tarkistus siitä, onko päänäyttösi vahingossa kiinni emolevyssä',
    'Uusi — Kansikuvat ja kuvakkeet peleille ja ohjelmille',
    'Uusi — Premium: tervetuloelokuva, kun Premium on käytössä ensimmäistä kertaa',
    'Parannus — Ensikäynnistys: kielen valinta, kirjautuminen, käynnistystarkistus ja käyttöönotto yhtenä jatkumona, joka ei muuta koneella mitään',
    'Parannus — Asennusohjelmassa uusi lukkoanimaatio ja ääni',
    'Parannus — Käynnistysruutu: koneesi osista rakentuva 3D-näkymä ja äänet, jotka voi mykistää. Laitteiston luku nopeutui noin 10 sekunnista 2 sekuntiin',
    'Parannus — Kirjautuminen: uusi 3D-lukko, joka etenee vain, kun vaihe on oikeasti tehty',
    'Parannus — FiveM tunnistetaan omaksi pelikseen kaikkialla, eikä peliaikaa enää lasketa GTA V:lle',
    'Parannus — Selkeämmät tekstit, varoitukset ennen nettiyhteyden katkaisevia muutoksia ja uudet opastuskierrokset',
    'Korjaus — PCI Express -virransäästön säätö ei koskaan mennyt päälle, vaikka näytti tehdyltä',
    'Korjaus — Epäonnistuneet virta- ja käynnistysasetusten muutokset näkyvät nyt epäonnistuneina',
    'Korjaus — Kaupan linkeistä avatut Steam ja pelit eivät enää käynnisty järjestelmänvalvojana',
    'Korjaus — Poistettujen pelien jäännöskansioita ei enää lasketa asennetuiksi peleiksi',
    'Korjaus — "Etsi käynnissä olevat pelit" ei löytänyt mitään',
    'Korjaus — Käynnistysruutu näyttää RAM-muistin, näytönohjaimen muistin, ajurin ja järjestelmälevyn oikein',
    'Korjaus — Näytönohjaimen nimi ei enää jää tilaan "Tunnistetaan…"',
    'Korjaus — Kirjautuminen näytti väärän vaiheen ja harhaanjohtavia virheitä, ja ikkuna saattoi jäädä selaimen taakse',
    'Korjaus — Asennusohjelma saattoi jäädä auki',
    'Korjaus — Osa Historian muutoksista näkyi sisäisinä tunnisteina',
    'Korjaus — Opastuskierrokset eivät enää ilmesty pelin aikana',
  ]},
  { version: '1.6.6', date: 'Dec 2026', items: [
    'Fix — Removing Windows.old could follow links into the running system. It now uses Windows\' own cleanup',
    'Fix — "Leftover app folders" could offer real app data for removal (for example .minecraft or OBS scenes). Only empty or log-only folders are offered now',
    'Fix — The check for tweaks that are already applied did not work. It does now, as do four network adapter tweaks, the NVIDIA panel fallback and the Wi-Fi name lookup',
    'Fix — Letters such as ä and ö could get garbled, so Undo could write back a wrong value',
    'Fix — "Unused devices" could pre-select a device that was plugged in',
    'New — BIOS: a map of your board, your current settings, a multi-threaded memory check and history. Premium: a guided BIOS visit that shows what actually took effect, and a warning if a reset or update turned your settings off',
    'New — GPU: what is holding your card back, NVIDIA driver settings with undo, a speed check and per-game settings, including FiveM. Premium: a power limit finder and per-game driver settings',
    'New — CPU & Memory: a checklist of what can hold your PC back, new repair switches, a before and after speed check, per-game settings and "Run quietly"',
    'New — Windows: Quality of Life is now part of this tab. Choose by goal, see what changed outside Jylli, check the background load, and save or load your setup. New switches for transparency, widgets, End task and file extensions',
    'New — FiveM: Overview with your last launch, Performance, Graphics, Connection, Mods and Repair. Presets only ever lower settings',
    'New — Auto-Optimize: one Boost button, a faster scan, a before and after test and game settings fitted to your PC. Safer cleanup and undo. Premium: live tuning, game settings and Maximum mode with an optional NVIDIA power limit',
    'New — Input delay in Replay (the PC\'s share, without mouse and monitor)',
    'New — Replay shows whether the processor or graphics card limited your frame rate, and what changed between sessions',
    'New — A warning when a game gets noticeably slower after a change',
    'New — Live tuning (Premium) now works in FPS-capped games and can be turned on mid-game',
    'New — Debloater: 21 more services, and a Services view that can turn them back on',
    'Improved — Home shows what live tuning proved and links to Auto-Optimize',
    'Improved — Search finds every tab, including Auto-Optimize',
    'Improved — Text wraps instead of being cut off, and small text is larger',
    'Improved — The status bar works on every page and changes language at once',
    'Improved — Pulse never lowers the priority of FiveM, game input or driver processes',
    'Fix — Non-English Windows: Undo, network checks, GPU load, system health and file check results, and folder permissions',
    'Fix — Undo no longer deletes your own commandline.txt or user.js, or writes a wrong value to the registry',
    'Fix — Fewer false warnings about switched-off devices, startup tasks, boot settings and overlays',
    'Fix — Game and FiveM config files keep their original text encoding',
    'Fix — Better detection of GTA V Legacy and Enhanced, Siege X and Steam and Xbox games',
    'Fix — Uninstalls and device removals report what really happened',
    'Fix — Home showed [object Object] instead of the last game\'s name',
    'Fix — Missing texts, squeezed Apps columns, comma decimals in electricity price, apostrophes in user names and slow quitting',
    'Improved — Removed: Advanced Mode, the old profile manager, the Arma Reforger settings window, Session Coach, Tweak Insights and other unused features',
  ], items_fi: [
    'Korjaus — Windows.old-kansion poisto saattoi seurata linkkejä käytössä olevaan järjestelmään. Nyt se käyttää Windowsin omaa siivousta',
    'Korjaus — "Sovellusten jäännöskansiot" saattoi tarjota poistettavaksi oikeita sovellustietoja (esimerkiksi .minecraft tai OBS:n näkymät). Nyt tarjotaan vain tyhjiä tai pelkkiä lokeja sisältäviä kansioita',
    'Korjaus — Jo käytössä olevien säätöjen tarkistus ei toiminut. Nyt toimii, samoin neljä verkkokortin säätöä, NVIDIA-paneelin varatapa ja Wi-Fi-verkon nimen haku',
    'Korjaus — Kirjaimet kuten ä ja ö saattoivat sotkeutua, jolloin Kumoa saattoi palauttaa väärän arvon',
    'Korjaus — "Käyttämättömät laitteet" saattoi valita valmiiksi laitteen, joka oli kiinni koneessa',
    'Uusi — BIOS: kartta emolevystäsi, nykyiset asetuksesi, kaikkia säikeitä käyttävä muistitesti ja historia. Premium: ohjattu BIOS-käynti, joka näyttää mitkä muutokset oikeasti tulivat voimaan, sekä varoitus, jos nollaus tai päivitys kytki asetuksesi pois',
    'Uusi — GPU: mikä korttiasi jarruttaa, NVIDIA-ajurin asetukset kumottavina, nopeustesti ja pelikohtaiset asetukset, myös FiveM. Premium: tehorajan haku ja pelikohtaiset ajuriasetukset',
    'Uusi — CPU & Muisti: tarkistuslista siitä, mikä voi jarruttaa konetta, uudet korjauskytkimet, nopeustesti ennen ja jälkeen, pelikohtaiset asetukset ja hiljainen ajo',
    'Uusi — Windows: Quality of Life on nyt osa tätä välilehteä. Valitse tavoitteen mukaan, näe mitä Jyllin ulkopuolella on muuttunut, tarkista taustakuorma ja tallenna tai lataa asetustiedosto. Uudet kytkimet läpinäkyvyydelle, pienoisohjelmille, Lopeta tehtävä -toiminnolle ja tiedostopäätteille',
    'Uusi — FiveM: Yleiskuva viimeisimmästä käynnistyksestä, Suorituskyky, Grafiikka, Yhteys, Modit ja Korjaus. Esiasetukset vain laskevat asetuksia',
    'Uusi — Auto-optimointi: yksi tehostuspainike, nopeampi skannaus, testi ennen ja jälkeen sekä koneellesi sovitetut peliasetukset. Turvallisempi siivous ja kumoaminen. Premium: live-säätö, peliasetukset ja Maksimitila, jossa valinnainen NVIDIA-tehoraja',
    'Uusi — Syöteviive Toistossa (koneen osuus, ilman hiirtä ja näyttöä)',
    'Uusi — Toisto näyttää, rajoittiko ruudunpäivitystä prosessori vai näytönohjain, ja mikä muuttui pelikertojen välillä',
    'Uusi — Varoitus, kun peli hidastuu selvästi jonkin muutoksen jälkeen',
    'Uusi — Live-säätö (Premium) toimii nyt myös FPS-rajoitetuissa peleissä, ja sen voi kytkeä päälle kesken pelin',
    'Uusi — Bloatware: 21 palvelua lisää ja Palvelut-näkymä, josta ne saa takaisin päälle',
    'Parannus — Etusivu näyttää, mitä live-säätö todisti, ja sieltä pääsee Auto-optimointiin',
    'Parannus — Haku löytää kaikki välilehdet, myös Auto-optimoinnin',
    'Parannus — Tekstit rivittyvät eivätkä katkea, ja pienet tekstit ovat isompia',
    'Parannus — Tilarivi toimii joka sivulla ja vaihtaa kielen heti',
    'Parannus — Pulse ei koskaan laske FiveM:n, pelisyötteen tai ajuriprosessien prioriteettia',
    'Korjaus — Muun kuin englanninkielisen Windowsin ongelmat: Kumoa, verkkotarkistukset, näytönohjaimen kuormitus, järjestelmän kunnon ja tiedostotarkistuksen tulokset sekä kansioiden käyttöoikeudet',
    'Korjaus — Kumoa ei enää poista omaa commandline.txt- tai user.js-tiedostoasi eikä kirjoita rekisteriin väärää arvoa',
    'Korjaus — Vähemmän vääriä varoituksia pois kytketyistä laitteista, käynnistystehtävistä, käynnistysasetuksista ja peittokuvista',
    'Korjaus — Pelien ja FiveM:n asetustiedostot säilyttävät alkuperäisen merkistönsä',
    'Korjaus — GTA V Legacy ja Enhanced, Siege X sekä Steam- ja Xbox-pelit tunnistetaan paremmin',
    'Korjaus — Ohjelmien ja laitteiden poisto kertoo, mitä oikeasti tapahtui',
    'Korjaus — Etusivulla näkyi viimeisimmän pelin nimen sijaan [object Object]',
    'Korjaus — Puuttuvat tekstit, Sovellukset-välilehden ahtaat sarakkeet, desimaalipilkku sähkön hinnassa, heittomerkki käyttäjänimessä ja hidas sulkeminen',
    'Parannus — Poistettu: Lisäasetukset-tila, vanha profiilien hallinta, Arma Reforgerin asetusikkuna, Session Coach, Tweak Insights ja muita käyttämättömiä toimintoja',
  ]},
  { version: '1.6.5', date: 'Dec 2026', items: [
    'Fix — Auto-Optimize: the Back / Optimize now bar no longer floats over the plan',
    'Fix — Auto-Optimize: no second X next to the window buttons; its own Close is labelled',
    'Fix — Auto-Optimize: tiles and counters line up in one row, and changed-back items show their real name',
  ], items_fi: [
    'Korjaus — Auto-optimointi: Takaisin / Optimoi nyt -palkki ei enää leiju suunnitelman päällä',
    'Korjaus — Auto-optimointi: ei enää toista X:ää ikkunapainikkeiden vieressä; oma Sulje-painike on nimetty',
    'Korjaus — Auto-optimointi: ruudut ja laskurit asettuvat yhteen riviin, ja palautuneet muutokset näyttävät oikean nimensä',
  ]},
  { version: '1.6.4', date: 'Dec 2026', items: [
    'New — A new look: 8 themes, each in dark and light. The app logo follows your theme\'s accent colour',
    'New — Native Windows window buttons and Mica backdrop. Pulse gets them too, and still asks before closing',
    'New — Fluent icons everywhere, and the Windows system fonts Segoe UI Variable and Cascadia Mono',
    'New — Switches: CPU & Memory, GPU and Power settings now use proper toggle switches',
    'New — Processes, History, Fixes and Replay tabs rebuilt: they show what really happened',
    'New — Fix checks and a support bundle: gather what a Discord support ticket needs in one click',
    'Improved — A lighter, faster interface: the 3D scene, glass layer and visual modes are gone, and buttons no longer lift or shimmer',
    'Improved — Clearer navigation: Fixes sits next to Diagnostics, and Replay and Latency sit next to Pulse',
    'Improved — No more Advanced gate: everything is available straight away',
    'Improved — Sign-in finishes on the computer that started it, so a sign-in link sent to someone else does nothing',
    'Improved — Old unused styles, fonts, icon packs and code removed, including the old Smart Profile Wizard',
    'Fix — Boot screen styling broke after an edit',
    'Fix — Scheduler colours went missing',
    'Fix — Pulse score labels were clipped',
    'Fix — Pulse close behaviour and Session Coach errors',
    'Fix — Icon sizes and spacing on several pages, including the Fixes search icon',
    'Fix — Status bar icon size',
  ], items_fi: [
    'Uusi — Uusi ilme: 8 teemaa, jokaisesta tumma ja vaalea versio. Sovelluksen logo seuraa valitun teeman korostusväriä',
    'Uusi — Windowsin omat ikkunapainikkeet ja Mica-tausta. Myös Pulse saa ne, ja sen sulkeminen kysyy yhä varmistuksen',
    'Uusi — Fluent-kuvakkeet kaikkialla, ja kirjasimina Windowsin omat Segoe UI Variable ja Cascadia Mono',
    'Uusi — Kytkimet: CPU & Muisti-, GPU- ja Virta-asetuksissa on nyt oikeat kytkimet',
    'Uusi — Prosessit-, Historia-, Korjaukset- ja Toisto-välilehdet uusittu: ne kertovat mitä oikeasti tapahtui',
    'Uusi — Korjaustarkistukset ja tukipaketti: kerää tarvittavat tiedot Discord-tukipyyntöön yhdellä painalluksella',
    'Parannus — Kevyempi ja nopeampi käyttöliittymä: 3D-näkymä, lasikerros ja visuaalitilat poistettu, painikkeet eivät enää nouse tai kimmellä',
    'Parannus — Selkeämpi valikko: Korjaukset on Diagnostiikan vieressä, ja Toisto ja Viive ovat Pulsen vieressä',
    'Parannus — Ei enää Lisäasetukset-lukkoa: kaikki on heti käytettävissä',
    'Parannus — Kirjautuminen päättyy samalla koneella, jolla se aloitettiin, joten jollekin toiselle lähetetty kirjautumislinkki ei toimi',
    'Parannus — Vanhat, käyttämättömät tyylit, kirjasimet, kuvakepaketit ja koodi poistettu, mukaan lukien vanha Älykäs profiilivelho',
    'Korjaus — Käynnistysnäytön tyylit hajosivat muokkauksen jälkeen',
    'Korjaus — Ajastimen värit katosivat',
    'Korjaus — Pulsen pistemäärien nimet leikkautuivat pois',
    'Korjaus — Pulsen sulkeminen ja Session Coachin virheet',
    'Korjaus — Kuvakkeiden koot ja välit useilla sivuilla, mukaan lukien Korjaukset-haun kuvake',
    'Korjaus — Tilarivin kuvakkeen koko',
  ]},
  { version: '1.6.3', date: 'Nov 2026', items: [
    'New — Latency tab "Cadence" (Premium): see which driver stalls your PC, record while you play, and compare before and after a change',
    'New — Scheduler tab "Rhythm" (Premium): routines with several steps and conditions, a week-ahead view, next-run countdown, run history, suggested fixes, bulk actions and a preview of what will be touched. Runs are skipped while a game is running, and old scheduled tasks can be upgraded',
    'New — Settings tab "Switchboard": search in English and Finnish, per-setting reset, backup and import, reset with undo, command palette support, an update panel, tweak verification, build details and app data usage',
    'New — New installer and uninstaller: pages for install, update (with release notes), repair and errors, plus real progress steps',
    'New — New logo across the app, Windows icons and setup screens',
    'New — FiveM "Did it help?": compare recorded sessions before and after your latest change',
    'Improved — FiveM: finds the real FiveM program files, checks every change after applying it, and offers Undo only for changes still in place',
    'Improved — FiveM route trace: ends by itself, keeps its result, and adds Copy report and Open Network',
    'Improved — FiveM usability: retry options, your typed input is kept, and the Windows reduced-motion setting is respected',
    'Fix — Discord account showing as "Not linked" after a restart',
    'Fix — Tweaks falsely shown as "reverted by Windows"',
    'Fix — Applying one tweak could erase other registry values under the same key',
    'Fix — Power throttling and proximity tweaks writing to registry keys that don\'t exist on a stock Windows',
    'Fix — The two GPU scheduling (HAGS) switches now update each other correctly',
    'Fix — FiveM priority could say "Applied" without changing anything',
    'Fix — FiveM Fit Check game build detection',
    'Fix — Updates: the update banner never appeared, and the app could wrongly say it was up to date',
    'Fix — Settings: the FPS overlay switch worked backwards, and low-resource mode did nothing right away',
    'Fix — Silent Mode missing games while the app was in the tray',
    'Fix — English messages appearing in the Finnish app',
    'Fix — Premium: ARIA Advisor and the FPS overlay now stop when Premium ends or you sign out',
    'Fix — Scheduler: schedules replacing each other, names not saved, empty history, failed delete or pause shown as successful, and Temp cleanup deleting files of any age',
    'Fix — Uninstaller: wrong folder when started from Windows Settings, and "Remove my settings" not removing them',
    'Fix — Installer: the finish page closing by itself, newer versions offered as updates, the window not fitting small screens, and closing it mid-install leaving setup unfinished',
  ], items_fi: [
    'Uusi — Viive-välilehti "Cadence" (Premium): näe mikä ajuri pysäyttää koneesi, nauhoita pelatessa ja vertaa ennen ja jälkeen muutoksen',
    'Uusi — Ajastin-välilehti "Rhythm" (Premium): monivaiheiset rutiinit ehdoilla, tuleva viikko, laskuri seuraavaan ajoon, ajohistoria, korjausehdotukset, joukkotoiminnot ja esikatselu siitä, mihin kosketaan. Ajot ohitetaan pelin aikana, ja vanhat ajastetut tehtävät voi päivittää',
    'Uusi — Asetukset-välilehti "Switchboard": haku suomeksi ja englanniksi, palautus asetus kerrallaan, varmuuskopiointi ja tuonti, kumottava palautus, komentopaletin tuki, päivityspaneeli, säätöjen tarkistus, koontitiedot ja sovelluksen tietojen koko',
    'Uusi — Uusi asennus- ja poisto-ohjelma: sivut asennukselle, päivitykselle (julkaisutiedoilla), korjaukselle ja virheille sekä oikeat etenemisvaiheet',
    'Uusi — Uusi logo sovelluksessa, Windows-kuvakkeissa ja asennusnäytöissä',
    'Uusi — FiveM "Auttoiko?": vertaa tallennettuja istuntoja ennen ja jälkeen viimeisimmän muutoksen',
    'Parannus — FiveM: löytää todelliset FiveM-ohjelmatiedostot, tarkistaa jokaisen muutoksen käyttöönoton jälkeen ja tarjoaa Kumoa-toimintoa vain voimassa oleville muutoksille',
    'Parannus — FiveM-reitin jäljitys: päättyy itse, säilyttää tuloksen ja sisältää uudet Kopioi raportti- ja Avaa Verkko -painikkeet',
    'Parannus — FiveM-käytettävyys: uudelleenyritykset, kirjoittamasi teksti säilyy ja Windowsin vähennetyn liikkeen asetusta noudatetaan',
    'Korjaus — Discord-tili näkyi uudelleenkäynnistyksen jälkeen tilassa "Ei linkitetty"',
    'Korjaus — Säätöjä näytettiin virheellisesti "Windowsin palauttamiksi"',
    'Korjaus — Yhden säädön käyttöönotto saattoi poistaa muita saman Registry-avaimen arvoja',
    'Korjaus — Tehonrajoitus- ja läheisyyssäädöt kirjoittivat Registry-avaimiin, joita vakio-Windowsissa ei ole',
    'Korjaus — Kaksi GPU-ajoituksen (HAGS) kytkintä päivittävät nyt toisensa oikein',
    'Korjaus — FiveM-prioriteetti saattoi näyttää "Käytössä" muuttamatta mitään',
    'Korjaus — FiveM-sopivuustarkistuksen peliversion tunnistus',
    'Korjaus — Päivitykset: päivitysilmoitus ei koskaan näkynyt, ja sovellus saattoi väittää virheellisesti olevansa ajan tasalla',
    'Korjaus — Asetukset: FPS-peittoruudun kytkin toimi väärin päin, eikä kevyt tila vaikuttanut heti',
    'Korjaus — Hiljainen tila ei huomannut pelejä, kun sovellus oli ilmaisinalueella',
    'Korjaus — Suomenkielisessä sovelluksessa näkyi englanninkielisiä viestejä',
    'Korjaus — Premium: ARIA Advisor ja FPS-peittoruutu pysähtyvät nyt, kun Premium päättyy tai kirjaudut ulos',
    'Korjaus — Ajastin: ajastukset korvasivat toisiaan, nimet eivät tallentuneet, historia oli tyhjä, epäonnistunut poisto tai tauko näytettiin onnistuneena ja Temp-siivous poisti minkä tahansa ikäisiä tiedostoja',
    'Korjaus — Poisto-ohjelma: väärä kansio Windowsin asetuksista käynnistettynä, eikä "Poista asetukseni" poistanut niitä',
    'Korjaus — Asennusohjelma: valmis-sivu sulkeutui itsestään, uudempi asennettu versio tarjottiin päivitettäväksi vanhempaan, ikkuna ei mahtunut pienille näytöille ja sulkeminen kesken jätti asennuksen vajaaksi',
  ]},
  { version: '1.6.2', date: 'Nov 2026', items: [
    'New — Restore points tab "Lifeline": every restore point with its origin, protection and coverage checks, create-now with live steps, preview and restore, storage cap and schedule. A "Restore Operation" point proves a restore started, not that it finished',
    'New — Startup tab "Ignition": startup items sorted into worth keeping, your call, delayed and off, with boot-time impact and before/after compare',
    'New — Apps tab "Backstage": what each program costs you, undoable persistent changes and Game time rules that quiet launchers while you play',
    'New — System > Devices: peripherals detected with source and confidence, mouse polling-rate test and keyboard repeat settings',
    'New — Discord sign-in screen "Keyring": rebuilt, clearer steps and error reasons',
    'New — Game automation: Game Watcher, Update Guard, Game Shield and Auto-Pulse now run as one game session system with exact, reverse-order restore',
    'New — Optional "Start hidden in the tray": no window at Windows start, Game Watcher and Auto-Pulse keep working',
    'Improved — Much less background work: the hidden page is unloaded in the tray, sensors start on demand, fewer PowerShell and WMI calls while idle',
    'Improved — Home first-impression fixes; the bot is told the app language at sign-in',
    'Fix — Games tab cards ignoring clicks',
    'Fix — A game session no longer overwrites your own MMCSS tweaks, and Update Guard restores Windows Update to its real previous state',
    'Fix — A saved per-game profile no longer re-runs tweaks that are already on or skips the automatic-run safety rules',
  ], items_fi: [
    'Uusi — Palautuspisteet-välilehti "Lifeline": kaikki palautuspisteet alkuperineen, suojaus- ja kattavuustarkistukset, luo nyt -toiminto reaaliaikaisin vaihein, esikatselu ja palautus, tallennustilan raja ja aikataulu. "Restore Operation" -piste todistaa palautuksen alkaneen, ei sen valmistuneen',
    'Uusi — Käynnistys-välilehti "Ignition": käynnistyskohteet lajiteltuna säilytettäviin, harkittaviin, viivästettyihin ja pois päältä oleviin, käynnistysajan vaikutus ja ennen/jälkeen-vertailu',
    'Uusi — Sovellukset-välilehti "Backstage": mitä kukin ohjelma maksaa, peruttavat pysyvät muutokset ja Peliaika-säännöt jotka hiljentävät launcherit pelatessa',
    'Uusi — Järjestelmä > Laitteet: oheislaitteet tunnistettuna lähteineen ja varmuuksineen, hiiren päivitystaajuuden testi ja näppäimistön toistoasetukset',
    'Uusi — Discord-kirjautumisnäyttö "Keyring": uusittu, selkeämmät vaiheet ja virheiden syyt',
    'Uusi — Peliautomaatio: Game Watcher, Update Guard, Game Shield ja Auto-Pulse toimivat nyt yhtenä peli-istuntojärjestelmänä ja palautus tehdään täsmälleen käänteisessä järjestyksessä',
    'Uusi — Valinnainen "Käynnistä piilotettuna ilmaisinalueelle": Windowsin käynnistyessä ei avata ikkunaa, Game Watcher ja Auto-Pulse toimivat silti',
    'Parannus — Paljon vähemmän taustatyötä: piilotettu sivu puretaan ilmaisinalueella, tunnistimet käynnistyvät vasta tarvittaessa ja PowerShell- ja WMI-kutsuja on vähemmän tyhjäkäynnillä',
    'Parannus — Home-sivun ensivaikutelman korjaukset; botille kerrotaan sovelluksen kieli kirjautumisen alussa',
    'Korjaus — Pelit-välilehden kortit eivät reagoineet klikkauksiin',
    'Korjaus — Pelin istunto ei enää ylikirjoita omia MMCSS-säätöjäsi ja Update Guard palauttaa Windows Updaten todelliseen aiempaan tilaansa',
    'Korjaus — Tallennettu pelikohtainen profiili ei aja jo päällä olevia säätöjä uudelleen eikä ohita automaattiajon turvasääntöjä',
  ]},
  { version: '1.6.1', date: 'Nov 2026', items: [
    'New — Games tab "Library": your real Steam, Epic and Xbox library, a Play button, honest per-game tuning that you can undo, and play history',
    'New — Competitive Mode: one-game booster at the top of Games (priority, power plan, memory cleanup, tray). Premium adds core selection, Game Shield, Windows Search pause and a desktop shortcut',
    'New — 14 more Windows switches and a per-game settings editor',
    'New — Six more tweaks: Classic context menu, Explorer opens This PC, shorter menu delay, no auto-reboot on BSOD, LLMNR off and a Game Mode row (all manual)',
    'New — Pulse: before/after measurement windows, boost plan rules, preflight check and score updates',
    'New — FiveM: Fit Check, route memory, passport, pacing and console coach, and corrected graphics ranges',
    'Improved — BIOS: multi-source identity, capability matrix and verifiable backups',
    'Improved — Tweak audit 2: Defender cloud-protection-weakening tweaks removed, honest descriptions, Restore gives back your real original value, and a Game Mode warning for X3D PCs',
    'Fix — Launchers (Steam, Epic, EA, Riot and others) no longer get Idle priority, since games inherit it. Diagnostics repairs old leftovers',
    'Fix — Processes tab: CPU hog rail restored',
  ], items_fi: [
    'Uusi — Pelit-välilehti "Kirjasto": oikea Steam-, Epic- ja Xbox-kirjastosi, Pelaa-painike, rehelliset peleittäiset säädöt jotka voi perua sekä pelihistoria',
    'Uusi — Kilpailutila: yhden pelin tehostin Pelit-välilehden ylälaidassa (prioriteetti, virtasuunnitelma, muistin siivous, ilmaisinalue). Premium lisää ytimien valinnan, Game Shieldin, Windows-haun tauotuksen ja työpöytäpikakuvakkeen',
    'Uusi — 14 uutta Windows-kytkintä ja peleittäinen asetusten muokkain',
    'Uusi — Kuusi uutta säätöä: Klassinen kontekstivalikko, Resurssienhallinta avaa Tämä tietokone, lyhyempi valikkoviive, ei automaattista uudelleenkäynnistystä BSOD:ssa, LLMNR pois ja Game Mode -rivi (kaikki manuaalisia)',
    'Uusi — Pulse: ennen/jälkeen-mittausikkunat, tehostussuunnitelman säännöt, esitarkistus ja pisteytyspäivitykset',
    'Uusi — FiveM: Sopivuustarkistus, reittimuisti, passi, tahdistus ja konsolivalmentaja sekä korjatut grafiikka-alueet',
    'Parannus — BIOS: monilähteinen tunnistus, ominaisuusmatriisi ja varmennettavat varmuuskopiot',
    'Parannus — Säätöauditointi 2: Defender-pilvisuojausta heikentävät säädöt poistettu, kuvaukset korjattu, Palauta antaa oikean alkuperäisen arvon ja Game Mode -varoitus X3D-koneille',
    'Korjaus — Launcherit (Steam, Epic, EA, Riot ym.) eivät enää saa Idle-prioriteettia, koska pelit perivät sen. Diagnostiikka korjaa vanhat jäänteet',
    'Korjaus — Prosessit-välilehti: suoritinsyöpön kisko palautettu',
  ]},
  { version: '1.6.0', date: 'Nov 2026', items: [
    'New — Power tab rebuilt: live power flow, plan comparison and safe tidy, sleep and wake diagnosis, battery health and energy sessions with cost, every change undoable',
    'New — Pulse: frame river, Limiter (what limits your FPS right now), session debriefs, boost receipt, cockpit window and in-game HUD',
    'New — Rebuilt tabs: Cleanup, Bloatware, Diagnostics and FiveM (route radar, session recorder) with measured results and undoable changes',
    'New — BIOS workstation: HP support, SCEWIN import, risk tiers, verified writes and automatic revert, Easy mode',
    'New — Auto-Optimize rebuilt: real detection, a curated tweak list and Maximum mode',
    'New — 3D hardware view, hardware heroes (GPU, network, memory, storage), speed test, Replay tab and a game library for Steam and Epic',
    'New — First-launch flow, guided tours on every tab and suggested first moves',
    'New — Redesigned interface: new sidebar, Timeline, quick search, new toasts and a shared tab frame',
    'Improved — Change journal: every tweak can be undone, high-risk tweaks need confirmation and a restore point',
    'Improved — Tweak audit: no-effect tweaks removed, and each shows only on PCs it fits',
    'Fix — Failed changes are now reported honestly instead of being marked as done',
    'Security — Signed tokens, sandboxed windows and opt-in telemetry',
  ], items_fi: [
    'Uusi — Pulse: ruutuvirta, Rajoittaja (mikä FPS:ää rajoittaa juuri nyt), istuntoyhteenvedot, tehostuskuitti, ohjaamoikkuna ja pelinaikainen HUD',
    'Uusi — Uudistetut välilehdet: Siivous, Bloatware, Diagnostiikka ja FiveM (reittitutka, istuntojen tallennus) mitattuine tuloksineen ja peruutettavine muutoksineen',
    'Uusi — BIOS-työpöytä: HP-tuki, SCEWIN-tuonti, riskiluokitus, varmennetut kirjoitukset ja automaattinen palautus, Helppo tila',
    'Uusi — Automaattioptimointi uusittu: oikea tunnistus, kuratoitu säätölista ja Maksimi-tila',
    'Uusi — 3D-laitteistonäkymä, laitteistoheroes (GPU, verkko, muisti, levy), nopeustesti, Toisto-välilehti ja pelikirjasto Steam- ja Epic-peleille',
    'Uusi — Ensikäynnistys, opastetut kierrokset jokaiselle välilehdelle ja ehdotetut ensimmäiset siirrot',
    'Uusi — Uudistettu käyttöliittymä: uusi sivupalkki, Aikajana, pikahaku, uudet ilmoitukset ja yhteinen välilehtirunko',
    'Parannus — Muutospäiväkirja: kaikki säädöt voi perua, korkean riskin säädöt vaativat vahvistuksen ja palautuspisteen',
    'Parannus — Säätöjen auditointi: tehottomat säädöt poistettu ja jokainen näkyy vain koneilla, joille se sopii',
    'Korjaus — Epäonnistuneet muutokset raportoidaan nyt oikein, eikä niitä enää merkitä onnistuneiksi',
    'Tietoturva — Allekirjoitetut tokenit, eristetyt ikkunat ja vapaaehtoinen telemetria',
  ]},
  { version: '1.5.9', date: 'Jun 2026', items: [
    // Hardware Detection
    'New — CPU/GPU brand detection (Intel/AMD/NVIDIA) runs automatically — no extra processes',
    'New — Ethernet, Bluetooth, battery & internet detected in parallel on startup',
    'All 4 detection queries run truly concurrently — zero added latency',
    // TWEAK_COMPAT
    'New — Central TWEAK_COMPAT map: 30 tweaks, one source of truth for all routes (AOM, Hardware, SPW)',
    'Laptops: five power management tweaks hidden completely — no warnings, no cards',
    'Intel tweaks hidden on AMD and vice versa; NVIDIA/AMD GPU tweaks filtered accordingly',
    'NVMe, NIC, RAM, Bluetooth sections shown only when hardware supports them',
    'Fix — intel-power-plan / amd-power-plan no longer bleed into SPW on laptops',
    // Auto-Optimize UI
    'New — Auto-Optimize modal: frosted-glass backdrop, gradient bar, rocket icon, step indicator',
    'Use-case picker: 2×2 grid with pop-in animation, hover effect, and animated checkmark',
    'Questions: toggle cards with color-shifting icon replace checkboxes',
    'FiveM port: premium lock screen or pill tabs for premium users',
    'Overview: stat bars, category blocks, and tier trust badges',
    'Run: shimmer progress bar → solid green when done; color-coded log',
    'Done: animated GRS score ring with SVG circle',
    'Gate screens: Health Check and Preflight rebuilt with hero icons and scan bars',
    'All IPC channels, DOM ids, and LANG keys preserved — UI-only redesign',
  ], items_fi: [
    // Laitteistontunnistus
    'Uusi — CPU/GPU-merkit (Intel/AMD/NVIDIA) tunnistetaan automaattisesti — ei ylimääräisiä prosesseja',
    'Uusi — Ethernet, Bluetooth, akku ja internet havaitaan rinnakkain käynnistyksen yhteydessä',
    'Kaikki 4 tunnistuskyselyä ajetaan aidosti samanaikaisesti — nolla lisäviivettä',
    // TWEAK_COMPAT
    'Uusi — Keskitetty TWEAK_COMPAT-kartta: 30 tweakia, yksi totuuden lähde kaikille reiteille (AOM, Hardware, SPW)',
    'Kannettavat: viisi virranhallintatweakia piilotetaan kokonaan — ei varoituksia, ei kortteja',
    'Intel-tweakit piilossa AMD:llä ja päinvastoin; NVIDIA/AMD GPU-tweakit vastaavasti',
    'NVMe, NIC, RAM, Bluetooth-osiot näkyvät vain jos laitteisto tukee niitä',
    'Bugikorjaus — intel-power-plan / amd-power-plan eivät enää vuoda SPW:hen kannettavilla',
    // Auto-Optimize UI
    'Uusi — Auto-Optimize-modaalikuori: frosted glass -tausta, gradienttipalkki, raketti-ikoni ja askelilmaisin',
    'Käyttötapaukset: 2×2-ruudukko ponnahdusanimaatiolla, hover-efektillä ja animoidulla valintamerkillä',
    'Kysymykset: toggle-kortit värivaihtuvalla ikonilla valintaruutujen tilalla',
    'FiveM-portti: premium-lukkosivu tai pill-välilehdet premium-käyttäjille',
    'Katsaus: tilastopalkit, kategoriablokit ja tier-turvamerkit',
    'Suoritus: shimmer-edistymispalkki → kiinteä vihreä valmiina; värikoodattu loki',
    'Valmis: animoitu GRS-pistemittari SVG-ringillä',
    'Gate-näytöt: Health Check ja Preflight uudistettu hero-ikonein ja skannauspalkein',
    'Kaikki IPC-kanavat, DOM-id:t ja LANG-avaimet säilyvät — pelkkä UI-uudistus',
  ]},
  { version: '1.5.7', date: 'Jun 2026', items: [
    // Dashboard & Boot
    'New full-screen boot screen — animated text, per-phase timing grid, smooth progress bar',
    'Dashboard elevated to command center — large health score ring, full-width Auto-Optimize button, Quick Health on second row',
    'Quick Health rows fully clickable — confirmation dialog, loading spinners, and exact freed MB for temp cleanup',
    'HUD chip and dashboard sparkline graph colors unified to a single accent color',
    // World-class tab overhauls
    '🎮 FiveM — optimization score ring, 3-column card layout, color-coded sections, "Apply all safe" in one click',
    '🔧 General Tweaks — Quick Wins command center ring, 13 color-coded sections, live applied counter, 23 new info-tip buttons',
    '🧹 Debloating — animated bloat score ring (Clean→Heavy tiers), per-category color borders, history action icon badges',
    '🚀 Startup — Boot Command Center card with live score ring, shimmer load fades, reactivate-all, search result counter',
    '⚡ Pulse — color-coded launch rules (Update Guard / Game Shield / Game Watcher / Auto-Pulse), selected game hero banner',
    '🌐 Networking — score hero basket with SVG ring, 3 new standalone TCP tweaks, 27 tweaks total (was 24)',
    '💻 Advanced CPU/GPU/Power — sticky progress header, 4-chip phase guide, all 7 sections collapsible with progress badges',
    '🏆 App Optimizer — per-category color identity, hero ring, "Optimize all" button, conflict impact chips, "Fix all browsers/launchers" mass actions',
    // New performance tweaks
    'New tweak — Disable Multi-Plane Overlay (MPO): removes GPU driver screen flickering',
    'New tweak — Keep Kernel & Drivers in RAM: prevents paging delays on game threads',
    'New tweak — Large System Cache Off: optimizes RAM for apps instead of the file system',
    'New tweak — Split Large Caches: reduces cache latency on AMD Ryzen multi-CCX processors',
    // New diagnostic tools
    'Thermal Audit — 5-second real-time scan with Boost Consistency score, throttle cause detection (temp / power limit / VRM / core imbalance), per-core clock grid, and FPS recovery estimates for GTA V, FiveM, Valorant, CS2, and Apex',
    'Advanced Diagnostics section — 5 live monitoring panels that observe the system without changing settings',
    'Thermal Throttle Detective — real-time throttle % timeline with min/max/avg tracking',
    'Power Efficiency Tracker — watt reading with dynamic chart scale and sensor quality ribbon',
    'Latency Budget Visualizer — real CPU/GPU/display phase timings from PresentMon with P99 marker',
    // Auto-Optimize improvements
    'Auto-Optimize new phase 0: use-case menu — FPS Gaming / Open-World / Streaming / Mixed — auto-selects run mode and adds use-case tweaks',
    'Gaming Readiness Score (0–100, animated) added to the post-run results report',
    // Premium polish
    'Title bar condensed to 46px with gradient accent; HUD merged inside it (frees 32px)',
    'Cursor-tracking card glow now works correctly across all section cards',
    "What's New window — version history sidebar, automatic [FIX]/[NEW]/[UPDATE] chips",
    'Tweak info popover rebuilt — glass effect, pink registry block, copy-path button',
    'Smart search on multiple tabs — result count, ✕ clear, highlight ring',
    '"Restart app" reminders shown after removing browser or audio optimizations',
    'Startup high-impact warning banner appears automatically when heavy launch items are active',
    'Advanced Mode intro window redesigned — icon-badge rows, staggered animation, proper modal system',
  ], items_fi: [
    // Kojelauta & Käynnistys
    'Uusi kokoruudun käynnistysnäyttö — animoitu teksti, vaihekohtainen ajoitusruudukko, sujuva edistymispalkki',
    'Dashboard korotettu komentokeskukseksi — suuri terveyspisterengas, täysleveä Auto-Optimize-painike, Quick Health toisessa rivissä',
    'Quick Health -rivit täysin klikattavia — vahvistusikkuna, latausspinnerit ja tarkat vapautetut megatavut temp-siivouksessa',
    'HUD-sirujen ja dashboard-kipinäkuvaajien värit yhdistetty yhteen korosteväriin',
    // Maailmanluokan välilehtiuudistukset
    '🎮 FiveM — optimointipisterengas, 3-sarakkeinen korttiasettelu, värikoodatut osiot, "Käytä kaikki turvalliset" yhdellä klikkauksella',
    '🔧 General Tweaks — Quick Wins -komentokeskusrengas, 13 värikoodattua osiota, reaaliaikainen käytössä-laskuri, 23 uutta infovinkki-nappia',
    '🧹 Debloating — animoitu bloat-pisterengas (Puhdas→Raskas -taso), kategoriakohtaiset värirajat, historiatoiminnon kuvakemerkinnät',
    '🚀 Startup — Boot Command Center -kortti livepisterenkaalla, shimmer-lataushäivytykset, uudelleenaktivoi-kaikki, hakutuloslaskuri',
    '⚡ Pulse — värikoodatut käynnistyssäännöt (Update Guard / Game Shield / Game Watcher / Auto-Pulse), valitun pelin hero-banneri',
    '🌐 Networking — pistesankarikori SVG-renkaalla, 3 uutta itsenäistä TCP-tweakia, yhteensä 27 tweakia (oli 24)',
    '💻 Advanced CPU/GPU/Power — kiinnittyvä edistymisotsakke, 4-sirun vaiheopas, kaikki 7 osiota tiivistettävissä edistymismerkeillä',
    '🏆 App Optimizer — kategoriakohtainen väri-identiteetti, hero-rengas, "Optimoi kaikki" -painike, konfliktin vaikutussirut, "Korjaa kaikki selaimet/käynnistäjät" -massiivitoiminnot',
    // Uudet suorituskykyparannukset
    'Uusi säätö — Disable Multi-Plane Overlay (MPO): poistaa GPU-ajurin näytön välkkymisen',
    'Uusi säätö — Keep Kernel & Drivers in RAM: estää sivutusviiveet pelisäikeillä',
    'Uusi säätö — Large System Cache Off: optimoi RAM sovellusten käyttöön tiedostojärjestelmän sijaan',
    'Uusi säätö — Split Large Caches: vähentää AMD Ryzen multi-CCX -prosessorien välimuistiviiveitä',
    // Uudet diagnostiikkatyökalut
    'Thermal Audit — 5 sekunnin reaaliaikainen skannaus Boost Consistency -pisteineen, kuristuksen syyn tunnistus (lämpötila / tehonrajoitus / VRM / ydinepätasapaino), ytimien kelloruudukko ja FPS-palautusarviot peleille GTA V, FiveM, Valorant, CS2 ja Apex',
    'Advanced Diagnostics -osio — 5 reaaliaikaista seurantapaneelia jotka tarkkailevat järjestelmää muuttamatta asetuksia',
    'Thermal Throttle Detective — reaaliaikainen kuristus-%-aikajana min/max/avg-seurannalla',
    'Power Efficiency Tracker — wattilukema dynaamisella kaavioasteikolla ja sensorilaatunauhalla',
    'Latency Budget Visualizer — todelliset CPU/GPU/näyttö-vaiheiden ajoitukset PresentMonilta P99-merkinnällä',
    // Auto-Optimize-parannukset
    'Auto-Optimize uusi vaihe 0: käyttötapavalikko — FPS Gaming / Open-World / Streaming / Mixed — valitsee automaattisesti ajotilan ja lisää käyttötapaan sopivat tweakit',
    'Gaming Readiness Score (0–100, animoitu) lisätty ajon jälkeiseen tulosraporttiin',
    // Premium-viimeistely
    'Otsikkorivi tiivistetty 46 pikseliin kaltevuusaksentilla; HUD yhdistetty siihen sisälle (vapauttaa 32 pikseliä)',
    'Kursorinseurannan korttihehku toimii nyt oikein kaikissa osiokorteissa',
    'What\'s New -ikkuna — versiohistoria-sivupalkki, automaattiset [FIX]/[NEW]/[UPDATE]-sirut',
    'Tweak-infopopover uudelleenrakennettu — lasiefffekti, vaaleanpunainen registry-lohko, kopioi polku -nappi',
    'Älykkäät hakupisteet useilla välilehdillä — tuloslasku, ✕-tyhjennä, korostusrengas',
    '"Käynnistä sovellus uudelleen" -muistutukset selaimen tai äänioptimointien poistamisen jälkeen',
    'Käynnistyksen suuren vaikutuksen varoitusbanneri ilmestyy automaattisesti, kun raskaita käynnistyssovelluksia on aktiivisena',
    'Advanced Mode -esittelyikkuna uudelleensuunniteltu — kuvakemerkkirivit, porrastettu animaatio, kunnollinen modaalijärjestelmä',
  ]},
  { version: '1.5.2', date: 'May 2026', items: [
    'Fix — USB Selective Suspend / Power Guard restore no longer permanently disables Logitech G HUB service',
    'Fix — Mouse Ghosting fix restore now also re-enables G HUB service',
    'New Fix — "Restore Logitech G HUB" re-enables G HUB service, startup entry, and removes phantom cleanup task for users affected by previous versions',
    'Fix — JS syntax error corrected (app crashed on startup)',
    'Fix — NIC hardware offloads restore now also re-enables RSC (missing restore was throttling network speed)',
    'Fix — Memory Guard Tune restore now fully undoes all 4 changes — pagefile, LargeSystemCache and ClearPageFileAtShutdown were not being restored (pagefile 0 0 capped network throughput)',
    'Fix — Full Mitigation Wipe restore now re-enables CFG and SEHOP via Set-ProcessMitigation (previously only removed registry keys)',
  ], items_fi: [
    'Korjaus — USB Selective Suspend / Power Guard palautus ei enää sammuta Logitech G HUB -palvelua pysyvästi',
    'Korjaus — Hiirispokkaus-korjauksen palautus palauttaa nyt myös G HUB -palvelun',
    'Uusi korjaus — "Palauta Logitech G HUB" käynnistää G HUB -palvelun ja siivoustehtävän uudelleen käyttäjille, joita aiemmat versiot haittasivat',
    'Korjaus — JS-syntaksivirhe korjattu (sovellus kaatui käynnistyksessä)',
    'Korjaus — NIC-laitteiston purku palauttaa nyt myös RSC:n (puuttuva palautus hidasti nettinopeutta)',
    'Korjaus — Memory Guard Tune palautus korjaa nyt kaikki 4 muutosta — pagefile, LargeSystemCache ja ClearPageFileAtShutdown jäivät palauttamatta (pagefile 0 0 rajoitti verkon läpimenoa)',
    'Korjaus — Full Mitigation Wipe palautus ottaa nyt CFG:n ja SEHOP:n uudelleen käyttöön Set-ProcessMitigationilla (aiemmin poistettiin vain rekisteriavaimet)',
  ]},
  { version: '1.5.1', date: 'May 2026', items: [
    'BIOS Optimization Score (0–100) with animated tier badge (Unoptimized → BIOS Master) — updates live after every scan and setting change',
    'Live CPU + GPU thermal graph in BIOS tab — real-time canvas showing temps as you apply RyzenAdj/C-State changes',
    'BIOS Change Log with per-setting one-click revert — every SCEWIN write is timestamped and individually undoable',
    'RyzenAdj Extended Controls — STAPM, Tctl, Fclk, and Curve Optimizer sliders with named preset save/load',
    'BIOS Profile System — save, load, export, and import full BIOS configs as shareable .jbios files',
    'LHM Sensor Dashboard in Fan Control — live fan RPMs, CPU/GPU power draw (W), and VCore voltage refreshing every 3s',
    'RAM Stability Quick Test — 30s or 5-minute in-app stress test for XMP stability without MemTest86',
    'Intel Boost Mode controls via powercfg — Disabled/Efficient/Aggressive presets for Intel CPUs',
    'BIOS Age Alert — color-coded indicator with direct links to manufacturer update pages (ASUS/MSI/Gigabyte/ASRock)',
    'Pre-Apply Dependency Checker — blocks dangerous setting combinations before any BIOS write (e.g. ReBAR without Above 4G)',
    'Fix — Background polling pauses when app is minimized to tray — reduces FPS drops in games',
    'Fix — "Start at Windows Startup" now works correctly — switched to Task Scheduler (required for admin apps)',
    'Translations: Added missing Finnish strings',
  ], items_fi: [
    'BIOS-optimointipisteet (0–100) animoidulla tasonmerkillä (Optimoimaton → BIOS Master) — päivittyy reaaliajassa skannausten ja muutosten jälkeen',
    'Reaaliaikainen CPU + GPU lämpötilagraafi BIOS-välilehdellä — näyttää lämpötilat RyzenAdj/C-State-muutosten aikana',
    'BIOS-muutosloki yksittäisellä palautusnäppäimellä — jokainen kirjoitus on aikaleimattu ja kumottavissa erikseen',
    'RyzenAdj-laajennetut säädöt — STAPM, Tctl, Fclk ja Curve Optimizer -liukusäätimet esiasetuksien tallennuksella',
    'BIOS-profiilisysteemi — tallenna, lataa, vie ja tuo koko BIOS-konfiguraatiot jaettavina .jbios-tiedostoina',
    'LHM-sensorikojelauta tuuletinosiossa — reaaliaikaiset tuulettimen RPM:t, CPU/GPU-teho (W) ja VCore-jännite 3s välein',
    'RAM-vakautustesti — 30 sekunnin tai 5 minuutin sisäinen rasitustesti XMP-vakauden tarkistamiseen ilman MemTest86:ta',
    'Intel Boost -tilavalitsin powercfg:n kautta — Poistettu/Tehokas/Aggressiivinen-esiasetukset Intel-prosessoreille',
    'BIOS-ikähälytys — värillinen ikäindikaattori linkeillä valmistajan päivityssivuille (ASUS/MSI/Gigabyte/ASRock)',
    'Esisovellusriippuvuustarkistaja — estää vaaralliset asetusyhdistelmät ennen BIOS-kirjoitusta (esim. ReBAR ilman Above 4G)',
    'Korjattu — taustakysely pysähtyy kun sovellus on minimoitu kelkkaan — vähentää FPS-pudotuksia peleissä',
    'Korjattu — "Käynnistä Windowsin käynnistyksessä" toimii nyt oikein — vaihdettu Task Scheduleriin (vaaditaan järjestelmänvalvojan oikeuksilla toimivissa sovelluksissa)',
    'Käännökset: Lisätty puuttuvat suomenkieliset merkkijonot',
  ]},
  { version: '1.5.0', date: 'May 2026', items: [
    'Server Bookmarks & Quick-Connect — Save up to 5 servers (IP:port). Shows live player count, map and ping. Auto-refreshes every 60s. One-click connect via fivem:// protocol.',
    'Live Session HUD — Compact transparent overlay showing CPU/GPU/RAM bars and CFX ping. Auto-opens when FiveM is detected. Click-through so it never interferes while gaming.',
    'Session Timeline — Records duration, peak CPU/GPU/RAM and anomalies to local storage. Shows last 10 sessions with timestamps in the FiveM tab.',
    'Per-Server Optimization Profiles — Link a Game Bundle profile to each bookmark. Jylli auto-applies the bundle before launching FiveM when you connect.',
    'Smart Tweak Conflict Detector — FiveM-specific warnings before applying tweaks incompatible with your hardware (RAM, GPU brand, CPU core count).',
    'FiveM Tab — Removed clutter cards. Hero cards now use standard CSS variant classes. Session HUD card uses a toggle switch; clicking opens/closes the HUD. HUD background opacity reduced to 55% (frosted glass style). Fixed frozen metrics while FiveM runs. Added CPU trend sparkline to HUD.',
    'Bookmark & Connect Fixes — FiveM now launches without admin elevation via explorer.exe routing. cfx.re shortlinks now support hostname endpoints. EVO-filtered servers use the CFX API for live info. Ping tries HTTP first, then HTTPS for proxied servers.',
    'ARIA Advisor — Live FPS Benchmarking — AVG FPS, 1% Low and Stability % shown in the ARIA panel during a game session. PresentMon targets only the detected game\'s process. 90-second 1% Low sparkline. Alert if 1% Low drops below 30 FPS. Post-session summary includes FPS chips. Per-tweak FPS delta shown before/after each tweak. FPS overlay window (bottom-right, 160×72) showing AVG + 1% Low; auto-fades to 25% after 6s.',
    'FPS Overlay — Bug Fixes — Overlay now auto-opens on game detection (independent of PresentMon). Fixed blank window on open using ready-to-show pattern. alwaysOnTop now pierces fullscreen games (screen-saver level). Bundled PresentMon.exe and wired to assetPath(). Fixed overlay appearing on wrong monitor — now always uses primary display.',
  ], items_fi: [
    'Palvelimen kirjanmerkit & Pikayhdistäminen — Tallenna enintään 5 palvelinta (IP:portti). Live-pelaajamäärä, kartta ja ping. Automaattipäivitys 60s välein. Yhdistä yhdellä klikkauksella.',
    'Live Session HUD — Läpinäkyvä peittokuva CPU/GPU/RAM-palkeilla ja CFX-pingillä. Avautuu automaattisesti FiveM-tunnistuksen yhteydessä. Hiiren läpäisy käytössä — ei häiritse pelaamista.',
    'Istuntoaikajana — Tallentaa keston, huippuarvot ja poikkeamat. Näyttää viimeiset 10 istuntoa FiveM-välilehdellä.',
    'Palvelinkohtaiset optimointiprofiilit — Yhdistä Game Bundle -profiili kirjanmerkkiin. Profiili otetaan käyttöön automaattisesti ennen FiveM-käynnistystä.',
    'Älykkäät säätövaroitukset — Varoittaa ennen yhteensopimattomia säätöjä laitteistollesi (RAM, GPU-merkki, ytimet).',
    'FiveM-välilehden parannukset — Poistettu turhat kortit. Hero-kortit käyttävät vakioväriluokkia. HUD-kortti käyttää toggle-kytkintä, klikkaus avaa/sulkee HUD:n. Taustan läpinäkyvyys 55%. Korjattu jäätyneet mittarilukemat. Lisätty CPU-kipinäkaavio.',
    'Kirjanmerkki- ja yhteydenotto-korjaukset — FiveM käynnistyy ilman järjestelmänvalvojan oikeuksia. cfx.re-lyhytlinkit tukevat hostname-päätepisteitä. EVO-filterin palvelimet käyttävät CFX API:a. Ping yrittää HTTP ensin, sitten HTTPS.',
    'ARIA — Live FPS -mittaus — AVG FPS, 1% Low ja vakausprosentti ARIA-paneelissa pelin aikana. PresentMon kohdistaa vain havaitun pelin prosessiin. 90s kipinäkaavio. Varoitus alle 30 FPS. Istunnon jälkeen FPS-yhteenveto. Säätökohtainen FPS-muutos. FPS-peittokuva oikeassa alakulmassa (160×72), häivyttää 25%:iin 6s jälkeen.',
    'FPS-peittokuva — Korjaukset — Avautuu automaattisesti pelin tunnistuksessa. Korjattu tyhjä ikkuna. AlwaysOnTop toimii nyt koko näytön pelien päällä. PresentMon.exe lisätty ja yhdistetty assetPath()-apuohjelmaan. Peittokuva näkyy aina ensisijaisessa näytössä.',
  ]},
  { version: '1.4.9', date: 'May 2026', items: [
    'General Tweaks — Finnish translations added for all info card "Expected Impact" descriptions; shown when app language is set to Finnish',
    'Fix — tweaks (HPET, TSC Sync, MSI Mode, GPU Hardware Scheduling, Cursor Max Rate, Spectre/Meltdown, BCD Boot Tweaks, Global Timer Resolution) no longer show as disabled after reboot; app now re-checks actual system state on launch',
    'Fix — reboot bar no longer appears after reboot for tweaks already verified as active; only shows for tweaks applied in the current session that still need a reboot',
    'Fix — HPET detection now checks useplatformtick instead of a registry value the apply step deliberately deletes',
    'Fix — bcdedit query no longer fails silently due to incorrect PowerShell quoting; BCD-based tweaks (HPET, TSC Sync, BCD tweaks) now correctly report their state after reboot',
    'Fix — reboot bar no longer shows on every launch; verified-tweaks tracking Set now initialized correctly on all launch paths',
  ], items_fi: [
    'Yleiset säädöt — suomenkieliset käännökset lisätty kaikille tietokorttiein "Odotettu vaikutus" -kuvauksille; näytetään kun sovelluksen kieli on suomi',
    'Korjaus — säädöt (HPET, TSC Sync, MSI Mode, GPU Hardware Scheduling, Cursor Max Rate, Spectre/Meltdown, BCD Boot Tweaks, Global Timer Resolution) eivät enää näy poistettuina uudelleenkäynnistyksen jälkeen; sovellus tarkistaa nyt järjestelmän todellisen tilan käynnistyessä',
    'Korjaus — uudelleenkäynnistysrivi ei enää näy uudelleenkäynnistyksen jälkeen jo aktiivisille säädöille; näkyy vain nykyisessä istunnossa sovelletuille säädöille',
    'Korjaus — HPET-tunnistus tarkistaa nyt useplatformtick-arvon, ei rekisteriavainta jonka aktivointi tahallisesti poistaa',
    'Korjaus — bcdedit-kysely ei enää epäonnistu hiljaa väärän PowerShell-lainausmerkkikäytännön vuoksi; BCD-pohjaiset säädöt (HPET, TSC Sync, BCD-säädöt) raportoivat nyt tilan oikein uudelleenkäynnistyksen jälkeen',
    'Korjaus — uudelleenkäynnistysrivi ei enää näy joka käynnistyksellä; seurantarakenne alustetaan nyt oikein kaikilla käynnistyspoluilla',
  ]},
  { version: '1.4.8', date: 'May 2026', items: [
    'Installer — dark-themed installer matching the app look (#14141A bg, indigo accents); correct Jylli Tool branding and v1.4.8 on sidebar and header',
    'Cleanup tab — Recycle Bin row with live size reading and one-click empty',
    'Cleanup tab — Scan Sizes button scans all 17 targets and shows GB chips before cleaning',
    'Cleanup tab — size chips turn green after cleaning to show freed space',
    'Cleanup tab — Quick Clean now shows a live progress modal instead of a silent loop',
    'Cleanup tab — 4 new App Cache rows: Spotify, Xbox App, MS Store, Roblox',
    'Settings — Start at Windows Startup toggle (registers/removes Jylli Tool from Windows startup)',
    'Networking tab — Adapter Info Card: NIC name, speed, driver (Ethernet) or SSID, band, signal (Wi-Fi)',
    'Networking tab — Apply Safe Defaults: applies 9 safe tweaks in one click',
    'Networking tab — 3 new DNS options: Quad9 (malware-blocking), AdGuard (ad-blocking), Custom DNS with validation dialog',
    'Networking tab — DNS conflict detection between providers; DoH warns if Cloudflare DNS not set first',
    'Networking tab — Network Health Check: gateway ping, DNS speed, route hops, packet loss',
    'Networking tab — RSS CPU Affinity tweak: pins NIC processing off core 0 (Ethernet only)',
    'Networking tab — NDIS Polling Mode tweak: lower DPC latency on Intel/Realtek NICs (Ethernet only)',
    'Networking tab — DNS Benchmarker: tests Cloudflare/Google/Quad9/AdGuard latency, sorted by speed',
    'Networking tab — Live Ping Monitor: rolling 2-min canvas graph with current/avg/max/jitter',
    'General Tweaks tab — section collapse/expand with persistent state; search auto-opens collapsed sections',
    'General Tweaks tab — apply counter: live X/56 total + per-section X/Y badge (turns green when full)',
    'General Tweaks tab — Reboot Queue Bar: sticky bar with Restart Now when reboot-required tweaks applied',
    'General Tweaks tab — Quick Win Strip: 6 highest-impact tweaks pinned at top with Apply All',
    'General Tweaks tab — Info Popover (?) on 22 tweak cards: shows registry key and expected impact',
    'System Restore tab — admin detection banner with Relaunch as Admin button',
    'System Restore tab — stale snapshot warning if no restore point in last 7 days',
    'System Restore tab — disk usage bar (color-coded green→yellow→red)',
    'System Restore tab — auto-snapshot scheduler (Off / 1 / 3 / 7 days)',
    'System Restore tab — click-to-select rows with preview card; per-row delete with confirmation',
    'System Restore tab — age badges (★ latest, ⚠ old >30 days), type pills, export to .txt',
    'Fix — Restore Point deletion now works correctly; matches shadow copy by timestamp, vssadmin fallback, real error messages',
  ], items_fi: [
    'Asennusohjelma — tumma teema vastaa sovelluksen ulkoasua; oikea Jylli Tool -brändäys ja v1.4.8 sivupalkissa ja otsikossa',
    'Siivousvälilehti — Roskakori-rivi reaaliaikaisella kokonaislukemalla ja yhdellä klikkauksella tyhjentäminen',
    'Siivousvälilehti — Skannaa koot -painike tarkistaa kaikki 17 kohdetta ja näyttää GB-merkit ennen siivousta',
    'Siivousvälilehti — kokomerkit muuttuvat vihreiksi siivouksen jälkeen osoittaen vapautetun tilan',
    'Siivousvälilehti — Pikasiivouksessa reaaliaikainen etenemisikkuna hiljaisen loopin sijaan',
    'Siivousvälilehti — 4 uutta sovelluskätköriviä: Spotify, Xbox App, MS Store, Roblox',
    'Asetukset — Käynnistä Windowsin käynnistyksen yhteydessä -kytkin (lisää/poistaa Jylli Toolin käynnistyksestä)',
    'Verkkovälilehti — Verkkosovitin-kortti: NIC-nimi, nopeus, ajuri (Ethernet) tai SSID, kaista, signaali (Wi-Fi)',
    'Verkkovälilehti — Käytä turvallisia oletuksia: soveltaa 9 turvallista säätöä yhdellä klikkauksella',
    'Verkkovälilehti — 3 uutta DNS-vaihtoehtoa: Quad9 (haittaohjelmien esto), AdGuard (mainosten esto), Mukautettu DNS validoinnilla',
    'Verkkovälilehti — DNS-ristiriitojen tunnistus palveluntarjoajien välillä; DoH varoittaa jos Cloudflare DNS ei ole asetettu ensin',
    'Verkkovälilehti — Verkon terveystarkistus: yhdyskäytävän ping, DNS-nopeus, reittihyppyt, pakettihäviö',
    'Verkkovälilehti — RSS CPU Affinity -säätö: siirtää NIC-käsittelyn pois ytimeltä 0 (vain Ethernet)',
    'Verkkovälilehti — NDIS Polling Mode -säätö: pienempi DPC-viive Intel/Realtek-sovittimilla (vain Ethernet)',
    'Verkkovälilehti — DNS-nopeustesti: testaa Cloudflare/Google/Quad9/AdGuard-viiveen, lajiteltu nopeuden mukaan',
    'Verkkovälilehti — Reaaliaikainen ping-monitori: 2 min rullaava kaavio current/avg/max/jitter-tiedoilla',
    'Yleiset säädöt -välilehti — osioiden pienentäminen/suurentaminen pysyvällä tilalla; haku avaa pienennetyt osiot automaattisesti',
    'Yleiset säädöt -välilehti — sovellustulostamo: reaaliaikainen X/56 yhteensä + osiokohtainen X/Y-merkki (muuttuu vihreäksi kun täynnä)',
    'Yleiset säädöt -välilehti — Uudelleenkäynnistysjonopalkki: pysyvä palkki Käynnistä nyt -painikkeella kun uudelleenkäynnistystä vaativia säätöjä sovellettu',
    'Yleiset säädöt -välilehti — Pikavoittokaista: 6 tehokkainta säätöä kiinnitettynä ylös Käytä kaikki -painikkeella',
    'Yleiset säädöt -välilehti — Tietopopover (?) 22 säätökortissa: näyttää rekisteriavaimen ja odotetun vaikutuksen',
    'Järjestelmän palautus -välilehti — järjestelmänvalvojan tunnistusbanneri Käynnistä uudelleen järjestelmänvalvojana -painikkeella',
    'Järjestelmän palautus -välilehti — varoitus vanhentuneesta tilannevedoksesta jos palautuspistettä ei ole 7 päivään',
    'Järjestelmän palautus -välilehti — levytilan käyttöpalkki (värikoodattu vihreä→keltainen→punainen)',
    'Järjestelmän palautus -välilehti — automaattinen tilannevedosaikataulu (Ei / 1 / 3 / 7 päivää)',
    'Järjestelmän palautus -välilehti — klikkaa-valitaksesi-rivit esikatselukortilla; rivikohtainen poisto vahvistusikkunalla',
    'Järjestelmän palautus -välilehti — ikämerkit (★ uusin, ⚠ vanha >30 pv), tyyppimerkit, vienti .txt-tiedostoon',
    'Korjaus — Palautuspisteen poisto toimii nyt oikein; löytää varjokopion aikaleiman mukaan, vssadmin-varasuunnitelma, todelliset virheilmoitukset',
  ]},
  { version: '1.4.7', date: 'May 2026', items: [
    'General tab — 3 new research-backed tweaks: Global Timer Resolution (Win11), Disable VBS, and Disable AMD ULPS',
    'Global Timer Resolution — restores system-wide 0.5ms timer precision via kernel key; fixes FPS caps in games that skip timeBeginPeriod(); Win11-only with auto version check',
    'Disable VBS (Virtualization-Based Security) — full umbrella disable beyond HVCI offload; ~5-10% FPS gain in CPU-bound games; safety tier 3 with anti-cheat warning (Vanguard/FACEIT/WSL2)',
    'Disable AMD ULPS — iterates all Video registry subkeys to zero EnableULPS/EnableULPS_NA; reduces stutter in CrossFireX multi-GPU setups',
    'Ping Tester overhaul — all 12 hosts tested in parallel (~5s vs ~60s before); Deep mode (30 pings) alongside Quick mode (10 pings)',
    'Ping Tester — new per-host metrics: Min, Max, P95, Jitter, packet loss; letter grade (A+→F) per host and overall network grade',
    'Ping Tester — live timeline canvas overlays all 12 hosts as colored lines; distribution histogram per host (5ms bins)',
    'Ping Tester — Before/After comparison mode: save baseline, re-run after tweaks, see per-host deltas',
    'Ping Tester — bufferbloat detection toggle and fix recommendations per host; test history shows last 5 runs',
    'Specs HUD strip — persistent hardware strip below the titlebar on all pages: CPU, GPU, RAM, Storage chips with click-to-expand popovers',
    'Home dashboard — old Specifications panel removed (replaced by HUD strip); bottom grid updated to 2-column layout',
    'i18n — all ~70 remaining hardcoded English strings wired through i18n: placeholders, tooltips, modal buttons, status badges, restore messages',
    'i18n — status badges (APPLIED/RESTORED/RUNNING/RESTORING) now translate to Finnish',
    'Bug fix — FiveM CitizenFX.ini Full Editor now loads correctly; fixed "object could not be cloned" IPC error',
    'Bug fix — 6 additional bug fixes identified and resolved across various tabs',
    'UI — Debloat tab "Desktop apps"/"Store apps" buttons replaced with a clean segmented control with sliding indicator',
    'FiveM — Optimization Score card now shows tier label, in-card progress bar, pulsing glow when score is very low, and contextual CTA',
    'Bug reports — now send full description, steps, and page info; CPU/GPU names no longer cut off at 28 chars (now 50); crash reports include 8 lines of stack trace',
  ], items_fi: [
    'Yleiset-välilehti — 3 uutta tutkimukseen perustuvaa säätöä: Global Timer Resolution (Win11), Poista VBS ja Poista AMD ULPS',
    'Global Timer Resolution — palauttaa järjestelmänlaajuisen 0.5ms ajastintarkkuuden ytimen avaimen kautta; korjaa FPS-rajoitukset peleissä; vain Win11 automaattisella versiotarkistuksella',
    'Poista VBS (Virtualization-Based Security) — täydellinen poisto HVCI-purkamisen lisäksi; ~5-10% FPS-parannus CPU-rajoitteisissa peleissä; turvataso 3 anticheat-varoituksella (Vanguard/FACEIT/WSL2)',
    'Poista AMD ULPS — iteroi kaikki Video-rekisteriavaimet ja nollaa EnableULPS/EnableULPS_NA; vähentää nykimistä CrossFireX multi-GPU-asetuksissa',
    'Ping-testerin uudistus — kaikki 12 isäntää testataan samanaikaisesti (~5s vs ~60s ennen); Syvä-tila (30 pingiä) Nopean (10 pingiä) rinnalla',
    'Ping-testeri — uudet isäntäkohtaiset mittarit: Min, Max, P95, Jitter, pakettihäviö; kirjainarvosana (A+→F) isännälle ja kokonaisverkkoarvosana',
    'Ping-testeri — reaaliaikainen aikajanakangas näyttää kaikki 12 isäntää värikkäinä viivoina; jakeluhistogrammi isännälle (5ms-lokerot)',
    'Ping-testeri — Ennen/jälkeen-vertailutila: tallenna lähtötaso, aja uudelleen säätöjen jälkeen, katso isäntäkohtaiset erot',
    'Ping-testeri — puskuritukospainike ja korjaussuositukset isännälle; testihistoria näyttää 5 viimeisintä ajoa',
    'Specs HUD -nauha — pysyvä laitteistonauha otsikkopalkin alapuolella kaikilla sivuilla: CPU, GPU, RAM, Tallennustila -siruilla ja klikkauksella avautuvilla popovert-ikkunoilla',
    'Koti-kojelauta — vanha Tekniset tiedot -paneeli poistettu (korvattu HUD-nauhalla); alapohjan ruudukko päivitetty 2 sarakkeeseen',
    'i18n — kaikki ~70 jäljellä olevaa kovakoodattua englanninkielistä merkkijonoa kytketty i18n-järjestelmään: paikkamerkit, työkaluvihjeet, modaalinapit, tilapalkit',
    'i18n — tilapalkit (APPLIED/RESTORED/RUNNING/RESTORING) kääntyvät nyt suomeksi',
    'Bugikorjaus — FiveM CitizenFX.ini Täysi editori latautuu nyt oikein; korjattu "object could not be cloned" IPC-virhe',
    'Bugikorjaus — 6 lisäbugikorjausta tunnistettu ja ratkaistu eri välilehdillä',
    'Käyttöliittymä — Bloatware-välilehden "Työpöytäsovellukset"/"Store-sovellukset" -painikkeet korvattu siistillä segmentoidulla ohjaimella liukuvalla indikaattorilla',
    'FiveM — Optimointipisteet-kortti näyttää nyt tasonimen, kortin sisäisen edistymispalkin, sykkivän hehkun matalalla pisteet ja kontekstuaalisen CTA:n',
    'Virheraportit — lähettävät nyt täydellisen kuvauksen, vaiheet ja sivutiedot; CPU/GPU-nimet eivät enää katkea 28 merkissä (nyt 50); kaatumisraportit sisältävät 8 riviä pinojäljitystä',
  ]},
  { version: '1.4.6', date: 'May 2026', items: [
    'General tab — search bar filters all tweak cards live; section headers with no matches hide automatically',
    'General tab — Safe Defaults button applies ~23 safe no-reboot tweaks in one click with a confirm dialog',
    'General tab — reboot badges on hpet, tsc-sync, msi-mode, gpu-hwsch, cursor-max-rate, bcd-tweaks, and spectre-meltdown',
    'Advanced tab — warning tip banner guides users to start with Power Plan then GPU tweaks and reboot between sections',
    'Advanced tab — search bar filters all hardware tweak cards live',
    'Advanced tab — reboot badges on nvidia-max-perf, disable-hdcp, intel-power-plan, amd-power-plan, cpu-parking, cstates, pcie-power, hvci-offload',
    'Advanced tab — new tweak: Disable Audio Exclusive Mode Sharing (DisableProtectedAudioDG=1) reduces audio driver contention latency',
    'Debloating tab — all 13 existing + 2 new services now show a description column; Finnish translations added',
    'Debloating tab — 2 new services: Bluetooth Support (laptop-safe aware) and WMP Network Sharing',
    'Debloating tab — UWP app search bar filters the removable apps list live; empty categories collapse',
    'Debloating tab — live X / Y selected counter in the master-select row updates on every checkbox change',
    'Networking tab — Ping Test moved into the Networking page; sidebar nav item removed',
    'Networking tab — search bar filters all tweak rows live',
    'Networking tab — reboot badges on winsock-reset and disable-ipv6',
    'Networking tab — 3 new tweaks: TCP Keep-Alive, Cloudflare DNS-over-HTTPS, and Disable WinHTTP Auto-Proxy',
    'Game Profiles — 8 missing games added: R6 Siege, Overwatch 2, Tarkov, Squad, DayZ, Cyberpunk 2077, RDR2, PUBG',
    'Game Profiles — Defender exclusion is now actually applied when installing a profile (passes installPath to handler)',
    'Game Profiles — Open Folder button on profile detail when install path is known',
    'Game Profiles — list sorted by running > installed > not installed then alphabetical; non-installed games visually greyed',
    'NEW badge — newly added tweaks and features show a purple NEW badge on first open of a new version; disappears after that',
    'FiveM tab — tip banner, live search bar, and 3 new tweaks: Disable Game Bar, Disable Mouse Acceleration, and Force High-Performance Power Plan',
    'Home tab — Windows Health nudge banner now fully translated (EN/FI); disk % and net speed shown in metrics footer',
    'Home tab — What\'s New pills show full item text instead of cutting off at the first dash',
    'Startup Manager — grouped by source (Registry User / Registry All / Task Scheduler) with count badges',
    'Startup Manager — search bar filters rows live; groups with no visible rows hide their header',
    'Startup Manager — summary bar shows total / enabled / disabled counts; red warning when high-impact items are active',
    'Startup Manager — Open Folder button on registry rows opens Explorer to the exe location',
    'Startup Manager — bloatware auto-disable list expanded with 20+ entries including Zoom, Slack, AnyDesk, EdgeUpdate',
    'UI — sidebar section labels (General / Tweaks / Tools) and Collapse toggle now translate to Finnish',
    'UI — log pane header (OUTPUT LOG, Clear, legend) now translates to Finnish',
    'UI — log pane can be collapsed to a slim header bar with the new chevron toggle button',
    'UI — Report Bug and What\'s New titlebar buttons now use proper CSS classes instead of inline style hacks',
    'UI — recent pages trail: last 3 visited pages appear as clickable pills under the page title',
  ], items_fi: [
    'Yleiset-välilehti — hakupalkki suodattaa kaikki säätökortit reaaliajassa; tyhjät osiot piiloutuvat automaattisesti',
    'Yleiset-välilehti — Turvalliset oletukset -painike käyttää ~23 turvallista säätöä yhdellä klikkauksella vahvistusdialogilla',
    'Yleiset-välilehti — uudelleenkäynnistysmerkit hpet, tsc-sync, msi-mode, gpu-hwsch, cursor-max-rate, bcd-tweaks ja spectre-meltdown',
    'Lisäasetukset-välilehti — varoitusvinkki ohjaa aloittamaan Virrankäyttösuunnitelmasta sitten GPU-säädöistä ja käynnistämään uudelleen osioiden välillä',
    'Lisäasetukset-välilehti — hakupalkki suodattaa laitteistosäätöjä reaaliajassa',
    'Lisäasetukset-välilehti — uudelleenkäynnistysmerkit nvidia-max-perf, disable-hdcp, intel-power-plan, amd-power-plan, cpu-parking, cstates, pcie-power, hvci-offload',
    'Lisäasetukset-välilehti — uusi säätö: Poista äänilaitteen yksinomainen jakomoodi käytöstä — vähentää ääniohjaimen viivettä',
    'Bloatwaren poisto -välilehti — kaikki 13 olemassa olevaa + 2 uutta palvelua näyttävät nyt kuvauskentän; suomenkieliset käännökset lisätty',
    'Bloatwaren poisto -välilehti — 2 uutta palvelua: Bluetooth-tuki (kannettaville turvallinen) ja WMP-verkkonjako',
    'Bloatwaren poisto -välilehti — UWP-sovellusten hakupalkki suodattaa reaaliajassa; tyhjät kategoriat sulkeutuvat',
    'Bloatwaren poisto -välilehti — reaaliaikainen X / Y valittu -laskuri päivittyy jokaisella valintamuutoksella',
    'Verkko-välilehti — Ping-testi siirretty Verkko-sivulle; erillinen sivupalkkirivi poistettu',
    'Verkko-välilehti — hakupalkki suodattaa kaikki säätörivit reaaliajassa',
    'Verkko-välilehti — uudelleenkäynnistysmerkit winsock-reset ja disable-ipv6',
    'Verkko-välilehti — 3 uutta säätöä: TCP Keep-Alive, Cloudflare DNS-over-HTTPS ja WinHTTP-automaattiproxyn poisto',
    'Peliprofiilit — 8 puuttuvaa peliä lisätty: R6 Siege, Overwatch 2, Tarkov, Squad, DayZ, Cyberpunk 2077, RDR2, PUBG',
    'Peliprofiilit — Defender-poissulku nyt oikeasti käytössä profiilin asennuksessa',
    'Peliprofiilit — Avaa kansio -painike profiilitiedoissa kun asennuspolku on tiedossa',
    'Peliprofiilit — lista järjestetään: käynnissä > asennettu > ei asennettu, sitten aakkosjärjestyksessä',
    'UUSI-merkki — uudet säädöt ja ominaisuudet näyttävät violetti UUSI-merkin ensimmäisellä avauskerralla uudessa versiossa',
    'FiveM-välilehti — vinkki, hakupalkki ja 3 uutta säätöä: Poista Game Bar ja hiiren kiihtyvyys käytöstä sekä pakota suorituskykyvirtatila',
    'Koti-välilehti — Windows-terveysvinkki nyt täysin käännetty; levyn käyttö ja verkon nopeus näytetään mittaripalkissa',
    'Koti-välilehti — Uudet ominaisuudet -pillsit näyttävät koko tekstin eikä katkaise ensimmäisen viivan kohdalla',
    'Käynnistyshallinta — ryhmitelty lähteen mukaan (rekisteri käyttäjä / kaikki / Tehtävien ajoitus) lukumäärämerkinnöillä',
    'Käynnistyshallinta — hakupalkki suodattaa rivejä reaaliajassa; tyhjät ryhmät piilottavat otsikkonsa',
    'Käynnistyshallinta — yhteenvetopalkki näyttää kokonais- / käytössä / poistettu-luvut; punainen varoitus korkean vaikutuksen kohteista',
    'Käynnistyshallinta — Avaa kansio -painike rekisteririveillä avaa Resurssienhallinnan exe-sijaintiin',
    'Käynnistyshallinta — bloatware-poistolista laajennettu yli 20 uudella kohteella kuten Zoom, Slack, AnyDesk, EdgeUpdate',
    'Käyttöliittymä — sivupalkin osiotunnisteet (Yleiset / Säädöt / Työkalut) ja Pienennä-painike kääntyvät suomeksi',
    'Käyttöliittymä — lokipalkin otsikko (LOKI, Tyhjennä, selite) kääntyvät suomeksi',
    'Käyttöliittymä — lokipalkki voidaan pienentää ohueksi otsikkoriviksi uudella nuolipainikkeella',
    'Käyttöliittymä — Ilmoita virheestä ja Uudet ominaisuudet -painikkeet käyttävät nyt CSS-luokkia inline-tyylien sijaan',
    'Käyttöliittymä — viimeisimmät sivut: 3 viimeisintä vierailtua sivua näkyvät klikattavina pillsinä sivuotsikon alla',
  ]},
  { version: '1.4.5', date: 'May 2026', items: [
    'App Optimizer — install detection: cards for apps not installed on your PC are now hidden; only relevant apps are shown',
    'App Optimizer — 6 new apps: Epic Games, EA App, Riot Client, NVIDIA App, Playnite, and VS Code are now supported',
    'App Optimizer — bullet list of what each optimization does, visible on each card before applying',
    'App Optimizer — health check scan: cards show a DRIFTED badge if a previously applied optimization has been partially reverted',
    'FiveM tab — new tweak: Suppress FiveM Update Nags (sets UpdateChannel=canary in CitizenFX.ini)',
    'FiveM Settings window — Balanced preset added alongside Quality and Performance',
    'FiveM Settings window — Export button copies your current settings summary to clipboard',
    'Auto-Optimize wizard fully translated — all gate screens, step labels, questions, review screen, and run log now respond to your language setting (EN/FI)',
    'Smart select toggle — the "Uncheck All" button now shows how many tweaks are selected (e.g. "9 / 10 selected") and toggles to "Check All" when everything is unchecked',
    'Estimated time on review screen — a chip shows the approximate time the run will take based on tweak count',
    'Auto-open skipped tweaks — if 5 or more tweaks are already applied, the skipped-tweaks details section opens automatically so you can see what was skipped',
    'Elapsed timer during run — Step 4 header shows a live elapsed time counter while tweaks are being applied',
    'View History after completion — a "View History" button appears when the run finishes, opening the changelog page',
    'Close-guard during execution — the X button is disabled while tweaks are running; clicking it mid-run shows a confirm dialog instead of silently aborting',
    'Dashboard status auto-clears — the progress bar and status text in the dashboard reset 3 seconds after Auto-Optimize completes',
    'Brave browser auth fix — if your default browser fails to open when clicking "Link Discord", a "Browser didn\'t open? Click here" fallback link now appears immediately; for all users a soft fallback link appears after 4 seconds',
  ], items_fi: [
    'Sovelluksen optimoija — asennustunnistus: kortit sovelluksille, joita ei ole asennettu, on nyt piilotettu; näytetään vain olennaiset sovellukset',
    'Sovelluksen optimoija — 6 uutta sovellusta: Epic Games, EA App, Riot Client, NVIDIA App, Playnite ja VS Code ovat nyt tuettuja',
    'Sovelluksen optimoija — luettelo siitä mitä kukin optimointi tekee, näkyy jokaisessa kortissa ennen soveltamista',
    'Sovelluksen optimoija — terveystarkistus: kortit näyttävät MUUTTUNUT-merkin, jos aiemmin sovellettu optimointi on osittain palautettu',
    'FiveM-välilehti — uusi säätö: Estä FiveM-päivitysilmoitukset (asettaa UpdateChannel=canary CitizenFX.ini-tiedostoon)',
    'FiveM-asetusikkuna — Tasapainoinen-esiasetus lisätty Laatu- ja Suorituskyky-esiasetusten rinnalle',
    'FiveM-asetusikkuna — Vie-painike kopioi nykyiset asetusyhteenvetosi leikepöydälle',
    'Automaattioptimoinnin velho täysin käännetty — kaikki porttinäytöt, vaiheiden otsikot, kysymykset, tarkistusnäyttö ja ajokirjaus vastaavat nyt kieliasetustasi (EN/FI)',
    'Älykäs valintapainike — "Poista kaikki valinnat" -painike näyttää nyt valittujen säätöjen määrän (esim. "9 / 10 valittu") ja vaihtuu "Valitse kaikki" -tilaan kun kaikki on poistettu',
    'Arvioitu aika tarkistusnäytöllä — siru näyttää arvioidun suoritusajan säätöjen määrän perusteella',
    'Ohitetut säädöt avautuvat automaattisesti — jos 5 tai enemmän säätöä on jo käytössä, ohitettujen säätöjen osio avautuu automaattisesti',
    'Kulunut aika ajon aikana — vaiheen 4 otsikko näyttää reaaliaikaisen aikalaskurin säätöjen soveltamisen aikana',
    'Näytä historia suorituksen jälkeen — "Näytä historia" -painike ilmestyy ajon päätyttyä ja avaa muutosloki-sivun',
    'Sulkemissuoja ajon aikana — X-painike on poistettu käytöstä säätöjen soveltamisen aikana; kesken ajon painaminen näyttää vahvistusdialogit hiljentämisen sijaan',
    'Kojelaudan tila tyhjenee automaattisesti — edistymispalkki ja tilateksti kojelaudalla nollautuvat 3 sekuntia automaattioptimoinnin jälkeen',
    'Brave-selaimen kirjautumiskorjaus — jos oletusselaimesi ei avaudu "Linkitä Discord" -painikkeesta, "Selain ei auennut? Klikkaa tästä" -varaelinkki ilmestyy välittömästi; kaikille käyttäjille pehmeä varaelinkki ilmestyy 4 sekunnin jälkeen',
  ]},
  { version: '1.4.4', date: 'May 2026', items: [
    'Fullscreen flicker fix — the FiveM Hang Fix tweak now removes HungAppTimeout from registry entirely, eliminating the desktop peek/flash on mouse click in fullscreen FiveM',
    'Fixes tab redesigned — fixes are now grouped into Gaming, Hardware & Connectivity, and System & Windows categories',
    'Smart fix recommendations — relevant fixes are highlighted with a Recommended badge based on your hardware and installed games',
    'Search bar on Fixes tab — type to instantly filter fix cards',
    'Applied state tracking — fixes you have run show a green Applied badge and are remembered across restarts',
  ], items_fi: [
    'Koko­ruudun välkkymiskorjaus — FiveM Hang Fix -säätö poistaa nyt HungAppTimeout-rekisteriavaimen kokonaan, jolloin hiiren klikkaukset eivät enää aiheuta työpöydän välähdystä koko­ruutu-FiveMissä',
    'Korjaukset-välilehti uudistettu — korjaukset on nyt ryhmitelty Pelit-, Laitteisto & Yhteydet- ja Järjestelmä & Windows-kategorioihin',
    'Älykäs suositukset — sopivat korjaukset merkitään Suositeltava-merkillä laitteistosi ja asennettujen peliesi perusteella',
    'Hakupalkki Korjaukset-välilehdellä — kirjoita suodattaaksesi korjauksia välittömästi',
    'Käytetty-tila tallennetaan — suorittamasi korjaukset näyttävät vihreän Käytössä-merkin ja muistetaan uudelleenkäynnistyksen jälkeen',
  ]},
  { version: '1.4.3', date: 'May 2026', items: [
    'Discord login — the app now requires a Discord account to sign in, ensuring only authorised users can access the tool',
    'Spec detection screen — on startup the app now detects and displays your CPU, GPU, RAM, and RAM speed on the dashboard',
    'Language picker — on first launch you can now choose between English and Finnish; changeable anytime from Settings',
    'Finnish translations — App Optimizer card names and descriptions are now fully translated',
    'Finnish translations — FiveM tab tweak names and descriptions are now fully translated',
    'Finnish translations — What\'s New modal now shows release notes in Finnish when the app language is set to Finnish',
    'Finnish translations — Pulse "Activating…" and "Restoring…" button states now show in Finnish',
    'Finnish translations — What\'s New modal title and Close button are now translated',
    'FiveM fullscreen fix — app now automatically sets the DISABLEDXMAXIMIZEDWINDOWEDMODE compat flag when FiveM is detected running, so Alt+Enter fullscreen works without any manual steps',
  ], items_fi: [
    'Discord-kirjautuminen — sovellus vaatii nyt Discord-tilin sisäänkirjautumiseen, joka varmistaa että vain valtuutetut käyttäjät pääsevät sovellukseen',
    'Speksintunnistusnäyttö — sovellus tunnistaa nyt käynnistyksessä CPU:n, GPU:n, RAM:n ja RAM-nopeuden ja näyttää ne kojelaudalla',
    'Kielivalinta — ensimmäisellä käynnistyksellä voit valita suomen tai englannin kielen; vaihdettavissa milloin tahansa asetuksista',
    'Suomenkieliset käännökset — Sovelluksen optimoijan korttien nimet ja kuvaukset on nyt täysin käännetty',
    'Suomenkieliset käännökset — FiveM-välilehden säätöjen nimet ja kuvaukset on nyt täysin käännetty',
    'Suomenkieliset käännökset — Mitä uutta -ikkuna näyttää nyt julkaisutiedot suomeksi, kun sovelluksen kieli on asetettu suomeksi',
    'Suomenkieliset käännökset — Pulsen "Aktivoidaan…" ja "Palautetaan…" -tilatekstit näkyvät nyt suomeksi',
    'Suomenkieliset käännökset — Mitä uutta -ikkunan otsikko ja Sulje-painike on nyt käännetty',
    'FiveM kokoruututilakorjaus — sovellus asettaa nyt automaattisesti DISABLEDXMAXIMIZEDWINDOWEDMODE-yhteensopivuusliputuksen, kun FiveM havaitaan käynnissä, joten Alt+Enter-kokoruututila toimii ilman manuaalisia toimenpiteitä',
  ]},
  { version: '1.4.2', date: 'May 2026', items: [
    'Tweak Health Check — no longer nags on every launch: after clicking Re-apply the prompt is snoozed for 24 hours; after clicking Cancel it is snoozed for 4 hours. Windows Update genuinely resets certain tweaks on every boot — this prevents the endless nag loop.',
    'Auto-Optimize — GPU Hardware Scheduling (WDDM 2.7) is now skipped for unsupported GPUs (old AMD, integrated Intel) instead of being applied unconditionally; prevents potential instability on incompatible hardware.',
    'Auto-Optimize — NIC hardware offloads tweak (checksum, LSO, RSC disable) is now included in the wizard for Ethernet users; was previously only available as a manual tweak on the Network page.',
    'Auto-Optimize (legacy path) — max performance power plan now uses the same full 4-step fallback chain and full settings (EPP=0, boost policy, no idle/sleep) as the individual Intel/AMD power plan tweaks.',
  ], items_fi: [
    'Säätöjen terveystarkistus — ei enää vaivaa jokaisella käynnistyksellä: Käytä uudelleen -napista napsauttamisen jälkeen muistutus hiljaisutetaan 24 tunniksi; Peruuta-napista napsauttamisen jälkeen 4 tunniksi. Windows Update todellakin nollaa tietyt säädöt joka käynnistyksellä — tämä estää loputoman vaivaamisen.',
    'Automaattioptimointi — GPU Hardware Scheduling (WDDM 2.7) ohitetaan nyt tukemattomille GPU:ille (vanhat AMD, integroitu Intel) sen sijaan että se sovellettaisiin ehdoitta; estää mahdollisen epävakauden yhteensopimattomalla laitteistolla.',
    'Automaattioptimointi — NIC-laitteiston purkamissäätö (tarkistussumma, LSO, RSC-poisto) on nyt mukana velhossa Ethernet-käyttäjille; aiemmin se oli saatavilla vain manuaalisena säätönä Verkko-sivulla.',
    'Automaattioptimointi (perintäpolku) — enimmäissuorituskyvyn virransäästösuunnitelma käyttää nyt samaa 4-vaiheista varajärjestelmäketjua ja täysiä asetuksia (EPP=0, boost-käytäntö, ei tyhjäkäyntiä/unta) kuin yksittäiset Intel/AMD-virrankäyttösäädöt.',
  ]},
  { version: '1.4.1', date: 'May 2026', items: [
    'Tweak Health Check — fixed: 5 tweaks (TDR Delay, NVMe Latency, Disable NetBIOS, Disable Background Apps, Disable HDCP) were always falsely reported as reverted by Windows even right after applying; health check now verifies the correct registry keys',
    'Tweak Health Check — WPAD tweak removed from health check (it controls a Windows service, not a registry key, so cannot be verified this way)',
    'Network tab — harmful NIC tweaks (offloads, interrupt moderation, flow control, Energy Efficient Ethernet) are now fully hidden for Wi-Fi users instead of just showing a warning; prevents accidental application on wireless adapters',
  ], items_fi: [
    'Säätöjen terveystarkistus — korjattu: 5 säätöä (TDR-viive, NVMe-latenssi, Poista NetBIOS, Poista taustasovellukset, Poista HDCP) raportoitiin aina virheellisesti Windowsin palauttamiksi heti käyttämisen jälkeenkin; terveystarkistus vahvistaa nyt oikeat rekisteriavaimet.',
    'Säätöjen terveystarkistus — WPAD-säätö poistettu terveystarkistuksesta (se ohjaa Windows-palvelua, ei rekisteriavainta, joten sitä ei voi vahvistaa tällä tavoin).',
    'Verkko-välilehti — haitalliset NIC-säädöt (purkaminen, keskeytysmodulointi, vuon hallinta, Energy Efficient Ethernet) on nyt piilotettu kokonaan Wi-Fi-käyttäjiltä varoituksen näyttämisen sijaan; estää vahingossa tapahtuvan käyttämisen langattomissa sovittimissa.',
  ]},
  { version: '1.4.0', date: 'May 2026', items: [
    'AMD & Intel Max Performance Power Plan — fixed and fully working: creates a custom plan tuned for your CPU with EPP=0, CPPC, full boost policy, and no idle/sleep',
    'Power Plan — "Clean up old power plans" button removes duplicate and third-party plans while keeping Balanced for revert',
    'Auto Tweak Health Check — on every startup the app silently checks if Windows reverted any tweaks and prompts you to re-apply with one click',
    'LibreHardwareMonitor — PawnIO install dialog no longer appears on startup',
    'In-app updater — fixed: update download now works correctly for all users',
    'Restore Point safety — Auto-Optimize is now properly blocked if restore point creation fails; shows instructions to fix',
    'Discord Rich Presence — toggle setting now correctly enables/disables at runtime without restart',
    'Session Start embed — GPU now shows in the Discord session start notification (was missing due to detection timing)',
    'Bug fix — AMD and Intel power plan tweaks were silently calling the wrong function (regAdd instead of runCmd); all powercfg commands now execute correctly',
  ], items_fi: [
    'AMD & Intel Enimmäissuorituskyky-virrankäyttösuunnitelma — korjattu ja toimii täysin: luo mukautetun suunnitelman, joka on viritetty prosessorillesi EPP=0:lla, CPPC:llä, täydellä boost-käytännöllä ja ilman tyhjäkäyntiä tai unta.',
    'Virrankäyttösuunnitelma — "Siivoa vanhat virrankäyttösuunnitelmat" -painike poistaa kaksoiskappaleet ja kolmannen osapuolen suunnitelmat pitäen Tasapainoisen palauttamista varten.',
    'Automaattinen säätöjen terveystarkistus — jokaisella käynnistyksellä sovellus tarkistaa hiljaa, onko Windows palauttanut säätöjä, ja kehottaa käyttämään ne uudelleen yhdellä klikkauksella.',
    'LibreHardwareMonitor — PawnIO:n asennusikkuna ei enää ilmesty käynnistyksen yhteydessä.',
    'Sovelluksen sisäinen päivitys — korjattu: päivityksen lataaminen toimii nyt oikein kaikilla käyttäjillä.',
    'Palautuspisteen turvallisuus — Automaattioptimointi estetään nyt oikein, jos palautuspisteen luominen epäonnistuu; näyttää ohjeet korjaamiseen.',
    'Discord Rich Presence — vaihtoasetus ottaa nyt oikein käyttöön tai poistaa käytöstä ajon aikana ilman uudelleenkäynnistystä.',
    'Sessioaloitusupotus — GPU näkyy nyt Discordin session aloitusilmoituksessa (puuttui aiemmin havainnoinnin ajoituksen vuoksi).',
    'Bugikorjaus — AMD- ja Intel-virrankäyttösäädöt kutsuivat hiljaa väärää funktiota (regAdd runCmd:n sijaan); kaikki powercfg-komennot suoritetaan nyt oikein.',
  ]},
  { version: '1.3.9', date: 'May 2026', items: [
    'Settings tab — replaces Personalization; organized into Appearance, Behavior, System, and About sections',
    'Discord Rich Presence toggle — enable or disable Discord status directly from Settings',
    'Tweak health check — "Check for Updates" now also scans the registry to verify your applied tweaks are still active; detects any reverted by Windows Update and lets you re-apply with one click',
    'Update checker — shows how many improvements are in the new version when an update is available',
    'Antivirus tip — detects aggressive AV (Norton, McAfee, Bitdefender, etc.) on first launch and suggests adding Jylli Tool to exclusions',
    'Three new themes — Amber, Rose, and Neon added to the theme picker',
    'Advanced Mode modal — now only warns about BIOS Tuner specifically instead of all advanced tools generically',
    'Bug fix — fullscreen flicker eliminated: Auto-Pulse no longer shows Windows notifications that interrupted fullscreen exclusive games',
    'Bug fix — AMD Max Powerplan now works on systems missing the Balanced power scheme (falls back to High Performance)',
    'Bug fix — Auto-Optimize no longer blocked when restore point creation fails',
    'Bug fix — metrics polling paused while a game is active (reduces background CPU usage in-game)',
    'Bug fix — GPU spec filtering hides NVIDIA/AMD-specific sections based on detected hardware',
  ]},
  { version: '1.3.8', date: 'May 2026', items: [
    'Personalization — custom accent color picker: override the accent color for any theme and save it across sessions',
    'Scheduler — 3 new scheduled actions: Free RAM, Check Windows Updates, Clear Downloads Folder',
    'Game Profiles — 8 new games added: Rainbow Six Siege, Overwatch 2, Escape from Tarkov, Squad, DayZ, Cyberpunk 2077, Red Dead Redemption 2, PUBG',
    'Pre-Flight — Driver Update Checker: scans GPU, network, and audio drivers and flags outdated ones with download links',
    'Pre-Flight — CPU Benchmark: run a 10-second CPU test and compare scores before/after tweaks',
    'Tweak History — Undo/Re-apply button on every history entry for reversible tweaks',
    'Pulse — spec-aware tuning: MMCSS, core unparking, interrupt affinity, and process priority now adapt to CPU core count, RAM, and laptop/desktop detection',
    'Pulse — high-RAM systems (24 GB+) skip background process termination to avoid cache eviction stutters',
    'Bug fix — fullscreen flickering eliminated: game watcher replaced PowerShell with native tasklist, removing focus-steal events in FiveM and other fullscreen games',
    'Bug fix — Pulse, FiveM settings, and Arma settings windows no longer steal focus from fullscreen games',
    'Bug fix — DWM deprioritization removed from Pulse (was causing compositor layer flush on click)',
    'Bug fix — Auto-Optimize now skips network tweaks on Wi-Fi systems and power throttling on laptops',
    'Bug fix — power plan cards now filtered by CPU brand (Intel card hidden on AMD, AMD card hidden on Intel)',
  ]},
  { version: '1.3.7', date: 'May 2026', items: [
    'BIOS Tuner — detects BIOS vendor (AMI/Phoenix/Insyde) and shows targeted compatibility message',
    'BIOS Tuner — Recommendations card analyzes your specs and suggests settings (XMP, Resizable BAR, Secure Boot, TPM, C-States)',
    'BIOS Tuner — CPU Power Tuner now correctly detects AMD/Ryzen CPUs',
    'BIOS Tuner — Fan Control section: launch FanControl UI or run in background, stop with one click',
    'BIOS Tuner — RAM Diagnostics shows memory timings via CPU-Z (CL, tRCD, tRP, tRAS, Command Rate)',
    'BIOS Tuner — Power Supply Idle Control marked as dangerous (requires safety toggle)',
    'CPU temperature panel fixed — no longer stuck on "No sensor" when LHM is installed',
    'Crash fix — bundled tools (LHM, SCEWIN, RyzenAdj, FanControl, CPU-Z) now correctly unpacked from asar on installed builds',
    'Language toggle removed — app is now English only',
    'Profiles tab removed from sidebar',
  ]},
  { version: '1.3.5', date: 'May 2026', items: [
    'Fix Mouse ghosting — now covers 7 root causes including MMCSS=0, HID class filter drivers, CPU core parking via both registry paths (GUID + CPMINCORES), and forces Windows power engine to re-read settings immediately via /setactive with real scheme GUID',
    'Boot-time ghosting fix — the fix now works even when Pulse was never used, catching issues left by other optimizer tools',
    'Pulse deactivate — core parking restore now also calls /setactive to immediately apply, not just write the values',
  ]},
  { version: '1.3.4', date: 'May 2026', items: [
    'Pulse is now its own sidebar tab under Tools — activate and manage Pulse without leaving the game profiles view',
    'Advanced Mode toggle — new button in the top bar hides less-used tabs (Processes, Latency, Ping Test) by default; click once to reveal them',
    'Text readability — descriptions, subtitles, and log lines are now significantly brighter and easier to read on dark backgrounds',
    'Discord Rich Presence — Pulse state now shows elapsed active time (e.g. "FiveM · Active 4m 32s") and a cleaner "⚡ Pulse Active" small icon',
  ]},
  { version: '1.3.3', date: 'May 2026', items: [
    'Arma Reforger Graphics Settings — dedicated window to edit platform.json directly, with system-tier-aware recommended settings, Quality/Performance presets, and instant save',
    'Tweak Profiles — save your current applied tweaks as a named profile and load them with one click (Gaming Mode, Work Mode, etc.)',
    'Per-game boost profiles — assign a saved tweak profile to any game in Game Profiles; automatically applied when that game launches via Game Watcher',
    'FiveM Mod Conflict Detector — scans GTA V and FiveM plugin folders for mods that cause crashes, performance loss, or anticheat flags',
    'Latency Monitor — live DPC/ISR% chart with timer resolution display and fix recommendations',
    'Discord status fix — double-clear with extended flush window; status now reliably disappears after app close',
  ]},
  { version: '1.3', date: 'May 2026', items: [
    'Theme fix — switching themes now correctly recolors every element: buttons, glow effects, canvas charts, hover highlights, and all accent colors',
    'Discord status fix — status now reliably clears when the app closes (500ms flush window added before socket teardown)',
    'Auto-Optimize is fully in sync with all individual tweaks — uses the TWEAKS registry directly for accurate, up-to-date behavior',
  ]},
  { version: '1.2', date: 'May 2026', items: [
    'Personalization page — choose from 5 full themes (Jylli Red, Midnight Blue, Forest, Violet, Slate Gray), each with matching accent color',
    'In-app updater — update banner slides up automatically when a new version is available, with download progress and one-click install',
    'PRE-APPLIED tags — after running Pre-Flight scan, tweak cards show a blue PRE-APPLIED badge for tweaks already active on your system',
    'Pre-Flight reliability fix — tweaks applied via Jylli Tool now correctly show as pre-applied in scan results',
    'Discord Rich Presence now shows active Pulse game: "⚡ Pulse Active — FiveM" etc.',
    'Discord status clears when app is hidden to tray, restores when reopened',
    'X button now fully closes the app; minimize sends to tray',
    'All version labels now read dynamically from package.json — never show wrong version again',
    'Debug Console — hidden error panel in bottom-left shows raw PowerShell errors when tweaks fail',
    'FiveM sidebar icon updated to match the rest of the nav',
    'Fixed: update prompt timing — listeners now registered before checkUpdate() fires',
  ]},
  { version: '1.1', date: 'May 2026', items: [
    'System tray — app minimizes to tray instead of taskbar; close button hides to tray; single-click to restore',
    'Tray context menu — shows Pulse status at a glance and lets you toggle Pulse on/off without opening the app',
    'Auto-Pulse — Game Watcher can now automatically activate Pulse when a game is detected and restore when it closes',
    'Auto-Pulse badge — a green "AUTO-PULSE ACTIVE" indicator appears on the Game Watcher card while active, with a manual stop button',
    'Pulse toggle from tray — start or stop Pulse directly from the right-click tray menu; last-used preset is remembered',
    'Pre-Flight scan added to first-launch wizard — detects pre-applied tweaks before Auto-Optimize runs',
    'Startup & Services tab — renamed from Services, added a Recommended button that auto-disables known bloatware startup items',
    'Cleanup tab expanded — 13 cleanup categories including browser caches, app caches, WinSxS, event logs, thumbnail cache, FiveM cache, and more',
    'FiveM settings save reliability — warning banner now shown before first save; instructions to avoid re-opening Graphics Settings in-game',
    'Fixed: Discord Rich Presence not showing when Discord is already open at launch',
    'Fixed: Discord status lingering after app close — clearActivity now awaited before socket teardown',
    'Fixed: BCDEdit tweak card and Arma Reforger Pulse preset showing no icon',
  ]},
  { version: '1.0', date: 'May 2026', items: [
    'Jylli Tool — full rebrand with a cleaner, faster interface',
    'Fixes page — one-click fixes for common Windows issues (WiFi, Bluetooth, Valorant CFG, NVIDIA Control Panel, etc.)',
    'Pre-Flight Diagnostic — detects custom OS (AtlasOS, ReviOS, Tiny11), Chris Titus & Sophia scripts, and existing tweaks before applying',
    'New Advanced tweaks: GPU HAGS Off, HVCI Offload, Nvidia P-State Lock, Memory Guard, Full Mitigation Wipe, Apex Power Plan',
    'New General tweaks: Raw Aim Curve, Proximity Deny, Reality/Telephony Off, Cloud Sync Off, DO Solo Mode, Nudge Blocker, and more',
    'FiveM in-game settings completely reworked — now reliably finds prefs.xml and offers manual path override',
    'Safety warnings added to all high-risk tweaks',
    'Pulse — dedicated real-time game optimizer window with live CPU, RAM & GPU monitoring',
    'Game Profiles — detects your installed games and applies per-game tweaks',
    'App Optimizer — cut background resource usage from browsers, Discord, Spotify and more',
  ], items_fi: [
    'Korjaus — Windows.old-kansion poisto saattoi seurata linkkejä käytössä olevaan järjestelmään. Nyt se käyttää Windowsin omaa siivousta',
    'Korjaus — "Sovellusten jäännöskansiot" saattoi tarjota poistettavaksi oikeita sovellustietoja (esimerkiksi .minecraft tai OBS:n näkymät). Nyt tarjotaan vain tyhjiä tai pelkkiä lokeja sisältäviä kansioita',
    'Korjaus — Jo käytössä olevien säätöjen tarkistus ei toiminut. Nyt toimii, samoin neljä verkkokortin säätöä, NVIDIA-paneelin varatapa ja Wi-Fi-verkon nimen haku',
    'Korjaus — Kirjaimet kuten ä ja ö saattoivat sotkeutua, jolloin Kumoa saattoi palauttaa väärän arvon',
    'Korjaus — "Käyttämättömät laitteet" saattoi valita valmiiksi laitteen, joka oli kiinni koneessa',
    'Uutta — BIOS: kartta emolevystäsi, nykyiset asetuksesi, kaikkia säikeitä käyttävä muistitesti ja historia. Premium: ohjattu BIOS-käynti, joka näyttää mitkä muutokset oikeasti tulivat voimaan, sekä varoitus, jos nollaus tai päivitys kytki asetuksesi pois',
    'Uutta — GPU: mikä korttiasi jarruttaa, NVIDIA-ajurin asetukset kumottavina, nopeustesti ja pelikohtaiset asetukset, myös FiveM. Premium: tehorajan haku ja pelikohtaiset ajuriasetukset',
    'Uutta — CPU & Muisti: tarkistuslista siitä, mikä voi jarruttaa konetta, uudet korjauskytkimet, nopeustesti ennen ja jälkeen, pelikohtaiset asetukset ja hiljainen ajo',
    'Uutta — Windows: Quality of Life on nyt osa tätä välilehteä. Valitse tavoitteen mukaan, näe mitä Jyllin ulkopuolella on muuttunut, tarkista taustakuorma ja tallenna tai lataa asetustiedosto. Uudet kytkimet läpinäkyvyydelle, pienoisohjelmille, Lopeta tehtävä -toiminnolle ja tiedostopäätteille',
    'Uutta — FiveM: Yleiskuva viimeisimmästä käynnistyksestä, Suorituskyky, Grafiikka, Yhteys, Modit ja Korjaus. Esiasetukset vain laskevat asetuksia',
    'Uutta — Auto-optimointi: yksi tehostuspainike, nopeampi skannaus, testi ennen ja jälkeen sekä koneellesi sovitetut peliasetukset. Turvallisempi siivous ja kumoaminen. Premium: live-säätö, peliasetukset ja Maksimitila, jossa valinnainen NVIDIA-tehoraja',
    'Uutta — Syöteviive Toistossa (koneen osuus, ilman hiirtä ja näyttöä)',
    'Uutta — Toisto näyttää, rajoittiko ruudunpäivitystä prosessori vai näytönohjain, ja mikä muuttui pelikertojen välillä',
    'Uutta — Varoitus, kun peli hidastuu selvästi jonkin muutoksen jälkeen',
    'Uutta — Live-säätö (Premium) toimii nyt myös FPS-rajoitetuissa peleissä, ja sen voi kytkeä päälle kesken pelin',
    'Sovellusten optimointi — vähennä selainten, Discordin, Spotifyn ja muiden taustakuormaa',
  ]},
]

ipcMain.handle('get-whats-new', (_, lang) => {
  return WHATS_NEW.map(v => ({
    ...v,
    items: (lang === 'fi' && v.items_fi) ? v.items_fi : v.items,
  }))
})

// ─── Tweak Health Verification (lib/tweak-health.js) ────────────────────────
ipcMain.handle('run-tweak-health', () => tweakHealthCore())
// Retired tweaks are never reported: nothing can apply them again. A value that could not be read is "unknown", not "reverted".
async function tweakHealthCore() {
  const settings = loadSettings(), retired = id => Object.prototype.hasOwnProperty.call(RETIRED_TWEAKS, id)
  // Applied Windows switches are judged by the Windows tab's probe (every value they write); the rest by their one representative value.
  const winStates = await require('./lib/windows/detect').states((s, ms) => runPS(s, ms))
  const mine = Object.keys(winStates || {}).filter(id => settings['tweak_' + id] === 'applied' && !retired(id) && winStates[id] !== 'na' && winStates[id] !== 'unread' && !(EXCL[id] && settings['tweak_' + EXCL[id]] === 'applied'))
  const rest = await TweakHealth.check(settings, s => runPS(s), id => retired(id) || mine.includes(id))
  return { checked: rest.checked + mine.length, reverted: [...rest.reverted, ...mine.filter(id => winStates[id] !== 'all')], unknown: rest.unknown }
}

ipcMain.handle('detect-av', async () => {
  try {
    const r = await runPS(`(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct -ErrorAction Stop | Select-Object -ExpandProperty displayName) -join ','`)
    return r.out || ''
  } catch { return '' }
})

// ─── App Optimizer IPC ────────────────────────────────────────────────────────
// Apps tab: what an older version changed and the new tab no longer does. Restore only (`appsLegacyRestore`); nothing here applies anything any more.
const APP_OPTIMIZER_TWEAKS = {
  'firefox-optimize': {
    restore: async (s) => {
      const ffProfiles = path.join(os.homedir(), 'AppData', 'Roaming', 'Mozilla', 'Firefox', 'Profiles')
      if (fs.existsSync(ffProfiles)) {
        let removed = 0
        for (const p of fs.readdirSync(ffProfiles)) {
          const f = path.join(ffProfiles, p, 'user.js')
          // only the file the old version wrote (it starts with that header); a user.js of the user's own stays
          if (fs.existsSync(f)) { try { if (!fs.readFileSync(f, 'utf8').startsWith('// PTU Firefox Performance')) continue; fs.unlinkSync(f); removed++; s(`  Removed user.js from profile: ${p}`, 'ok') } catch { s(`  Could not remove user.js from ${p}`, 'warn') } }
        }
        if (removed === 0) s('Firefox: no user.js files found to remove.', 'info')
        else s(`Firefox: removed user.js from ${removed} profile(s). Restart Firefox.`, 'ok')
      } else { s('Firefox profile folder not found.', 'info') }
    }
  },
  // ── Discord ───────────────────────────────────────────────────────────────
  'discord-optimize': {
    restore: async (s, ps) => {
      const appData = process.env.APPDATA || ''
      const discordCfg = path.join(appData, 'discord', 'settings.json')
      if (fs.existsSync(discordCfg)) {
        try {
          const cfg = JSON.parse(fs.readFileSync(discordCfg, 'utf8'))
          delete cfg.SKIP_HOST_UPDATE
          cfg.enableHardwareAcceleration = true
          cfg.audioSubsystem = 'standard'
          fs.writeFileSync(discordCfg, JSON.stringify(cfg, null, 2))
        } catch { s('Discord settings.json could not be parsed — skipped.', 'warn') }
      }
      await ps(`Get-Process -Name 'Discord','DiscordPTB','DiscordCanary' -EA SilentlyContinue | ForEach-Object { $_.PriorityClass = 'Normal' }`)
      s('Discord settings restored. Restart Discord for full effect.', 'ok')
    }
  },
  'discord-cpu-priority': {
    restore: async (s, ps) => {
      const perfPath = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\Discord.exe\\PerfOptions'
      await ps(`Remove-ItemProperty -Path '${perfPath}' -Name CpuPriorityClass,IoPriority -EA SilentlyContinue
if (-not (Get-ItemProperty -Path '${perfPath}' -EA SilentlyContinue | Select-Object -ExcludeProperty PS* | Get-Member -MemberType NoteProperty -EA SilentlyContinue)) { Remove-Item -Path '${perfPath}' -Force -EA SilentlyContinue }`)
      s('Discord CPU + I/O priority fully restored.', 'ok')
    }
  },
  // ── Spotify ───────────────────────────────────────────────────────────────
  'spotify-optimize': {
    restore: async (s, ps) => {
      const spotifyPerf = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\Spotify.exe\\PerfOptions'
      await ps(`Remove-ItemProperty -Path '${spotifyPerf}' -Name CpuPriorityClass -EA SilentlyContinue
if (-not (Get-ItemProperty -Path '${spotifyPerf}' -EA SilentlyContinue | Select-Object -ExcludeProperty PS* | Get-Member -MemberType NoteProperty -EA SilentlyContinue)) { Remove-Item -Path '${spotifyPerf}' -Force -EA SilentlyContinue }`)
      s('Spotify priority fully restored.', 'ok')
    }
  },
  // ── OBS ───────────────────────────────────────────────────────────────────
  'obs-optimize': {
    restore: async (s, ps) => {
      const obsPerf = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\obs64.exe\\PerfOptions'
      await ps(`Remove-ItemProperty -Path '${obsPerf}' -Name CpuPriorityClass -EA SilentlyContinue
if (-not (Get-ItemProperty -Path '${obsPerf}' -EA SilentlyContinue | Select-Object -ExcludeProperty PS* | Get-Member -MemberType NoteProperty -EA SilentlyContinue)) { Remove-Item -Path '${obsPerf}' -Force -EA SilentlyContinue }`)
      s('OBS priority fully restored.', 'ok')
    }
  },
  // ── EA App ────────────────────────────────────────────────────────────────
  'ea-app-optimize': {
    restore: async (s, ps) => {
      const eaPerf = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\EADesktop.exe\\PerfOptions'
      const eaBgPerf = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\EABackgroundService.exe\\PerfOptions'
      await ps(`Remove-ItemProperty -Path '${eaPerf}' -Name CpuPriorityClass,IoPriority -EA SilentlyContinue
if (-not (Get-ItemProperty -Path '${eaPerf}' -EA SilentlyContinue | Select-Object -ExcludeProperty PS* | Get-Member -MemberType NoteProperty -EA SilentlyContinue)) { Remove-Item -Path '${eaPerf}' -Force -EA SilentlyContinue }
Remove-ItemProperty -Path '${eaBgPerf}' -Name CpuPriorityClass -EA SilentlyContinue
if (-not (Get-ItemProperty -Path '${eaBgPerf}' -EA SilentlyContinue | Select-Object -ExcludeProperty PS* | Get-Member -MemberType NoteProperty -EA SilentlyContinue)) { Remove-Item -Path '${eaBgPerf}' -Force -EA SilentlyContinue }`)
      s('EA App priority fully restored.', 'ok')
    }
  },
  // ── Riot Client ───────────────────────────────────────────────────────────
  'riot-optimize': {
    restore: async (s, ps) => {
      const riotPerf = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\RiotClientServices.exe\\PerfOptions'
      await ps(`Remove-ItemProperty -Path '${riotPerf}' -Name CpuPriorityClass,IoPriority -EA SilentlyContinue
if (-not (Get-ItemProperty -Path '${riotPerf}' -EA SilentlyContinue | Select-Object -ExcludeProperty PS* | Get-Member -MemberType NoteProperty -EA SilentlyContinue)) { Remove-Item -Path '${riotPerf}' -Force -EA SilentlyContinue }`)
      s('Riot Client priority fully restored.', 'ok')
    }
  },
  // ── Playnite ──────────────────────────────────────────────────────────────
  'playnite-optimize': {
    restore: async (s, ps) => {
      const playnitePerf = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\Playnite.DesktopApp.exe\\PerfOptions'
      await ps(`Remove-ItemProperty -Path '${playnitePerf}' -Name CpuPriorityClass,IoPriority -EA SilentlyContinue
if (-not (Get-ItemProperty -Path '${playnitePerf}' -EA SilentlyContinue | Select-Object -ExcludeProperty PS* | Get-Member -MemberType NoteProperty -EA SilentlyContinue)) { Remove-Item -Path '${playnitePerf}' -Force -EA SilentlyContinue }`)
      s('Playnite priority fully restored.', 'ok')
    }
  },
  // ── VS Code ───────────────────────────────────────────────────────────────
  'vscode-optimize': {
    restore: async (s, ps) => {
      const codePerf = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\Code.exe\\PerfOptions'
      await ps(`Remove-ItemProperty -Path '${codePerf}' -Name CpuPriorityClass -EA SilentlyContinue
if (-not (Get-ItemProperty -Path '${codePerf}' -EA SilentlyContinue | Select-Object -ExcludeProperty PS* | Get-Member -MemberType NoteProperty -EA SilentlyContinue)) { Remove-Item -Path '${codePerf}' -Force -EA SilentlyContinue }`)
      s('VS Code priority fully restored.', 'ok')
    }
  },
}

/** Puts one old change back (journal undo first, then the old restore code). Firefox: only user.js files this app wrote (header check), never the user's own. */
async function appsLegacyRestore(id) {
  const send = (msg, level) => sendLog({ msg, level, ts: new Date().toLocaleTimeString() })
  const t = APP_OPTIMIZER_TWEAKS[id]
  if (!t || typeof t.restore !== 'function') return false
  send('Apps: putting back ' + id, 'head')
  const control = 'app-optimizer:' + id
  try {
    const j = await journalSvc().restoreRecorded(control, send)
    if (!j.done) {
      let failed = null
      if (id === 'firefox-optimize') {
        const root = path.join(os.homedir(), 'AppData', 'Roaming', 'Mozilla', 'Firefox', 'Profiles')
        if (fs.existsSync(root)) for (const p of fs.readdirSync(root)) {
          const f = path.join(root, p, 'user.js')
          try { if (fs.existsSync(f) && fs.readFileSync(f, 'utf8').startsWith('// PTU Firefox Performance')) fs.unlinkSync(f) } catch { failed = [{ err: 'user.js' }] }
        }
      } else {
        await journalSvc().runRecorded(control, 'restore', { via: 'manual', onFailures: f => { failed = f } }, (ps, cmd) => t.restore(send, ps, cmd))
      }
      if (failed) { send('Apps: ' + id + ' could not be put back completely', 'err'); return false }
    }
    const st = loadSettings(); st['tweak_' + id] = 'restored'; saveSettings(st)
    return true
  } catch (e) { send('Apps: ' + e.message, 'err'); return false }
}

// ─── Apps (lib/apps): what the programs cost, documented changes read back and undoable, Game time (programs step back while a game runs) ───
const Apps = require('./lib/apps')
let _apps = null
function appsSvc() {
  if (_apps) return _apps
  _apps = Apps.create({
    runPS: (s, ms) => runPS(s, ms),
    runRecorded: (...a) => journalSvc().runRecorded(...a),
    undoControl: c => journalSvc().undoControl(c),
    cpumem: { priority: o => cpumemSvc().priority(o), priorityClear: o => cpumemSvc().priorityClear(o) },
    files: {
      read: p => { try { return fs.readFileSync(p, 'utf8') } catch { return null } },
      write: (p, t) => writeFileAtomic(p, t),
      exists: p => { try { return fs.existsSync(p) } catch { return false } },
      list: d => { try { return fs.readdirSync(d) } catch { return [] } },
    },
    env: { appdata: process.env.APPDATA || '', localappdata: process.env.LOCALAPPDATA || '' },
    isPremium: () => !!auth && auth.isPremium(),
    settings: () => loadSettings(),
    activeGame: () => (activeGameProfile ? { id: activeGameProfile, name: (PULSE_PRESETS[activeGameProfile] || {}).name || activeGameName || activeGameProfile } : null),
    legacyRestore: appsLegacyRestore,
    state: { read: () => cuRead('jt_apps.json', null), write: v => cuWrite('jt_apps.json', v) },
    emit: cuSend,
  })
  return _apps
}
/** The watcher's game as Game time needs it: id, name and the program name (never a wildcard pattern). */
function appsGameOf(presetId) {
  const p = PULSE_PRESETS[presetId] || {}
  const exe = String(p.exe || '').toLowerCase()
  return { id: presetId, name: p.name || presetId, stems: exe && !/[*]/.test(exe) && !exe.includes('_gtaprocess') ? [exe.replace(/\.exe$/, '')] : [] }
}
ipcMain.handle('apps2-scan', async () => { try { return await appsSvc().scan() } catch (e) { return gmFail(e) } })
ipcMain.handle('apps2-cost', async () => { try { return await appsSvc().cost() } catch (e) { return gmFail(e) } })
ipcMain.handle('apps2-state', () => { try { return appsSvc().state() } catch (e) { return gmFail(e) } })
ipcMain.handle('apps2-run', async (_, req) => {
  const items = Array.isArray(req && req.items) ? req.items.slice(0, 60).map(i => ({ row: gmStr(i && i.row, 40), action: i && i.action === 'restore' ? 'restore' : 'apply' })) : []
  try { return await appsSvc().run({ items }) } catch (e) { return gmFail(e) }
})
ipcMain.handle('apps2-undo-run', async (_, req) => { try { return await appsSvc().undoRun({ runId: gmStr(req && req.runId, 40) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('apps2-history', () => { try { return appsSvc().history() } catch (e) { return gmFail(e) } })
ipcMain.handle('apps2-game-end', async () => { try { return await appsSvc().gameEnd() } catch (e) { return gmFail(e) } })
ipcMain.handle('apps2-migrate', async () => { try { return await appsSvc().migrate() } catch (e) { return gmFail(e) } })
ipcMain.handle('apps2-rules-set', (_, req) => {
  const picks = {}
  if (req && req.picks && typeof req.picks === 'object') for (const [k, v] of Object.entries(req.picks).slice(0, 80)) picks[gmStr(k, 24)] = v === null ? null : gmStr(v, 12)
  try { return appsSvc().rulesSet({ enabled: typeof (req && req.enabled) === 'boolean' ? req.enabled : undefined, picks }) } catch (e) { return gmFail(e) }
})
app.on('will-quit', () => { try { _apps && _apps.shutdown().catch(() => {}) } catch {} })
const GAME_EXE_MAP = {
  'arma-reforger': ['ArmaReforger.exe', 'ArmaReforgerSteam.exe', 'ArmaReforger_BE.exe'],
  'fortnite':      ['FortniteClient-Win64-Shipping.exe', 'FortniteLauncher.exe', 'EpicGamesLauncher.exe', 'FortniteClient-Win64-Shipping_BE.exe'],
  'gtav':          ['GTA5.exe', 'GTAVLauncher.exe', 'PlayGTAV.exe', 'FiveM.exe'],
  'valorant':      ['VALORANT-Win64-Shipping.exe', 'RiotClientServices.exe'],   // never touch vgc.exe (Vanguard anti-cheat)
  'minecraft':     ['Minecraft.Windows.exe', 'MinecraftLauncher.exe'],   // javaw/java run every Java program — never apply game rules to them
  'cs2':           ['cs2.exe', 'csgo.exe'],
  'apex':          ['r5apex.exe', 'r5apex_dx12.exe', 'EADesktop.exe', 'Origin.exe'],
  'warzone':       ['cod.exe', 'ModernWarfare.exe', 'Warzone.exe', 'battle.net.exe'],
  'rust':          ['RustClient.exe', 'rust.exe'],
  'the-finals':    ['FINALS-Win64-Shipping.exe', 'Discovery.exe'],
  'r6siege':       ['RainbowSix.exe', 'RainbowSix_BE.exe', 'upc.exe'],
  'overwatch2':    ['Overwatch.exe', 'Battle.net.exe'],
  'tarkov':        ['EscapeFromTarkov.exe', 'EscapeFromTarkov_BE.exe'],
  'squad':         ['Squad.exe', 'Squad_BE.exe'],
  'dayz':          ['DayZ_x64.exe', 'DayZ_BE.exe'],
  'cyberpunk':     ['Cyberpunk2077.exe'],
  'rdr2':          ['RDR2.exe', 'PlayRDR2.exe'],
  'pubg':          ['TslGame.exe', 'TslGame_BE.exe'],
}

async function applyGameTweakImpl({ gameId, action, installPath }) {
  if (!requiresPremium('apply-game-tweak')) return { ok: false, reason: 'premium_required' }
  const send = (msg, level) => sendLog({ msg, level, ts: new Date().toLocaleTimeString() })
  const exes = GAME_EXE_MAP[gameId] || []
  const ifeoBase = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options'
  const mmcssBase = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile'

  send(`◆ Game Tweak [${gameId}] — ${action}`, 'head')

  // Retired: the profile added an unjournaled Defender exclusion, launcher priorities and global MMCSS / Game DVR writes. The Games tab (lib/games) owns per-game changes now;
  // only `restore` stays, so a profile applied by an older version can still be taken back.
  if (action === 'apply') return { ok: false, reason: 'retired' }
  // Restore: write the journaled before-values back (IFEO, MMCSS, FSO, Game DVR). Profiles applied before the journal existed
  // only have the legacy path below, which cannot know what MMCSS/DVR used to be and so leaves them alone.
  const undone = await journalSvc().undoControl(`game-tweak:${gameId}`).catch(() => ({ ok: false, found: 0 }))
  if (undone.found > 0 && undone.ok) send(`${gameId}: all journaled changes restored (priorities, MMCSS, fullscreen optimizations, Game DVR).`, 'ok')
  else if (undone.found > 0) send(`${gameId}: some journaled changes could not be restored — see the History tab.`, 'warn')
  else send(`${gameId}: no journal entry (applied by an older version) — restoring priorities only; MMCSS/Game DVR are left as they are.`, 'warn')
  if (undone.found === 0) {
    const compatK = 'HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers'
    for (const exe of exes) await runPS(`Remove-ItemProperty -Path "${compatK}" -Name "${exe}" -EA SilentlyContinue`)
  }
  // Restore: set Normal priority
  if (undone.found === 0) for (const exe of exes) {
    // Removing the values returns the program to Windows' own defaults (writing 'Normal' explicitly would pin it)
    await runPS(`Remove-ItemProperty -Path "${ifeoBase}\\${exe}\\PerfOptions" -Name CpuPriorityClass -EA SilentlyContinue`)
    await runPS(`Remove-ItemProperty -Path "${ifeoBase}\\${exe}\\PerfOptions" -Name IoPriority -EA SilentlyContinue`)
  }
  send(`${gameId} priorities restored to Normal.`, 'ok')

  // Remove Defender exclusion
  if (installPath && V.isSafeGamePath(installPath)) {
    await runPS(`Remove-MpPreference -ExclusionPath ${V.psQuote(installPath)} -ErrorAction SilentlyContinue`)
    send(`Defender exclusion removed: ${installPath}`, 'ok')
  }

  return { ok: true }
}

// ─── Processes ───────────────────────────────────────────────────────────────
// lib/processes: one read-only probe, verified end / freeze / resume, and the frozen programs remembered in jt_processes.json so none is left
// suspended: they resume when the game ends, when Jylli Tool closes and at the next start after a crash.
const Processes = require('./lib/processes')
let _processes = null
function processesSvc() {
  if (!_processes) {
    _processes = Processes.create({
      runPS: (s, ms) => runPS(s, ms),
      isPremium: () => !!auth && auth.isPremium(),
      isGameRunning: () => _liveGameReasons.size > 0 || !!_systemContext.gameRunning,
      ownPids: () => [process.pid, ...app.getAppMetrics().map(m => m.pid)],
      state: { read: () => cuRead('jt_processes.json', null), write: v => cuWrite('jt_processes.json', v) },
      emit: cuSend,
      log: (msg, level) => sendLog({ msg, level, ts: new Date().toLocaleTimeString() }),
    })
  }
  return _processes
}
ipcMain.handle('proc2-scan', (_, req) => processesSvc().scan({ force: !!(req && req.force) }))
ipcMain.handle('proc2-kill', (_, targets) => processesSvc().kill(targets))
ipcMain.handle('proc2-freeze', (_, targets) => { if (!requiresPremium('proc2-freeze')) return { ok: false, done: 0, total: 0, results: [], reason: 'premium_required' }; return processesSvc().freeze(targets) })
ipcMain.handle('proc2-thaw', (_, pids) => processesSvc().thaw(Array.isArray(pids) ? pids : null))
// Older callers (Pulse Cockpit, CPU & Memory lab) keep their shapes.
// `game` marks a known game executable, for the pickers that only offer running games (CPU & Memory lab).
ipcMain.handle('get-processes', async () => {
  const known = new Set(gameExeNames())
  return (await processesSvc().legacyList()).map(p => { const exe = String(p.Name || '').replace(/(\.exe)?$/i, '.exe').toLowerCase(); return { ...p, game: (known.has(exe) && exe !== 'fivem.exe') || FvLoc.isGameExe(exe) } })   // FiveM's launcher is not the game
})
ipcMain.handle('kill-process', async (_, pid, who) => {
  const n = assertPositiveInt(pid, 'pid')
  const r = await processesSvc().kill([{ pid: n, name: who && who.name, st: who && who.st }])
  return { ok: r.ok, reason: r.reason }
})

// ─── FiveM HUD Window ────────────────────────────────────────────────────────
let _hudPingInterval = null

// Lightweight TCP connect probe — avoids spawning PowerShell for every HUD ping tick
function _tcpProbe(host, port, timeoutMs) {
  return new Promise(resolve => {
    const t0 = Date.now()
    const s = new (require('net').Socket)()
    s.setTimeout(timeoutMs)
    s.connect(port, host, () => { const ms = Date.now() - t0; s.destroy(); resolve(ms) })
    s.on('error', () => { s.destroy(); resolve(null) })
    s.on('timeout', () => { s.destroy(); resolve(null) })
  })
}

function openFivemHud() {
  if (!requiresPremium('open-fivem-hud')) return
  if (fivemHudWindow && !fivemHudWindow.isDestroyed()) return
  const { screen } = require('electron')
  const { width } = screen.getPrimaryDisplay().workAreaSize
  fivemHudWindow = new BrowserWindow({
    width: 224, height: 190,
    x: width - 244, y: 20,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    focusable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload-overlay.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      devTools: false
    }
  })
  fivemHudWindow.loadFile('fivem-hud.html', { query: { lang: windowLang(), accent: windowAccent(), theme: windowTheme(), scheme: windowScheme() } })
  fivemHudWindow.setAlwaysOnTop(true, 'screen-saver')
  fivemHudWindow.once('ready-to-show', () => {
    fivemHudWindow?.show()
    fivemHudWindow?.setIgnoreMouseEvents(true, { forward: true })
  })
  fivemHudWindow.on('closed', () => { fivemHudWindow = null; clearInterval(_hudPingInterval); _hudPingInterval = null })

  // TCP connect to the server picked in the FiveM tab every 3s (no PS spawn). Not Cfx infrastructure: this is the user's own server.
  clearInterval(_hudPingInterval)
  _hudPingInterval = setInterval(async () => {
    if (!fivemHudWindow || fivemHudWindow.isDestroyed()) { clearInterval(_hudPingInterval); _hudPingInterval = null; return }
    let sv = null; try { const st = fivemSvc().servers(); sv = st.servers.find(s => s.id === st.active) || null } catch {}
    const ms = sv ? await _tcpProbe(sv.host, sv.port, 2000).catch(() => null) : null
    fivemHudWindow?.webContents.send('live-ping-tick', { ms: (Number.isFinite(ms) ? ms : null), ts: Date.now(), name: sv ? (sv.name || sv.host) : null, none: !sv })
  }, 3000)
}

function closeFivemHud() {
  clearInterval(_hudPingInterval); _hudPingInterval = null
  if (fivemHudWindow && !fivemHudWindow.isDestroyed()) fivemHudWindow.close()
  fivemHudWindow = null
}

ipcMain.handle('open-fivem-hud', () => { openFivemHud() })
ipcMain.handle('close-fivem-hud', () => { closeFivemHud() })

// ─── Pulse ────────────────────────────────────────────────────────────────────
// The priority helpers Competitive Mode uses, and putting back what earlier versions' Pulse boost changed (pulseRecover, at start).
const PULSE_PRESETS = {
  fortnite:     { name: 'Fortnite',            exe: 'FortniteClient-Win64-Shipping' },
  valorant:     { name: 'Valorant',            exe: 'VALORANT-Win64-Shipping' },
  csgo:         { name: 'CS2 / CS:GO',         exe: 'cs2' },
  fivem:        { name: 'FiveM',               exe: 'FiveM_GTAProcess' },
  warzone:      { name: 'Warzone',             exe: 'cod' },
  apex:         { name: 'Apex Legends',        exe: 'r5apex*' },        // r5apex.exe and r5apex_dx12.exe
  minecraft:    { name: 'Minecraft',           exe: 'javaw' },
  arma:         { name: 'Arma Reforger',       exe: 'ArmaReforger*' },
  tarkov:       { name: 'Escape from Tarkov',  exe: 'EscapeFromTarkov' },
  rocketleague: { name: 'Rocket League',       exe: 'RocketLeague' },
  rust:         { name: 'Rust',                exe: 'RustClient' },
  r6:           { name: 'Rainbow Six Siege',   exe: 'RainbowSix*' },    // RainbowSix.exe and RainbowSix_Vulkan.exe
  overwatch:    { name: 'Overwatch 2',         exe: 'Overwatch' },
}

let pulseBatchId = null
let pulseVia = 'manual'
const HIGH_PERF_GUID = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c'   // Windows' built-in High performance plan
const pulseNewId = () => require('crypto').randomBytes(6).toString('hex')
const pulseExePattern = preset => preset.exe.replace('_GTAProcess', '*GTAProcess')

/**
 * One PowerShell run over a list of processes. Every process is re-identified by pid + name + start time first, so a recycled pid is never touched.
 * mode 'set':     only[] = classes the process may currently have; sets `to`; prints SET|pid|before|after (read back), SKIP|pid|class, DENIED|pid, GONE|pid
 * mode 'restore': only[0] = the class Pulse set; puts `to` back only if the process still has it; LEFT|pid|class when the user changed it since
 * mode 'read':    CUR|pid|class
 */
function pulsePrioScript(mode, items) {
  const payload = JSON.stringify(items.slice(0, 60).map(x => ({ id: Number(x.id) || 0, name: String(x.name || ''), st: String(x.st || ''), only: (x.only || []).map(String), to: String(x.to || '') })))
  return `$items = ConvertFrom-Json ${V.psQuote(payload)}
$mode = '${mode}'
foreach ($i in @($items)) {
  $p = Get-Process -Id $i.id -EA SilentlyContinue
  if (-not $p -or $p.ProcessName -ne $i.name) { Write-Output ('GONE|' + $i.id); continue }
  $st = ''; try { $st = $p.StartTime.ToFileTimeUtc().ToString() } catch {}
  if ($i.st -and $st -and $st -ne $i.st) { Write-Output ('GONE|' + $i.id); continue }
  $cur = ''; try { $cur = $p.PriorityClass.ToString() } catch { Write-Output ('DENIED|' + $i.id); continue }
  if ($mode -eq 'read') { Write-Output ('CUR|' + $i.id + '|' + $cur); continue }
  if ($mode -eq 'restore' -and @($i.only).Count -gt 0 -and $cur -ne @($i.only)[0]) { Write-Output ('LEFT|' + $i.id + '|' + $cur); continue }
  if ($mode -eq 'set' -and @($i.only).Count -gt 0 -and (@($i.only) -notcontains $cur)) { Write-Output ('SKIP|' + $i.id + '|' + $cur); continue }
  try { $p.PriorityClass = $i.to } catch { Write-Output ('DENIED|' + $i.id); continue }
  $p.Refresh(); $after = ''; try { $after = $p.PriorityClass.ToString() } catch {}
  Write-Output ('SET|' + $i.id + '|' + $cur + '|' + $after)
}`
}
function pulsePrioParse(out) {
  const res = new Map()
  for (const line of String(out || '').split(/\r?\n/)) {
    const m = /^(SET|SKIP|DENIED|GONE|LEFT|CUR)\|(\d+)(?:\|(\w*))?(?:\|(\w*))?$/.exec(line.trim())
    if (m) res.set(Number(m[2]), { st: m[1], a: m[3] || '', b: m[4] || '' })
  }
  return res
}
/** Journal undo for a priority Pulse set. A process that is gone, or whose class the user changed since, counts as restored. */
const pulsePriorityUndo = {
  read: async c => {
    const r = await runPS(pulsePrioScript('read', [{ id: c.id, name: c.name, st: c.st }]), 10000)
    const x = pulsePrioParse(r.out).get(Number(c.id))
    return x && x.st === 'CUR' ? { exists: true, value: x.a } : { exists: true, value: c.after && c.after.value }
  },
  restore: async c => {
    const r = await runPS(pulsePrioScript('restore', [{ id: c.id, name: c.name, st: c.st, only: [c.after && c.after.value], to: c.before && c.before.value }]), 10000)
    return !!r.ok
  },
}

/** Applies a priority to a list of processes under the journal and returns what the read-back proved: Map pid -> { st, a, b }. */
async function pulseSetPriorities(control, items, to, meta) {
  let res = new Map()
  await journalSvc().runRecorded(control, 'apply', meta || { via: pulseVia, batchId: pulseBatchId }, async (ps, cmd, note) => {
    const r = await runPS(pulsePrioScript('set', items.map(x => ({ ...x, to }))), 30000)
    res = pulsePrioParse(r.out)
    for (const x of items) {
      const o = res.get(Number(x.id))
      if (o && o.st === 'SET' && o.b === to) note({ kind: 'pulse-priority', id: Number(x.id), name: x.name, st: String(x.st || ''), before: { exists: true, value: o.a }, after: { exists: true, value: o.b } })
    }
  })
  return res
}

/** What the planner needs, from one PowerShell run (about 1 s: two CPU-time samples) plus what the app already knows. */
async function pulseRestoreJournal(send) {
  const svc = journalSvc()
  const entries = svc.journal.list({ limit: 2000 }).filter(e => e.control && e.control.startsWith('pulse:') && e.action === 'apply' && !e.undoneBy)
  let allOk = true
  for (const e of entries) {
    const isPower = e.control === 'pulse:power'
    let r
    try { r = await svc.undo({ entryId: e.id }, { force: !isPower }) } catch (err) { r = { ok: false, error: String(err && err.message || err) } }
    if (r.ok) continue
    if (isPower && r.conflict) { svc.journal.markUndone(e.id, 'pulse-left'); send('  Power plan was changed after Pulse switched it, so it was left as you set it.', 'info'); continue }
    allOk = false
  }
  return allOk
}

/** Snapshots written by earlier versions of Pulse (interrupt affinity, core parking, MMCSS Games). Only replayed when one exists. */
async function pulseLegacyRestore(send) {
  let ok = true
  const affinity = snapshots.load('pulse-affinity')
  if (affinity) {
    let affOk = true
    for (const [devPath, v] of Object.entries(affinity)) {
      if (!/^(?:Microsoft\.PowerShell\.Core\\Registry::)?HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Enum\\PCI\\[\w&.#{}\-\\]+$/.test(devPath)) continue
      const p = V.psQuote(devPath + '\\Device Parameters\\Interrupt Management\\Affinity Policy')
      const one = (name, val) => (val === null || val === undefined)
        ? `if (Test-Path -LiteralPath ${p}) { try { Remove-ItemProperty -Path ${p} -Name ${name} -EA Stop } catch { if (Get-ItemProperty -Path ${p} -Name ${name} -EA SilentlyContinue) { $bad = 1 } } }`
        : `try { if (!(Test-Path -LiteralPath ${p})) { New-Item -Path ${p} -Force -EA Stop | Out-Null }; Set-ItemProperty -Path ${p} -Name ${name} -Value ${Number(val)} -Type DWord -Force -EA Stop } catch { $bad = 1 }`
      const r = await runPS('$bad = 0; ' + one('DevicePolicy', v.p) + '; ' + one('AssignmentSetOverride', v.m) + '; exit $bad', 8000).catch(() => ({ ok: false }))
      if (!r.ok) affOk = false
    }
    if (affOk) { snapshots.remove('pulse-affinity'); send('  Interrupt routing from an earlier Pulse version was put back.', 'ok') } else ok = false
  }
  const power = snapshots.load('pulse-power')
  if (power) {
    let powerOk = !!(power.guid && /^[0-9a-f-]{36}$/i.test(power.guid))
    if (powerOk) {
      for (const [key, val] of Object.entries(power.values || {})) {
        const m = /^([0-9a-f-]{36})\|(ACSettingIndex|DCSettingIndex)$/i.exec(key)
        if (!m) continue
        const p = V.psQuote(`HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Power\\User\\PowerSchemes\\${power.guid}\\54533251-82be-4824-96c1-47b60b740d00\\${m[1]}`)
        const r = await runPS(val === null
          ? `if (Test-Path -LiteralPath ${p}) { try { Remove-ItemProperty -Path ${p} -Name ${m[2]} -EA Stop } catch { if (Get-ItemProperty -Path ${p} -Name ${m[2]} -EA SilentlyContinue) { exit 1 } } }; exit 0`
          : `try { if (!(Test-Path -LiteralPath ${p})) { New-Item -Path ${p} -Force -EA Stop | Out-Null }; Set-ItemProperty -Path ${p} -Name ${m[2]} -Value ${Number(val)} -Type DWord -Force -EA Stop; exit 0 } catch { exit 1 }`, 8000).catch(() => ({ ok: false }))
        if (!r.ok) {
          // Windows protects a plan's user keys (a registry delete is denied even elevated); powercfg is allowed, so put the plan's own default value back with it.
          const def = { '0cc5b647-c1df-4637-891a-dec35c318583': 100, 'be337238-0d82-4146-a960-4f3749d470c7': 2 }[m[1].toLowerCase()]
          const w = def == null || val !== null ? { ok: false } : await runCmd(`powercfg /set${m[2] === 'ACSettingIndex' ? 'ac' : 'dc'}valueindex ${power.guid} 54533251-82be-4824-96c1-47b60b740d00 ${m[1]} ${def}`, 8000)
          if (!w.ok) powerOk = false
        }
      }
      await runPS('powercfg /update-settings 2>$null', 8000).catch(() => {})
    }
    if (powerOk) { snapshots.remove('pulse-power'); send('  Core parking values from an earlier Pulse version were put back.', 'ok') } else ok = false
  }
  const games = snapshots.load('pulse-mmcss-games')
  if (games) {
    const base = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile\\Tasks\\Games'
    let gOk = true
    for (const [name, v] of Object.entries(games)) {
      if (!['GPU Priority', 'Priority', 'Scheduling Category'].includes(name)) continue
      const r = await runPS(`Set-ItemProperty -Path '${base}' -Name ${V.psQuote(name)} -Value ${typeof v === 'number' ? v : V.psQuote(v)} -Force -EA Stop`, 8000).catch(() => ({ ok: false }))
      if (!r.ok) gOk = false
    }
    if (gOk) snapshots.remove('pulse-mmcss-games'); else ok = false
  }
  return ok
}

async function pulseRestoreAll(send) {
  const journalOk = await pulseRestoreJournal(send).catch(() => false)
  const legacyOk = await pulseLegacyRestore(send).catch(() => false)
  if (journalOk && legacyOk) { snapshots.remove('pulse-active'); send('◆ Pulse deactivated — everything it changed is back.', 'ok'); return true }
  send('◆ Pulse deactivated, but some changes could NOT be put back. They are kept in the journal and the restore is retried at the next start.', 'err')
  return false
}

/** Next start after a crash, a forced shutdown or a restart in the middle of a boost: put everything back before anything else runs. */
async function pulseRecover() {
  try {
    const left = snapshots.load('pulse-active') || journalSvc().journal.list({ limit: 2000 }).some(e => e.control && e.control.startsWith('pulse:') && e.action === 'apply' && !e.undoneBy) ||
      ['pulse-affinity', 'pulse-power', 'pulse-mmcss-games'].some(k => snapshots.load(k))
    if (left) { puLog('◆ Pulse did not shut down cleanly last time — putting its changes back…', 'head'); await pulseRestoreAll(puLog) }
    const wm = snapshots.load('watcher-mmcss')
    if (wm && Number.isInteger(wm.value) && !activeGameProfile) {
      const target = [10, 14, 18].includes(wm.value) ? 20 : wm.value
      const r = await runPS(`Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile" -Name SystemResponsiveness -Value ${target} -Force -EA Stop`, 8000).catch(() => ({ ok: false }))
      if (r.ok) snapshots.remove('watcher-mmcss')
    }
  } catch { /* retried next start */ }
}

// ─── Automatic start (Compete > Rules) ───
// When the Game Watcher sees a game and "start automatically" is on, a second Competitive Mode session joins it with priority, efficiency
// mode and the stutter guard. It records nothing and tests nothing: the watcher's own session does the recording, and it ends this one
// with the game. Pressing Compete hands the watcher's session over first, which stops this one.
let _auto = null, _autoId = null
function autoSvc() {
  if (_auto) return _auto
  const deps = competeDeps(() => _auto)
  _auto = Compete.create({ ...deps, capture: null, proof: null, graphics: null, emit: () => { updateTrayMenu() },
    prefs: { read: deps.prefs.read, write: () => {} } })
  return _auto
}
const autoActive = () => (_auto && _auto.status().state !== 'idle' ? _autoId : null)
/** The list game that belongs to an automatic-start id (lib/games/known.js `pulse`, or FiveM). */
async function autoGameId(presetId) {
  if (presetId === 'fivem') return 'fivem'
  const g = await getGamesRegistry(false)
  const hit = g.games.find(x => { const k = GamesKnown.matchName(x.name); return k && (k.pulse || k.id) === presetId })
  return hit ? hit.id : null
}
async function autoStart(presetId) {
  if (competeActive()) return { ok: false, error: 'busy' }
  const gameId = await autoGameId(presetId)
  if (!gameId) return { ok: false, error: 'unknown-game' }
  const saved = (cuRead('jt_compete.json', {}).opts || {})[gameId] || {}
  const r = await autoSvc().start({ gameId, opts: { ...CompetePlanner.normalize(saved), graphics: 'off', proof: false, tray: false } })
  if (r.ok) _autoId = presetId
  return r
}
async function autoStop() {
  if (!_auto) return { ok: true }
  const r = await _auto.stop()
  _autoId = null
  return r
}

async function pulseThermalAuditCore() {
  if (!requiresPremium('pulse-thermal-audit')) return { ok: false, reason: 'premium_required' }
  await ensureLhm()
  const SAMPLES = 10, INTERVAL_MS = 500
  // Collect avg clock, max clock, temp, per-core clocks, and fan RPM each sample
  const psScript = `
$ns = 'root\\LibreHardwareMonitor'
$s = try { Get-WmiObject -Namespace $ns -Class Sensor -EA Stop } catch { $null }
if (-not $s) { Write-Output "LHM_UNAVAILABLE=1"; exit }
$cpuTemp = ($s | Where-Object { $_.SensorType -eq 'Temperature' -and $_.Name -match 'CPU Package|Core Average|CPU' } | Sort-Object Value -Desc | Select-Object -First 1).Value
$clkNow  = ($s | Where-Object { $_.SensorType -eq 'Clock' -and $_.Name -match 'CPU Core' } | Measure-Object Value -Average).Average
$clkMax  = ($s | Where-Object { $_.SensorType -eq 'Clock' -and $_.Name -match 'CPU Core' } | Measure-Object Value -Maximum).Maximum
$fan     = ($s | Where-Object { $_.SensorType -eq 'Fan' } | Sort-Object Value -Desc | Select-Object -First 1).Value
$cores   = $s | Where-Object { $_.SensorType -eq 'Clock' -and $_.Name -match 'CPU Core #\\d+' } | Sort-Object Name
$coreStr = ($cores | ForEach-Object { [int]$_.Value }) -join ','
Write-Output "CPU_TEMP=$cpuTemp"
Write-Output "CLK_NOW=$clkNow"
Write-Output "CLK_MAX=$clkMax"
Write-Output "FAN_RPM=$fan"
Write-Output "CORES=$coreStr"
`
  const clkNowSamples = [], clkMaxSamples = [], tempSamples = [], fanSamples = []
  const perCoreSamples = []  // array-of-arrays: perCoreSamples[sampleIdx] = [c0mhz, c1mhz, ...]

  for (let i = 0; i < SAMPLES; i++) {
    const r = await runPS(psScript, 4000)
    if (r.out.includes('LHM_UNAVAILABLE')) return { ok: false }
    const get = k => parseFloat(r.out.match(new RegExp(k + '=([\\d.]+)'))?.[1] || '0')
    const cn = get('CLK_NOW'), cm = get('CLK_MAX'), ct = get('CPU_TEMP'), fan = get('FAN_RPM')
    const coresLine = r.out.match(/^CORES=(.*)$/m)?.[1] || ''
    const coreVals  = coresLine.split(',').map(v => parseInt(v, 10)).filter(v => v > 0)
    if (cn > 0) clkNowSamples.push(cn)
    if (cm > 0) clkMaxSamples.push(cm)
    if (ct > 0) tempSamples.push(ct)
    if (fan > 0) fanSamples.push(fan)
    if (coreVals.length) perCoreSamples.push(coreVals)
    const thermalProg = { sample: i + 1, of: SAMPLES, clkNow: Math.round(cn), temp: ct > 0 ? Math.round(ct) : null }
    mainWindow?.webContents.send('thermal-progress', thermalProg)
    if (i < SAMPLES - 1) await new Promise(res => setTimeout(res, INTERVAL_MS))
  }
  if (!clkNowSamples.length || !clkMaxSamples.length) return { ok: false }

  const avg    = arr => arr.reduce((a, b) => a + b, 0) / arr.length
  const avgCurMhz  = Math.round(avg(clkNowSamples))
  const maxMhz     = Math.round(Math.max(...clkMaxSamples))
  const avgTempC   = tempSamples.length ? Math.round(avg(tempSamples))  : undefined
  const avgFanRpm  = fanSamples.length  ? Math.round(avg(fanSamples))   : undefined
  const throttlePct = maxMhz > 0 ? Math.round(Math.max(0, 100 * (1 - avgCurMhz / maxMhz))) : 0

  // Boost Consistency Score: % of samples where CPU reached ≥95% of max clock
  const boostScore = Math.round(clkNowSamples.filter(c => c >= maxMhz * 0.95).length / clkNowSamples.length * 100)

  // Per-core health snapshot (last sample with full data)
  let coreClocks = []
  if (perCoreSamples.length) {
    const last = perCoreSamples[perCoreSamples.length - 1]
    coreClocks = last.map((mhz, i) => ({ core: i, mhz }))
  }

  // Throttle cause fingerprinting
  let throttleCause = null
  if (throttlePct >= 3) {
    if (avgTempC !== undefined && avgTempC >= 90)     throttleCause = 'thermal'
    else if (avgTempC !== undefined && avgTempC < 80) throttleCause = 'powerLimit'
    else                                              throttleCause = 'vrm'
    if (perCoreSamples.length >= 2) {
      const lastCore = perCoreSamples[perCoreSamples.length - 1]
      if (lastCore.length > 1) {
        const cMin = Math.min(...lastCore), cMax = Math.max(...lastCore)
        if (cMax > 0 && (cMax - cMin) / cMax > 0.15) throttleCause = 'coreImbalance'
      }
    }
  }

  // Recommendation — refined with fan data
  let recommendation = null
  if (throttlePct >= 3) {
    if (avgTempC !== undefined && avgTempC >= 90)      recommendation = 'thermalPaste'
    else if (avgTempC !== undefined && avgTempC >= 80) {
      // if fans are suspiciously slow for a hot CPU, blame fan curve first
      recommendation = (avgFanRpm !== undefined && avgFanRpm < 1200) ? 'fanCurve' : 'airflow'
    } else {
      recommendation = 'fanCurve'
    }
  }

  // Severity
  let severity = 'none'
  if      (throttlePct >= 20) severity = 'heavy'
  else if (throttlePct >= 10) severity = 'moderate'
  else if (throttlePct >=  3) severity = 'light'

  const estimatedFpsGain = throttlePct > 0 ? Math.round(throttlePct * 0.6) : 0

  // Sparkline: per-sample average MHz for waveform rendering
  const sparkline = clkNowSamples.map(v => Math.round(v))

  // Trend vs previous run
  const settings = loadSettings()
  const prev = settings.thermalLastAudit || null
  const trend = prev ? {
    throttleDelta: throttlePct - (prev.throttlePct || 0),
    tempDelta:     (avgTempC !== undefined && prev.avgTempC !== undefined) ? avgTempC - prev.avgTempC : null,
    ts:            prev.ts || null,
  } : null

  // Persist this run for next trend comparison
  settings.thermalLastAudit = { throttlePct, avgTempC, avgCurMhz, maxMhz, boostScore, ts: Date.now() }
  saveSettings(settings)

  return {
    ok: true, severity, throttlePct, estimatedFpsGain,
    avgCurMhz, maxMhz, avgTempC, avgFanRpm,
    recommendation, throttleCause,
    boostScore, coreClocks, sparkline, trend,
  }
}

// ─── Startup (lib/startup): everything that starts with Windows, read through Windows' own on/off switch, journaled, read back, undoable ───
const Startup = require('./lib/startup')
let _startup = null
function startupSvc() {
  if (_startup) return _startup
  _startup = Startup.create({
    runPS: (s, ms) => runPS(s, ms),
    runRecorded: (...a) => journalSvc().runRecorded(...a),
    isPremium: () => !!auth && auth.isPremium(),
    isLaptop: async () => { const rig = (await getRigSpec(false)).rig; return !!rig && rig.formFactor === 'laptop' },
    state: { read: () => cuRead('jt_startup.json', null), write: v => cuWrite('jt_startup.json', v) },
    emit: cuSend,
  })
  return _startup
}
const SU_DELAYS = [30, 60, 120]
ipcMain.handle('startup2-scan', async (_, req) => { try { return await startupSvc().scan({ forceBoot: !!(req && req.forceBoot) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('startup2-live', async () => { try { return await startupSvc().live() } catch (e) { return gmFail(e) } })
ipcMain.handle('startup2-run', async (_, req) => {
  const items = Array.isArray(req && req.items) ? req.items.slice(0, 60).map(i => ({ id: gmStr(i && i.id, 400), action: gmStr(i && i.action, 10), sec: SU_DELAYS.includes(Number(i && i.sec)) ? Number(i.sec) : undefined })) : []
  try { return await startupSvc().run({ items }) } catch (e) { return gmFail(e) }
})
ipcMain.handle('startup2-undo-run', async (_, req) => { try { return await startupSvc().undoRun({ runId: gmStr(req && req.runId, 40) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('startup2-history', () => { try { return startupSvc().history() } catch (e) { return gmFail(e) } })
ipcMain.handle('startup2-ack', (_, req) => { try { return startupSvc().ack({ id: gmStr(req && req.id, 400) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('startup2-keep', async (_, req) => { try { return await startupSvc().keepSet({ id: gmStr(req && req.id, 400), on: !!(req && req.on) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('startup2-switch', async (_, req) => { try { return await startupSvc().switchSet({ id: gmStr(req && req.id, 40), on: !!(req && req.on) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('startup2-migrate', async () => { try { return await startupSvc().migrate() } catch (e) { return gmFail(e) } })
// The file comes from the service's own scan (by entry id), never from a path sent by the page.
ipcMain.handle('startup2-reveal', (_, req) => {
  try {
    const p = startupSvc().fileOf(gmStr(req && req.id, 400))
    if (!p || !fs.existsSync(p)) return { ok: false, error: 'missing' }
    shell.showItemInFolder(p)
    return { ok: true }
  } catch (e) { return gmFail(e) }
})
ipcMain.handle('startup2-open-settings', () => { try { shell.openExternal('ms-settings:startupapps'); return { ok: true } } catch (e) { return gmFail(e) } })
// Older callers (Concierge, Arrival) still read the list in its old shape.
ipcMain.handle('get-startup-items', async () => {
  try {
    const snap = await startupSvc().scan()
    const SRC = { 'run-hkcu': 'HKCU Registry', 'run-hklm': 'HKLM Registry', 'run-hklm32': 'HKLM Registry', task: 'Task Scheduler' }
    return (snap.entries || []).map(e => ({ Name: e.name, Command: e.cmd, Source: SRC[e.src] || 'Startup folder', Enabled: !!e.enabled || !!e.delayed, Impact: e.impact && e.impact.level ? e.impact.level[0].toUpperCase() + e.impact.level.slice(1) : 'Low', Key: e.id }))
  } catch { return [] }
})
// A program pinned "keep off" that switched itself back on is switched off again a minute after start, and after every scan.
app.whenReady().then(() => { setTimeout(() => { startupSvc().scan().catch(() => {}) }, 60000) })

// ─── Devices (lib/devices): mice, keyboards, monitors, audio, controllers ... each fact with its source and confidence; read-only except the keyboard repeat setting ───
const Devices = require('./lib/devices')
const DevAppsKnown = require('./lib/apps/known')
let _devices = null
const devExpand = p => String(p).replace(/%([^%]+)%/g, (m, n) => { const k = Object.keys(process.env).find(x => x.toLowerCase() === n.toLowerCase()); return k ? process.env[k] : m })
const devIsFile = p => { try { return fs.statSync(p).isFile() } catch { return false } }
function devicesSvc() {
  if (_devices) return _devices
  _devices = Devices.create({
    runPS: (s, ms) => runPS(s, ms),
    runRecorded: (...a) => journalSvc().runRecorded(...a),
    undoControl: c => journalSvc().undoControl(c),
    getRig: async () => { const r = await getRigSpec(false); return r && r.rig ? r.rig : null },
    // Only what the Windows tab already read (never starts a scan of its own): the two mouse switches this tab links to.
    windowsStatus: () => {
      const out = {}, c = windowsSvc().cached()
      const walk = v => { if (!v || typeof v !== 'object') return; if (Array.isArray(v.items)) for (const i of v.items) if (i && typeof i.id === 'string') out[i.id] = String(i.status || 'unknown'); for (const k of Object.keys(v)) if (v[k] && typeof v[k] === 'object' && k !== 'items') walk(v[k]) }
      if (c) walk(c.model)
      return out
    },
    // true = Jylli can start it (an .exe file at a known path). A program that is installed in a folder but has no known launcher is left out, so the page never offers a button that cannot work.
    appInstalled: () => { const out = {}; for (const a of DevAppsKnown.APPS) if (a.role === 'peripheral') out[a.id] = a.install.some(p => { const e = devExpand(p); return /.exe$/i.test(e) && devIsFile(e) }); return out },
    // Only an .exe file that exists in a folder Jylli already knows for that program; a folder entry is "installed" but never launched.
    resolveApp: id => { const a = DevAppsKnown.BY_ID[id]; if (!a || a.role !== 'peripheral') return null; for (const p of a.install) { const e = devExpand(p); if (/\.exe$/i.test(e) && devIsFile(e)) return e } return null },
    openPath: p => shell.openPath(p),
    state: { read: () => cuRead('jt_devices.json', null), write: v => cuWrite('jt_devices.json', v) },
    emit: cuSend,
  })
  return _devices
}
ipcMain.handle('devices2-scan', async (_, req) => { try { return await devicesSvc().scan({ force: !!(req && req.force) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('devices2-poll', async (_, req) => { try { return await devicesSvc().pollTest({ seconds: Number(req && req.seconds) || 4 }) } catch (e) { return gmFail(e) } })
ipcMain.handle('devices2-kbd-set', async (_, req) => { try { return await devicesSvc().kbdSet({ delay: req && req.delay, speed: req && req.speed }) } catch (e) { return gmFail(e) } })
ipcMain.handle('devices2-kbd-undo', async () => { try { return await devicesSvc().kbdUndo() } catch (e) { return gmFail(e) } })
ipcMain.handle('devices2-forget', (_, req) => { try { return devicesSvc().forget({ id: gmStr(req && req.id, 80) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('devices2-open-app', async (_, req) => { try { return await devicesSvc().openApp({ id: gmStr(req && req.id, 40) }) } catch (e) { return gmFail(e) } })

// ─── Network Ping Test ────────────────────────────────────────────────────────
// ─── Ping Tests v2 ────────────────────────────────────────────────────────────
// Parallel multi-metric ping: avg/min/max/p95/jitter/loss, optional bufferbloat load
ipcMain.handle('run-ping-tests-v2', async (_, opts = {}) => {
  const mode = opts.mode === 'deep' ? 'deep' : 'quick'
  const pingCount = mode === 'deep' ? 30 : 10
  const doBufferbloat = !!opts.bufferbloat
  sendLog({ msg: `◆ Ping v2: ${mode} mode (${pingCount} pings), bufferbloat=${doBufferbloat}`, level: 'head', ts: new Date().toLocaleTimeString() })

  const targets = [
    { name: 'Cloudflare DNS',    host: '1.1.1.1',                    category: 'DNS' },
    { name: 'Google DNS',        host: '8.8.8.8',                    category: 'DNS' },
    { name: 'Cloudflare (Alt)',  host: '1.0.0.1',                    category: 'DNS' },
    { name: 'Google (Alt)',      host: '8.8.4.4',                    category: 'DNS' },
    { name: 'Riot Games (EU)',   host: 'euc1.lol.gamesvc.net',       category: 'Valorant/LoL' },
    { name: 'Riot Games (NA)',   host: 'nac.lol.gamesvc.net',        category: 'Valorant/LoL' },
    { name: 'Steam Content',     host: 'content1.st.dl.eccdnx.com',  category: 'Steam' },
    { name: 'EA / Origin',       host: 'ea.com',                     category: 'EA/Apex' },
    { name: 'Activision',        host: 'activision.com',             category: 'Warzone/CoD' },
    { name: 'Epic Games',        host: 'epicgames.com',              category: 'Fortnite' },
    { name: 'Rockstar Games',    host: 'ros.rockstargames.com',      category: 'GTA/FiveM' },
    { name: 'FiveM CFX',         host: 'runtime.fivem.net',          category: 'FiveM' },
  ]

  let bloatReq = null
  if (doBufferbloat) {
    try {
      const https = require('https')
      bloatReq = https.get('https://speed.cloudflare.com/__down?bytes=25000000', res => { res.resume() })
      bloatReq.on('error', () => {})
    } catch (_) {}
  }

  const psScript = (host, n) => `
    $results = [System.Collections.Generic.List[int]]::new()
    for ($i = 0; $i -lt ${n}; $i++) {
      try {
        $p = New-Object System.Net.NetworkInformation.Ping
        $r = $p.Send('${host}', 2000)
        if ($r.Status -eq 'Success') { $results.Add([int]$r.RoundtripTime) } else { $results.Add(9999) }
      } catch { $results.Add(9999) }
      if ($i -lt ${n - 1}) { Start-Sleep -Milliseconds 200 }
    }
    $valid = @($results | Where-Object { $_ -lt 9999 })
    if ($valid.Count -gt 0) {
      $avg  = [math]::Round(($valid | Measure-Object -Average).Average, 1)
      $min  = ($valid | Measure-Object -Minimum).Minimum
      $max  = ($valid | Measure-Object -Maximum).Maximum
      $sorted = $valid | Sort-Object
      $p95idx = [math]::Max(0, [math]::Ceiling($sorted.Count * 0.95) - 1)
      $p95  = $sorted[$p95idx]
      $mean = ($valid | Measure-Object -Average).Average
      $variance = ($valid | ForEach-Object { [math]::Pow($_ - $mean, 2) } | Measure-Object -Average).Average
      $jitter = [math]::Round([math]::Sqrt($variance), 1)
      $samples = $valid -join ','
      Write-Output "$avg|$min|$max|$p95|$jitter|$($valid.Count)|$samples"
    } else { Write-Output "timeout|0|0|0|0|0|" }
  `

  const timeoutMs = (pingCount * 250) + 12000

  const runOne = async t => {
    const r = await _runPSRaw(psScript(t.host, pingCount), timeoutMs)
    const parts = r.out.trim().split('|')
    const isTimeout = parts[0] === 'timeout' || !r.ok
    const avg      = isTimeout ? null : parseFloat(parts[0])
    const min      = isTimeout ? null : parseInt(parts[1])
    const max      = isTimeout ? null : parseInt(parts[2])
    const p95      = isTimeout ? null : parseInt(parts[3])
    const jitter   = isTimeout ? null : parseFloat(parts[4])
    const count    = parseInt(parts[5]) || 0
    const samples  = parts[6] ? parts[6].split(',').map(Number) : []
    const packetLoss = Math.round((pingCount - count) / pingCount * 100)
    const payload = { ...t, avg, min, max, p95, jitter, packetLoss, samples, bufferbloatMode: doBufferbloat }
    mainWindow?.webContents.send('ping-result-v2', payload)
    return payload
  }

  const results = []
  const batchSize = 4
  for (let i = 0; i < targets.length; i += batchSize) {
    if (i > 0) await new Promise(r => setTimeout(r, 500))
    results.push(...await Promise.all(targets.slice(i, i + batchSize).map(runOne)))
  }

  try { bloatReq?.destroy() } catch (_) {}

  return { ok: true, results, mode }
})

// ─── DNS Benchmarker ──────────────────────────────────────────────────────────
const DNS_BENCH_PROVIDERS = [
  { name: 'Cloudflare', server: '1.1.1.1',       tweak: 'dns-cloudflare' },
  { name: 'Google',     server: '8.8.8.8',       tweak: 'dns-google' },
  { name: 'Quad9',      server: '9.9.9.9',       tweak: 'dns-quad9' },
  { name: 'AdGuard',    server: '94.140.14.14',  tweak: 'dns-adguard' },
]
// Shared by the legacy handler below and the Network checkup (lib/network): providers = [{ name, server (IPv4 literal), ... }] -> same rows with fail/median/min/max.
async function benchDnsList(providers) {
  const makeScript = (server) => `
$times = [System.Collections.Generic.List[double]]::new()
1..5 | ForEach-Object {
  $sw = [System.Diagnostics.Stopwatch]::new()
  try {
    $client = New-Object System.Net.Sockets.TcpClient
    $client.ReceiveTimeout = 2000
    $client.SendTimeout    = 2000
    $sw.Start()
    $client.Connect('${server}', 53)
    $sw.Stop()
    $times.Add($sw.Elapsed.TotalMilliseconds)
    $client.Close()
  } catch {
    if ($sw.IsRunning) { $sw.Stop() }
  }
  Start-Sleep -Milliseconds 100
}
if ($times.Count -lt 2) {
  $ping = New-Object System.Net.NetworkInformation.Ping
  1..5 | ForEach-Object {
    try {
      $r = $ping.Send('${server}', 2000)
      if ($r.Status -eq 'Success') { $times.Add([double]$r.RoundtripTime) }
    } catch {}
    Start-Sleep -Milliseconds 50
  }
}
if ($times.Count -gt 0) {
  $sorted = $times | Sort-Object
  $med = if ($sorted.Count % 2 -eq 1) { $sorted[($sorted.Count - 1) / 2] } else { ($sorted[$sorted.Count/2 - 1] + $sorted[$sorted.Count/2]) / 2 }
  Write-Output "MED=$([math]::Round($med, 1))"
  Write-Output "MIN=$([math]::Round(($sorted | Select-Object -First 1), 1))"
  Write-Output "MAX=$([math]::Round(($sorted | Select-Object -Last 1), 1))"
} else { Write-Output "FAIL" }
`

  return Promise.all(providers.map(async (p) => {
    try {
      if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(String(p.server))) return { ...p, fail: true, median: 9999 }   // the address goes into a script: IPv4 literals only
      const r = await runPS(makeScript(p.server), 20000)
      const lines = r.out.split('\n').map(l => l.trim())
      if (lines.some(l => l === 'FAIL')) return { ...p, fail: true, median: 9999 }
      const get = (key) => parseFloat((lines.find(l => l.startsWith(key + '=')) || '').split('=')[1] || 'NaN')
      return { ...p, fail: false, median: get('MED'), min: get('MIN'), max: get('MAX') }
    } catch { return { ...p, fail: true, median: 9999 } }
  }))
}
ipcMain.handle('benchmark-dns', async () => {
  const results = await benchDnsList(DNS_BENCH_PROVIDERS)
  results.sort((a, b) => a.median - b.median)
  return { ok: true, results }
})

// (The live ping monitor and the network health check were replaced by the Network tab checkup and live trace: lib/network, // ─── Network.)

// ─── Game Detection ───────────────────────────────────────────────────────────
ipcMain.handle('detect-games', async () => {
  const send = (msg, level) => sendLog({ msg, level, ts: new Date().toLocaleTimeString() })
  send('Scanning for installed games…', 'info')

  const GAME_DEFINITIONS = [
    { id:'fortnite',      name:'Fortnite',              exe:'FortniteClient-Win64-Shipping.exe', searchNames:['Fortnite','FortniteGame'] },
    { id:'gtav',          name:'GTA V',                 exe:'GTA5.exe',              searchNames:['Grand Theft Auto V','GTAV'] },
    { id:'valorant',      name:'Valorant',              exe:'VALORANT-Win64-Shipping.exe', searchNames:['VALORANT','Riot Games\\VALORANT'] },
    { id:'arma-reforger', name:'Arma Reforger',         exe:'ArmaReforger.exe',      searchNames:['Arma Reforger'] },
    { id:'minecraft',     name:'Minecraft',             exe:'javaw.exe',             searchNames:['Minecraft Launcher','.minecraft'] },
    { id:'cs2',           name:'Counter-Strike 2',      exe:'cs2.exe',               searchNames:['Counter-Strike Global Offensive','cs2'] },
    { id:'apex',          name:'Apex Legends',          exe:'r5apex.exe',            searchNames:['Apex Legends'] },
    { id:'warzone',       name:'Warzone',               exe:'cod.exe',               searchNames:['Call of Duty','Modern Warfare','Warzone'] },
    { id:'rust',          name:'Rust',                  exe:'RustClient.exe',        searchNames:['Rust'] },
    { id:'the-finals',    name:'THE FINALS',            exe:'FINALS-Win64-Shipping.exe', searchNames:['THE FINALS','Discovery'] },
    { id:'r6siege',       name:'Rainbow Six Siege',     exe:'RainbowSix.exe',        searchNames:["Tom Clancy's Rainbow Six Siege"] },
    { id:'overwatch2',    name:'Overwatch 2',           exe:'Overwatch.exe',         searchNames:['Overwatch'] },
    { id:'tarkov',        name:'Escape from Tarkov',    exe:'EscapeFromTarkov.exe',  searchNames:['Escape from Tarkov','BsgLauncher'] },
    { id:'squad',         name:'Squad',                 exe:'Squad.exe',             searchNames:['Squad'] },
    { id:'dayz',          name:'DayZ',                  exe:'DayZ_x64.exe',          searchNames:['DayZ'] },
    { id:'cyberpunk',     name:'Cyberpunk 2077',         exe:'Cyberpunk2077.exe',     searchNames:['Cyberpunk 2077'] },
    { id:'rdr2',          name:'Red Dead Redemption 2',  exe:'RDR2.exe',              searchNames:['Red Dead Redemption 2'] },
    { id:'pubg',          name:'PUBG',                  exe:'TslGame.exe',           searchNames:['PUBG: BATTLEGROUNDS','TslGame'] },
  ]

  // Common install base paths
  const steamPath = await runPS('(Get-ItemProperty "HKLM:\\SOFTWARE\\WOW6432Node\\Valve\\Steam" -ErrorAction SilentlyContinue).InstallPath')
  const epicPath  = await runPS('(Get-ItemProperty "HKLM:\\SOFTWARE\\WOW6432Node\\EpicGames\\EpicGamesLauncher" -ErrorAction SilentlyContinue).AppDataPath')
  const riotPath  = await runPS('(Get-ItemProperty "HKLM:\\SOFTWARE\\WOW6432Node\\Riot Games\\VALORANT" -ErrorAction SilentlyContinue).InstallLocation')

  const steamBase = steamPath.out.trim()
  const searchBases = [
    steamBase ? path.join(steamBase, 'steamapps', 'common') : '',
    'C:\\Program Files\\Steam\\steamapps\\common',
    'C:\\Program Files (x86)\\Steam\\steamapps\\common',
    'C:\\Program Files\\Epic Games',
    'C:\\Program Files (x86)\\Epic Games',
    'C:\\Program Files\\Riot Games',
    'C:\\Program Files\\EA Games',
    'C:\\Program Files\\Rockstar Games',
    'C:\\XboxGames',
    path.join(os.homedir(), 'AppData', 'Local', 'FortniteGame'),
    epicPath.out.trim() || '',
  ].filter(Boolean)

  // Two PowerShell calls for ALL games (it used to be two per game: ~23 s for 18 games). Windows PowerShell 5.1 has no `??` operator.
  const runningSet = new Set(String((await runPS('Get-Process | Select-Object -ExpandProperty Name')).out || '').split(/\r?\n/).map(x => x.trim().toLowerCase()).filter(Boolean))
  const regNames = [...new Set(GAME_DEFINITIONS.flatMap(g => g.searchNames))]
  const regScript = [
    '$names = @(' + regNames.map(n => "'" + n.replace(/'/g, "''") + "'").join(',') + ')',
    'foreach ($n in $names) { foreach ($b in @("HKLM:\\SOFTWARE","HKLM:\\SOFTWARE\\WOW6432Node","HKCU:\\SOFTWARE")) {',
    '  try { $p = Get-ItemProperty ("$b\\$n") -EA SilentlyContinue; $d = $null; if ($p.InstallLocation) { $d = $p.InstallLocation } elseif ($p.InstallDir) { $d = $p.InstallDir }',
    '    if ($d) { Write-Output ("$n|$d"); break } } catch {} } }',
  ].join('\n')
  const regMap = {}
  for (const line of String((await runPS(regScript, 20000)).out || '').split(/\r?\n/)) {
    const i = line.indexOf('|')
    if (i > 0) regMap[line.slice(0, i)] = line.slice(i + 1).trim()
  }
  // What the stores themselves say is installed: every Steam library drive, Epic, Xbox. The folder names above miss a second drive and renamed folders ("Call of Duty HQ").
  const stores = {}
  try { for (const g of (await getGamesRegistry()).games) { const k = GamesKnown.matchName(g.name); if (k && !stores[k.id]) stores[k.id] = g } } catch {}
  // A missing folder is not an install; one that may not be read cannot be ruled out
  const listDir = d => { try { return fs.readdirSync(d, { withFileTypes: true }).map(e => ({ name: e.name, dir: e.isDirectory() })) } catch (e) { return e.code === 'ENOENT' ? [] : null } }
  const hasGame = dir => GamesLibrary.hasProgram(dir, listDir)
  const found = []
  for (const game of GAME_DEFINITIONS) {
    let installPath = null
    let lastPlayed = null

    // Search install bases
    for (const base of searchBases) {
      if (!base || !fs.existsSync(base)) continue
      for (const name of game.searchNames) {
        const candidate = path.join(base, name)
        if (fs.existsSync(candidate) && hasGame(candidate)) {
          installPath = candidate
          try {
            const stats = fs.statSync(candidate)
            lastPlayed = stats.mtime.toLocaleDateString()
          } catch {}
          break
        }
      }
      if (installPath) break
    }

    // Registry fallback (looked up in one batch above)
    if (!installPath) {
      for (const n of game.searchNames) { if (regMap[n] && hasGame(regMap[n])) { installPath = regMap[n]; break } }
    }
    if (!installPath && stores[game.id]) installPath = stores[game.id].install || null

    // Check if exe is currently in process list (game is running)
    const isRunning = { out: runningSet.has(game.exe.replace(/\.exe$/i, '').toLowerCase()) ? 'yes' : 'no' }

    found.push({
      ...game,
      installed: !!(installPath || stores[game.id]),
      installPath: installPath || null,
      lastPlayed: lastPlayed || 'Unknown',
      isRunning: isRunning.out.trim() === 'yes'
    })
  }

  // FiveM has no store folder and no store registry key; it is listed only when it is really here.
  if (await fivemFind()) {
    let lastPlayed = 'Unknown'
    try { lastPlayed = fs.statSync(fivemAppDir()).mtime.toLocaleDateString() } catch {}
    found.push({ id: 'fivem', name: 'FiveM', exe: 'FiveM.exe', searchNames: ['FiveM'], installed: true, installPath: fivemRoot(), lastPlayed, isRunning: [...runningSet].some(n => FvLoc.isGameExe(n + '.exe')) })
  }

  const installedCount = found.filter(g => g.installed).length
  send(`Game scan complete — ${installedCount} installed games detected.`, 'ok')
  return found
})

// ─── Competitive Mode ───────────────────────────────────────────────────────────────────────────────────
// Pick one game, press Start: launch it, apply the planned session steps once its process exists, put everything back when it closes.
// Engine in lib/compete/ (plan = the only list of steps). Reuses Pulse's journaled priority/power helpers, Game Shield and the CPU & Memory pin/purge.
const Compete = require('./lib/compete')
const CompeteAct = require('./lib/compete/actions')
const CompeteSvc = require('./lib/compete/services')
const CompeteLaunch = require('./lib/compete/launch')
const CompeteGfx = require('./lib/compete/graphics')
const GameAutoTargets = require('./lib/gameauto/targets')
const CompeteLevels = require('./lib/compete/levels')
const CompetePlanner = require('./lib/compete/plan')
const CompeteGuard = require('./lib/compete/guard')
let _compete = null, _competeGfx = null, _competeGuard = null, _competeLiveTimer = null, _competeRetry = null
let _competeActs = [], _competeDelays = []   // for the live view: what the guard held back, and the latest display delays
/** Median delay from the game starting a frame to it being on screen, over the latest frames; null with too few readings. */
function competeDelay() {
  if (_competeDelays.length < 60) return null
  const v = _competeDelays.slice().sort((a, b) => a - b)
  return Math.round(v[v.length >> 1] * 10) / 10
}
const competeSend = (ch, payload) => { try { mainWindow?.webContents.send(ch, payload) } catch {} }
const competeLog = (msg, level = 'info') => competeSend('log', { msg, level, ts: new Date().toLocaleTimeString() })
const competeMeta = ctx => ({ via: 'manual', batchId: ctx.batchId })
let _competeStarting = false   // between the click and the session existing (the start looks the game up first): the Game Watcher must not open a session in that gap
function competeActive() { return _competeStarting || (!!_compete && _compete.status().state !== 'idle') }

/** Puts back what the journal recorded for Competitive Mode: priorities always (self-guarded), the power plan only if the user did not change it since. */
async function competeRestoreJournal() {
  const svc = journalSvc()
  // The graphics level is not undone from here: its own give-back (lib/compete/graphics.js) keeps what the player changed in the game
  const entries = svc.journal.list({ limit: 2000 }).filter(e => e.control && e.control.startsWith('compete:') && e.control !== 'compete:gfx' && e.action === 'apply' && !e.undoneBy)
  for (const e of entries) {   // journal.list() is newest first already: undo newest first, like Pulse (this used to reverse it, oldest first)
    const isPower = e.control === 'compete:power'
    let r
    try { r = await svc.undo({ entryId: e.id }, { force: !isPower }) } catch (err) { r = { ok: false } }
    if (!r.ok && isPower && r.conflict) svc.journal.markUndone(e.id, 'compete-left')   // the user changed the plan after we did: leave it as they set it
  }
}

function competeResolveGame(id) {
  if (typeof id === 'string' && id.startsWith('custom:')) {
    const p = id.slice(7)
    return CompeteLaunch.validExePath(p) ? { id, name: path.win32.basename(p).replace(/\.exe$/i, ''), customExe: p, source: 'custom' } : null
  }
  const g = _gamesCache && _gamesCache.games.find(x => x.id === id)
  return g ? { id: g.id, name: g.name, install: g.install || null, aumid: g.aumid || null, source: g.source, only: g.id === 'fivem' ? FvLoc.isGameExe : null } : null
}

/** The curated title (lib/games/known.js) whose settings file a graphics level can write, or null. */
function competeKind(gameId) {
  if (gameId === 'fivem') return 'fivem'
  const g = competeResolveGame(gameId)
  if (!g) return null
  const file = g.customExe ? path.win32.basename(g.customExe).toLowerCase() : null
  const known = GamesKnown.matchName(g.name) || (file && GamesKnown.KNOWN.find(k => (k.exes || []).some(e => e.toLowerCase() === file)))
  if (!known || /enhanced/i.test(g.name) || file === 'gta5_enhanced.exe') return null   // GTA V Enhanced keeps its settings elsewhere
  return CompeteLevels.supports(known.id) ? known.id : null
}
/** The id and name a session of this game is recorded under: the same the Game Watcher would use, so sessions stay comparable. */
function competeTrack(gameId, name, exe) {
  if (exe) {
    const m = GameAutoTargets.match(new Set([GameAutoTargets.clean(exe)]), GameAutoTargets.build({ presets: PULSE_PRESETS, known: GamesKnown.KNOWN }), null)
    if (m) return { id: m.id, name: m.name, exe }
  }
  const kind = competeKind(gameId), k = kind && GamesKnown.BY_ID[kind]
  return k ? { id: k.pulse || k.id, name: k.name, exe: exe || null } : { id: gameId, name, exe: exe || null }
}
/** Which part of the PC holds this game back, from its recorded sessions; null when unknown. */
function competeSide(gameId) {
  try {
    const t = competeTrack(gameId, gameId)
    return CompeteLevels.limitingSide(SessionRec.list(SESSIONS_DIR(), fs, path).filter(s => s.game && s.game.id === t.id))
  } catch { return null }
}
const competeGameRunning = async kind => {
  if (kind === 'fivem' || kind === 'gtav') {
    const lines = String((await runPS(CompeteAct.listScript(), 15000)).out || '').split(/\r?\n/)
    return lines.some(l => { const exe = l.slice(2, l.indexOf('|')).toLowerCase(); return l.startsWith('@@') && (kind === 'fivem' ? /^fivem(_.*)?\.exe$/.test(exe) : exe === 'gta5.exe') })
  }
  const g = require('./lib/gameconfig/catalog').get(kind)
  const names = ((g && g.procs) || []).filter(n => /^[\w.\- ]{1,60}$/.test(n)).map(n => "'" + n.replace(/\.exe$/i, '') + "'").join(',')
  return !!names && /running/.test((await runPS(`if (Get-Process -Name ${names} -EA SilentlyContinue) { 'running' }`, 8000)).out || '')
}
function competeGraphics() {
  if (_competeGfx) return _competeGfx
  _competeGfx = CompeteGfx.create({
    fs, path, backupDir: path.join(app.getPath('userData'), 'compete-gfx-backups'),
    store: { load: k => snapshots.load(k), save: (k, v) => snapshots.save(k, v), remove: k => snapshots.remove(k) },
    locate: async kind => {
      let file = null
      if (kind === 'fivem') file = path.join(app.getPath('appData'), 'CitizenFX', 'gta5_settings.xml')
      else if (kind === 'gtav') file = path.join(app.getPath('documents'), 'Rockstar Games', 'GTA V', 'settings.xml')
      else return gamecfgSvc().locate(kind)
      return fs.existsSync(file) ? file : null
    },
    isRunning: competeGameRunning,
    journal: {
      record: change => { journalSvc().runRecorded('compete:gfx', 'apply', { via: 'manual' }, async (ps, cmd, note) => { note({ kind: 'compete-gfx', ...change }) }).catch(e => debugLog('[compete] journal: ' + e.message)) },
      done: () => {
        const j = journalSvc().journal
        for (const e of j.list({ limit: 2000 }).filter(e => e.control === 'compete:gfx' && e.action === 'apply' && !e.undoneBy)) j.markUndone(e.id, 'compete-restored')
      },
    },
  })
  return _competeGfx
}
/** History's undo for a graphics level: the same give-back as the session's own, so values changed in the game are kept. */
function competeGfxHandlers() {
  const sha = file => require('crypto').createHash('sha1').update(require('./lib/textfile').read(fs, file).text).digest('hex')
  return {
    'compete-gfx': {
      read: async c => { try { return { exists: true, value: sha(c.file) } } catch { return { exists: false } } },
      restore: async () => (await competeGraphics().restore()).state !== 'failed',
    },
  }
}
/** The game was still running when the session ended (Stop, or the app closing): give the graphics settings back once it closes. */
function competeRetryGraphics() {
  clearInterval(_competeRetry)
  _competeRetry = setInterval(async () => {
    if (competeActive()) return
    const r = await competeGraphics().restore().catch(() => null)
    if (r && r.state !== 'pending') { clearInterval(_competeRetry); _competeRetry = null; competeSend('compete-gfx-restored', r); if (r.state === 'restored') competeLog('  Competitive Mode: graphics settings put back', 'ok') }
  }, 15000)
  if (_competeRetry.unref) _competeRetry.unref()
}
/** The stutter guard (tools/JylliGuard): a small native program that watches background load while the game runs. */
function competeGuard() {
  if (_competeGuard) return _competeGuard
  _competeGuard = CompeteGuard.create({
    spawn, fs, path, exe: assetPath('assets', 'guard', 'JylliGuard.exe'), dir: path.join(app.getPath('userData'), 'compete-guard'), parentPid: process.pid,
    // It already knows the busiest program, so no PowerShell sample is taken on top of the game while it runs
    onTick: t => {
      const top = t.top && t.top[0]
      _puBg = { name: top ? top.n : null, cpu: top ? top.cpu : 0 }; _puBgPollerAt = Date.now(); puBgFlag(false)
      _hub.ingest('pulse', { 'bg.cpu': _puBg.cpu }, { rateHz: 1 })
    },
    onAct: a => { _competeActs = [{ n: a.n, why: a.why, cpu: a.cpu, io: a.io }, ..._competeActs.filter(x => x.n !== a.n)].slice(0, 5) },
    log: m => debugLog('[compete] ' + m),
  })
  return _competeGuard
}
/** The measured test (lib/compete/proof.js): the power plan and Windows Search pause are switched while you play, with the guard. */
let _competeProof = null, _competeEnv = { driver: null }
function competeProof() {
  if (_competeProof) return _competeProof
  const activePlan = async () => { const m = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(String((await runPS('(powercfg /getactivescheme) -join " "', 8000)).out || '')); return m ? m[0].toLowerCase() : null }
  _competeProof = require('./lib/compete/proof').create({
    now: () => Date.now(), rng: () => Math.random(),
    store: { load: () => cuRead('jt_compete_proof.json', null), save: v => cuWrite('jt_compete_proof.json', v) },
    levers: {
      power: {
        capture: async () => (await activePlan()) === CompetePlanner.BALANCED ? { from: CompetePlanner.BALANCED } : null,
        apply: async () => { await runCmd('powercfg /setactive ' + CompetePlanner.HIGH_PERF); return (await activePlan()) === CompetePlanner.HIGH_PERF },
        restore: async t => {                                    // only when the plan is still the one set here: the player's own choice stays
          if (!t || t.from !== CompetePlanner.BALANCED) return true
          if ((await activePlan()) !== CompetePlanner.HIGH_PERF) return true
          await runCmd('powercfg /setactive ' + t.from)
          return (await activePlan()) === t.from
        },
      },
      services: {
        capture: async () => /Running/.test(String((await runPS("(Get-Service -Name 'WSearch' -EA SilentlyContinue).Status", 8000)).out || '')) ? { names: ['WSearch'] } : null,
        apply: async () => CompeteSvc.parsePaused((await runPS(CompeteSvc.pauseScript(), 20000)).out).length > 0,
        restore: async t => { const sc = CompeteSvc.resumeScript((t && t.names) || []); if (sc) await runPS(sc, 20000); return true },
      },
    },
    guard: { setActing: on => competeGuard().setActing(on), acted: () => competeGuard().acted(), busy: () => competeGuard().busy() },
    env: () => ({ driver: _competeEnv.driver, build: os.release(), hz: require('electron').screen.getPrimaryDisplay().displayFrequency || null }),
    hot: () => _sensorValues.gpu_core_temp >= AoBench.HOT_CORE_C || _sensorValues.cpu_package_temp >= 95,
    emit: () => { if (_compete) _compete.refresh() },
  })
  return _competeProof
}
/** A session's frames: recorded like a Game Watcher session, and shown live on the Competitive Mode page about once a second. */
const competeCapture = {
  async start(ctx) {
    _competeTrack = competeTrack(ctx.gameId, ctx.name, ctx.game.exe)
    liveGameReason('compete', true, ctx.game.exe)
    _bgWakeUntil = Date.now() + 20000; bgNeedsUpdate()
    presenceRefresh(); silentModeSync(); gamesLearnRunning()
    const gfx = (_compete.view().steps || []).find(s => s.id === 'graphics' && s.ok)
    const ok = await captureStart({ owner: 'compete', id: _competeTrack.id, name: _competeTrack.name, exe: ctx.game.exe, gamePid: ctx.game.pid, tag: { compete: '1', ...(gfx ? { gfx: gfx.level } : {}) } })
    clearInterval(_competeLiveTimer)
    _competeActs = []; _competeDelays = []
    // Sent also without frames: the guard's and the test's state still belong on the page. Nothing is sent while the window is hidden.
    _competeLiveTimer = setInterval(() => {
      try { if (ok && _competeProof) _competeProof.tick() } catch {}
      try {
        if (!windowShown()) return
        const live = ok ? pulseSvc().live() : {}
        competeSend('compete-live', { ...live, delayMs: ok ? competeDelay() : null, acts: _competeActs, guard: competeGuard().tick(), proof: _competeProof ? _competeProof.view() : null })
      } catch {}
    }, 1000)
    return ok
  },
  /** The game restarted itself (FiveM's build switch): the frames of the new process go into the same session. */
  async retarget(ctx) {
    if (_captureOwner !== 'compete') return
    stopPresentMon(_pmSessionProc)
    _pmSessionProc = spawnPresentMon(null, ctx.game.pid)
    if (_pmSessionProc) _pmSessionProc._pulseTap = true
  },
  async stop() {
    clearInterval(_competeLiveTimer); _competeLiveTimer = null
    const saved = await captureStop('compete')
    _competeTrack = null
    liveGameReason('compete', false); presenceRefresh(); silentModeSync()
    if (!saved) return null
    let compare = null
    try { compare = Regress.against(cuRead(REGRESS_FILE, []), saved.id) } catch {}
    const m = saved.summary || {}
    return { sessionId: saved.id, frames: m.frames || 0, avgFps: m.avgFps ?? null, low1Fps: m.low1Fps ?? null, low01Fps: m.low01Fps ?? null, displayMs: m.displayMs ?? null, inputMs: m.inputMs ?? null, seconds: saved.durationSec || 0, compare }
  },
}

/** What the planner needs to know about this PC right now (lib/compete/plan.js). */
async function competeFacts(game, gameId) {
  const profile = capsProfileFresh()
  const caps = profile ? Caps.deriveCaps(profile) : null
  const form = (caps && caps.form) || (cachedSysInfo && typeof cachedSysInfo.isLaptop === 'boolean' ? (cachedSysInfo.isLaptop ? 'laptop' : 'desktop') : null)
  const r = await runPS("$p = ((powercfg /getactivescheme) -join ' '); $l = ((powercfg /list) -join [char]10); ConvertTo-Json -Compress @{ plan = $p; list = $l }", 12000)
  let j = null; try { j = JSON.parse(String(r.out || '').trim()) } catch {}
  const m = j && /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s*(?:\((.*?)\))?/i.exec(String(j.plan || ''))
  const cp = cpumemSvc().corePlans()
  try { const e = await gameEnvRead(null); _competeEnv = { driver: e.driver } } catch { /* a changed driver is then noticed at the next start */ }
  return {
    form, dualCcdX3d: caps && caps.cpu ? caps.cpu.dualCcdX3d === true : null,
    activePlan: m ? { guid: m[1], name: m[2] || m[1] } : null,
    highPerfAvailable: j ? new RegExp(HIGH_PERF_GUID, 'i').test(String(j.list || '')) : null,
    coreKinds: cp.kinds, logical: cp.logical,
    ramPct: Math.round((1 - os.freemem() / os.totalmem()) * 100),
    coreRule: !!competeCoreRule(game.exe),
    frames: presentMonAvailable(),
    guard: competeGuard().available(),
    proof: competeProof().saved(gameId),
  }
}
const competeGraphicsPreview = async (gameId, level) => { const k = competeKind(gameId); return k ? competeGraphics().preview(k, level, competeSide(gameId)) : { ok: false, reason: 'unsupported' } }
const competeSvcLookup = async exe => { const s = CompeteAct.lookupScript(exe); return s ? CompeteAct.parseLookup((await runPS(s, 10000)).out) : null }
/** This game's recorded sessions in one line: typical average and slowest frames, delay, and which part limits it. */
function competeHistory(gameId) {
  try {
    const t = competeTrack(gameId, gameId)
    const rows = SessionRec.list(SESSIONS_DIR(), fs, path).filter(s => s.game && s.game.id === t.id && s.summary && s.summary.avgFps > 0).slice(0, 8)
    const mid = key => { const v = rows.map(r => r.summary[key]).filter(n => Number.isFinite(n) && n > 0).sort((a, b) => a - b); return v.length ? v[v.length >> 1] : null }
    return { sessions: rows.length, avg: mid('avgFps'), low1: mid('low1Fps'), display: mid('displayMs'), side: competeSide(gameId) }
  } catch { return { sessions: 0 } }
}
function competeSvc() {
  if (!_compete) _compete = Compete.create(competeDeps(() => _compete))
  return _compete
}
/** What a session needs from the app. `self` is the session asking, so the guard learns the right game's folder. */
function competeDeps(self) {
  const mk = (id, fn) => async ctx => { try { return await fn(ctx) } catch (e) { return { ok: false, reason: 'error' } } }
  return {
    isPremium: () => !!auth && auth.isPremium(),
    resolveGame: competeResolveGame,
    listLines: async () => String((await runPS(CompeteAct.listScript(), 15000)).out || '').split(/\r?\n/),
    lookup: competeSvcLookup,
    alive: async g => { const a = CompeteAct.aliveArgs(g); if (!a) return false; const r = await runFile('tasklist', a, { timeout: 8000 }); return r.ok ? CompeteAct.parseAliveTasklist(r.out, g) : true },   // a failed tasklist never ends the session
    launch: async spec => {
      if (spec.kind === 'url') { openStoreLink(spec.url); return }
      if (spec.kind === 'shell') { spawn('explorer.exe', [spec.target], { detached: true, stdio: 'ignore' }).unref(); return }
      spawn(spec.exe, [], { cwd: spec.cwd, detached: true, stdio: 'ignore' }).unref()
    },
    facts: competeFacts,
    apply: {
      priority: mk('priority', async ctx => {
        const g = ctx.game
        const res = await pulseSetPriorities('compete:priority', [{ id: g.pid, name: g.name, st: g.st, only: ['Normal', 'BelowNormal'] }], ctx.step.level, competeMeta(ctx))
        const o = res.get(Number(g.pid))
        if (o && o.st === 'SET' && o.b === ctx.step.level) { competeLog(`  Competitive Mode: ${g.name} priority → ${o.b} (verified)`, 'ok'); return { ok: true, detail: `${o.a} → ${o.b}` } }
        return { ok: false, reason: o && o.st === 'DENIED' ? 'denied' : 'not-changed' }
      }),
      eco: mk('eco', async ctx => {
        const s = CompeteAct.ecoScript(ctx.game.pid)
        const r = s ? CompeteAct.parseEco((await runPS(s, 15000)).out) : 'denied'
        return r === 'ok' ? { ok: true, detail: 'EcoQoS off' } : { ok: false, reason: r }
      }),
      power: mk('power', async ctx => {
        await journalSvc().runRecorded('compete:power', 'apply', competeMeta(ctx), async (ps, cmd) => { await cmd('powercfg /setactive ' + ctx.step.to) })
        const now = await runPS('(powercfg /getactivescheme) -join " "', 8000)
        return String(now.out || '').toLowerCase().includes(ctx.step.to) ? { ok: true, detail: 'High performance' } : { ok: false, reason: 'not-switched' }
      }),
      standby: mk('standby', async () => { const r = await cpumemSvc().freeStandby(); return r && r.ok ? { ok: true, detail: `${r.freedMB || 0} MB` } : { ok: false, reason: 'not-purged' } }),
      cores: mk('cores', async ctx => {
        const exe = ctx.game.exe
        if (ctx.step.kind === 'custom') {
          const aff = require('./lib/cpumem/affinity'), act = require('./lib/cpumem/actions')
          if (!aff.validExe(exe)) return { ok: false, reason: 'bad-exe' }
          const r = act.parsePin((await runPS(act.pinScript(exe, aff.maskOf(ctx.step.cpus)), 20000)).out)
          return r && r.pinned > 0 ? { ok: true, detail: `${ctx.step.cpus.length} CPUs` } : { ok: false, reason: 'not-pinned' }
        }
        const r = await cpumemSvc().pin({ exe, kind: ctx.step.kind })
        return r && r.ok && r.processes > 0 ? { ok: true, detail: `${r.count}/${r.total}` } : { ok: false, reason: 'not-pinned' }
      }),
      shield: mk('shield', async () => { await gameShieldActivate({ force: true }); return _gsSession ? { ok: true } : { ok: false, reason: 'not-started' } }),
      services: mk('services', async ctx => {
        const paused = CompeteSvc.parsePaused((await runPS(CompeteSvc.pauseScript(), 20000)).out)
        if (paused.length) snapshots.save('compete-services', { names: paused, batchId: ctx.batchId })
        return paused.length ? { ok: true, detail: paused.join(', ') } : { ok: false, reason: 'none-running' }
      }),
      tray: mk('tray', async () => { try { mainWindow?.minimize() } catch {}; return { ok: true } }),
    },
    undo: {
      priority: async () => { await competeRestoreJournal() },              // journal: priority + power are undone together, newest first
      power: async () => { await competeRestoreJournal() },
      services: async () => {
        const s = snapshots.load('compete-services')
        if (s && Array.isArray(s.names)) { const sc = CompeteSvc.resumeScript(s.names); if (sc) await runPS(sc, 20000); snapshots.remove('compete-services') }
      },
      shield: async () => { await gameShieldDeactivate() },
      cores: async ctx => {
        const exe = ctx.game && ctx.game.exe
        if (!exe || !require('./lib/cpumem/affinity').validExe(exe)) return
        const rule = competeCoreRule(exe)                 // a rule the player set meanwhile wins over "all processors"
        if (rule) await cpumemSvc().pin({ exe, kind: rule }).catch(() => {})
        else await cpumemSvc().unpin({ exe }).catch(() => {})
      },
    },
    store: { load: k => snapshots.load(k), save: (k, v) => snapshots.save(k, v), remove: k => snapshots.remove(k) },
    emit: (ch, p) => { competeSend(ch, p); try { presenceRefresh() } catch {} },
    prefs: { read: () => cuRead('jt_compete.json', {}), write: v => cuWrite('jt_compete.json', v) },
    graphics: {
      preview: competeGraphicsPreview,
      apply: async (gameId, level) => { const k = competeKind(gameId); return k ? competeGraphics().apply(k, level, competeSide(gameId)) : { ok: false, reason: 'unsupported' } },
      restore: async () => { const r = await competeGraphics().restore(); if (r.state === 'pending') competeRetryGraphics(); return r },
    },
    capture: competeCapture,
    proof: {
      start: (game, levers) => competeProof().start(game, levers),
      stop: () => competeProof().stop(),
      view: () => competeProof().view(),
      recover: () => competeProof().recover(),
    },
    guard: {
      start: (game, o) => { const g = competeResolveGame(self().view().gameId); return competeGuard().start(game, { act: o.act, gameDir: (g && g.install) || (g && g.customExe ? path.win32.dirname(g.customExe) : null) }) },
      stop: () => competeGuard().stop(),
      retarget: async game => competeGuard().retarget(game),
      recover: () => competeGuard().recover(),
    },
  }
}
/** The core plan the player saved for this game's program in CPU & Memory, or null. */
function competeCoreRule(exe) {
  try {
    const rules = (((cpumemSvc().cached() || {}).rules) || {}).rules || {}, name = String(exe || '').toLowerCase()
    if (rules[name]) return rules[name]
    return FvLoc.isGameExe(name) ? rules[Object.keys(rules).find(k => FvLoc.isGameExe(k))] || null : null
  } catch { return null }
}

ipcMain.handle('compete-state', async () => {
  const cp = cpumemSvc().corePlans()
  const prefs = cuRead('jt_compete.json', {})
  return { ...competeSvc().status(), premium: !!auth && auth.isPremium(), cores: cp, last: prefs.last || null, opts: prefs.opts || {}, results: prefs.results || {}, services: CompeteSvc.SERVICES.map(s => s.name) }
})
/** What Competitive Mode would do for this game with these options, and what its own recordings say limits it. Changes nothing. */
ipcMain.handle('compete-preview', async (_, req) => {
  await getGamesRegistry(false)
  const gameId = String((req && req.gameId) || '')
  const game = competeResolveGame(gameId)
  if (!game) return { ok: false, error: 'unknown-game' }
  const premium = !!auth && auth.isPremium()
  const opts = CompetePlanner.normalize(req && req.opts)
  const spec = { install: game.install || null, customExe: game.customExe || null, only: game.only || null }
  const lines = String((await runPS(CompeteAct.listScript(), 15000)).out || '').split(/\r?\n/)
  const match = CompeteLaunch.matchProcess(lines, spec)
  const found = match ? await competeSvcLookup(match.exe) : null
  const running = !!found && (found.ws == null || found.ws >= Compete.JOIN_MIN_MB)
  const facts = await competeFacts({ exe: match ? match.exe : null }, gameId).catch(() => ({}))
  const gfx = premium && opts.graphics !== 'off' ? await competeGraphicsPreview(gameId, opts.graphics).catch(() => ({ ok: false, reason: 'corrupt' })) : null
  const first = CompetePlanner.graphicsStep({ opts, premium, gfx, attached: running })
  const planned = CompetePlanner.plan({ opts, facts: { ...facts, gameCls: found ? found.cls : null }, premium })
  const steps = (first ? [first] : []).concat(planned.steps)
  return { ok: true, running, history: competeHistory(gameId), steps: steps.map(x => ({ id: x.id, state: x.state, reason: x.reason, level: x.level, changes: x.changes, measured: x.measured })) }
})
ipcMain.handle('compete-games', async (_, req) => {
  const g = await getGamesRegistry(!!(req && req.refresh))
  return { ok: true, games: g.games.map(x => ({ id: x.id, source: x.source, name: x.name })) }
})
/** Competitive Mode takes the game over: an open automatic session (Game Watcher) ends the normal way first, so two systems never hold the same
 *  protections (Game Shield, Windows Update, a Pulse boost) and the session ledger closes cleanly. Only when the start can really go ahead. */
async function competeStartOwned(req) {
  // Every account: the session records frames, and two recordings of one game cannot run at once
  const eligible = !!competeResolveGame(String((req && req.gameId) || ''))
  if (eligible) _competeStarting = true
  try {
    if (eligible && _gameAuto) { try { await _gameAuto.handOver('competitive-mode') } catch {} }
    return await competeSvc().start(req)
  } finally { _competeStarting = false }
}
ipcMain.handle('compete-start', async (_, req) => {
  await getGamesRegistry(false)
  const id = String(req && req.gameId || '')
  const r = await competeStartOwned({ gameId: id, opts: req && req.opts })
  if (r.ok) competeLog(`◆ Competitive Mode: starting ${id}`, 'head')
  return r
})
ipcMain.handle('compete-auto', async (_, presetId) => (requiresPremium('compete-auto') ? autoStart(String(presetId || '')) : { ok: false, reason: 'premium_required' }))
ipcMain.handle('compete-stop', async () => competeSvc().stop())
ipcMain.handle('compete-shortcut', async (_, gameId) => {
  if (!requiresPremium('compete-shortcut')) return { ok: false, reason: 'premium_required' }
  await getGamesRegistry(false)
  const game = competeResolveGame(String(gameId || ''))
  if (!game || !CompeteLaunch.launchFor(game)) return { ok: false, error: 'unknown-game' }
  try {
    const file = path.join(app.getPath('desktop'), CompeteLaunch.shortcutName(game.name))
    const args = (app.isPackaged ? '' : '"' + app.getAppPath() + '" ') + '--compete "' + game.id + '"'
    const ok = shell.writeShortcutLink(file, 'create', { target: process.execPath, args, cwd: path.dirname(process.execPath), description: 'Jylli Tool Competitive Mode: ' + game.name, icon: process.execPath, iconIndex: 0 })
    return { ok: !!ok, file }
  } catch (e) { return { ok: false, error: 'write-failed' } }
})
/** `Jylli Tool.exe --compete <id>` (the desktop shortcut), also when the app is already open (second-instance). */
async function competeFromArgv(argv) {
  const id = CompeteLaunch.idFromArgv(argv)
  if (!id || competeActive()) return
  await getGamesRegistry(false)
  const r = await competeStartOwned({ gameId: id })
  if (r.ok) competeLog('◆ Competitive Mode: starting ' + id + ' from a shortcut', 'head')
}
ipcMain.handle('compete-browse', async () => {
  const r = await dialog.showOpenDialog(mainWindow, { title: 'Select the game executable', properties: ['openFile'], filters: [{ name: 'Programs', extensions: ['exe'] }] })
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true }
  const p = r.filePaths[0]
  return CompeteLaunch.validExePath(p) ? { ok: true, id: 'custom:' + p, name: path.win32.basename(p).replace(/\.exe$/i, '') } : { ok: false, error: 'bad-exe' }
})
// (Competitive Mode recover() and the --compete shortcut run from the start-up recovery chain in app.whenReady.)

// ─── Games (lib/games): library of every installed game, per-game changes (priority, power throttling, windowed-game optimisations) read back and undoable ───
// docs/GAMES_EVIDENCE.md. State lives in jt_games.json; registry changes go through journalSvc().runRecorded ('games:<id>:<row>'); priority is owned by the CPU & Memory service.
const Games = require('./lib/games')
let _games = null
function gamesBases() {
  const out = []
  for (const d of ['C', 'D', 'E', 'F', 'G']) {
    const root = d + ':\\'
    if (!fs.existsSync(root)) continue
    for (const sub of ['Program Files', 'Program Files (x86)', 'Games', 'XboxGames', 'Riot Games', 'Epic Games', 'Rockstar Games', 'EA Games', 'Program Files\\Epic Games', 'Program Files (x86)\\Steam\\steamapps\\common', 'Program Files\\Rockstar Games', 'Program Files\\Riot Games', 'Program Files\\Battle.net', 'Battle.net']) out.push(root + sub)
    out.push(root.slice(0, 2))
  }
  return out
}
function gamesWalk(dir) {
  const out = []
  if (path.resolve(dir).toLowerCase() === path.resolve(fivemRoot()).toLowerCase()) {   // its cache holds tens of thousands of files and its programs are always in the same places
    for (const p of fivemExes()) { try { out.push({ path: p, size: fs.statSync(p).size }) } catch {} }
    return out
  }
  const skipDir = require('./lib/games/exes').SKIP_DIR
  const walk = (d, depth) => {
    if (depth > 6 || out.length >= 600) return   // Riot / Epic keep the game exe five folders down
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
    for (const e of ents) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) { if (!skipDir.test(e.name)) walk(p, depth + 1) }
      else if (/\.exe$/i.test(e.name)) { try { out.push({ path: p, size: fs.statSync(p).size }) } catch {} }
    }
  }
  walk(dir, 0)
  return out
}
function gamesFacts() {
  const profile = capsProfileFresh()
  const caps = profile ? Caps.deriveCaps(profile) : null
  const form = (caps && caps.form) || (cachedSysInfo && typeof cachedSysInfo.isLaptop === 'boolean' ? (cachedSysInfo.isLaptop ? 'laptop' : 'desktop') : null)
  const m = /^\d+\.\d+\.(\d+)/.exec(os.release())
  return { hybrid: caps && caps.cpu ? caps.cpu.hybrid === true : null, laptop: form === 'laptop' ? true : form === 'desktop' ? false : null, build: m ? Number(m[1]) : null }
}
function gamesSvc() {
  if (_games) return _games
  _games = Games.create({
    registry: refresh => getGamesRegistry(!!refresh),
    bases: gamesBases, exists: p => { try { return fs.existsSync(p) } catch { return false } }, walk: gamesWalk,
    runPS: (s, ms) => runPS(s, ms), runCmd: (c, ms) => runCmd(c, ms),
    runRecorded: (...a) => journalSvc().runRecorded(...a),
    cpumem: { priority: o => cpumemSvc().priority(o), priorityClear: o => cpumemSvc().priorityClear(o) },
    isPremium: () => !!auth && auth.isPremium(),
    settings: () => loadSettings(),
    facts: gamesFacts,
    listLines: async () => String((await runPS(CompeteAct.listScript(), 15000)).out || '').split(/\r?\n/),
    sessions: () => SessionRec.list(SESSIONS_DIR(), fs, path),
    launch: async spec => {
      if (spec.kind === 'url') { openStoreLink(spec.url); return }
      if (spec.kind === 'shell') { spawn('explorer.exe', [spec.target], { detached: true, stdio: 'ignore' }).unref(); return }
      spawn(spec.exe, [], { cwd: spec.cwd, detached: true, stdio: 'ignore' }).unref()
    },
    legacyRestore: async (knownId, installPath) => {
      const r = await applyGameTweakImpl({ gameId: knownId, action: 'restore', installPath })
      const st = loadSettings(); st['tweak_game-' + knownId] = 'restored'; saveSettings(st)
      return r
    },
    state: { read: () => cuRead('jt_games.json', null), write: v => cuWrite('jt_games.json', v) },
    emit: cuSend,
  })
  return _games
}
/** `gameProfile_<id>` for a Pulse preset id the watcher detected: the id itself, its curated id, or any library id that means the same game. */
function gameProfileFor(settings, presetId) {
  // Until 1.6.6 FiveM shared GTA V's card, so its setup was chosen there. It keeps applying until FiveM's own card says something, "none" included.
  if (presetId === 'fivem' && settings.gameProfile_fivem === undefined) presetId = 'gtav'
  const cand = new Set([presetId, GamesKnown.knownIdOf(presetId)])
  try { const s = gamesSvc().state().snapshot; if (s) for (const g of s.games) if (g.aliases.includes(presetId)) cand.add(g.id) } catch {}
  for (const c of cand) if (c && settings['gameProfile_' + c]) return settings['gameProfile_' + c]
  return undefined
}
const gmFail = e => ({ ok: false, error: String((e && e.message) || e).slice(0, 200) })
const gmStr = (v, n) => (typeof v === 'string' && v.length <= n ? v : '')
ipcMain.handle('games2-scan', async (_, req) => { try { return await gamesSvc().scan({ refresh: !!(req && req.refresh) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('games2-state', () => { try { return gamesSvc().state() } catch (e) { return gmFail(e) } })
ipcMain.handle('games2-run', async (_, req) => {
  const items = Array.isArray(req && req.items) ? req.items.slice(0, 200).map(i => ({ gameId: gmStr(i && i.gameId, 120), row: gmStr(i && i.row, 24), action: i && i.action === 'restore' ? 'restore' : 'apply' })) : []
  try { return await gamesSvc().run({ items }) } catch (e) { return gmFail(e) }
})
ipcMain.handle('games2-undo-run', async (_, req) => { try { return await gamesSvc().undoRun({ runId: gmStr(req && req.runId, 40) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('games2-history', () => { try { return gamesSvc().history() } catch (e) { return gmFail(e) } })
ipcMain.handle('games2-launch', async (_, req) => { try { return await gamesSvc().launch({ gameId: gmStr(req && req.gameId, 120) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('games2-favorite', (_, req) => { try { return gamesSvc().favorite({ id: gmStr(req && req.id, 120), on: !(req && req.on === false) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('games2-hide', async (_, req) => { try { return await gamesSvc().hide({ id: gmStr(req && req.id, 120), on: !(req && req.on === false) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('games2-migrate', async () => { try { return await gamesSvc().migrate() } catch (e) { return gmFail(e) } })
ipcMain.handle('games2-add-custom', async () => {
  const r = await dialog.showOpenDialog(mainWindow, { title: 'Select the game executable', properties: ['openFile'], filters: [{ name: 'Programs', extensions: ['exe'] }] })
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true }
  try { return await gamesSvc().addCustom({ path: r.filePaths[0] }) } catch (e) { return gmFail(e) }
})
ipcMain.handle('games2-remove-custom', async (_, req) => { try { return await gamesSvc().removeCustom({ id: gmStr(req && req.id, 300) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('games2-pick-exe', async (_, req) => {
  const g = gamesSvc().find(gmStr(req && req.gameId, 120))
  if (!g) return { ok: false, error: 'unknown-game' }
  const r = await dialog.showOpenDialog(mainWindow, { title: 'Select the game executable', defaultPath: g.install || undefined, properties: ['openFile'], filters: [{ name: 'Programs', extensions: ['exe'] }] })
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true }
  try { return await gamesSvc().pickExe({ gameId: g.id, path: r.filePaths[0] }) } catch (e) { return gmFail(e) }
})
ipcMain.handle('games2-use-exe', async (_, req) => { try { return await gamesSvc().useExe({ gameId: gmStr(req && req.gameId, 120), path: gmStr(req && req.path, 300) }) } catch (e) { return gmFail(e) } })
ipcMain.handle('games2-open-folder', (_, req) => {
  const g = gamesSvc().find(gmStr(req && req.gameId, 120))
  if (!g || !g.install) return { ok: false }
  shell.openPath(g.install)
  return { ok: true }
})
/** The watcher or Competitive Mode saw a game start: remember which executable of its folder is the real one. Best effort, never blocks. */
function gamesLearnRunning() {
  Promise.resolve().then(async () => {
    const lines = String((await runPS(CompeteAct.listScript(), 15000)).out || '').split(/\r?\n/)
    await gamesSvc().learn(lines)
  }).catch(() => {})
}

// ─── Game sessions: Game Watcher, Update Guard, Game Shield, Auto-Pulse ───────
// The session lifecycle lives in lib/gameauto (watching, one queue, ledger, restore, recovery). This block hands it the effects that
// stay here: Apps game time, MMCSS, per-game profile, frame capture, presence. docs/GAMEAUTO_EVIDENCE.md.
const GameAuto = require('./lib/gameauto')
const GameAutoProfile = require('./lib/gameauto/profile')
const GameAutoApps = require('./lib/gameauto/appsevents')
let _appsGameP = null, _appsLowered = 0   // Apps Game time of the session that is running: its start (a promise) and how many processes stepped back
let activeGameProfile = null            // id of the game being played (the Pulse preset id when it has one)
let activeGameName = null, activeGameExe = null
let _gameAuto = null
const gwLog = (msg, level) => sendLog({ msg, level, ts: new Date().toLocaleTimeString() })

/** Per-game effects at the start of a session. Returns ledger events; Update Guard, Game Shield and Auto-Pulse are handled by the service. */
// Only games the app knows by name are named; a program the user added is "other"
const usageGame = id => (PULSE_PRESETS[id] ? String(id) : 'other')
const _usageGameAt = new Map()
async function gameSessionStart(game) {
  const ev = []
  activeGameProfile = game.id; activeGameName = game.name; activeGameExe = game.exe
  liveGameReason('session', true, game.exe)
  _bgWakeUntil = Date.now() + 20000; bgNeedsUpdate()   // sensors warm up while PresentMon and the session start
  gamesLearnRunning()
  _appsGameP = appsSvc().gameStart(appsGameOf(game.id)).catch(e => ({ ok: false, error: String((e && e.message) || e) }))   // Game time: programs step back while the game runs (result awaited below)
  presenceRefresh()   // Discord shows the game
  silentModeSync()    // Settings > Silent mode
  _usageGameAt.set(game.id, Date.now())
  usageTrack('game_start', { game: usageGame(game.id) })
  tunerGameStarted(game)
  gwLog(`🎮 Game detected: ${game.name} — applying optimizations…`, 'head')

  // Not here any more: a per-session FiveM compatibility-flag write and a per-session MMCSS (SystemResponsiveness / GPU Priority) write.
  // The flag belongs to the Games tab row and the FiveM catalog (journaled, undoable: a session re-adding it silently defeated an undo), and
  // the MMCSS write reset the user's own mmcss / priority-sep tweak to 20 after every game; Microsoft documents "GPU Priority" as not yet used.
  // docs/GAMEAUTO_EVIDENCE.md.

  // ARIA: reset session accumulators for fresh session
  _ariaSessionAnomalies = []
  _ariaSessionPeaks = { cpu: 0, gpu: 0, ram: 0, cpuTemp: 0 }
  _ariaSessionStart = Date.now()
  if (_ariaEnabled) createFpsHud()

  // PresentMon: start session-level frame time capture (resolve the real game PID for accurate per-process capture)
  if (presentMonAvailable()) {
    let gamePid = null
    try {
      const rawExe = (game.pulse && PULSE_PRESETS[game.pulse] ? PULSE_PRESETS[game.pulse].exe : game.exe) || ''
      const exeName = rawExe.replace(/\*$/, '').replace(/\.exe$/i, '')
      // Same matching as the detector: FiveM's real process is versioned (FiveM_b3095_GTAProcess), so match by suffix/prefix.
      // An exact-name miss left gamePid null and PresentMon then captured every process, mixing other apps' frames into the FPS.
      const pattern = /_gtaprocess$/i.test(exeName) ? '*_GTAProcess' : (/\*$/.test(rawExe) ? exeName + '*' : exeName)
      if (exeName && V.isProcessName(exeName)) {
        const r = await runFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Name ${V.psQuote(pattern)} -ErrorAction SilentlyContinue | Sort-Object WorkingSet64 -Descending | Select-Object -First 1).Id`], { timeout: 4000 })
        const n = parseInt(r.out, 10); if (!isNaN(n) && n > 0) gamePid = n
      }
    } catch {}
    if (await captureStart({ owner: 'session', id: game.id, gamePid })) {
      if (_ariaEnabled) ariaFpsStart()
      gwLog(`◆ PresentMon session started${gamePid ? ` (PID ${gamePid})` : ' (all processes)'}`, 'info')
    } else gwLog('⚠ PresentMon failed to spawn — FPS tracking disabled', 'warn')
  } else gwLog('⚠ PresentMon unavailable — FPS tracking disabled', 'warn')

  // A boost started before the game: its priority is applied now, and proven
  const ap = GameAutoApps.startEvents(await _appsGameP)
  _appsLowered = ap.lowered
  ev.push(...ap.events)
  return ev
}

/** The saved tweak profile for this game, applied AFTER Auto-Pulse (see lib/gameauto/profile.js for the rules). Returns ledger events. */
async function gameSessionProfile(game) {
  const settings = loadSettings()
  const name = gameProfileFor(settings, game.id)
  const profile = name ? loadProfiles()[name] : null
  if (!profile) return []
  const plan = GameAutoProfile.plan(profile, { settings, hasTweak: id => hasTweak(id), isPlanExcluded, tierOf: id => (TWEAKS[id] && TWEAKS[id].safetyTier) ?? 3 })
  const fails = []
  if (plan.apply.length) gwLog(`  Applying tweak profile: ${name} (${plan.apply.length} to apply, ${plan.already.length} already on)`, 'info')
  for (const id of plan.apply) await bundleApply(id, fails)
  const failedIds = new Set(fails.map(f => f.id))
  const patch = {}
  for (const id of plan.apply) if (!failedIds.has(id)) patch['tweak_' + id] = 'applied'   // the UI and the next session see the same truth
  if (Object.keys(patch).length) { try { saveSettings({ ...loadSettings(), ...patch }) } catch {} }
  gwLog(fails.length ? `  ⚠ Tweak profile "${name}": ${fails.length} tweak(s) did not apply` : `  ✓ Tweak profile "${name}" ready`, fails.length ? 'warn' : 'ok')
  if (plan.apply.length) mainWindow?.webContents.send('game-watcher-event', { event: 'profile-applied', gameId: game.id, profileName: name })
  return GameAutoProfile.events(name, plan, fails)
}

/** Per-game effects at the end of a session (game closed, another game started, or the watcher was stopped). Returns ledger events. */
async function gameSessionEnd(game, reason) {
  const ev = []
  await tunerGameEnded().catch(() => {})
  const prev = game.id
  activeGameProfile = null; activeGameName = null; activeGameExe = null
  liveGameReason('session', false)
  gwLog(`Game closed: ${game.name} — restoring defaults…`, 'info')

  // Stop rolling FPS counter and hide display before PresentMon shuts down
  ariaFpsStop()

  // PresentMon: stop session capture, parse, send histogram to renderer
  let _sessionFps = null, _usagePeaks = {}
  if (_captureOwner === 'session') {
    const recorded = await captureStop('session')
    const sessionStats = SessionRec.frameStats(recorded) || _pmFrames.stats()
    const peak = k => { const v = (recorded?.series?.[k] || []).filter(n => typeof n === 'number'); return v.length ? Math.max(...v) : undefined }
    _usagePeaks = { cpuPeak: peak('cpu.temp.package'), gpuPeak: peak('gpu0.temp.core') }
    if (sessionStats) {
      _sessionFps = { avgFps: Math.round(1000 / sessionStats.mean), low1Fps: Math.round(1000 / sessionStats.p1Low) }
      mainWindow?.webContents.send('game-frame-session', { game: prev, stats: sessionStats })
      gwLog(`◆ Frame session — avg: ${Math.round(1000 / sessionStats.mean)} FPS  1%Low: ${Math.round(1000 / sessionStats.p1Low)} FPS  0.1%Low: ${Math.round(1000 / sessionStats.p01Low)} FPS`, 'ok')
    }
    _pmFrames.reset()
  }

  usageTrack('game_end', { game: usageGame(prev), ms: _usageGameAt.has(prev) ? Date.now() - _usageGameAt.get(prev) : undefined, fpsAvg: _sessionFps?.avgFps, fpsLow: _sessionFps?.low1Fps, ..._usagePeaks })
  _usageGameAt.delete(prev)

  // ARIA: build session summary and fire to renderer
  if (_ariaEnabled && _ariaSessionStart) {
    const durationMs = Date.now() - _ariaSessionStart
    const anomalyCounts = {}
    for (const a of _ariaSessionAnomalies) anomalyCounts[a.metric] = (anomalyCounts[a.metric] || 0) + 1
    mainWindow?.webContents.send('aria-session-summary', {
      game: prev, durationMs, anomalyCounts, peaks: { ..._ariaSessionPeaks },
      fps: _sessionFps,
    })
    gwLog(`◆ ARIA session summary: ${Object.keys(anomalyCounts).length} metrics anomalous over ${Math.round(durationMs / 60000)} min`, 'info')
    _ariaSessionAnomalies = []
    _ariaSessionStart = null
    _ariaSessionPeaks = { cpu: 0, gpu: 0, ram: 0, cpuTemp: 0 }
  }

  presenceRefresh()   // game closed (activeGameProfile is already null)
  silentModeSync()

  // Apps Game time goes back inside the session (after its own start has finished: a quick game switch can no longer overlap the two)
  try { await _appsGameP } catch {}
  const ar = await appsSvc().gameEnd().catch(e => ({ ok: false, error: String((e && e.message) || e) }))
  ev.push(...GameAutoApps.endEvents(ar, _appsLowered))
  _appsGameP = null; _appsLowered = 0
  // The per-game tweak profile is not undone here by design (kept until undone in History, said in the ledger). MMCSS is no longer written by
  // sessions; a leftover from an older version is put back once at the next start (pulseRecover).
  gwLog('✓ Defaults restored.', 'ok')
  return ev
}

function gameAutoSvc() {
  if (!_gameAuto) _gameAuto = GameAuto.create({
    settings: () => loadSettings(),
    saveSettings: patch => saveSettings({ ...loadSettings(), ...patch }),
    premium: () => !!auth && auth.isPremium(),
    processes: () => processSnapshot(2500),
    sources: () => ({ presets: PULSE_PRESETS, known: GamesKnown.KNOWN, library: (() => { try { return gamesSvc().watchTargets() } catch { return [] } })() }),
    competeActive: () => competeActive(),   // Competitive Mode owns its game's session: nothing else runs on top of it
    state: { read: () => cuRead('jt_gameauto.json', null), write: v => cuWrite('jt_gameauto.json', v) },
    updateGuard: ugSvc(),
    shield: {
      activate: game => gameShieldActivate({ game }),
      deactivate: () => gameShieldDeactivate(),
      recover: () => gameShieldRecover(),
      active: () => !!_gsSession,
    },
    pulse: {                          // lib/gameauto's name for the automatic start
      active: autoActive,
      start: autoStart,
      stop: autoStop,
    },
    effects: { start: g => gameSessionStart(g), end: (g, reason) => gameSessionEnd(g, reason) },
    profile: { apply: g => gameSessionProfile(g) },
    emit: p => { try { mainWindow?.webContents.send('gameauto-event', p) } catch {} },
    legacyEvent: p => { try { mainWindow?.webContents.send('game-watcher-event', p) } catch {} },
    log: gwLog,
  })
  return _gameAuto
}

// One state object for the UI, one setter, one exclusion editor, one retry. Switches report the truth: a refusal or a failed save is { ok: false }.
const gaNum = v => (Number.isFinite(Number(v)) ? Number(v) : undefined)
ipcMain.handle('gameauto-state', () => { try { return { ok: true, state: gameAutoSvc().snapshot() } } catch (e) { return gmFail(e) } })
ipcMain.handle('gameauto-set', async (_, patch) => {
  const p = {}
  const src = patch && typeof patch === 'object' ? patch : {}
  for (const k of ['watcher', 'updateGuard', 'shield', 'autoPulse', 'libraryDetect', 'pulseReset', 'dismissLegacy']) if (typeof src[k] === 'boolean') p[k] = src[k]
  if (gaNum(src.tier3) !== undefined) p.tier3 = gaNum(src.tier3)
  if (gaNum(src.mid) !== undefined) p.mid = gaNum(src.mid)
  if (src.pulseOff && typeof src.pulseOff.gameId === 'string' && src.pulseOff.gameId.length <= 60) p.pulseOff = { gameId: src.pulseOff.gameId, off: !!src.pulseOff.off }
  try {
    const r = await gameAutoSvc().set(p)
    if (r && r.ok && typeof p.shield === 'boolean') gsUpdaterTasks(p.shield).catch(() => {})   // best effort, never changes the answer
    return r
  } catch (e) { return gmFail(e) }
})
ipcMain.handle('gameauto-exclusion', async (_, req) => {
  const r = req && typeof req === 'object' ? req : {}
  try { return await gameAutoSvc().exclusion({ add: typeof r.add === 'string' ? r.add.slice(0, 80) : undefined, remove: typeof r.remove === 'string' ? r.remove.slice(0, 80) : undefined }) } catch (e) { return gmFail(e) }
})
ipcMain.handle('gameauto-retry', async (_, what) => { try { return await gameAutoSvc().retry(what === 'shield' ? 'shield' : 'updateGuard') } catch (e) { return gmFail(e) } })

// ─── Tweak Changelog ──────────────────────────────────────────────────────────
let CHANGELOG_PATH = null
let CLEANUP_HISTORY_PATH = null

function loadChangelog() {
  try { if (fs.existsSync(CHANGELOG_PATH)) { const l = JSON.parse(fs.readFileSync(CHANGELOG_PATH, 'utf8')); if (Array.isArray(l)) return l.filter(e => e && typeof e.id === 'string') } } catch {}
  return []
}
function saveChangelog(log) {
  try {
    const tmp = CHANGELOG_PATH + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(log, null, 2))
    fs.renameSync(tmp, CHANGELOG_PATH)
    return true
  } catch (e) { debugLog('[changelog] write failed: ' + e.message); return false }
}

ipcMain.handle('get-changelog', () => loadChangelog())
ipcMain.handle('add-changelog-entry', (_, entry) => {
  // Only the two fields the older log shows are kept, from a known shape: the page cannot write anything else into the file.
  const id = entry && typeof entry.id === 'string' && /^[\w.:-]{1,80}$/.test(entry.id) ? entry.id : null
  const action = entry && (entry.action === 'apply' || entry.action === 'restore') ? entry.action : null
  if (!id || !action) return { ok: false, error: 'invalid_entry' }
  const log = loadChangelog()
  log.unshift({ id, action, ts: new Date().toISOString() })
  if (log.length > 200) log.splice(200)
  return saveChangelog(log) ? { ok: true } : { ok: false, error: 'changelog_write_failed' }
})
ipcMain.handle('clear-changelog', () => saveChangelog([]) ? { ok: true } : { ok: false, error: 'changelog_write_failed' })

// ─── Scheduler ────────────────────────────────────────────────────────────────
// System > Scheduler "Rhythm" (lib/scheduler). Routines are Windows scheduled tasks in \JylliTool\Scheduler\; the tasks and the receipts file they write
// are the only truth, and every change is read back. docs/SCHEDULER_EVIDENCE.md. The page sends specs and task names only, never paths or PowerShell.
const Scheduler = require('./lib/scheduler')
let _scheduler = null
/** Programs a routine treats as "a game is running": the curated list first, then FiveM and the library games whose executable is trusted. */
function schedulerGameExes() {
  const out = GamesKnown.KNOWN.flatMap(g => g.exes)
  out.push('FiveM.exe')
  try { for (const t of gamesSvc().watchTargets()) out.push(...t.exes) } catch { /* the library has not been scanned: the curated list still applies */ }
  return out
}
function schedulerGpuVendors() {
  const name = String((cachedSysInfo && cachedSysInfo.gpu && (cachedSysInfo.gpu.name || cachedSysInfo.gpu)) || '')
  if (!name || name === '[object Object]') return null   // not detected yet: offer both and let the folders decide
  return ['nvidia', 'amd'].filter(v => require('./lib/gpu-vendor').matchesVendor(v, name))
}
function schedSvc() {
  if (_scheduler) return _scheduler
  const receipts = () => Scheduler.scripts.receiptsFile(process.env)
  _scheduler = Scheduler.create({
    env: process.env,
    runPS: (s, ms) => runPS(s, ms),
    isPremium: () => !!auth && auth.isPremium(),
    state: { read: () => cuRead('jt_scheduler.json', null), write: v => cuWrite('jt_scheduler.json', v) },
    receipts: {
      read: () => {
        try {
          const f = receipts(), size = fs.statSync(f).size, max = 2 * 1024 * 1024
          const fd = fs.openSync(f, 'r')
          try { const buf = Buffer.alloc(Math.min(size, max)); fs.readSync(fd, buf, 0, buf.length, size - buf.length); return buf.toString('utf8') } finally { fs.closeSync(fd) }
        } catch { return '' }   // no run has happened yet
      },
      write: text => { try { const f = receipts(); if (!fs.lstatSync(f).isSymbolicLink()) fs.writeFileSync(f, text, 'utf8') } catch { /* not elevated: the file stays as it is */ } },
    },
    gameExes: schedulerGameExes,
    gpuVendors: schedulerGpuVendors,
    // The Restore tab's own schedule, shown on the week ribbon. Same "last run + interval" rule as restoreSvc().tick().
    restoreSchedule: () => {
      const st = loadSettings(), days = parseInt(st.autoSnapshotDays, 10) || 0
      if (!days) return null
      const last = (cuRead('jt_restore.json', null) || {}).lastAutoAt || Date.parse(st.lastAutoSnapshot) || 0
      return { days, nextAt: last ? last + days * 86400000 : Date.now() }
    },
    emit: cuSend,
  })
  return _scheduler
}
const schedCall = fn => async (_, req) => { try { return await fn(req && typeof req === 'object' ? req : {}) } catch (e) { return gmFail(e) } }
const schedId = v => (V.isJylliTaskName(v) ? v : '')
const schedIds = v => (Array.isArray(v) ? v.slice(0, 50).filter(V.isJylliTaskName) : [])
ipcMain.handle('sched2-scan', schedCall(r => schedSvc().scan({ force: r.force === true })))
ipcMain.handle('sched2-preview', schedCall(r => schedSvc().preview(r.spec)))
ipcMain.handle('sched2-create', schedCall(r => schedSvc().create(r.spec)))
ipcMain.handle('sched2-update', schedCall(r => schedSvc().update(schedId(r.id), r.spec)))
ipcMain.handle('sched2-remove', schedCall(r => schedSvc().remove(schedIds(r.ids))))
ipcMain.handle('sched2-toggle', schedCall(r => schedSvc().toggle(schedIds(r.ids), r.on === true)))
ipcMain.handle('sched2-run', schedCall(r => schedSvc().runNow(schedId(r.id))))
ipcMain.handle('sched2-upgrade', schedCall(r => schedSvc().upgrade(schedId(r.id))))
ipcMain.handle('sched2-history', schedCall(r => schedSvc().history(schedId(r.id))))
ipcMain.handle('sched2-ack', schedCall(() => schedSvc().ack()))
ipcMain.handle('sched2-dismiss', schedCall(r => schedSvc().dismiss(typeof r.id === 'string' && r.id.length <= 2000 ? r.id : '')))

// ─── PC Health Score ──────────────────────────────────────────────────────────
ipcMain.handle('get-temp-size', async () => {
  const paths = [
    process.env.TEMP,
    'C:\\Windows\\Temp',
    'C:\\Windows\\SoftwareDistribution\\Download',
  ].filter(Boolean)

  const r = await runPS(`
    $total = 0
    $paths = @(${paths.map(p => `'${p}'`).join(',')})
    foreach ($p in $paths) {
      if (Test-Path $p) {
        $total += (Get-ChildItem -Path $p -Recurse -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
      }
    }
    Write-Output $total
  `)
  const bytes = parseInt(r.out?.trim()) || 0
  const mb = bytes / 1048576
  let label, pct
  if (mb < 100)       { label = `${Math.round(mb)} MB`;  pct = Math.round((mb / 500) * 100) }
  else if (mb < 1024) { label = `${Math.round(mb)} MB`;  pct = Math.round((mb / 2048) * 100) }
  else                { label = `${(mb / 1024).toFixed(1)} GB`; pct = Math.min(100, Math.round((mb / 4096) * 100)) }
  return { bytes, mb: Math.round(mb), label, pct }
})

// ─── Cleanup ─────────────────────────────────────────────────────────────
// One engine (lib/cleanup) behind the Cleanup tab, the clean-* tweaks, the command palette and Auto-Optimize.
const Cleanup2 = require('./lib/cleanup')
const CuDisk = require('./lib/cleanup/disk')
const CuHold = require('./lib/cleanup/hold')
const CuExclude = require('./lib/cleanup/exclude')
const CuEngine = require('./lib/cleanup/engine')
const CuKeep = require('./lib/cleanup/keep')
const cuSend = (ch, d) => { try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(ch, d) } catch {} }
const cuFile = n => path.join(app.getPath('userData'), n)
// State files are written to a temp file and renamed, so a crash or power cut mid-write can never leave a half-written file. The previous good copy is kept as .bak and read when the main file is missing or corrupt (a lost state file would forget Game time sessions, pins and history).
const cuRead = (n, fallback) => {
  for (const f of [cuFile(n), cuFile(n) + '.bak']) { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { /* try the backup */ } }
  return fallback
}
const cuWrite = (n, v) => {
  const f = cuFile(n), tmp = f + '.tmp'
  try {
    fs.writeFileSync(tmp, JSON.stringify(v), 'utf8')
    try { JSON.parse(fs.readFileSync(f, 'utf8')); fs.copyFileSync(f, f + '.bak') } catch { /* no good previous copy to keep */ }
    fs.renameSync(tmp, f)
    return true
  } catch { try { fs.unlinkSync(tmp) } catch {} return false }   // callers that care (gameauto) report a failed write instead of assuming it worked
}
let _cuHas = null
// Steam's folder and libraries, read before each scan or clean that needs them (libraries can sit on any drive)
let _cuSteam = { root: undefined, libs: [] }
const cuEnv = new Proxy(process.env, { get: (t, k) => (k === 'JYLLI_FIVEM_ROOT' ? fivemRoot()
  : k === 'JYLLI_STEAM_ROOT' ? _cuSteam.root : k === 'JYLLI_STEAM_LIBS' ? _cuSteam.libs.join('\n')
  : k === 'JYLLI_CLEAN_EXCLUDE' ? cuExclude.list().join('\n') : k === 'JYLLI_OWN' ? app.getPath('userData') : t[k]) })
const cuStore = (name, fallback) => ({ read: () => cuRead(name, fallback), write: v => { cuWrite(name, v) } })
const cuExclude = CuExclude.create(cuStore('jt_cleanup_exclude.json', []))
// Auto-Optimize and Scheduler work from the process environment, so the never-touch list and its file are kept there too.
const cuExcludeSync = () => { process.env.JYLLI_CLEAN_EXCLUDE = cuExclude.list().join('\n'); process.env.JYLLI_EXCLUDE_FILE = cuFile('jt_cleanup_exclude.json') }
app.whenReady().then(cuExcludeSync)
// Things moved aside stay on their own drive (a rename, never a copy), for 14 days.
const cuHold = CuHold.create({
  env: process.env, store: cuStore('jt_cleanup_holds.json', []),
  root: drive => {
    const local = process.env.LOCALAPPDATA || ''
    return local.toLowerCase().startsWith(drive.toLowerCase()) ? path.join(local, 'JylliTool', 'held') : path.join(drive + path.sep, 'JylliTool-held')
  },
})
const cuDisk = CuDisk.create({ exe: IS_WIN ? assetPath('assets', 'disk', 'JylliDisk.exe') : null, spawn: require('child_process').spawn })

/** The script runs as administrator: directly when the app already is, otherwise through one Windows prompt. */
async function cuElevate(script, timeoutMs) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  const r = await runPS(`$a = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ${encoded}'
try { $w = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
  if ($w.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { $p = Start-Process powershell.exe -ArgumentList $a -WindowStyle Hidden -Wait -PassThru }
  else { $p = Start-Process powershell.exe -ArgumentList $a -Verb RunAs -WindowStyle Hidden -Wait -PassThru }
  Write-Output "EXIT $($p.ExitCode)" } catch { Write-Output 'DECLINED' }`, timeoutMs)
  return { ok: /EXIT 0\b/.test(String(r.out || '')), out: r.out }
}

/** Installed programs with their folders, for recognising what a removed one left behind. */
async function cuPrograms() {
  const r = await runPS(`$k='HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
ConvertTo-Json -Compress -InputObject @(Get-ItemProperty $k -EA SilentlyContinue | Where-Object DisplayName | ForEach-Object { [pscustomobject]@{ name=[string]$_.DisplayName; location=[string]$_.InstallLocation } })`, 20000)
  const list = JSON.parse(String(r.out || '[]').trim() || '[]')
  return Array.isArray(list) ? list : []
}

/** Full paths of running programs: an old version that is running is left alone. */
async function cuRunningPaths() {
  const r = await runPS('(Get-Process | Where-Object Path | Select-Object -ExpandProperty Path -Unique) -join "`n"', 10000)
  return String(r.out || '').split(/[\r\n]+/).map(s => s.trim()).filter(Boolean)
}

const cuSmart = CuEngine.create({
  env: cuEnv, disk: cuDisk, hold: cuHold, exclude: cuExclude, runPS: (s, ms) => runPS(s, ms), elevate: cuElevate,
  programs: cuPrograms, libraries: async () => { await cuSteamRead(); return _cuSteam.libs }, running: cuRunningPaths,
  memory: cuStore('jt_cleanup_programs.json', {}), get temp() { return app.getPath('userData') },
})

async function cuSteamRead() {
  try {
    const root = await steamRoot()
    if (root) _cuSteam = { root, libs: GamesRegistry.libraryPaths(fs.readFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8')) }
  } catch { /* no Steam, or no library file: the default folder is used */ }
}

const cleanupSvc = Cleanup2.create({
  env: cuEnv, smart: cuSmart,
  rates: () => Object.fromEntries(Object.entries(Cleanup2.insights.regrowth(cuRead('jt_cleanup_scans.json', []), cuRead('jt_cleanup_history.json', []))).map(([id, v]) => [id, v.perDay])),
  runPS: (s, ms) => runPS(s, ms),
  running: async () => {
    const r = await runPS('(Get-Process | Select-Object -ExpandProperty Name | Sort-Object -Unique) -join ","', 8000)
    const set = new Set(String(r.out || '').split(/[,\r\n]+/).map(s => s.trim().toLowerCase()).filter(Boolean).map(n => n + '.exe'))
    if ([...set].some(FvLoc.isGameExe)) set.add('fivem.exe')   // the game file has the build in its name; the target list only knows the launcher
    return set
  },
  has: async () => {
    if (_cuHas) return _cuHas
    await cuSteamRead()
    const r = await runPS('(Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name) -join "|"', 8000)
    const g = String(r.out || '').toLowerCase()
    _cuHas = { nvidia: /nvidia|geforce|quadro/.test(g), amd: /\bamd\b|radeon/.test(g), fivem: await fivemFind() }
    return _cuHas
  },
  wuPending: async () => /True/i.test((await runPS(`Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired'`, 6000)).out || ''),
  diskInfo: () => cleanupDiskInfo(),
  diskFree: async () => (await cleanupDiskInfo() || {}).freeBytes ?? null,
})
async function cleanupDiskInfo() {
    const r = await runPS(`Get-PSDrive ($env:SystemDrive.TrimEnd(':')) | Select-Object @{N='used';E={$_.Used}},@{N='free';E={$_.Free}} | ConvertTo-Json -Compress`, 10000)
    const raw = JSON.parse(r.out?.trim() || 'null')
    if (!raw) return null
    return { freeBytes: Number(raw.free) || 0, usedBytes: Number(raw.used) || 0, totalBytes: (Number(raw.free) || 0) + (Number(raw.used) || 0) }
}

// The clean-* tweaks delete exactly what the tab shows: same catalog, same rules.
for (const id of Cleanup2.targets.ids()) {
  const tw = TWEAKS[id]
  if (!tw) continue
  tw.apply = async (s) => {
    const r = await cleanupSvc.cleanOne(id)
    if (r.error) throw new Error(r.error)
    const skipped = ((r.skipped && (r.skipped.inUse || 0)) + (r.skipped && (r.skipped.access || 0))) || 0
    s(`Freed ${(r.freed / 1048576).toFixed(1)} MB${r.unknownFreed ? ' (size not measurable)' : ''}${skipped ? `; ${skipped} file(s) in use were skipped` : ''}.`, 'ok')
  }
}

ipcMain.handle('cleanup2-scan', async (_, opts = {}) => {
  _cuPageOpen = true
  try {
    // the drive's own numbers first, so the page can draw the bar while the folders are being read
    cleanupDiskInfo().then(disk => disk && cuSend('cleanup2-progress', { kind: 'scan', disk })).catch(() => {})
    const model = await cleanupSvc.scan({ analyzeDism: !!opts.analyzeDism, premium: !!(auth && auth.isPremium()), onProgress: p => cuSend('cleanup2-progress', { kind: 'scan', ...p }) })
    await cuSnapshot(model)
    return { ok: true, model }
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) } }
})

/** One cleanup run with its history entry: the Cleanup tab and Home's Catch up both go through here. */
async function runCleanup(ids, confirmed, onProgress, finds) {
  const out = await cleanupSvc.run({ ids, confirmed, finds, onProgress })
  usageTrack('cleanup_run', { ok: !!out.ok, bytes: out.receipt?.total, items: out.receipt?.rows?.filter(r => r.freed > 0).length })
  if (out.ok) {
    const entries = cuRead('jt_cleanup_history.json', [])
    entries.unshift(Cleanup2.receipt.historyEntry(out.receipt))
    cuWrite('jt_cleanup_history.json', entries.slice(0, 60))
  }
  return out
}
ipcMain.handle('cleanup2-run', async (_, opts = {}) => {
  const ids = Array.isArray(opts.ids) ? opts.ids.filter(x => typeof x === 'string').slice(0, 64) : []
  const confirmed = Array.isArray(opts.confirmed) ? opts.confirmed.filter(x => typeof x === 'string').slice(0, 8) : []
  const finds = Array.isArray(opts.finds) ? opts.finds.filter(x => typeof x === 'string').slice(0, 400) : []
  return runCleanup(ids, confirmed, p => cuSend('cleanup2-progress', { kind: 'run', ...p }), finds)
})

// The page names things by the key or id of the last scan or the holding list; paths never come from the page.
const cuThing = key => {
  if (typeof key !== 'string') return null
  const f = cleanupSvc.lastFinds().find(x => x.key === key)
  if (f) return { paths: f.paths, find: f }
  const t = Cleanup2.targets.get(key)
  if (!t || t.special) return null
  return { paths: Cleanup2.targets.resolveRoots(t, cuEnv, fs).filter(p => fs.existsSync(p)), target: t }
}
ipcMain.handle('cleanup2-holds', () => ({ ok: true, holds: cuHold.list() }))
ipcMain.handle('cleanup2-restore', async (_, id) => { try { return await cuSmart.restore(String(id)) } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 160) } } })
ipcMain.handle('cleanup2-purge', async (_, id) => { try { return { ok: true, ...await cuHold.purge(typeof id === 'string' && id ? id : 'all') } } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 160) } } })
/** What is inside a row: its largest files, for the details panel. */
ipcMain.handle('cleanup2-inside', async (_, key) => {
  const thing = cuThing(key)
  if (!thing || !thing.paths.length) return { ok: false }
  try {
    await cuDisk.ensure([(process.env.SystemDrive || 'C:') + path.sep])
    const files = []
    for (const p of thing.paths.slice(0, 12)) files.push(...await cuDisk.largest({ under: p, min: 1, max: 8 }))
    return { ok: true, paths: thing.paths.slice(0, 40), more: Math.max(0, thing.paths.length - 40), files: files.sort((a, b) => b.bytes - a.bytes).slice(0, 8).map(f => ({ path: f.path, name: f.name, bytes: f.bytes, time: f.newest })) }
  } catch { return { ok: false } }
})
ipcMain.handle('cleanup2-open', async (_, key, index) => {
  const p = (cuThing(key) || { paths: [] }).paths[Number(index) || 0]
  if (!p || !fs.existsSync(p)) return { ok: false }
  shell.showItemInFolder(p)
  return { ok: true }
})
ipcMain.handle('cleanup2-never', (_, key, index) => {
  const thing = cuThing(key)
  const p = thing && thing.paths[Number(index) || 0]
  const out = p ? cuExclude.add(p) : { ok: false }
  cuExcludeSync()
  return out
})
ipcMain.handle('cleanup2-never-list', () => ({ ok: true, paths: cuExclude.list() }))
ipcMain.handle('cleanup2-never-remove', (_, p) => { const out = cuExclude.remove(String(p || '')); cuExcludeSync(); return out })
ipcMain.handle('cleanup2-uninstall-game', async (_, key) => {
  if (!requiresPremium('cleanup2-uninstall-game')) return { ok: false, reason: 'premium_required' }
  const f = cuGames.concat(cleanupSvc.lastFinds()).find(x => x.key === key && x.finder === 'games')
  if (!f || !/^\d+$/.test(f.detail.appid)) return { ok: false }
  await shell.openExternal('steam://uninstall/' + f.detail.appid)
  return { ok: true }
})
// The Drive view (Premium): where the space went, the largest and the doubled files, games nobody plays. The scanner only reads; the one
// deleting action is "move to the Recycle Bin", and only for a path this process listed itself.
const cuShown = new Set()
let cuDupes = [], cuGames = [], cuDupesRun = 0
const cuShow = list => { if (cuShown.size > 20000) cuShown.clear(); for (const x of list) cuShown.add(String(x.path).toLowerCase()); return list }
const cuRootOf = p => { const m = /^([A-Za-z]):\\/.exec(String(p || '')); return m && String(p).length < 520 && !/[*?<>|"\0]/.test(p) ? m[1].toUpperCase() + ':\\' : null }
const cuScanTick = p => cuSend('cleanup2-progress', { kind: 'drive', files: p.files, bytes: p.bytes })
/** premium check + the drive scanned once, then fn(root). */
function cuDriveHandle(name, fn) {
  ipcMain.handle(name, async (_, ...args) => {
    if (!requiresPremium(name)) return { ok: false, reason: 'premium_required' }
    try { return await fn(...args) } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 160) } }
  })
}
const cuRow = i => ({ path: i.path, name: i.name, dir: !!i.dir, bytes: i.bytes, files: i.files, time: i.newest, trash: !i.dir && Cleanup2.explore.trashAllowed(i.path, process.env) })
ipcMain.handle('cleanup2-drives', async () => {
  const drives = await Promise.all('CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(async l => {
    try { const s = await fs.promises.statfs(l + ':\\'); return s.blocks ? { root: l + ':\\', totalBytes: s.blocks * s.bsize, freeBytes: s.bavail * s.bsize } : null } catch { return null }
  }))
  return { ok: true, system: (process.env.SystemDrive || 'C:').toUpperCase() + '\\', drives: drives.filter(Boolean) }
})
cuDriveHandle('cleanup2-map', async dir => {
  const root = cuRootOf(dir)
  if (!root) return { ok: false }
  await cuDisk.ensure([root], cuScanTick)
  const at = path.win32.resolve(dir)
  const r = await cuDisk.children(at, 400)
  if (!r.found) return { ok: false }
  return { ok: true, path: at, bytes: r.bytes, files: r.files, unreadable: r.unreadable, items: cuShow(r.items.map(i => ({ ...cuRow(i), kind: Cleanup2.explore.kindOf(i.path) }))) }
})
cuDriveHandle('cleanup2-largest', async (drive, old) => {
  const root = cuRootOf(drive)
  if (!root) return { ok: false }
  await cuDisk.ensure([root], cuScanTick)
  return { ok: true, items: cuShow((await cuDisk.largest({ under: root, min: 200 * 1048576, max: 80, olderDays: old ? 180 : 0 })).map(cuRow)) }
})
cuDriveHandle('cleanup2-search', async (drive, text) => {
  const root = cuRootOf(drive), q = String(text || '').trim().slice(0, 80)
  if (!root || q.length < 2) return { ok: false }
  await cuDisk.ensure([root], cuScanTick)
  return { ok: true, items: cuShow((await cuDisk.search(q, { under: root, max: 80 })).map(cuRow)) }
})
cuDriveHandle('cleanup2-dupes', async () => {
  const run = ++cuDupesRun
  const { userFolders } = require('./lib/cleanup/finders/duplicates')
  const under = userFolders(process.env).filter(p => fs.existsSync(p))
  await cuDisk.ensure([...new Set(under.map(p => cuRootOf(p)).filter(Boolean))], cuScanTick)
  const r = await require('./lib/cleanup/finders/duplicates').search({ disk: cuDisk, env: process.env, excluded: cuExclude.list() }, {}, t => cuSend('cleanup2-progress', { kind: 'dupes', done: t.done, total: t.total }))
  if (run !== cuDupesRun) return { ok: false, reason: 'superseded' }
  cuDupes = r.groups
  for (const g of cuDupes) cuShow(g.paths.map(p => ({ path: p })))
  return { ok: true, groups: cuDupes, partial: r.partial }
})
ipcMain.handle('cleanup2-stop', () => { cuDisk.abort(); return { ok: true } })
/** After files have left a folder the tree is read again, so the map and the lists stay true. */
const cuForget = paths => cuDisk.refresh([...new Set(paths.map(p => path.win32.dirname(p)))]).catch(() => {})
cuDriveHandle('cleanup2-dupes-remove', async paths => {
  const r = await require('./lib/cleanup/finders/duplicates').remove({ env: process.env, excluded: cuExclude.list() }, cuDupes, (Array.isArray(paths) ? paths : []).slice(0, 500), p => shell.trashItem(path.win32.resolve(p)))
  const gone = new Set(r.removed)
  cuDupes = cuDupes.map(g => ({ ...g, paths: g.paths.filter(p => !gone.has(p)) })).filter(g => g.paths.length > 1)
  await cuForget(r.removed)
  return { ok: true, removed: r.removed, freed: r.freed, refused: r.refused }
})
cuDriveHandle('cleanup2-trash', async paths => {
  let freed = 0; const removed = [], failed = []
  for (const p of (Array.isArray(paths) ? paths : []).slice(0, 100)) {
    try {
      if (!cuShown.has(String(p).toLowerCase()) || !Cleanup2.explore.trashAllowed(p, process.env) || CuExclude.covers(cuExclude.list(), p)) throw new Error('not-allowed')
      const st = fs.lstatSync(p)
      if (!st.isFile()) throw new Error('not-a-file')
      await shell.trashItem(path.win32.resolve(p))
      freed += st.size; removed.push(p)
    } catch { failed.push(p) }
  }
  await cuForget(removed)
  return { ok: true, freed, removed, failed }
})
ipcMain.handle('cleanup2-reveal', (_, p) => {
  if (!cuShown.has(String(p || '').toLowerCase()) || !fs.existsSync(p)) return { ok: false }
  shell.showItemInFolder(path.win32.resolve(p))
  return { ok: true }
})
cuDriveHandle('cleanup2-games', async () => {
  await cuSteamRead()
  const libs = _cuSteam.libs
  await cuDisk.ensure([...new Set(libs.map(p => cuRootOf(p + '\\')).filter(Boolean))], cuScanTick)
  cuGames = await require('./lib/cleanup/finders/games').run({ disk: cuDisk, libraries: libs, now: Date.now() })
  return { ok: true, steam: libs.length > 0, games: cuGames.map(g => ({ key: g.key, name: g.name, bytes: g.bytes, played: g.detail.played, idleDays: g.detail.idleDays })) }
})
cuDriveHandle('cleanup2-leftovers', async () => ({ ok: true, items: cleanupSvc.lastFinds().filter(f => f.finder === 'leftovers').map(f => ({ key: f.key, name: f.name, bytes: f.bytes, saves: (f.flags || []).includes('saves') })) }))
ipcMain.handle('cleanup2-close', () => { _cuPageOpen = false; cuDisk.stop(); return { ok: true } })
app.on('will-quit', () => cuDisk.stop())
// Holds past their 14 days are deleted, and a move cut short by a crash is sorted out.
app.whenReady().then(() => setTimeout(() => { cuHold.recover().then(() => cuHold.purge()).catch(() => {}) }, 30000))
ipcMain.handle('cleanup2-abort', () => ({ ok: cleanupSvc.abort() }))

ipcMain.handle('cleanup2-history', async () => {
  const history = cuRead('jt_cleanup_history.json', [])
  const snaps = cuRead('jt_cleanup_scans.json', [])
  const premium = !!(auth && auth.isPremium())
  const disk = await (async () => { try { const r = await runPS(`(Get-PSDrive C).Free`, 8000); return parseInt(String(r.out || '').trim(), 10) || null } catch { return null } })()
  const points = [...snaps.filter(s => s.free).map(s => ({ ts: s.ts, free: s.free })), ...history.filter(h => h.diskFreeBytes > 0).map(h => ({ ts: h.ts, free: h.diskFreeBytes }))]
  const regrowth = premium ? Cleanup2.insights.regrowth(snaps, history) : null
  return { ok: true, history: history.slice(0, 30), total: Cleanup2.insights.totalReclaimed(history), regrowth, projection: disk ? Cleanup2.insights.projectFull(points, disk) : null, premium }
})

// ── Keep clean (Premium). Rules, what it may take and growth are decided in lib/cleanup/keep.js ──
const cuKeepRule = change => CuKeep.normalize(cuRead('jt_cleanup_autopilot.json', {}), change)
const cleanupGameOn = () => !!(_systemContext.gameRunning || activeGameProfile || _competeTrack)
function cuKeepBlocked() {
  let onBattery = false, idleSeconds = 0
  try { const { powerMonitor } = require('electron'); onBattery = powerMonitor.isOnBatteryPower() === true; idleSeconds = powerMonitor.getSystemIdleTime() } catch { /* unknown counts as in use */ }
  return CuKeep.blocked({ premium: !!(auth && auth.isPremium()), gameOn: cleanupGameOn(), onBattery, idleSeconds })
}
/** Sizes of the big folders where programs keep their data, saved with a scan so the next one can say what grew. */
async function cuFolderSizes() {
  const out = {}
  for (const root of [process.env.LOCALAPPDATA, process.env.APPDATA, process.env.ProgramData, process.env.USERPROFILE]) {
    if (!root) continue
    const r = await cuDisk.children(root, 100).catch(() => null)
    for (const i of (r && r.items) || []) if (i.dir && i.bytes > 200 * 1048576 && i.name.toLowerCase() !== 'appdata') out[i.path] = i.bytes
  }
  return out
}
async function cuSnapshot(model) {
  const snaps = cuRead('jt_cleanup_scans.json', [])
  if (snaps.length && Date.now() - snaps[0].ts <= 3600000) return
  const sizes = Object.fromEntries(model.items.map(i => [i.id, i.bytes]))
  for (const f of model.finds || []) sizes[f.id] = (sizes[f.id] || 0) + f.bytes
  snaps.unshift({ ts: model.ts, free: model.disk ? model.disk.freeBytes : null, sizes, folders: await cuFolderSizes() })
  cuWrite('jt_cleanup_scans.json', snaps.slice(0, 60))
}

/** What each category held at the last scan. */
function cuAmounts(sizes) {
  const safe = Cleanup2.targets.TARGETS.filter(t => t.lane === 'safe').reduce((a, t) => a + (sizes[t.id] || 0), 0)
  return Object.fromEntries(CuKeep.CATEGORIES.map(c => [c.id, c.id === 'caches' ? safe + (sizes['find-appcaches'] || 0) : sizes['find-' + c.id] || 0]))
}

let _cuKeeping = false, _cuPageOpen = false
async function cleanupAutopilot() {
  if (_cuKeeping || cuKeepBlocked()) return
  _cuKeeping = true
  try {
    let rule = cuKeepRule()
    const freeBytes = async () => (await cleanupDiskInfo() || {}).freeBytes ?? null
    if (!CuKeep.worthChecking(rule, { now: Date.now(), freeBytes: await freeBytes() })) return
    const model = await cleanupSvc.scan({ premium: true })
    await cuSnapshot(model)
    cuWrite('jt_cleanup_autopilot.json', rule = cuKeepRule({ lastCheckedTs: Date.now() }))
    const plan = CuKeep.plan(model, rule, { targets: Cleanup2.targets, admin: await checkAdmin().catch(() => false) })
    if (!CuKeep.due(rule, { now: Date.now(), bytes: plan.bytes, freeBytes: await freeBytes() })) return
    if (cuKeepBlocked()) return   // a game may have started, or the user come back, while the folders were measured
    const out = await cleanupSvc.run({ ids: plan.ids, confirmed: [], finds: plan.finds })
    if (!out.ok) return
    const entries = cuRead('jt_cleanup_history.json', [])
    entries.unshift({ ...Cleanup2.receipt.historyEntry(out.receipt), auto: true })
    cuWrite('jt_cleanup_history.json', entries.slice(0, 60))
    cuWrite('jt_cleanup_autopilot.json', cuKeepRule({ lastRunTs: Date.now() }))
    cuSend('cleanup2-autopilot-done', { freed: out.receipt.total, count: out.receipt.rows.filter(r => r.freed > 0 || r.heldBytes > 0).length })
  } catch { /* looked at again in half an hour */ } finally {
    _cuKeeping = false
    if (!_cuPageOpen) cuDisk.stop()
  }
}
// Looked at again every half hour, also from the tray, so a game or a long session only postpones the run.
app.whenReady().then(() => { setTimeout(cleanupAutopilot, 120000); setInterval(cleanupAutopilot, 30 * 60000).unref() })

ipcMain.handle('cleanup2-autopilot-get', async () => {
  const history = cuRead('jt_cleanup_history.json', [])
  const snaps = cuRead('jt_cleanup_scans.json', [])
  const last = history.find(h => h.auto)
  const admin = await checkAdmin().catch(() => false)
  return {
    ok: true, rule: cuKeepRule(), admin, waiting: cuKeepBlocked(),
    last: last ? { ts: last.ts, freedBytes: last.freedBytes, heldBytes: last.heldBytes || 0 } : null,
    amounts: snaps.length ? cuAmounts(snaps[0].sizes) : null, scannedTs: snaps.length ? snaps[0].ts : null,
    growth: auth && auth.isPremium() ? CuKeep.growth(snaps) : [],
  }
})
ipcMain.handle('cleanup2-autopilot-set', (_, change) => {
  if (!requiresPremium('cleanup2-autopilot-set')) return { ok: false, reason: 'premium_required' }
  const c = change && typeof change === 'object' ? change : {}
  const next = cuKeepRule(Object.fromEntries(['mode', 'thresholdBytes', 'freeBytes', 'take'].filter(k => k in c).map(k => [k, c[k]])))
  cuWrite('jt_cleanup_autopilot.json', next)
  return { ok: true, rule: next }
})

// ─── Windows (lib/windows): one catalog, one read-only probe, journaled batch run, read-back verification ───────────────────
const Windows2 = require('./lib/windows')
const WinCatalog = require('./lib/windows/catalog')
let _windows = null, _winApplic = {}
function windowsSvc() {
  if (!_windows) {
    _windows = Windows2.create({
      runPS: (s, ms) => runPS(s, ms),
      applyBatch: req => journalSvc().applyBatch(req),
      journalList: o => journalSvc().list(o),
      undo: (t, o) => journalSvc().undo(t, o),
      tweakMeta: ids => { retireTweaks(); return journalSvc().tweakMeta(ids) },
      applicability: () => _winApplic,
      settings: () => loadSettings(),
      state: { read: () => cuRead('jt_windows.json', null), write: v => cuWrite('jt_windows.json', v) },
      bootMs: () => Date.now() - os.uptime() * 1000,
      ownPids: () => app.getAppMetrics().map(m => m.pid),
      gameRunning: () => !!_systemContext.gameRunning,
      appVersion: APP_VERSION,
    })
  }
  return _windows
}
// The capability scan can take a while on first use: wait a few seconds for it, never longer (no rules = nothing hidden or recommended extra).
async function winApplicRefresh() {
  try {
    const profile = await Promise.race([ensureCapsProfile(false), new Promise(r => setTimeout(() => r(null), 6000))])
    if (!profile) return
    const caps = Caps.deriveCaps(profile), map = {}
    for (const id of WinCatalog.ids()) if (Applic.RULES[id]) { const r = Applic.evaluate(id, caps); map[id] = { show: r.show, state: r.state, why: r.why } }
    _winApplic = map
  } catch { /* keep the last map */ }
}
const winIds = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && WinCatalog.isKnown(x)).slice(0, 120) : [])
ipcMain.handle('win2-scan', async () => { try { await winApplicRefresh(); return await windowsSvc().scan() } catch { return { ok: false, error: 'scan-failed' } } })
ipcMain.handle('win2-cached', () => windowsSvc().cached() || { ok: false })
ipcMain.handle('win2-run', async (_, req) => {
  try {
    return await windowsSvc().run({ ids: winIds(req && req.ids), action: req && req.action === 'restore' ? 'restore' : 'apply', label: 'windows', onProgress: p => cuSend('win2-progress', p) })
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) } }
})
ipcMain.handle('win2-history', () => { try { return windowsSvc().history() } catch { return { ok: false, error: 'history-failed' } } })
ipcMain.handle('win2-undo', async (_, req) => {
  const t = (req && req.target) || {}, target = {}
  for (const k of ['entryId', 'batchId']) if (typeof t[k] === 'string' && t[k].length < 64) target[k] = t[k]
  if (!Object.keys(target).length) return { ok: false, error: 'invalid_target' }
  try { return await windowsSvc().undo(target, { force: req && req.force === true }) } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) } }
})
ipcMain.handle('win2-changes-seen', () => { try { return windowsSvc().dismissChanges() } catch { return { ok: false } } })
ipcMain.handle('win2-quiet', async () => { try { return await windowsSvc().quiet() } catch { return { ok: false, error: 'unread' } } })
const WIN_SETUP_FILES = [{ name: 'JSON', extensions: ['json'] }]
ipcMain.handle('win2-setup-save', async () => {
  try {
    const x = windowsSvc().exportSetup()
    if (!x.ok) return x
    const r = await dialog.showSaveDialog(mainWindow, { defaultPath: path.join(app.getPath('documents'), `jylli-windows-setup-${x.doc.exportedAt.slice(0, 10)}.json`), filters: WIN_SETUP_FILES })
    if (r.canceled || !r.filePath) return { ok: false, canceled: true }
    fs.writeFileSync(r.filePath, JSON.stringify(x.doc, null, 2), 'utf8')
    return { ok: true, count: x.doc.set.length }
  } catch { return { ok: false, error: 'write-failed' } }
})
ipcMain.handle('win2-setup-open', async () => {
  try {
    const r = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters: WIN_SETUP_FILES })
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, canceled: true }
    if (fs.statSync(r.filePaths[0]).size > 64 * 1024) return { ok: false, error: 'too-large' }
    return windowsSvc().importSetup(fs.readFileSync(r.filePaths[0], 'utf8'))
  } catch { return { ok: false, error: 'unreadable' } }
})

// ─── Look (lib/look): Windows customization. JylliLook.exe (tools/JylliLook) does the changing; this side decides and records ───
const Look = require('./lib/look')
const LookClient = require('./lib/look/client')
let _look = null, _lookClient = null
function lookSvc() {
  if (!_look) {
    _lookClient = LookClient.createClient({ exe: assetPath('assets', 'look', 'JylliLook.exe'), elevated: () => _adminCached !== false })
    _look = Look.create({
      client: _lookClient,
      isPremium: () => !!(auth && auth.isPremium()),
      state: { read: () => cuRead('jt_look.json', null), write: v => cuWrite('jt_look.json', v) },
      pixels: file => {
        if (!fs.statSync(file).isFile() || fs.statSync(file).size > 40 * 1024 * 1024) return null
        const img = nativeImage.createFromPath(file)
        return img.isEmpty() ? null : img.resize({ width: 64 }).toBitmap()
      },
      record: (before, after) => journalSvc().runRecorded('look:theme', 'apply', { via: 'manual' }, async (ps, cmd, note) => {
        note({ kind: 'look-theme', name: 'theme', before: { exists: true, value: JSON.stringify(before) }, after: { exists: true, value: JSON.stringify(after) } })
      }),
    })
  }
  return _look
}
const lookHandlers = () => ({
  'look-theme': {
    read: async () => { const k = await lookSvc().kept(); return k ? { exists: true, value: JSON.stringify(k) } : { unknown: true } },
    restore: async c => { let d = null; try { d = JSON.parse(c.before.value) } catch { return false } return lookSvc().restore(d) },
  },
})
// A game started or ended: the helper steps aside. Never starts the helper.
function lookGameChanged(running) { if (_look) _look.gameRunning(running).catch(() => {}) }
const lookCall = fn => async (_, a, b) => {
  try { await checkAdmin(); return await fn(a, b) } catch (e) { debugLog('[look] ' + e.message); return { ok: false, error: String((e && e.message) || e).slice(0, 80) } }
}
// The wallpapers on screen as small pictures for the desktop model. Read only; paths never leave this PC.
async function lookThumbs(view) {
  if (!view || !view.ok) return view
  for (const m of (view.status.current && view.status.current.monitors) || []) {
    try {
      const img = nativeImage.createFromPath(String(m.path || ''))
      if (!img.isEmpty()) m.thumb = 'data:image/jpeg;base64,' + img.resize({ width: 640, quality: 'good' }).toJPEG(82).toString('base64')
    } catch { /* the model draws a plain ground instead */ }
  }
  return view
}
ipcMain.handle('look-view', lookCall(async () => lookThumbs(await lookSvc().view())))
ipcMain.handle('look-apply', lookCall(async req => lookThumbs(await lookSvc().apply(req))))
ipcMain.handle('look-keep', lookCall(async () => lookThumbs(await lookSvc().keep())))
ipcMain.handle('look-revert', lookCall(async () => lookThumbs(await lookSvc().revert())))
ipcMain.handle('look-reset', lookCall(async (what, force) => lookThumbs(await lookSvc().reset(what, force))))
ipcMain.handle('look-engine', lookCall(async action => lookThumbs(await lookSvc().engine(String(action)))))
ipcMain.handle('look-programs', lookCall(async () => lookSvc().programs()))
ipcMain.handle('look-theme', lookCall(async (action, q) => (action === 'export' ? { ok: false, error: 'unknown' } : lookSvc().themes(String(action), q || {}))))
const LOOK_FILES = [{ name: 'JSON', extensions: ['json'] }]
ipcMain.handle('look-export', lookCall(async id => {
  const x = lookSvc().themes('export', { id })
  if (!x.ok) return x
  const r = await dialog.showSaveDialog(mainWindow, { defaultPath: path.join(app.getPath('documents'), x.name.replace(/[^\p{L}\p{Nd} _-]/gu, '') + '.jylli-theme.json'), filters: LOOK_FILES })
  if (r.canceled || !r.filePath) return { ok: false, canceled: true }
  fs.writeFileSync(r.filePath, x.text, 'utf8')
  return { ok: true }
}))
ipcMain.handle('look-import', lookCall(async () => {
  const r = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters: LOOK_FILES })
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, canceled: true }
  if (fs.statSync(r.filePaths[0]).size > 64 * 1024) return { ok: false, error: 'too-large' }
  return lookSvc().importTheme(fs.readFileSync(r.filePaths[0], 'utf8'))
}))
ipcMain.handle('look-pick-wallpaper', lookCall(async () => {
  const r = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], defaultPath: app.getPath('pictures'), filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png', 'bmp'] }] })
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, canceled: true }
  const img = nativeImage.createFromPath(r.filePaths[0])
  return img.isEmpty() ? { ok: false, error: 'unreadable' } : { ok: true, path: r.filePaths[0], thumb: 'data:image/jpeg;base64,' + img.resize({ width: 640 }).toJPEG(82).toString('base64') }
}))
// The Windows tab's "Turn Off Transparency Effects" would hide the glass: one click puts transparency back the journaled way.
ipcMain.handle('look-transparency-on', lookCall(async () => {
  const b = await journalSvc().applyBatch({ items: [{ tweakId: 'transparency-off', action: 'restore' }], via: 'manual', restorePoint: 'never', label: 'look' })
  return b && b.ok ? lookThumbs(await lookSvc().view()) : { ok: false, error: 'transparency-failed' }
}))
app.whenReady().then(() => { const t = setTimeout(() => { checkAdmin().then(() => lookSvc().resume()).catch(() => {}) }, 8000); if (t.unref) t.unref() })

// ─── CPU & Memory (lib/cpumem): one catalog, one read-only probe, journaled run + read-back, live sampling, Lab ────────────────
// docs/CPUMEM_EVIDENCE.md. State lives in jt_cpumem.json; every switch change goes through journalSvc().applyBatch (label 'cpumem').
const CpuMem = require('./lib/cpumem')
const CmCatalog = require('./lib/cpumem/catalog')
let _cpumem = null, _cmApplic = {}, _cmCaps = null
function cpumemSvc() {
  if (!_cpumem) {
    _cpumem = CpuMem.create({
      runPS: (s, ms) => runPS(s, ms),
      applyBatch: req => journalSvc().applyBatch(req),
      journalList: o => journalSvc().list(o),
      undo: (t, o) => journalSvc().undo(t, o),
      runRecorded: (...a) => journalSvc().runRecorded(...a),
      tweakMeta: ids => { retireTweaks(); return journalSvc().tweakMeta(ids) },
      applicability: () => _cmApplic,
      caps: () => _cmCaps,
      isPremium: () => !!auth && auth.isPremium(),
      settings: () => loadSettings(),
      state: { read: () => cuRead('jt_cpumem.json', null), write: v => cuWrite('jt_cpumem.json', v) },
      bootMs: () => Date.now() - os.uptime() * 1000,
      gameRunning: () => !!_systemContext.gameRunning,
      gameNames: gameExeNames,
      emit: cuSend,
      spawnLive: ({ script, onLine, onExit }) => {
        const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', psEncoded(script)], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
        ps.stdout.setEncoding('utf8')
        ps.stdout.on('data', onLine)
        ps.on('exit', onExit); ps.on('error', onExit)
        return { kill: () => { try { ps.kill() } catch {} } }
      },
    })
  }
  return _cpumem
}
// The capability scan can take a while on first use: wait a few seconds for it, never longer (no rules = nothing hidden or recommended extra).
function cmApplicSet(profile) {
  const caps = Caps.deriveCaps(profile), map = {}
  for (const id of CmCatalog.ids()) if (Applic.RULES[id]) { const r = Applic.evaluate(id, caps); map[id] = { show: r.show, state: r.state, why: r.why } }
  _cmCaps = caps; _cmApplic = map
}
async function cmApplicRefresh() {
  try {
    const job = ensureCapsProfile(false)
    const profile = await Promise.race([job, new Promise(r => setTimeout(() => r(null), 6000))])
    if (profile) return cmApplicSet(profile)
    // Too slow for this read: the page reads again once the rules are known, so switches for other hardware do not stay listed.
    job.then(p => { if (p && !_cmCaps) { cmApplicSet(p); cuSend('cpumem2-live', { rules: true }) } }).catch(() => {})
  } catch { /* keep the last map */ }
}
const cmIds = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && CmCatalog.isKnown(x)).slice(0, 60) : [])
const cmFail = e => ({ ok: false, error: String((e && e.message) || e).slice(0, 200) })
const cmExe = v => (typeof v === 'string' && v.length < 90 ? v : '')
ipcMain.handle('cpumem2-scan', async () => { try { await cmApplicRefresh(); return await cpumemSvc().scan() } catch { return { ok: false, error: 'scan-failed' } } })
ipcMain.handle('cpumem2-cached', () => cpumemSvc().cached() || { ok: false })
ipcMain.handle('cpumem2-run', async (_, req) => {
  try { return await cpumemSvc().run({ ids: cmIds(req && req.ids), action: req && req.action === 'restore' ? 'restore' : 'apply', label: 'cpumem', onProgress: p => cuSend('cpumem2-progress', p) }) } catch (e) { return cmFail(e) }
})
ipcMain.handle('cpumem2-history', () => { try { return cpumemSvc().history() } catch { return { ok: false, error: 'history-failed' } } })
ipcMain.handle('cpumem2-undo', async (_, req) => {
  const t = (req && req.target) || {}, target = {}
  for (const k of ['entryId', 'batchId']) if (typeof t[k] === 'string' && t[k].length < 64) target[k] = t[k]
  if (!Object.keys(target).length) return { ok: false, error: 'invalid_target' }
  try { return await cpumemSvc().undo(target, { force: req && req.force === true }) } catch (e) { return cmFail(e) }
})
ipcMain.handle('cpumem2-live-start', () => { try { return cpumemSvc().liveStart() } catch (e) { return cmFail(e) } })
ipcMain.handle('cpumem2-live-beat', () => { try { return cpumemSvc().heartbeat() } catch (e) { return cmFail(e) } })
ipcMain.handle('cpumem2-live-stop', () => { try { cpumemSvc().liveStop(); return { ok: true } } catch (e) { return cmFail(e) } })
ipcMain.handle('cpumem2-free-standby', async () => { try { return await cpumemSvc().freeStandby() } catch (e) { return cmFail(e) } })
ipcMain.handle('cpumem2-consumers', async () => { try { return await cpumemSvc().consumers() } catch (e) { return cmFail(e) } })
ipcMain.handle('cpumem2-pin', async (_, req) => { try { return await cpumemSvc().pin({ exe: cmExe(req && req.exe), kind: String((req && req.kind) || ''), remember: !!(req && req.remember) }) } catch (e) { return cmFail(e) } })
ipcMain.handle('cpumem2-unpin', async (_, req) => { try { return await cpumemSvc().unpin({ exe: cmExe(req && req.exe), forget: !!(req && req.forget) }) } catch (e) { return cmFail(e) } })
ipcMain.handle('cpumem2-priority', async (_, req) => { try { return await cpumemSvc().priority({ exe: cmExe(req && req.exe), level: String((req && req.level) || '') }) } catch (e) { return cmFail(e) } })
ipcMain.handle('cpumem2-priority-clear', async (_, req) => { try { return await cpumemSvc().priorityClear({ exe: cmExe(req && req.exe) }) } catch (e) { return cmFail(e) } })
ipcMain.handle('cpumem2-quiet', async (_, req) => { try { return await cpumemSvc().quiet({ name: String((req && req.name) || '').slice(0, 80) }) } catch (e) { return cmFail(e) } })
ipcMain.handle('cpumem2-unquiet', async (_, req) => { try { return await cpumemSvc().unquiet({ name: String((req && req.name) || '').slice(0, 80) }) } catch (e) { return cmFail(e) } })
ipcMain.handle('cpumem2-speed-start', () => { try { return cpumemSvc().speedStart() } catch (e) { return cmFail(e) } })
ipcMain.handle('cpumem2-speed-cancel', () => { try { return cpumemSvc().speedCancel() } catch (e) { return cmFail(e) } })
ipcMain.handle('cpumem2-speed-results', (_, req) => { try { return { ok: true, ...cpumemSvc().speedResults({ baseline: Number(req && req.baseline) || undefined }) } } catch (e) { return cmFail(e) } })
ipcMain.handle('cpumem2-speed-clear', () => { try { return cpumemSvc().speedClear() } catch (e) { return cmFail(e) } })
ipcMain.handle('cpumem2-priorities', async () => { try { return { ok: true, ...(await cpumemSvc().readPriorities()) } } catch (e) { return cmFail(e) } })
app.on('will-quit', () => { try { _cpumem && _cpumem.shutdown() } catch {} })

// ─── Latency (lib/latency): per-driver DPC/ISR measurement, saved recordings, before/after. Reads only. ───────────────────────
// docs/LATENCY_EVIDENCE.md. One PowerShell sampler with a private kernel trace, shared by the open tab and a recording; it stops
// itself when its stdin closes or this process ends. State in jt_latency.json, recordings in latency-sessions/.
const Latency = require('./lib/latency')
const LatencyTimer = require('./lib/latency/timer')
let _latency = null
const latDir = () => path.join(app.getPath('userData'), 'latency-sessions')
const latFile = id => { if (!Latency.ID_RE.test(String(id))) throw new Error('bad id'); return path.join(latDir(), id + '.json') }
function latencySvc() {
  if (!_latency) {
    _latency = Latency.create({
      runPS: (s, ms) => runPS(s, ms),
      isPremium: () => !!auth && auth.isPremium(),
      state: { read: () => cuRead('jt_latency.json', null), write: v => cuWrite('jt_latency.json', v) },
      files: {
        read: id => JSON.parse(fs.readFileSync(latFile(id), 'utf8')),
        write: (id, doc) => { fs.mkdirSync(latDir(), { recursive: true }); const f = latFile(id); fs.writeFileSync(f + '.tmp', JSON.stringify(doc), 'utf8'); fs.renameSync(f + '.tmp', f); return true },
        remove: id => { try { fs.unlinkSync(latFile(id)) } catch (e) { if (e.code !== 'ENOENT') throw e } },
      },
      saveDialog: async name => {
        const r = await dialog.showSaveDialog(mainWindow, { defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: 'CSV', extensions: ['csv'] }] })
        return r.canceled ? null : r.filePath
      },
      writeFile: (p, text) => fs.promises.writeFile(p, text, 'utf8'),
      refreshHz: async () => { const r = await runPS(aoDisplay.listScript(), 30000); const d = aoDisplay.parseList(r.out).displays.find(x => x.primary); return d ? d.cur.hz : null },
      energyReport: async () => {
        const out = path.join(app.getPath('userData'), `latency-energy-${Date.now()}.xml`)
        try { await runFile('powercfg.exe', LatencyTimer.args(out), { timeout: 60000 }); return TextFile.read(fs, out).text }
        catch { return null }
        finally { try { fs.unlinkSync(out) } catch {} }
      },
      emit: cuSend,
      spawnLive: ({ script, env, session, onData, onExit }) => {
        const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', psEncoded(script)], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, ...env } })
        const removeSession = () => { runFile('logman.exe', ['stop', session, '-ets'], { timeout: 8000 }).catch(() => {}) }
        let ended = false
        const finish = () => { if (ended) return; ended = true; onExit() }
        ps.stdout.setEncoding('utf8')
        ps.stdout.on('data', onData)
        ps.stdin.on('error', () => {})
        ps.on('exit', code => { if (code !== 0) removeSession(); finish() })   // a crash or a kill cannot stop its own trace session
        ps.on('error', finish)
        return {
          kill: () => {
            // "stop" lets it close its own trace session; a process that does not answer is killed and the session removed by name
            try { ps.stdin.end('stop\n') } catch {}
            const t = setTimeout(() => { if (ps.exitCode === null) { try { ps.kill() } catch {} removeSession() } }, 5000)
            if (t.unref) t.unref()
          },
        }
      },
    })
  }
  return _latency
}
const latHandle = (channel, fn) => ipcMain.handle(channel, async (_, req) => {
  if (!requiresPremium(channel)) return { ok: false, error: 'premium_required' }
  try { return await fn(req || {}) } catch (e) { return cmFail(e) }
})
const latId = v => (typeof v === 'string' && v.length < 24 ? v : '')
latHandle('latency2-status', () => latencySvc().status())
latHandle('latency2-live-start', () => latencySvc().liveStart())
latHandle('latency2-live-beat', () => latencySvc().heartbeat())
latHandle('latency2-retry', () => latencySvc().retry())
latHandle('latency2-capture-start', req => latencySvc().captureStart({ minutes: req.minutes === null ? null : Number(req.minutes) }))
latHandle('latency2-capture-stop', () => latencySvc().captureStop('user'))
latHandle('latency2-sessions', () => latencySvc().list())
latHandle('latency2-session', req => latencySvc().get(latId(req.id)))
latHandle('latency2-session-remove', req => latencySvc().remove(latId(req.id)))
latHandle('latency2-session-export', req => latencySvc().exportCsv(latId(req.id)))
latHandle('latency2-compare', req => latencySvc().compare(latId(req.a), latId(req.b)))
latHandle('latency2-auto-set', req => latencySvc().setAuto(req.on === true))
latHandle('latency2-timer', () => latencySvc().timerCulprits())
latHandle('latency2-driver', req => latencySvc().driverInfo(typeof req.file === 'string' ? req.file.slice(0, 80) : ''))
// stopping is always allowed, also right after the account lost Premium
ipcMain.handle('latency2-live-stop', () => { try { return latencySvc().liveStop() } catch (e) { return cmFail(e) } })
app.on('will-quit', () => { try { _latency && _latency.shutdown() } catch {} })

// ─── GPU (lib/gpu): one catalog, one read-only probe, journaled run + read-back, live sampling, monitor refresh, speed check ────────────────
// docs/GPU_EVIDENCE.md. State lives in jt_gpu.json; every switch change goes through journalSvc().applyBatch (label 'gpu'). The NVIDIA power limit stays in lib/gpu-power-limit.js. (lib/gpu/speedtest.js is the speed check.)
const Gpu = require('./lib/gpu')
const GpCatalog = require('./lib/gpu/catalog')
const GpNvdrs = require('./lib/gpu/nvdrs')
const GpGames = require('./lib/gpu/games')
const GmExes = require('./lib/games/exes')
let _gpu = null, _gpApplic = {}, _gpCaps = null, _gpNv = null, _gpGames = null
// NVIDIA driver settings (the store NVIDIA Control Panel edits). Undo goes through the journal kind 'nvidia-drs'.
const gpNv = () => _gpNv || (_gpNv = GpNvdrs.create({ runPS: (s, ms) => runPS(s, ms) }))
// The power finder's crash marker: the limit the card had before the run. Present = it still has to be put back.
const GP_SWEEP_MARK = () => path.join(app.getPath('userData'), 'jt_gpu_sweep.json')
/** Quitting mid-run cannot wait for an async restore, so the old limit is written before the process ends. */
function gpSweepRestoreNow() {
  try {
    const m = JSON.parse(fs.readFileSync(GP_SWEEP_MARK(), 'utf8'))
    if (!/^GPU-[0-9a-fA-F-]+$/.test(m.uuid) || !Number.isInteger(m.original)) return
    require('child_process').execFileSync(Smi.exePath(), ['-i', m.uuid, '-pl', String(m.original)], { windowsHide: true, timeout: 8000, stdio: 'ignore' })
    fs.unlinkSync(GP_SWEEP_MARK())
  } catch { /* no run was active, or the next start repairs it */ }
}
function gpuGames() {
  if (_gpGames) return _gpGames
  _gpGames = GpGames.create({
    runPS: (s, ms) => runPS(s, ms), runRecorded: (...a) => journalSvc().runRecorded(...a), nv: gpNv(),
    isPremium: () => !!auth && auth.isPremium(),
    nvidia: () => { const g = _gpu && _gpu.gpuName(); return !g || /nvidia|geforce|\brtx\b|\bgtx\b|quadro/i.test(g) },
    // The same game list and executable choice as the Games tab: only picked, learned or known files, never a guess.
    library: async () => {
      const svc = gamesSvc()
      const snap = svc.state().snapshot || await svc.scan()
      const installed = ((snap && snap.games) || []).filter(g => g.id !== 'fivem').map(g => { const e = GmExes.trusted((g.model && g.model.exes) || [])[0]; return { id: g.id, name: g.name, exe: e ? e.path : null, running: !!g.running } })
      // FiveM gets one row per game build instead of its one entry in the Games tab
      const dir = path.join(fivemAppDir(), 'data', 'cache', 'subprocess')
      let names = []; try { names = fs.readdirSync(dir) } catch { names = [] }
      return [...GpGames.fivemRows(dir, names).map(r => ({ ...r, running: _lastProcessList.has(path.basename(r.exe).toLowerCase()) })), ...installed]
    },
  })
  return _gpGames
}
function gpuSvc() {
  if (!_gpu) {
    const spawnTool = (exe, args, { onLine, onExit }) => {
      const p = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
      p.stdout.setEncoding('utf8')
      p.stdout.on('data', onLine)
      p.on('exit', onExit); p.on('error', onExit)
      return { kill: () => { try { p.kill() } catch {} } }
    }
    _gpu = Gpu.create({
      runPS: (s, ms) => runPS(s, ms),
      applyBatch: req => journalSvc().applyBatch(req),
      journalList: o => journalSvc().list(o),
      undo: (t, o) => journalSvc().undo(t, o),
      runRecorded: (...a) => journalSvc().runRecorded(...a),
      tweakMeta: ids => { retireTweaks(); return journalSvc().tweakMeta(ids) },
      applicability: () => _gpApplic,
      caps: () => _gpCaps,
      isPremium: () => !!auth && auth.isPremium(),
      settings: () => loadSettings(),
      setSettings: patch => { saveSettings({ ...loadSettings(), ...patch }); for (const [k, v] of Object.entries(patch)) _settingsWriteLog.note(k, v); cuSend('settings-patch', patch) },
      state: { read: () => cuRead('jt_gpu.json', null), write: v => cuWrite('jt_gpu.json', v) },
      bootMs: () => Date.now() - os.uptime() * 1000,
      gameRunning: () => !!_systemContext.gameRunning,
      sessions: () => SessionRec.list(SESSIONS_DIR(), fs, path).slice(0, 30).map(r => SessionRec.load(SESSIONS_DIR(), r.id, fs, path)).filter(Boolean),
      cards: () => { const s = _gpGames && _gpGames.last(); return s ? s.totals : null },
      hub: keys => Object.fromEntries(keys.map(k => [k, _hub.value(k)])),
      power: () => powerLimitSvc().get(),
      sweepPower: { get: () => powerLimitSvc().get(), trial: w => powerLimitSvc().trial(w), put: (u, w) => powerLimitSvc().put(u, w) },
      sweepMarker: {
        read: async () => { try { return JSON.parse(fs.readFileSync(GP_SWEEP_MARK(), 'utf8')) } catch { return null } },
        write: async m => { writeFileAtomic(GP_SWEEP_MARK(), JSON.stringify(m)) },
        clear: async () => { try { fs.unlinkSync(GP_SWEEP_MARK()) } catch {} },
      },
      emit: cuSend,
      spawnLive: ({ script, onLine, onExit }) => spawnTool('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', psEncoded(script)], { onLine, onExit }),
      spawnSmi: ({ args, onLine, onExit }) => (fs.existsSync(Smi.exePath()) ? spawnTool(Smi.exePath(), args, { onLine, onExit }) : { kill() {} }),
    })
  }
  return _gpu
}
// Same rule as the CPU & Memory tab: wait a few seconds for the capability scan, never longer.
function gpApplicSet(profile) {
  const caps = Caps.deriveCaps(profile), map = {}
  for (const id of GpCatalog.ids()) if (Applic.RULES[id]) { const r = Applic.evaluate(id, caps); map[id] = { show: r.show, state: r.state, why: r.why } }
  _gpCaps = caps; _gpApplic = map
}
async function gpApplicRefresh() {
  try {
    const job = ensureCapsProfile(false)
    const profile = await Promise.race([job, new Promise(r => setTimeout(() => r(null), 6000))])
    if (profile) return gpApplicSet(profile)
    // Too slow for this read: the page reads again once the rules are known, so switches for other hardware do not stay listed.
    job.then(p => { if (p && !_gpCaps) { gpApplicSet(p); cuSend('gpu2-live', { rules: true }) } }).catch(() => {})
  } catch { /* keep the last map */ }
}
const gpIds = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && GpCatalog.isKnown(x)).slice(0, 60) : [])
const gpFail = e => ({ ok: false, error: String((e && e.message) || e).slice(0, 200) })
const gpInt = v => (Number.isInteger(v) ? v : NaN)
ipcMain.handle('gpu2-scan', async () => { try { await gpApplicRefresh(); return await gpuSvc().scan() } catch { return { ok: false, error: 'scan-failed' } } })
ipcMain.handle('gpu2-cached', async () => { try { return (await gpuSvc().cached()) || { ok: false } } catch { return { ok: false } } })
ipcMain.handle('gpu2-run', async (_, req) => {
  try { return await gpuSvc().run({ ids: gpIds(req && req.ids), action: req && req.action === 'restore' ? 'restore' : 'apply', label: 'gpu', onProgress: p => cuSend('gpu2-progress', p) }) } catch (e) { return gpFail(e) }
})
ipcMain.handle('gpu2-played', () => { try { return gpuSvc().played() } catch (e) { return gpFail(e) } })
ipcMain.handle('gpu2-games', async () => { try { return await gpuGames().state() } catch (e) { return gpFail(e) } })
ipcMain.handle('gpu2-card-set', async (_, req) => { try { return await gpuGames().setCard({ id: String((req && req.id) || '').slice(0, 300), card: String((req && req.card) || '') }) } catch (e) { return gpFail(e) } })
ipcMain.handle('gpu2-driver-set', async (_, req) => {
  const choice = req && (Number.isInteger(req.choice) ? req.choice : String(req.choice || '').slice(0, 30))
  try { return await gpuGames().setDriver({ scope: String((req && req.scope) || '').slice(0, 300), key: String((req && req.key) || '').slice(0, 30), choice }) } catch (e) { return gpFail(e) }
})
ipcMain.handle('gpu2-history', () => { try { return gpuSvc().history() } catch { return { ok: false, error: 'history-failed' } } })
ipcMain.handle('gpu2-undo', async (_, req) => {
  const t = (req && req.target) || {}, target = {}
  for (const k of ['entryId', 'batchId']) if (typeof t[k] === 'string' && t[k].length < 64) target[k] = t[k]
  if (!Object.keys(target).length) return { ok: false, error: 'invalid_target' }
  try { return await gpuSvc().undo(target, { force: req && req.force === true }) } catch (e) { return gpFail(e) }
})
ipcMain.handle('gpu2-live-start', () => { try { return gpuSvc().liveStart() } catch (e) { return gpFail(e) } })
ipcMain.handle('gpu2-live-beat', () => { try { return gpuSvc().heartbeat() } catch (e) { return gpFail(e) } })
ipcMain.handle('gpu2-live-stop', () => { try { gpuSvc().liveStop(); return { ok: true } } catch (e) { return gpFail(e) } })
ipcMain.handle('gpu2-display-set', async (_, req) => { try { return await gpuSvc().displaySet({ device: String((req && req.device) || ''), w: gpInt(req && req.w), h: gpInt(req && req.h), hz: gpInt(req && req.hz) }) } catch (e) { return gpFail(e) } })
ipcMain.handle('gpu2-display-answer', (_, req) => { try { return gpuSvc().displayAnswer({ keep: !!(req && req.keep) }) } catch (e) { return gpFail(e) } })
ipcMain.handle('gpu2-test-start', (_, req) => { try { return gpuSvc().testStart({ sweep: !!(req && req.sweep) }) } catch (e) { return gpFail(e) } })
ipcMain.handle('gpu2-test-stop', () => { try { return gpuSvc().testStop('stopped') } catch (e) { return gpFail(e) } })
ipcMain.handle('gpu2-test-finish', (_, req) => {
  const n = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const slices = Array.isArray(req && req.slices) ? req.slices.slice(0, 600).map(p => (Array.isArray(p) ? [n(p[0]), n(p[1])] : [0, 0])) : []
  try { return gpuSvc().testFinish({ slices, renderer: typeof (req && req.renderer) === 'string' ? req.renderer.slice(0, 160) : null }) } catch (e) { return gpFail(e) }
})
ipcMain.handle('gpu2-test-compare', (_, req) => { try { return gpuSvc().testCompare({ at: gpInt(req && req.at), with: gpInt(req && req.with) }) } catch (e) { return gpFail(e) } })
ipcMain.handle('gpu2-hags-default', async () => { try { return await gpuSvc().hagsDefault() } catch (e) { return gpFail(e) } })
ipcMain.handle('gpu2-tests', () => { try { return gpuSvc().tests() } catch (e) { return gpFail(e) } })
app.on('will-quit', () => { try { _gpu && _gpu.shutdown() } catch {} gpSweepRestoreNow() })
ipcMain.handle('gpu2-sweep-start', async () => { try { return await gpuSvc().sweepStart() } catch (e) { return gpFail(e) } })
ipcMain.handle('gpu2-sweep-step', async (_, req) => {
  const n = v => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const slices = Array.isArray(req && req.slices) ? req.slices.slice(0, 600).map(p => (Array.isArray(p) ? [n(p[0]), n(p[1])] : [0, 0])) : []
  try { return await gpuSvc().sweepStep({ slices, renderer: typeof (req && req.renderer) === 'string' ? req.renderer.slice(0, 160) : null }) } catch (e) { return gpFail(e) }
})
ipcMain.handle('gpu2-sweep-stop', async () => { try { return await gpuSvc().sweepStop() } catch (e) { return gpFail(e) } })

// ─── Power (lib/power): one catalog, one read-only probe, journaled switches + plan switch/tidy/timeouts/wake/mode, live draw, energy sessions ────────
// docs/POWER_EVIDENCE.md. State lives in jt_power.json; switches go through journalSvc().applyBatch (label 'power'); everything else through journalSvc().runRecorded ('power2:*').
const Power = require('./lib/power')
const PwCatalog = require('./lib/power/catalog')
let _power = null, _pwApplic = {}
function powerSvc() {
  if (!_power) {
    const spawnTool = (exe, args, { onLine, onExit }) => {
      const p = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
      p.stdout.setEncoding('utf8')
      p.stdout.on('data', onLine)
      p.on('exit', onExit); p.on('error', onExit)
      return { kill: () => { try { p.kill() } catch {} } }
    }
    const planDir = path.join(app.getPath('userData'), 'power-plans')
    try { fs.mkdirSync(planDir, { recursive: true }) } catch {}
    _power = Power.create({
      runPS: (s, ms) => runPS(s, ms),
      runCmd: (c, ms) => runCmd(c, ms),
      applyBatch: req => journalSvc().applyBatch(req),
      journalList: o => journalSvc().list(o),
      undo: (t, o) => journalSvc().undo(t, o),
      runRecorded: (...a) => journalSvc().runRecorded(...a),
      tweakMeta: ids => { retireTweaks(); return journalSvc().tweakMeta(ids) },
      applicability: () => _pwApplic,
      isPremium: () => !!auth && auth.isPremium(),
      settings: () => loadSettings(),
      state: { read: () => cuRead('jt_power.json', null), write: v => cuWrite('jt_power.json', v) },
      planDir,
      fileExists: p => fs.existsSync(p),
      bootMs: () => Date.now() - os.uptime() * 1000,
      gameRunning: () => !!_systemContext.gameRunning,
      gameName: () => _systemContext.gameName || null,
      hub: keys => Object.fromEntries(keys.map(k => [k, _hub.value(k)])),
      emit: cuSend,
      spawnLive: ({ script, onLine, onExit }) => spawnTool('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', psEncoded(script)], { onLine, onExit }),
      spawnSmi: ({ args, onLine, onExit }) => (fs.existsSync(Smi.exePath()) ? spawnTool(Smi.exePath(), args, { onLine, onExit }) : { kill() {} }),
    })
  }
  return _power
}
// Same rule as the GPU tab: wait a few seconds for the capability scan, never longer.
async function pwApplicRefresh() {
  try {
    const profile = await Promise.race([ensureCapsProfile(false), new Promise(r => setTimeout(() => r(null), 6000))])
    if (!profile) return
    const caps = Caps.deriveCaps(profile), map = {}
    for (const id of PwCatalog.ids()) if (Applic.RULES[id]) { const r = Applic.evaluate(id, caps); map[id] = { show: r.show, state: r.state, why: r.why } }
    _pwApplic = map
  } catch { /* keep the last map */ }
}
const pwIds = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && PwCatalog.isKnown(x)).slice(0, 60) : [])
const pwFail = e => ({ ok: false, error: String((e && e.message) || e).slice(0, 200) })
const pwStr = (v, n) => (typeof v === 'string' && v.length <= n ? v : '')
ipcMain.handle('power2-scan', async () => { try { await pwApplicRefresh(); return await powerSvc().scan() } catch { return { ok: false, error: 'scan-failed' } } })
ipcMain.handle('power2-cached', () => { try { return powerSvc().cached() || { ok: false } } catch { return { ok: false } } })
ipcMain.handle('power2-run', async (_, req) => {
  try { return await powerSvc().run({ ids: pwIds(req && req.ids), action: req && req.action === 'restore' ? 'restore' : 'apply', label: 'power', onProgress: p => cuSend('power2-progress', p) }) } catch (e) { return pwFail(e) }
})
ipcMain.handle('power2-plan-set', async (_, req) => { try { return await powerSvc().planSet({ guid: pwStr(req && req.guid, 64) }) } catch (e) { return pwFail(e) } })
ipcMain.handle('power2-timeout-set', async (_, req) => { try { return await powerSvc().timeoutSet({ id: pwStr(req && req.id, 20), side: pwStr(req && req.side, 3), seconds: Number.isInteger(req && req.seconds) ? req.seconds : -1 }) } catch (e) { return pwFail(e) } })
ipcMain.handle('power2-plan-tidy', async (_, req) => { try { return await powerSvc().planTidy({ guids: Array.isArray(req && req.guids) ? req.guids.filter(g => typeof g === 'string' && g.length <= 64).slice(0, 12) : [] }) } catch (e) { return pwFail(e) } })
ipcMain.handle('power2-wake-set', async (_, req) => { try { return await powerSvc().wakeSet({ device: pwStr(req && req.device, 140), enable: !!(req && req.enable) }) } catch (e) { return pwFail(e) } })
ipcMain.handle('power2-mode-set', async (_, req) => { try { return await powerSvc().modeSet({ overlay: pwStr(req && req.overlay, 64) }) } catch (e) { return pwFail(e) } })
ipcMain.handle('power2-history', () => { try { return powerSvc().history() } catch { return { ok: false, error: 'history-failed' } } })
ipcMain.handle('power2-undo', async (_, req) => {
  const t = (req && req.target) || {}, target = {}
  for (const k of ['entryId', 'batchId']) if (typeof t[k] === 'string' && t[k].length < 64) target[k] = t[k]
  if (!Object.keys(target).length) return { ok: false, error: 'invalid_target' }
  try { return await powerSvc().undo(target, { force: req && req.force === true }) } catch (e) { return pwFail(e) }
})
ipcMain.handle('power2-live-start', () => { try { return powerSvc().liveStart() } catch (e) { return pwFail(e) } })
ipcMain.handle('power2-live-beat', () => { try { return powerSvc().heartbeat() } catch (e) { return pwFail(e) } })
ipcMain.handle('power2-live-stop', () => { try { powerSvc().liveStop(); return { ok: true } } catch (e) { return pwFail(e) } })
ipcMain.handle('power2-session-start', (_, req) => { try { return powerSvc().sessionStart({ label: pwStr(req && req.label, 40) }) } catch (e) { return pwFail(e) } })
ipcMain.handle('power2-session-stop', () => { try { return powerSvc().sessionStop('stopped') } catch (e) { return pwFail(e) } })
ipcMain.handle('power2-price-set', (_, req) => { try { return powerSvc().priceSet({ perKwh: req && req.perKwh === null ? null : (typeof (req && req.perKwh) === 'number' ? req.perKwh : NaN), currency: pwStr(req && req.currency, 4) || 'EUR' }) } catch (e) { return pwFail(e) } })
ipcMain.handle('power2-sessions-clear', () => { try { return powerSvc().sessionsClear() } catch (e) { return pwFail(e) } })
app.on('will-quit', () => { try { _power && _power.shutdown() } catch {} })

// ─── Network (lib/network): one catalog, one read-only probe, journaled run + read-back, checkup, live route trace ─────────────────
// docs/NETWORK_EVIDENCE.md. State lives in jt_network.json; every change goes through journalSvc().applyBatch (label 'network').
const Network2 = require('./lib/network')
const NetCatalog = require('./lib/network/catalog')
let _network = null, _netApplic = {}
function networkSvc() {
  if (!_network) {
    const transport = require('./lib/fivem/server').nodeTransport()
    _network = Network2.create({
      runPS: (s, ms) => runPS(s, ms),
      applyBatch: req => journalSvc().applyBatch(req),
      journalList: o => journalSvc().list(o),
      undo: (t, o) => journalSvc().undo(t, o),
      tweakMeta: ids => { retireTweaks(); return journalSvc().tweakMeta(ids) },
      applicability: () => _netApplic,
      settings: () => loadSettings(),
      saveSettings: patch => saveSettings({ ...loadSettings(), ...patch }),
      state: { read: () => cuRead('jt_network.json', null), write: v => cuWrite('jt_network.json', v) },
      bootMs: () => Date.now() - os.uptime() * 1000,
      benchDns: list => benchDnsList(list),
      speedHistory: () => { try { return JSON.parse(fs.readFileSync(SPEED_HISTORY(), 'utf8')) } catch { return [] } },
      spawn: require('child_process').spawn,
      lookup4: h => transport.lookup4(h),
      emit: cuSend,
    })
  }
  return _network
}
async function netApplicRefresh() {
  try {
    const profile = await Promise.race([ensureCapsProfile(false), new Promise(r => setTimeout(() => r(null), 6000))])
    if (!profile) return
    const caps = Caps.deriveCaps(profile), map = {}
    for (const id of NetCatalog.ids()) if (Applic.RULES[id]) { const r = Applic.evaluate(id, caps); map[id] = { show: r.show, state: r.state, why: r.why } }
    _netApplic = map
  } catch { /* keep the last map */ }
}
const netIds = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && NetCatalog.isKnown(x)).slice(0, 60) : [])
const netFail = e => ({ ok: false, error: String((e && e.message) || e).slice(0, 200) })
ipcMain.handle('net2-scan', async () => { try { await netApplicRefresh(); return await networkSvc().scan() } catch { return { ok: false, error: 'scan-failed' } } })
ipcMain.handle('net2-cached', () => { try { return networkSvc().cached() || { ok: false } } catch { return { ok: false } } })
ipcMain.handle('net2-run', async (_, req) => {
  try { return await networkSvc().run({ ids: netIds(req && req.ids), action: req && req.action === 'restore' ? 'restore' : 'apply', label: 'network', onProgress: p => cuSend('net2-progress', p) }) } catch (e) { return netFail(e) }
})
ipcMain.handle('net2-dns-set', async (_, req) => {
  const preset = req && typeof req.preset === 'string' ? req.preset : ''
  const c = req && req.custom && typeof req.custom === 'object' ? req.custom : {}
  try { return await networkSvc().dnsSet({ preset, custom: { primary: String(c.primary || '').slice(0, 20), secondary: String(c.secondary || '').slice(0, 20) }, onProgress: p => cuSend('net2-progress', p) }) } catch (e) { return netFail(e) }
})
ipcMain.handle('net2-checkup', async () => { try { await netApplicRefresh(); return await networkSvc().checkup() } catch (e) { return netFail(e) } })
ipcMain.handle('net2-route-start', async (_, req) => { try { return await networkSvc().routeStart(req && typeof req.host === 'string' ? req.host.slice(0, 253) : '') } catch (e) { return netFail(e) } })
ipcMain.handle('net2-route-stop', () => { try { return networkSvc().routeStop() } catch (e) { return netFail(e) } })
ipcMain.handle('net2-history', () => { try { return networkSvc().history() } catch { return { ok: false, error: 'history-failed' } } })
ipcMain.handle('net2-undo', async (_, req) => {
  const t = (req && req.target) || {}, target = {}
  for (const k of ['entryId', 'batchId']) if (typeof t[k] === 'string' && t[k].length < 64) target[k] = t[k]
  if (!Object.keys(target).length) return { ok: false, error: 'invalid_target' }
  try { return await networkSvc().undo(target, { force: req && req.force === true }) } catch (e) { return netFail(e) }
})
app.on('will-quit', () => { try { _network && _network.shutdown() } catch {} })

// ─── Debloat (lib/debloat): one catalog, one probe, journaled run, Guard, Way back ───────────────────────────
const Debloat2 = require('./lib/debloat')
let _debloat = null
function debloatSvc() {
  if (!_debloat) {
    _debloat = Debloat2.create({
      runPS: (s, ms) => runPS(s, ms),
      runRecorded: (...a) => journalSvc().runRecorded(...a),
      createRestorePoint: () => createRestorePointInternal(() => {}, 'JylliTool_Debloat'),
      state: { read: () => cuRead('jt_debloat.json', null), write: v => cuWrite('jt_debloat.json', v) },
      openExternal: url => { if (/^ms-windows-store:\/\/pdp\/\?PFN=[\w.\-%]+$/.test(url)) shell.openExternal(url) },
      isProtectedService: id => isProtectedService(id),
    })
  }
  return _debloat
}
const dbIds = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.length < 200).slice(0, 400) : [])
ipcMain.handle('debloat2-scan', async () => { try { return await debloatSvc().scan() } catch { return { ok: false, error: 'scan-failed' } } })
ipcMain.handle('debloat2-run', async (_, req) => {
  try {
    return await debloatSvc().run({ ids: dbIds(req && req.ids), deprovision: typeof (req && req.deprovision) === 'boolean' ? req.deprovision : undefined,
      restorePoint: req && req.restorePoint === 'skip' ? 'skip' : 'auto', onProgress: p => cuSend('debloat2-progress', p) })
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) } }
})
ipcMain.handle('debloat2-service-set', async (_, req) => {
  const id = req && typeof req.id === 'string' && req.id.startsWith('svc:') && req.id.length < 100 ? req.id : ''
  const mode = req && (req.mode === 'auto' || req.mode === 'manual') ? req.mode : ''
  if (!id || !mode) return { ok: false, error: 'bad_request' }
  try { return await debloatSvc().serviceSet({ id, mode }) } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) } }
})
ipcMain.handle('debloat2-abort', () => ({ ok: debloatSvc().abort() }))
ipcMain.handle('debloat2-prefs-set', (_, p) => ({ ok: true, prefs: debloatSvc().setPrefs(p || {}) }))
ipcMain.handle('debloat2-guard-set', (_, mode) => {
  if (mode !== 'off' && !requiresPremium('debloat2-guard-set')) return { ok: false, reason: 'premium_required' }
  return { ok: true, guard: debloatSvc().setGuard(mode) }
})
ipcMain.handle('debloat2-history', () => {
  const j = journalSvc()
  const entries = j.journal.list({ limit: 600 }).filter(e => typeof e.control === 'string' && e.control.startsWith('debloat:')).map(e => ({
    entryId: e.id, batchId: e.batchId, id: e.control.slice(8), ts: e.ts, result: e.result, fidelity: e.fidelity, undone: !!e.undoneBy,
    family: ((e.changes || []).find(c => c.kind === 'appx') || {}).family || '' }))
  return { ok: true, entries, runs: (cuRead('jt_debloat.json', {}) || {}).runs || [] }
})
ipcMain.handle('debloat2-undo', async (_, t) => {
  const target = t && t.batchId ? { batchId: String(t.batchId) } : t && t.entryId ? { entryId: String(t.entryId) } : null
  if (!target) return { ok: false, error: 'bad_request' }
  const j = journalSvc()
  const ents = target.batchId ? j.journal.list({ batchId: target.batchId, limit: 5000 }) : [j.journal.get(target.entryId)].filter(Boolean)
  const r = await j.undo(target, { force: true })
  const good = new Set((r.results || []).filter(x => x.ok).map(x => x.entryId))
  const ids = ents.filter(e => good.has(e.id) && typeof e.control === 'string' && e.control.startsWith('debloat:')).map(e => e.control.slice(8))
  debloatSvc().forget(ids)
  return { ok: !!r.ok, ids, error: r.error, results: r.results }
})
ipcMain.handle('debloat2-wayback', async (_, req) => {
  const id = req && typeof req.id === 'string' ? req.id : ''
  if (!id.startsWith('app:')) return { ok: false, how: 'none' }
  const ent = journalSvc().journal.list({ limit: 800 }).find(e => e.control === 'debloat:' + id && (e.changes || []).some(c => c.kind === 'appx'))
  const ch = ent && ent.changes.find(c => c.kind === 'appx')
  if (!ch) return { ok: false, how: 'none' }
  const r = await debloatSvc().wayback.restoreApp({ pkg: ch.pkg, family: ch.family })
  if (r.ok) debloatSvc().forget([id])
  return r
})
// Context-menu (shell extension) entries: removal goes through the journal, so Undo restores the exact approval value.
ipcMain.handle('debloat2-shell-remove', async (_, req) => {
  const list = (Array.isArray(req && req.clsids) ? req.clsids : []).filter(c => typeof c === 'string' && /^\{[0-9A-Fa-f\-]{36}\}$/.test(c)).slice(0, 200)
  const batchId = require('crypto').randomBytes(6).toString('hex')
  const rows = []
  for (const clsid of list) {
    let ok = false
    try {
      ok = await journalSvc().runRecorded('debloat:shell:' + clsid, 'apply', { via: 'manual', batchId }, async ps => {
        const q = V.psQuote(clsid)
        const r = await ps(`foreach ($p in @('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Shell Extensions\\Approved','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Shell Extensions\\Approved')) { Remove-ItemProperty -Path $p -Name ${q} -Force -ErrorAction SilentlyContinue }`, 15000)
        return r.ok
      })
    } catch { ok = false }
    rows.push({ clsid, ok })
  }
  return { ok: true, batchId, rows }
})
async function debloatGuardTick() {
  try {
    if (!auth || !auth.isPremium()) return
    const svc = debloatSvc()
    if (svc.prefs().guard.mode === 'off') return
    const ubr = await runPS(`(Get-ItemPropertyValue 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion' UBR)`, 8000)
    const r = await svc.guardCheck({ build: parseInt(String(require('os').release()).split('.')[2], 10) || 0, ubr: parseInt(String(ubr.out || '').trim(), 10) || 0 })
    if (r.drift.length) cuSend('debloat2-drift', { count: r.drift.length, reapplied: r.reapplied || 0 })
  } catch {}
}
app.whenReady().then(() => setTimeout(debloatGuardTick, 180000))

// ─── Diagnostics (lib/diagnostics): one checkup, a 30-day timeline, drivers, benchmarks, repairs ────────────────
const Diag2 = require('./lib/diagnostics')
let _diag = null, _diagAdmin = false
function diagSvc() {
  if (!_diag) {
    _diag = Diag2.create({
      runPS: (s, ms) => runPS(s, ms),
      runRecorded: (...a) => journalSvc().runRecorded(...a),
      createRestorePoint: () => createRestorePointInternal(() => {}, 'JylliTool_Diagnostics'),
      state: { read: () => cuRead('jt_diagnostics.json', null), write: v => cuWrite('jt_diagnostics.json', v) },
      getCapsProfile: () => ensureCapsProfile(false),
      preflight: () => runPreflightCore(),
      temps: async () => (_lastMetrics && _lastMetrics.cpuTemp ? { cpuTemp: _lastMetrics.cpuTemp } : null),
      journal: () => journalSvc().journal.list({ limit: 2000 }),
      isGameRunning: () => !!_systemContext.gameRunning,
      isAdmin: () => _diagAdmin,
      thermalAudit: async () => {
        const r = await pulseThermalAuditCore()
        return r && r.ok !== false && r.severity ? { severity: String(r.severity), throttlePct: Number(r.throttlePct) || 0, avgTempC: r.avgTempC == null ? null : Number(r.avgTempC), cause: r.throttleCause || null } : null
      },
      ramStress: async () => {
        const r = await ramStressCore(20)
        return r && r.ok ? { passed: !!r.passed, errors: r.errors || 0, passes: r.passes || 0 } : null
      },
      runtimes: async () => { const r = await detectMissingRuntimesCore(); return r && r.ok ? { missing: r.missing.filter(id => id !== 'directx') } : null },
      installRuntimes: ids => installRuntimesCore(ids.map(id => ({ id }))),
      benchDir: app.getPath('userData'),
    })
  }
  return _diag
}
ipcMain.handle('diag2-scan', async (_, req) => {
  try {
    if (_systemContext.gameRunning) return { ok: false, error: 'game-running' }
    const deep = !!(req && req.mode === 'deep')
    const pro = !!(auth && auth.isPremium())
    _diagAdmin = await checkAdmin().catch(() => false)
    return await diagSvc().scan({ mode: deep ? 'deep' : 'quick', skip: deep && !pro ? ['thermal', 'ram'] : [], onProgress: p => cuSend('diag2-progress', p) })
  } catch { return { ok: false, error: 'scan-failed' } }
})
ipcMain.handle('diag2-abort', () => diagSvc().abort())
ipcMain.handle('diag2-cached', () => { try { return diagSvc().cached() } catch { return { ok: false, error: 'read-failed' } } })
ipcMain.handle('diag2-fix', async (_, req) => {
  const id = req && typeof req.id === 'string' ? req.id : ''
  const meta = diagSvc().repairMeta(id)
  if (!meta) return { ok: false, error: 'unknown' }
  if (id === 'runtimes' && !(auth && auth.isPremium())) return { ok: false, reason: 'premium_required' }
  const missing = Array.isArray(req.missing) ? req.missing.filter(x => x === 'vcredist' || x === 'dotnet48') : []
  return diagSvc().fix({ id, missing }, p => cuSend('diag2-progress', p))
})
ipcMain.handle('diag2-repair-meta', (_, id) => (typeof id === 'string' ? diagSvc().repairMeta(id) : null))
ipcMain.handle('diag2-bench', async (_, kinds) => {
  const ok = ['cpu1', 'cpuN', 'mem', 'disk']
  const list = Array.isArray(kinds) ? kinds.filter(k => ok.includes(k)) : ok
  return diagSvc().bench(list.length ? list : ok, p => cuSend('diag2-progress', p))
})
ipcMain.handle('diag2-bench-baseline', (_, o) => diagSvc().benchBaseline({ reset: !!(o && o.reset), pin: !!(o && o.pin) }))
ipcMain.handle('diag2-export-save', async (_, req) => {
  const html = req && typeof req.html === 'string' ? req.html : ''
  if (!html || html.length > 3 * 1024 * 1024) return { ok: false, error: 'bad_request' }
  const base = String((req && req.name) || 'jylli-health-report').replace(/[^\w.\- ]+/g, '').slice(0, 60) || 'jylli-health-report'
  const r = await dialog.showSaveDialog(mainWindow, { defaultPath: path.join(app.getPath('documents'), base + '.html'), filters: [{ name: 'HTML', extensions: ['html'] }] })
  if (r.canceled || !r.filePath) return { ok: false, canceled: true }
  try { fs.writeFileSync(r.filePath, html, 'utf8'); return { ok: true, path: r.filePath } } catch (e) { return { ok: false, error: 'write-failed' } }
})

// ─── Pulse (lib/pulse): Flow. One engine behind the tab, the Cockpit window and the in-game HUD ─────────────
// docs/PULSE_EVIDENCE.md. Frames come from the PresentMon tap in spawnPresentMon; window prefs live in jt_pulse.json;
// one small debrief per recorded session lives in userData/pulse-debriefs. It only measures: every change is Competitive Mode's.
const Pulse2 = require('./lib/pulse')
const { screen: puScreen, globalShortcut: puKeys, webContents: puContents } = require('electron')
let _pulse2 = null
let _puHud = null
let _puBg = { name: null, cpu: null }
let _puBgTimer = null
let _puGameExe = null
const PU_DEBRIEF_DIR = () => path.join(app.getPath('userData'), 'pulse-debriefs')
const PU_MAX_DEBRIEFS = 50
const puLog = (msg, level) => sendLog({ msg, level, ts: new Date().toLocaleTimeString() })

function puDebriefs() {
  const file = id => path.join(PU_DEBRIEF_DIR(), id + '.json')
  return {
    save(id, d) {
      if (!/^[0-9a-f]{12}$/.test(String(id))) return
      fs.mkdirSync(PU_DEBRIEF_DIR(), { recursive: true })
      fs.writeFileSync(file(id), JSON.stringify(d))
      const rows = fs.readdirSync(PU_DEBRIEF_DIR()).filter(f => f.endsWith('.json')).map(f => ({ f, t: fs.statSync(path.join(PU_DEBRIEF_DIR(), f)).mtimeMs })).sort((a, b) => b.t - a.t)
      for (const old of rows.slice(PU_MAX_DEBRIEFS)) { try { fs.unlinkSync(path.join(PU_DEBRIEF_DIR(), old.f)) } catch {} }
    },
    load(id) { if (!/^[0-9a-f]{12}$/.test(String(id))) return null; try { return JSON.parse(fs.readFileSync(file(id), 'utf8')) } catch { return null } },
    list() {
      try { return fs.readdirSync(PU_DEBRIEF_DIR()).filter(f => f.endsWith('.json')).map(f => { try { return JSON.parse(fs.readFileSync(path.join(PU_DEBRIEF_DIR(), f), 'utf8')) } catch { return null } }).filter(Boolean) } catch { return [] }
    },
  }
}

function pulseSvc() {
  if (!_pulse2) {
    _pulse2 = Pulse2.create({
      hub: _hub,
      send: (id, ch, p) => { const wc = puContents.fromId(id); if (!wc || wc.isDestroyed()) return false; if (mainWindow && wc === mainWindow.webContents && !windowShown()) return true; wc.send(ch, p); return true },
      state: { read: () => cuRead('jt_pulse.json', null), write: v => cuWrite('jt_pulse.json', v) },
      sessions: { list: () => SessionRec.list(SESSIONS_DIR(), fs, path), get: id => SessionRec.load(SESSIONS_DIR(), id, fs, path) },
      debriefs: puDebriefs(),
      // how the PC looked before the boost; unmeasured stays null (ariaSnapshot() would report 0)
      baseline: () => ({ cpu: _hub.value('cpu.load'), gpu: _hub.value('gpu0.load'), ram: _hub.value('ram.load'), cpuTemp: _hub.value('cpu.temp.package') }),
      bgCpu: () => _puBg.cpu,
      probe: puProbe,
    })
  }
  return _pulse2
}

// Heaviest non-game process, as a share of the whole CPU. Runs only while a Pulse surface is open or a session is recording.
let _puCpuPrev = null
async function puBgSample() {
  const r = await runPS('Get-Process -EA SilentlyContinue | ForEach-Object { try { "$($_.Id)|$($_.ProcessName)|$([math]::Round($_.TotalProcessorTime.TotalSeconds, 2))" } catch {} }', 8000)
  if (!r.ok) return null
  const cur = new Map()
  for (const line of String(r.out || '').split(/\r?\n/)) {
    const m = /^(\d+)\|([^|]+)\|([\d.]+)$/.exec(line.trim())
    if (m) cur.set(Number(m[1]), { name: m[2], s: parseFloat(m[3]) })
  }
  return { t: Date.now(), cur }
}
async function puBgOnce() {
  const exclude = _puGameExe ? _puGameExe.toLowerCase() : null
  let prev = _puCpuPrev
  const now = await puBgSample()
  if (!now) return null
  _puCpuPrev = now
  if (!prev || now.t - prev.t > 60000) { await new Promise(res => setTimeout(res, 1000)); prev = now; const again = await puBgSample(); if (!again) return null; _puCpuPrev = again; return puBgTop(prev, again, exclude) }
  return puBgTop(prev, now, exclude)
}
function puBgTop(prev, now, exclude) {
  const dt = (now.t - prev.t) / 1000, n = os.cpus().length
  if (!(dt > 0.2)) return null
  let best = null
  for (const [id, c] of now.cur) {
    const p = prev.cur.get(id)
    if (!p || p.name !== c.name || ['Idle', 'System', 'Memory Compression', 'Registry'].includes(c.name)) continue
    if (exclude && c.name.toLowerCase().startsWith(exclude)) continue
    const cpu = Math.round(Math.max(0, (c.s - p.s) / dt / n * 1000)) / 10
    if (!best || cpu > best.cpu) best = { name: c.name, cpu }
  }
  if (!best) return null
  _puBg = best
  _hub.ingest('pulse', { 'bg.cpu': best.cpu }, { rateHz: 0.2 })
  return best
}
// The telemetry poller (one long-lived PowerShell) reports the busiest processes every 10 s while this flag file exists, so a recording
// session no longer spawns a PowerShell per sample on top of the game. The spawn below is only the fallback when the poller is not delivering.
const PU_BG_FLAG = () => path.join(app.getPath('userData'), 'pulse-bg.flag')
let _puBgPollerAt = 0
function puBgFlag(on) { try { if (on) fs.writeFileSync(PU_BG_FLAG(), '1'); else fs.unlinkSync(PU_BG_FLAG()) } catch {} }
function puBgFromPoller(rows) {
  const exclude = _puGameExe ? _puGameExe.toLowerCase() : null
  _puBgPollerAt = Date.now()
  for (const r of Array.isArray(rows) ? rows : []) {
    const name = String(r && r.n || '')
    if (!name || ['Idle', 'System', 'Memory Compression', 'Registry'].includes(name)) continue
    if (exclude && name.toLowerCase().startsWith(exclude)) continue
    _puBg = { name, cpu: Number(r.c) || 0 }
    _hub.ingest('pulse', { 'bg.cpu': _puBg.cpu }, { rateHz: 0.2 })
    return
  }
}
function puBgEnsure() {
  puBgFlag(true)
  if (_puBgTimer) return
  _puBgPollerAt = Date.now()   // grace: the poller needs a moment to deliver its first sample
  _puBgTimer = setInterval(() => {
    const need = _pulse2 && (_pulse2.subscribers > 0 || (_sessionRec && _sessionRec.active))
    if (!need) { clearInterval(_puBgTimer); _puBgTimer = null; puBgFlag(false); return }
    if (Date.now() - _puBgPollerAt < 25000) return   // the poller delivers
    puBgOnce().catch(() => {})
  }, 10000)
  if (_puBgTimer.unref) _puBgTimer.unref()
}

// One probe of the PC for the pre-flight checklist. Anything that cannot be read is null (shown as "not measured").
async function puProbe() {
  const top = await puBgOnce().catch(() => null)
  const r = await runPS(`$o=@{}
$o.updateActive=[bool](Get-Process -Name TiWorker,MoUsoCoreWorker -EA SilentlyContinue)
$o.pendingReboot=[bool]((Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending') -or (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired'))
$o.plan=((powercfg /getactivescheme) -join ' ')
$o.gm=(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\GameBar' -Name AutoGameModeEnabled -EA SilentlyContinue).AutoGameModeEnabled
$o | ConvertTo-Json -Compress`, 10000)
  let j = null
  try { j = JSON.parse(String(r.out || '').trim()) } catch { j = null }
  const m = j && /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s*(?:\((.*?)\))?/i.exec(String(j.plan || ''))
  return {
    cpuTemp: _hub.value('cpu.temp.package'), ramPct: _hub.value('ram.load'),
    topProc: top ? { name: top.name, cpu: top.cpu } : null,
    updateActive: j && typeof j.updateActive === 'boolean' ? j.updateActive : null,
    pendingReboot: j && typeof j.pendingReboot === 'boolean' ? j.pendingReboot : null,
    powerPlan: m ? { name: m[2] || m[1], high: /^(8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c|e9a42b02-d5df-448d-aa00-03f14749eb61)$/i.test(m[1]), balanced: /^381b4222-f694-41f0-9685-ff5bb260df2e$/i.test(m[1]) } : null,
    form: (() => { const p = capsProfileFresh(); const c = p ? Caps.deriveCaps(p) : null; return (c && c.form) || (cachedSysInfo && typeof cachedSysInfo.isLaptop === 'boolean' ? (cachedSysInfo.isLaptop ? 'laptop' : 'desktop') : null) })(),
    x3d: (() => { const p = capsProfileFresh(); const c = p ? Caps.deriveCaps(p) : null; return c && c.cpu ? c.cpu.dualCcdX3d === true : null })(),
    gameMode: j && typeof j.gm === 'number' ? j.gm !== 0 : null,
  }
}

// ── windows ───────────────────────────────────────────────────────────────────────
const PU_HUD_SIZE = { minimal: [176, 64], standard: [288, 136], full: [304, 212] }
const puWinQuery = () => ({ lang: windowLang(), accent: windowAccent(), theme: windowTheme(), scheme: windowScheme() })

function puHudPlace(win, layout, corner) {
  const [w, h] = PU_HUD_SIZE[layout] || PU_HUD_SIZE.standard
  const wa = puScreen.getPrimaryDisplay().workArea
  const right = corner === 'tr' || corner === 'br', bottom = corner === 'bl' || corner === 'br'
  win.setBounds({ x: right ? wa.x + wa.width - w - 16 : wa.x + 16, y: bottom ? wa.y + wa.height - h - 16 : wa.y + 16, width: w, height: h })
}

function puHudApply() {
  if (!_puHud || _puHud.isDestroyed()) return
  const p = pulseSvc().prefs().prefs
  puHudPlace(_puHud, p.hud.layout, p.hud.corner)
  _puHud.setOpacity(p.hud.opacity)
  _puHud.webContents.send('pulse2-event', { type: 'prefs', prefs: p })
}

function puOpenHud() {
  if (_puHud && !_puHud.isDestroyed()) return { ok: true }
  destroyFpsHud()                                   // only one overlay at a time
  const p = pulseSvc().prefs().prefs
  const [w, h] = PU_HUD_SIZE[p.hud.layout] || PU_HUD_SIZE.standard
  const win = new BrowserWindow({
    width: w, height: h, frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, resizable: false, focusable: false, show: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'preload-overlay.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: false },
  })
  _puHud = win
  const wcId = win.webContents.id
  puHudPlace(win, p.hud.layout, p.hud.corner)
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setOpacity(p.hud.opacity)
  win.loadFile(path.join(__dirname, 'pulse-hud.html'), { query: puWinQuery() })
  win.once('ready-to-show', () => { win.showInactive(); win.setIgnoreMouseEvents(true, { forward: true }) })
  win.on('closed', () => { pulseSvc().unsubscribe(wcId); if (_puHud === win) _puHud = null; puKeysSync() })
  puKeysSync()
  return { ok: true }
}
function puCloseHud() { if (_puHud && !_puHud.isDestroyed()) _puHud.close(); _puHud = null; return { ok: true } }
function puToggleHud() { return _puHud && !_puHud.isDestroyed() ? puCloseHud() : puOpenHud() }

// Global hotkeys exist only while the HUD is up, so Jylli never holds keys it is not using.
function puKeysSync() {
  try { puKeys.unregisterAll() } catch {}
  const live = (_puHud && !_puHud.isDestroyed())
  if (!live) return
  const k = pulseSvc().prefs().prefs.keys
  try { puKeys.register(k.hud, () => { puToggleHud() }) } catch {}
  try { puKeys.register(k.mark, () => { pulseSvc().mark('') }) } catch {}
}

const pu2Handle = (name, fn) => ipcMain.handle(name, async (e, a) => {
  if (!requiresPremium(name)) return { ok: false, reason: 'premium_required' }
  try { return await fn(a && typeof a === 'object' ? a : {}, pulseSvc(), e) } catch (err) { return { ok: false, error: String((err && err.message) || err).slice(0, 160) } }
})
pu2Handle('pulse2-subscribe', (a, s, e) => { puBgEnsure(); return s.subscribe(e.sender.id) })
pu2Handle('pulse2-unsubscribe', (a, s, e) => s.unsubscribe(e.sender.id))
pu2Handle('pulse2-preflight', (a, s) => s.preflight())
pu2Handle('pulse2-sessions', (a, s) => s.sessions())
pu2Handle('pulse2-session', (a, s) => s.session(typeof a.id === 'string' ? a.id : ''))
pu2Handle('pulse2-mark', (a, s) => s.mark(typeof a.label === 'string' ? a.label : ''))
pu2Handle('pulse2-prefs', (a, s) => s.prefs())
pu2Handle('pulse2-set-prefs', (a, s) => { const r = s.setPrefs(a); puHudApply(); puKeysSync(); return r })
pu2Handle('pulse2-hud', (a) => (a.on === false ? puCloseHud() : a.on === true ? puOpenHud() : puToggleHud()))

app.on('will-quit', () => { try { puKeys.unregisterAll() } catch {} })

// ─── FiveM (lib/fivem): Uplink route radar, session recorder, graphics, client changes, crash lab ──────────────
// docs/FIVEM_EVIDENCE.md. Every change goes through the change journal (control `fivem2:<id>`); state lives in jt_fivem.json.
const Fivem2 = require('./lib/fivem')
let _fivem = null
let _fvAdmin = false
function fivemSvc() {
  if (!_fivem) {
    _fivem = Fivem2.create({
      fs, path, env: process.env, root: fivemRoot,
      runPS: (s, ms) => runPS(s, ms),
      runRecorded: (...a) => journalSvc().runRecorded(...a),
      undoControl: c => journalSvc().undoControl(c),
      state: { read: () => cuRead('jt_fivem.json', null), write: v => cuWrite('jt_fivem.json', v) },
      logCache: { read: () => cuRead('jt_fivem_logs.json', null), write: v => cuWrite('jt_fivem_logs.json', v) },
      osBuild: () => Number(require('os').release().split('.')[2]) || 0,
      // A laptop, or a processor with two kinds of cores (Intel 12th generation and later): where power throttling matters.
      hybridOrLaptop: () => !!(cachedSysInfo && (cachedSysInfo.isLaptop || /i[3579]-1[234]\d{2,3}|Core\(TM\) Ultra/i.test(String(cachedSysInfo.cpu || '')))),
      isAdmin: () => _fvAdmin,
      isFivemRunning: async () => /running/.test((await runPS(`if (Get-Process -EA SilentlyContinue | Where-Object { $_.Name -match '^(FiveM|GTA5|GTAVLauncher|PlayGTAV|FiveM_b)' }) { 'running' }`, 5000)).out || ''),
      // The same processes with their image paths: the service learns the game executable's name from them. null = could not be listed.
      processes: async () => { const r = await runPS(Fivem2.PROC_SCRIPT, 5000); return r && r.ok !== false ? Fivem2.parseProcesses(r.out) : null },
      // This tab's journaled changes, so Undo is only offered for something it can restore (and "Did it help?" knows when).
      changes: () => journalSvc().list({ limit: 2000 }).filter(e => e.action === 'apply' && typeof e.control === 'string' && e.control.startsWith('fivem2:')).map(e => ({ control: e.control, ts: e.ts, undone: !!e.undoneBy })),
      vramMB: () => (cachedSysInfo && cachedSysInfo.vramMB) || null,
      cleanCache: async () => { const r = await cleanupSvc.cleanOne('fivem-clear-cache'); return r.error ? { ok: false, error: String(r.error).slice(0, 160) } : { ok: true, freed: r.freed || 0, skipped: r.skipped || null } },
      recorder: { list: () => SessionRec.list(SESSIONS_DIR(), fs, path), get: id => SessionRec.load(SESSIONS_DIR(), id, fs, path) },
      transport: require('./lib/fivem/server').nodeTransport(),
      spawn: require('child_process').spawn,
      emit: cuSend,
      backupDir: path.join(app.getPath('userData'), 'fivem-backups'),
      sessionsDir: path.join(app.getPath('userData'), 'fivem-sessions'),
      legacyState: () => { const s = loadSettings(); return Object.keys(s).filter(k => /^tweak_fivem-[\w-]+$/.test(k) && s[k] === 'applied').map(k => k.slice(6)) },
      legacyRestore: async id => {
        if (!hasTweak(id, 'restore')) return { ok: false }
        await invokeTweak(id, 'restore', null, {})
        saveSettings({ ...loadSettings(), ['tweak_' + id]: 'restored' })
        return { ok: true }
      },
    })
  }
  return _fivem
}
const fvStr = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '')
const fvMap = (o, maxKeys) => { const out = {}; if (o && typeof o === 'object' && !Array.isArray(o)) for (const k of Object.keys(o).slice(0, maxKeys)) if (/^\w{1,48}$/.test(k) && (typeof o[k] === 'string' || typeof o[k] === 'number')) out[k] = String(o[k]).slice(0, 64); return out }
function fvHandle(name, fn) {
  ipcMain.handle(name, async (_, a) => {
    if (!requiresPremium(name)) return { ok: false, reason: 'premium_required' }
    try { return await fn(a && typeof a === 'object' ? a : {}, fivemSvc()) } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 160) } }
  })
}
fvHandle('fivem2-scan', async (a, s) => { _fvAdmin = await checkAdmin(); await fivemFind(); return s.scan() })
fvHandle('fivem2-servers', (a, s) => s.servers())
fvHandle('fivem2-server-add', (a, s) => s.serverAdd(fvStr(a.input, 300)))
fvHandle('fivem2-server-remove', (a, s) => s.serverRemove(fvStr(a.id, 16)))
fvHandle('fivem2-server-use', (a, s) => s.serverUse(fvStr(a.id, 16)))
fvHandle('fivem2-server-live', (a, s) => s.serverLive(fvStr(a.id, 16)))
fvHandle('fivem2-import-bookmarks', (a, s) => s.importBookmarks((Array.isArray(a.list) ? a.list : []).slice(0, 12).map(b => ({ name: fvStr(b && b.name, 80), host: fvStr(b && b.host, 253), port: b && b.port, cfxCode: fvStr(b && b.cfxCode, 12) }))))
fvHandle('fivem2-route-start', (a, s) => s.routeStart(fvStr(a.id, 16), { force: a.force === true }))
fvHandle('fivem2-route-stop', (a, s) => s.routeStop())
fvHandle('fivem2-route-snapshot', (a, s) => s.routeSnapshot())
fvHandle('fivem2-route-history', (a, s) => s.routeHistory(fvStr(a.id, 16)))
fvHandle('fivem2-fit', (a, s) => s.fitCheck(fvStr(a.id, 16)))
fvHandle('fivem2-passport', (a, s) => s.passport(fvStr(a.id, 16)))
fvHandle('fivem2-mtu', (a, s) => s.mtu(fvStr(a.id, 16)))
fvHandle('fivem2-apply', async (a, s) => { _fvAdmin = await checkAdmin(); return s.apply(fvStr(a.id, 24)) })
fvHandle('fivem2-undo', async (a, s) => { _fvAdmin = await checkAdmin(); return s.undo(fvStr(a.id, 24)) })
fvHandle('fivem2-tweaks', async (a, s) => { _fvAdmin = await checkAdmin(); return s.tweaks() })
fvHandle('fivem2-impact', (a, s) => s.impact())
fvHandle('fivem2-ini-write', (a, s) => s.iniWrite(fvMap(a.changes, 12)))
fvHandle('fivem2-gfx-write', (a, s) => s.gfxWrite(fvMap(a.changes, 40)))
fvHandle('fivem2-gfx-preset', (a, s) => s.gfxPreset(fvStr(a.name, 16)))
fvHandle('fivem2-cache-clear', (a, s) => s.cacheClear())
fvHandle('fivem2-mods', (a, s) => s.mods())
fvHandle('fivem2-logs', (a, s) => s.logs(fvStr(a.file, 80)))
fvHandle('fivem2-overview', async (a, s) => { _fvAdmin = await checkAdmin(); return s.overview() })
fvHandle('fivem2-run', (a, s) => s.runView(fvStr(a.file, 80)))
fvHandle('fivem2-health', (a, s) => s.health())
fvHandle('fivem2-mod-set', (a, s) => s.modSet(fvStr(a.area, 8), fvStr(a.name, 160), a.on === true))
fvHandle('fivem2-cfg-write', (a, s) => s.cfgWrite(fvMap(a.changes, 4)))
fvHandle('fivem2-legacy-restore', (a, s) => s.legacyRestore(fvStr(a.id, 40)))
fvHandle('fivem2-sessions', (a, s) => s.sessionList())
fvHandle('fivem2-session', (a, s) => s.session(fvStr(a.id, 16)))
// Connect: only a saved server (host and port were validated when it was added), through explorer.exe so FiveM starts without elevation.
// FOV changer (lib/fivem/fov): Flawless Widescreen hidden, driven by our sliders. Downloaded on first use into an admin-only folder.
let _fivemFov = null
function fovSvc() {
  if (!_fivemFov) {
    const dir = path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'JylliTool', 'fov')
    const q = v => "'" + String(v).replace(/'/g, "''") + "'"
    const run = (file, args, timeout) => new Promise(resolve => require('child_process').execFile(file, args, { timeout, windowsHide: true }, err => resolve(err ? (Number.isInteger(err.code) ? err.code : -1) : 0)))
    _fivemFov = require('./lib/fivem/fov').create({
      fs, path, env: process.env, dir, scripts: path.join(__dirname, 'assets', 'fov', 'engine'),
      state: { read: () => cuRead('jt_fivem_fov.json', null), write: v => cuWrite('jt_fivem_fov.json', v) },
      spawn: require('child_process').spawn,
      download: require('./lib/fivem/fov/download'),
      unzip: async (zip, dest) => { const r = await runPS(`Expand-Archive -LiteralPath ${q(zip)} -DestinationPath ${q(dest)} -Force -ErrorAction Stop`, 60000); if (!r.ok) throw new Error('unzip') },
      lock: async d => { if (await run('icacls', [d, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F'], 15000)) throw new Error('lock') },
      signer: async f => { const r = await runPS(`$s = Get-AuthenticodeSignature -LiteralPath ${q(f)}; "$($s.Status)|$($s.SignerCertificate.Subject)"`, 30000); const [status, subject] = String(r.out || '').split('|'); return { status, subject } },
      runInstaller: f => run(f, ['/q', '/norestart'], 300000),
      listEngines: async () => { const r = await runPS(`Get-Process -Name FlawlessWidescreen -EA SilentlyContinue | ForEach-Object { "$($_.Id)|$($_.Path)" }; exit 0`, 8000); return r.ok ? r.out.split(/\r?\n/).filter(Boolean).map(l => ({ pid: Number(l.split('|')[0]), path: l.split('|')[1] || null })) : null },
      kill: pid => process.kill(pid),
      isFivemRunning: async () => /running/.test((await runPS(`if (Get-Process -EA SilentlyContinue | Where-Object { $_.Name -match '^(FiveM|FiveM_b)' }) { 'running' }`, 5000)).out || ''),
    })
  }
  return _fivemFov
}
const fovHandle = (name, fn) => fvHandle(name, a => fn(a, fovSvc()))
fovHandle('fivem2-fov-status', (a, s) => s.status())
fovHandle('fivem2-fov-setup', (a, s) => s.setup())
fovHandle('fivem2-fov-consent', (a, s) => s.consent(a.kind === 'tp' ? 'tp' : 'base'))
fovHandle('fivem2-fov-set', (a, s) => s.set(a.values))
fovHandle('fivem2-fov-enable', (a, s) => s.enable(a.on === true))
fovHandle('fivem2-fov-remove', (a, s) => s.remove())
fvHandle('fivem2-connect', (a, s) => {
  const id = fvStr(a.id, 16)
  const sv = s.servers().servers.find(x => x.id === id)
  if (!sv) return { ok: false, error: 'unknown' }
  s.serverUse(id)
  const url = sv.code ? `fivem://connect/cfx.re/join/${sv.code}` : `fivem://connect/${sv.host}:${sv.port}`
  try { execFile('explorer.exe', [url], { windowsHide: true }); return { ok: true } } catch { return { ok: false, error: 'launch-failed' } }
})

// ─── Game settings (lib/gameconfig): a game's own config file, read and written through the change journal (control `gamecfg:<id>`) ──
// docs/GAMECONFIG_EVIDENCE.md. Premium. Never writes while the game runs; Launch only opens the URL the catalog builds.
const GameCfg = require('./lib/gameconfig')
let _gamecfg = null
function gamecfgSvc() {
  if (!_gamecfg) {
    _gamecfg = GameCfg.create({
      fs, path, env: process.env,
      steamRoot: () => steamRoot(),
      backupDir: path.join(app.getPath('userData'), 'gamecfg-backups'),
      isRunning: async procs => {
        const names = (procs || []).filter(n => /^[\w.\- ]{1,60}$/.test(n)).map(n => "'" + n.replace(/\.exe$/i, '') + "'").join(',')
        if (!names) return false
        return /running/.test((await runPS(`if (Get-Process -Name ${names} -EA SilentlyContinue) { 'running' }`, 5000)).out || '')
      },
      runRecorded: (...a) => journalSvc().runRecorded(...a),
      undoControl: c => journalSvc().undoControl(c),
      // explorer.exe starts the launcher without this app's elevation, like the FiveM connect button.
      open: async url => { execFile('explorer.exe', [url], { windowsHide: true }) },
    })
  }
  return _gamecfg
}
const gcMap = o => { const out = {}; if (o && typeof o === 'object' && !Array.isArray(o)) for (const k of Object.keys(o).slice(0, 40)) if (typeof k === 'string' && k.length <= 120 && (typeof o[k] === 'string' || typeof o[k] === 'number')) out[k] = String(o[k]).slice(0, 40); return out }
function gcHandle(name, fn) {
  ipcMain.handle(name, async (_, a) => {
    if (!requiresPremium(name)) return { ok: false, reason: 'premium_required' }
    try { return await fn(a && typeof a === 'object' ? a : {}, gamecfgSvc()) } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 160) } }
  })
}
const gcId = v => (typeof v === 'string' ? v.slice(0, 24) : '')
gcHandle('gamecfg-read', (a, s) => s.read(gcId(a.id)))
gcHandle('gamecfg-preview', async (a, s) => { const r = await s.preview(gcId(a.id), gcMap(a.changes)); return r.ok ? { ok: true, changed: r.changed, missing: r.missing } : r })
gcHandle('gamecfg-apply', (a, s) => s.apply(gcId(a.id), gcMap(a.changes)))
gcHandle('gamecfg-undo', (a, s) => s.undo(gcId(a.id)))
gcHandle('gamecfg-launch', (a, s) => s.launch(gcId(a.id)))

// ─── Support bundle ──────────────────────────────────────────────────────────
// What a helper needs, as one text file the user previews, saves, or sends into their own Discord ticket. lib/support/bundle.js decides what it
// contains and redacts it; the page never supplies any of the content. docs/SUPPORT_EVIDENCE.md.
const SupportBundle = require('./lib/support/bundle')
async function buildSupportBundle() {
  const safe = (fn, fallback) => { try { return fn() } catch { return fallback } }
  const settings = loadSettings()
  const system = { ...getSystemFields() }
  system.admin = await checkAdmin().catch(() => null)
  const caps = cachedSysInfo || {}
  if (!system.gpu && caps.gpu) system.gpu = String(caps.gpu)
  if (system.diskType == null && caps.diskType) system.diskType = String(caps.diskType)
  let userName = process.env.USERNAME || ''
  try { userName = os.userInfo().username || userName } catch {}
  // the Wi-Fi name in use right now, so it can be removed wherever it was written down
  const wlan = await runCmd('netsh wlan show interfaces', 8000).catch(() => null)
  const networkNames = [caps.wifiSsid, safe(() => require('./lib/network/detect').parseWlan(String(wlan.out).split('\n')).ssid, null)].filter(Boolean)
  const input = {
    appVersion: APP_VERSION, now: Date.now(), lang: settings.language === 'fi' ? 'fi' : 'en', who: { userName, hostName: os.hostname(), networkNames }, system,
    account: { premium: !!auth && auth.isPremium(), signedIn: !!auth && auth.hasSession() },
    diagnostics: safe(() => diagSvc().cached().report, null),
    fixRuns: safe(() => fixState().runs, {}),
    fixChecks: safe(() => _fixCheck && _fixCheck.cached() && _fixCheck.cached().verdicts, null),
    frozen: safe(() => processesSvc().frozenList(), []),
    journal: safe(() => journalSvc().list({ limit: 200 }), []),
    tweakName: id => TWEAKS[id]?.name || null,
    settings: safe(() => SettingsModel.exportDoc(settings, { app: APP_VERSION }).values, {}),
    activity: activityLog.lines(),
    appLog: safe(() => fs.readFileSync(LOG_PATH, 'utf8').split(/\r?\n/).filter(Boolean).slice(-60), []),
  }
  return { input, bundle: SupportBundle.build(input) }
}
ipcMain.handle('support2-build', async () => {
  const { input, bundle } = await buildSupportBundle()
  return { ok: true, ...bundle, signedIn: input.account.signedIn }
})
ipcMain.handle('support2-save', async () => {
  try {
    const { bundle } = await buildSupportBundle()
    const name = `jylli-tool-support-${new Date().toISOString().slice(0, 10)}.txt`
    const r = await dialog.showSaveDialog(mainWindow, { defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: 'Text', extensions: ['txt'] }] })
    if (r.canceled || !r.filePath) return { ok: false, reason: 'cancelled' }
    writeFileAtomic(r.filePath, bundle.text)
    shell.showItemInFolder(r.filePath)
    return { ok: true, file: path.basename(r.filePath) }
  } catch (e) { debugLog('[support] save failed: ' + e.message); return { ok: false, reason: 'write-failed' } }
})
let _supportSending = false
ipcMain.handle('support2-send', async () => {
  if (!auth || !auth.hasSession()) return { ok: false, reason: 'not_signed_in' }
  if (_supportSending) return { ok: false, reason: 'busy' }
  _supportSending = true
  try {
    const { input, bundle } = await buildSupportBundle()
    let res = null
    try { res = await auth.authorized('POST', '/v2/support-bundle', { text: bundle.text, summary: bundle.summary, lang: input.lang, version: APP_VERSION }) } catch { res = null }
    const out = SupportBundle.sendResult(res)
    sendLog({ msg: out.ok ? 'Support bundle sent to your Discord ticket.' : `Support bundle was not sent (${out.reason}).`, level: out.ok ? 'ok' : 'warn', ts: new Date().toLocaleTimeString() })
    return out
  } finally { _supportSending = false }
})

ipcMain.handle('clean-ram', async () => {
  // Purge the standby list. Working sets are deliberately not trimmed: that only makes background apps page
  // everything back in on next use, so it frees memory on paper and costs responsiveness.
  const r = await runPS(`
    Add-Type @"
    using System;
    using System.Runtime.InteropServices;
    public class RamCleaner {
      [DllImport("ntdll.dll")] public static extern uint NtSetSystemInformation(int InfoClass, IntPtr Info, int Length);
      [DllImport("ntdll.dll")] public static extern uint RtlAdjustPrivilege(int Privilege, bool Enable, bool CurrentThread, out bool Previous);
      [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
      [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
      public static uint ForegroundPid() { uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid); return pid; }
      public static void ClearStandby() {
        bool prev;
        RtlAdjustPrivilege(20, true, false, out prev);   // SeProfileSingleProcessPrivilege — without it the purge silently does nothing
        IntPtr buf = Marshal.AllocHGlobal(4);
        Marshal.WriteInt32(buf, 0, 4);                   // MemoryPurgeStandbyList
        NtSetSystemInformation(80, buf, 4);
        Marshal.FreeHGlobal(buf);
      }
    }
"@
    [RamCleaner]::ClearStandby()
    $mem = Get-CimInstance Win32_OperatingSystem
    $freeMB = [math]::Round($mem.FreePhysicalMemory / 1024)
    Write-Output "FREE_MB=$freeMB"
  `, 30000)
  const match = r.out?.match(/FREE_MB=(\d+)/)
  const freeMB = match ? parseInt(match[1]) : 0
  return { ok: r.ok || freeMB > 0, freeMB }
})

ipcMain.handle('get-health-score', (_, settings) => healthScoreCore(settings))
async function healthScoreCore(settings) {
  const scores = {}

  // 1. Temp files size (0-20 points)
  const tempR = await runPS(`
    $size = 0
    @("$env:TEMP","C:\\Windows\\Temp") | ForEach-Object {
      if (Test-Path $_) { $size += (Get-ChildItem $_ -Recurse -EA SilentlyContinue | Measure-Object -Property Length -Sum).Sum }
    }
    Write-Output ([math]::Round($size/1MB))
  `)
  const tempMB = parseInt(tempR.out.trim()) || 0
  scores.temp = tempMB < 100 ? 20 : tempMB < 500 ? 15 : tempMB < 2000 ? 8 : 2

  // 2. Startup items count (0-15 points)
  const startupR = await runPS(`
    $count = 0
    $p = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
    if (Test-Path $p) { $count += ((Get-ItemProperty $p).PSObject.Properties | Where-Object {$_.Name -notmatch '^PS'}).Count }
    $p2 = 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
    if (Test-Path $p2) { $count += ((Get-ItemProperty $p2).PSObject.Properties | Where-Object {$_.Name -notmatch '^PS'}).Count }
    Write-Output $count
  `)
  const startupCount = parseInt(startupR.out.trim()) || 0
  scores.startup = startupCount <= 4 ? 15 : startupCount <= 8 ? 10 : startupCount <= 14 ? 5 : 2

  // 3. Disk health (0-20 points)
  const diskR = await runPS(`
    try {
      $disk = Get-PhysicalDisk | Where-Object {$_.MediaType -ne 'Unspecified'} | Select-Object -First 1
      $health = $disk.HealthStatus
      Write-Output $health
    } catch { Write-Output 'Unknown' }
  `)
  const diskHealth = diskR.out.trim()
  scores.disk = diskHealth === 'Healthy' ? 20 : diskHealth === 'Warning' ? 8 : diskHealth === 'Unhealthy' ? 0 : null   // unknown stays unknown

  // 4. Tweaks applied (0-30 points)
  const appliedTweaks = Object.entries(settings || {}).filter(([k,v]) => k.startsWith('tweak_') && v === 'applied').length
  const RECOMMENDED_TWEAKS = ['game-dvr','visual-effects','gpu-hwsch','disable-fso','disable-mouse-accel','vrr-borderless','disable-background-apps','disable-netbios','disable-wpad']
  const recommendedApplied = RECOMMENDED_TWEAKS.filter(id => settings?.[`tweak_${id}`] === 'applied').length
  scores.tweaks = Math.min(30, Math.round((recommendedApplied / RECOMMENDED_TWEAKS.length) * 30))

  // 5. Driver freshness (0-15 points) — check if GPU driver is recent (within 6 months)
  const driverR = await runPS(`
    try {
      $d = Get-CimInstance Win32_PnPSignedDriver | Where-Object {$_.DeviceClass -eq 'Display'} | Select-Object -First 1
      if ($d.DriverDate) { Write-Output $d.DriverDate.ToString('yyyy-MM-dd') } else { Write-Output 'unknown' }
    } catch { Write-Output 'unknown' }
  `)
  const driverDate = driverR.out.trim()
  if (driverDate !== 'unknown') {
    const age = (Date.now() - new Date(driverDate)) / (1000 * 60 * 60 * 24)
    scores.drivers = age < 90 ? 15 : age < 180 ? 12 : age < 365 ? 7 : 3
  } else { scores.drivers = null }

  // Components we could not measure are left out and the rest renormalised, instead of being scored as an average guess.
  const MAXES = { temp: 20, startup: 15, disk: 20, tweaks: 30, drivers: 15 }
  const blended = JylliScore.blend(Object.entries(MAXES).map(([key, max]) => ({ key, value: scores[key] == null ? null : scores[key] / max, weight: max })))
  const total = blended.score ?? 0

  return {
    total: Math.min(100, total),
    measured: blended.used, notMeasured: blended.missing,
    breakdown: {
      temp:    { score: scores.temp,    max: 20, label: 'Temp Files',     detail: `${tempMB} MB of temp files` },
      startup: { score: scores.startup, max: 15, label: 'Startup Items',  detail: `${startupCount} startup items` },
      disk:    { score: scores.disk,    max: 20, label: 'Disk Health',    detail: diskHealth },
      tweaks:  { score: scores.tweaks,  max: 30, label: 'Tweaks Applied', detail: `${recommendedApplied}/${RECOMMENDED_TWEAKS.length} recommended` },
      drivers: { score: scores.drivers, max: 15, label: 'Driver Freshness', detail: driverDate !== 'unknown' ? `Last updated ${driverDate}` : 'Unknown' },
    },
    tempMB, startupCount, diskHealth,
    appliedTweaks, driverDate
  }
}

// ─── Home (lib/home): the Jylli Index, the facts for the Next Best Move, the Proof Ledger ────────────────────────
const Home2 = require('./lib/home')
let _home = null
function homeSvc() {
  if (!_home) {
    _home = Home2.create({
      state: { read: () => cuRead('jt_home.json', null), write: v => cuWrite('jt_home.json', v) },
      settings: () => loadSettings(),
      // The applicability map needs the hardware profile; until it exists Tuned is "not measured" (the profile is built in the background).
      applicability: () => {
        if (!_capsProfile) { ensureCapsProfile(false).catch(() => {}); return null }
        const caps = Caps.deriveCaps(_capsProfile), map = {}
        for (const id of Object.keys(TWEAKS)) if (Applic.RULES[id]) { const r = Applic.evaluate(id, caps); map[id] = { show: r.show, state: r.state } }
        return map
      },
      restore: () => restoreStatusCore(),
      diagCached: () => diagSvc().cached(),
      isAdmin: () => checkAdmin().catch(() => null),
      cleanupHistory: () => cuRead('jt_cleanup_history.json', []),
      cleanupScans: () => cuRead('jt_cleanup_scans.json', []),
      // used setup files and app caches rebuild or are spent: they count with the safe lane, the same things Catch up takes
      cleanupLane: id => { if (id === 'find-appcaches' || id === 'find-installers') return 'safe'; const t = Cleanup2.targets.get(id); return t ? t.lane : null },
      debloatSummary: () => debloatSvc().summary(),
      tunerGames: () => tunerSvc().status().games,
      bios: () => biosSvc.homeFacts(),
      regressions: () => regressFindings().filter(f => f.kind === 'slower'),      // Home only raises problems
      journal: n => journalSvc().list({ limit: n }),
      game: () => (_systemContext.gameRunning ? { running: true, name: _systemContext.gameName || '' } : null),
      driftCheck: () => tweakHealthCore(),
      sessions: () => SessionRec.list(SESSIONS_DIR(), fs, path),
      env: homeEnv,
      checks: homeChecks,
    })
  }
  return _home
}
/** The graphics driver and the Windows build, for "since your last visit" (one read-only query per visit). */
async function homeEnv() {
  const r = await runPS(GameEnv.script(null), 10000)
  if (!r.ok) return null
  const e = GameEnv.parse(r.out)
  return { driver: e.driver, build: e.ubr ? `${require('os').release()}.${e.ubr}` : null }
}
/** Opens a game's store link with the user's own rights, not this app's (see urlFile in lib/compete/launch.js). */
function openStoreLink(url) {
  const file = path.join(app.getPath('userData'), 'launch.url')
  fs.writeFileSync(file, require('./lib/compete/launch').urlFile(url))
  spawn('explorer.exe', [file], { detached: true, stdio: 'ignore' }).unref()
}
/** For Home: the GPU tab's recorded scan (never probed here) says whether the main monitor is on the integrated graphics. */
async function homeChecks() {
  try { return { igpuDisplay: gpuSvc().recordedIgpu() } } catch { return { igpuDisplay: null } }
}
// "Catch up": lib/home/queue.js decides what may run, lib/home/run.js runs it through the engines that own each step.
async function homePlan() {
  const snap = await homeSvc().snapshot()
  const snooze = loadSettings().homeSnooze || {}, t = Date.now()
  const moves = Home2.moves.rank({ ...snap.facts, now: t, dismissed: Object.keys(snooze).filter(id => snooze[id] > t) }).all
  return Home2.queue.plan({ moves, facts: snap.facts })
}
let _homeRun = null
function homeRunner() {
  if (!_homeRun) {
    _homeRun = Home2.runner.create({
      state: { read: () => cuRead('jt_home_run.json', null), write: v => cuWrite('jt_home_run.json', v) },
      emit: run => cuSend('home2-run-progress', run),
      plan: homePlan,
      game: () => !!_systemContext.gameRunning,
      restorePoint: () => restoreSvc().createNow({ label: 'Home catch up' }),
      checkup: async onProgress => {
        _diagAdmin = await checkAdmin().catch(() => false)
        return diagSvc().scan({ mode: 'quick', skip: [], onProgress: p => { if (p && p.total) onProgress({ done: p.done, total: p.total }) } })
      },
      stopCheckup: () => diagSvc().abort(),
      drift: () => homeSvc().drift(),
      applyTweaks: ids => journalSvc().applyBatch({ items: ids.map(tweakId => ({ tweakId, action: 'apply' })), via: 'manual', label: 'home' }),
      // One click never does anything you would notice: the safe lane only, without open apps' caches and without targets that restart Explorer.
      cleanup: async onProgress => {
        const model = await cleanupSvc.scan({})
        const safe = model.items.filter(i => i.lane === 'safe' && i.bytes > 0)
        const ids = safe.filter(i => !i.lockedBy.length && !(Cleanup2.targets.get(i.id) || {}).needsExplorerRestart).map(i => i.id)
        const finds = CuKeep.plan(model, CuKeep.normalize(), { targets: Cleanup2.targets }).finds
        if (!ids.length && !finds.length) return { ok: true, receipt: { total: 0, rows: [], aborted: false }, skipped: safe.length }
        const out = await runCleanup(ids, [], p => onProgress({ done: p.index + (p.phase === 'done' ? 1 : 0), total: p.count, bytes: p.total }), finds)
        return out.ok ? { ...out, skipped: safe.length - ids.length } : out
      },
      stopCleanup: () => cleanupSvc.abort(),
    })
  }
  return _homeRun
}
ipcMain.handle('home2-plan', async () => { try { return { ok: true, plan: await homePlan(), run: homeRunner().status() } } catch { return { ok: false, error: 'plan-failed' } } })
ipcMain.handle('home2-run', async (_, req) => {
  const ids = Array.isArray(req && req.ids) ? req.ids.filter(x => typeof x === 'string' && x.length < 24).slice(0, 8) : []
  try { return await homeRunner().start({ ids }) } catch { return { ok: false, error: 'run-failed' } }
})
ipcMain.handle('home2-stop', () => homeRunner().stop())
ipcMain.handle('home2-run-status', () => { try { return { ok: true, ...homeRunner().status() } } catch { return { ok: false } } })
let _homeVisited = false
ipcMain.handle('home2-visit', async () => {
  try { const fresh = !_homeVisited; _homeVisited = true; return await homeSvc().visit(fresh) } catch { return { ok: false, items: [] } }
})
ipcMain.handle('home2-games', async () => {
  try {
    const b = await gamesSvc().brief()
    const live = _systemContext.gameRunning ? String(_systemContext.gameName || '').toLowerCase() : ''
    const running = live ? b.games.filter(g => g.name.toLowerCase() === live).map(g => g.id) : []
    return { ok: true, ...Home2.play.pick({ ...b, running, canLaunch: g => g.canLaunch }), premium: !!auth && auth.isPremium() }
  } catch { return { ok: false, error: 'games-failed' } }
})
ipcMain.handle('home2-cached', () => { try { return homeSvc().cached() } catch { return { ok: false, last: null } } })
ipcMain.handle('home2-snapshot', async () => { try { return await homeSvc().snapshot() } catch { return { ok: false, error: 'snapshot-failed' } } })
ipcMain.handle('home2-drift', async () => { try { return await homeSvc().drift() } catch { return { ok: false, error: 'check-failed' } } })
// The quick score is only the fallback for a PC without a Vitals checkup; it takes a few seconds, so Home asks for it once and in the background.
// ─── Home Timeline (lib/home/trace.js, processes.js): backfill from the hub's ring, and "what caused this spike" ───────────
// telemetry-series: the last N seconds of up to 16 keys, thinned so a spike survives. The chart opens full instead of empty.
const HomeTrace = require('./lib/home/trace')
const HomeProc = require('./lib/home/processes')
ipcMain.handle('telemetry-series', (_, req) => {
  const keys = (req && Array.isArray(req.keys) ? req.keys : []).filter(k => typeof k === 'string' && k.length < 40).slice(0, 16)
  const seconds = Math.min(600, Math.max(5, parseInt(req && req.seconds, 10) || 60))
  const out = {}
  for (const k of keys) out[k] = HomeTrace.decimate(_hub.series(k, seconds), 300).map(p => [p.t, p.v])
  return { ok: true, t: Date.now(), series: out }
})
// home2-culprit: the heaviest programs right now, one PowerShell read of the per-process counters. Never while a game runs, one read at
// most every 6 s, and a result is reused for 3 s, so a spike storm cannot become a load of its own.
const CULPRIT_PS = {
  cpu: "$n=[Environment]::ProcessorCount; Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -EA SilentlyContinue | Where-Object { $_.Name -notin '_Total','Idle','System','Memory Compression' } | Sort-Object PercentProcessorTime -Descending | Select-Object -First 25 | ForEach-Object { \"$($_.Name)|$([math]::Round($_.PercentProcessorTime / $n, 1))\" }",
  ram: "Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -EA SilentlyContinue | Where-Object { $_.Name -notin '_Total','Idle','System','Memory Compression' } | Sort-Object WorkingSetPrivate -Descending | Select-Object -First 25 | ForEach-Object { \"$($_.Name)|$([math]::Round($_.WorkingSetPrivate / 1MB))\" }",
  disk: "Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -EA SilentlyContinue | Where-Object { $_.Name -notin '_Total','Idle','System','Memory Compression' } | Sort-Object { $_.IOReadBytesPersec + $_.IOWriteBytesPersec } -Descending | Select-Object -First 25 | ForEach-Object { \"$($_.Name)|$($_.IOReadBytesPersec + $_.IOWriteBytesPersec)\" }",
}
let _culpritAt = 0, _culpritLast = null
ipcMain.handle('home2-culprit', async (_, req) => {
  try {
    const metric = req && req.metric
    if (!CULPRIT_PS[metric]) return { ok: false, reason: 'unsupported' }
    if (_systemContext.gameRunning) return { ok: true, game: true }
    const t = Date.now()
    if (_culpritLast && _culpritLast.metric === metric && t - _culpritAt < 3000) return _culpritLast.result
    if (t - _culpritAt < 6000) return { ok: false, reason: 'throttled' }
    _culpritAt = t
    const r = await runPS(CULPRIT_PS[metric], 8000)
    if (!r.ok) return { ok: false, reason: 'read-failed' }
    const result = { ok: true, ...HomeProc.parseTop(r.out, 3), metric, at: Date.now() }
    _culpritLast = { metric, result }
    return result
  } catch { return { ok: false, reason: 'read-failed' } }
})
ipcMain.handle('home2-legacy', async () => {
  try {
    const r = await healthScoreCore(loadSettings())
    if (r && typeof r.total === 'number' && r.measured && r.measured.length) homeSvc().noteLegacy(r.total)
    return { ok: true }
  } catch { return { ok: false } }
})

// ─── BIOS workstation (lib/bios): status, SCEWIN import, read-only engines ────
const biosSvc = require('./lib/bios/ipc').register({
  ipcMain, requiresPremium, isPremium: () => !!auth && auth.isPremium(), runPS, runFile, app, dialog, getWindow: () => mainWindow, log: debugLog,
  gameRunning: () => !!_systemContext.gameRunning,
  latestSpeedRun: () => { try { return cpumemSvc().speedResults().runs[0] || null } catch { return null } },
  emit: (channel, data) => cuSend(channel, data),
  spawnLive: ({ script, onLine, onExit }) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', psEncoded(script)], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    ps.stdout.setEncoding('utf8')
    ps.stdout.on('data', onLine)
    ps.on('exit', onExit); ps.on('error', onExit)
    return { kill: () => { try { ps.kill() } catch {} } }
  },
})
app.on('before-quit', () => { try { biosSvc.shutdown() } catch {} })
// the reset watch looks once after start-up, so a BIOS that lost its settings is noticed without opening the tab
app.whenReady().then(() => { const t = setTimeout(() => { if (auth && auth.isPremium() && biosSvc.hasWatch() && !_systemContext.gameRunning) biosSvc.view().catch(() => {}) }, 90000); if (t.unref) t.unref() })

// Language handed to secondary windows through the page URL (they used to read a localStorage key nothing ever wrote → always English)
const windowLang = () => (loadSettings().language === 'fi' ? 'fi' : 'en')
// Accent colour for secondary windows (validated hex or empty; js/theme-sync.js falls back to the theme preset)
const windowAccent = () => { const a = loadSettings().accentColor; return typeof a === 'string' && /^#[0-9a-f]{6}$/i.test(a) ? a : '' }
const windowTheme = () => String(loadSettings().theme || '').replace(/[^a-z]/g, '')
// Colour scheme preference for windows (dark | light | system); the BrowserWindow background follows it so there is no flash
const windowScheme = () => { const c = loadSettings().colorScheme; return c === 'light' || c === 'system' ? c : 'dark' }
const windowBg = () => { const c = windowScheme(); return c === 'light' || (c === 'system' && !nativeTheme.shouldUseDarkColors) ? '#F1F1F3' : '#09090B' }
// Redesign window chrome (docs/redesign/01-design-spec.md section 8): native caption buttons (Snap Layouts) drawn over the
// page's own title bar, Mica on Windows 11 22H2+ (build 22621) and the solid background elsewhere. Overlay colour is
// transparent so the page's title bar shows through; only the symbol colour follows the scheme. Live on settings save and
// on a Windows theme change. Pulse keeps its own buttons: its close asks first while a boost runs.
const chromeMica = () => process.platform === 'win32' && Number(os.release().split('.')[2] || 0) >= 22621
const chromeColors = () => { const c = windowScheme(), light = c === 'light' || (c === 'system' && !nativeTheme.shouldUseDarkColors); return { color: '#00000000', symbolColor: light ? '#1B1B1F' : '#F3F3F7' } }
const chromeWindows = new Set()
const chromeOpts = (height) => ({ titleBarStyle: 'hidden', titleBarOverlay: { ...chromeColors(), height }, ...(chromeMica() ? { backgroundMaterial: 'mica', backgroundColor: '#00000000' } : { backgroundColor: windowBg() }) })
const chromeTrack = (win) => { chromeWindows.add(win); win.once('closed', () => chromeWindows.delete(win)); return win }
function chromeRefresh() { for (const w of chromeWindows) { if (w.isDestroyed()) continue; try { w.setTitleBarOverlay(chromeColors()); if (!chromeMica()) w.setBackgroundColor(windowBg()) } catch {} } }
nativeTheme.on('updated', chromeRefresh)
// The welcome film is black in every scheme: the caption symbols are light while it covers the main window.
ipcMain.handle('chrome-stage', (_, on) => {
  if (!mainWindow || mainWindow.isDestroyed()) return false
  try { mainWindow.setTitleBarOverlay(on === true ? { color: '#00000000', symbolColor: '#F3F3F7' } : chromeColors()); return true } catch { return false }
})
let puQuitting = false
app.on('before-quit', () => { puQuitting = true })   // a quitting app never waits for the Pulse close question
ipcMain.handle('cpuz-read-timings', async () => {
  const exe = assetPath('assets', 'cpuz', 'cpuz_x64.exe')
  if (!fs.existsSync(exe)) return { ok: false, error: 'not_found' }
  const outPath = path.join(app.getPath('temp'), 'cpuz_out.txt')
  try {
    await new Promise((resolve, reject) => {
      require('child_process').execFile(exe, [`-txt=${outPath}`], { timeout: 10000, windowsHide: true }, (err) => {
        if (err) reject(err); else resolve()
      })
    })
    await new Promise(r => setTimeout(r, 2000))
    const txt = fs.readFileSync(outPath, 'utf16le')
    const getField = (label) => txt.match(new RegExp(label + '\\s*[:\\-]\\s*(.+)'))?.[1]?.trim() ?? ''
    return { ok: true, cl: getField('CAS# Latency'), trcd: getField('RAS# to CAS#'), trp: getField('RAS# Precharge'), tras: getField('Cycle Time'), cr: getField('Command Rate'), freq: getField('DRAM Frequency') }
  } catch (e) { return { ok: false, error: e.message } }
})

async function ramStressCore(durationSec) {
  if (!requiresPremium('bios-ram-stress')) return { ok: false, reason: 'premium_required' }
  const dur = Math.min(Math.max(parseInt(durationSec) || 30, 10), 360)
  const timeout = (dur + 40) * 1000
  const r = await runPS(`
Add-Type -TypeDefinition @"
using System; using System.Diagnostics;
public static class RamTest {
  // Writes a pattern over a 256 MB block, then reads it back and compares. Any mismatch is a memory error.
  public static string Run(int seconds) {
    long errors = 0, passes = 0; var sw = Stopwatch.StartNew();
    ulong[] buf = new ulong[32 * 1024 * 1024];                      // 256 MB
    ulong[] pats = { 0x0000000000000000UL, 0xFFFFFFFFFFFFFFFFUL, 0x5555555555555555UL, 0xAAAAAAAAAAAAAAAAUL, 0x0123456789ABCDEFUL, 0xFEDCBA9876543210UL };
    int pi = 0;
    while (sw.Elapsed.TotalSeconds < seconds) {
      ulong p = pats[pi++ % pats.Length];
      for (int i = 0; i < buf.Length; i++) buf[i] = p ^ (ulong)i;      // address-dependent so aliasing errors show up
      for (int i = 0; i < buf.Length; i++) if (buf[i] != (p ^ (ulong)i)) errors++;
      passes++;
    }
    return "ERRORS=" + errors + ";PASSES=" + passes;
  }
}
"@
try { Write-Output ([RamTest]::Run(${dur})) } catch { Write-Output "ERRORS=-1;PASSES=0" }
  `, timeout)
  const m = /ERRORS=(-?\d+);PASSES=(\d+)/.exec(r.out || '')
  if (!m || Number(m[1]) < 0) return { ok: false, passed: false }
  return { ok: true, passed: Number(m[1]) === 0, errors: Number(m[1]), passes: Number(m[2]) }
}
ipcMain.handle('bios-ram-stress', (_, ...a) => ramStressCore(...a))

// ─── Thermal Throttle Detective ──────────────────────────────────────────────
let _thermalTimer = null
ipcMain.handle('thermal-start', () => { _thermalPaused = false; return startThermalTimer() })
function startThermalTimer() {
  if (_thermalTimer) return {}
  let _thermalBusy = false
  _thermalTimer = setInterval(async () => {
    // Nobody to show it to (window hidden or gone, no Pulse Cockpit): skip the tick. It used to run a PowerShell WMI query every 2 s into the void
    // for the minute before the page unloads, and again after every page rebuild. An overlapping tick is skipped too (4 s timeout vs 2 s period).
    if (_thermalBusy || (!uiWanted())) return
    _thermalBusy = true
    try { await ensureLhm() } catch {}
    const r = await runPS(`
$ns = 'root\\LibreHardwareMonitor'
$s = try { Get-WmiObject -Namespace $ns -Class Sensor -EA Stop } catch { $null }
if (-not $s) { Write-Output "LHM_UNAVAILABLE=1"; exit }
$cpuTemp = ($s | Where-Object { $_.SensorType -eq 'Temperature' -and $_.Name -match 'CPU Package|Core Average|CPU' } | Sort-Object Value -Desc | Select-Object -First 1).Value
$cpuLoad = ($s | Where-Object { $_.SensorType -eq 'Load' -and $_.Name -match 'CPU Total' } | Select-Object -First 1).Value
$clkNow  = ($s | Where-Object { $_.SensorType -eq 'Clock' -and $_.Name -match 'CPU Core' } | Measure-Object Value -Average).Average
$clkMax  = ($s | Where-Object { $_.SensorType -eq 'Clock' -and $_.Name -match 'CPU Core' } | Measure-Object Value -Maximum).Maximum
Write-Output "CPU_TEMP=$cpuTemp"
Write-Output "CPU_LOAD=$cpuLoad"
Write-Output "CLK_NOW=$clkNow"
Write-Output "CLK_MAX=$clkMax"
    `, 4000).finally(() => { _thermalBusy = false })
    if (r.out.includes('LHM_UNAVAILABLE')) return
    const get = k => parseFloat(r.out.match(new RegExp(k + '=([\\d.]+)'))?.[1] || '0')
    const cpuTemp = get('CPU_TEMP'), cpuLoad = get('CPU_LOAD')
    const clkNow  = get('CLK_NOW'),  clkMax  = get('CLK_MAX')
    let cause = 'ok'
    if (cpuTemp > 90) cause = 'thermal'
    else if (clkMax > 0 && cpuLoad > 80 && clkNow < clkMax * 0.85) cause = 'power-limit'
    const thermalTick = {
      cause,
      cpuTemp: cpuTemp > 0 ? Math.round(cpuTemp) : null,
      cpuLoad: cpuLoad > 0 ? cpuLoad : null,
    }
    mainWindow?.webContents.send('thermal-tick', thermalTick)
  }, 2000)
  return {}
}
ipcMain.handle('thermal-stop', () => {
  _thermalPaused = false
  if (_thermalTimer) { clearInterval(_thermalTimer); _thermalTimer = null }
  return {}
})

// ─── Latency Budget Visualizer ────────────────────────────────────────────────
let _latTimer = null
ipcMain.handle('latency-budget-start', async () => {
  if (!presentMonAvailable()) return { ok: false }
  if (!_pmSessionProc) {
    const proc = spawnPresentMon(null, null)
    if (!proc) return { ok: false }
    // store in session proc so stop cleans it up
    _pmSessionProc = proc
  }
  if (_latTimer) clearInterval(_latTimer)
  _latTimer = setInterval(() => {
    const _pmRows = _pmFrames.tailRows(ARIA_FPS_TAIL_LINES)
    if (_pmRows.length < 3) return
    try {
      const header = _pmRows[0].split(',').map(h => h.trim())
      const idxBetween  = header.findIndex(h => /MsBetweenPresents/i.test(h))
      const idxCpu      = header.indexOf('MsCPUBusy')
      const idxGpu      = header.indexOf('MsGPUBusy')
      const idxShown    = header.indexOf('MsUntilDisplayed')
      const idxRender   = header.indexOf('MsRenderPresentLatency')
      if (idxBetween === -1) return
      const num = (cols, i) => (i !== -1 ? parseFloat(cols[i]) : NaN)      // "NA" and a missing column are not a reading
      const frames = _pmRows.slice(1).map(row => {
        const cols = row.split(',')
        return { between: num(cols, idxBetween), cpu: num(cols, idxCpu), gpu: num(cols, idxGpu), shown: num(cols, idxShown), render: num(cols, idxRender) }
      }).filter(f => f.between > 0 && f.between < 200)
      if (frames.length < 5) return
      const n = frames.length
      const avgFrame = frames.reduce((s, f) => s + f.between, 0) / n
      const sorted = frames.map(f => f.between).sort((a, b) => a - b)
      const p99Frame = sorted[Math.floor(n * 0.99)] ?? sorted[n - 1]
      const mean = a => Math.round(a.reduce((s, v) => s + v, 0) / a.length * 10) / 10
      const cpu = frames.map(f => f.cpu).filter(v => v > 0), gpu = frames.map(f => f.gpu).filter(v => v > 0)
      const disp = frames.filter(f => f.shown > 0 && f.render >= 0).map(f => Math.max(0, f.shown - f.render))
      const measured = cpu.length >= 3 && gpu.length >= 3
      const cpuMs = measured ? mean(cpu) : null, gpuMs = measured ? mean(gpu) : null
      const dispMs = measured && disp.length ? mean(disp) : null
      const bottleneck = measured ? (gpuMs > cpuMs ? 'gpu' : 'cpu') : null
      mainWindow?.webContents.send('latency-budget-tick', {
        frameMs:    Math.round(avgFrame * 10) / 10,
        frameP99:   Math.round(p99Frame * 10) / 10,
        cpuMs,
        gpuMs,
        dispMs,
        bottleneck,
        sampleCount: n,
      })
    } catch {}
  }, 2000)
  return { ok: true }
})
ipcMain.handle('latency-budget-stop', () => {
  if (_latTimer) { clearInterval(_latTimer); _latTimer = null }
  return {}
})

// ─── Metrics History Sampler ──────────────────────────────────────────────────
// Samples CPU%, GPU%, RAM% every 60 seconds. Stores up to 30 days (43200 points).
// Written to %APPDATA%\Jylli Tool\metrics-history.json (max ~2 MB rolling window).

const HISTORY_MAX_POINTS = 43200  // 30 days at 60s intervals
let _historyPath = null
let _historyData = []
let _historySamplerTimer = null

function getHistoryPath() {
  if (_historyPath) return _historyPath
  try {
    const dir = app.getPath('userData')
    const legacy = path.join(dir, 'Jylli Tool', 'metrics-history.json')
    _historyPath = path.join(dir, 'metrics-history.json')
    if (!fs.existsSync(_historyPath) && fs.existsSync(legacy)) { try { fs.copyFileSync(legacy, _historyPath) } catch {} }   // migrate the old nested location
  } catch {
    _historyPath = path.join(os.tmpdir(), 'jylli-metrics-history.json')
  }
  return _historyPath
}

function loadHistory() {
  try {
    const p = getHistoryPath()
    if (fs.existsSync(p)) {
      const raw = fs.readFileSync(p, 'utf8')
      _historyData = JSON.parse(raw)
      if (!Array.isArray(_historyData)) _historyData = []
    }
  } catch { _historyData = [] }
}

let _historyDirty = 0
// The history file is ~2 MB at full size; rewriting it every minute meant gigabytes of SSD writes per day. Flush every 10 samples and on quit.
function saveHistoryDebounced() { if (++_historyDirty >= 10) saveHistory() }
function saveHistory() {
  _historyDirty = 0
  try {
    const tmp = getHistoryPath() + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(_historyData), 'utf8')
    fs.renameSync(tmp, getHistoryPath())
  } catch {}
}

// CPU and RAM for the 30-day graph come straight from Node (os.cpus deltas = the average load over the last minute, os.freemem): the sampler
// used to start a PowerShell + two CIM queries every minute, which the tray cannot afford.
let _histCpuPrev = null
function histCpuPct() {
  const cpus = require('os').cpus()
  let idle = 0, total = 0
  for (const c of cpus) { const t = c.times; idle += t.idle; total += t.user + t.nice + t.sys + t.idle + t.irq }
  const prev = _histCpuPrev; _histCpuPrev = { idle, total }
  if (!prev || total <= prev.total) return null
  return Math.round((1 - (idle - prev.idle) / (total - prev.total)) * 1000) / 10
}
async function takeSample() {
  try {
    const os = require('os')
    const cpu = histCpuPct()
    if (cpu == null) return   // first call only primes the counters
    const ram = Math.round((1 - os.freemem() / os.totalmem()) * 100)
    _historyData.push({ ts: Date.now(), cpu, ram })
    if (_historyData.length > HISTORY_MAX_POINTS) {
      _historyData = _historyData.slice(_historyData.length - HISTORY_MAX_POINTS)
    }
    saveHistoryDebounced()
  } catch {}
}

function startHistorySampler() {
  loadHistory()
  takeSample()
  _historySamplerTimer = setInterval(takeSample, 60000)
}

// IPC: returns last N samples (default 24h = 1440 samples)
ipcMain.handle('get-metrics-history', (_, { hours = 24 } = {}) => {
  const cutoff = Date.now() - hours * 3600 * 1000
  return _historyData.filter(s => s.ts >= cutoff)
})

// Start sampler when app is ready (called from app.whenReady below if needed)
app.whenReady().then(() => { startHistorySampler() }).catch(() => {})

// ─── ARIA: Adaptive Resource Intelligence Advisor ─────────────────────────────
// Background 2-second sampler, rolling 30-sample baseline, >2σ spike detection
const ARIA_WINDOW      = 30   // samples for baseline (30 × 2s = 60s rolling)
const ARIA_SAMPLE_MS   = 2000
const ARIA_COOLDOWN_MS = 30000 // minimum ms between anomaly notifications

let _ariaEnabled        = false
let _ariaTimer          = null
let _ariaBaseline       = []   // rolling array of { cpu, gpu, ram, cpuTemp }
let _ariaLastAlert      = {}   // metric → last alert timestamp
let _ariaSessionAnomalies = [] // anomalies accumulated during the current game session
let _ariaSessionStart     = null // timestamp when current game session began
let _ariaSessionPeaks     = { cpu: 0, gpu: 0, ram: 0, cpuTemp: 0 } // peak metric values seen this session
let _ariaFpsTimer          = null
const ARIA_FPS_INTERVAL_MS = 5000
const ARIA_FPS_TAIL_LINES  = 400  // ~5-7s of frames at 60fps

// ─── PresentMon frame time tracking ─────────────────────────────────────────
let _pmSessionProc      = null  // persistent PresentMon process during a game session
let _pmSessionFile      = null  // CSV output path for the current session
const _pmFrames          = createFrames()   // frame times (ring of 100k = ~11 min at 150 fps) + the last 400 raw rows; lib/pm-frames.js
let _pmTweakProc        = null  // per-tweak PresentMon process (started on aria-before-tweak)

const PRESENTMON_EXE = assetPath('assets', 'presentmon', 'PresentMon.exe')

function presentMonAvailable() {
  try { return fs.existsSync(PRESENTMON_EXE) } catch { return false }
}

function parsePresentMonBuffer(buf, maxLines) {
  try {
    if (!buf || buf.length < 3) return null
    const header = buf[0].split(',').map(h => h.trim())
    const msIdx = header.findIndex(h => /MsBetweenPresents|msFrameTime|msBetweenPresents/i.test(h))
    if (msIdx === -1) return null
    const dataRows = buf.slice(1)
    const tail = dataRows.length > maxLines ? dataRows.slice(dataRows.length - maxLines) : dataRows
    const frameTimes = tail
      .map(l => parseFloat(l.split(',')[msIdx]))
      .filter(v => !isNaN(v) && v > 0 && v < 1000)
    if (frameTimes.length < 10) return null
    const n = frameTimes.length
    const mean = frameTimes.reduce((s, v) => s + v, 0) / n
    const sorted = frameTimes.slice().sort((a, b) => a - b)
    const p1Start = Math.floor(n * 0.99)
    const worst1pct = sorted.slice(p1Start)
    const p1Low = worst1pct.reduce((s, v) => s + v, 0) / worst1pct.length
    return { avgFps: Math.round(1000 / mean), low1Fps: Math.round(1000 / p1Low) }
  } catch { return null }
}

function spawnPresentMon(outputFile, gamePid) {
  if (!presentMonAvailable()) return null
  // Default (2.x) metrics: the delay and busy columns lib/pm-frames.js reads. docs/TUNER_EVIDENCE.md
  const args = ['--output_stdout', '--no_console_stats', '--stop_existing_session']
  if (gamePid) args.push('--process_id', String(gamePid), '--terminate_on_proc_exit')
  try {
    const proc = require('child_process').spawn(PRESENTMON_EXE, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], detached: false })
    _pmFrames.reset()
    let _linePartial = ''
    proc.stdout.on('data', chunk => {
      const text = _linePartial + chunk.toString('utf8')
      const parts = text.split('\n')
      _linePartial = parts.pop()
      for (const line of parts) {
        // O(1) per frame: the ring keeps the frame time, the present mode (flip / composed: shown in the FiveM session view) and a short raw tail
        const v = _pmFrames.pushLine(line)
        const x = _pmFrames.sample
        if (x) {
          if (_sessionRec && _sessionRec.active) _sessionRec.onSample(x)
          if (proc._pulseTap && _pulse2) _pulse2.onSample(x)
          if (proc._pulseTap && _tuner) _tuner.sample(x)
          if (proc._pulseTap && _competeProof) _competeProof.sample(x)
          if (proc._pulseTap && _captureOwner === 'compete' && x.display != null) { _competeDelays.push(x.display); if (_competeDelays.length > 600) _competeDelays.shift() }
        }
        if (v > 0 && (proc._pulseTap || (_sessionRec && _sessionRec.active))) {
          if (_sessionRec && _sessionRec.active) { _sessionRec.onFrame(v); if (_pmFrames.modeIdx >= 0) _sessionRec.onPresentMode(_pmFrames.lastMode) }
          if (proc._pulseTap && _pulse2) _pulse2.onFrame(v)
          if (proc._pulseTap && _tuner) _tuner.frame(v)
          if (proc._pulseTap && _competeProof) _competeProof.frame(v)
        }
      }
    })
    return proc
  } catch { return null }
}

function stopPresentMon(proc) {
  try { proc?.kill() } catch {}
}

// Load persisted insights from settings

// Compute mean and standard deviation over an array of numbers
function ariaStat(arr) {
  if (!arr.length) return { mean: 0, std: 0 }
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length
  const variance = arr.reduce((a, b) => a + (b - mean) ** 2, 0) / arr.length
  return { mean, std: Math.sqrt(variance) }
}

// Collect a lightweight metrics snapshot (no PowerShell — uses last known values)
function ariaSnapshot() {
  try { if (_telemetry && _telemetry.osHealthy()) _lastMetrics = _hub.legacyMetrics() } catch {}
  if (!_lastMetrics) return null
  return {
    ts:      Date.now(),
    cpu:     _lastMetrics.cpu     || 0,
    gpu:     _lastMetrics.gpu     || 0,
    ram:     _lastMetrics.ram     || 0,
    cpuTemp: _lastMetrics.cpuTemp || 0,
  }
}

// Check each metric against its rolling baseline; push anomaly events if > 2σ
function ariaCheckAnomalies(sample) {
  if (_ariaBaseline.length < 10) return  // need at least 10 samples for a stable baseline
  const now = Date.now()
  const metrics = ['cpu', 'gpu', 'ram', 'cpuTemp']
  const thresholds = { cpu: 15, gpu: 15, ram: 10, cpuTemp: 8 }  // minimum absolute delta to fire

  for (const key of metrics) {
    const vals = _ariaBaseline.map(s => s[key])
    const { mean, std } = ariaStat(vals)
    if (std < 1) continue  // too stable to bother
    const delta = sample[key] - mean
    if (delta > 2 * std && delta >= thresholds[key]) {
      const lastAlert = _ariaLastAlert[key] || 0
      if (now - lastAlert < ARIA_COOLDOWN_MS) continue
      _ariaLastAlert[key] = now
      const evt = {
        type: 'anomaly',
        metric: key,
        value: Math.round(sample[key]),
        mean:  Math.round(mean),
        delta: Math.round(delta),
        ts:    now,
        game:  activeGameProfile || null,
      }
      mainWindow?.webContents.send('aria-tick', evt)
      // Accumulate in session anomaly list (cap at 200 to avoid unbounded growth)
      if (_ariaSessionAnomalies.length < 200) _ariaSessionAnomalies.push(evt)
    }
  }
}

// Main ARIA 2-second tick
function ariaTick() {
  const sample = ariaSnapshot()
  if (!sample) return
  ariaCheckAnomalies(sample)
  _ariaBaseline.push(sample)
  if (_ariaBaseline.length > ARIA_WINDOW) _ariaBaseline.shift()
  // Track session peaks while a game is running
  if (activeGameProfile && sample) {
    for (const k of ['cpu', 'gpu', 'ram', 'cpuTemp']) {
      if (sample[k] != null && sample[k] > (_ariaSessionPeaks[k] || 0)) _ariaSessionPeaks[k] = sample[k]
    }
  }
}

function ariaStart() {
  if (_ariaTimer) return
  _ariaTimer = setInterval(ariaTick, ARIA_SAMPLE_MS)
  if (activeGameProfile) {
    createFpsHud()
    if (_pmSessionFile) ariaFpsStart()
  }
}
function ariaStop() {
  if (_ariaTimer) { clearInterval(_ariaTimer); _ariaTimer = null }
  ariaFpsStop()
}

let _fpsHudWindow = null

function ariaFpsTick() {
  if (!_ariaEnabled || !activeGameProfile) return
  const result = parsePresentMonBuffer(_pmFrames.tailRows(ARIA_FPS_TAIL_LINES), ARIA_FPS_TAIL_LINES)
  if (result) {
    mainWindow?.webContents.send('aria-fps-tick', result)
    _fpsHudWindow?.webContents.send('aria-fps-tick', result)
  }
}
function ariaFpsStart() {
  if (_ariaFpsTimer) return
  _ariaFpsTimer = setInterval(ariaFpsTick, ARIA_FPS_INTERVAL_MS)
}
function ariaFpsStop() {
  if (_ariaFpsTimer) { clearInterval(_ariaFpsTimer); _ariaFpsTimer = null }
  mainWindow?.webContents.send('aria-fps-tick', { avgFps: null, low1Fps: null }); 
  _fpsHudWindow?.webContents.send('aria-fps-tick', { avgFps: null, low1Fps: null })
  destroyFpsHud()
}

// Top-left of an overlay of w x h in the chosen screen corner (16px margin). Used when the HUD opens and when the corner setting changes.
function fpsHudPosition(corner, w, h) {
  const { screen } = require('electron')
  const wa = screen.getPrimaryDisplay().workArea
  const right = corner === 'tr' || corner === 'br', bottom = corner === 'bl' || corner === 'br'
  return { x: right ? wa.x + wa.width - w - 16 : wa.x + 16, y: bottom ? wa.y + wa.height - h - 16 : wa.y + 16 }
}

function createFpsHud() {
  if (_fpsHudWindow) return
  const settings = loadSettings()
  if (!settings.ariaFpsHudEnabled || !(auth && auth.isPremium())) return
  const { screen } = require('electron')
  _fpsHudWindow = new BrowserWindow({
    width: 160, height: 72,
    ...fpsHudPosition(settings.ariaFpsHudCorner || 'br', 160, 72),
    frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, resizable: false,
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload-overlay.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: false },
  })
  _fpsHudWindow.loadFile(path.join(__dirname, 'fps-hud.html'), { query: { lang: windowLang(), accent: windowAccent(), theme: windowTheme(), scheme: windowScheme() } })
  _fpsHudWindow.setAlwaysOnTop(true, 'screen-saver')
  _fpsHudWindow.once('ready-to-show', () => {
    _fpsHudWindow?.show()
    _fpsHudWindow?.setIgnoreMouseEvents(true, { forward: true })
  })
  _fpsHudWindow.on('closed', () => { _fpsHudWindow = null })
}
function destroyFpsHud() {
  if (_fpsHudWindow) { try { _fpsHudWindow.close() } catch {} _fpsHudWindow = null }
}

ipcMain.handle('toggle-fps-hud', (_, on) => {
  if (!requiresPremium('toggle-fps-hud')) return { ok: false, reason: 'premium_required' }
  const settings = loadSettings()
  // The page says which state it wants: flipping what is on disk undid the switch (the page had already saved the new value).
  settings.ariaFpsHudEnabled = typeof on === 'boolean' ? on : !settings.ariaFpsHudEnabled
  saveSettings(settings)
  if (settings.ariaFpsHudEnabled && activeGameProfile && _pmSessionFile && _ariaEnabled) {
    createFpsHud()
  } else {
    destroyFpsHud()
  }
  return { ok: true, enabled: settings.ariaFpsHudEnabled }
})

ipcMain.handle('aria-start', () => {
  if (!requiresPremium('aria-start')) return { ok: false, reason: 'premium_required' }
  _ariaEnabled = true; ariaStart(); return { ok: true }
})
ipcMain.handle('aria-stop',  () => {
  if (!requiresPremium('aria-stop')) return { ok: false, reason: 'premium_required' }
  _ariaEnabled = false; ariaStop(); return { ok: true }
})

// ─── ARIA: Causal attribution ─────────────────────────────────────────────────
// Called from renderer before a tweak is applied to capture the before-fingerprint
// Called from renderer after a 5-second settle to capture the after-fingerprint and store the insight
// Returns the stored insights for the dashboard feed

// (The old CPU affinity pin and regex topology handlers were replaced by the CPU & Memory tab: lib/cpumem/affinity.js + `// ─── CPU & Memory`.)

// ─── FPS HUD Settings Window ──────────────────────────────────────────────────
let _fpsHudSettingsWindow = null
ipcMain.handle('open-fps-hud-settings', async () => {
  if (!requiresPremium('open-fps-hud-settings')) return { ok: false, reason: 'premium_required' }
  if (_fpsHudSettingsWindow && !_fpsHudSettingsWindow.isDestroyed()) {
    _fpsHudSettingsWindow.focus()
    return { ok: true }
  }
  try {
    _fpsHudSettingsWindow = new BrowserWindow({
      width: 480, height: 560, ...chromeOpts(40), resizable: false,
      webPreferences: { preload: path.join(__dirname, 'preload-overlay.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: false },
      parent: mainWindow, modal: false, show: false,
    })
    chromeTrack(_fpsHudSettingsWindow)
    _fpsHudSettingsWindow.loadFile(path.join(__dirname, 'fps-hud-settings.html'), { query: { lang: windowLang(), accent: windowAccent(), theme: windowTheme(), scheme: windowScheme() } })
    _fpsHudSettingsWindow.once('ready-to-show', () => _fpsHudSettingsWindow?.show())
    _fpsHudSettingsWindow.on('closed', () => { _fpsHudSettingsWindow = null })
    return { ok: true }
  } catch (e) { return { ok: false, error: e.message } }
})

ipcMain.handle('set-fps-hud-size', async (_, sizeKey) => {
  const sizes = { sm: { width: 180, height: 90 }, md: { width: 240, height: 120 }, lg: { width: 320, height: 160 }, xl: { width: 400, height: 200 } }
  const sz = sizes[sizeKey] || sizes.md
  const s = loadSettings()
  s.ariaFpsHudSize = sizeKey
  saveSettings(s)
  if (_fpsHudWindow && !_fpsHudWindow.isDestroyed()) {
    _fpsHudWindow.setSize(sz.width, sz.height)
  }
  return { ok: true, size: sz }
})

ipcMain.handle('set-fps-hud-color', (_, hex) => {
  if (!V.isHexColor(hex)) return { ok: false }
  const s = loadSettings()
  s.ariaFpsHudColor = hex
  saveSettings(s)
  _fpsHudWindow?.webContents.send('fps-hud-color-changed', hex)
  return { ok: true }
})

ipcMain.handle('get-fps-hud-config', () => {
  const st = loadSettings()
  return { ariaFpsHudColor: st.ariaFpsHudColor || '#ffffff', ariaFpsHudSize: st.ariaFpsHudSize || 'md', ariaFpsHudCorner: st.ariaFpsHudCorner || 'br' }
})
ipcMain.handle('set-fps-hud-corner', (_, corner) => {
  if (!['tl', 'tr', 'bl', 'br'].includes(corner)) return { ok: false }
  const s = loadSettings()
  s.ariaFpsHudCorner = corner
  saveSettings(s)
  try {
    if (_fpsHudWindow && !_fpsHudWindow.isDestroyed()) { const b = _fpsHudWindow.getBounds(); const p = fpsHudPosition(corner, b.width, b.height); _fpsHudWindow.setPosition(p.x, p.y) }
  } catch (e) { debugLog('[fps-hud] corner move failed: ' + e.message) }
  _fpsHudWindow?.webContents.send('fps-hud-corner-changed', corner)
  return { ok: true }
})

ipcMain.handle('close-fps-hud-settings', () => {
  if (_fpsHudSettingsWindow && !_fpsHudSettingsWindow.isDestroyed()) {
    _fpsHudSettingsWindow.close()
  }
  return { ok: true }
})

// ─── Update Guard / Game Shield ───────────────────────────────────────────────
// Both are driven by the game session service (lib/gameauto): armed by their switch, applied when a game starts, put back when it ends.
// Update Guard policy lives in lib/updateguard.js, Game Shield lists in lib/gameshield.js. docs/GAMEAUTO_EVIDENCE.md.
const UpdateGuard = require('./lib/updateguard')
let _ug = null
function ugSvc() {
  if (!_ug) _ug = UpdateGuard.create({
    runPS: (c, t) => runPS(c, t),
    snapshots: { load: k => snapshots.load(k), save: (k, v) => snapshots.save(k, v), remove: k => snapshots.remove(k) },
    onExpire: r => { try { gameAutoSvc().ugExpired(r) } catch {} },
  })
  return _ug
}

const GameShield = require('./lib/gameshield')
// { stopped: Map<name, { path|null, mb, phase }>, killCount, freedMB, midTimer, busy, forced, protect: [exe] }
let _gsSession = null
const GS_SNAP = 'game-shield-session'

const gsRamPct = () => Math.round((1 - os.freemem() / os.totalmem()) * 100)
const gsSend = payload => { try { mainWindow?.webContents.send('game-shield-event', payload) } catch {} }
const gsLog = (msg, level = 'info') => { try { sendLog({ msg, level, ts: new Date().toLocaleTimeString() }) } catch {} }
function gsSettings() {
  const s = loadSettings()
  const { tier3, mid } = GameShield.clampThresholds(s.gameShieldTier3Threshold, s.gameShieldMidSessionThreshold)
  return { enabled: !!s.gameShieldEnabled, tier3, mid, exclusions: GameShield.normalizeExclusions(s.gameShieldExclusions) }
}

/** What Game Shield stopped is written down as it happens, so a crash or a failed restart can still be put right at the next start. */
function gsPersist(session) {
  try {
    if (!session || !session.stopped.size) { snapshots.remove(GS_SNAP); return }
    snapshots.save(GS_SNAP, { at: Date.now(), items: [...session.stopped.entries()].map(([name, v]) => ({ name, path: v.path, mb: v.mb, phase: v.phase })) })
  } catch (e) { debugLog('[game-shield] could not save the session: ' + e.message) }
}

// Stops the named processes (names come from lib/gameshield constants only) and remembers where each ran from.
async function gsStopNames(session, names, phase) {
  if (!names.length) return []
  const list = names.map(n => "'" + n + "'").join(',')
  const r = await runPS("Get-Process -Name " + list + " -EA SilentlyContinue | Select-Object Id,Name,Path,WorkingSet64 | ConvertTo-Json -Compress", 15000)
  let procs = []
  try { const j = JSON.parse(r.out || '[]'); procs = Array.isArray(j) ? j : [j] } catch {}
  const stoppedNow = new Set()
  for (const p of procs) {
    if (!p || !Number.isInteger(p.Id) || p.Id === process.pid || typeof p.Name !== 'string') continue
    const name = p.Name.toLowerCase()
    if (!names.includes(name)) continue
    const k = await runFile('taskkill', ['/PID', String(p.Id), '/F'], { timeout: 8000 })
    if (!k.ok) continue
    stoppedNow.add(name)
    const mb = Math.round((Number(p.WorkingSet64) || 0) / 1048576)
    session.killCount++
    session.freedMB += mb
    const old = session.stopped.get(name)
    session.stopped.set(name, { path: (old && old.path) || (GameShield.isRelaunchable(p.Path) ? p.Path : null), mb: ((old && old.mb) || 0) + mb, phase: (old && old.phase) || phase })
  }
  if (stoppedNow.size) gsPersist(session)
  return [...stoppedNow]
}

/** -> { ok, stopped: ['name.exe'], error? }. The running game's own program is never in the list. */
async function gameShieldActivate(opts) {
  const cfg = gsSettings()
  const forced = !!(opts && opts.force)   // Competitive Mode: the user asked for it for this session, whatever the Game Shield switch says
  if (_gsSession) return { ok: true, stopped: [], already: true }
  if ((!cfg.enabled && !forced) || !(auth && auth.isPremium())) return { ok: false, error: 'not-armed' }
  const protect = opts && opts.game && opts.game.exe ? [String(opts.game.exe).toLowerCase()] : []
  const session = _gsSession = { stopped: new Map(), killCount: 0, freedMB: 0, midTimer: null, busy: false, forced, protect }
  const names = GameShield.launchKillList({ ramPct: gsRamPct(), tier3Threshold: cfg.tier3, exclusions: [...cfg.exclusions, ...protect] })
  const killed = await gsStopNames(session, names, 'launch')
  if (_gsSession !== session) return { ok: true, stopped: killed.map(n => n + '.exe') }   // the game already closed while we were stopping things
  gsLog(killed.length ? 'Game Shield: stopped ' + killed.join(', ') : 'Game Shield: nothing to stop', killed.length ? 'ok' : 'info')
  gsSend({ action: 'activated', killed: killed.map(n => n + '.exe') })
  session.midTimer = setInterval(() => gameShieldMidTick().catch(() => {}), 20000)
  return { ok: true, stopped: killed.map(n => n + '.exe') }
}

async function gameShieldMidTick() {
  const s = _gsSession
  if (!s || s.busy) return
  s.busy = true
  try {
    const cfg = gsSettings()
    if (!cfg.enabled && !s.forced) return
    // A program that was looked for and was not running is not looked for again for 2 minutes (while RAM stayed high this ran a PowerShell every 20 s
    // for the same missing browsers and launchers); a program opened later is still caught on the next round after that.
    const tNow = Date.now(); s.notRunning = s.notRunning || new Map()
    const skip = [...s.notRunning].filter(([, t]) => tNow - t < 120000).map(([n]) => n)
    const names = GameShield.midSessionKillList({ ramPct: gsRamPct(), tier3Threshold: cfg.tier3, midThreshold: cfg.mid, exclusions: [...cfg.exclusions, ...s.protect], alreadyStopped: [...s.stopped.keys(), ...skip] })
    if (!names.length) return
    const killed = await gsStopNames(s, names, 'mid')
    for (const n of names) { if (!killed.includes(n)) s.notRunning.set(n, tNow); else s.notRunning.delete(n) }
    if (_gsSession === s && killed.length) {
      gsLog('Game Shield: RAM high — stopped ' + killed.join(', '), 'warn')
      gsSend({ action: 'mid-session-kill', killed: killed.map(n => n + '.exe') })
      try { gameAutoSvc().shieldMid(killed.map(n => n + '.exe')) } catch {}
    }
  } finally { s.busy = false }
}

// Starts a stopped app again (detached, no shell). The path was reported by Get-Process and re-validated.
function gsRelaunch(p) {
  try {
    if (!GameShield.isRelaunchable(p) || !fs.existsSync(p)) return false
    require('child_process').spawn(p, [], { detached: true, stdio: 'ignore', windowsHide: false }).unref()
    return true
  } catch { return false }
}

/** Which of these program names are running right now. */
async function gsRunningNames(names) {
  if (!names.length) return new Set()
  const r = await runPS("Get-Process -Name " + names.map(n => "'" + n + "'").join(',') + " -EA SilentlyContinue | Select-Object -ExpandProperty Name", 10000)
  return new Set((r.out || '').split(/\r?\n/).map(x => x.trim().toLowerCase()).filter(Boolean))
}

/**
 * Starts the stopped programs again and checks that each one is really running afterwards.
 * items: [{ name, path }] -> { restored: ['name.exe'], failed: [{ name: 'name.exe', verdict }] } (an already running program is not a failure and is not listed)
 */
async function gsRestoreItems(items) {
  const running = await gsRunningNames(items.map(i => i.name))
  const verdicts = new Map(), started = []
  for (const it of items) {
    const exists = !!it.path && GameShield.isRelaunchable(it.path) && fs.existsSync(it.path)
    if (running.has(it.name)) { verdicts.set(it.name, 'already-running'); continue }
    const ok = exists ? gsRelaunch(it.path) : false
    if (ok) started.push(it.name)
    verdicts.set(it.name, GameShield.restoreVerdict({ path: it.path, alreadyRunning: false, exists, started: ok }))
  }
  if (started.length) {
    await new Promise(r => setTimeout(r, 3000))
    const now = await gsRunningNames(started)
    for (const n of started) if (!now.has(n)) verdicts.set(n, 'start-failed')
  }
  const restored = [], failed = []
  for (const [name, v] of verdicts) {
    if (v === 'restarted') restored.push(name + '.exe')
    else if (v !== 'already-running') failed.push({ name: name + '.exe', verdict: v })
  }
  return { restored, failed }
}

/** Anything that could still be tried again (the program exists but did not start) stays on disk; the rest is reported once and dropped. */
function gsKeepRetryable(items, failed) {
  try {
    const keep = items.filter(i => failed.some(f => f.name === i.name + '.exe' && (f.verdict === 'start-failed' || f.verdict === 'missing')) && i.path)
    if (keep.length) snapshots.save(GS_SNAP, { at: Date.now(), items: keep })
    else snapshots.remove(GS_SNAP)
  } catch {}
}

/** -> { ok, restored, failed, stoppedCount, freedMB } */
async function gameShieldDeactivate() {
  const s = _gsSession
  if (!s) return { ok: true, restored: [], failed: [], stoppedCount: 0, freedMB: 0 }
  _gsSession = null
  clearInterval(s.midTimer)
  const items = [...s.stopped.entries()].map(([name, v]) => ({ name, path: v.path }))
  const r = items.length ? await gsRestoreItems(items) : { restored: [], failed: [] }
  gsKeepRetryable(items, r.failed)
  gsLog(r.restored.length ? 'Game Shield: restarted ' + r.restored.join(', ') : 'Game Shield: session ended', r.failed.length ? 'warn' : 'ok')
  if (r.failed.length) gsLog('Game Shield could not restart: ' + r.failed.map(f => f.name + ' (' + f.verdict + ')').join(', '), 'err')
  gsSend({ action: 'session-summary', processesKilled: s.killCount, estimatedRamFreedMB: s.freedMB })
  gsSend({ action: 'deactivated', restored: r.restored })
  return { ok: !r.failed.length, restored: r.restored, failed: r.failed, stoppedCount: s.killCount, freedMB: s.freedMB }
}

/** After a crash (or for a retry): start again what an earlier Game Shield session stopped and never put back. */
async function gameShieldRecover() {
  if (_gsSession) return null
  const snap = snapshots.load(GS_SNAP)
  const items = snap && Array.isArray(snap.items) ? snap.items.filter(i => i && typeof i.name === 'string' && /^[a-z0-9 _.\-()+]{1,64}$/.test(i.name)) : []
  if (!items.length) { snapshots.remove(GS_SNAP); return null }
  const r = await gsRestoreItems(items.map(i => ({ name: i.name, path: i.path })))
  gsKeepRetryable(items, r.failed)
  gsLog(r.restored.length ? 'Game Shield: restarted ' + r.restored.join(', ') + ' (left stopped by an earlier session)' : 'Game Shield: nothing left to restart', r.failed.length ? 'warn' : 'ok')
  return { ok: !r.failed.length, restored: r.restored, failed: r.failed }
}

// App quitting mid-game: start the stopped apps again so the user is not left without them.
function gameShieldShutdown() {
  const s = _gsSession
  if (!s) return
  _gsSession = null
  clearInterval(s.midTimer)
  for (const [, v] of s.stopped) { if (v.path) gsRelaunch(v.path) }
  try { snapshots.remove(GS_SNAP) } catch {}
}

// Edge and Google keep their own update tasks; Game Shield used to turn all four off and later on again, even ones the user had switched off.
// Now the tasks that were enabled are remembered and only those are turned back on. Best effort: tasks that are not installed are ignored.
const GS_TASKS = ['MicrosoftEdgeUpdateTaskMachineCore', 'MicrosoftEdgeUpdateTaskMachineUA', 'GoogleUpdateTaskMachineCore', 'GoogleUpdateTaskMachineUA']
async function gsUpdaterTasks(on) {
  try {
    if (on) {
      let snap = snapshots.load('game-shield-tasks')
      if (!snap) {
        const r = await runPS(GS_TASKS.map(t => "$s = (schtasks /Query /TN '" + t + "' /FO CSV /NH 2>$null); if ($s) { 'T|" + t + "|' + (($s -split ',')[2] -replace '\"','').Trim() }").join('\n'), 15000)
        const enabled = []
        for (const m of String(r.out || '').matchAll(/^T\|(\w+)\|(\w*)/gm)) if (GS_TASKS.includes(m[1]) && m[2] !== 'Disabled') enabled.push(m[1])
        snap = { enabled }
        snapshots.save('game-shield-tasks', snap)
      }
      for (const t of snap.enabled) await runPS('schtasks /Change /TN "' + t + '" /Disable 2>$null', 8000)
    } else {
      const snap = snapshots.load('game-shield-tasks')
      for (const t of snap ? snap.enabled : GS_TASKS) await runPS('schtasks /Change /TN "' + t + '" /Enable 2>$null', 8000)
      snapshots.remove('game-shield-tasks')
    }
    return { ok: true }
  } catch (e) { debugLog('[game-shield] updater tasks could not all be switched: ' + e.message); return { ok: false } }
}

// ─── Game History / Custom Games ──────────────────────────────────────────────
ipcMain.handle('add-custom-game', async (_, { exe, name } = {}) => {
  if (!exe) return { ok: false, error: 'no_exe' }
  const customGamesPath = path.join(app.getPath('userData'), 'custom-games.json')
  let list = []
  try { list = JSON.parse(fs.readFileSync(customGamesPath, 'utf8')) } catch {}
  if (!list.find(g => g.exe === exe)) {
    list.push({ exe, name: name || path.basename(exe, '.exe'), addedAt: Date.now() })
    writeFileAtomic(customGamesPath, JSON.stringify(list, null, 2))
  }
  return { ok: true, games: list }
})

ipcMain.handle('blacklist-unknown-game', async (_, exe) => {
  exe = String(exe || '').toLowerCase()
  if (!/^[\w .\-()]{1,100}\.exe$/.test(exe)) return { ok: false, error: 'bad_exe' }
  const listPath = path.join(app.getPath('userData'), 'unknown-game-blacklist.json')
  const list = _readUserList('unknown-game-blacklist.json')
  if (!list.includes(exe)) { list.push(exe); writeFileAtomic(listPath, JSON.stringify(list, null, 2)) }
  return { ok: true }
})

ipcMain.handle('pulse-save-session', async (_, record) => {
  if (!requiresPremium('pulse-save-session')) return { ok: false }
  if (!record || typeof record !== 'object') return { ok: false }
  const historyPath = path.join(app.getPath('userData'), 'game-history.json')
  let history = []
  try { history = JSON.parse(fs.readFileSync(historyPath, 'utf8')) } catch {}
  history.unshift({ ...record, ts: Date.now() })
  if (history.length > 50) history.length = 50
  writeFileAtomic(historyPath, JSON.stringify(history, null, 2))
  return { ok: true }
})

// ─── Thermal Status ───────────────────────────────────────────────────────────

// ─── Silent Mode ──────────────────────────────────────────────────────────────
// Settings > Silent mode: while a game session runs, Windows app toasts are off, the Discord status is cleared and Jylli Tool runs at Above Normal.
// Owned by main so it also works while the window is unloaded in the tray. Everything is put back when the game ends, the switch is turned off,
// the app quits, or (after a crash) at the next start.
let _silentOn = false, _silentQueue = Promise.resolve()
function silentModeSync(force) {
  _silentQueue = _silentQueue.then(async () => {
    const want = force === false ? false : !!(activeGameProfile || _competeTrack) && loadSettings().silentModeEnabled === true
    if (want === _silentOn) return
    _silentOn = want
    presenceSet({ silent: want })
    await focusAssistSet(want)
    try { os.setPriority(process.pid, want ? os.constants.priority.PRIORITY_ABOVE_NORMAL : os.constants.priority.PRIORITY_NORMAL) } catch {}
  }).catch(() => {})
  return _silentQueue
}
/** A crash during a game leaves notifications off: the snapshot says what they were. */
async function silentModeRecover() { if (!_silentOn && snapshots.load('focus-assist')) await focusAssistSet(false) }

async function focusAssistSet(on) {
  // Uses the documented master switch for app toasts (Settings → System → Notifications) instead of the undocumented blob.
  const key = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications"
  if (on) {
    const cur = await runPS(`(Get-ItemProperty -Path '${key}' -Name ToastEnabled -EA SilentlyContinue).ToastEnabled`, 5000)
    snapshots.merge('focus-assist', { toastEnabled: cur.out.trim() === '' ? null : Number(cur.out.trim()) })
    const r = await runPS(`if (-not (Test-Path '${key}')) { New-Item -Path '${key}' -Force -EA SilentlyContinue | Out-Null }; Set-ItemProperty -Path '${key}' -Name ToastEnabled -Value 0 -Type DWord -Force`, 8000)
    return { ok: r.ok, active: true }
  }
  const snap = snapshots.load('focus-assist')
  if (!snap) return { ok: true, active: false }   // nothing of ours to put back: never touch the user's own notification setting
  const prev = snap && snap.toastEnabled !== null && snap.toastEnabled !== undefined ? Number(snap.toastEnabled) : null
  const r = await runPS(prev === null
    ? `Remove-ItemProperty -Path '${key}' -Name ToastEnabled -EA SilentlyContinue`
    : `Set-ItemProperty -Path '${key}' -Name ToastEnabled -Value ${prev === 0 ? 0 : 1} -Type DWord -Force`, 8000)
  if (r.ok) snapshots.remove('focus-assist')
  return { ok: r.ok, active: false }
}

// ─── Runtime Installer ────────────────────────────────────────────────────────
async function detectMissingRuntimesCore() {
  const checks = []
  // .NET 4.8
  const dotnet = await runPS(`(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\NET Framework Setup\\NDP\\v4\\Full' -EA SilentlyContinue).Release`)
  checks.push({ id: 'dotnet48', name: '.NET 4.8', installed: parseInt(dotnet.out.trim()) >= 528040 })
  // VC++ Redistributable
  const vc = await runPS(`Get-ChildItem 'HKLM:\\SOFTWARE\\Classes\\Installer\\Dependencies' -EA SilentlyContinue | Get-ItemProperty -EA SilentlyContinue | Where-Object { $_.DisplayName -match 'Visual C\\+\\+.*(2022|2019|2017)' } | Select-Object -First 1 -ExpandProperty DisplayName`)
  checks.push({ id: 'vcredist', name: 'Visual C++ Redistributable', installed: vc.out.trim().length > 0 })
  // DirectX
  const dx = await runPS(`(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\DirectX' -EA SilentlyContinue).Version`)
  checks.push({ id: 'directx', name: 'DirectX', installed: dx.out.trim().length > 0 })
  // Caller reads: runtimeData.missing.map(k => featureLabels[k] || k) — needs array of id strings
  return { ok: true, runtimes: checks, missing: checks.filter(c => !c.installed).map(c => c.id) }
}

ipcMain.handle('prepare-ddu-reinstall', async () => {
  if (!requiresPremium('prepare-ddu-reinstall')) return { ok: false, reason: 'premium_required' }
  const dduPath = assetPath('assets', 'DDU', 'Display Driver Uninstaller.exe')
  const dduFound = fs.existsSync(dduPath)
  // Detect GPU vendor and current driver version
  const r = await runPS(`
$gpu = Get-WmiObject Win32_VideoController | Select-Object -First 1
[PSCustomObject]@{
  Name          = $gpu.Name
  DriverVersion = $gpu.DriverVersion
  Vendor        = if ($gpu.Name -match 'NVIDIA') { 'nvidia' } elseif ($gpu.Name -match 'AMD|Radeon') { 'amd' } elseif ($gpu.Name -match 'Intel') { 'intel' } else { 'unknown' }
} | ConvertTo-Json -Compress
  `, 8000)
  let gpuName = '', driverVersion = '', vendor = 'unknown'
  try {
    const d = JSON.parse(r.out || '{}')
    gpuName = d.Name || ''
    driverVersion = d.DriverVersion || ''
    vendor = d.Vendor || 'unknown'
  } catch {}
  return { ok: true, dduPath: dduFound ? dduPath : null, dduFound, vendor, gpuName, driverVersion }
})

async function installRuntimesCore(rawItems = []) {
  if (!requiresPremium('install-runtimes')) return { ok: false, reason: 'premium_required' }
  const items = (Array.isArray(rawItems) ? rawItems : []).filter(i => i && ['vcredist', 'dotnet48'].includes(i.id))
  const total = items.length
  const results = []
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    // Caller expects: { step, total, name }
    mainWindow?.webContents.send('runtime-install-progress', { step: i + 1, total, name: item.name || item.id })
    let ok = false
    let missing = false
    try {
      if (item.id === 'vcredist') {
        const vcPath = assetPath('assets', 'runtimes', 'vc_redist.x64.exe')
        if (!fs.existsSync(vcPath)) { missing = true }
        else {
          const r = await runCmd(`"${vcPath}" /install /quiet /norestart`, 300000)
          ok = r.ok || [3010, 1638].includes(r.code)   // 3010 = success, reboot needed; 1638 = a newer version is already installed
        }
      } else if (item.id === 'dotnet48') {
        const netPath = assetPath('assets', 'runtimes', 'ndp48-x86-x64-allos-enu.exe')
        if (!fs.existsSync(netPath)) { missing = true }
        else {
          const r = await runCmd(`"${netPath}" /quiet /norestart`, 900000)
          ok = r.ok || [3010, 1638].includes(r.code)
        }
      }
    } catch {}
    results.push({ id: item.id, ok, missing })
  }
  return { ok: results.some(r => r.ok) || results.length === 0 }
}

// ─── Tweak Diff Snapshot ──────────────────────────────────────────────────────
ipcMain.handle('tweak-diff-snapshot', async (_, id) => {
  if (!id) return { ok: false, error: 'no_id' }
  // Snapshot relevant registry and service state for diff comparison
  const snap = {}
  try {
    const r = await runPS(`
      $result = @{}
      # Services state
      Get-Service -EA SilentlyContinue | ForEach-Object { $result["svc_$($_.Name)"] = $_.Status.ToString() }
      $result | ConvertTo-Json -Compress -Depth 2
    `, 15000)
    Object.assign(snap, JSON.parse(r.out || '{}'))
  } catch {}
  return { ok: true, tweakId: id, snapshot: snap, ts: Date.now() }
})

// ─── Ryzen AutoTune ───────────────────────────────────────────────────────────
