'use strict'
// Optimize > Fixes. The page is js/fixes/page.js on lib/fixes/catalog.js; this is the builder the shell calls (js/shell.js TAB_BUILDERS).
function buildFixes(c) {
  const page = JylliFixesPage.mount(c)
  registerPageCleanup('fixes', () => { try { page.destroy() } catch {} })
}
