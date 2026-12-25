'use strict'
// The boot instrument: a machined object built from what was actually read (js/boot/pure.js `partSpec`). A part exists only once
// its read has answered; a remembered one is dim metal until it is read again. Drawing only — js/boot/sequence.js decides when.
;(function (root) {
  const K = root.JylliGL
  if (!K) return
  const { TAU, clamp, lerp, span, smooth, outExpo, inOut, outBack, translate, scale, rotX, rotY, rotZ, chain, mul, perspective, lookAt, extrude, rect, polygon, torus, linear } = K

  const FOV = 30 * Math.PI / 180
  const FIT = 2.08               // world radius that has to fit the instrument's box
  const MARK = 2.2               // world size of the mark's 40x40 box
  const ORDER = ['board', 'display', 'storage', 'os', 'gpu', 'ram', 'cpu']
  const WARN = [0.82, 0.52, 0.16]
  // where the dashed outline of an unread part sits
  const RADIUS = { cpu: 0.34, ram: 0.78, gpu: 1.15, os: 1.4, storage: 1.56, display: 1.77, board: 1.94 }

  const BG_FS = `#version 300 es
  precision highp float; in vec2 vUv; out vec4 o;
  uniform vec3 uAccent; uniform vec2 uCentre; uniform float uAspect, uGlow, uFlash;
  void main(){
    vec2 d = (vUv - uCentre) * vec2(uAspect, 1.0);
    float r = length(d);
    vec3 c = vec3(0.0011, 0.0012, 0.0019) + vec3(0.0024, 0.0025, 0.0038) * exp(-r*r*2.0);
    c += uAccent * uGlow * (0.012 * exp(-r*r*5.0) + 0.0024 * exp(-r*r*1.4));
    c += mix(uAccent, vec3(1.0), 0.4) * uFlash * 0.02 * exp(-r*r*9.0);
    o = vec4(c, 1.0);
  }`

  /** A slice of a ring between two angles (clockwise from the top), as a flat shape for extrude(). */
  function sector(r0, r1, a0, a1, seg = 20) {
    const p = [], t = [], at = (r, a) => [Math.sin(a) * r, Math.cos(a) * r]
    for (let i = 0; i <= seg; i++) p.push(...at(r1, a1 + (a0 - a1) * i / seg))   // outer, counter-clockwise
    for (let i = 0; i <= seg; i++) p.push(...at(r0, a0 + (a1 - a0) * i / seg))   // inner, back again
    const n = seg + 1
    for (let i = 0; i < seg; i++) { const o0 = i, o1 = i + 1, i0 = 2 * n - 1 - i, i1 = 2 * n - 2 - i; t.push(o0, o1, i1, o0, i1, i0) }
    return { p, c: [2 * n], t }
  }

  /** opts: { accent: [r,g,b], allowSlow, onLost }. Returns null when WebGL2 is not available. */
  function create(canvas, opts) {
    const st = K.stage(canvas, { allowSlow: opts.allowSlow, maxPixels: 1920 * 1200, onLost: () => opts.onLost && opts.onLost() })
    if (!st) return null
    const { gl, gain, mesh, dropMesh } = st
    const accent = linear(opts.accent), warn = linear(WARN)
    const bg = st.program(K.QUAD_VS, BG_FS), metal = st.program(K.METAL_VS, K.METAL_FS)
    const C = { steel: linear([0.6, 0.62, 0.68]), graphite: linear([0.36, 0.37, 0.43]), chrome: linear([0.84, 0.86, 0.92]), tinted: linear(opts.accent.map(v => v * 0.64 + 0.14)) }

    const shared = new Map()   // meshes that never change, made on first use
    const lib = (key, make) => shared.get(key) || (shared.set(key, mesh(make())), shared.get(key))
    const bar = (w, h, d = 0.06, b = 0.006) => lib(`bar${w}x${h}x${d}`, () => extrude(rect(w, h), d, b))
    const ring = (R, r) => lib(`ring${R}x${r}`, () => torus(R, r))

    const parts = {}           // id -> { spec, mode, born, was, items, old }
    let box = null, foldAt = null, foldDur = 0.9, mark = null, flashAt = -9
    // what first-launch setup adds on top (js/arrival/view.js). Every default leaves the boot screen's picture exactly as it was
    let unfoldAt = null, unfoldDur = 1, lastNow = null, lastWorld = null, lastCam = null
    const want = { spread: 0, calm: 0, dim: 1, focus: null, checks: null }
    const have = { spread: 0, calm: 0, dim: 1, checksIn: 0, part: {} }

    // ── what each part is made of ──
    // an item: { m, at: model matrix in part space, base, glow, arc, fade, spin }
    function build(id, spec) {
      const items = [], add = (m, o = {}) => items.push(Object.assign({ m, at: translate(0, 0, 0) }, o))
      const own = []             // meshes only this part uses (dropped with it)
      const make = data => { const m = mesh(data); own.push(m); return m }
      if (id === 'cpu') {
        add(lib('die', () => extrude(polygon(8, 0.3, Math.PI / 8), 0.26, 0.045)), { base: C.steel })
        add(lib('dieTop', () => extrude(rect(0.24, 0.24), 0.08, 0.016)), { at: translate(0, 0, 0.16), base: C.tinted, glow: 0.05 })
        add(ring(0.37, 0.008), { base: C.chrome })
        const threads = clamp(spec.threads || 0, 0, 160), cores = clamp(spec.cores || threads, 0, threads)
        const tall = new Set(Array.from({ length: cores }, (_, k) => Math.floor(k * threads / cores)))
        const w = threads > 48 ? 0.011 : threads > 24 ? 0.02 : 0.032
        for (let i = 0; i < threads; i++) {
          const long = tall.has(i)
          add(bar(w, long ? 0.15 : 0.085, long ? 0.09 : 0.05), { at: chain(rotZ(-i / threads * TAU), translate(0, long ? 0.5 : 0.467, 0)), base: long ? C.chrome : C.graphite, spin: 0.05, fine: true })
        }
      } else if (id === 'ram') {
        const sticks = (spec.sticks || []).slice(0, 8), half = Math.ceil(sticks.length / 2)
        sticks.forEach((gbs, i) => {
          const right = sticks.length === 1 || i >= half, k = right ? i - (sticks.length === 1 ? 0 : half) : half - 1 - i
          const x = (right ? 1 : -1) * (0.68 + k * (half > 2 ? 0.075 : 0.15))
          const h = clamp(0.22 + 0.14 * Math.log2(Math.max(1, gbs)), 0.3, half > 2 ? 0.8 : 1)
          add(bar(half > 2 ? 0.045 : 0.085, h, 0.14, 0.014), { at: translate(x, 0, 0), base: C.steel })
          add(bar(0.012, +(h - 0.1).toFixed(3), 0.03), { at: translate(x, 0, 0.09), base: C.tinted, glow: 0.12 })
        })
      } else if (id === 'gpu') {
        const n = clamp(spec.vram || 0, 0, 48) || 3, gap = spec.vram ? Math.min(0.03, TAU / n * 0.18) : 0.02
        const seg = make(extrude(sector(1.0, 1.28, gap / 2, TAU / n - gap / 2, Math.max(4, Math.round(90 / n))), 0.2, n > 24 ? 0.01 : 0.022))
        for (let i = 0; i < n; i++) add(seg, { at: rotZ(-i / n * TAU), base: C.graphite, spin: -0.035, order: i / n })
        add(ring(0.965, 0.007), { base: C.tinted, glow: 0.08 })
      } else if (id === 'os') {
        // the collar: closed for an administrator, open for a standard user
        add(ring(1.385, 0.024), { base: C.steel, arc: spec.admin === false ? 0.84 : 1, at: rotZ(spec.admin === false ? -TAU * 0.08 : 0) })
        const lug = bar(0.07, 0.13, 0.12, 0.014)
        if (spec.admin === false) for (const a of [-0.08, 0.08]) add(lug, { at: chain(rotZ(a * TAU), translate(0, 1.385, 0)), base: C.tinted, glow: 0.18 })
        else add(lug, { at: translate(0, 1.385, 0), base: C.tinted, glow: 0.18 })
      } else if (id === 'storage') {
        add(ring(1.545, 0.006), { base: C.graphite })
        if (spec.used != null) add(make(extrude(sector(1.515, 1.575, 0, Math.max(0.02, spec.used) * TAU, 160), 0.07, 0.012)), { base: C.tinted, glow: 0.1, sweep: true })
      } else if (id === 'display') {
        add(ring(1.755, 0.007), { base: C.chrome })
        const hz = clamp(Math.round(spec.hz || 0), 0, 540)
        for (let i = 0; i < hz; i++) add(bar(0.006, i % 10 ? 0.045 : 0.085, 0.012, 0.001), { at: chain(rotZ(-i / hz * TAU), translate(0, i % 10 ? 1.805 : 1.825, 0)), base: C.steel, order: i / hz, fine: true })
      } else if (id === 'board') {
        for (let i = 0; i < 4; i++) {
          const turn = rotZ(Math.PI / 4 + i * Math.PI / 2)
          add(bar(0.15, 0.62, 0.1, 0.02), { at: chain(turn, translate(0, 1.6, -0.18)), base: C.graphite, clamp: turn })
          add(bar(0.42, 0.09, 0.2, 0.02), { at: chain(turn, translate(0, 1.93, -0.08)), base: C.steel, clamp: turn })
        }
      }
      return { items, own }
    }

    // ── the calls from the sequence ──
    const drop = b => { if (b) b.own.forEach(dropMesh) }
    /** mode: 'ghost' remembered · 'live' read now · 'fail' the read gave nothing. */
    function set(id, spec, mode, now, { changed = false } = {}) {
      const p = parts[id]
      if (p && p.mode === mode && JSON.stringify(p.spec) === JSON.stringify(spec)) return
      const same = p && JSON.stringify(p.spec) === JSON.stringify(spec)
      drop(p && p.old)
      const next = { spec, mode, born: now, was: p ? p.mode : null, built: same ? p.built : build(id, spec || {}), old: null }
      if (p && !same) {
        if (changed) { next.old = p.built; next.born = now + 0.45 } else drop(p.built)
      }
      parts[id] = next
      if (mode === 'live') flashAt = next.born
    }
    function fold(sig, now, dur) {
      if (foldAt != null && unfoldAt == null) return
      foldAt = now; foldDur = dur; unfoldAt = null
      flashAt = now + dur * 0.75
      if (mark) return
      const g = root.JylliBootPure.glyphPoints(sig), at = ([x, y]) => [(x - 20) / 40 * MARK, -(y - 20) / 40 * MARK]
      const items = [], own = []
      const line = (a, b, w, base, glow, delay) => {
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy)
        const m = mesh(extrude(rect(w, len), w * 1.6, w * 0.22)); own.push(m)
        items.push({ m, a: Math.atan2(-dx, dy), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], from: a, base, glow, delay })
      }
      const pts = g.map(at)
      pts.forEach((p, i) => line([0, 0], p, 0.02, C.steel, 0.02, i * 0.03))
      pts.forEach((p, i) => line(p, pts[(i + 1) % pts.length], 0.036, C.tinted, 0.14, 0.2 + i * 0.035))
      const node = lib('node', () => extrude(polygon(12, 0.05), 0.11, 0.014))
      pts.forEach((p, i) => items.push({ m: node, a: 0, mid: p, from: p, base: C.chrome, glow: 0.04, delay: 0.3 + i * 0.035 }))
      mark = { items, own }
    }
    /** The mark opens back into the parts it was made of. */
    function unfold(now, dur) {
      if (foldAt == null || unfoldAt != null) return
      unfoldAt = now; unfoldDur = dur; flashAt = now
    }
    /** How far the parts are folded into the mark: 0 open, 1 the mark. */
    const folded01 = now => (foldAt == null ? 0 : unfoldAt == null ? inOut(span(now, foldAt, foldAt + foldDur)) : 1 - inOut(span(now, unfoldAt, unfoldAt + unfoldDur)))
    /**
     * pose({ spread, calm, dim, focus, checks }), only what is given changes: spread 0..1 pulls the parts apart in depth, calm 0..1 hushes the
     * fine detail, dim 0..1 is the whole instrument's presence, focus is a list of part ids to bring forward (null = none) and checks
     * { done, total } lights one outer tick per finished check.
     */
    function pose(next) { Object.assign(want, next) }
    function settle(now, still) {
      const dt = lastNow == null ? 0 : clamp(now - lastNow, 0, 0.05)
      lastNow = now
      const k = still ? 1 : Math.min(1, dt * 4.5), to = (a, b) => a + (b - a) * k
      have.spread = to(have.spread, want.spread); have.calm = to(have.calm, want.calm); have.dim = to(have.dim, want.dim)
      have.checksIn = to(have.checksIn, want.checks ? 1 : 0)
      for (const id of ORDER) have.part[id] = to(have.part[id] || 0, !want.focus ? 0 : want.focus.includes(id) ? 1 : -1)
    }
    const depth = id => have.spread * (ORDER.indexOf(id) - 3) * 0.34
    /** Where a part is on screen (CSS px), for a line from its words to it. `turn` is clockwise from the top, in turns. */
    function anchor(id, turn = 0.78) {
      if (!lastWorld || !lastCam) return null
      const R = id === 'ram' ? 0.75 : RADIUS[id] || 1, a = turn * TAU
      const p = mul(lastCam.vp, mul(lastWorld, translate(Math.sin(a) * R, Math.cos(a) * R, depth(id) + Math.max(0, have.part[id] || 0) * 0.35)))
      return { x: (p[12] / p[15] + 1) / 2 * st.cssWidth, y: (1 - p[13] / p[15]) / 2 * st.cssHeight }
    }
    function setBox(r) { box = r }

    // ── one frame ──
    function camera() {
      const W = st.cssWidth, H = st.cssHeight
      const b = box || { x: W * 0.45, y: 0, w: W * 0.55, h: H }
      const ppu = Math.max(40, Math.min(b.w, b.h) / 2 / FIT)
      const dist = (H / 2) / (ppu * Math.tan(FOV / 2))
      const ndc = [(b.x + b.w / 2) / W * 2 - 1, 1 - (b.y + b.h / 2) / H * 2]
      // the lens is shifted, not the object: it stays square to the viewer wherever it sits in the window
      const vp = mul(translate(ndc[0], ndc[1], 0), mul(perspective(FOV, W / H, 0.1, dist + 20), lookAt([0, 0, dist], [0, 0, 0])))
      return { dist, vp, ndc }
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

    function drawPart(id, p, now, world, f) {
      const age = now - p.born
      const h = have.part[id] || 0, up = Math.max(0, h), presence = (h < 0 ? 1 + 0.74 * h : 1) * have.dim
      if (h || have.spread) world = mul(world, translate(0, 0, depth(id) + up * 0.35))
      f = 1 - (1 - f) * presence
      if (age < 0 && p.old) {          // it has changed: the old part breaks open
        const k = smooth(span(age, -0.45, 0))
        for (const it of p.old.items) draw(it.m, chain(world, scale(1 + 0.22 * k), it.at), { base: it.base, fade: (1 - k) * (1 - f), glow: 0.3 * (1 - k) })
        return
      }
      if (p.old) { drop(p.old); p.old = null }
      if (age < 0) return
      if (p.mode === 'fail') {
        const R = RADIUS[id], dash = bar(0.012, 0.07, 0.02, 0.002), n = Math.max(10, Math.round(R * 22))
        for (let i = 0; i < n; i++) draw(dash, chain(world, rotZ(-i / n * TAU), translate(0, R, 0), rotZ(Math.PI / 2)), { // after the boot screen (setup) an unread part stays visible but stops calling for attention
          base: C.graphite, tint: unfoldAt == null ? warn : null, glow: unfoldAt == null ? 0.6 : 0.08, fade: smooth(span(age, 0, 0.3)) * (1 - f) * (unfoldAt == null ? 1 : 0.55) })
        return
      }
      const live = p.mode === 'live'
      const fromGhost = p.was === 'ghost'
      const k = span(age, 0, 0.62)
      const lit = live ? (fromGhost ? smooth(span(age, 0, 0.4)) : 1) : 0
      const flash = live ? Math.exp(-age * 5) * smooth(span(age, 0, 0.05)) : 0
      for (const it of p.built.items) {
        const hush = it.fine ? 1 - 0.7 * have.calm : 1
        const late = (it.order || 0) * 0.3                      // segments and hairlines arrive one after another
        const show = fromGhost ? 1 : smooth(span(age, late, late + 0.22))
        if (show <= 0) continue
        let model = it.at
        if (it.spin) model = mul(rotZ(it.spin * now), model)
        if (it.clamp) { const out = (1 - outBack(k)) * 0.55 * (fromGhost ? 0.3 : 1); model = chain(it.clamp, translate(0, out, 0), rotZ(0), invTurn(it.clamp), model) }
        // it arrives from the viewer's side and seats itself
        const lift = fromGhost ? 0.16 * (1 - outExpo(k)) * (live ? 1 : 0) : (1 - outBack(k)) * 0.8
        const grow = fromGhost ? 1 : lerp(1.16, 1, outExpo(k))
        const turn = fromGhost ? 0 : (1 - outExpo(k)) * 0.45
        draw(it.m, chain(world, translate(0, 0, lift), rotZ(turn), scale(grow), model), {
          base: it.base, arc: it.arc,
          glow: (it.glow || 0) * lit + flash * 0.42 + up * 0.16,
          key: lerp(0.3, 1, lit), tint: lit < 1 ? accent.map(v => v * lerp(0.16, 1, lit)) : null,
          fade: show * lerp(0.5, 1, lit) * (1 - f) * hush,
        })
      }
    }
    // the rotation that undoes a z turn (the matrix is orthonormal)
    const invTurn = m => [m[0], m[4], 0, 0, m[1], m[5], 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

    function frame(now, { mouse = null, still = false } = {}) {
      if (st.lost) return
      st.resize()
      settle(now, still)
      const W = st.width, H = st.height, cam = camera()
      const f = folded01(now)
      const wake = still ? 1 : outExpo(span(now, 0, 1.4))
      const flash = Math.exp(-Math.max(0, now - flashAt) * 4) * (now >= flashAt ? 1 : 0)
      st.begin()
      gl.useProgram(bg.p)
      gl.uniform3fv(bg.u.uAccent, accent.map(v => v * gain))
      gl.uniform2f(bg.u.uCentre, (cam.ndc[0] + 1) / 2, (cam.ndc[1] + 1) / 2)
      gl.uniform1f(bg.u.uAspect, W / H)
      gl.uniform1f(bg.u.uGlow, wake * have.dim)
      gl.uniform1f(bg.u.uFlash, flash)
      st.fill()

      gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.useProgram(metal.p)
      const u = metal.u
      gl.uniformMatrix4fv(u.uVP, false, cam.vp)
      gl.uniform3fv(u.uCam, [0, 0, cam.dist])
      gl.uniform1f(u.uReveal, 1)
      gl.uniform1f(u.uBend, 0.55)
      gl.uniform1f(u.uSweep, still ? 0.2 : -3.2 + (now * 1.25) % 6.4)
      gl.uniform1f(u.uSweepAmp, 0.75 * gain)

      const mx = mouse && !still ? mouse[0] : 0, my = mouse && !still ? mouse[1] : 0
      const tilt = 1 - f
      const open3d = have.spread * tilt
      const world = chain(rotX((-0.32 - open3d * 0.3 + my * 0.08 - (1 - wake) * 0.5) * tilt), rotY((open3d * 0.66 + mx * 0.14 + (still ? 0.12 : 0.11 * Math.sin(now * 0.55))) * tilt + (1 - wake) * -0.6), scale(1 - 0.08 * open3d))
      lastWorld = world; lastCam = cam
      // ignition: until the processor has answered, a ring draws itself where the core will sit and two arcs sweep the frame
      const cpuAt = parts.cpu ? parts.cpu.born : 1e6
      // (with animations off it is one still picture: the finished ring, until the processor is there)
      const idle = still ? (parts.cpu ? 0 : 1) : smooth(span(now, 0.05, 0.5)) * (1 - smooth(span(now, cpuAt, cpuAt + 0.35)))
      if (idle > 0 && f === 0) {
        const drawn = still ? 1 : inOut(span(now, 0.1, 1.3))
        draw(ring(0.37, 0.008), chain(world, rotZ(-now * 0.9)), { base: C.chrome, arc: drawn, glow: 0.35, fade: idle })
        draw(ring(1.755, 0.007), chain(world, rotZ(-now * 1.7)), { base: C.tinted, arc: drawn * 0.22, glow: 0.5, fade: idle * 0.8 })
        draw(ring(1.0, 0.004), chain(world, rotZ(now * 1.2 + 2)), { base: C.tinted, arc: drawn * 0.3, glow: 0.3, fade: idle * 0.6 })
        const seed = lib('dot', () => extrude(polygon(12, 0.032), 0.06, 0.008))
        draw(seed, chain(world, scale(still ? 1 : 1 + 0.35 * Math.sin(now * 6))), { base: C.chrome, glow: 1.2, fade: idle })
      }
      if (f < 1) {
        const folded = chain(world, scale(lerp(1, 0.3, f)), rotZ(f * 1.5))
        for (const id of ORDER) if (parts[id]) drawPart(id, parts[id], now, folded, f)
        const disp = parts.display
        if (disp && disp.mode === 'live' && !still) {      // the running light
          const a = -now * 2.4, dot = lib('dot', () => extrude(polygon(12, 0.032), 0.06, 0.008))
          draw(dot, chain(folded, translate(Math.sin(-a) * 1.755, Math.cos(-a) * 1.755, 0.05)), { base: C.chrome, glow: 1.6, fade: 1 - f })
        }
      }
      if (have.checksIn > 0.01 && f < 1) {   // one tick per check, lit as it answers
        const c = want.checks || { done: 0, total: 14 }, tick = bar(0.022, 0.085, 0.025, 0.003)
        for (let i = 0; i < c.total; i++) {
          const on = i < c.done
          draw(tick, chain(world, rotZ(-(i + 0.5) / c.total * TAU), translate(0, 2.025, 0.02)), { base: on ? C.chrome : C.graphite, glow: on ? 0.55 : 0, fade: have.checksIn * (on ? 1 : 0.55) * (1 - f) * have.dim })
        }
      }
      if (mark && f > 0.001) {
        const open = unfoldAt != null
        const turn = rotY(lerp(-0.7, 0, outExpo(span(now, foldAt + foldDur * 0.4, foldAt + foldDur * 1.6))))
        for (const it of mark.items) {
          const k = open ? f : outExpo(span(now, foldAt + foldDur * (0.35 + it.delay), foldAt + foldDur * (0.95 + it.delay)))
          if (k <= 0) continue
          const mid = [lerp(it.from[0], it.mid[0], k), lerp(it.from[1], it.mid[1], k)]
          draw(it.m, chain(turn, translate(mid[0], mid[1], 0), rotZ(it.a), scale(1, k, 1)), { base: it.base, glow: it.glow + flash * 0.25, fade: Math.min(1, k * 2) * have.dim })
        }
      }
      gl.depthMask(true); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND)   // the grading passes draw flat over everything
      st.end({ time: now, bloom: 0.75 + flash * 0.5 })
    }

    /** The mark's 40x40 box in CSS px, so the welcome film and the exit can start exactly there. */
    function markRect() {
      const cam = camera(), m = cam.vp
      const project = (x, y) => {
        const w = m[3] * x + m[7] * y + m[15]
        return [((m[0] * x + m[4] * y + m[12]) / w + 1) / 2 * st.cssWidth, (1 - (m[1] * x + m[5] * y + m[13]) / w) / 2 * st.cssHeight]
      }
      const a = project(-MARK / 2, MARK / 2), b = project(MARK / 2, -MARK / 2)
      return { x: a[0], y: a[1], w: b[0] - a[0], h: b[1] - a[1] }
    }

    return { set, fold, unfold, pose, anchor, frame, setBox, markRect, get folded() { return foldAt != null && unfoldAt == null }, setQuality: st.setQuality, destroy: st.destroy, get quality() { return st.quality }, get lost() { return st.lost } }
  }

  root.JylliBootCore = { create }
})(typeof window !== 'undefined' ? window : globalThis)
