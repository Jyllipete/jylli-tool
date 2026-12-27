// What the Liquid Glass dock can hold and how pinning changes it (UMD, pure). An item is a tab id of js/routes.js.
;(function (root) {
  const MAX = 9
  const DEFAULT = ['home', 'windows', 'games', 'compete', 'cleanup', 'diagnostics']
  // icon (js/icons.js name) per tab
  const ITEMS = {
    home: ['house'], premium: ['premium'], windows: ['window'], cpumem: ['microchip'], gpu: ['display'], power: ['bolt'], network: ['globe'],
    pulse: ['wave-square'], replay: ['clock'], latency: ['gauge-high'], games: ['gamepad'], apps: ['layer'], fivem: ['car'],
    cleanup: ['broom'], debloat: ['trash'], startup: ['rocket'],
    diagnostics: ['stethoscope'], fixes: ['wrench'], processes: ['diagram-project'], devices: ['keyboard'], bios: ['server'],
    scheduler: ['clock'], restore: ['shield-halved'], history: ['clipboard-list'], settings: ['gear'],
  }
  const has = id => Object.prototype.hasOwnProperty.call(ITEMS, id)

  /** The pins to show: the saved list cleaned of unknown ids and repeats; anything else (never saved, damaged) = the default. */
  function pins(saved) {
    if (!Array.isArray(saved)) return DEFAULT.slice()
    return saved.filter((id, i) => typeof id === 'string' && has(id) && saved.indexOf(id) === i).slice(0, MAX)
  }
  const pinned = (list, id) => list.includes(id)
  /** Pin or unpin. A full dock takes nothing more. */
  function toggle(list, id) {
    if (list.includes(id)) return list.filter(x => x !== id)
    return has(id) && list.length < MAX ? list.concat(id) : list.slice()
  }
  function move(list, id, to) {
    if (!list.includes(id)) return list.slice()
    const out = list.filter(x => x !== id)
    out.splice(Math.max(0, Math.min(out.length, to)), 0, id)
    return out
  }
  /** Magnification of an icon by the pointer's distance from its centre, in px. */
  function magnify(distance, max, reach) {
    const d = Math.abs(distance)
    if (d >= reach) return 1
    return 1 + (max - 1) * Math.cos((d / reach) * Math.PI / 2) ** 2
  }

  const api = { MAX, DEFAULT, ITEMS, pins, pinned, toggle, move, magnify }
  root.JylliDockPure = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
