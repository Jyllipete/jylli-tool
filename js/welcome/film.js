'use strict'
// Premium welcome film, the screen: overlay, clock, words, controls and the closing frame. js/welcome/render.js draws the picture,
// score.js makes the sound, pure.js holds the storyboard. JylliWelcomeFilm.open(opts) is called by js/welcome/welcome.js.
;(function (root) {
  if (typeof document === 'undefined') return
  const C = root.JylliWelcomePure
  const T = (k, v) => root.tG('welcome', k, v)
  const esc = s => root.escHtml(String(s == null ? '' : s))

  const ICON_ON = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M2.5 6h2.5L8.5 3v10L5 10H2.5z"/><path d="M11 5.5a3.6 3.6 0 0 1 0 5M13 3.8a6 6 0 0 1 0 8.4"/></svg>'
  const ICON_OFF = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M2.5 6h2.5L8.5 3v10L5 10H2.5z"/><path d="M11 6l3.5 4M14.5 6L11 10"/></svg>'

  /**
   * opts: { still, name, facts: [{k,v}], signature, glyphRect, suggestion: Promise<{key,page}|null>, accent: [r,g,b] 0..1,
   *         score: Promise<AudioBuffer|null>, fromBoot, allowSlow }
   * returns { covered, done: Promise<{ reason, page }>, seek(t), close(reason) }
   */
  function open(opts) {
    const el = document.createElement('div')
    el.id = 'welcome'
    el.className = 'wf'
    el.tabIndex = -1
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', T('aria'))
    el.style.setProperty('--wf-accent', 'rgb(' + opts.accent.map(v => Math.round(v * 255)).join(' ') + ')')

    const facts = opts.facts || []
    const caps = C.captionsFor({ signature: opts.signature })
    const thanks = opts.name ? T('thanksName', { name: opts.name }) : T('thanks')
    // the number of features is counted from the one catalog, never written into the copy
    const count = { n: root.JylliPremiumCatalog ? root.JylliPremiumCatalog.FEATURES.length : 0 }
    const words = c => (c.key === 'thanks' ? thanks : T(c.key, count))
    const capHtml = c => (c.title ? `<h1 class="wf-cap wf-title" data-cap="${c.key}">${esc(words(c))}</h1>` : `<p class="wf-cap wf-cap-${c.pos}" data-cap="${c.key}">${esc(words(c))}</p>`)
    const tools = root.JylliPremium ? root.JylliPremium.ORDER.map(id => ({ icon: root.JylliPremium.TABS[id].icon, name: root.tG('premium', 'name_' + id) })) : []
    const toolHtml = t => `<span class="wf-tool">${root.JylliIcons.svg(t.icon)}<span>${esc(t.name)}</span></span>`
    const endCaps = caps.filter(c => c.pos === 'end')

    el.innerHTML = `
      <canvas class="wf-gl" aria-hidden="true"></canvas>
      <svg class="wf-glyph" viewBox="0 0 40 40" aria-hidden="true"></svg>
      <span class="j-brandmark wf-flatmark" aria-hidden="true"></span>
      <div class="wf-drag"></div>
      <div class="wf-facts" aria-hidden="true">${facts.map(f => `<div class="wf-fact"><em>${esc(f.k)}</em><span>${esc(f.v)}</span></div>`).join('')}</div>
      <div class="wf-tools" aria-hidden="true">${tools.map(toolHtml).join('')}</div>
      <div class="wf-words">${caps.filter(c => c.pos !== 'end').map(capHtml).join('')}</div>
      <div class="wf-end">
        ${endCaps.map(capHtml).join('')}
        <p class="wf-owned">${esc(T('precision', count))}</p>
        <div class="wf-owned wf-owned-tools">${tools.map(toolHtml).join('')}</div>
        <div class="wf-actions">
          <button type="button" class="wf-btn wf-primary" data-act="open">${esc(T('open'))}</button>
          <button type="button" class="wf-btn wf-next" data-act="next" hidden></button>
        </div>
      </div>
      <div class="wf-controls">
        <button type="button" class="wf-btn wf-icon" data-act="mute"></button>
        <button type="button" class="wf-btn wf-skip" data-act="skip">${esc(T('skip'))}</button>
      </div>
      <p class="wf-sr" role="status" aria-live="polite"></p>`
    document.body.appendChild(el)

    const q = s => el.querySelector(s), qa = s => [...el.querySelectorAll(s)]
    const canvas = q('.wf-gl'), glyphEl = q('.wf-glyph'), sr = q('.wf-sr')
    const factEls = qa('.wf-fact'), toolEls = qa('.wf-tools .wf-tool'), capEls = new Map(qa('.wf-cap').map(n => [n.dataset.cap, n]))
    const actions = q('.wf-actions'), nextBtn = q('.wf-next'), muteBtn = q('[data-act="mute"]')

    let still = !!opts.still, renderer = null, closed = false, raf = 0, muted = false, suggestion = null
    let audio = null, gain = null, source = null, audioAt = 0, audioFrom = 0
    let started = 0, pausedAt = 0, frozen = null, actionsShown = false, spoken = new Set()
    const mouse = [0, 0], aim = [0, 0]
    let slowFrames = 0, frames = 0, lastNow = 0
    let finish; const done = new Promise(r => { finish = r })

    const gr = opts.glyphRect
    if (gr && opts.signature && root.JylliBootPure) {
      const g = root.JylliBootPure.glyph(opts.signature)
      glyphEl.innerHTML = '<path class="wf-glyph-spokes" d="' + g.spokes + '"/><path d="' + g.ring + '"/>'
      Object.assign(glyphEl.style, { left: gr.x + 'px', top: gr.y + 'px', width: gr.w + 'px', height: gr.h + 'px' })
    }

    // ── picture ──
    function toStill() {
      if (closed) return
      still = true
      cancelAnimationFrame(raf)
      stopSound()
      el.classList.add('is-still')
      muteBtn.hidden = true
      q('.wf-skip').hidden = true
      glyphEl.style.opacity = '0'
      factEls.concat(toolEls).forEach(n => n.classList.remove('on'))
      capEls.forEach((n, key) => n.classList.toggle('on', key === 'thanks' || key === 'support'))
      announce([thanks, T('support'), T('precision', count)].join(' '))
      if (renderer && !renderer.lost) renderer.frame(C.DURATION - 1, null); else el.classList.add('is-flat')
      showActions()
    }
    function makeRenderer() {
      try {
        renderer = root.JylliWelcomeRender.create(canvas, {
          accent: opts.accent, signature: opts.signature, glyphRect: opts.glyphRect, mark: root.JylliMarkData, quality: 1, allowSlow: opts.allowSlow,
          onLost: () => { renderer = null; el.classList.add('is-flat'); toStill() },
        })
      } catch (e) {
        renderer = null
        try { root.api.startupTrace('welcome renderer: ' + (e && e.message)) } catch {}
      }
    }

    // ── sound and clock: the picture follows the audio clock when there is one ──
    const now = () => {
      if (frozen !== null) return frozen
      if (audio && source && audio.state === 'running') return audioFrom + Math.max(0, audio.currentTime - audioAt)
      return ((pausedAt || performance.now()) - started) / 1000
    }
    async function startSound() {
      const buffer = await Promise.resolve(opts.score).catch(() => null)
      if (closed || still || !buffer || !root.AudioContext) return
      try {
        audio = new root.AudioContext({ sampleRate: buffer.sampleRate })
        if (audio.state !== 'running') await Promise.race([audio.resume(), new Promise(r => setTimeout(r, 300))])
        if (closed || still || audio.state !== 'running') { stopSound(); return }
        gain = audio.createGain()
        gain.gain.value = 0   // faded in below: starting part-way into the sound would otherwise click
        gain.connect(audio.destination)
        source = audio.createBufferSource()
        source.buffer = buffer
        source.connect(gain)
        audioFrom = Math.min(now(), buffer.duration - 0.1)
        audioAt = audio.currentTime + 0.02
        source.start(audioAt, audioFrom)
        gain.gain.setTargetAtTime(muted ? 0 : 0.85, audioAt, 0.03)
      } catch { stopSound() }
    }
    function stopSound(fade = 0) {
      const a = audio, g = gain
      audio = source = gain = null
      if (!a) return
      // keep the picture's clock running from where the sound left it
      try {
        if (fade && g) g.gain.setTargetAtTime(0, a.currentTime, fade / 4)
        setTimeout(() => a.close().catch(() => {}), fade * 1000 + 20)
      } catch {}
    }
    function setMuted(m) {
      muted = m
      if (gain && audio) gain.gain.setTargetAtTime(m ? 0 : 0.85, audio.currentTime, 0.04)
      muteBtn.innerHTML = m ? ICON_OFF : ICON_ON
      muteBtn.setAttribute('aria-label', T(m ? 'unmute' : 'mute'))
      muteBtn.setAttribute('aria-pressed', String(m))
      muteBtn.title = T(m ? 'unmute' : 'mute') + ' (M)'
    }

    // ── words ──
    function announce(text) { sr.textContent = text }
    function showActions() {
      if (actionsShown) return
      actionsShown = true
      actions.classList.add('on')
      el.classList.add('is-end')
      q('.wf-primary').focus({ preventScroll: true })
    }
    function placeLabels() {
      if (!renderer) return
      const w = el.clientWidth
      const edge = renderer.shapeEdge()
      const box = q('.wf-facts')
      box.style.left = Math.min(edge.right[0] + 20, w - box.offsetWidth - 24) + 'px'
      box.style.top = (edge.right[1] - box.offsetHeight / 2) + 'px'
      toolEls.forEach((n, i) => {
        const [x, y] = renderer.toolAnchor(i)
        const side = Math.sin(i / toolEls.length * Math.PI * 2)
        const bw = n.offsetWidth, bh = n.offsetHeight
        const left = side > 0.3 ? x : side < -0.3 ? x - bw : x - bw / 2
        n.style.left = Math.max(12, Math.min(left, w - bw - 12)) + 'px'
        n.style.top = Math.max(8, y - bh / 2) + 'px'
      })
    }
    function words_(t) {
      caps.forEach(c => {
        const n = capEls.get(c.key), on = t >= c.from && (t < c.to || c.to >= C.DURATION)
        if (!n) return
        n.classList.toggle('on', on)
        if (on && !spoken.has(c.key)) { spoken.add(c.key); announce(words(c)) }
      })
      factEls.forEach((n, i) => n.classList.toggle('on', t >= C.CUES.names[i] && t < 8.5))
      toolEls.forEach((n, i) => n.classList.toggle('on', t >= C.CUES.tools[i] && t < 13.6))
      if (t >= C.CUES.actions) showActions()
    }

    function paint(t) {
      if (renderer) renderer.frame(t, mouse)
      glyphEl.style.opacity = String(Math.max(0, 1 - Math.max(0, t - 0.6) / 0.9))
      words_(t)
      placeLabels()
    }
    function loop(stamp) {
      if (closed || still) return
      if (document.getElementById('lock-screen')) { close('locked'); return }   // the session ended: not counted as seen
      const dt = lastNow ? stamp - lastNow : 16
      lastNow = stamp
      // a machine that cannot keep up gets a lighter picture, not a stutter
      if (renderer && now() > 0.8 && now() < C.DURATION) {
        frames++; if (dt > 24) slowFrames++
        if (frames >= 45) { if (slowFrames > 15 && renderer.quality > 0.55) renderer.setQuality(renderer.quality - 0.2); frames = slowFrames = 0 }
      }
      mouse[0] += (aim[0] - mouse[0]) * Math.min(1, dt / 320); mouse[1] += (aim[1] - mouse[1]) * Math.min(1, dt / 320)
      paint(now())
      raf = requestAnimationFrame(loop)
    }

    // ── leaving ──
    function close(reason, page) {
      if (closed) return
      closed = true
      cancelAnimationFrame(raf)
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('visibilitychange', onVis)
      root.removeEventListener('resize', onResize)
      stopSound(0.7)
      // the view opens from the middle of the mark, like the sign-in screen
      el.style.setProperty('--wf-x', '50%')
      el.style.setProperty('--wf-y', actionsShown ? '32%' : '46%')
      el.classList.add('is-leaving')
      let gone = false
      const remove = () => {
        if (gone) return
        gone = true
        if (renderer) renderer.destroy()
        renderer = null
        el.remove()
        try { root.api.chromeStage && root.api.chromeStage(false) } catch {}
        finish({ reason, page: page || null })
      }
      el.addEventListener('animationend', e => { if (e.target === el) remove() })
      setTimeout(remove, 1000)
    }

    // ── events ──
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-act]'); if (!b) return
      if (b.dataset.act === 'mute') setMuted(!muted)
      else if (b.dataset.act === 'skip') close('skip')
      else if (b.dataset.act === 'open') close('open', 'premium')   // the page that lists what was just opened
      else if (b.dataset.act === 'next' && suggestion) close('next', suggestion.page)
    })
    el.addEventListener('pointermove', e => { aim[0] = e.clientX / el.clientWidth * 2 - 1; aim[1] = e.clientY / el.clientHeight * 2 - 1 })
    function onKey(e) {
      if (document.getElementById('lock-screen')) return
      e.stopPropagation()   // nothing behind the film reacts to the keyboard
      if (e.key === 'Escape') { e.preventDefault(); close(actionsShown ? 'open' : 'skip') }
      else if (e.key === 'm' || e.key === 'M') { if (!still) setMuted(!muted) }
      else if (e.key === 'Tab') {
        e.preventDefault()
        const f = qa('button').filter(b => !b.hidden && b.offsetParent !== null && getComputedStyle(b).visibility !== 'hidden')
        if (!f.length) return
        const i = f.indexOf(document.activeElement)
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus()
      } else if ((e.key === 'Enter' || e.key === ' ') && !(e.target.closest && e.target.closest('button'))) e.preventDefault()
      else if (e.ctrlKey || e.altKey || e.metaKey) e.preventDefault()
    }
    function onVis() {
      if (frozen !== null || still) return
      if (document.hidden) { pausedAt = performance.now(); audio && audio.suspend().catch(() => {}) } else if (pausedAt) {
        started += performance.now() - pausedAt; pausedAt = 0; lastNow = 0
        audio && audio.resume().catch(() => {})
      }
    }
    const onResize = () => { if (still && renderer) renderer.frame(C.DURATION - 1, null); else placeLabels() }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('visibilitychange', onVis)
    root.addEventListener('resize', onResize)

    Promise.resolve(opts.suggestion).then(s => {
      if (closed || !s) return
      suggestion = s
      nextBtn.textContent = T(s.key)
      nextBtn.hidden = false
    }).catch(() => {})

    // ── start ──
    try { root.api.chromeStage && root.api.chromeStage(true) } catch {}
    setMuted(false)
    el.focus({ preventScroll: true })
    if (!opts.fromBoot) el.classList.add('is-fade')
    const covered = new Promise(r => {
      requestAnimationFrame(() => el.classList.add('in'))
      setTimeout(r, opts.fromBoot ? 520 : 0)
    })
    makeRenderer()
    if (still || !renderer) toStill()
    else {
      started = performance.now()
      paint(0)
      startSound()
      raf = requestAnimationFrame(loop)
    }

    /** Freezes the film at second t (checking stills, tests). */
    function seek(t) {
      if (still) return
      cancelAnimationFrame(raf)
      stopSound()
      frozen = t
      el.classList.add('in', 'is-seek')
      actionsShown = false; actions.classList.remove('on'); el.classList.remove('is-end'); spoken = new Set()
      paint(t)
    }

    return { covered, done, seek, close }
  }

  root.JylliWelcomeFilm = { open }
})(typeof window !== 'undefined' ? window : globalThis)
