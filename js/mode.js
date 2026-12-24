'use strict'
// Simple / Advanced mode: the only place that says which mode is in effect and which pages Simple mode opens. Pure data + lookups (UMD).
// The mode only changes what is shown. It never writes, resets or re-applies any other setting.
;(function (root) {
  const MODES = ['simple', 'advanced']

  // Simple mode's own navigation: a sidebar item is one page. `key` is [LANG group, key].
  const SIMPLE = [
    { id: 'home', page: 'dashboard', icon: 'house', key: ['ui', 'navHome'] },
    { id: 'games', page: 'game-opti', icon: 'gamepad', key: ['simple', 'navGames'] },
    { id: 'clean', page: 'cleanup', icon: 'broom', key: ['simple', 'navClean'] },
    { id: 'fix', page: 'fixes', icon: 'screwdriver-wrench', key: ['simple', 'navFix'] },
    { id: 'settings', page: 'settings', icon: 'gear', key: ['ui', 'navSettings'] },
  ]

  // The mode in effect. Before a choice is stored: a profile that already finished first launch keeps the full app, a new one starts Simple.
  function modeOf(settings) {
    const s = settings || {}
    if (MODES.includes(s.experienceMode)) return s.experienceMode
    return s.onboardingDone ? 'advanced' : 'simple'
  }

  const isSimple = settings => modeOf(settings) === 'simple'
  const simpleItem = page => SIMPLE.find(x => x.page === page) || null
  const blocks = (settings, page) => isSimple(settings) && !simpleItem(page)

  const api = { MODES, SIMPLE, modeOf, isSimple, simpleItem, blocks }
  root.JylliMode = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
