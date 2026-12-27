'use strict'
// Everything Premium opens, one entry per feature. The only list: the Premium page, the marks, the welcome film's count, the free pitch
// and test/premium-catalog.test.js all read it. A new Premium gate without an entry here fails the tests.
//   to      where the feature is: { page, tab, view } (ids of js/routes.js and the page's own VIEWS), or { open: 'auto-opti' }
//   simple  the Simple mode page that carries it (js/mode.js), absent when only Advanced has it
//   gates   what main checks: an IPC name ('x', or 'x-*' for a family), 'lib:<folder>' for a module that refuses on its own,
//           '<catalog>:<id>' for a Premium switch, finding, step or setting, 'gameauto:<name>', 'diag:deep'
//   safety  true for switches that lower a protection: they keep their Caution label first and never use the lit look
//   fit     a hardware need status.js can check: 'nvidia' | 'amd-or-intel' | 'fivem'
// Loaded by main (require) and by the page (window.JylliPremiumCatalog). Data and lookups only.
;(function (root) {
  const GROUPS = ['play', 'tune', 'care', 'control']

  const FEATURES = [
    // ── play: what works while you play ──
    { id: 'autoPulse', group: 'play', to: { page: 'compete', view: 'rules' }, simple: 'sm-gameboost', gates: ['gameauto:autoPulse', 'lib:gameauto'] },
    { id: 'gameShield', group: 'play', to: { page: 'compete', view: 'rules' }, gates: ['gameauto:shield'] },
    { id: 'updateGuard', group: 'play', to: { page: 'compete', view: 'rules' }, gates: ['gameauto:updateGuard'] },
    { id: 'latency', group: 'play', to: { page: 'latency-monitor' }, simple: 'sm-results', gates: ['latency2-*', 'lib:latency'] },
    { id: 'fivem', group: 'play', to: { page: 'fivem', view: 'overview' }, simple: 'sm-fivem', fit: 'fivem',
      gates: ['fivem2-*', 'fivem2-session', 'run-tweak', 'open-fivem-hud', 'lib:journal-service'] },
    { id: 'gameTune', group: 'play', to: { page: 'game-opti', view: 'library' }, simple: 'game-opti',
      gates: ['apply-game-tweak', 'list-profiles', 'save-game-bundle', 'lib:games', 'auto:game-settings'] },
    { id: 'gameSheets', group: 'play', to: { page: 'game-opti', view: 'library' }, gates: ['gamecfg-*'] },
    { id: 'compete', group: 'play', to: { page: 'compete' }, simple: 'sm-compete',
      gates: ['pulse2-*', 'pulse-thermal-audit', 'pulse-save-session', 'compete-auto', 'compete:graphics', 'compete:guard', 'compete:proof', 'compete:cores', 'compete:shield', 'compete:services', 'compete-shortcut', 'lib:compete', 'lib:home'] },
    { id: 'quietApps', group: 'play', to: { page: 'app-optimizer', view: 'gametime' }, simple: 'sm-programs', gates: ['lib:apps'] },
    { id: 'fpsHud', group: 'play', to: { page: 'settings' }, gates: ['toggle-fps-hud', 'open-fps-hud-settings', 'setting:ariaFpsHudEnabled'] },
    { id: 'aria', group: 'play', to: { page: 'settings' }, gates: ['aria-start', 'aria-stop', 'setting:ariaEnabled'] },

    // ── tune: what gets more out of the hardware ──
    { id: 'maxMode', group: 'tune', to: { open: 'auto-opti' }, gates: ['lib:auto-opti'] },
    { id: 'liveTuner', group: 'tune', to: { open: 'auto-opti' }, gates: ['auto-opti-tuner-set'] },
    { id: 'corePower', group: 'tune', to: { page: 'hardware', tab: 'cpumem', view: 'switches' }, gates: ['cpumem:cpu-parking', 'cpumem:cstates', 'lib:cpumem'] },
    { id: 'gameCores', group: 'tune', to: { page: 'hardware', tab: 'cpumem', view: 'games' }, gates: ['lib:cpumem'] },
    { id: 'gpuSched', group: 'tune', to: { page: 'hardware', tab: 'gpu', view: 'switches' }, gates: ['gpu:gpu-hags-off', 'lib:gpu'] },
    { id: 'powerFinder', group: 'tune', to: { page: 'hardware', tab: 'gpu', view: 'speed' }, fit: 'nvidia',
      gates: ['gpu-power-limit-set', 'gpu-power-limit-reset', 'lib:gpu', 'auto:gpu-power'] },
    { id: 'gameGpu', group: 'tune', to: { page: 'hardware', tab: 'gpu', view: 'games' }, fit: 'nvidia', gates: ['lib:gpu'] },
    { id: 'powerPlans', group: 'tune', to: { page: 'hardware', tab: 'power', view: 'tune' },
      gates: ['power:intel-power-plan', 'power:amd-power-plan', 'power:pcie-power', 'lib:power'] },
    { id: 'tradeoffs', group: 'tune', safety: true, to: { page: 'hardware', tab: 'cpumem', view: 'switches' },
      gates: ['cpumem:hvci-offload', 'cpumem:vbs-disable', 'cpumem:hypervisor-off'] },
    { id: 'memCheck', group: 'tune', to: { page: 'bios-tuner', view: 'memory' }, gates: ['bios-ram-stress', 'bios2-mem', 'lib:bios'] },

    // ── care: what keeps the PC clean and healthy ──
    { id: 'autopilot', group: 'care', to: { page: 'cleanup', view: 'keep' }, simple: 'sm-auto', gates: ['cleanup2-autopilot-set'] },
    { id: 'spaceMap', group: 'care', to: { page: 'cleanup', view: 'map' }, gates: ['cleanup2-map', 'cleanup2-largest', 'cleanup2-search', 'cleanup2-trash'] },
    { id: 'duplicates', group: 'care', to: { page: 'cleanup', view: 'map' }, gates: ['cleanup2-dupes', 'cleanup2-dupes-remove'] },
    { id: 'unplayed', group: 'care', to: { page: 'cleanup', view: 'map' }, gates: ['cleanup2-games', 'cleanup2-uninstall-game'] },
    { id: 'leftovers', group: 'care', to: { page: 'cleanup', view: 'map' }, gates: ['cleanup2-leftovers'] },
    { id: 'debloatGuard', group: 'care', to: { page: 'debloater' }, gates: ['debloat2-guard-set'] },
    { id: 'startupGuard', group: 'care', to: { page: 'startup-manager', view: 'programs' }, gates: ['lib:startup'] },
    { id: 'deepCheck', group: 'care', to: { page: 'preflight' }, gates: ['diag:deep'] },
    { id: 'runtimes', group: 'care', to: { page: 'preflight', view: 'drivers' }, gates: ['install-runtimes', 'diag:runtimes'] },
    { id: 'driverReset', group: 'care', to: { page: 'preflight', view: 'drivers' }, gates: ['prepare-ddu-reinstall'] },

    // ── control: what puts you in charge ──
    { id: 'scheduler', group: 'control', to: { page: 'scheduler' }, gates: ['lib:scheduler'] },
    { id: 'themes', group: 'control', to: { page: 'personalize' }, gates: ['lib:look'] },
    { id: 'freeze', group: 'control', to: { page: 'process-manager', view: 'programs' }, gates: ['proc2-freeze', 'lib:processes'] },
    { id: 'biosVisit', group: 'control', to: { page: 'bios-tuner', view: 'visit' }, gates: ['bios2-visit', 'bios2-watch-dismiss', 'lib:bios'] },
    { id: 'biosSettings', group: 'control', to: { page: 'bios-tuner', view: 'settings' },
      gates: ['bios2-import', 'bios2-save-list', 'bios2-commit', 'bios2-trial', 'bios2-trial-disarm', 'bios2-restore', 'bios2-restart', 'bios2-scewin-import', 'bios2-read', 'lib:bios'] },
  ]

  const BY_ID = Object.fromEntries(FEATURES.map(f => [f.id, f]))
  const get = id => (Object.prototype.hasOwnProperty.call(BY_ID, id) ? BY_ID[id] : null)
  const inGroup = g => FEATURES.filter(f => f.group === g)

  // Which feature a Premium switch of an engine page belongs to ('cpumem', 'cstates' -> 'corePower'). Unknown ids have none.
  const ofSwitch = (catalog, id) => { const f = FEATURES.find(x => x.gates.includes(catalog + ':' + id)); return f ? f.id : null }

  // Features reachable on a page, for heads and tabs: a tab is marked only when its whole page is Premium.
  const WHOLE_PAGES = { latency: 'latency', fivem: 'fivem', scheduler: 'scheduler' }   // tab id of js/routes.js -> feature
  const ofTab = tabId => (Object.prototype.hasOwnProperty.call(WHOLE_PAGES, tabId) ? WHOLE_PAGES[tabId] : null)

  const api = { GROUPS, FEATURES, BY_ID, WHOLE_PAGES, get, inGroup, ofSwitch, ofTab }
  root.JylliPremiumCatalog = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
