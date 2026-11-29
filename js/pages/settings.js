'use strict'
// Settings tab. The page itself is js/settings/page.js ("Switchboard"); this is the builder the shell calls (js/shell.js TAB_BUILDERS).
function buildSettings(c) {
  JylliSettingsPage.mount(c)
  registerPageCleanup('settings', () => JylliSettingsPage.destroy())
}
