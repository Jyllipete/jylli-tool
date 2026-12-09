'use strict'
// Gaming > Replay: the session chart. Drawn at the screen's pixel density and redrawn when it changes size or theme; the base picture is cached,
// so moving along the timeline only repaints the cursor. Frame rate uses the left axis; the other series share the right axis (0 to their own top).
;(function (root) {
  const P = root.JylliReplayPure
  const PAD = { left: 42, right: 40, top: 10, bottom: 22 }

  function create(canvas) {
    let session = null, shown = new Set(), at = 0, base = null, colors = null, frame = 0, dead = false

    function readColors() {
      const css = getComputedStyle(document.documentElement)
      const get = (n, fb) => css.getPropertyValue(n).trim() || fb
      colors = { grid: get('--hairline-strong', 'rgba(255,255,255,.14)'), text: get('--c-text-tertiary', 'rgba(237,237,240,.55)'), fps: get('--c-accent', 'rgb(139,124,246)'), cursor: get('--c-text-primary', 'rgb(237,237,240)') }
      for (const s of P.SERIES) colors[s.key] = get(s.color, 'rgb(200,200,200)')
    }

    const geometry = () => {
      const w = canvas.clientWidth || 600, h = canvas.clientHeight || 240
      const n = Math.max(1, session.bins.length - 1)
      return { w, h, x: i => PAD.left + (i / n) * (w - PAD.left - PAD.right), y: (v, top) => h - PAD.bottom - (v / top) * (h - PAD.top - PAD.bottom) }
    }

    function line(ctx, g, values, top) {
      ctx.beginPath()
      let pen = false
      values.forEach((v, i) => { if (v == null) { pen = false; return } const x = g.x(i), y = g.y(Math.min(v, top), top); if (pen) ctx.lineTo(x, y); else ctx.moveTo(x, y); pen = true })
      ctx.stroke()
    }

    function drawBase() {
      if (!colors) readColors()
      const dpr = root.devicePixelRatio || 1, g = geometry()
      base = document.createElement('canvas')
      base.width = Math.round(g.w * dpr); base.height = Math.round(g.h * dpr)
      const ctx = base.getContext('2d')
      ctx.scale(dpr, dpr)
      const fps = session.bins.map(b => b.fps), scale = P.fpsScale(Math.max(0, ...fps.filter(v => v != null)))
      ctx.font = '11px "Cascadia Mono", Consolas, monospace'; ctx.fillStyle = colors.text; ctx.strokeStyle = colors.grid; ctx.lineWidth = 1
      ctx.textBaseline = 'middle'; ctx.textAlign = 'right'
      for (const v of scale.ticks) { const y = Math.round(g.y(v, scale.top)) + .5; ctx.beginPath(); ctx.moveTo(PAD.left, y); ctx.lineTo(g.w - PAD.right, y); ctx.stroke(); ctx.fillText(String(v), PAD.left - 6, y) }
      const others = P.SERIES.filter(s => shown.has(s.key) && P.recorded(session, s.key))
      if (others.some(s => s.top === 100)) { ctx.textAlign = 'left'; for (const v of [0, 50, 100]) ctx.fillText(String(v), g.w - PAD.right + 6, g.y(v, 100)) }
      ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'center'
      for (const t of P.timeTicks(session.bins.length - 1)) ctx.fillText(P.clock(t), Math.min(Math.max(g.x(t), PAD.left + 12), g.w - PAD.right - 12), g.h - 6)
      for (const s of others) { ctx.strokeStyle = colors[s.key]; ctx.lineWidth = 1.4; ctx.setLineDash(s.dash); line(ctx, g, session.series[s.key], P.topOf(session, s)) }
      ctx.setLineDash([]); ctx.strokeStyle = colors.fps; ctx.lineWidth = 2; ctx.lineJoin = 'round'
      line(ctx, g, fps, scale.top)
    }

    function paint() {
      frame = 0
      if (dead || !session || !canvas.isConnected || !canvas.clientWidth) return
      if (!base) drawBase()
      if (canvas.width !== base.width || canvas.height !== base.height) { canvas.width = base.width; canvas.height = base.height }
      const ctx = canvas.getContext('2d'), dpr = root.devicePixelRatio || 1, g = geometry()
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(base, 0, 0)
      ctx.scale(dpr, dpr)
      const x = Math.round(g.x(at)) + .5
      ctx.strokeStyle = colors.cursor; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, PAD.top); ctx.lineTo(x, g.h - PAD.bottom); ctx.stroke()
    }
    const later = () => { if (!frame) frame = requestAnimationFrame(paint) }
    const redraw = () => { base = null; later() }

    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(redraw) : null
    if (sizes) sizes.observe(canvas)
    const themes = new MutationObserver(() => { colors = null; redraw() })
    themes.observe(document.documentElement, { attributes: true })

    /** Pointer position -> the second under it. */
    const secondAt = clientX => { if (!session) return 0; const r = canvas.getBoundingClientRect(), span = r.width - PAD.left - PAD.right; return Math.round(Math.min(1, Math.max(0, (clientX - r.left - PAD.left) / Math.max(1, span))) * Math.max(0, session.bins.length - 1)) }

    return {
      set(s, keys) { session = s; shown = new Set(keys); at = 0; redraw() },
      series(keys) { shown = new Set(keys); redraw() },
      seek(t) { at = t; later() },
      secondAt,
      destroy() { dead = true; if (frame) cancelAnimationFrame(frame); if (sizes) sizes.disconnect(); themes.disconnect() },
    }
  }

  root.JylliReplayChart = { create }
})(typeof window !== 'undefined' ? window : globalThis)
