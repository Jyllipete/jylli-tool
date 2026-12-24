'use strict'
// Optimize > Fixes: the ONLY list of fixes the tab offers, and the only place that decides which are suggested for this PC. Pure and UMD.
// Each id is a tweak in main.js (run through `run-fix`). Names and descriptions: LANG fixNames / fixDescs.
//   reboot    the fix itself says it only takes effect after a restart
//   confirm   ask first and say what will happen (LANG fixes2 `confirm_<id>`); every fix has it
//   lghub     warn when Logitech G HUB is present
// ("Fullscreen Flicker Fix" was removed: it had no tweak behind it and always failed. See docs/TWEAK_EVIDENCE.md.)
;(function (root) {
  const CATS = [
    { id: 'gaming', icon: 'gamepad' },
    { id: 'hardware', icon: 'microchip' },
    { id: 'system', icon: 'gear' },
  ]
  const FIXES = [
    { id: 'fix-valorant-cfg', cat: 'gaming', icon: 'shield-halved', reboot: true, confirm: true },
    { id: 'fix-valorant-hvci', cat: 'gaming', icon: 'memory', reboot: true, confirm: true },
    { id: 'fix-nvidia-cp', cat: 'gaming', icon: 'display', confirm: true },
    { id: 'fix-wifi', cat: 'hardware', icon: 'wifi', reboot: true, confirm: true },
    { id: 'fix-bluetooth', cat: 'hardware', icon: 'tower-broadcast', confirm: true },
    { id: 'fix-usb-ghosting', cat: 'hardware', icon: 'computer-mouse', lghub: true, confirm: true },
    { id: 'fix-phantom-hid', cat: 'hardware', icon: 'keyboard', lghub: true, confirm: true },
    { id: 'fix-lghub-restore', cat: 'hardware', icon: 'gamepad', confirm: true },
    { id: 'fix-2502', cat: 'system', icon: 'triangle-exclamation', confirm: true },
    { id: 'fix-ms-store', cat: 'system', icon: 'shop', confirm: true },
    { id: 'fix-audio', cat: 'system', icon: 'volume-high', confirm: true },
    { id: 'fix-winsock', cat: 'system', icon: 'network-wired', reboot: true, confirm: true },
    { id: 'fix-windows-defender', cat: 'system', icon: 'shield', confirm: true },
    { id: 'fix-print-spooler', cat: 'system', icon: 'print', confirm: true },
    { id: 'fix-search', cat: 'system', icon: 'magnifying-glass', confirm: true },
  ]
  const BY_ID = Object.fromEntries(FIXES.map(f => [f.id, f]))
  // Device ids the phantom device fix removes when Windows lists them but cannot find them (also what the check counts).
  const PHANTOM_PATTERNS = ['VID_36A7&PID_A881', 'VID_045E&PID_0B12', 'VID_045E&PID_02FF', 'VID_046D&PID_C232', 'LGHUBDEVICE']

  /**
   * Which fixes to put first, and why. o: { gpu (name string), isWifi, usbTweakApplied, games (installed game ids) }; verdicts: the answers of
   * lib/fixes/check.js. -> [{ id, why }]. A fix the check saw to be needed comes first (why null: the check's own line says why); a hint from
   * the hardware or games (why = LANG fixes2 key `why_<why>`) counts only while the check cannot tell; a fix the check found fine is never put first.
   */
  function recommend(o = {}, verdicts = null) {
    const out = []
    const stateOf = id => (verdicts && verdicts[id] ? verdicts[id].state : 'unknown')
    for (const f of FIXES) if (stateOf(f.id) === 'needed') out.push({ id: f.id, why: null })
    const add = (id, why) => { if (BY_ID[id] && stateOf(id) === 'unknown' && !out.some(r => r.id === id)) out.push({ id, why }) }
    if (o.usbTweakApplied) { add('fix-usb-ghosting', 'usb'); add('fix-phantom-hid', 'usb') }
    const games = new Set(o.games || [])
    if (games.has('valorant')) { add('fix-valorant-cfg', 'valorant'); add('fix-valorant-hvci', 'valorant') }
    if (String(o.gpu || '').toLowerCase().includes('nvidia')) add('fix-nvidia-cp', 'nvidia')
    if (o.isWifi) add('fix-wifi', 'wifi')
    return out
  }

  const api = { CATS, FIXES, BY_ID, PHANTOM_PATTERNS, recommend }
  root.JylliFixes = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
