'use strict'
// First-launch setup, the part that is always loaded: decides when it opens and loads the screen only then. The scenes are
// js/arrival/view.js, their sound js/arrival/score.js, the rules js/arrival/pure.js, the styles css/arrival.css.
//   claimBoot()  from the boot screen on a first launch: setup takes the living instrument over, so the app is never seen in between
//   maybeStart() the fallback for a start without a boot screen · start({ rerun }) from Settings
;(function (root) {
  if (typeof document === 'undefined') return
  const FILES = ['js/welcome/mark-data.js', 'js/arrival/score.js', 'js/arrival/view.js']
  let loading = null, active = false, waiting = []

  function load() {
    return loading || (loading = FILES.reduce((chain, src) => chain.then(() => new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) return resolve()
      const s = document.createElement('script')
      s.src = src
      s.onload = resolve
      s.onerror = () => { s.remove(); reject(new Error('could not load ' + src)) }
      document.head.appendChild(s)
    })), Promise.resolve()).catch(e => { loading = null; throw e }))
  }

  const closed = () => { active = false; waiting.splice(0).forEach(done => done()) }

  /** Resolves once the screen covers the window. */
  function start(opts = {}) {
    if (active) return Promise.resolve()
    active = true
    return load()
      .then(() => root.JylliArrivalView.open(Object.assign({ closed }, opts)))
      .catch(e => { try { root.api.startupTrace('setup failed: ' + (e && e.message)) } catch {} closed() })
  }

  const due = () => !(root.settings && root.settings.onboardingDone) && !active
  function maybeStart() { if (due()) start() }
  /** Null when setup is not due; otherwise it takes the boot screen's instrument at once and resolves when it covers the window. */
  function claimBoot() {
    if (!due()) return null
    const handover = root.JylliBoot && root.JylliBoot.handover ? root.JylliBoot.handover() : null
    return start({ handover })
  }
  /** "Finish later" was chosen: Home says so until it is done. */
  const unfinished = s => !!(s && s.arrival && s.arrival.deferred && !s.arrival.completedAt)
  /** Resolves when no setup is on screen: background work that would compete with it waits for this. */
  const whenDone = () => (active || due() ? new Promise(r => waiting.push(r)) : Promise.resolve())

  root.JylliArrival = Object.assign({}, root.JylliArrivalPure, { start, maybeStart, claimBoot, whenDone, unfinished })
  // defined separately: Object.assign would copy the value once, and it would read "not running" for ever
  Object.defineProperty(root.JylliArrival, 'active', { get: () => active })
})(typeof window !== 'undefined' ? window : globalThis)
