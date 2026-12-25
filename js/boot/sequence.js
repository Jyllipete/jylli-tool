'use strict'
// Boot scan, the screen: turns what the main process really reports into rows, the instrument (js/boot/core.js) and the sound
// (js/boot/score.js). What to say and when the app may open is decided in js/boot/pure.js.
//   first scan  : parts lock in one at a time, fold into this PC's mark, and the app opens from the middle of it
//   normal start: the remembered PC is there at once as dim metal, each live read lights its part, and the app opens
//   Skip / Esc  : opens the app at once, from any point
;(function (root) {
  if (typeof document === 'undefined') return
  const P = root.JylliBootPure
  const $ = id => document.getElementById(id)
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const T = (k, v) => tG('boot', k, v)
  const IDS = P.STEPS.map(s => s.id)
  // the order parts seat themselves in; VRAM is part of the graphics card
  const LOCK = ['cpu', 'ram', 'gpu', 'storage', 'display', 'board', 'os']
  const PART_ROWS = { cpu: ['cpu'], ram: ['ram'], gpu: ['gpu'], board: ['board'], os: ['os'], disk: ['storage'], display: ['display'] }

  const SLOW_MS = 6000, CONTINUE_MS = 8000, GIVE_UP_MS = 15000
  const IGNITION_MS = 650, FIRST_GAP = 440, WARM_GAP = 110

  let view = null   // the running screen; leave(), hush() and end() act on it

  /** ctx: { api, sysInfoPromise, settings }. Resolves with the sysInfo the app should start from. */
  function run(ctx) {
    const { api, sysInfoPromise, settings } = ctx
    const el = $('loading')
    const reduced = document.body.classList.contains('motion-reduced') || !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches)
    const setText = (id, v) => { const e = $(id); if (e) e.textContent = v }
    const S = {
      t0: performance.now(), warm: false, cached: null, live: {}, admin: null, info: null, answered: false, signature: null, changes: null,
      settled: new Set(), verified: new Set(), shown: new Map(), rowChanges: [], game: null, skipped: false, forced: false, over: false,
    }
    const pace = P.pacer(FIRST_GAP, S.t0 + IGNITION_MS)
    let core = null, score = null, raf = 0, mouse = null, ticker = 0, sealed = false

    // ── the stage: black in every theme, the theme's accent on it ──
    const data = root.JylliThemeData, id = document.documentElement.dataset.theme
    const theme = data && data.themes.find(x => x.id === (data.aliases[id] || id))
    const hex = (theme && theme.swatch.dark) || getComputedStyle(document.documentElement).getPropertyValue('--c-accent').trim()
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '')
    const accent = m ? [1, 2, 3].map(i => parseInt(m[i], 16) / 255) : [139 / 255, 124 / 255, 246 / 255]
    el.style.setProperty('--bt-accent', `rgb(${accent.map(v => Math.round(v * 255)).join(' ')})`)
    try { api.chromeStage && api.chromeStage(true) } catch {}

    // ── words ──
    setText('boot-trust', T('trust'))
    setText('lstep-display-label', T('lblDisplay')); setText('lstep-board-label', T('lblBoard')); setText('lstep-os-label', T('lblOs'))
    setText('boot-continue', T('continueNow'))
    for (const i of IDS) { setText('lstep-' + i + '-detail', i === 'vram' ? '' : T('waiting')); const r = $('lstep-' + i); if (r) r.dataset.state = 'waiting' }
    function head(eyebrow, title, busy) {
      setText('boot-tagline-text', eyebrow)
      const t = $('boot-tagline'); if (t) { t.classList.toggle('is-busy', busy); t.classList.toggle('is-done', sealed) }
      const h = $('bt-headline'); if (!h || h.textContent === title) return
      h.textContent = title
      if (!reduced && h.animate) h.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' })
    }
    head(T('tagScanning'), T('hScanning'), true)

    function progress() {
      const p = P.progress([...S.settled].filter(x => x[0] !== '!'), LOCK.find(i => !S.settled.has(i)))
      const f = $('boot-progress-fill'); if (f) f.style.width = (p * 100).toFixed(1) + '%'
      setText('boot-step-counter', Math.round(p * 100) + '%')
    }

    // ── sound ──
    const soundOn = () => settings.bootSound !== false
    function paintMute() {
      const b = $('boot-mute'); if (!b) return
      const on = soundOn()
      b.setAttribute('aria-pressed', String(!on))
      b.textContent = T(on ? 'soundOn' : 'soundOff')
    }
    function startSound() {
      if (score || S.over || !soundOn() || S.game !== false || document.hidden) return
      score = root.JylliBootScore && root.JylliBootScore.create({ first: !S.warm })
      if (score) score.bed()
    }
    function onMute() {
      settings.bootSound = !soundOn()
      paintMute()
      Promise.resolve(api.saveSettings(settings)).catch(() => {})
      if (!soundOn()) { if (score) score.stop(200); score = null } else startSound()
    }
    paintMute()

    // ── the instrument ──
    const specs = new Map()   // id -> [spec, mode]: what has been built, so a late 3D start or a lost context loses nothing
    function place(id, spec, mode, opts) {
      specs.set(id, [spec, mode])
      if (core) { core.set(id, spec, mode, now(), opts); draw() }
    }
    const now = () => (performance.now() - S.t0) / 1000
    function measure() {
      const b = $('bt-stage'); if (!core || !b) return
      const r = b.getBoundingClientRect()
      if (r.width > 40 && r.height > 40) core.setBox({ x: r.x, y: r.y, w: r.width, h: r.height })
    }
    let last = 0, slowFrames = 0, frames = 0, still = reduced
    function render() {
      if (!core || core.lost) return
      try { core.frame(still ? 30 : now(), { mouse, still }) } catch (e) { flat('frame: ' + (e && e.message)) }
    }
    const draw = () => { if (still) render() }
    function loop(t) {
      raf = 0
      if (!core || still) return
      if (last) {   // slow graphics give up detail before they give up smoothness
        frames++; if (t - last > 26) slowFrames++
        if (frames >= 30) {
          if (slowFrames > 18) { if (core.quality > 0.5) core.setQuality(core.quality * 0.72); else still = true }
          frames = slowFrames = 0
        }
      }
      last = t
      render()
      if (still) return
      raf = requestAnimationFrame(loop)
    }
    function flat(why) {
      if (why) { try { api.startupTrace('boot screen 3D off: ' + why) } catch {} }
      el.classList.add('bt-flat')
      if (core) { try { core.destroy() } catch {} core = null }
    }
    function start3D() {
      if (core || S.over || el.classList.contains('bt-flat')) return
      if (S.game === true || document.hidden) return flat()
      try { core = root.JylliBootCore && root.JylliBootCore.create($('bt-canvas'), { accent, allowSlow: !!root.__bootAllowSlow, onLost: () => flat('context lost') }) } catch (e) { return flat(e && e.message) }
      if (!core) return flat('no WebGL2')
      measure()
      for (const [i, [spec, mode]] of specs) core.set(i, spec, mode, mode === 'ghost' ? now() - 1 : now())
      if (still) render(); else raf = requestAnimationFrame(loop)
    }
    function gameAnswer(running) {
      if (S.game !== null) return
      S.game = running
      if (running) flat()
      start3D()
      // opening the audio device blocks as long as the 3D setup does: two frames later, so the screen never freezes for both at once
      requestAnimationFrame(() => requestAnimationFrame(startSound))
    }
    const gameWait = setTimeout(() => gameAnswer(false), 450)
    const onResize = () => { measure(); draw() }
    const onMouse = e => { mouse = [e.clientX / root.innerWidth * 2 - 1, e.clientY / root.innerHeight * 2 - 1] }
    root.addEventListener('resize', onResize)
    el.addEventListener('mousemove', onMouse)

    // ── rows ──
    const infoNow = () => { const i = Object.assign({}, S.cached || {}, S.info || {}, S.live); if (S.admin !== null) i.isAdmin = S.admin; return i }
    function paintRow(i, text, mode) {
      const r = $('lstep-' + i); if (!r) return
      if (i === 'vram') { r.dataset.state = 'done'; const sub = $('lstep-gpu-sub'), main = S.shown.get('gpu'); S.shown.set(i, text || { main: '', sub: '' }); if (sub && text) sub.textContent = [text.main, main && main.sub].filter(Boolean).join(' · '); return }
      r.dataset.state = mode === 'ghost' ? 'remembered' : mode === 'fail' ? 'unavailable' : 'done'
      const icon = r.querySelector('.step-icon')
      if (mode === 'fail') { if (icon) icon.innerHTML = JylliIcons.svg('triangle-exclamation') }
      setText('lstep-' + i + '-detail', mode === 'fail' ? T('unavailable') : text.main)
      const vram = i === 'gpu' && S.shown.get('vram')
      setText('lstep-' + i + '-sub', mode === 'fail' ? '' : [vram && vram.main, text.sub].filter(Boolean).join(' · '))
      setText('lstep-' + i + '-tag', mode === 'ghost' ? T('remembered') : S.warm && mode === 'live' ? T('verified') : '')
      if (text) S.shown.set(i, text)
    }
    const label = i => { if (i === 'vram') return 'VRAM'; const l = $('lstep-' + i); const s = l && l.querySelector('.step-label'); return s ? s.textContent : i }

    /** A live read reaching the screen: the row, its part, its sound. */
    function show(i) {
      const info = infoNow(), text = P.rowText(i, info, T)
      const part = i === 'vram' ? 'gpu' : i
      if (!text) {
        if (S.verified.has(i)) return   // a failed late read never erases a good one
        S.settled.add(i); S.settled.add('!' + i)
        if (i !== 'vram') { paintRow(i, null, 'fail'); place(part, {}, 'fail') }
        progress()
        return
      }
      const before = S.remembered && S.remembered.get(i)
      const changed = before ? P.isChange(i, S.cached, before.main, text.main) : false
      const seen = S.verified.has(i), same = seen && S.shown.get(i) && S.shown.get(i).main === text.main && S.shown.get(i).sub === text.sub
      paintRow(i, text, 'live')
      S.verified.add(i); S.settled.add(i); S.settled.delete('!' + i)
      progress()
      if (same) return
      const spec = P.partSpec(part, info)
      if (spec) place(part, spec, 'live', { changed })
      if (changed && !seen) {
        const line = P.formatChange({ label: label(i), before: before.main, after: text.main })
        S.rowChanges.push({ key: i, label: label(i), before: before.main, after: text.main })
        const r = $('lstep-' + i); if (r) r.dataset.changed = '1'
        head(T('changed'), line, false)
      } else if (!S.warm && i !== 'vram') head(label(i), text.main, false)
      if (!seen && i !== 'vram') { if (score) score.lock() }
      if (!seen) setText('boot-announce', T('ariaRow', { label: label(i), value: text.main + (text.sub ? ', ' + text.sub : '') }))
    }
    const queued = new Set()
    // the graphics card and its memory are one part: they arrive together
    const seat = i => { show(i); if (i === 'gpu') show('vram') }
    function queue(i) {
      if (i === 'vram') i = 'gpu'
      if (S.settled.has(i)) return seat(i)   // already on screen: a later answer only corrects it, without taking a turn
      if (queued.has(i)) return
      queued.add(i)
      pace.push(LOCK.indexOf(i), () => { queued.delete(i); seat(i) })
    }

    function remember(info, signature) {
      S.warm = true; S.cached = info; S.signature = signature || info.signature || null
      S.remembered = new Map()
      pace.gap = WARM_GAP
      el.classList.add('bt-warm')
      head(T('tagRemembered'), T('hWelcome'), true)
      for (const i of IDS) {
        const text = P.rowText(i, info, T); if (!text) continue
        S.remembered.set(i, text)
        if (!S.verified.has(i)) paintRow(i, text, 'ghost')
        const part = i === 'vram' ? 'gpu' : i, spec = P.partSpec(part, info)
        if (spec && !S.verified.has(i)) place(part, spec, 'ghost')
      }
    }

    api.onSpecProgress && api.onSpecProgress(ev => {
      if (!ev || S.over) return
      if (ev.cached && ev.info) return remember(ev.info, ev.signature)
      if (typeof ev.game === 'boolean') return gameAnswer(ev.game)
      if (ev.admin) { S.admin = ev.isAdmin === true; if (S.live.osCaption) queue('os'); return }
      if (ev.verified) { S.info = ev.info || null; if (ev.signature) S.signature = ev.signature; if (Array.isArray(ev.changes)) S.changes = ev.changes; IDS.forEach(queue); return }
      if (ev.part) {
        if (ev.data) Object.assign(S.live, ev.data)
        // the last row waits for both halves: Windows and whether this is an administrator
        for (const i of PART_ROWS[ev.part] || []) if (i !== 'os' || S.admin !== null) queue(i)
      }
    })
    sysInfoPromise.then(info => {
      if (!info || !(info.cpu || info.gpu) || S.over) return
      S.answered = true; S.info = info
      if (typeof info.isAdmin === 'boolean') S.admin = info.isAdmin
      if (info.signature) S.signature = info.signature
      if (Array.isArray(info.changes)) S.changes = info.changes
      IDS.forEach(queue)
    }).catch(() => {})

    // ── controls ──
    const onSkip = () => { S.skipped = true }
    const onKey = e => { if (e.key === 'Escape') onSkip() }
    const onContinue = () => { S.forced = true }
    $('boot-skip') && $('boot-skip').addEventListener('click', onSkip)
    $('boot-continue') && $('boot-continue').addEventListener('click', onContinue)
    $('boot-mute') && $('boot-mute').addEventListener('click', onMute)
    document.addEventListener('keydown', onKey)

    function slow(elapsed) {
      const box = $('boot-slow'); if (!box) return
      const pending = LOCK.filter(i => !S.settled.has(i))
      const isSlow = !S.warm && elapsed > SLOW_MS && pending.length > 0
      box.hidden = !isSlow
      if (isSlow) {
        setText('boot-slow-text', T('slow', { what: label(pending[0]) }))
        const c = $('boot-continue'); if (c) c.hidden = !(P.coreDone(S.settled) && elapsed > CONTINUE_MS)
      }
      if (elapsed > GIVE_UP_MS) for (const i of IDS) if (!S.settled.has(i)) show(i)
    }

    function quit() {
      S.over = true
      clearInterval(ticker); clearTimeout(gameWait)
      document.removeEventListener('keydown', onKey)
      $('boot-skip') && $('boot-skip').removeEventListener('click', onSkip)
    }

    // ── the end: the parts fold into this PC's mark ──
    async function seal(info) {
      if (sealed) return
      sealed = true
      const sig = S.signature || info.signature || ''
      const rc = P.rigClass(info)
      const tier = rc ? { high: 'High', mid: 'Mid', entry: 'Entry' }[rc.tier] : null
      setText('bt-class', rc ? T('rig' + tier + (rc.form === 'laptop' ? 'Laptop' : 'Desktop')) : '')
      setText('bt-sig-label', T('signature'))
      setText('bt-sig', sig)
      const sigLine = $('bt-sig') && $('bt-sig').parentNode; if (sigLine) sigLine.hidden = !sig   // nothing read, no signature to show
      const g = P.glyph(sig), svg = $('bt-glyph')
      if (svg) svg.innerHTML = '<path class="bt-glyph-spokes" d="' + g.spokes + '"/><path class="bt-glyph-ring" pathLength="1" d="' + g.ring + '"/>'
      // exact changes from main when it has finished; otherwise what the rows showed, but only once CPU/RAM/GPU were really re-read
      const changes = Array.isArray(S.changes) ? S.changes : ['cpu', 'ram', 'gpu'].every(i => S.verified.has(i)) ? S.rowChanges : null
      let applied = 0
      for (const [k, v] of Object.entries(settings || {})) if (k.startsWith('tweak_') && v === 'applied') applied++
      const lines = []
      if (S.warm && changes && !changes.length) lines.push(T('pSame'))
      for (const p of P.promiseParts({ changes: changes || [], applied, lastRunAt: settings && settings.aom_last_run && settings.aom_last_run.ts, now: Date.now() })) lines.push(T(p.key, p.vars))
      if (!lines.length) lines.push(T('pFirst'))
      setText('bt-line', lines.join(' · '))

      const dur = S.warm ? 0.45 : 0.95
      for (const r of el.querySelectorAll('.boot-row[data-state="waiting"]')) r.dataset.state = 'unavailable'
      head(T('tagDone'), rc ? $('bt-class').textContent : T('tagDone'), false)
      const f = $('boot-progress-fill'); if (f) f.style.width = '100%'
      setText('boot-step-counter', '100%')
      $('boot-slow') && ($('boot-slow').hidden = true)
      if (core && sig) { core.fold(sig, now(), dur); draw() }
      if (score) score.fold(dur)
      const card = $('boot-card'); if (card) { card.hidden = false; card.classList.add('is-in') }
      setText('boot-announce', T('ariaDone') + '. ' + lines.join('. '))
      // the welcome film picks the mark up exactly where it was drawn
      root.JylliBoot.handoff = {
        signature: sig,
        get rect() {
          if (view && view.rect) return view.rect
          const r = svg && svg.getBoundingClientRect(); return r && r.width ? { x: r.x, y: r.y, w: r.width, h: r.height } : null
        },
      }
      const sleep = async ms => { const end = performance.now() + ms; while (performance.now() < end && !S.skipped) await wait(30) }
      await sleep(reduced ? 0 : dur * 1000 * 0.75)
      if (score && !S.skipped) score.seal()
      await sleep(reduced ? 500 : S.warm ? 350 : 850)
    }

    view = {
      rect: null,
      middle() {
        const r = core ? core.markRect() : null
        if (r) this.rect = r
        const box = r || ($('bt-glyph') && $('bt-glyph').getBoundingClientRect())
        return box && (box.w || box.width) ? [box.x + (box.w || box.width) / 2, box.y + (box.h || box.height) / 2] : [root.innerWidth / 2, root.innerHeight / 2]
      },
      hush(ms = 500) { if (score) score.stop(ms); score = null },
      end() {
        view.hush(120)
        if (raf) cancelAnimationFrame(raf)
        raf = 0
        root.removeEventListener('resize', onResize)
        el.removeEventListener('mousemove', onMouse)
        if (core) { core.destroy(); core = null }
      },
      reduced,
      /** First-launch setup takes the living instrument over: the canvas, the drawing and its clock. This screen stops drawing it. */
      take() {
        if (!core || core.lost) return null
        if (raf) cancelAnimationFrame(raf)
        raf = 0
        root.removeEventListener('resize', onResize)
        el.removeEventListener('mousemove', onMouse)
        const out = { core, canvas: $('bt-canvas'), now, accent, signature: S.signature || (S.info && S.info.signature) || '', still, rect: core.markRect() }
        core = null
        return out
      },
    }

    progress()
    return new Promise(resolve => {
      let ending = false
      const step = async () => {
        if (ending) return
        const t = performance.now()
        if (document.hidden) pace.flush()
        // a first scan opens with the processor, even though the screen's own figures answer first
        else if (S.warm || S.settled.has('cpu') || t - S.t0 > 1800) pace.tick(t)
        const elapsed = t - S.t0
        slow(elapsed)
        if (!P.canOpen({ skipped: S.skipped, forced: S.forced, elapsed, warm: S.warm, settled: S.settled, verified: S.verified, adminKnown: S.admin !== null, answered: S.answered, idle: pace.idle })) return
        ending = true
        // whatever is still queued or unread is shown from what is known, honestly
        pace.flush()
        for (const i of IDS) if (!S.settled.has(i) && P.rowText(i, infoNow(), T) && !S.warm) show(i)
        const info = infoNow()
        if (!S.skipped && !S.forced) await seal(info)   // Skip and Carry on go straight to the app
        quit()
        if (core) view.rect = core.markRect()
        resolve(info)
      }
      ticker = setInterval(step, 30)
    })
  }

  root.JylliBoot = {
    run,
    /** The app opens from the middle of the mark. Returns how long that takes, in ms. */
    leave() {
      const el = $('loading'), v = view
      try { root.api.chromeStage && root.api.chromeStage(false) } catch {}
      if (!el || !v) return 0
      const [x, y] = v.middle()
      el.style.setProperty('--bt-x', Math.round(x) + 'px')
      el.style.setProperty('--bt-y', Math.round(y) + 'px')
      v.hush(600)
      return v.reduced ? 220 : 520
    },
    handover() { return view ? view.take() : null },
    /** The welcome film is taking the screen: the boot sound makes room. */
    hush() { if (view) view.hush(500) },
    /** The screen is gone: release the graphics and the sound. */
    end() { if (view) view.end(); view = null },
  }
})(typeof window !== 'undefined' ? window : globalThis)
