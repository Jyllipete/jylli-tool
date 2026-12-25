'use strict'
// Discord gate ("Machined lock"): the screen Jylli Tool shows until a Discord session is verified. Pure rules in js/gate/pure.js, the
// lock in js/gate/core.js, its sound in js/gate/score.js, styles in css/gate.css (prefix gt-), strings in LANG group `gate`. Auth itself
// stays in the main process (api.authStart / authPoll / authVerify / onAuthProgress): this file only shows what is really happening.
// JylliGate.show({ mode, onUnlock }) is called by js/boot-logic.js. mode 'threshold' is the very first screen: the same lock, centred and
// unlit, asks only for the language; `chooseLanguage(lang)` answers { enter, isPremium } and, unless there is already a session, the lock
// glides to its sign-in place and lights up. Nothing is rebuilt on the way, so there is no cut.
;(function (root) {
  const P = root.JylliGatePure
  const INVITE = 'https://discord.gg/jylligraffat'
  const DOWNLOAD = 'https://jyllitool.netlify.app/'
  const T = (k, v) => tG('gate', k, v)
  const STEP_KEYS = ['st_browser', 'st_approve', 'st_verify', 'st_unlocked']
  const IDLE = ['idle', 'expired', 'noSession']
  const CANCELLABLE = ['opening', 'waiting', 'browserFailed']
  const BAD = ['denied', 'offline', 'timeout', 'rate', 'server', 'blocked']
  const GLIDE = 1.1                 // seconds the lock takes from the threshold to its sign-in place
  const DOOR = { en: 'English', fi: 'Suomi' }

  // the flat dial: what shows when there is no 3D (no WebGL2, lost graphics, or a game running)
  const C = 160
  const polar = (r, deg) => { const a = (deg - 90) * Math.PI / 180; return [C + r * Math.cos(a), C + r * Math.sin(a)] }
  const f = n => n.toFixed(2)
  const ticksSvg = () => Array.from({ length: P.TICKS }, (_, i) => {
    const deg = i * 360 / P.TICKS, [x1, y1] = polar(148, deg), [x2, y2] = polar(148 - (i % 10 === 0 ? 13 : 9), deg)
    return `<line class="gt-tick${i % 10 === 0 ? ' gt-tick-major' : ''}" x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"/>`
  }).join('')
  const arcsSvg = () => [118, 98, 78, 58].map(r => {   // outermost = first step, each with its slot at the top
    const [x0, y0] = polar(r, 11), [x1, y1] = polar(r, 349)
    return `<path class="gt-arc" d="M${f(x0)} ${f(y0)} A${r} ${r} 0 1 1 ${f(x1)} ${f(y1)}"/>`
  }).join('')

  const WIN_ICONS = {
    min: '<svg width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M1.5 5.5h8"/></svg>',
    close: '<svg width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M2 2l7 7M9 2L2 9"/></svg>',
  }

  /** The dark accent of the current theme: the lock is always on black. */
  function themeAccent(el) {
    const data = root.JylliThemeData, id = document.documentElement.dataset.theme
    const theme = data && data.themes.find(x => x.id === (data.aliases[id] || id))
    const hex = (theme && theme.swatch.dark) || getComputedStyle(document.documentElement).getPropertyValue('--c-accent').trim()
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '')
    const rgb = m ? [1, 2, 3].map(i => parseInt(m[i], 16)) : [139, 124, 246]
    el.style.setProperty('--gt-accent', `rgb(${rgb.join(' ')})`)
    return rgb.map(v => v / 255)
  }

  /** Both languages at once: nobody has chosen yet. */
  function doorWords() {
    const k = root.JylliArrivalPure.greetingKey(new Date().getHours())
    return { title: [LANG.en.arrival[k], LANG.fi.arrival[k]], sub: LANG.en.gate.th_sub + ' · ' + LANG.fi.gate.th_sub }
  }

  function show({ mode, onUnlock, suggest, chooseLanguage } = {}) {
    const existing = document.getElementById('lock-screen')
    if (existing) return existing
    const { html, raw, esc } = ui
    const el = document.createElement('div')
    el.id = 'lock-screen'
    el.className = 'gt'
    el.tabIndex = -1
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Jylli Tool')
    const g = k => html`<span data-g="${k}">${T(k)}</span>`
    let door = mode === 'threshold'
    const words = door ? doorWords() : null
    const doorHtml = () => html`<section class="gt-door">
        <h1 class="gt-door-title"><span lang="en">${words.title[0]}</span> <span lang="fi">${words.title[1]}</span></h1>
        <p class="gt-door-sub">${words.sub}</p>
        <div class="gt-door-btns" role="group" aria-label="${words.sub}">${['en', 'fi'].map(l => html`<button type="button" class="gt-pick" data-pick="${l}" lang="${l}"><b>${l.toUpperCase()}</b><span>${DOOR[l]}</span></button>`)}</div>
      </section>`
    if (door) el.classList.add('gt-threshold')

    el.innerHTML = String(html`
      <canvas class="gt-canvas" aria-hidden="true"></canvas>
      <header class="gt-bar">
        <div class="gt-bar-brand"><span class="j-brandmark gt-mark-sm" aria-hidden="true"></span><span>Jylli Tool</span></div>
        <div class="gt-bar-sp"></div>
        <div class="gt-lang" role="group" aria-label="${T('b_lang')}" data-gl="b_lang">
          <button type="button" class="gt-lang-btn" data-lang="en">EN</button><button type="button" class="gt-lang-btn" data-lang="fi">FI</button>
        </div>
        <div class="j-winbtns gt-win">
          <button class="j-winbtn" type="button" data-win="min" aria-label="${T('b_min')}" data-gl="b_min">${raw(WIN_ICONS.min)}</button>
          <button class="j-winbtn j-winbtn-close" type="button" data-win="close" aria-label="${T('b_close')}" data-gl="b_close">${raw(WIN_ICONS.close)}</button>
        </div>
      </header>
      <section class="gt-copy">
        <div class="gt-eyebrow" data-g="eyebrow">${T('eyebrow')}</div>
        <h1 class="gt-title" data-g="h_title">${T('h_title')}</h1>
        <p class="gt-sub" data-g="h_sub">${T('h_sub')}</p>
        <ol class="gt-steps">${STEP_KEYS.map((k, i) => html`<li data-i="${i}"><i aria-hidden="true"></i>${g(k)}</li>`)}</ol>
        <div class="gt-status" role="status" aria-live="polite"></div>
        <div class="gt-substatus"></div>
        <div class="gt-actions"></div>
        <ul class="gt-trust">
          <li><i class="fab fa-discord" aria-hidden="true"></i>${g('tr_share')}</li>
          <li>${raw(JylliIcons.svg('lock'))}${g('tr_keep')}</li>
        </ul>
      </section>
      <section class="gt-stage" role="img" aria-label="${T('aria_dial')}" data-gl="aria_dial">
        <svg class="gt-flat-dial" viewBox="0 0 320 320" aria-hidden="true">
          <g>${raw(ticksSvg())}</g>
          <g>${raw(arcsSvg())}</g>
          <image class="gt-flat-mark" href="assets/transparent.png" x="122" y="122" width="76" height="76"/>
        </svg>
        <img class="gt-avatar" alt="" hidden>
      </section>
      ${door ? doorHtml() : ''}
      <footer class="gt-foot">
        <button type="button" class="gt-mute" data-act="mute"></button>
        <span class="gt-ver"></span>
      </footer>`)
    document.body.appendChild(el)
    Promise.resolve(window.api.getAppVersion()).then(v => { if (v) el.querySelector('.gt-ver').textContent = 'v' + v }).catch(() => {})

    const q = s => el.querySelector(s)
    const status = q('.gt-status'), substatus = q('.gt-substatus'), actions = q('.gt-actions'), stage = q('.gt-stage'), avatar = q('.gt-avatar'), canvas = q('.gt-canvas'), mute = q('.gt-mute')
    const tickEls = [...el.querySelectorAll('.gt-tick')], arcEls = [...el.querySelectorAll('.gt-arc')], stepEls = [...el.querySelectorAll('.gt-steps li')]

    // whatever is behind the screen cannot be reached with Tab or a screen reader while it is up
    const behind = [...document.body.children].filter(n => n !== el && n.tagName !== 'SCRIPT' && !n.inert)
    behind.forEach(n => { n.inert = true })
    const release = () => behind.splice(0).forEach(n => { n.inert = false })

    let state = mode === 'expired' ? 'expired' : 'idle', reason = '', url = '', authState = '', deadline = 0, approvedAt = 0
    let run = 0, wake = null, lastLit = -1, closed = false, copied = false, copyFailed = false, slow = false, lost = false, fromSaved = false, granted = null
    let slowTimer = null, tickTimer = null
    const reduced = document.body.classList.contains('motion-reduced') || !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches)

    const sleep = ms => new Promise(r => { const t = setTimeout(r, ms); wake = () => { clearTimeout(t); r() } })

    // ── the lock, the flat dial and the sound ──
    const accent = themeAccent(el)
    const t0 = performance.now()
    const now = () => (performance.now() - t0) / 1000
    let core = null, score = null, raf = 0, mouse = null, game = null, last = 0, slowFrames = 0, frames = 0, still = reduced
    let rung = { done: [], failed: -1 }
    let box = null, glide = null, chosen = false

    function stageBox() {
      const r = stage.getBoundingClientRect()
      return r.width > 40 && r.height > 40 ? { x: r.x, y: r.y, w: r.width, h: r.height } : null
    }
    function measure() {
      if (!core || glide) return
      const r = stageBox()
      if (r) { box = r; core.setBox(r) }
    }
    /** From the middle of the window to the sign-in place, the ticks lighting as it goes. */
    function move(t) {
      const to = stageBox()
      if (!to) return
      const k = Math.min(1, (t - glide.at) / GLIDE), e = root.JylliGL.inOut(k)
      box = { x: glide.from.x + (to.x - glide.from.x) * e, y: glide.from.y + (to.y - glide.from.y) * e, w: glide.from.w + (to.w - glide.from.w) * e, h: glide.from.h + (to.h - glide.from.h) * e }
      core.setBox(box)
      core.ticks(Math.round(P.TICKS * e))
      if (k >= 1) { glide = null; lastLit = -1; lightTicks() }
    }
    function render3D() {
      if (!core || core.lost) return
      if (glide) move(now())
      try { core.frame(still ? 30 : now(), { mouse, still }) } catch (e) { flat('frame: ' + (e && e.message)) }
    }
    const draw = () => { if (still) render3D() }
    function loop(t) {
      raf = 0
      if (!core || still || closed) return
      if (last) {   // slow graphics give up detail before they give up smoothness
        frames++; if (t - last > 26) slowFrames++
        if (frames >= 30) {
          if (slowFrames > 18) { if (core.quality > 0.5) core.setQuality(core.quality * 0.72); else still = true }
          frames = slowFrames = 0
        }
      }
      last = t
      render3D()
      if (still) return
      raf = requestAnimationFrame(loop)
    }
    function flat(why) {
      if (why) { try { api.startupTrace('sign-in screen 3D off: ' + why) } catch {} }
      el.classList.add('gt-flat')
      if (core) { try { core.destroy() } catch {} core = null }
    }
    function start3D() {
      if (core || closed || el.classList.contains('gt-flat')) return
      if (game === true || document.hidden) return flat()
      try { core = root.JylliGateCore && root.JylliGateCore.create(canvas, { accent, mark: root.JylliMarkData, allowSlow: !!root.__bootAllowSlow, onLost: () => flat('context lost') }) } catch (e) { return flat(e && e.message) }
      if (!core) return flat('no WebGL2')
      measure()
      core.set(P.stepsOf(state, reason), still ? 0 : now())
      lastLit = -1; lightTicks()
      if (door) core.ticks(0)
      if (still) render3D(); else raf = requestAnimationFrame(loop)
    }

    const soundOn = () => (root.settings || settings).bootSound !== false
    function paintMute() {
      mute.setAttribute('aria-pressed', String(!soundOn()))
      mute.textContent = T(soundOn() ? 'soundOn' : 'soundOff')
    }
    function startSound(intro) {
      if (score || closed || !soundOn() || game !== false || document.hidden) return
      score = root.JylliGateScore && root.JylliGateScore.create()
      if (score && intro) score.intro()
    }
    /** Sounds the rings that have just seated or jammed. */
    function ringSounds(steps) {
      const core_ = root.JylliGateCore || { SEAT: 0.75, STAGGER: 0.14 }
      let turn = 0
      for (const i of steps.done) if (!rung.done.includes(i)) { if (score) score.ring(i, core_.SEAT * 0.62 + turn * core_.STAGGER); turn++ }
      if (steps.failed >= 0 && steps.failed !== rung.failed && score) score.fail(core_.SEAT * 0.62)
      rung = { done: steps.done, failed: steps.failed }
    }

    function gameAnswer(running) {
      if (game !== null || closed) return
      game = running
      if (running) flat()
      start3D()
      // opening the audio device blocks as long as the 3D setup does: two frames later, so the screen never freezes for both at once
      requestAnimationFrame(() => requestAnimationFrame(() => startSound(true)))
    }
    const gameWait = setTimeout(() => gameAnswer(false), 600)
    Promise.resolve(api.gameRunning ? api.gameRunning() : false).then(v => gameAnswer(v === true)).catch(() => gameAnswer(false))

    // ── render: one function paints the whole screen from (state, reason, url) ──
    function setState(s, extra) { state = s; if (extra && 'reason' in extra) reason = extra.reason; render() }

    function lightTicks() {
      if (door || glide) return
      const waiting = state === 'waiting' || state === 'browserFailed'
      const lit = waiting ? P.ticksLeft(deadline, Date.now()) : (state === 'timeout' ? 0 : P.TICKS)
      if (lit === lastLit) return
      if (waiting && lit > 0 && lit <= 10 && lastLit > lit && score) score.tick()
      lastLit = lit
      tickEls.forEach((t, i) => t.classList.toggle('is-off', i >= lit))
      if (core) { core.ticks(lit); draw() }
      if (waiting && !lost) substatus.dataset.left = T('left', { n: lit })
      if (waiting && !lost && !substatus.classList.contains('is-link')) substatus.textContent = T('left', { n: lit })
    }

    function btn(act, label, kind, icon) {
      return `<button type="button" class="j-btn ${kind === 'primary' ? 'j-btn-primary gt-cta' : kind === 'ghost' ? 'j-btn-ghost' : 'j-btn-secondary'}" data-act="${act}">${icon ? (/^fab /.test(icon) ? `<i class="${icon}" aria-hidden="true"></i>` : JylliIcons.svg(icon)) + ' ' : ''}${esc(label)}</button>`
    }
    const linkRow = (text, act, label) => `<div class="gt-saved">${esc(T(text))} <button type="button" class="j-link" data-act="${act}">${esc(T(label))}</button></div>`

    function actionsFor() {
      const out = []
      const primary = P.primaryAction(state, reason)
      if (primary === 'link') out.push(btn('start', T('b_link'), 'primary', 'fab fa-discord'))
      if (primary === 'again') out.push(btn('start', T('b_again'), 'primary', 'rotate-right'))
      if (primary === 'join') out.push(btn('join', T('b_join'), 'primary', 'fab fa-discord'), btn('start', T('b_joined'), 'secondary'))
      if (primary === 'update') out.push(btn('update', T('b_update'), 'primary', 'download'), btn('start', T('b_again'), 'secondary'))
      if (primary === 'reopen') out.push(btn('reopen', T('b_reopen'), 'primary', 'arrow-up-right-from-square'), btn('copy', copied ? T('b_copied') : T('b_copy'), 'secondary', 'copy'))
      if (state === 'waiting' && slow && url) out.push(btn('reopen', T('b_reopen'), 'secondary', 'arrow-up-right-from-square'), btn('copy', copied ? T('b_copied') : T('b_copy'), 'secondary', 'copy'))
      if (CANCELLABLE.includes(state)) out.push(btn('cancel', T('b_cancel'), 'ghost'))
      // Discord is what signs you in: someone who has never heard of it gets a way to make the account.
      if (['idle', 'noSession'].includes(state)) out.push(linkRow('noAccount', 'register', 'b_register'))
      if ([...IDLE, 'timeout', 'offline', 'rate', 'server', 'blocked', 'denied'].includes(state)) out.push(linkRow('hasAccess', 'saved', 'b_saved'))
      return out.join('')
    }

    function render() {
      if (closed) return
      el.dataset.state = state
      const key = state === 'denied' ? 'd_' + P.reasonKey(reason) : state === 'granted' ? 'g_welcome' : 's_' + state
      status.textContent = state === 'granted' ? P.welcomeLine(T('g_welcome'), granted && granted.profile) : T(key)
      status.classList.toggle('is-bad', BAD.includes(state))
      const waiting = state === 'waiting' || state === 'browserFailed'
      const showLink = copyFailed && url && waiting
      substatus.textContent = state === 'granted' ? T(granted && granted.isPremium ? 'g_premium' : 'g_free')
        : showLink ? T('copyFail') + ' ' + url
          : lost && (waiting || state === 'approved') ? T('lost')
            : waiting ? T('left', { n: P.ticksLeft(deadline, Date.now()) }) : ''
      substatus.classList.toggle('is-link', !!showLink)
      substatus.classList.toggle('is-warn', lost && !showLink)

      const steps = P.stepsOf(state, reason)
      stepEls.forEach((s, i) => { s.classList.toggle('is-on', steps.done.includes(i)); s.classList.toggle('is-live', steps.active === i); s.classList.toggle('is-bad', steps.failed === i) })
      arcEls.forEach((a, i) => { a.classList.toggle('is-on', steps.done.includes(i)); a.classList.toggle('is-live', steps.active === i); a.classList.toggle('is-bad', steps.failed === i) })
      if (core) { core.set(steps, still ? 0 : now()); draw() }
      ringSounds(steps)

      const html2 = actionsFor()
      if (actions.dataset.sig !== html2) {
        // keep the keyboard where it was; a new screen starts on its main action, and never on Cancel
        const held = actions.contains(document.activeElement) ? document.activeElement.dataset.act : null
        actions.innerHTML = html2; actions.dataset.sig = html2
        const next = (held && actions.querySelector(`[data-act="${held}"]`)) || actions.querySelector('.gt-cta')
        if (next) next.focus({ preventScroll: true })
        else if (!el.contains(document.activeElement)) el.focus({ preventScroll: true })
      }
      lastLit = -1; lightTicks()
      clearInterval(tickTimer); tickTimer = null
      if (waiting) tickTimer = setInterval(lightTicks, 250)
    }

    // ── sign-in run ──
    function cancelRun() { run++; if (wake) wake(); clearTimeout(slowTimer); slow = false; lost = false; authState = '' }
    // given up on a sign-in: also close the listener the main process opened for it
    function dropSignIn() { try { Promise.resolve(api.authCancel && api.authCancel()).catch(() => {}) } catch {} }
    function cancel() { cancelRun(); dropSignIn(); setState(mode === 'expired' ? 'expired' : 'idle') }

    async function start() {
      cancelRun(); const token = run
      copied = false; copyFailed = false; url = ''; fromSaved = false; approvedAt = 0
      startSound(false)
      setState('opening')
      let r
      try { r = await api.authStart() } catch { r = { ok: false, reason: 'server' } }
      if (token !== run) return
      if (!r || !r.ok) { setState(P.startState(r && r.reason)); return }
      url = r.url || ''
      authState = r.state
      deadline = Date.now() + P.WINDOW_MS
      slow = false; clearTimeout(slowTimer)
      slowTimer = setTimeout(() => { slow = true; if (state === 'waiting') render() }, 4000)
      setState(r.browserFailed ? 'browserFailed' : 'waiting')
      pollLoop(token, r.state)
    }

    async function pollLoop(token, asked) {
      let fails = 0
      while (token === run && !closed) {
        if (Date.now() >= deadline && state !== 'approved') { dropSignIn(); setState('timeout'); return }
        if (Date.now() >= deadline + 30000) { dropSignIn(); setState('offline'); return }
        let p = null
        try { p = await api.authPoll(asked); fails = 0 } catch { fails++ }
        if (token !== run || closed) return
        if (p && p.status === 'ok') { grant(p); return }
        if (p && p.status === 'denied') { setState('denied', { reason: p.reason || '' }); return }
        if (p && p.status === 'expired') { setState('denied', { reason: 'expired' }); return }   // the bot no longer knows this sign-in
        const gone = fails > 0 || !!(p && p.offline)
        if (gone !== lost) { lost = gone; render() }
        await sleep(state === 'approved' ? 400 : P.POLL_MS)
      }
    }

    function onProgress(ev) {
      if (closed || !ev || ev.step !== 'approved' || !authState || ev.state !== authState) return
      if (state !== 'waiting' && state !== 'browserFailed') return
      approvedAt = Date.now()
      clearTimeout(slowTimer)
      setState('approved')
      if (wake) wake()
    }
    const offProgress = api.onAuthProgress ? api.onAuthProgress(onProgress) : null

    async function checkSaved() {
      cancelRun(); const token = run
      fromSaved = true
      setState('checking')
      let r = null, failed = null
      try { r = await api.authVerify() } catch (e) { failed = e }
      if (token !== run) return
      if (r && r.ok) { grant({ isPremium: r.isPremium === true, profile: r.profile, discordUserId: r.discordUserId }); return }
      setState(failed && P.isOffline(failed) ? 'offline' : 'noSession')
    }

    // the approval arrives while the browser is in front: the lock opens once the window can be seen again
    function whenSeen() {
      if (document.hasFocus() && !document.hidden) return Promise.resolve()
      return new Promise(resolve => {
        const done = () => { clearTimeout(t); window.removeEventListener('focus', done); resolve() }
        const t = setTimeout(done, Math.max(250, (approvedAt || Date.now()) + 2300 - Date.now()))
        window.addEventListener('focus', done)
      })
    }

    async function grant(p) {
      cancelRun()
      granted = { isPremium: p.isPremium === true, profile: p.profile || null }
      const uid = p.discordUserId || null
      avatar.onerror = () => { avatar.onerror = () => { avatar.hidden = true }; avatar.src = P.avatarUrl(uid, null) }   // own picture failed to load: Discord's default one, then nothing
      avatar.src = P.avatarUrl(uid, p.profile)
      setState('granted')
      // the rings finish seating, then the lock opens
      const seated = new Promise(r => setTimeout(r, reduced || !core ? 150 : 700))
      await Promise.all([whenSeen(), seated])
      if (closed) return
      const open = core && !still
      if (open) { core.open(now()); startSound(false); if (score) score.unlock() }
      else if (score) score.unlock()
      if (core && !reduced) {
        const c = core.centre(), box = stage.getBoundingClientRect()
        avatar.style.left = (c.x - box.x) + 'px'; avatar.style.top = (c.y - box.y) + 'px'; avatar.style.width = Math.round(c.unit * 0.6) + 'px'
      }
      setTimeout(() => { if (!closed) { avatar.hidden = false; el.classList.add('gt-granted') } }, open ? 620 : 0)
      setTimeout(reveal, open ? 1500 : 800)
    }

    function reveal() {
      if (closed) return
      el.classList.add('gt-out')
      release()
      if (score) { score.stop(1400); score = null }
      let done = false
      const finish = () => { if (done) return; done = true; close() }
      el.addEventListener('transitionend', e => { if (e.target === el && e.propertyName === 'opacity') finish() })
      setTimeout(finish, 700)
      try { onUnlock && onUnlock(granted && granted.isPremium === true) } catch (e) { try { api.startupTrace?.('gate onUnlock threw: ' + (e && e.message)) } catch {} }
    }

    // ── the threshold ──
    async function pick(lang) {
      if (!door || chosen) return
      chosen = true
      el.classList.add('gt-chosen')
      startSound(false); if (score) score.choose()
      currentLang = lang
      let answer = null
      try { answer = await chooseLanguage(lang) } catch (e) { try { api.startupTrace?.('choose language: ' + (e && e.message)) } catch {} }
      if (closed) return
      if (answer && answer.enter) { granted = { isPremium: answer.isPremium === true }; reveal(); return }
      const from = box
      door = false
      el.classList.remove('gt-threshold', 'gt-chosen')
      const gone = el.querySelector('.gt-door'); if (gone) gone.remove()
      if (core && from && !still) glide = { from, at: now() }
      relang()
      if (core && !glide) { core.ticks(P.TICKS); measure(); draw() }
      const cta = actions.querySelector('.gt-cta'); if (cta) cta.focus({ preventScroll: true })
    }

    // ── events ──
    async function copyLink() {
      if (!url) return
      try {
        await navigator.clipboard.writeText(url)
        copied = true; copyFailed = false; render()
        setTimeout(() => { copied = false; if (!closed) render() }, 1600)
      } catch {
        copyFailed = true; render()   // the link is shown below so it can be selected and copied by hand
      }
    }
    const open = u => { try { api.openExternal(u) } catch {} }

    el.addEventListener('click', e => {
      const w = e.target.closest('[data-win]')
      if (w) { w.dataset.win === 'min' ? api.minimize() : api.close(); return }
      const lg = e.target.closest('[data-lang]')
      if (lg) { setLang(lg.dataset.lang); return }
      const to = e.target.closest('[data-pick]')
      if (to) { pick(to.dataset.pick); return }
      const b = e.target.closest('[data-act]')
      if (!b) return
      switch (b.dataset.act) {
        case 'start': start(); break
        case 'cancel': cancel(); break
        case 'join': open(INVITE); break
        case 'update': open(DOWNLOAD); break
        case 'reopen': if (url) open(url); break
        case 'copy': copyLink(); break
        case 'saved': checkSaved(); break
        case 'register': open('https://discord.com/register'); break
        case 'mute':
          settings.bootSound = !soundOn()
          paintMute()
          Promise.resolve(api.saveSettings(settings)).catch(() => {})
          if (!soundOn()) { if (score) score.stop(200); score = null } else startSound(false)
          break
      }
    })
    // the first ring leans towards its slot while the pointer is on the button that would set it there
    const hover = e => { if (core) core.hover(!!(e.target.closest && e.target.closest('.gt-cta[data-act="start"], .gt-pick'))) }
    el.addEventListener('mouseover', hover)
    el.addEventListener('focusin', hover)
    el.addEventListener('mousemove', e => { mouse = [e.clientX / root.innerWidth * 2 - 1, e.clientY / root.innerHeight * 2 - 1] })

    function onKey(e) {
      if (door) {
        const picks = [...el.querySelectorAll('.gt-pick')], i = picks.indexOf(document.activeElement)
        if (/^Arrow/.test(e.key) && picks.length) { e.preventDefault(); picks[(i + 1) % picks.length].focus() }
        return
      }
      if (e.key === 'Escape' && CANCELLABLE.includes(state)) { e.preventDefault(); cancel() }
      else if (e.key === 'Enter' && !e.target.closest('button, a') && actions.querySelector('.gt-cta')) { e.preventDefault(); actions.querySelector('.gt-cta').click() }
    }
    const onFocus = () => { if (wake && (state === 'waiting' || state === 'browserFailed')) wake() }
    const onVis = () => { el.classList.toggle('is-hidden', document.hidden); if (!document.hidden) onFocus() }
    // back online: a saved session is checked again by itself; a browser tab is never opened without a click
    const onOnline = () => { if (state !== 'offline') return; if (fromSaved) checkSaved(); else setState(mode === 'expired' ? 'expired' : 'idle') }
    const onResize = () => { measure(); draw() }
    document.addEventListener('keydown', onKey)
    window.addEventListener('focus', onFocus)
    window.addEventListener('resize', onResize)
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('online', onOnline)

    function setLang(lang) {
      if (lang === currentLang) return
      currentLang = lang
      try { settings.language = lang; document.documentElement.lang = lang; api.saveSettings(settings).catch(() => {}) } catch {}
      relang()
    }
    function relang() {
      el.querySelectorAll('[data-g]').forEach(n => { n.textContent = T(n.dataset.g) })
      el.querySelectorAll('[data-gl]').forEach(n => { n.setAttribute('aria-label', T(n.dataset.gl)) })
      el.querySelectorAll('.gt-lang-btn').forEach(b => { b.classList.toggle('is-on', b.dataset.lang === currentLang); b.setAttribute('aria-pressed', String(b.dataset.lang === currentLang)) })
      paintMute()
      actions.dataset.sig = ''
      render()
      measure(); draw()
    }

    function close() {
      if (closed) return
      closed = true; run++
      release()
      clearInterval(tickTimer); clearTimeout(slowTimer); clearTimeout(gameWait)
      if (raf) cancelAnimationFrame(raf)
      if (core) { try { core.destroy() } catch {} core = null }
      if (score) { score.stop(120); score = null }
      if (offProgress) offProgress()
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('online', onOnline)
      // the boot screen that follows a first sign-in keeps the black stage; over the running app the window buttons go back
      if (mode === 'expired') { try { api.chromeStage && api.chromeStage(false) } catch {} }
      el.remove()
    }

    try { api.chromeStage && api.chromeStage(true) } catch {}
    relang()
    if (door) { const first = el.querySelector(`.gt-pick[data-pick="${suggest === 'fi' ? 'fi' : 'en'}"]`); if (first) first.focus({ preventScroll: true }) }
    requestAnimationFrame(() => { el.classList.add('gt-in'); measure(); draw() })
    el.__gate = { close, start, state: () => state }
    return el
  }

  root.JylliGate = { show }
})(typeof globalThis !== 'undefined' ? globalThis : this)
