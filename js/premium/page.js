'use strict'
// The Premium page: everything Premium opens, each with its mark, one sentence, what it is doing on this PC and one button to the place.
//   owner   not-opened features first in their group; the state comes from main (premium-status), never guessed
//   free    the same list locked, the price and one buy button; after the store has been opened, what happens next and "Check now"
//   Simple  only what Simple can open, plus one line that the rest is in Advanced
// The list is lib/premium/catalog.js; the words are LANG groups premiumFeat and premiumPage.
;(function (root) {
  const ORDER_OF = { new: 0, used: 1, locked: 1 }

  /** Pure: the groups to draw, [{ id, features: [catalog entry] }], not-opened ones first. */
  function plan(catalog, o) {
    const shown = catalog.FEATURES.filter(f => !o.simple || f.simple)
    return catalog.GROUPS.map(id => ({
      id,
      features: shown.filter(f => f.group === id)
        .map((f, i) => ({ f, i, rank: ORDER_OF[o.stateOf(f)] }))
        .sort((a, b) => a.rank - b.rank || a.i - b.i)
        .map(x => x.f),
    })).filter(g => g.features.length)
  }

  if (typeof document === 'undefined') { module.exports = { plan }; return }

  const C = root.JylliPremiumCatalog
  const esc = s => root.ui.esc(String(s))
  const T = (key, vars) => tG('premiumPage', key, vars)
  const F = key => tG('premiumFeat', key)

  let pending = null   // a feature to bring into sight on the next draw (a locked tag was pressed)
  let states = null    // the last premium-status answer
  let note = ''        // what "Check now" found

  const focus = id => { pending = id || null }

  const stateLabel = id => {
    const s = states && states[id]
    if (!s) return ''
    const why = s.why ? `<span class="pm-why">${esc(T('why_' + s.why))}</span>` : ''
    return `<span class="pm-pill" data-s="${esc(s.state)}">${esc(T('state_' + s.state))}</span>${why}`
  }

  function row(f, owner) {
    const caution = f.safety ? `<span class="pm-caution">${JylliIcons.svg('circle-exclamation')}${esc(T('caution'))}</span>` : ''
    const end = owner
      ? `<span class="pm-state" data-state-of="${f.id}">${stateLabel(f.id)}</span><button type="button" class="j-btn j-btn-secondary j-btn-sm pm-open" data-go="${f.id}" aria-label="${esc(T('openName', { name: F('name_' + f.id) }))}">${esc(T('open'))}</button>`
      : ''
    return `<li class="pm-item" data-pm="${f.id}">${root.JylliSign.tag(f.id, { word: false, cls: 'sg-lg' })}<span class="pm-text"><span class="pm-name">${esc(F('name_' + f.id))}${caution}</span><span class="pm-line">${esc(F('text_' + f.id))}</span></span>${end}</li>`
  }

  function headHtml(owner, simple) {
    const n = C.FEATURES.length
    const mark = `<span class="pm-seal">${root.JylliSign.mark('premium', 'pm-seal-mark')}</span>`
    if (owner) {
      const toTry = plan(C, { simple, stateOf: f => root.JylliSign.state(f.id) }).flatMap(g => g.features).filter(f => root.JylliSign.state(f.id) === 'new').length
      return `<section class="pm-head" data-tour="pm-head">${mark}<div class="pm-head-text"><h2>${esc(T('ownT'))}</h2><p>${esc(T('ownS', { n }))} <span class="pm-totry">${esc(toTry ? T('toTry', { n: toTry }) : T('allTried'))}</span></p></div></section>`
    }
    const waiting = root.JylliPremium.waiting()
    const after = waiting
      ? `<div class="pm-after" role="status"><b>${esc(T('afterT'))}</b><span>${esc(note ? T(note) : T('afterS'))}</span><button type="button" class="j-btn j-btn-secondary j-btn-sm" data-act="check">${esc(T('check'))}</button></div>`
      : ''
    return `<section class="pm-head pm-free" data-tour="pm-head">${mark}<div class="pm-head-text"><h2>${esc(T('freeT'))}</h2><p>${esc(T('freeS', { n }))}</p></div>
      <div class="pm-buy"><span class="pm-price"><b>${esc(T('price'))}</b><span>${esc(T('priceNote'))}</span></span><button type="button" class="j-btn j-btn-primary" data-act="buy">${esc(T('buy'))}</button></div></section>${after}`
  }

  function html(owner, simple) {
    const groups = plan(C, { simple, stateOf: f => root.JylliSign.state(f.id) })
    const list = groups.map((g, n) => `<section class="pm-group"${n ? '' : ' data-tour="pm-first"'} aria-labelledby="pm-g-${g.id}"><h3 id="pm-g-${g.id}">${esc(T('group_' + g.id))}<span>${esc(T('groupS_' + g.id))}</span></h3><ul class="pm-list">${g.features.map(f => row(f, owner)).join('')}</ul></section>`).join('')
    const rest = simple ? C.FEATURES.filter(f => !f.simple).length : 0
    return headHtml(owner, simple) + list + (rest ? `<p class="pm-more">${esc(T('simpleMore', { n: rest }))}</p>` : '')
  }

  function mount(c) {
    const host = document.createElement('div')
    host.className = 'pm'
    c.appendChild(host)
    const owner = !!root.settings.isPremium
    const simple = root.JylliMode.isSimple(root.settings)
    const first = owner && !root.settings.premiumPageSeen
    const paint = () => { host.innerHTML = html(owner, simple) }
    paint()
    // The first visit counts once it can be seen: while the welcome film is due or playing over the page, wait for it.
    const arrive = () => {
      if (!host.isConnected) return
      if (root.JylliWelcome && (root.JylliWelcome.due || root.JylliWelcome.active)) { setTimeout(arrive, 500); return }
      // the marks write themselves once, one after another
      host.classList.add('sg-draw')
      host.querySelectorAll('.pm-seal, .pm-item').forEach((n, i) => n.style.setProperty('--sg-delay', `${Math.min(i, 30) * 35}ms`))
      setTimeout(() => host.classList.remove('sg-draw'), 2600)
      root.JylliSign.pageSeen()
    }
    if (first) arrive()

    host.addEventListener('click', async e => {
      const b = e.target.closest('button')
      if (!b) return
      if (b.dataset.go) { root.JylliSign.go(b.dataset.go); return }
      if (b.dataset.act === 'buy') { note = ''; await root.JylliPremium.open(); if (host.isConnected) paint(); return }
      if (b.dataset.act === 'check') {
        b.disabled = true; b.textContent = T('checking')
        let r = null
        try { r = await root.api.authRecheck() } catch {}
        note = !r || !r.ok ? 'waitMin' : r.isPremium ? '' : 'notYet'
        if (host.isConnected) paint()   // a plan that changed rebuilds the whole page (tier-update)
      }
    })

    if (owner) {
      root.JylliSign.sync().then(r => {
        if (!r || !r.ok) return
        states = r.states
        if (host.isConnected) for (const n of host.querySelectorAll('[data-state-of]')) n.innerHTML = stateLabel(n.dataset.stateOf)
      })
    }

    if (pending) {
      const n = host.querySelector(`[data-pm="${CSS.escape(pending)}"]`)
      pending = null
      if (n) setTimeout(() => {
        n.scrollIntoView({ block: 'center' })
        n.classList.add('sg-here')
        setTimeout(() => n.classList.remove('sg-here'), 2600)
      }, 60)
    }
    return host
  }

  root.JylliPremiumPage = { mount, focus, plan }
})(typeof window !== 'undefined' ? window : globalThis)
