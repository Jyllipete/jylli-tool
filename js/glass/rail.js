// Liquid Glass: the sidebar is a slim rail (css/lg-shell.css); pointing at or focusing a section opens its pages beside
// it, so every page is one click away. The sidebar's own buttons, badges and handlers stay as they are.
;(function (root) {
  if (!root.JylliGlass) return
  const OPEN = 90, CLOSE = 220
  let fly = null, anchor = null, timer = 0

  const make = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; if (text !== undefined) n.textContent = text; return n }

  function close(now) {
    clearTimeout(timer)
    const go = () => {
      if (!fly) return
      fly.classList.remove('lg-open')
      if (anchor) anchor.removeAttribute('aria-expanded')
      anchor = null
    }
    if (now) go(); else timer = setTimeout(go, CLOSE)
  }

  /** What the flyout holds for a sidebar button: the section's pages, and for Settings the Simple/Advanced switch. */
  function fill(ctx, id) {
    const R = root.JylliRoutes, simple = root.JylliMode.isSimple(ctx.settings())
    const section = R.section(id), at = ctx.route()
    fly.textContent = ''
    const title = id === 'settings' ? tUI('navSettings') : simple ? '' : root.Shell.sectionLabel(id)
    if (!title) return false
    fly.append(make('div', 'lg-fly-t', title))
    const tabs = !simple && section && section.tabs.length > 1 ? section.tabs : [{ id, page: id === 'home' ? 'dashboard' : 'settings' }]
    for (const t of tabs) {
      const b = make('button', 'lg-fly-item')
      b.type = 'button'
      b.dataset.tab = t.id
      const icon = make('span', 'lg-fly-ic'); icon.innerHTML = root.JylliSign.navIcon((root.JylliDockPure.ITEMS[t.id] || ['house'])[0])
      const label = id === 'home' ? tUI('navHome') : id === 'settings' ? tUI('navSettings') : root.Shell.tabLabel(t.id)
      b.append(icon, make('span', 'lg-fly-name', label))
      if (t.premium) { const sig = make('span', 'lg-fly-sig'); sig.innerHTML = root.JylliSign.tag(root.JylliPremiumCatalog.ofTab(t.id)); b.append(sig) }
      if (at.section === id && (tabs.length === 1 || at.tab === t.id)) b.setAttribute('aria-current', 'page')
      b.onclick = () => { close(true); showPage(t.page, t.id) }
      if (!simple) b.oncontextmenu = e => { e.preventDefault(); root.JylliGlass.togglePin(ctx, t.id) }
      fly.append(b)
    }
    if (id === 'settings') {
      const modes = make('div', 'lg-fly-modes')
      modes.setAttribute('role', 'group')
      modes.setAttribute('aria-label', tG('simple', 'modeSwitch'))
      for (const m of ['simple', 'advanced']) {
        const b = make('button', 'lg-fly-mode', tG('simple', m === 'simple' ? 'modeSimple' : 'modeAdvanced'))
        b.type = 'button'
        b.dataset.mode = m
        b.setAttribute('aria-pressed', String((m === 'simple') === simple))
        b.onclick = () => { close(true); settingsSetMode(m) }
        modes.append(b)
      }
      fly.append(modes)
    } else if (!simple) fly.append(make('div', 'lg-fly-hint', tG('glass', 'pinHint')))
    return true
  }

  function open(ctx, button) {
    clearTimeout(timer)
    if (!fill(ctx, button.dataset.section)) { close(true); return }
    if (anchor && anchor !== button) anchor.removeAttribute('aria-expanded')
    anchor = button
    button.setAttribute('aria-expanded', 'true')
    const r = button.getBoundingClientRect(), side = document.getElementById('j-sidebar').getBoundingClientRect()
    fly.style.left = `${side.right + 8}px`
    const h = fly.offsetHeight
    const top = Math.max(48, Math.min(r.top - 10, root.innerHeight - h - 12))
    fly.style.top = `${top}px`
    fly.style.setProperty('--lg-from', `${r.top + r.height / 2 - top}px`)
    fly.classList.add('lg-open')
  }

  root.JylliGlass.add({
    mount(ctx) {
      fly = make('div', '')
      fly.id = 'lg-fly'
      document.body.append(fly)
      ctx.undo(() => { clearTimeout(timer); fly.remove(); fly = null; if (anchor) anchor.removeAttribute('aria-expanded'); anchor = null })
      const nav = document.getElementById('j-nav')
      const button = e => e.target.closest && e.target.closest('.j-nav-item[data-section]')
      const want = (b, now) => {
        clearTimeout(timer)
        if (b === anchor) return
        if (now || anchor) open(ctx, b)
        else timer = setTimeout(() => open(ctx, b), OPEN)
      }
      ctx.on(nav, 'pointerover', e => { const b = button(e); if (b) want(b) })
      ctx.on(nav, 'pointerleave', () => close())
      ctx.on(nav, 'focusin', e => { const b = button(e); if (b && b.matches(':focus-visible')) want(b, true) })
      ctx.on(nav, 'click', () => close(true))
      ctx.on(nav, 'keydown', e => {
        const b = button(e)
        if (b && e.key === 'ArrowRight') { e.preventDefault(); open(ctx, b); fly.querySelector('button')?.focus() }
      })
      ctx.on(fly, 'pointerenter', () => clearTimeout(timer))
      ctx.on(fly, 'pointerleave', () => close())
      ctx.on(fly, 'keydown', e => {
        if (e.key === 'Escape' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); const back = anchor; close(true); back?.focus(); return }
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        e.preventDefault()
        const list = [...fly.querySelectorAll('button')], i = list.indexOf(document.activeElement)
        list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus()
      })
      ctx.on(document, 'focusin', e => { if (anchor && !fly.contains(e.target) && !nav.contains(e.target)) close(true) })
      ctx.on(document, 'pointerdown', e => { if (anchor && !fly.contains(e.target) && !nav.contains(e.target)) close(true) })
    },
  })
})(typeof window !== 'undefined' ? window : globalThis)
