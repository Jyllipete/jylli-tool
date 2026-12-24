'use strict'
// The sign-in lock: four machined rings around the Jylli mark, each with one slot. A ring turns and seats only when its step has really
// happened (js/gate/pure.js `stepsOf`); when the slots line up, light passes through and the lock opens. Drawing only: js/gate/view.js
// says what happened. No app globals, so the browser's result page draws the same object (tools/signin-page/build.js).
;(function (root) {
  const K = root.JylliGL
  if (!K) return
  const { TAU, clamp, lerp, span, smooth, outExpo, inOut, outBack, translate, scale, rotX, rotY, rotZ, chain, mul, perspective, lookAt, extrude, rect, polygon, torus, linear } = K

  const FOV = 30 * Math.PI / 180
  const FIT = 2.08               // world radius that has to fit the lock's box: the same as the boot instrument, so the two line up
  const SEAT = 0.75              // seconds a ring takes to seat
  const STAGGER = 0.14
  const OPEN = 1.25              // seconds the lock takes to open
  const CORE = 0.37              // the collar around the mark: stays where the boot screen draws its first ring
  const WARN = [0.82, 0.52, 0.16]
  // outermost ring is the first step; `rest` is how far its slot sits from the top before the step has happened
  const RINGS = [
    { r0: 1.36, r1: 1.60, rest: 2.3, drift: 0.11 },
    { r0: 1.08, r1: 1.30, rest: -1.55, drift: -0.16 },
    { r0: 0.80, r1: 1.02, rest: 1.15, drift: 0.2 },
    { r0: 0.52, r1: 0.74, rest: -2.5, drift: -0.24 },
  ]
  const GAP = 0.2                // half the slot's width, radians

  const BG_FS = `#version 300 es
  precision highp float; in vec2 vUv; out vec4 o;
  uniform vec3 uAccent; uniform vec2 uCentre; uniform float uAspect, uGlow, uFlash;
  void main(){
    vec2 d = (vUv - uCentre) * vec2(uAspect, 1.0);
    float r = length(d);
    vec3 c = vec3(0.0011, 0.0012, 0.0019) + vec3(0.0024, 0.0025, 0.0038) * exp(-r*r*2.0);
    c += uAccent * uGlow * (0.012 * exp(-r*r*5.0) + 0.0024 * exp(-r*r*1.4));
    c += mix(uAccent, vec3(1.0), 0.4) * uFlash * 0.03 * exp(-r*r*7.0);
    o = vec4(c, 1.0);
  }`

  /** A slice of a ring between two angles (clockwise from the top), as a flat shape for extrude(). */
  function sector(r0, r1, a0, a1, seg = 120) {
    const p = [], t = [], at = (r, a) => [Math.sin(a) * r, Math.cos(a) * r]
    for (let i = 0; i <= seg; i++) p.push(...at(r1, a1 + (a0 - a1) * i / seg))
    for (let i = 0; i <= seg; i++) p.push(...at(r0, a0 + (a1 - a0) * i / seg))
    const n = seg + 1
    for (let i = 0; i < seg; i++) { const o0 = i, o1 = i + 1, i0 = 2 * n - 1 - i, i1 = 2 * n - 2 - i; t.push(o0, o1, i1, o0, i1, i0) }
    return { p, c: [2 * n], t }
  }

  /** The angle nearest `from` that is a whole turn from `to`. */
  const nearest = (from, to) => to + Math.round((from - to) / TAU) * TAU

  /**
   * opts: { accent: [r,g,b] 0..1, mark: JylliMarkData or null, allowSlow, onLost }. Returns null when WebGL2 is not available.
   * set({ done, active, failed }, now) · ticks(n of 120) · hover(on) · open(now) · frame(now, { mouse, still })
   */
  function create(canvas, opts) {
    const st = K.stage(canvas, { allowSlow: opts.allowSlow, maxPixels: 1920 * 1200, onLost: () => opts.onLost && opts.onLost() })
    if (!st) return null
    const { gl, gain, mesh } = st
    const accent = linear(opts.accent), warn = linear(WARN)
    const bg = st.program(K.QUAD_VS, BG_FS), metal = st.program(K.METAL_VS, K.METAL_FS)
    const C = { steel: linear([0.6, 0.62, 0.68]), graphite: linear([0.34, 0.35, 0.41]), chrome: linear([0.84, 0.86, 0.92]), tinted: linear(opts.accent.map(v => v * 0.64 + 0.14)) }

    const body = RINGS.map(r => mesh(extrude(sector(r.r0, r.r1, GAP, TAU - GAP), 0.2, 0.024)))
    const lip = RINGS.map(r => mesh(extrude(rect(0.03, r.r1 - r.r0 - 0.05), 0.24, 0.008)))
    const notch = mesh(extrude(rect(0.012, 0.06), 0.03, 0.002))
    const tick = mesh(extrude(rect(0.008, 0.075), 0.02, 0.0015))
    const major = mesh(extrude(rect(0.014, 0.135), 0.03, 0.002))
    const collar = mesh(torus(CORE, 0.008))
    const halo = mesh(torus(1.94, 0.004))
    const beam = mesh(extrude(rect(0.075, 1), 0.02, 0.004))
    const pin = mesh(extrude(polygon(3, 0.09, -Math.PI / 2), 0.08, 0.01))
    // the mark: the film's J, scaled to sit inside the collar
    let mark = []
    if (opts.mark) {
      let max = 0
      for (const s of opts.mark.front) for (let i = 0; i < s.p.length; i += 2) max = Math.max(max, Math.hypot(s.p[i], s.p[i + 1]))
      const k = (CORE - 0.085) / (max || 1)
      mark = [
        ...opts.mark.back.map(s => ({ m: mesh(extrude(s, 0.12, 0.016)), z: -0.17 * k, base: C.tinted, glow: 0.06, k })),
        ...opts.mark.front.map(s => ({ m: mesh(extrude(s, 0.2, 0.022)), z: 0.04 * k, base: C.chrome, glow: 0, k })),
      ]
    }

    const rings = RINGS.map(r => ({ a: r.rest, from: r.rest, to: null, at: -9, mode: 'idle', flashAt: -9 }))
    let box = null, lit = 120, hovering = 0, hoverOn = false, openAt = null, steps = { done: [], active: -1, failed: -1 }, lastNow = 0

    function set(next, now) {
      steps = next
      let turn = 0   // rings that seat together go one after another, outermost first
      rings.forEach((ring, i) => {
        const mode = next.done.includes(i) ? 'done' : next.failed === i ? 'failed' : next.active === i ? 'active' : 'idle'
        if (mode === ring.mode) return
        ring.mode = mode
        ring.from = ring.a
        ring.at = mode === 'done' ? now + turn++ * STAGGER : now
        if (mode === 'done') { ring.to = nearest(ring.a, 0); ring.flashAt = ring.at + SEAT * 0.62 }
        else if (mode === 'failed') { ring.to = nearest(ring.a, 0.34); ring.flashAt = now + SEAT * 0.62 }
        else ring.to = null
      })
    }

    function angles(now, still) {
      const dt = clamp(now - lastNow, 0, 0.05)
      lastNow = now
      hovering += ((hoverOn ? 1 : 0) - hovering) * (still ? 1 : Math.min(1, dt * 7))
      rings.forEach((ring, i) => {
        const def = RINGS[i]
        if (ring.to != null) {
          const k = still ? 1 : span(now, ring.at, ring.at + SEAT)
          let a = lerp(ring.from, ring.to, outBack(inOut(k)))
          if (ring.mode === 'failed' && !still) a += Math.sin((now - ring.at - SEAT) * 34) * 0.07 * Math.exp(-Math.max(0, now - ring.at - SEAT * 0.8) * 5) * span(now, ring.at + SEAT * 0.8, ring.at + SEAT)
          ring.a = a
          return
        }
        if (still) { ring.a = def.rest; return }
        if (ring.mode === 'active') {
          // feeling for the slot: small quick steps either side of the top, like a dial being worked
          const t = (now - ring.at) * 1.7, stepAt = Math.floor(t), e = outExpo(clamp((t - stepAt) * 2.2))
          const spot = n => Math.sin(n * 2.4) * 0.72
          const want = nearest(ring.from, lerp(spot(stepAt - 1), spot(stepAt), e))
          ring.a += (want - ring.a) * Math.min(1, dt * 9)
          return
        }
        const idle = nearest(ring.a, def.rest + Math.sin(now * 0.33 + i * 1.9) * def.drift)
        const lean = i === 0 ? hovering * 0.3 : 0
        ring.a += (lerp(idle, nearest(idle, 0), lean) - ring.a) * Math.min(1, dt * 3.5)
      })
    }

    function setBox(r) { box = r }

    function camera() {
      const W = st.cssWidth, H = st.cssHeight
      const b = box || { x: W * 0.45, y: 0, w: W * 0.55, h: H }
      const ppu = Math.max(30, Math.min(b.w, b.h) / 2 / FIT)
      const dist = (H / 2) / (ppu * Math.tan(FOV / 2))
      const ndc = [(b.x + b.w / 2) / W * 2 - 1, 1 - (b.y + b.h / 2) / H * 2]
      const vp = mul(translate(ndc[0], ndc[1], 0), mul(perspective(FOV, W / H, 0.1, dist + 20), lookAt([0, 0, dist], [0, 0, 0])))
      return { dist, vp, ndc, ppu }
    }

    function draw(m, model, o) {
      const u = metal.u
      gl.uniformMatrix4fv(u.uM, false, model)
      gl.uniform3fv(u.uBase, o.base || C.graphite)
      gl.uniform3fv(u.uAccent, (o.tint || accent).map(v => v * gain))
      gl.uniform1f(u.uGlowAmt, (o.glow || 0) * gain)
      gl.uniform1f(u.uFade, o.fade == null ? 1 : o.fade)
      gl.uniform1f(u.uArc, o.arc == null ? 1 : o.arc)
      gl.uniform1f(u.uKey, (o.key == null ? 1 : o.key) * gain)
      gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n)
    }

    function frame(now, { mouse = null, still = false } = {}) {
      if (st.lost) return
      st.resize()
      angles(now, still)
      const W = st.width, H = st.height, cam = camera()
      const wake = still ? 1 : outExpo(span(now, 0, 1.5))
      const o = openAt == null ? 0 : still ? 1 : span(now, openAt, openAt + OPEN)
      const align = openAt == null ? 0 : still ? 1 : smooth(span(now, openAt, openAt + 0.3))
      const fly = inOut(span(o, 0.3, 1))           // the rings let go
      let flash = openAt == null || still ? 0 : Math.exp(-Math.pow((now - openAt - 0.36) * 4.5, 2)) * 1.6
      for (const r of rings) if (r.mode === 'done' && !still && now >= r.flashAt) flash += Math.exp(-(now - r.flashAt) * 6) * 0.5

      st.begin()
      gl.useProgram(bg.p)
      gl.uniform3fv(bg.u.uAccent, accent.map(v => v * gain))
      gl.uniform2f(bg.u.uCentre, (cam.ndc[0] + 1) / 2, (cam.ndc[1] + 1) / 2)
      gl.uniform1f(bg.u.uAspect, W / H)
      gl.uniform1f(bg.u.uGlow, wake * (1 + 0.25 * steps.done.length) * (1 - fly * 0.6))
      gl.uniform1f(bg.u.uFlash, flash)
      st.fill()

      gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.useProgram(metal.p)
      const u = metal.u
      gl.uniformMatrix4fv(u.uVP, false, cam.vp)
      gl.uniform3fv(u.uCam, [0, 0, cam.dist])
      gl.uniform1f(u.uReveal, 1)
      gl.uniform1f(u.uBend, 0.55)
      gl.uniform1f(u.uSweep, still ? 0.2 : -3.2 + (now * 0.9) % 6.4)
      gl.uniform1f(u.uSweepAmp, 0.75 * gain)

      const mx = mouse && !still ? mouse[0] : 0, my = mouse && !still ? mouse[1] : 0
      const world = chain(rotX(-0.32 + my * 0.09 - (1 - wake) * 0.5), rotY(mx * 0.17 + (still ? 0.11 : 0.1 * Math.sin(now * 0.45)) * (1 - fly) + (1 - wake) * -0.6))

      // the 120 ticks: the seconds left while a sign-in waits, otherwise all lit
      const out = 1 + fly * 0.5
      for (let i = 0; i < 120; i++) {
        const on = i < lit, big = i % 10 === 0
        const enter = still ? 1 : outExpo(span(now, 0.15 + (i % 60) * 0.008, 0.9 + (i % 60) * 0.008))
        if (enter <= 0) continue
        draw(big ? major : tick, chain(world, scale(out), rotZ(-i / 120 * TAU), translate(0, lerp(2.2, big ? 1.75 : 1.72, enter), 0)),
          { base: on ? (big ? C.chrome : C.steel) : C.graphite, glow: on && steps.active >= 0 ? 0.05 : 0, fade: enter * (on ? 0.95 : 0.3) * (1 - fly), key: on ? 1 : 0.4 })
      }
      draw(halo, chain(world, scale(out), rotZ(-now * 0.12)), { base: C.graphite, arc: still ? 1 : inOut(span(now, 0.3, 1.6)), fade: 0.6 * (1 - fly) })
      // the pin the slots line up under
      draw(pin, chain(world, translate(0, 1.86 + (1 - wake) * 0.3, 0.12)), { base: C.tinted, glow: 0.25 + align, fade: wake * (1 - fly) })

      // the rings
      rings.forEach((ring, i) => {
        const def = RINGS[i]
        const enter = still ? 1 : outExpo(span(now, 0.1 + i * 0.09, 1.0 + i * 0.09))
        if (enter <= 0) return
        const done = ring.mode === 'done', bad = ring.mode === 'failed', active = ring.mode === 'active'
        const pop = still || now < ring.flashAt ? 0 : Math.exp(-(now - ring.flashAt) * 4.5)
        const a = lerp(ring.a, nearest(ring.a, 0), align)
        const away = inOut(span(o, 0.3 + (3 - i) * 0.07, 0.85 + (3 - i) * 0.05))
        const lift = (1 - enter) * (0.9 + i * 0.3) + (done ? 0.05 : 0) + pop * 0.07 + away * (1.4 + i * 0.35)
        const model = chain(world, translate(0, 0, -0.03 * i + lift), scale((1 + away * 0.55) * lerp(1.18, 1, enter)), rotZ(-a))
        const tint = bad ? warn : null
        const seen = enter * (1 - away)
        draw(body[i], model, { base: done ? C.steel : C.graphite, tint, glow: (done ? 0.012 : bad ? 0.07 : 0) + pop * 0.2, fade: seen, key: done ? 1 : active ? 0.85 : 0.62 })
        const mid = (def.r0 + def.r1) / 2
        for (const side of [-1, 1]) {
          draw(lip[i], chain(model, rotZ(-side * (GAP + 0.014)), translate(0, mid, 0)),
            { base: C.tinted, tint, glow: done ? 0.55 + pop : bad ? 0.7 : active ? 0.3 + 0.2 * Math.sin(now * 5) : 0.05, fade: seen })
        }
        for (let n = 1; n < 12; n++) draw(notch, chain(model, rotZ(-n / 12 * TAU), translate(0, def.r0 + 0.055, 0.105)), { base: C.chrome, fade: seen * (done ? 0.9 : 0.45) })
      })

      // the light through the seated slots: it reaches as far in as the rings are lined up from the outside
      let reach = 1.68
      for (let i = 0; i < 4; i++) {
        const ring = rings[i]
        if (ring.mode !== 'done') break
        const k = still ? 1 : outExpo(span(now, ring.flashAt - 0.08, ring.flashAt + 0.4))
        reach = lerp(reach, RINGS[i].r0, k)
        if (k < 1) break
      }
      if (openAt != null) reach = lerp(reach, CORE + 0.02, align)
      if (reach < 1.66) {
        const len = 1.68 - reach
        draw(beam, chain(world, translate(0, reach + len / 2, -0.16), scale(1 + align * 1.2, len, 1)), { base: C.chrome, glow: 0.85 + flash, fade: (1 - fly) })
      }

      // the middle: stays for the boot screen to pick up; the mark steps forward and fades as the lock opens
      draw(collar, chain(world, rotZ(-now * 0.9)), { base: C.chrome, arc: still ? 1 : inOut(span(now, 0.35, 1.5)), glow: 0.2 + flash * 0.4 + fly * 0.25 })
      const markIn = still ? 1 : outExpo(span(now, 0.45, 1.6))
      const gone = smooth(span(o, 0.55, 0.9))
      for (const part of mark) {
        draw(part.m, chain(world, translate(0, 0, part.z + (1 - markIn) * 0.6 + gone * 0.7), rotY((1 - markIn) * 1.4), scale(part.k * (1 + gone * 0.5))),
          { base: part.base, glow: part.glow + flash * 0.12, fade: markIn * (1 - gone) })
      }

      gl.depthMask(true); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND)
      st.end({ time: now, bloom: 0.75 + Math.min(1.4, flash) * 0.6 })
    }

    /** The lock's centre in CSS px and the pixels per world unit there, so the page's own elements can sit on it. */
    function centre() {
      const c = camera()
      return { x: (c.ndc[0] + 1) / 2 * st.cssWidth, y: (1 - c.ndc[1]) / 2 * st.cssHeight, unit: c.ppu }
    }

    return {
      set, frame, setBox, centre,
      ticks: n => { lit = n },
      hover: on => { hoverOn = !!on },
      open: now => { if (openAt == null) openAt = now },
      setQuality: st.setQuality, destroy: st.destroy,
      get quality() { return st.quality }, get lost() { return st.lost },
    }
  }

  root.JylliGateCore = { create, OPEN, SEAT, STAGGER }
})(typeof window !== 'undefined' ? window : globalThis)
