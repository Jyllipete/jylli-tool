'use strict'
// The Premium tag, the same everywhere: the feature's own mark (marks.js) in one of three states.
//   locked (free)   grey mark, dashed outline, the word Premium; a pressable one opens the Premium page at that feature
//   new (yours)     accent mark on a graphite plate, not opened yet
//   used (yours)    the same plate, quiet mark
// A switch that lowers a protection (catalog `safety`) never gets the lit look. Gating itself stays in main: this only draws.
//
//   JylliSign.tag(id, { word, press })  the tag            JylliSign.mark(id)   the mark alone
//   JylliSign.attrs(id)                 data-sig="id" for the control that uses the feature: pressing it counts as "opened"
;(function (root) {
  const node = typeof module !== 'undefined' && module.exports
  const cat = () => root.JylliPremiumCatalog || require('../../lib/premium/catalog')
  const marks = () => root.JylliMarks || require('./marks')

  // What features are switched on right now (premium-status): one that is already on has clearly been opened.
  let onNow = {}

  /** Pure: 'locked' | 'new' | 'used'. o: { premium, used: {id: ts}, on: {id: true} } */
  function stateOf(feature, o) {
    if (!o.premium) return 'locked'
    if (!feature || feature.safety) return 'used'
    return (o.used && o.used[feature.id]) || (o.on && o.on[feature.id]) ? 'used' : 'new'
  }

  const settingsNow = () => root.settings || {}
  const premium = () => !!settingsNow().isPremium
  const state = id => stateOf(cat().get(id), { premium: premium(), used: settingsNow().premiumUsed, on: onNow })

  const attr = v => String(v == null ? '' : v).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';')
  const text = (group, key, vars) => (root.tG ? root.tG(group, key, vars) : key)
  const nameOf = id => text('premiumFeat', 'name_' + id)
  const titleOf = (id, st) => text('premiumSign', st, { name: nameOf(id) })

  function mark(id, cls) {
    return `<svg class="sg-mark${cls ? ' ' + attr(cls) : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path pathLength="1" d="${marks().path(id)}"/></svg>`
  }

  function tag(id, opts) {
    const o = opts || {}, st = state(id), press = o.press && st === 'locked'
    const word = o.word || (st === 'locked' && o.word !== false)
    const inner = `<span class="sg-plate">${mark(id)}</span>${word ? `<span class="sg-word" aria-hidden="true">${attr(text('premiumSign', 'word'))}</span>` : ''}<span class="sg-sr">${attr(titleOf(id, st))}</span>`
    const attrs = `class="sg-tag${o.cls ? ' ' + attr(o.cls) : ''}" data-sig-tag="${attr(id)}" data-sg="${st}" title="${attr(titleOf(id, st))}"`
    return press ? `<button type="button" ${attrs} data-sg-open="${attr(id)}">${inner}</button>` : `<span ${attrs}>${inner}</span>`
  }

  const attrs = id => (cat().get(id) ? `data-sig="${attr(id)}"` : '')
  /** The heading of a Premium section: the large mark beside the feature's name. */
  const head = id => `<div class="sg-head" data-sg-home>${tag(id, { cls: 'sg-lg', word: false })}<span>${attr(nameOf(id))}</span></div>`

  // ── in the page ──
  /** Every tag on screen takes its current state, without rebuilding anything. */
  function refresh() {
    if (!root.document) return
    for (const n of root.document.querySelectorAll('[data-sig-tag]')) {
      const id = n.dataset.sigTag, st = state(id)
      if (n.dataset.sg === st) continue
      n.dataset.sg = st
      n.title = titleOf(id, st)
      const sr = n.querySelector('.sg-sr'); if (sr) sr.textContent = n.title
    }
    paintDot()
  }

  const save = () => { try { Promise.resolve(root.api.saveSettings(root.settings)).catch(() => {}) } catch {} }

  function markUsed(id) {
    if (!premium() || !cat().get(id)) return false
    const used = settingsNow().premiumUsed || {}
    if (used[id]) return false
    root.settings.premiumUsed = Object.assign({}, used, { [id]: Date.now() })
    save(); refresh()
    return true
  }

  function setOn(map) { onNow = map || {}; refresh() }

  /** Reads which features are on (saved settings and cached state only, main: premium-status). */
  async function sync() {
    if (!premium() || !root.api || !root.api.premiumStatus) return null
    let r = null
    try { r = await root.api.premiumStatus() } catch { return null }
    if (r && r.ok) setOn(Object.fromEntries(Object.keys(r.states || {}).filter(id => r.states[id].state === 'on').map(id => [id, true])))
    return r
  }

  // the sidebar and the dock draw Premium with its own mark, every other item with the app's icon set
  const navIcon = name => (name === 'premium' ? mark('premium', 'j-ic') : root.JylliIcons.svg(name))

  // The Premium item in the sidebar and the dock carries a lit dot until its owner has opened the page once.
  function paintDot() {
    if (!root.document) return
    const lit = premium() && !settingsNow().premiumPageSeen
    for (const n of root.document.querySelectorAll('.j-nav-item[data-section="premium"], .lg-app[data-id="premium"]')) n.toggleAttribute('data-sg-dot', lit)
  }
  function pageSeen() {
    if (!premium() || settingsNow().premiumPageSeen) return
    root.settings.premiumPageSeen = Date.now()
    save(); paintDot()
  }

  /** Opens the Premium page at one feature (what a locked tag or button does). */
  function show(id) {
    if (root.JylliPremiumPage) root.JylliPremiumPage.focus(id)
    if (root.showPage) root.showPage('premium')
  }

  // Waits for the destination page to draw, opens its view and brings the feature's tag into sight.
  let seeking = 0
  function seek(id, view) {
    const run = ++seeking, doc = root.document
    let tries = 0, viewed = !view, page = null
    const step = () => {
      if (run !== seeking) return
      const main = doc.getElementById('page-content')
      // eslint-disable-next-line no-undef
      const now = typeof currentPage === 'string' ? currentPage : ''
      if (page === null) page = now
      else if (now !== page) return   // the user went elsewhere
      if (main && !viewed) {
        const seg = main.querySelector(`.tk-seg .j-seg-item[data-id="${view}"]`)
        if (seg) { if (seg.getAttribute('aria-selected') !== 'true') seg.click(); viewed = true }
      }
      const hit = main && viewed && [...main.querySelectorAll(`[data-sig-tag="${id}"]`)].find(n => n.offsetParent !== null)
      if (hit) {
        const at = hit.closest('[data-sg-home]') || hit.parentElement || hit
        at.scrollIntoView({ block: 'center', behavior: doc.documentElement.dataset.motion === 'reduced' ? 'auto' : 'smooth' })
        at.classList.add('sg-here')
        root.setTimeout(() => at.classList.remove('sg-here'), 2600)
        return
      }
      if (++tries < 40) root.setTimeout(step, 150)
    }
    root.setTimeout(step, 200)
  }

  /** Opens the place where a feature lives: its Simple page in Simple mode, else its tab and view. */
  function go(id) {
    const f = cat().get(id)
    if (!f || !root.showPage) return false
    const simple = root.JylliMode && root.JylliMode.isSimple(settingsNow())
    if (simple && f.simple) { root.showPage(f.simple); seek(id, null); return true }
    if (f.to.open === 'auto-opti') { if (root.JylliAutoOpti) root.JylliAutoOpti.open({}); seek(id, null); return true }
    root.showPage(f.to.page, f.to.tab)
    seek(id, f.to.view)
    return true
  }

  function listen(doc) {
    // capture: the control's own handler may rebuild it before the event reaches the document
    doc.addEventListener('click', e => {
      const t = e.target && e.target.closest ? e.target : null
      if (!t) return
      const open = t.closest('[data-sg-open]')
      if (open) { e.preventDefault(); e.stopPropagation(); show(open.dataset.sgOpen); return }
      // "used" = a control was pressed on the feature: the control itself or a section around it says which feature it is
      const control = t.closest('button, input, select, textarea, [role="switch"]')
      const use = control && !control.disabled && control.closest('[data-sig]')
      if (use) markUsed(use.dataset.sig)
    }, true)
    doc.addEventListener('change', e => {
      const use = e.target && e.target.closest && e.target.closest('[data-sig]')
      if (use) markUsed(use.dataset.sig)
    }, true)
  }

  const api = { stateOf, state, mark, tag, attrs, head, refresh, markUsed, setOn, sync, show, go, pageSeen, paintDot, nameOf, navIcon }
  if (node) module.exports = api
  else { root.JylliSign = api; if (root.document) listen(root.document) }
})(typeof window !== 'undefined' ? window : globalThis)
