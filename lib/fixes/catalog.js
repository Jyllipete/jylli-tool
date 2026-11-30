'use strict'
// Optimize > Fixes: the ONLY list of fixes the tab offers, and the only place that decides which are suggested for this PC. Pure and UMD.
// Each id is a tweak in main.js (run through `run-fix`). Names and descriptions: LANG fixNames / fixDescs.
//   reboot    the fix itself says it only takes effect after a restart
//   confirm   ask first: it removes something or resets settings (LANG fixes2 `confirm_<id>`)
//   lghub     warn when Logitech G HUB is present
// ("Fullscreen Flicker Fix" was removed: it had no tweak behind it and always failed. See docs/TWEAK_EVIDENCE.md.)
;(function (root) {
  const CATS = [
    { id: 'gaming', icon: 'gamepad' },
    { id: 'hardware', icon: 'microchip' },
    { id: 'system', icon: 'gear' },
  ]
  const FIXES = [
    { id: 'fix-valorant-cfg', cat: 'gaming', icon: 'shield-halved', reboot: true },
    { id: 'fix-valorant-hvci', cat: 'gaming', icon: 'memory', reboot: true },
    { id: 'fix-nvidia-cp', cat: 'gaming', icon: 'display' },
    { id: 'fix-wifi', cat: 'hardware', icon: 'wifi', reboot: true, confirm: true },
    { id: 'fix-bluetooth', cat: 'hardware', icon: 'tower-broadcast' },
    { id: 'fix-usb-ghosting', cat: 'hardware', icon: 'computer-mouse', lghub: true },
    { id: 'fix-phantom-hid', cat: 'hardware', icon: 'keyboard', lghub: true, confirm: true },
    { id: 'fix-lghub-restore', cat: 'hardware', icon: 'gamepad' },
    { id: 'fix-2502', cat: 'system', icon: 'triangle-exclamation' },
    { id: 'fix-ms-store', cat: 'system', icon: 'shop' },
    { id: 'fix-audio', cat: 'system', icon: 'volume-high' },
    { id: 'fix-winsock', cat: 'system', icon: 'network-wired', reboot: true, confirm: true },
    { id: 'fix-windows-defender', cat: 'system', icon: 'shield' },
    { id: 'fix-print-spooler', cat: 'system', icon: 'print', confirm: true },
    { id: 'fix-search', cat: 'system', icon: 'magnifying-glass' },
  ]
  const BY_ID = Object.fromEntries(FIXES.map(f => [f.id, f]))

  /**
   * Which fixes to put first, and why. o: { gpu (name string), isWifi, usbTweakApplied, games (installed game ids) }
   * -> [{ id, why }] where why is a LANG fixes2 key `why_<why>`. Only facts about this PC, never a guess that something is broken.
   */
  function recommend(o = {}) {
    const out = []
    const add = (id, why) => { if (BY_ID[id] && !out.some(r => r.id === id)) out.push({ id, why }) }
    if (o.usbTweakApplied) { add('fix-usb-ghosting', 'usb'); add('fix-phantom-hid', 'usb') }
    const games = new Set(o.games || [])
    if (games.has('valorant')) { add('fix-valorant-cfg', 'valorant'); add('fix-valorant-hvci', 'valorant') }
    if (String(o.gpu || '').toLowerCase().includes('nvidia')) add('fix-nvidia-cp', 'nvidia')
    if (o.isWifi) add('fix-wifi', 'wifi')
    return out
  }

  const api = { CATS, FIXES, BY_ID, recommend }
  root.JylliFixes = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
