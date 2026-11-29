'use strict'
// System > Scheduler "Rhythm": js/scheduler/{pure,views,page}.js on the engine in lib/scheduler. Free accounts get the Premium pitch.
async function buildScheduler(c) {
  if (!settings.isPremium) { await JylliPremium.build(c, 'scheduler'); return }
  const host = document.createElement('div'); host.id = 'sd-host'; c.appendChild(host)
  const page = JylliSchedulerPage.mount(host)
  registerPageCleanup('scheduler', () => { try { page.destroy() } catch {} host.remove() })
}
