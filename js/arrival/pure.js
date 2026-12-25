'use strict'
// First-launch setup, pure part: the scenes and where a saved run resumes, what the PC is probably for, and which real findings are
// shown on which part of the instrument. No DOM, no IPC. Unit-tested (test/arrival.test.js).
;(function (root) {
  const SCENES = ['meet', 'use', 'found', 'ask', 'ready']
  const USES = ['fps', 'open', 'stream', 'work', 'mix']

  function greetingKey(hour) {
    const h = ((hour % 24) + 24) % 24
    return h >= 5 && h < 11 ? 'greetMorning' : h >= 11 && h < 17 ? 'greetDay' : h >= 17 && h < 22 ? 'greetEvening' : 'greetNight'
  }

  // scene numbers saved by the setup before 1.7 (welcome, about, your PC, first moves, question, ready)
  const OLD = { 1: 'meet', 2: 'use', 3: 'found', 4: 'found', 5: 'ask', 6: 'ready' }

  /** The scene to open on: an unfinished, not-postponed run continues where it stopped; everything else starts at the beginning. */
  function resumeScene(a) {
    if (!a || a.completedAt || a.deferred) return 'meet'
    const s = typeof a.scene === 'number' ? OLD[a.scene] : a.scene
    return SCENES.includes(s) ? s : 'meet'
  }

  /** The scenes this run goes through: the statistics question is asked only while it has no answer. */
  const scenesFor = consentKnown => SCENES.filter(s => !(s === 'ask' && consentKnown))
  function step(scene, by, consentKnown) {
    const list = scenesFor(consentKnown && scene !== 'ask'), i = list.indexOf(scene)
    return list[Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i) + by))]
  }

  /** Use case answer -> the existing Auto-Optimize preset (settings.aom_use_case). */
  const useCaseMap = useCase => ({ fps: 'fps', open: 'open', stream: 'stream', work: 'mix', mix: 'mix' }[useCase] || 'mix')

  const COMPETITIVE = /counter-?strike|\bcs ?2\b|\bcsgo\b|valorant|fortnite|apex legends|overwatch|rainbow ?six|league of legends|rocket league|call of duty|warzone|pubg|marvel rivals|\bdota/i
  const OPEN_WORLD = /grand theft|\bgta|fivem|red dead|cyberpunk|witcher|elden ring|skyrim|starfield|minecraft|hogwarts|assassin|far cry|forza horizon|baldur|the last of us|god of war/i

  /** A first guess at what the PC is for, from the games found on it. Only ever a preselection. */
  function guessUse(games) {
    const names = (games || []).map(g => String((g && (g.name || g.id)) || g || ''))
    if (!names.length) return 'work'
    const fps = names.some(n => COMPETITIVE.test(n)), open = names.some(n => OPEN_WORLD.test(n))
    return fps && !open ? 'fps' : open && !fps ? 'open' : 'mix'
  }

  /** The parts of the instrument that matter for a use: they step forward while it is chosen. */
  const partsForUse = use => ({ fps: ['gpu', 'cpu', 'display'], open: ['gpu', 'ram', 'storage'], stream: ['cpu', 'gpu', 'ram'], work: ['cpu', 'ram', 'storage'], mix: ['cpu', 'ram', 'gpu', 'storage', 'display'] }[use] || null)

  // Which part each Auto-Optimize finding sits on, and how much it is worth showing first. A finding that is not here is a matter of
  // taste or privacy, not something holding the PC back: it stays in Auto-Optimize.
  const SHOWN = {
    'display-refresh': ['display', 9], 'display-wrong-gpu': ['display', 9], 'display-link-limited': ['display', 7],
    'ram-xmp-off': ['ram', 8], 'ram-single-channel': ['ram', 6],
    'gpu-driver-old': ['gpu', 6], 'rebar-off': ['gpu', 5], 'gpu-power': ['gpu', 3], 'hags': ['gpu', 2], 'gpu-per-app': ['gpu', 2],
    'power-saver': ['cpu', 8], 'power-desktop': ['cpu', 3], 'cpu-microcode': ['cpu', 7], 'x3d-driver': ['cpu', 6], 'x3d-setup': ['cpu', 4], 'hvci-cost': ['cpu', 2],
    'game-on-hdd': ['storage', 7], 'disk-low': ['storage', 8], 'trim-off': ['storage', 5], 'pagefile-off': ['storage', 4], 'junk': ['storage', 2], 'hibernate': ['storage', 1],
    'shield-defender': ['os', 9], 'shield-firewall': ['os', 9], 'shield-update': ['os', 8], 'shield-uac': ['os', 7], 'win10-eol': ['os', 6],
    'startup-apps': ['os', 4], 'bg-capture': ['os', 4], 'game-mode': ['os', 3], 'mouse-accel': ['os', 2],
    'nic-eee': ['board', 2], 'usb-suspend': ['board', 1],
  }
  const IMPACT = { high: 3, medium: 2, low: 1 }

  /** The findings worth saying during setup: at most `max`, the strongest first, one per part before a second on the same part. */
  function pickFindings(findings, max = 3) {
    const all = (findings || []).filter(f => f && SHOWN[f.id]).map(f => ({ f, part: SHOWN[f.id][0], score: (IMPACT[f.impact] || 1) * 10 + SHOWN[f.id][1] }))
      .sort((a, b) => b.score - a.score || a.f.id.localeCompare(b.f.id))
    const picked = []
    for (const x of all) if (picked.length < max && !picked.some(p => p.part === x.part)) picked.push(x)
    for (const x of all) if (picked.length < max && !picked.includes(x)) picked.push(x)
    return picked.sort((a, b) => b.score - a.score || a.f.id.localeCompare(b.f.id)).map(x => Object.assign({ part: x.part }, x.f))
  }

  const api = { SCENES, USES, greetingKey, resumeScene, scenesFor, step, useCaseMap, guessUse, partsForUse, pickFindings }
  root.JylliArrivalPure = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
