'use strict'
// Premium welcome film, the part that is always loaded: decides when the film plays, loads it only then, and keeps the record
// (settings.premiumWelcome). consider() is called whenever the plan may have become Premium; play({ replay: true }) from Settings.
;(function (root) {
  if (typeof document === 'undefined') return
  const C = root.JylliWelcomePure
  const FILES = ['js/welcome/mark-data.js', 'js/welcome/render.js', 'js/welcome/score.js', 'js/welcome/film.js']

  let loading = null, pending = false, current = null, film = null, score = null, playedThisSession = false

  function load() {
    return loading || (loading = FILES.reduce((chain, src) => chain.then(() => new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = src
      s.onload = resolve
      s.onerror = () => { s.remove(); reject(new Error('could not load ' + src)) }
      document.head.appendChild(s)
    })), Promise.resolve()).catch(e => { loading = null; throw e }))
  }

  const trace = msg => { try { root.api.startupTrace(msg) } catch {} }
  const reducedMotion = () => document.documentElement.classList.contains('motion-reduced') || document.body.classList.contains('motion-reduced') ||
    !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const form = () => C.decide({ premium: !!(root.settings && root.settings.isPremium), record: root.settings && root.settings.premiumWelcome, reducedMotion: reducedMotion() })
  const info = () => (typeof sysInfo !== 'undefined' && sysInfo) || {}   // top-level `let` in index.html: shared scope, not on window

  /** The dark-scheme accent of the current theme: the film is always on black. */
  function accent() {
    const id = document.documentElement.dataset.theme, data = root.JylliThemeData
    const t = data && data.themes.find(x => x.id === (data.aliases[id] || id))
    const hex = (t && t.swatch.dark) || getComputedStyle(document.documentElement).getPropertyValue('--j-accent').trim()
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '')
    return m ? [1, 2, 3].map(i => parseInt(m[i], 16) / 255) : [139 / 255, 124 / 255, 246 / 255]
  }

  function prepareSound() {
    if (!score) score = load().then(() => root.JylliWelcomeScore.render()).catch(e => { trace('welcome score: ' + (e && e.message)); return null })
    return score
  }

  function save(record) {
    root.settings.premiumWelcome = record
    return Promise.resolve(root.api.saveSettings(root.settings)).catch(() => {})
  }

  async function suggest() {
    if (!root.settings.onboardingDone) return null
    const found = await root.api.detectGames().catch(() => [])
    const ids = root.JylliConcierge.installedGames(found).map(g => g.id || g.name)
    return C.suggestion(ids, root.JylliMode.isSimple(root.settings))
  }

  function show({ replay, fromBoot, how }) {
    if (current) return current
    current = (async () => {
      await load()
      const sys = info(), boot = (root.JylliBoot && root.JylliBoot.handoff) || {}
      const account = await root.api.authAccount().catch(() => null)
      if (!replay) await save(C.started(root.settings.premiumWelcome, Date.now()))   // before the first frame: a crash cannot replay it for ever
      film = root.JylliWelcomeFilm.open({
        still: how === 'still',
        name: (account && account.profile && account.profile.name) || null,
        facts: C.hardwareLines(sys),
        signature: boot.signature || sys.signature || '',
        glyphRect: fromBoot ? boot.rect || null : null,
        suggestion: suggest().catch(() => null),
        accent: accent(),
        score: how === 'still' ? null : prepareSound(),
        fromBoot,
        allowSlow: !!root.__welcomeAllowSlow,   // preview on a machine without a GPU
      })
      playedThisSession = true
      return film
    })()
    const run = current
    run.then(f => f.done).then(async result => {
      current = film = score = null
      if (result.reason === 'locked') return
      if (!replay) await save(C.completed(root.settings.premiumWelcome, Date.now()))
      if (result.page) root.showPage(result.page)
    }).catch(e => { current = film = null; trace('welcome: ' + (e && e.message)) })
    return run
  }

  /** Queues the film if this account has not been welcomed yet. Safe to call often. */
  function consider() {
    if (pending || current) return false
    const how = form()
    if (!how) return false
    pending = true
    load().then(() => { if (how === 'film') prepareSound() }).catch(e => trace(e.message))
    // after first-launch setup (order 10), which is what the film is the finale of
    root.JylliOpenings.add('welcome', 12, async () => {
      // already shown from the boot screen; or "Finish later" asked for Home, so it waits for the finished setup or the next start
      if (!pending || (root.JylliArrival && root.JylliArrival.unfinished(root.settings))) return
      pending = false
      const h = form()
      if (h) await (await show({ how: h })).done
    })
    return true
  }

  /**
   * Called as the boot screen, or first-launch setup, is about to leave. Returns a promise that resolves once the film covers the window (the boot screen can go
   * then, so the app is never seen in between), or null when the film is not due or something else owns the screen.
   */
  function claimBoot() {
    if (!pending || current || !(root.settings && root.settings.onboardingDone) || document.hidden || root._gameRunning || document.querySelector('.modal-overlay.open, .j-modal-backdrop.j-open, #lock-screen')) return null
    const how = form()
    if (!how) return null
    pending = false
    return Promise.race([show({ how, fromBoot: true }).then(f => f.covered), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 2500))])
  }

  root.JylliWelcome = {
    consider,
    claimBoot,
    play: opts => show({ replay: !!(opts && opts.replay), how: reducedMotion() ? 'still' : 'film' }),
    seek: t => film && film.seek(t),
    get active() { return !!current },
    get due() { return pending },
    get playedThisSession() { return playedThisSession },
  }
})(typeof window !== 'undefined' ? window : globalThis)
