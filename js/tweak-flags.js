'use strict'
// Pure rules about the saved `tweak_<id>` flags (page and main; test/tweak-flags.test.js).
;(function (root) {
  // Tweaks that only take effect after a restart and are read back once after each boot. Retired tweaks are not listed: nothing re-applies them.
  const REBOOT_IDS = ['msi-mode', 'gpu-hwsch', 'spectre-meltdown', 'global-timer-resolution', 'hypervisor-off', 'disable-mpo']
  // Two switches for one setting: applying one ends the other, so the other must not later read as "put back".
  const EXCLUSIVE = { 'gpu-hwsch': 'gpu-hags-off', 'gpu-hags-off': 'gpu-hwsch', 'disable-delivery-opt': 'do-solo-mode', 'do-solo-mode': 'disable-delivery-opt' }

  /**
   * What the post-restart read says about the applied restart tweaks. Only an explicit false resets a flag:
   * a probe that failed or could not answer says nothing, and the check runs again at the next start.
   * states = { id: true|false } or null when the probe failed.
   */
  function verifyAfterReboot(settings, states) {
    const out = { verified: [], reset: [], unknown: [] }
    for (const id of REBOOT_IDS) {
      if (settings['tweak_' + id] !== 'applied') continue
      const other = EXCLUSIVE[id]
      if (other && settings['tweak_' + other] === 'applied') { out.verified.push(id); continue }
      const v = states ? states[id] : undefined
      if (v === true) out.verified.push(id)
      else if (v === false) out.reset.push(id)
      else out.unknown.push(id)
    }
    return out
  }

  const api = { REBOOT_IDS, EXCLUSIVE, verifyAfterReboot }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.JylliTweakFlags = api
})(typeof globalThis !== 'undefined' ? globalThis : this)
