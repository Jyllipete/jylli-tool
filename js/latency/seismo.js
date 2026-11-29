'use strict'
// The seismograph: one needle per second for the longest deferred (DPC) and interrupt (ISR) routine, on a logarithmic time scale with
// the lines that matter drawn across it. The same component draws the live three minutes and a saved recording. Without the kernel
// trace it draws the share of processor time spent in drivers instead, and says so. Canvas only; colours come from the CSS tokens.
;(function (root) {
  if (typeof document === 'undefined') return
  const P = root.JylliLatencyPure
  const F = root.JylliLatencyFindings
  const GROW_MS = 320

  /** mount(host, { T, driverName(file), pointLabel(point, index), axis(fraction), still() }) */
  function mount(host, o) {
    const wrap = document.createElement('div'); wrap.className = 'lt-scope'
    wrap.tabIndex = 0
    wrap.innerHTML = '<canvas aria-hidden="true"></canvas><div class="lt-cursor" hidden></div><div class="lt-tip" role="status" aria-live="polite" hidden></div>'
    host.appendChild(wrap)
    const canvas = wrap.querySelector('canvas'), cursor = wrap.querySelector('.lt-cursor'), tip = wrap.querySelector('.lt-tip')
    const ctx = canvas.getContext('2d')
    let data = { points: [], slots: P.WINDOW, frameMs: 16.7, hz: 0, counters: false }
    let W = 0, H = 0, picked = null, raf = 0, grewAt = 0, lastT = null, dead = false
    const pad = { l: 52, r: 10, t: 12, b: 22 }

    const css = (name, fallback) => getComputedStyle(wrap).getPropertyValue(name).trim() || fallback || getComputedStyle(wrap).color
    function colors() {
      return { dpc: css('--c-accent'), isr: css('--c-info'), warn: css('--c-warning'), bad: css('--c-danger'),
        text: css('--c-text-tertiary'), strong: css('--c-text-secondary'), back: css('--surface-1'), font: css('--font-mono', 'monospace') }
    }
    const plot = () => ({ x: pad.l, y: pad.t, w: Math.max(10, W - pad.l - pad.r), h: Math.max(10, H - pad.t - pad.b) })
    const slotCount = () => Math.max(1, data.slots)
    const slotX = i => { const p = plot(); return p.x + p.w * (slotCount() - data.points.length + i) / slotCount() }
    const shareTop = () => Math.max(5, ...data.points.map(x => x.s == null ? 0 : (Array.isArray(x.s) ? x.s[0] + x.s[1] : x.s))) * 1.2

    function resize() {
      const r = wrap.getBoundingClientRect()
      if (!r.width || !r.height) return
      const dpr = Math.min(2, root.devicePixelRatio || 1)
      W = r.width; H = r.height
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      draw()
    }

    function label(text, x, y, color, align, back) {
      ctx.textAlign = align
      if (back) { const w = ctx.measureText(text).width; ctx.save(); ctx.globalAlpha = 0.86; ctx.fillStyle = back; ctx.fillRect(x - 4 - (align === 'right' ? w : align === 'center' ? w / 2 : 0), y - 8, w + 8, 15); ctx.restore() }
      ctx.fillStyle = color; ctx.fillText(text, x, y + 3)
    }
    function hline(y, color, dash, alpha) {
      const p = plot()
      ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.setLineDash(dash)
      ctx.beginPath(); ctx.moveTo(p.x, Math.round(y) + 0.5); ctx.lineTo(p.x + p.w, Math.round(y) + 0.5); ctx.stroke(); ctx.restore()
    }

    function draw() {
      if (dead || !W) return
      const c = colors(), p = plot()
      ctx.clearRect(0, 0, W, H)
      ctx.font = `10.5px ${c.font}`
      const grow = o.still() || !grewAt ? 1 : Math.min(1, (performance.now() - grewAt) / GROW_MS)
      const eased = 1 - Math.pow(1 - grow, 3)
      if (data.counters) drawShare(c, p, eased); else drawStalls(c, p, eased)
      if (!data.points.length && data.empty) label(data.empty, p.x + p.w / 2, p.y + p.h / 2, c.strong, 'center', c.back)
      for (const f of [0, 0.5, 1]) label(o.axis(f), p.x + p.w * f, H - 8, c.text, f === 0 ? 'left' : f === 1 ? 'right' : 'center')
      place()
      if (grow < 1) raf = requestAnimationFrame(draw)
    }

    function drawStalls(c, p, eased) {
      const y = us => p.y + p.h - P.logPos(us) * p.h
      for (const [us, text] of [[10, '10 µs'], [100, '100 µs'], [1000, '1 ms'], [10000, '10 ms']]) { hline(y(us), c.strong, [], 0.09); label(text, p.x - 8, y(us), c.text, 'right') }
      const n = data.points.length, step = p.w / slotCount()
      const thin = step < 3.2
      const bw = thin ? Math.max(1, step * 0.8) : Math.max(1.2, Math.min(5, step * 0.38))
      for (let i = 0; i < n; i++) {
        const pt = data.points[i], x = slotX(i)
        const age = 0.42 + 0.58 * (data.slots === P.WINDOW ? Math.pow((i + P.WINDOW - n) / P.WINDOW, 0.7) : 1)   // old needles fade, like ink on a drum
        const k = i === n - 1 ? eased : 1
        const bar = (us, kind, at) => {
          if (us == null || us <= 0) return
          const g = F.grade(us, kind), h = Math.max(1.5, (p.y + p.h - y(us)) * k)
          ctx.globalAlpha = g === 'ok' ? age * (kind === 'isr' ? 0.8 : 1) : Math.max(0.8, age)
          ctx.fillStyle = g === 'bad' ? c.bad : g === 'warn' ? c.warn : kind === 'isr' ? c.isr : c.dpc
          ctx.fillRect(at, p.y + p.h - h, bw, h)
          if (g !== 'ok') { ctx.beginPath(); ctx.arc(at + bw / 2, p.y + p.h - h, Math.max(2, bw * 0.75), 0, Math.PI * 2); ctx.fill() }
        }
        if (thin) { const dpcWins = (pt.d || 0) >= (pt.i || 0); bar(dpcWins ? pt.d : pt.i, dpcWins ? 'dpc' : 'isr', x) }
        else { bar(pt.d, 'dpc', x + step / 2 - bw - 0.25); bar(pt.i, 'isr', x + step / 2 + 0.25) }
      }
      ctx.globalAlpha = 1
      hline(y(F.T.DPC_WARN_US), c.warn, [4, 4], 0.7); label(o.T('lineWarn'), p.x + p.w - 6, y(F.T.DPC_WARN_US) - 9, c.warn, 'right', c.back)
      hline(y(F.T.DPC_BAD_US), c.bad, [4, 4], 0.75); label(o.T('lineBad'), p.x + p.w - 6, y(F.T.DPC_BAD_US) - 9, c.bad, 'right', c.back)
      const frameUs = data.frameMs * 1000
      hline(y(frameUs), c.strong, [], 0.45)
      const above = y(frameUs) - 9
      label(data.hz ? o.T('lineFrame', { ms: P.num(data.frameMs, 1, root.currentLang), hz: data.hz }) : o.T('lineFrameAssumed'), p.x + p.w - 6, above < p.y + 6 ? y(frameUs) + 10 : above, c.strong, 'right', c.back)
      hline(p.y + p.h, c.strong, [], 0.22)
    }

    function drawShare(c, p, eased) {
      const top = shareTop(), y = v => p.y + p.h - Math.min(1, v / top) * p.h
      for (const f of [0, 0.5, 1]) { hline(y(top * f), c.strong, [], 0.09); label(P.pctText(top * f, root.currentLang), p.x - 8, y(top * f), c.text, 'right') }
      const step = p.w / slotCount()
      data.points.forEach((pt, i) => {
        if (pt.s == null) return
        const parts = Array.isArray(pt.s) ? pt.s : [pt.s, 0]
        const x = slotX(i), w = Math.max(1, step - 1), k = i === data.points.length - 1 ? eased : 1
        const dpcH = (p.y + p.h - y(parts[0])) * k, isrH = (p.y + p.h - y(parts[1])) * k
        ctx.globalAlpha = 0.85; ctx.fillStyle = c.dpc; ctx.fillRect(x, p.y + p.h - dpcH, w, dpcH)
        ctx.fillStyle = c.isr; ctx.fillRect(x, p.y + p.h - dpcH - isrH, w, isrH)
      })
      ctx.globalAlpha = 1
      hline(p.y + p.h, c.strong, [], 0.22)
    }

    // ── the cursor: hover or arrow keys pick a second and name what happened in it ──
    function place() {
      const n = data.points.length
      if (picked == null || !n) { cursor.hidden = true; tip.hidden = true; return }
      picked = Math.max(0, Math.min(n - 1, picked))
      const p = plot(), step = p.w / slotCount(), x = slotX(picked) + step / 2
      cursor.hidden = false; tip.hidden = false
      cursor.style.transform = `translateX(${x - 1}px)`; cursor.style.top = p.y + 'px'; cursor.style.height = p.h + 'px'
      const html = o.pointLabel(data.points[picked], picked)
      if (tip.dataset.html !== html) { tip.dataset.html = html; tip.innerHTML = html }
      const w = tip.offsetWidth
      tip.style.transform = `translateX(${x + 12 + w > W ? Math.max(0, x - w - 12) : x + 12}px)`
    }
    function pickAt(clientX) {
      const r = wrap.getBoundingClientRect(), p = plot(), n = data.points.length
      if (!n) return null
      const slot = Math.floor((clientX - r.left - p.x) / p.w * slotCount())
      return Math.max(0, Math.min(n - 1, slot - (slotCount() - n)))
    }
    wrap.addEventListener('pointermove', e => { picked = pickAt(e.clientX); place() })
    wrap.addEventListener('pointerleave', () => { if (document.activeElement !== wrap) { picked = null; place() } })
    wrap.addEventListener('keydown', e => {
      const n = data.points.length
      if (!n) return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); picked = picked == null ? n - 1 : picked + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1); place() }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); picked = e.key === 'Home' ? 0 : n - 1; place() }
      else if (e.key === 'Escape') { picked = null; place() }
    })
    wrap.addEventListener('blur', () => { picked = null; place() })

    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => resize()) : null
    if (ro) ro.observe(wrap)

    return {
      el: wrap,
      set(next) {
        if (dead) return
        const prevLength = data.points.length
        data = { ...data, ...next }
        const newest = data.points.length ? data.points[data.points.length - 1].t : null
        const fresh = data.slots === P.WINDOW && newest !== lastT && prevLength > 0
        lastT = newest
        // a picked second stays picked while the paper scrolls under it
        if (picked != null && fresh && prevLength >= data.slots) picked = Math.max(0, picked - 1)
        grewAt = fresh ? performance.now() : 0
        cancelAnimationFrame(raf)
        if (!W) resize(); else draw()
      },
      describe(text) { wrap.setAttribute('role', 'group'); wrap.setAttribute('aria-label', text) },
      redraw: () => resize(),
      destroy() { dead = true; cancelAnimationFrame(raf); if (ro) ro.disconnect(); wrap.remove() },
    }
  }

  root.JylliLatencySeismo = { mount }
})(typeof window !== 'undefined' ? window : globalThis)
