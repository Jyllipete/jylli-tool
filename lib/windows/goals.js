'use strict'
// What people want from the Windows tab, as six goals over catalog switches. Pure.
// A member that is a list is one setting with several strengths: any of them satisfies it, the first one is what a review applies.
;(function (root) {
const GOALS = [
  { id: 'game', icon: 'gamepad', members: ['game-dvr', 'game-mode-on', 'disable-background-apps'] },
  { id: 'desktop', icon: 'wand-sparkles', members: ['visual-effects', 'transparency-off', 'menu-delay-short', 'explorer-perf', 'widgets-off'] },
  { id: 'input', icon: 'computer-mouse', members: ['disable-mouse-accel', 'mouse-pointer-1to1', 'sticky-keys-guard', 'usb-suspend'] },
  { id: 'private', icon: 'user-shield', members: [['telemetry', 'telemetry-zero'], 'activity-history-off', 'ceip-policy-off', 'capability-ruleset'] },
  { id: 'clean', icon: 'magnifying-glass', members: ['search-box-local', 'search-cloud-off', 'search-highlights-off', 'win-tips', 'nudge-blocker'] },
  { id: 'updates', icon: 'arrows-rotate', members: ['auto-restart-guard', 'driver-updates-off', ['disable-delivery-opt', 'do-solo-mode']] },
]

const DONE = new Set(['on', 'native', 'restart'])
const TODO = new Set(['off', 'partial', 'drifted'])

/** items = model rows. -> [{ id, icon, total, done, todo: [ids a review would change], ids: [ids shown in the goal], state }] */
function buildGoals(items) {
  const byId = Object.fromEntries(items.map(i => [i.id, i]))
  return GOALS.map(g => {
    let total = 0, done = 0, unknown = 0
    const todo = [], ids = []
    for (const m of g.members) {
      const list = (Array.isArray(m) ? m : [m]).map(id => byId[id]).filter(i => i && !i.retired && i.status !== 'absent')
      if (!list.length) continue
      total++
      const met = list.find(i => DONE.has(i.status)) || list.find(i => i.status === 'unknown' && i.remembered === 'applied')
      if (met) { done++; ids.push(met.id); continue }
      const first = list[0]
      ids.push(first.id)
      // expert switches and switches with a caution for this PC are never part of a one-step review
      if (TODO.has(first.status) && first.tier < 3 && (!first.caution || first.status === 'drifted')) todo.push(first.id)
      else if (first.status === 'unknown') unknown++
    }
    const state = !total ? 'na' : done === total ? 'done' : done ? 'part' : unknown === total ? 'unknown' : 'none'
    return { id: g.id, icon: g.icon, total, done, todo, ids, state }
  }).filter(g => g.total > 0)
}

root.JylliWindowsGoals = { GOALS, buildGoals }
if (typeof module !== 'undefined' && module.exports) module.exports = root.JylliWindowsGoals
})(typeof window !== 'undefined' ? window : globalThis)
