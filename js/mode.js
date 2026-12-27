'use strict'
// Simple / Advanced mode: the only place that says which mode is in effect and which pages Simple mode opens. Pure data + lookups (UMD).
// The mode only changes what is shown. It never writes, resets or re-applies any other setting.
;(function (root) {
  const MODES = ['simple', 'advanced']

  // Simple mode's own navigation: a sidebar item is one page. `key` is [LANG group, key].
  const SIMPLE = [
    { id: 'home', page: 'dashboard', icon: 'house', key: ['ui', 'navHome'] },
    { id: 'premium', page: 'premium', icon: 'premium', key: ['ui', 'navPremium'] },
    { id: 'speed', page: 'sm-speed', icon: 'rocket', key: ['simple', 'navSpeed'] },
    { id: 'games', page: 'game-opti', icon: 'gamepad', key: ['simple', 'navGames'] },
    { id: 'clean', page: 'cleanup', icon: 'broom', key: ['simple', 'navClean'] },
    { id: 'fix', page: 'fixes', icon: 'screwdriver-wrench', key: ['simple', 'navFix'] },
    { id: 'look', page: 'personalize', icon: 'palette', key: ['ui', 'navPersonalize'] },
    { id: 'settings', page: 'settings', icon: 'gear', key: ['ui', 'navSettings'] },
  ]

  // Simple mode's sub-pages: they have ids of their own, sit under a sidebar item (`parent`) and stand for the Advanced tabs in `tabs`
  // (tab ids of js/routes.js). "More options in Advanced" opens the first of them. Every tab is reachable from Simple through one of these
  // or through a sidebar page (test/mode.test.js).
  const VIEWS = {
    'sm-speed': { parent: 'speed', hub: true, tabs: [] },
    'sm-boost': { parent: 'speed', icon: 'rocket', tabs: [] },
    'sm-windows': { parent: 'speed', icon: 'desktop', tabs: ['windows'] },
    'sm-cpu': { parent: 'speed', icon: 'microchip', tabs: ['cpumem'] },
    'sm-gpu': { parent: 'speed', icon: 'display', tabs: ['gpu'] },
    'sm-power': { parent: 'speed', icon: 'bolt', tabs: ['power'] },
    'sm-net': { parent: 'speed', icon: 'network-wired', tabs: ['network'] },
    'sm-gameboost': { parent: 'games', icon: 'rocket', tabs: ['compete', 'games'] },
    'sm-compete': { parent: 'games', icon: 'trophy', tabs: ['compete'] },
    'sm-fivem': { parent: 'games', icon: 'gamepad', tabs: ['fivem'] },
    'sm-programs': { parent: 'games', icon: 'window-restore', tabs: ['apps'] },
    'sm-results': { parent: 'games', icon: 'chart-line', tabs: ['replay', 'latency'] },
    'sm-extras': { parent: 'clean', icon: 'eraser', tabs: ['debloat'] },
    'sm-auto': { parent: 'clean', icon: 'clock', tabs: ['scheduler'] },
    'sm-stuck': { parent: 'fix', icon: 'list-check', tabs: ['processes'] },
    'sm-devices': { parent: 'fix', icon: 'computer-mouse', tabs: ['devices'] },
    'sm-bios': { parent: 'fix', icon: 'server', tabs: ['bios'] },
    'sm-back': { parent: 'fix', icon: 'rotate-left', tabs: ['restore', 'history'] },
  }
  // The tabs the sidebar pages themselves stand for.
  const SIDEBAR_TABS = { dashboard: ['home'], 'game-opti': ['games'], cleanup: ['cleanup', 'startup'], fixes: ['fixes', 'diagnostics'], personalize: ['personalize'], premium: ['premium'], settings: ['settings'] }

  // The mode in effect. Before a choice is stored: a profile that already finished first launch keeps the full app, a new one starts Simple.
  function modeOf(settings) {
    const s = settings || {}
    if (MODES.includes(s.experienceMode)) return s.experienceMode
    return s.onboardingDone ? 'advanced' : 'simple'
  }

  const isSimple = settings => modeOf(settings) === 'simple'
  const view = page => (Object.prototype.hasOwnProperty.call(VIEWS, page) ? VIEWS[page] : null)
  // The sidebar item a page sits under: its own, or its parent's for a sub-page.
  const simpleItem = page => SIMPLE.find(x => (view(page) ? x.id === view(page).parent : x.page === page)) || null
  const blocks = (settings, page) => isSimple(settings) && !simpleItem(page)

  const api = { MODES, SIMPLE, VIEWS, SIDEBAR_TABS, modeOf, isSimple, view, simpleItem, blocks }
  root.JylliMode = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
