'use strict'
// Renders Font Awesome markup (an old-style icon element) as Fluent icons inside the shell chrome and overlays (title bar, nav, status
// bar, toasts, palette, dialogs) while the pages are migrated one by one. Pages keep their own icons until their phase; Phase 6
// removes this file together with Font Awesome. Unknown names render a question mark, which tools/check-design.js already counts.
;(function (root) {
  const SEL = 'i.fa[class*="fa-"]'
  const SKIP = /\bfa-(spin|pulse|fw|solid|regular|brands|xmark-large)\b/
  function name(el) { for (const c of el.classList) if (c.startsWith('fa-') && !SKIP.test(c)) return c; return null }
  function upgrade(scope) {
    const I = root.JylliIcons; if (!I || !scope || !scope.querySelectorAll) return
    scope.querySelectorAll(SEL).forEach(el => {
      const n = name(el); if (!n || !I.id(n)) return
      const t = document.createElement('span'); t.className = 'j-ic-wrap'; t.setAttribute('aria-hidden', 'true')
      if (el.id) t.id = el.id
      t.innerHTML = I.svg(n); t.dataset.ic = I.id(n)
      el.replaceWith(t)
    })
  }
  const SCOPES = '.j-titlebar, #j-sidebar, #j-statusbar, #j-head, .j-toasts, #toast-container, .j-palette-backdrop, #cmd-palette, .modal, [role="dialog"]'
  let queued = false
  function run() { queued = false; document.querySelectorAll(SCOPES).forEach(upgrade) }
  function start() {
    run()
    new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run) } }).observe(document.body, { childList: true, subtree: true })
  }
  root.JylliIconUpgrade = { upgrade, run }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start()
})(window)
