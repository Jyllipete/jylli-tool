'use strict'
// First-launch setup, the screen: the same black stage and the same instrument as the boot scan, which stays alive while a few things
// are asked and the PC's real findings are named on its parts. Nothing on the PC is changed here. Rules in js/arrival/pure.js, the
// loader in js/arrival/arrival.js, sound in js/arrival/score.js, styles in css/arrival.css (prefix ar-), strings LANG group `arrival`.
;(function (root) {
  if (typeof document === 'undefined') return
  const P = root.JylliArrivalPure
  const g = (k, v) => root.tG('arrival', k, v)
  const esc = s => root.escHtml(String(s == null ? '' : s))
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const PARTS = ['cpu', 'ram', 'gpu', 'storage', 'display', 'board', 'os']
  const CHECKS = 14                 // the probes of the Auto-Optimize scan
  const UNFOLD = 1.3, FOLD = 1.1    // seconds
  const USE_LABEL = { fps: 'useFps', open: 'useOpen', stream: 'useStream', work: 'useWork', mix: 'useMix' }
  const RING = { cpu: 34, ram: 58, gpu: 84, os: 104, storage: 118, display: 134, board: 148 }   // the flat drawing's radii
  const WIN = {
    min: '<svg width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M1.5 5.5h8"/></svg>',
    close: '<svg width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M2 2l7 7M9 2L2 9"/></svg>',
  }

  let A = null   // the open run

  const info = () => (typeof sysInfo !== 'undefined' && sysInfo) || {}   // top-level `let` in index.html: shared scope, not on window
  const save = () => Promise.resolve(root.api.saveSettings(root.settings)).catch(() => {})
  const reducedMotion = () => document.body.classList.contains('motion-reduced') || document.documentElement.classList.contains('motion-reduced') ||
    !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches)

  function themeAccent() {
    const data = root.JylliThemeData, id = document.documentElement.dataset.theme
    const t = data && data.themes.find(x => x.id === (data.aliases[id] || id))
    const hex = (t && t.swatch.dark) || getComputedStyle(document.documentElement).getPropertyValue('--c-accent').trim()
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '')
    return m ? [1, 2, 3].map(i => parseInt(m[i], 16) / 255) : [139 / 255, 124 / 255, 246 / 255]
  }

  // ── the run's saved state ──
  function persist(extra) {
    const s = root.settings
    s.arrival = Object.assign({}, s.arrival, { v: 2, scene: A.scene, mode: A.mode, profile: A.profile, startedAt: (s.arrival && s.arrival.startedAt) || Date.now() }, extra)
    return save()
  }

  // ── the instrument ──
  const clock = () => (A.clock ? A.clock() : (performance.now() - A.t0) / 1000)

  function measure() {
    if (!A.core) return
    const r = A.q('.ar-stage').getBoundingClientRect()
    if (r.width > 40 && r.height > 40) A.core.setBox({ x: r.x, y: r.y, w: r.width, h: r.height })
  }
  function render3D() {
    if (!A || !A.core || A.core.lost) return
    try { A.core.frame(A.still ? 30 : clock(), { mouse: A.mouse, still: A.still }) } catch (e) { flat('frame: ' + (e && e.message)); return }
    drawLeader()
  }
  function loop(t) {
    if (!A) return
    A.raf = 0
    if (!A.core || A.still) return
    if (A.last) {   // slow graphics give up detail before they give up smoothness
      A.frames++; if (t - A.last > 26) A.slow++
      if (A.frames >= 30) {
        if (A.slow > 18) { if (A.core.quality > 0.5) A.core.setQuality(A.core.quality * 0.72); else A.still = true }
        A.frames = A.slow = 0
      }
    }
    A.last = t
    render3D()
    if (A && !A.still) A.raf = requestAnimationFrame(loop)
    else if (A) render3D()
  }
  const draw = () => { if (A && A.still) render3D() }

  function flat(why) {
    if (why) { try { root.api.startupTrace('setup 3D off: ' + why) } catch {} }
    A.el.classList.add('ar-flat')
    if (A.score) { A.score.stop(200); A.score = null }
    if (A.core) { try { A.core.destroy() } catch {} A.core = null }
    drawLeader()
  }

  /** Takes the boot screen's instrument over, or builds one from what is already known about this PC. */
  function startInstrument(handover) {
    const canvas = A.q('.ar-canvas')
    if (handover) {
      handover.canvas.className = 'ar-canvas'
      handover.canvas.removeAttribute('id')
      canvas.replaceWith(handover.canvas)
      A.core = handover.core; A.clock = handover.now; A.still = A.still || handover.still; A.signature = handover.signature
      measure()
      if (A.core.folded) A.core.unfold(clock(), A.still ? 0.001 : UNFOLD)
    } else if (!A.game) {
      try { A.core = root.JylliBootCore && root.JylliBootCore.create(canvas, { accent: themeAccent(), allowSlow: !!root.__bootAllowSlow, onLost: () => A && flat('context lost') }) } catch (e) { return flat(e && e.message) }
      if (!A.core) return flat('no WebGL2')
      measure()
      for (const id of PARTS) { const spec = root.JylliBootPure.partSpec(id, info()); if (spec) A.core.set(id, spec, 'live', clock() - 2) }
    } else return flat()
    A.signature = A.signature || info().signature || ''
    if (A.still) render3D(); else A.raf = requestAnimationFrame(loop)
  }

  /** What the instrument shows for the current scene and choices. */
  function pose(over) {
    const s = A.scene, mode = A.preview || A.mode
    const next = Object.assign({
      spread: s === 'ready' ? 0 : mode === 'advanced' ? 1 : 0,
      calm: s === 'ready' ? 0 : mode === 'simple' ? 1 : 0,
      dim: s === 'ask' ? 0.34 : 1,
      focus: s === 'use' ? P.partsForUse(A.previewUse || A.profile.useCase) : null,
      checks: s === 'found' && !A.scanDone ? { done: A.checks, total: CHECKS } : null,
    }, over)
    if (A.core) { A.core.pose(next); draw() }
    A.el.querySelectorAll('.ar-flat-part').forEach(c => c.classList.toggle('is-on', !!(next.focus && next.focus.includes(c.dataset.part))))
  }

  /** A hairline from the finding being named to the part it sits on. */
  function drawLeader() {
    const line = A && A.q('.ar-leader path'), dot = A && A.q('.ar-leader circle')
    if (!line) return
    const item = A.lead && A.el.querySelector(`.ar-find[data-id="${A.lead.id}"]`), to = item && A.core && A.core.anchor(A.lead.part)
    if (!item || !to) { line.setAttribute('d', ''); dot.setAttribute('r', '0'); return }
    const r = item.getBoundingClientRect(), x = r.right + 6, y = r.top + r.height / 2
    const mid = Math.min(x + 48, (x + to.x) / 2)
    line.setAttribute('d', `M${x.toFixed(1)} ${y.toFixed(1)}H${mid.toFixed(1)}L${to.x.toFixed(1)} ${to.y.toFixed(1)}`)
    dot.setAttribute('cx', to.x.toFixed(1)); dot.setAttribute('cy', to.y.toFixed(1)); dot.setAttribute('r', '3')
  }
  function lead(f) {
    A.lead = f
    A.el.querySelectorAll('.ar-find').forEach(n => n.classList.toggle('is-lead', !!f && n.dataset.id === f.id))
    pose(f ? { focus: [f.part] } : undefined)
    drawLeader()
  }

  // ── sound ──
  const soundOn = () => root.settings.bootSound !== false
  function startSound() {
    if (A.score || A.el.classList.contains('ar-flat') || !soundOn() || document.hidden) return   // the flat version is silent
    A.score = root.JylliArrivalScore && root.JylliArrivalScore.create()
    if (A.score) A.score.layer(P.SCENES.indexOf(A.scene) + 1)
  }
  function paintMute() {
    const b = A.q('[data-act="mute"]')
    b.setAttribute('aria-pressed', String(!soundOn()))
    b.textContent = g(soundOn() ? 'soundOn' : 'soundOff')
  }

  // ── findings ──
  function title(f) {
    const L = root.LANG || LANG
    return A.mode === 'simple' && L.en.simple && L.en.simple['f_' + f.id] ? root.tG('simple', 'f_' + f.id, f.vars) : root.tG('autoOpti', f.titleKey, f.vars)
  }
  const why = f => root.tG('autoOpti', f.whyKey, f.vars)
  const findingsNow = () => (A.scan && A.scan.ok ? P.pickFindings(A.scan.findings) : [])

  function startScan() {
    let off = null
    const run = A
    try {
      off = root.api.onAoScanProgress(ev => {
        if (A !== run || !ev || ev.state === 'start') return
        run.probes.add(ev.probe)
        run.checks = Math.min(CHECKS, run.probes.size)
        if (run.scene === 'found' && !run.scanDone) { paintChecks(); pose() }
      })
    } catch {}
    run.scanning = root.api.aoScan({}).catch(e => ({ ok: false, reason: 'scan-failed', error: String(e && e.message || e) })).then(r => {
      if (typeof off === 'function') off()
      if (A !== run) return
      run.scan = r || { ok: false }
      run.scanDone = true
      if (run.scene === 'found') showFindings()
    })
  }
  const checksText = () => (A.checks < CHECKS ? g('checksN', { done: A.checks, total: CHECKS }) : g('checksDone'))
  const paintChecks = () => { const n = A.q('#ar-checks'); if (n) n.textContent = checksText() }

  async function showFindings() {
    const run = A, list = findingsNow(), ok = !!(A.scan && A.scan.ok)
    const head = !ok ? g(A.scan && A.scan.reason === 'game-running' ? 'foundGame' : 'foundFail') : list.length ? g(list.length === 1 ? 'foundN_1' : 'foundN', { n: list.length }) : g('foundNone')
    A.q('#ar-title').textContent = head
    A.q('#ar-checks').textContent = !ok ? g('foundLater') : list.length ? g('foundSub') : g('foundNoneSub')
    const box = A.q('.ar-finds')
    box.innerHTML = list.map(f => `<li><button type="button" class="ar-find" data-id="${esc(f.id)}">
      <span class="ar-find-t">${esc(title(f))}</span>${A.mode === 'advanced' ? `<span class="ar-find-w">${esc(why(f))}</span>` : ''}
      <span class="ar-find-part">${esc(g('part_' + f.part))}${f.confidence === 'likely' ? ' · ' + esc(g('likely')) : ''}</span></button></li>`).join('')
    A.list = list
    announce([head, ...list.map(title)].join('. '))
    pose()
    const items = [...box.querySelectorAll('.ar-find')]
    // one at a time, each on its own part
    for (let i = 0; i < list.length; i++) {
      await wait(A.still ? 0 : i ? 1500 : 400)
      if (A !== run || A.scene !== 'found' || !items[i].isConnected) return
      items[i].classList.add('is-in')
      if (A.touched) continue          // the person is looking for themselves: nothing moves their focus
      lead(list[i])
      if (A.score) A.score.note(i)
    }
  }

  // ── scenes ──
  const radio = (name, value, on, inner, tab = on) => `<button type="button" class="ar-choice" role="radio" aria-checked="${on}" tabindex="${tab ? 0 : -1}" data-name="${name}" data-v="${value}">${inner}</button>`
  const button = (act, label, primary) => `<button type="button" class="ar-btn${primary ? ' ar-btn-primary' : ''}" data-act="${act}">${esc(label)}</button>`
  const actions = (...b) => `<div class="ar-actions">${b.join('')}</div>`

  function hardwareLine() {
    const i = info(), B = root.JylliBootPure
    return [i.cpu && B.tidyName('cpu', i.cpu), i.gpu && B.tidyName('gpu', i.gpu), i.ramGB ? i.ramGB + ' GB' : ''].filter(Boolean).join('  ·  ')
  }
  const greeting = () => g(P.greetingKey(new Date().getHours())).replace(/\.$/, '') + (A.name ? ', ' + A.name : '') + '.'

  const SCENE = {
    meet: () => ({
      eyebrow: g('eyebrowMeet'), title: greeting(),
      body: `<p class="ar-sub">${esc(g('meetSub'))}</p><p class="ar-hw">${esc(hardwareLine())}</p>
        <p class="ar-q" id="ar-q">${esc(g('modeAsk'))}</p>
        <div class="ar-choices ar-pair" role="radiogroup" aria-labelledby="ar-q">${[['simple', 'modeSimpleT', 'modeSimpleS'], ['advanced', 'modeAdvT', 'modeAdvS']].map(([v, t, s]) => radio('mode', v, A.mode === v, `<b>${esc(g(t))}</b><span>${esc(g(s))}</span>`)).join('')}</div>
        ${actions(button('next', g('continue'), true))}`,
    }),
    use: () => ({
      eyebrow: g('eyebrowUse'), title: g('useT'),
      body: `<p class="ar-sub" id="ar-why">${esc(whyUse())}</p>
        <div class="ar-choices ar-list" role="radiogroup" aria-labelledby="ar-title">${P.USES.map((v, i) => radio('use', v, A.profile.useCase === v, `<b>${esc(g(USE_LABEL[v]))}</b>`, A.profile.useCase ? A.profile.useCase === v : i === 0)).join('')}</div>
        ${actions(button('back', g('back')), button('next', g('continue'), true))}`,
    }),
    found: () => ({
      eyebrow: g('eyebrowFound'), title: g('scanT'),
      body: `<p class="ar-sub" id="ar-checks">${esc(checksText())}</p><ul class="ar-finds"></ul>
        ${actions(button('back', g('back')), button('next', g('continue'), true))}`,
    }),
    ask: () => ({
      eyebrow: g('eyebrowAsk'), title: g('askTitle'),
      body: `<p class="ar-sub">${esc(g('askBody'))}</p><div class="ar-actions ar-equal">${button('yes', g('askYes'))}${button('no', g('askNo'))}</div>
        ${actions(button('back', g('back')))}`,
    }),
    ready: () => {
      const n = findingsNow().length
      return {
        eyebrow: g('eyebrowReady'), title: g('readyT'),
        body: `<p class="ar-sub">${esc(n ? g(n === 1 ? 'readyFound_1' : 'readyFound', { n }) : g('readyClean'))}</p>
          ${actions(button('boost', g('readyBoost'), true), button('home', g('readyOpen')))}<p class="ar-note">${esc(g('boostNote'))}</p>`,
      }
    },
  }

  function whyUse() {
    const n = A.games ? A.games.length : null
    return n == null ? g('lookingGames') : n === 0 ? g('gamesNone') : g(n === 1 ? 'gamesN_1' : 'gamesN', { n })
  }

  const announce = text => { const n = A.q('.ar-sr'); if (n) n.textContent = text }

  function paintDots() {
    const list = P.scenesFor(root.settings.analyticsConsent !== undefined && A.scene !== 'ask')
    const at = list.indexOf(A.scene)
    A.q('.ar-dots').innerHTML = list.map((s, i) => `<i class="${i < at ? 'is-done' : i === at ? 'is-on' : ''}"></i>`).join('')
    A.q('.ar-dots').setAttribute('aria-label', g('stepOf', { i: at + 1, n: list.length }))
  }

  /** Builds a scene's words once. Choices then change in place: nothing replays and the focus stays where it was. */
  function show(scene) {
    A.scene = scene
    A.preview = A.previewUse = null
    A.lead = null
    A.touched = false
    const view = SCENE[scene](), copy = A.q('.ar-copy')
    copy.innerHTML = `<div class="ar-scene" data-scene="${scene}"><div class="ar-eyebrow">${esc(view.eyebrow)}</div><h1 class="ar-title" id="ar-title">${esc(view.title)}</h1>${view.body}</div>`
    paintDots()
    persist()
    announce(view.title)
    if (A.score) A.score.layer(P.SCENES.indexOf(scene) + 1)
    pose()
    drawLeader()
    const first = copy.querySelector('[role="radio"][aria-checked="true"]') || copy.querySelector('.ar-btn-primary') || copy.querySelector('.ar-btn')
    if (first) first.focus({ preventScroll: true })
    if (scene === 'found' && A.scanDone) showFindings()
    if (scene === 'ready') seal()
  }

  function seal() {
    if (A.core) { A.core.fold(A.signature, clock(), A.still ? 0.001 : FOLD); draw() }
    if (A.score) A.score.seal()
  }

  const go = by => {
    if (A.scene === 'ready' && by < 0 && A.core) A.core.unfold(clock(), UNFOLD)
    show(P.step(A.scene, by, root.settings.analyticsConsent !== undefined))
  }

  function choose(button_) {
    const name = button_.dataset.name, v = button_.dataset.v
    for (const n of A.el.querySelectorAll(`.ar-choice[data-name="${name}"]`)) { const on = n === button_; n.setAttribute('aria-checked', String(on)); n.tabIndex = on ? 0 : -1 }
    if (name === 'mode') A.mode = v
    else { A.profile.useCase = v; A.useTouched = true }
    A.preview = A.previewUse = null
    if (A.score) A.score.choose()
    persist()
    pose()
  }

  const ACTS = {
    next: () => go(1),
    back: () => go(-1),
    yes: () => { root.settings.analyticsConsent = true; root.settings.analyticsVersion = 2; save(); show('ready') },
    no: () => { root.settings.analyticsConsent = false; root.settings.analyticsVersion = 2; save(); show('ready') },
    home: () => finish('home'),
    boost: () => finish('boost'),
    later: () => sheet(true),
    stay: () => sheet(false),
    leave: () => finish('later'),
    min: () => root.api.minimize(),
    close: () => root.api.close(),
    mute: () => {
      root.settings.bootSound = !soundOn()
      save()
      paintMute()
      if (!soundOn()) { if (A.score) A.score.stop(200); A.score = null } else startSound()
    },
  }

  function sheet(open) {
    const s = A.q('.ar-sheet')
    s.hidden = !open
    for (const n of [A.q('.ar-copy'), A.q('.ar-bar')]) n.inert = open
    const to = open ? s.querySelector('[data-act="stay"]') : A.q('[data-act="later"]')
    if (to) to.focus({ preventScroll: true })
  }

  function onClick(e) {
    if (!A || A.finishing) return
    const c = e.target.closest('.ar-choice')
    if (c) return choose(c)
    const f = e.target.closest('.ar-find')
    if (f) { A.touched = true; return lead(A.list.find(x => x.id === f.dataset.id)) }
    const b = e.target.closest('[data-act]')
    if (b && ACTS[b.dataset.act]) ACTS[b.dataset.act]()
  }
  // the instrument answers what is pointed at or focused, before anything is chosen
  function onPoint(e) {
    if (!A || A.finishing) return
    const c = e.target.closest && e.target.closest('.ar-choice')
    if (c) { if (c.dataset.name === 'mode') A.preview = c.dataset.v; else A.previewUse = c.dataset.v; return pose() }
    const f = e.target.closest && e.target.closest('.ar-find.is-in')
    if (f) { A.touched = true; return lead(A.list.find(x => x.id === f.dataset.id)) }
    if (A.preview || A.previewUse) { A.preview = A.previewUse = null; pose() }
  }
  function onKey(e) {
    if (!A || A.finishing) return
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); sheet(A.q('.ar-sheet').hidden); return }
    const c = e.target.closest && e.target.closest('.ar-choice')
    if (c && /^Arrow/.test(e.key)) {
      e.preventDefault()
      const all = [...c.parentElement.querySelectorAll('.ar-choice')], by = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1
      const to = all[(all.indexOf(c) + by + all.length) % all.length]
      to.focus(); choose(to)
    }
  }
  const onResize = () => { if (A) { measure(); draw(); drawLeader() } }
  const onMouse = e => { if (A) A.mouse = [e.clientX / root.innerWidth * 2 - 1, e.clientY / root.innerHeight * 2 - 1] }

  // ── the end ──
  async function finish(how) {
    const run = A, s = root.settings, deferred = how === 'later'
    A.finishing = true
    s.onboardingDone = true
    s.experienceMode = A.mode
    if (s.toursEnabled === undefined) s.toursEnabled = true   // a new install gets the tours, also after "Finish later"
    if (!deferred && A.profile.useCase) s.aom_use_case = P.useCaseMap(A.profile.useCase)
    await persist({ completedAt: deferred ? A.doneAt : Date.now(), deferred: deferred && !A.doneAt })
    // Home is built behind this screen, so it is complete when it is seen
    document.documentElement.dataset.mode = s.experienceMode
    try { root.Shell.modeChanged(); root.Shell.refresh() } catch {}
    try { root.showPage('dashboard') } catch {}

    const box = A.core && A.core.markRect(), sig = A.signature
    if (how === 'boost') queueBoost(A.mode, A.profile.useCase)
    let covered = null
    if (!deferred && root.JylliWelcome) {
      if (box && root.JylliBoot) root.JylliBoot.handoff = { signature: sig, rect: box }   // the film picks the mark up where it is
      covered = root.JylliWelcome.claimBoot()
    }
    if (covered) { if (A.score) A.score.stop(500); A.score = null; await covered.catch(() => {}) }
    else {
      const reduced = reducedMotion()
      A.el.style.setProperty('--ar-x', Math.round(box ? box.x + box.w / 2 : root.innerWidth / 2) + 'px')
      A.el.style.setProperty('--ar-y', Math.round(box ? box.y + box.h / 2 : root.innerHeight / 2) + 'px')
      if (A.score) A.score.stop(900)
      A.score = null
      A.release()
      try { root.api.chromeStage && root.api.chromeStage(false) } catch {}
      A.el.classList.add('ar-leaving')
      await wait(reduced ? 220 : 620)
    }
    if (A === run) close()
  }

  /** "Make my PC faster": the same list Home offers, opened once whatever follows setup (the Premium film) has had its turn. */
  function queueBoost(mode, useCase) {
    root.JylliOpenings.add('setup-boost', 13, () => {
      if (mode === 'simple') return root.showPage('sm-boost')
      return root.JylliAutoOpti.open({ useCase: P.useCaseMap(useCase) })
    }, { delay: 250 })
  }

  function close() {
    const run = A
    A = null
    if (run.raf) cancelAnimationFrame(run.raf)
    if (run.core) { try { run.core.destroy() } catch {} }
    if (run.score) run.score.stop(200)
    run.release()
    document.removeEventListener('keydown', onKey, true)
    root.removeEventListener('resize', onResize)
    try { if (!document.getElementById('lock-screen')) root.api.chromeStage && root.api.chromeStage(false) } catch {}
    run.el.classList.remove('open', 'ar-leaving', 'ar-flat', 'ar-in')
    run.el.innerHTML = ''
    run.closed()
  }

  async function open({ handover = null, rerun = false, closed } = {}) {
    const el = document.getElementById('arrival')
    const s = root.settings, saved = s.arrival, resume = !rerun && saved && !saved.completedAt && !saved.deferred
    const q = sel => el.querySelector(sel)
    A = {
      // a finished setup run again from Settings stays finished, also when it is left halfway
      el, q, closed, doneAt: (saved && saved.completedAt) || null, scene: rerun ? 'meet' : P.resumeScene(saved),
      mode: (resume && saved.mode) || root.JylliMode.modeOf(s),
      profile: Object.assign({ useCase: null, games: null, priorities: [], comfort: 'balanced' }, resume || rerun ? saved && saved.profile : {}),
      t0: performance.now(), clock: null, core: null, still: reducedMotion(), mouse: null, raf: 0, last: 0, frames: 0, slow: 0,
      score: null, game: !!root._gameRunning, probes: new Set(), checks: 0, scan: null, scanDone: false, games: null, name: '', list: [],
    }
    const run = A
    el.style.setProperty('--ar-accent', `rgb(${themeAccent().map(v => Math.round(v * 255)).join(' ')})`)

    el.innerHTML = `<canvas class="ar-canvas" aria-hidden="true"></canvas>
      <svg class="ar-leader" aria-hidden="true"><path d=""/><circle r="0"/></svg>
      <header class="ar-bar">
        <div class="ar-brand"><span class="j-brandmark ar-mark-sm" aria-hidden="true"></span><span>Jylli Tool</span></div>
        <div class="ar-bar-sp"></div>
        <button type="button" class="ar-quiet" data-act="mute"></button>
        <button type="button" class="ar-quiet" data-act="later">${esc(g('later'))}</button>
        <div class="j-winbtns ar-win">
          <button class="j-winbtn" type="button" data-act="min" aria-label="${esc(g('winMin'))}">${WIN.min}</button>
          <button class="j-winbtn j-winbtn-close" type="button" data-act="close" aria-label="${esc(g('winClose'))}">${WIN.close}</button>
        </div>
      </header>
      <section class="ar-copy"></section>
      <section class="ar-stage" aria-hidden="true">
        <svg class="ar-flat-svg" viewBox="-160 -160 320 320">${PARTS.map(p => `<circle class="ar-flat-part" data-part="${p}" r="${RING[p]}"/>`).join('')}</svg>
      </section>
      <footer class="ar-foot"><span>${esc(g('untouched'))}</span><span class="ar-dots" role="img"></span></footer>
      <div class="ar-sr" role="status" aria-live="polite"></div>
      <div class="ar-sheet" role="alertdialog" aria-labelledby="ar-later-t" hidden><div class="ar-sheet-card"><h2 id="ar-later-t">${esc(g('escTitle'))}</h2><p>${esc(g('escBody'))}</p>
        <div class="ar-actions">${button('stay', g('escStay'))}${button('leave', g('escLater'), true)}</div></div></div>`
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'ar-title')
    el.classList.add('open')

    // whatever is behind cannot be reached with Tab or a screen reader while this is up
    const behind = [...document.body.children].filter(n => n !== el && n.tagName !== 'SCRIPT' && n.id !== 'lock-screen' && !n.inert)
    behind.forEach(n => { n.inert = true })
    run.release = () => behind.splice(0).forEach(n => { n.inert = false })

    if (!el._wired) {
      el.addEventListener('click', onClick)
      el.addEventListener('mouseover', onPoint)
      el.addEventListener('focusin', onPoint)
      el.addEventListener('mousemove', onMouse)
      el._wired = true
    }
    document.addEventListener('keydown', onKey, true)
    root.addEventListener('resize', onResize)
    try { root.api.chromeStage && root.api.chromeStage(true) } catch {}
    paintMute()

    if (!run.game && root.api.gameRunning) { try { run.game = (await root.api.gameRunning()) === true } catch {} }
    if (A !== run) return
    startInstrument(handover)
    startScan()
    root.api.detectGames().then(r => root.JylliConcierge.installedGames(r)).catch(() => null).then(games => {
      if (A !== run) return
      run.games = games || []
      run.profile.games = root.JylliConcierge.pickedGames(run.profile.games, games)
      if (!run.profile.useCase && !run.useTouched) run.profile.useCase = P.guessUse(run.games)
      const why_ = run.q('#ar-why')
      if (why_) {
        why_.textContent = whyUse()
        const on = run.q(`.ar-choice[data-v="${run.profile.useCase}"]`)
        if (on && !run.q('.ar-choice[aria-checked="true"]')) {
          run.el.querySelectorAll('.ar-choice').forEach(n => { n.tabIndex = -1 })
          on.setAttribute('aria-checked', 'true'); on.tabIndex = 0; pose()
        }
      }
    })
    const account = await Promise.race([root.api.authAccount().catch(() => null), wait(600)])
    if (A !== run) return
    const p = account && account.profile
    run.name = String((p && (p.name || p.displayName || p.username)) || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 32)
    show(run.scene)
    requestAnimationFrame(() => el.classList.add('ar-in'))
    requestAnimationFrame(() => requestAnimationFrame(() => { if (A === run) startSound() }))
  }

  root.JylliArrivalView = { open }
})(typeof window !== 'undefined' ? window : globalThis)
