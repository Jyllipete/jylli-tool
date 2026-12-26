// The update card (bottom right) and its title bar button. Everything shown comes from the one update state main holds
// (lib/settings/update-state.js, event settings2-update); this file only remembers whether the card is open or docked.
;(function (root) {
  'use strict'
  if (typeof document === 'undefined') return
  const P = root.JylliUpdatePure
  const T = (k, vars) => root.tG('update', k, vars)
  const esc = s => root.escHtml(s)
  const icon = name => `<svg class="j-ic" aria-hidden="true" focusable="false"><use href="#ji-${name}"/></svg>`
  const mark = '<span class="up-mark" aria-hidden="true"><span class="j-brandmark up-mark-base"></span><span class="j-brandmark up-mark-fill"></span></span>'

  let state = null, card = null, chip = null, live = null
  let open = false, byUser = false, painted = '', timer = null, said = ''

  const view = () => P.view(state)
  const docked = () => (root.settings || {}).updateDocked || null
  const lang = () => root.currentLang === 'fi' ? 'fi' : 'en'

  function build() {
    const bar = document.querySelector('.j-titlebar'), before = document.getElementById('admin-badge')
    if (card || !bar) return
    chip = document.createElement('button')
    chip.type = 'button'; chip.id = 'up-chip'; chip.hidden = true
    chip.setAttribute('aria-controls', 'up-card')
    chip.innerHTML = `${mark}<span class="up-chip-t"></span><span class="up-chip-dot"></span>`
    chip.addEventListener('click', () => (open ? dock() : show(true)))
    bar.insertBefore(chip, before)
    card = document.createElement('section')
    card.id = 'up-card'; card.hidden = true
    card.setAttribute('aria-labelledby', 'up-title')
    card.addEventListener('click', act)
    document.body.appendChild(card)
    live = document.createElement('div')
    live.className = 'up-sr'; live.setAttribute('role', 'status')
    document.body.appendChild(live)
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !open || !(card.contains(e.target) || e.target === chip)) return
      e.preventDefault(); e.stopPropagation(); dock()
    }, true)
  }

  // Something else owns the screen. A card the person opened stays through a game in the background; one that opened itself does not.
  function blocked() {
    const app = document.getElementById('app')
    if (!app || app.classList.contains('hidden') || document.getElementById('lock-screen')) return true
    if (root.JylliWelcome && root.JylliWelcome.active) return true
    if (root.JylliArrival && root.JylliArrival.active) return true
    if (document.querySelector('.modal-overlay.open, .j-modal-backdrop.j-open, #cmd-palette-overlay.open')) return true
    if (root.JylliAutoOpti && root.JylliAutoOpti.active) return true
    return !byUser && (document.body.classList.contains('game-live') || !!(state && state.game))
  }

  function changesHtml() {
    const list = P.changes(state.notes, state.from, state.version, lang())
    if (!list.length) return `<p class="up-note">${esc(T('notesNone'))} <button type="button" class="up-link" data-up="page">${esc(T('page'))}</button></p>`
    return `<h3 class="up-h">${esc(T('whats'))}</h3><ul class="up-list">${list.slice(0, 3).map(c => `<li><em data-kind="${c.kind || 'none'}">${c.kind ? esc(T('k_' + c.kind)) : ''}</em><span>${esc(c.text)}</span></li>`).join('')}</ul>
      <button type="button" class="up-link up-all" data-up="notes">${esc(T('all', { n: list.length }))}${icon('chevron_right')}</button>`
  }

  const button = (act, text, primary) => `<button type="button" class="j-btn ${primary ? 'j-btn-primary' : 'j-btn-ghost'}" data-up="${act}">${esc(text)}</button>`
  const message = (title, text, tone) => `<div class="up-msg"${tone ? ` data-tone="${tone}"` : ''}><b>${esc(title)}</b><p>${esc(text)}</p></div>`

  function bodyHtml(v) {
    if (v === 'available') return [changesHtml(), button('later', T('later')) + button('download', T('download'), true)]
    if (v === 'downloading') return [`${changesHtml()}<div class="up-prog"><div class="up-track" role="progressbar" aria-label="${esc(T('downloading'))}" aria-valuemin="0" aria-valuemax="100"><i></i></div><div class="up-prog-t"><span></span><b></b></div></div>`, button('cancel', T('cancel'))]
    if (v === 'ready') return [message(T('readyT'), T('readyS'), 'ok') + changesHtml(), button('later', T('later')) + button('install', T('restart'), true)]
    if (v === 'waiting') return [message(T('waitingT'), T('waitingS')) + changesHtml(), button('later', T('later'))]
    if (v === 'failed') return [message(T('failedT'), T('failed_' + (state.errorKind || 'other')), 'warn'), button('later', T('later')) + button('download', T('retry'), true)]
    return [message(T('notInstalledT', { from: state.from || '' }), T('notInstalledS'), 'warn'), button('page', T('page')) + button('download', T('retry'), true)]
  }

  function paint() {
    const v = view()
    if (!v) { painted = ''; return }
    const key = [v, state.version, state.errorKind, lang(), !!state.notes, state.size].join('|')
    if (key !== painted) {
      painted = key
      const had = card.contains(document.activeElement)
      const [body, actions] = bodyHtml(v)
      const meta = [state.from ? T('meta', { from: state.from, v: state.version }) : '', state.size ? T('upTo', { n: P.mb(state.size) }) : ''].filter(Boolean).join(' · ')
      card.dataset.view = v
      card.innerHTML = `<header class="up-head">${mark}<div class="up-id"><h2 id="up-title">${esc(T('name', { v: state.version }))}</h2><span>${esc(meta)}</span></div>
        <button type="button" class="up-x" data-up="later" aria-label="${esc(T('dock'))}" title="${esc(T('dock'))}">${icon('subtract')}</button></header>
        <div class="up-body">${body}</div><footer class="up-foot">${actions}</footer>`
      if (had) (card.querySelector('.j-btn-primary') || card.querySelector('.up-x')).focus()
    }
    paintProgress(v)
    paintChip(v)
  }

  // Progress changes many times a second: only the numbers move, nothing is rebuilt.
  function paintProgress(v) {
    const pct = v === 'downloading' ? state.percent : v === 'available' || v === 'failed' ? 0 : 100
    card.style.setProperty('--up-p', pct + '%')
    chip.style.setProperty('--up-p', pct + '%')
    if (v !== 'downloading') return
    const track = card.querySelector('.up-track')
    track.setAttribute('aria-valuenow', String(state.percent))
    const l = P.left(state.eta)
    card.querySelector('.up-prog-t span').textContent = state.total ? T('amount', { a: P.mb(state.transferred), b: P.mb(state.total) }) + (l ? ' · ' + T(l.key, { n: l.n }) : '') : T('starting')
    card.querySelector('.up-prog-t b').textContent = T('chipPct', { p: state.percent })
  }

  function paintChip(v) {
    chip.dataset.view = v
    const text = v === 'downloading' ? T('chipPct', { p: state.percent }) : v === 'ready' ? T('chipReady') : v === 'waiting' ? '' : state.version
    const t = chip.querySelector('.up-chip-t')
    if (t.textContent !== text) t.textContent = text
    const label = T('open', { v: state.version })
    if (chip.getAttribute('aria-label') !== label) { chip.setAttribute('aria-label', label); chip.title = label }
  }

  function announce(v) {
    const key = v === 'available' ? 'sayAvailable' : v === 'ready' ? 'sayReady' : v === 'failed' || v === 'notInstalled' ? 'sayFailed' : null
    const now = key ? T(key, { v: state.version }) : ''
    if (now && now !== said) { said = now; live.textContent = now }
  }

  // Follows the rest of the app: a dialog, setup or a game takes the screen and the card gives it back afterwards.
  function place() {
    const v = view()
    const hide = !v || blocked()
    chip.hidden = !v
    const visible = open && !hide
    if (card.hidden === visible) {
      card.hidden = !visible
      if (visible) animate(true)
    }
    chip.setAttribute('aria-expanded', String(visible))
    document.body.classList.toggle('up-open', visible)
    if (visible) document.documentElement.style.setProperty('--up-h', card.offsetHeight + 'px')
    if (!v && timer) { clearInterval(timer); timer = null }
    else if (v && !timer) timer = setInterval(place, 700)
  }

  // Into the title bar button and back out of it, so it is clear where the card went.
  function animate(entering) {
    if (!card.animate || document.body.classList.contains('game-live') || root.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('motion-reduced')) return null
    const scale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--motion-scale')) || 1
    const a = card.getBoundingClientRect(), b = chip.getBoundingClientRect()
    const at = `translate(${Math.round(b.left + b.width / 2 - (a.left + a.width / 2))}px, ${Math.round(b.top + b.height / 2 - (a.top + a.height / 2))}px) scale(.12)`
    const frames = [{ transform: at, opacity: 0 }, { transform: 'none', opacity: 1 }]
    return card.animate(entering ? frames : frames.reverse(), { duration: 260 * scale, easing: 'cubic-bezier(.3,.9,.3,1)' })
  }

  function show(user) {
    if (!view()) return
    open = true; byUser = !!user
    if (user && root.settings && root.settings.updateDocked) { delete root.settings.updateDocked; save() }
    paint(); place()
  }
  function dock() {
    if (!open) return
    open = false; byUser = false
    if (state && root.settings) { root.settings.updateDocked = state.version; save() }
    const focused = card.contains(document.activeElement)
    const done = () => place()
    const a = card.hidden ? null : animate(false)
    if (a) a.finished.then(done, done); else done()
    if (focused) chip.focus()
  }
  const save = () => { try { root.api.saveSettings(root.settings) } catch {} }

  async function act(e) {
    const b = e.target.closest('[data-up]')
    if (!b || b.disabled) return
    const a = b.dataset.up
    if (a === 'later') return dock()
    if (a === 'notes') return root.showWhatsNew(state.version)
    if (a === 'page') return root.api.openExternal(P.RELEASES_URL)
    if (a === 'cancel') return root.api.cancelUpdate()
    byUser = true
    if (a === 'download') { b.disabled = true; await root.api.downloadUpdate().catch(() => {}); b.disabled = false; return }
    if (a === 'install') {
      b.disabled = true; b.textContent = T('restarting')
      const r = await root.api.installUpdate().catch(() => null)
      if (!r || !r.ok) { painted = ''; paint() }
    }
  }

  function set(next) {
    if (!next) return
    state = next
    build()
    if (!card) return
    const v = view()
    if (!v) { open = false; byUser = false; paint(); place(); return }
    paint()
    announce(v)
    if (!open && P.opensItself(v, state.version, docked(), !!(root.settings || {}).updateAutoDownload)) {
      // its turn in the queue of things that want the screen after a start
      root.JylliOpenings.add('update', 35, () => { if (view() && P.opensItself(view(), state.version, docked(), !!(root.settings || {}).updateAutoDownload)) { open = true; byUser = false; paint(); place() } }, { delay: 600 })
    }
    place()
  }

  let started = false
  function start() {
    if (started) return
    started = true
    root.api.onSettings2Update(set)
    root.api.settings2UpdateState().then(set, () => {})
  }

  root.JylliUpdate = { start, repaint: () => { if (card && state) { painted = ''; said = ''; paint(); place() } }, set }
})(typeof window !== 'undefined' ? window : globalThis)
