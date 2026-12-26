// Liquid Glass: the dock, and the live capsule beside it (the existing status bar, same elements and ids). The backdrop
// layer is mounted here too, as the dock's and capsule's glass needs something behind it.
;(function (root) {
  if (!root.JylliGlass) return
  const P = root.JylliDockPure

  // ── backdrop ──
  let back = null
  root.JylliGlass.add({
    mount(ctx) {
      back = document.createElement('div')
      back.id = 'lg-back'
      back.setAttribute('aria-hidden', 'true')
      document.body.prepend(back)
      ctx.undo(() => { back.remove(); back = null; root.JylliBackdrop.forget() })
    },
    refresh(ctx) {
      const name = ctx.settings().glassBackdrop || 'grove', scheme = document.documentElement.dataset.scheme || 'dark'
      if (back.dataset.want === name + ' ' + scheme) return
      back.dataset.want = name + ' ' + scheme
      root.JylliBackdrop.paint(back, name, scheme)
    },
  })

  // ── dock ──
  const items = ctx => {
    if (root.JylliMode.isSimple(ctx.settings())) {
      return root.JylliMode.SIMPLE.map(x => ({ id: x.id, icon: x.icon, label: tG(x.key[0], x.key[1]), open: () => showPage(x.page), named: true }))
    }
    return P.pins(ctx.settings().glassDock).map(id => {
      const t = root.JylliRoutes.SECTIONS.flatMap(s => s.tabs).find(x => x.id === id)
      if (!t) return null
      const label = id === 'home' ? tUI('navHome') : id === 'settings' ? tUI('navSettings') : root.Shell.tabLabel(id)
      return { id, icon: P.ITEMS[id][0], label, open: () => showPage(t.page, t.id), pinnable: true }
    }).filter(Boolean)
  }
  const activeId = ctx => {
    const r = ctx.route()
    if (root.JylliMode.isSimple(ctx.settings())) return (root.JylliMode.simpleItem(r.page) || {}).id
    return r.tab
  }

  function setPins(ctx, list) {
    ctx.settings().glassDock = list
    ctx.save()
    root.JylliGlass.refresh()
  }
  function togglePin(ctx, id) {
    const list = P.pins(ctx.settings().glassDock)
    if (!P.pinned(list, id) && list.length >= P.MAX) { toast(tG('glass', 'dockFull'), '', 'info'); return }
    setPins(ctx, P.toggle(list, id))
  }
  root.JylliGlass.togglePin = togglePin

  let dock = null, built = '', springs = [], raf = 0, pointer = null

  function render(ctx) {
    const list = items(ctx), active = activeId(ctx)
    const key = [currentLang, list.map(i => i.id + (i.named ? '*' : '')).join()].join('|')
    if (key !== built) {
      built = key
      springs = []
      dock.textContent = ''
      for (const it of list) {
        const b = document.createElement('button')
        b.type = 'button'
        b.className = it.named ? 'lg-app lg-app-named' : 'lg-app'
        b.dataset.id = it.id
        b.draggable = !!it.pinnable
        b.setAttribute('aria-label', it.label)
        const icon = document.createElement('span'); icon.className = 'lg-app-icon'; icon.innerHTML = root.JylliSign.navIcon(it.icon)
        const name = document.createElement('span'); name.className = 'lg-app-name'; name.textContent = it.label
        b.append(icon, name)
        b.onclick = it.open
        dock.append(b)
      }
    }
    dock.querySelectorAll('.lg-app').forEach(b => { if (b.dataset.id === active) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current') })
  }

  // magnification: each icon follows its own spring; the loop stops as soon as all have settled
  function tick(last) {
    return now => {
      const S = root.JylliSpring, dt = last ? (now - last) / 1000 : 1 / 60
      let moving = false
      const icons = dock.querySelectorAll('.lg-app-icon')
      icons.forEach((icon, i) => {
        const s = springs[i] || (springs[i] = { x: 1, v: 0, c: 0 })
        const target = pointer === null ? 1 : P.magnify(pointer - s.c, 1.32, 92)
        S.step(s, target, dt, S.SPRINGS.bouncy)
        if (S.settled(s, target)) { s.x = target; s.v = 0 } else moving = true
        icon.style.transform = s.x === 1 ? '' : `translateY(${((1 - s.x) * 22).toFixed(2)}px) scale(${s.x.toFixed(4)})`
      })
      raf = moving ? requestAnimationFrame(tick(now)) : 0
    }
  }
  const run = () => { if (!raf) raf = requestAnimationFrame(tick(0)) }

  root.JylliGlass.add({
    mount(ctx) {
      const bar = document.getElementById('j-statusbar')
      const live = document.createElement('div')
      live.className = 'lg-live'
      live.append(...bar.childNodes)
      dock = document.createElement('div')
      dock.id = 'lg-dock'
      dock.setAttribute('role', 'toolbar')
      bar.append(dock, live)
      built = ''
      ctx.undo(() => {
        cancelAnimationFrame(raf); raf = 0; pointer = null
        dock.remove(); dock = null
        bar.append(...live.childNodes); live.remove()
      })
      ctx.on(dock, 'pointermove', e => {
        if (ctx.reduced() || ctx.calm()) return
        if (pointer === null) dock.querySelectorAll('.lg-app').forEach((b, i) => {
          const r = b.getBoundingClientRect()
          const s = springs[i] || (springs[i] = { x: 1, v: 0 })
          s.c = r.left + r.width / 2
        })
        pointer = e.clientX
        run()
      })
      ctx.on(dock, 'pointerleave', () => { if (pointer !== null) { pointer = null; run() } })
      ctx.on(dock, 'contextmenu', e => {
        const b = e.target.closest('.lg-app')
        if (!b || root.JylliMode.isSimple(ctx.settings())) return
        e.preventDefault()
        togglePin(ctx, b.dataset.id)
      })
      let dragged = null
      ctx.on(dock, 'dragstart', e => { const b = e.target.closest('.lg-app'); if (!b) return; dragged = b.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragged) })
      ctx.on(dock, 'dragover', e => { if (dragged) e.preventDefault() })
      ctx.on(dock, 'drop', e => {
        const b = e.target.closest('.lg-app')
        if (!dragged || !b) return
        e.preventDefault()
        const list = P.pins(ctx.settings().glassDock)
        setPins(ctx, P.move(list, dragged, list.indexOf(b.dataset.id)))
      })
      ctx.on(dock, 'dragend', () => { dragged = null })
    },
    refresh(ctx) {
      dock.setAttribute('aria-label', tG('glass', 'dock'))
      render(ctx)
    },
  })
})(typeof window !== 'undefined' ? window : globalThis)
