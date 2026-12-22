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

  const api = { LISTS, NAMES, REASONS, stem, reasonFor, isProtected }
  root.JylliProcProtect = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
