'use strict'
// Concierge: a move marked done from Home's catch-up list, and the per-tab hint for moves saved by earlier versions. js/concierge.js ranks.
// State: settings.concierge = { moves: [snapshot…], done: [ids], dismissed: [ids], hidden, hinted: [ids] }.

function conciergeMoveText(m, key) { return tG('concierge', m[key], m.vars) }

function conciergeSave() { settings.concierge = settings.concierge || { moves: [], done: [], dismissed: [] }; api.saveSettings(settings) }

function conciergeMark(id, how) {
  conciergeSave()
  const list = settings.concierge[how] = settings.concierge[how] || []
  if (!list.includes(id)) list.push(id)
  api.saveSettings(settings)
}

/** One "Recommended for you" callout at the top of a tab, once: after its tour ends, or on first visit when tours are off. */
async function conciergeHint(route, c, token) {
  const cg = settings.concierge
  if (!cg || cg.hidden || !(cg.moves || []).length || route.tab === 'home') return
  const m = JylliConcierge.hintFor(route.tab, cg.moves, settings)
  if (!m || (cg.hinted || []).includes(m.id)) return
  const show = () => {
    if (window._navToken !== token || !c.isConnected || c.querySelector('#concierge-hint')) return
    cg.hinted = (cg.hinted || []).concat(m.id); api.saveSettings(settings)
    c.insertAdjacentHTML('afterbegin', String(ui.html`<div id="concierge-hint">${ui.callout(ui.html`<b>${tG('concierge', 'hintTitle')}</b> ${conciergeMoveText(m, 'titleKey')}. ${conciergeMoveText(m, 'whyKey')}`, 'info', 'wand-magic-sparkles')}</div>`))
  }
  show()
}
