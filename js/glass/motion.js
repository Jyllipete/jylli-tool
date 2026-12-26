// Liquid Glass motion that needs script: the lens behind the header tabs, where a dialog grows from, the entrance once
// per start, and the circular reveal when the theme or light/dark changes. Everything else is CSS (css/lg-motion.css).
;(function (root) {
  if (!root.JylliGlass) return
  const el = document.documentElement

  // ── tab lens: one glass pill that slides to the chosen tab ──
  let lens = null, spring = null, raf = 0

  function draw() {
    if (!lens) return
    const s = spring
    // the faster it moves the longer and flatter it gets
    const stretch = Math.min(0.35, Math.abs(s.x.v) / 2600)
    lens.style.width = `${s.w.x}px`
    lens.style.transform = `translateX(${s.x.x}px) scale(${1 + stretch}, ${1 - stretch * 0.45})`
  }
  function run(to) {
    cancelAnimationFrame(raf)
    let last = 0
    const S = root.JylliSpring
    const frame = now => {
      const dt = last ? (now - last) / 1000 : 1 / 60
      last = now
      S.step(spring.x, to.x, dt, S.SPRINGS.snappy)
      S.step(spring.w, to.w, dt, S.SPRINGS.snappy)
      const done = S.settled(spring.x, to.x, 0.4) && S.settled(spring.w, to.w, 0.4)
      if (done) { spring.x = { x: to.x, v: 0 }; spring.w = { x: to.w, v: 0 } }
      draw()
      raf = done ? 0 : requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
  }
  function place(ctx) {
    const tabs = document.querySelector('#j-head .j-tabs'), active = tabs && tabs.querySelector('.j-tab-active')
    if (!active) { lens = null; return }
    const to = { x: active.offsetLeft, w: active.offsetWidth }
    if (!lens || lens.parentNode !== tabs) {
      lens = document.createElement('span')
      lens.className = 'lg-lens'
      lens.setAttribute('aria-hidden', 'true')
      tabs.prepend(lens)
    }
    // the header is rebuilt on every page change: the spring remembers where the pill was
    if (!spring || ctx.reduced() || ctx.calm() || spring.row !== tabs.textContent) spring = { x: { x: to.x, v: 0 }, w: { x: to.w, v: 0 } }
    spring.row = tabs.textContent
    draw()
    run(to)
  }

  root.JylliGlass.add({
    mount(ctx) {
      const head = document.getElementById('j-head')
      ctx.observe(head, () => place(ctx), { childList: true })
      ctx.on(root, 'resize', () => place(ctx))
      ctx.undo(() => { cancelAnimationFrame(raf); raf = 0; lens?.remove(); lens = null; spring = null })
      place(ctx)

      // ── dialogs, sheets and menus grow from the control that opened them ──
      ctx.on(document, 'pointerdown', e => {
        el.style.setProperty('--lg-ox', `${e.clientX - root.innerWidth / 2}px`)
        el.style.setProperty('--lg-oy', `${e.clientY - root.innerHeight / 2}px`)
      }, true)
      ctx.undo(() => { el.style.removeProperty('--lg-ox'); el.style.removeProperty('--lg-oy') })

      // ── entrance: once, when the boot screen has let go ──
      const loading = document.getElementById('loading')
      let entered = false, t = 0
      const enter = () => {
        if (entered || (loading && loading.style.display !== 'none')) return
        entered = true
        if (ctx.reduced() || ctx.calm()) return
        el.dataset.lgEnter = ''
        t = setTimeout(() => delete el.dataset.lgEnter, 1600)
      }
      ctx.undo(() => { clearTimeout(t); delete el.dataset.lgEnter })
      if (loading && loading.style.display !== 'none') ctx.observe(loading, enter, { attributes: true, attributeFilter: ['style'] })
    },
  })

  // ── theme / scheme reveal: the new look spreads in a circle from the last click ──
  let at = null
  document.addEventListener('pointerdown', e => { at = { x: e.clientX, y: e.clientY, t: performance.now() } }, true)
  function reveal(change) {
    const ctx = root.JylliGlass.ctx
    if (!document.startViewTransition || !at || performance.now() - at.t > 900 || ctx.reduced() || root._gameRunning) return change()
    el.style.setProperty('--lg-rx', `${at.x}px`)
    el.style.setProperty('--lg-ry', `${at.y}px`)
    el.dataset.lgReveal = ''
    const v = document.startViewTransition(() => { change() })
    v.finished.finally(() => { delete el.dataset.lgReveal; el.style.removeProperty('--lg-rx'); el.style.removeProperty('--lg-ry') })
  }
  const T = root.JylliTheme, applyTheme = T.applyTheme, applyScheme = T.applyScheme
  T.applyTheme = id => {
    const next = T.resolve(id), now = T.theme()
    if (next === now || (next !== 'glass' && now !== 'glass')) return applyTheme(id)
    reveal(() => applyTheme(id))
    return next
  }
  T.applyScheme = pref => {
    if (!root.JylliGlass.active()) return applyScheme(pref)
    const was = el.dataset.scheme
    const next = pref === 'light' || (pref === 'system' && root.matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark'
    if (was === next) return applyScheme(pref)
    reveal(() => applyScheme(pref))
    return next
  }
})(typeof window !== 'undefined' ? window : globalThis)
