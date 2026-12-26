// Single source for the colour theme and the scheme, shared by the main window and every secondary window.
// A theme changes colour only, except Liquid Glass, which also changes the shell's layout (js/glass/, css/lg-*.css): css/theme.css (generated) holds every token for 9 themes x dark/light; this file sets
// <html data-theme> and <html data-scheme>. Old preset ids (forest, amber, ...) resolve through js/theme-data.js aliases.
// Secondary windows apply the saved theme on load; the main window sets <html data-theme-sync="manual"> and calls JylliTheme.applyTheme itself.
(function () {
  const D = window.JylliThemeData || { ids: ['jylli'], aliases: {}, themes: [] }
  const resolve = id => (D.ids.includes(id) ? id : D.ids.includes(D.aliases[id]) ? D.aliases[id] : 'jylli')

  function applyTheme(id) {
    const t = resolve(id)
    const el = document.documentElement
    if (t === 'jylli') delete el.dataset.theme; else el.dataset.theme = t
    // Older builds wrote the accent inline; the generated stylesheet owns it now
    for (const p of ['--c-accent', '--c-accent-rgb', '--pink-rgb', '--cyan-rgb']) el.style.removeProperty(p)
    window.dispatchEvent(new CustomEvent('jylli-theme', { detail: { theme: t } }))
    return t
  }

  // Colour scheme: pref is 'dark' (default), 'light' or 'system' (follows Windows live). Sets <html data-scheme>.
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null
  let pref = 'dark'
  function resolveScheme() { return pref === 'light' || (pref === 'system' && mq && mq.matches) ? 'light' : 'dark' }
  function applyScheme(p) {
    pref = p === 'light' || p === 'system' ? p : 'dark'
    const s = resolveScheme()
    document.documentElement.dataset.scheme = s
    window.dispatchEvent(new CustomEvent('jylli-scheme', { detail: { scheme: s, pref } }))
    return s
  }
  if (mq) mq.addEventListener('change', () => { if (pref === 'system') applyScheme('system') })
  // native caption buttons present (main.js titleBarOverlay): css/jy-chrome.css hides the page's own and keeps their area free
  const wco = () => { const o = navigator.windowControlsOverlay; document.documentElement.toggleAttribute('data-wco', !!(o && o.visible)) }
  if (typeof navigator !== 'undefined' && navigator.windowControlsOverlay) { navigator.windowControlsOverlay.addEventListener('geometrychange', wco); wco() }
  window.JylliTheme = { ids: D.ids, resolve, applyTheme, applyScheme, scheme: () => resolveScheme(), theme: () => resolve(document.documentElement.dataset.theme) }

  // Canvas/SVG code reads token values at draw time through this
  window.cssVar = (name, fallback) => (getComputedStyle(document.documentElement).getPropertyValue(name) || '').trim() || fallback || ''
  // Status colours resolved from the active theme and scheme. Returns a hex value, so callers may append an alpha suffix or paint on a canvas.
  const STATUS_VARS = { ok: ['--j-ok', '#3DD68C'], warn: ['--j-warn', '#F5A524'], err: ['--j-danger', '#F5585C'], info: ['--j-info', '#4C9EFF'], accent: ['--c-accent', '#8B7CF6'], muted: ['--c-text-secondary', '#A9A9B0'] }
  window.jStatus = k => { const v = STATUS_VARS[k] || STATUS_VARS.muted; return window.cssVar(v[0], v[1]) }

  async function init() {
    const q = new URLSearchParams(location.search)
    // Game overlays (fps-hud, fivem-hud) sit on top of games and stay dark: they opt out with data-scheme-lock
    if (!document.documentElement.hasAttribute('data-scheme-lock')) applyScheme(q.get('scheme') || 'dark')
    if (document.documentElement.dataset.themeSync === 'manual') return
    // Main passes ?theme= in the window URL, which also covers windows whose preload has no getSettings
    if (q.get('theme')) { applyTheme(q.get('theme')); return }
    try {
      const st = await window.api.getSettings()
      applyTheme(st && st.theme)
      if (!q.get('scheme') && !document.documentElement.hasAttribute('data-scheme-lock')) applyScheme(st && st.colorScheme)
    } catch { /* bridge unavailable: the default theme applies */ }
  }
  init()
})()
