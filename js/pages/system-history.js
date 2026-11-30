'use strict'
// System > History. The page is js/history/{pure,views,page}.js on the change journal; this is the builder the shell calls (js/shell.js TAB_BUILDERS).
function buildChangelog(c) {
  const page = JylliHistoryPage.mount(c)
  registerPageCleanup('changelog', () => { try { page.destroy() } catch {} })
}
