// Liquid Glass: turns the theme's layout on and, completely, off again. The parts register with add(); each gets ctx.on /
// ctx.observe / ctx.undo, and everything done through them is reverted when another theme is chosen. The main window only.
;(function (root) {
  if (typeof document === 'undefined') return
  const el = document.documentElement
  const parts = []
  let undo = [], on = false
  const reducedMq = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null
  const opaqueMq = root.matchMedia ? root.matchMedia('(prefers-reduced-transparency: reduce)') : null

  const ctx = {
    undo: fn => undo.push(fn),
    on(target, type, fn, opts) { target.addEventListener(type, fn, opts); undo.push(() => target.removeEventListener(type, fn, opts)) },
    observe(node, fn, opts) { if (!node) return; const o = new MutationObserver(fn); o.observe(node, opts); undo.push(() => o.disconnect()) },
    settings: () => root.settings || {},
    route() {
      const R = root.JylliRoutes, page = typeof currentPage === 'undefined' ? 'dashboard' : currentPage
      const at = R.resolve(page)
      if (!at) return { page, section: null, tab: null }
      const tab = (root._activeTab || {})[at.section] || at.tab
      return { page, section: at.section, tab }
    },
    save() { const s = root.settings; if (s && root.api) return root.api.saveSettings(s).catch(() => {}) },
    reduced: () => el.classList.contains('motion-reduced') || !!(reducedMq && reducedMq.matches),
    calm: () => el.dataset.glass === 'calm',
  }

  // Calm: solid glass, no blur, no decorative motion. A game is running, low-resource mode, or Windows transparency is off.
  function calm() {
    const pill = document.getElementById('j-state')
    return !!root._gameRunning || (!!pill && pill.dataset.state !== 'idle') || !!ctx.settings().lowResourceMode || !!(opaqueMq && opaqueMq.matches)
  }
  function refresh() {
    if (!on) return
    el.dataset.glass = calm() ? 'calm' : 'on'
    for (const p of parts) if (p.refresh) try { p.refresh(ctx) } catch (e) { console.error('[glass]', e) }
  }

  function easings() {
    const S = root.JylliSpring
    for (const [name, spring] of Object.entries(S.SPRINGS)) {
      const e = S.linear(spring)
      el.style.setProperty(`--lg-ease-${name}`, e.css)
      el.style.setProperty(`--lg-ms-${name}`, `${e.ms}ms`)
    }
    undo.push(() => Object.keys(S.SPRINGS).forEach(n => { el.style.removeProperty(`--lg-ease-${n}`); el.style.removeProperty(`--lg-ms-${n}`) }))
  }

  function enable() {
    on = true
    el.dataset.glass = 'on'
    undo.push(() => delete el.dataset.glass)
    easings()
    for (const p of parts) try { p.mount(ctx) } catch (e) { console.error('[glass]', e) }
    ctx.on(root, 'jylli-route', refresh)
    ctx.on(root, 'jylli-state', refresh)
    if (opaqueMq) ctx.on(opaqueMq, 'change', refresh)
  }
  function disable() {
    on = false
    for (const fn of undo.splice(0).reverse()) try { fn() } catch (e) { console.error('[glass]', e) }
  }
  function sync() {
    const want = root.JylliTheme.theme() === 'glass'
    if (want && !on) enable()
    else if (!want && on) disable()
    refresh()
  }

  root.JylliGlass = { add: p => { parts.push(p); if (on) { p.mount(ctx); refresh() } }, sync, refresh, ctx, active: () => on }
  root.addEventListener('jylli-theme', sync)
  root.addEventListener('jylli-scheme', refresh)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sync)
  else sync()
})(typeof window !== 'undefined' ? window : globalThis)
