'use strict'
// The browser's result page (jylli-bot authpage.js): draws the same lock as the app over the page's flat dial. Bundled with
// js/gl/kit.js, js/welcome/mark-data.js and js/gate/core.js by build.js. The page is complete without it, and it makes no sound.
;(function () {
  const body = document.body, stage = document.querySelector('.stage'), canvas = document.querySelector('canvas'), avatar = document.querySelector('.av')
  if (!stage || !canvas || !window.JylliGateCore) return
  let steps
  try { steps = JSON.parse(body.dataset.steps) } catch { return }
  const still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(body.dataset.accent || '') || [0, '7c', '6c', 'ff']
  let core = null
  const off = () => { body.classList.remove('live'); if (core) { try { core.destroy() } catch {} core = null } }
  try {
    core = window.JylliGateCore.create(canvas, { accent: [1, 2, 3].map(i => parseInt(hex[i], 16) / 255), mark: body.dataset.mark === 'none' ? null : window.JylliMarkData, onLost: () => { body.classList.remove('live'); core = null } })
  } catch { core = null }
  if (!core) return
  body.classList.add('live')

  const measure = () => {
    if (!core) return
    const r = stage.getBoundingClientRect()
    core.setBox({ x: r.x, y: r.y, w: r.width, h: r.height })
    if (avatar) { const c = core.centre(); avatar.style.left = (c.x - r.x) + 'px'; avatar.style.top = (c.y - r.y) + 'px'; avatar.style.width = avatar.style.height = Math.round(c.unit * 0.6) + 'px' }
  }
  const t0 = performance.now()
  const now = () => (performance.now() - t0) / 1000
  let mouse = null
  const render = () => { if (!core) return; try { core.frame(still ? 30 : now(), { mouse, still }) } catch { off() } }
  const loop = () => { if (!core) return; render(); requestAnimationFrame(loop) }

  const ok = steps.done.length === 4
  // on success the first ring is already seated: the browser was opened before this page existed
  core.set(still ? steps : { done: ok ? [0] : [], active: -1, failed: -1 }, 0)
  measure()
  window.addEventListener('resize', () => { measure(); if (still) render() })
  // the canvas stays put while the page scrolls under it, so the lock follows the stage
  window.addEventListener('scroll', () => { measure(); if (still) render() }, { passive: true })
  if (still) { body.classList.add('open'); render(); measure(); render(); return }
  window.addEventListener('mousemove', e => { mouse = [e.clientX / window.innerWidth * 2 - 1, e.clientY / window.innerHeight * 2 - 1] })
  // the canvas has its real size only after the first frame, and the picture is placed from it
  requestAnimationFrame(() => { render(); measure(); loop() })
  // quick on success: the app comes back to the front about a second and a half after this page appears
  setTimeout(() => { if (core) core.set(steps, now()) }, ok ? 100 : 350)
  if (ok) {
    setTimeout(() => { if (core) core.open(now()) }, 750)
    setTimeout(() => { body.classList.add('open') }, 1300)
  }
})()
