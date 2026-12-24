'use strict'
// One queue for everything that wants the screen on its own after a start (the welcome film, first launch, What's New, questions, offers).
// One at a time, lowest `order` first, and only when nothing else owns the screen. Before this each ran on its own timer and they stacked.
// Pure queue (createQueue) is unit-tested; the browser instance is JylliOpenings.
;(function (root) {
  const POLL_MS = 600

  /**
   * ready(): resolves when the app is on screen. busy(): true while something else owns the screen. sleep(ms): injected for tests.
   * add(id, order, run, { delay }): an id already waiting is not queued twice. run() may return a promise.
   */
  function createQueue({ ready, busy, sleep, onError = () => {} }) {
    const items = []
    let running = false

    async function pump() {
      if (running) return
      running = true
      try {
        await ready()
        while (items.length) {
          const wait = items[0].delay
          if (wait) await sleep(wait)
          while (busy()) await sleep(POLL_MS)
          const item = items.shift()   // taken only now: something more urgent added while we waited goes first
          if (!item) break
          try { await item.run() } catch (e) { onError(item.id, e) }
        }
      } finally { running = false }
    }

    function add(id, order, run, { delay = 0 } = {}) {
      if (items.some(i => i.id === id)) return false
      items.push({ id, order, run, delay })
      items.sort((a, b) => a.order - b.order)
      Promise.resolve().then(pump)
      return true
    }

    return { add, pending: () => items.map(i => i.id) }
  }

  const api = { createQueue, POLL_MS }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document !== 'undefined') {
    const busy = () => {
      // JylliTour.blocked covers the splash, first launch, open dialogs, Auto-Optimize, a running game and a hidden window
      if (root.JylliTour && (root.JylliTour.blocked() || root.JylliTour.active)) return true
      if (root.JylliWelcome && root.JylliWelcome.active) return true
      return !!document.getElementById('lock-screen')
    }
    const queue = createQueue({
      ready: () => root._bootFinished || Promise.resolve(),
      busy,
      sleep: ms => new Promise(r => setTimeout(r, ms)),
      onError: (id, e) => { try { root.api.startupTrace(`opening ${id} failed: ${e && e.message}`) } catch {} },
    })
    api.add = queue.add
    api.pending = queue.pending
  }
  root.JylliOpenings = api
})(typeof window !== 'undefined' ? window : globalThis)
