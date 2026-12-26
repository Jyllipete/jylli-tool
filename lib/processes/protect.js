'use strict'
// Processes tab: the ONLY list of programs Jylli Tool refuses to end or freeze. Pure and UMD (main enforces it, the page explains it).
//   system     ending or suspending it hangs or crashes Windows, the desktop, the audio stack or the display driver
//   security   Windows' own protection
//   anticheat  suspending or ending it gets the game closed, or the account flagged
//   self       Jylli Tool itself and the processes it started
// Names are lower case, without .exe. Resuming (thawing) is never blocked: it is always safe.
;(function (root) {
  const LISTS = {
    system: ['system', 'idle', 'registry', 'memory compression', 'secure system', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'lsaiso', 'lsm',
      'svchost', 'dwm', 'explorer', 'fontdrvhost', 'audiodg', 'sihost', 'ctfmon', 'taskhostw', 'conhost', 'wmiprvse', 'runtimebroker', 'shellexperiencehost',
      'startmenuexperiencehost', 'searchhost', 'textinputhost', 'taskmgr', 'nvdisplay.container',
      // Windows installing updates, the host of user-mode device drivers, the Windows 11 shell and the MIDI/audio service
      'trustedinstaller', 'tiworker', 'wudfhost', 'shellhost', 'midisrv'],
    security: ['msmpeng', 'mpdefendercoreservice', 'nissrv', 'securityhealthservice'],
    anticheat: ['vgc', 'vgtray', 'easyanticheat', 'easyanticheat_eos', 'beservice', 'battleye', 'faceitservice', 'faceit', 'esea', 'equ8'],
    self: ['electron'],
  }
  const REASONS = Object.keys(LISTS)
  const BY_NAME = new Map()
  for (const r of REASONS) for (const n of LISTS[r]) BY_NAME.set(n, r)
  const NAMES = [...BY_NAME.keys()]

  const stem = name => String(name == null ? '' : name).replace(/#\d+$/, '').replace(/\.exe$/i, '').trim().toLowerCase()

  // Programs whose priority Jylli Tool never lowers (broader than the lists above: ending is one thing, slowing down another). One list
  // for Pulse, the live tuner and Competitive Mode's stutter guard, whose native helper gets these patterns as text. The system, the
  // shell, drivers' helpers, Jylli itself, launchers (a game started from one inherits its priority), anti-cheat, voice chat,
  // streaming, recording and audio, peripheral software.
  const KEEP = [
    /^(System|Idle|Registry|smss|csrss|wininit|winlogon|lsass|lsm|services|svchost|MsMpEng|NisSrv|SecurityHealth.*|audiodg|dwm|explorer|ctfmon|conhost|sihost|taskhostw|fontdrvhost|RuntimeBroker|SearchHost|SearchIndexer|StartMenuExperienceHost|ShellExperienceHost|TextInputHost|WmiPrvSE|Memory Compression|electron|Jylli.*|PresentMon.*|JylliSensor|LibreHardwareMonitor.*)$/i,
    /^(steam|steamwebhelper|steamservice|EpicGamesLauncher|EpicWebHelper|EOSOverlayRenderer.*|Battle\.net|Agent|RiotClient.*|vgc|vgtray|EADesktop|EABackgroundService|EALocalHostSvc|Origin.*|upc|UbisoftConnect|UplayWebCore|GalaxyClient.*|Playnite.*|GfExperience|NVIDIA.*|nvcontainer|nvsphelper.*|AMDRSServ|RadeonSoftware|cncmd)$/i,
    /^(EasyAntiCheat.*|BEService|BEDaisy|vgk|FACEIT.*|ESEA.*|PnkBstr.*|xigncode.*|GameGuard.*|EAAntiCheat.*)$/i,
    /^(Discord.*|Teamspeak.*|ts3client.*|Mumble.*|obs64|obs32|obs-.*|Streamlabs.*|XSplit.*|Voicemeeter.*|SteelSeriesSonar.*|WaveLink.*|Elgato.*|NVIDIA Broadcast.*|RTXVoice.*|Medal.*|Overwolf.*)$/i,
    /^(iCUE.*|LGHUB.*|lghub.*|RazerCentral.*|Razer.*|SteelSeriesGG.*|SteelSeriesEngine.*|Logi.*|Synapse.*|ArmouryCrate.*|MSI.*|NahimicService|NahimicSvc.*|RTHDVCPL|RtkAudUService.*)$/i,
    // FiveM's own helpers draw its menus and HUD (FiveM_ChromeBrowser); they are the game, like the launchers around it
    /^(FiveM.*|CitizenFX.*|GTAVLauncher|PlayGTAV)$/i,
    // input and controller services, the host of user-mode device drivers, the Windows 11 shell, MIDI/audio, more mouse and keyboard software
    /^(GameInput.*|gamingservices.*|WUDFHost|ShellHost|MidiSrv|atk-hub.*|Wooting.*|wootility.*)$/i,
    // graphics drivers, sound routing, stream controls, the game bar's recording, music players
    /^(amd.*|RadeonSoftware|sonar.*|StreamDeck|GameBar.*|XboxGameBar.*|Spotify|ShareX|Action.*Recorder.*|NVIDIA Share|obs.*)$/i,
  ]
  const keeps = name => { const s = stem(name); return !s || KEEP.some(rx => rx.test(s)) || BY_NAME.has(s) || s.startsWith('jylli') }

  /** -> null when it may be ended or frozen, else 'system' | 'security' | 'anticheat' | 'self'. `ownPids`: Jylli Tool's own process tree. */
  function reasonFor(name, pid, ownPids) {
    const n = Number(pid)
    if (pid != null && Number.isFinite(n) && n <= 4) return 'system'
    if (ownPids && Array.from(ownPids).includes(n)) return 'self'
    const s = stem(name)
    if (s.startsWith('jylli')) return 'self'
    return BY_NAME.get(s) || null
  }
  const isProtected = (name, pid, ownPids) => reasonFor(name, pid, ownPids) !== null

  const api = { LISTS, NAMES, REASONS, KEEP, stem, reasonFor, isProtected, keeps }
  root.JylliProcProtect = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
