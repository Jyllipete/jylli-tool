'use strict'
// System > Processes. The page is js/processes/{pure,views,page}.js on the engine in lib/processes; this is the builder the shell calls (js/shell.js TAB_BUILDERS).
function buildProcessManager(c) {
  const page = JylliProcessesPage.mount(c)
  registerPageCleanup('process-manager', () => { try { page.destroy() } catch {} })
}
