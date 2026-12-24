'use strict'
// Premium welcome film, the picture: a small WebGL2 renderer with no dependencies. Every frame is a pure function of the film time
// (plus the pointer for a little parallax), so any moment can be drawn as a still: frame(t).
// Scene: particles of light (boot glyph -> this PC's signature in 3D -> ring -> J outline), machined ticks and rings, the extruded J mark,
// then bloom, a filmic curve, vignette and grain. Geometry helpers are pure and unit-tested (test/welcome.test.js).
;(function (root) {
  const C = root.JylliWelcomePure || (typeof require === 'function' ? require('./pure') : null)
  const TAU = Math.PI * 2

  // ── maths ──
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
  const lerp = (a, b, k) => a + (b - a) * k
  const span = (t, a, b) => clamp((t - a) / (b - a))
  const smooth = k => k * k * (3 - 2 * k)
  const outExpo = k => (k >= 1 ? 1 : 1 - Math.pow(2, -10 * k))
  const inOut = k => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2)
  const outBack = k => { const c = 1.4, x = k - 1; return 1 + (c + 1) * x * x * x + c * x * x }
  const ident = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  function mul(a, b) {
    const o = new Array(16)
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
    return o
  }
  const translate = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]
  const scale = (x, y = x, z = x) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]
  const rotX = a => [1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1]
  const rotY = a => [Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1]
  const rotZ = a => [Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const chain = (...m) => m.reduce(mul)
  function perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far)
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]
  }
  function lookAt(eye, at) {
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
    const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l) }
    const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    const z = norm(sub(eye, at)), x = norm(cr([0, 1, 0], z)), y = cr(z, x), d = v => -(v[0] * eye[0] + v[1] * eye[1] + v[2] * eye[2])
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, d(x), d(y), d(z), 1]
  }
  const FOV = 34 * Math.PI / 180
  /** Seeded generator: the same picture every time. */
  const rng = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }

  // ── geometry ──
  /**
   * Extrudes a flat shape (contour points `p`, contour lengths `c`, triangles `t`) with a bevel. Outer contour counter-clockwise, holes
   * clockwise. Returns interleaved [x y z nx ny nz] triangles.
   */
  function extrude(shape, depth, bevel) {
    const pts = []
    for (let i = 0; i < shape.p.length; i += 2) pts.push([shape.p[i], shape.p[i + 1]])
    const contours = []
    let n = 0
    for (const len of shape.c) { contours.push(Array.from({ length: len }, () => n++)); }
    // per vertex: the outward normals of the two edges and the inward bevel offset
    const edgeN = [], inset = []
    for (const ring of contours) {
      const L = ring.length
      const en = ring.map((v, i) => { const a = pts[v], b = pts[ring[(i + 1) % L]], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l] })
      ring.forEach((v, i) => {
        const a = en[(i + L - 1) % L], b = en[i]
        const mx = a[0] + b[0], my = a[1] + b[1], k = Math.max(0.6, 1 + a[0] * b[0] + a[1] * b[1])
        inset[v] = [pts[v][0] - mx * bevel / k, pts[v][1] - my * bevel / k]
        edgeN[v] = { prev: a, next: b }
      })
    }
    const out = []
    const push = (p, nrm) => { const l = Math.hypot(...nrm) || 1; out.push(p[0], p[1], p[2], nrm[0] / l, nrm[1] / l, nrm[2] / l) }
    const half = depth / 2
    for (let i = 0; i < shape.t.length; i += 3) {
      const [a, b, c] = [shape.t[i], shape.t[i + 1], shape.t[i + 2]]
      for (const v of [a, b, c]) push([inset[v][0], inset[v][1], half], [0, 0, 1])
      for (const v of [c, b, a]) push([inset[v][0], inset[v][1], -half], [0, 0, -1])
    }
    const soft = (mine, other) => (mine[0] * other[0] + mine[1] * other[1] > 0.82 ? [mine[0] + other[0], mine[1] + other[1]] : mine)
    for (const ring of contours) {
      ring.forEach((v, i) => {
        const w = ring[(i + 1) % ring.length]
        const e = edgeN[v].next
        const nv = soft(e, edgeN[v].prev), nw = soft(e, edgeN[w].next)
        const quad = (p0, p1, p2, p3, n0, n1, n2, n3) => { push(p0, n0); push(p1, n1); push(p2, n2); push(p0, n0); push(p2, n2); push(p3, n3) }
        const at = (idx, z, inner) => [inner ? inset[idx][0] : pts[idx][0], inner ? inset[idx][1] : pts[idx][1], z]
        const unit = m => { const l = Math.hypot(...m) || 1; return [m[0] / l, m[1] / l] }
        const a = unit(nv), b = unit(nw)
        // front bevel, wall, back bevel
        quad(at(v, half, true), at(v, half - bevel), at(w, half - bevel), at(w, half, true), [a[0] * 0.5, a[1] * 0.5, 0.87], [a[0] * 0.9, a[1] * 0.9, 0.44], [b[0] * 0.9, b[1] * 0.9, 0.44], [b[0] * 0.5, b[1] * 0.5, 0.87])
        quad(at(v, half - bevel), at(v, -half + bevel), at(w, -half + bevel), at(w, half - bevel), [a[0], a[1], 0], [a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], 0])
        quad(at(v, -half + bevel), at(v, -half, true), at(w, -half, true), at(w, -half + bevel), [a[0] * 0.9, a[1] * 0.9, -0.44], [a[0] * 0.5, a[1] * 0.5, -0.87], [b[0] * 0.5, b[1] * 0.5, -0.87], [b[0] * 0.9, b[1] * 0.9, -0.44])
      })
    }
    return new Float32Array(out)
  }
  const rect = (w, h) => ({ p: [-w / 2, -h / 2, w / 2, -h / 2, w / 2, h / 2, -w / 2, h / 2], c: [4], t: [0, 1, 2, 0, 2, 3] })
  function polygon(n, r, turn = 0) {
    const p = [], t = []
    for (let i = 0; i < n; i++) p.push(Math.cos(i / n * TAU + turn) * r, Math.sin(i / n * TAU + turn) * r)
    for (let i = 1; i < n - 1; i++) t.push(0, i, i + 1)
    return { p, c: [n], t }
  }
  function torus(R, r, seg = 240, side = 12) {
    const out = []
    const v = (i, j) => {
      const a = Math.PI / 2 - i / seg * TAU, b = j / side * TAU, ca = Math.cos(a), sa = Math.sin(a)
      const nx = Math.cos(b) * ca, ny = Math.cos(b) * sa, nz = Math.sin(b)
      return [R * ca + r * nx, R * sa + r * ny, r * nz, nx, ny, nz]
    }
    for (let i = 0; i < seg; i++) for (let j = 0; j < side; j++) out.push(...v(i, j), ...v(i + 1, j), ...v(i + 1, j + 1), ...v(i, j), ...v(i + 1, j + 1), ...v(i, j + 1))
    return new Float32Array(out)
  }

  /** The 8 spoke ends of the rig signature in the boot glyph's 40x40 box (same rule as JylliBootPure.glyph). */
  function signaturePoints(sig) {
    const hex = String(sig || '').replace(/^JT-/, '').replace(/[^0-9A-F]/gi, '').padEnd(8, '7').slice(0, 8)
    return [...hex].map((ch, k) => {
      const a = (k * 45 - 90) * Math.PI / 180, r = 8 + parseInt(ch, 16) * 0.75
      return [Math.cos(a) * r, Math.sin(a) * r]
    })
  }

  /** Per particle: where it is in each of the four states. `glyph(x, y)` maps a point of the 40x40 glyph box (centred) to world space. */
  function particleField(count, sig, mark, glyph) {
    const r = rng(20261224)
    const pts = signaturePoints(sig)
    const data = new Float32Array(count * 16)
    const along = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k)]
    const gauss = () => (r() + r() + r() - 1.5) * 0.66
    // the J outline, sampled by length
    const edges = []
    let total = 0
    for (const s of [...mark.front, ...mark.back]) {
      let n = 0
      for (const len of s.c) {
        for (let i = 0; i < len; i++) {
          const a = (n + i) * 2, b = (n + (i + 1) % len) * 2
          const e = { a: [s.p[a], s.p[a + 1]], b: [s.p[b], s.p[b + 1]] }
          e.from = total; total += Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]); e.to = total
          edges.push(e)
        }
        n += len
      }
    }
    const onMark = () => {
      const d = r() * total
      let lo = 0, hi = edges.length - 1
      while (lo < hi) { const m = (lo + hi) >> 1; if (edges[m].to < d) lo = m + 1; else hi = m }
      const e = edges[lo]
      return along(e.a, e.b, clamp((d - e.from) / (e.to - e.from || 1)))
    }
    const LAYERS = [-2, -1, 0, 1, 2]
    for (let i = 0; i < count; i++) {
      const o = i * 16, pick = r(), k = Math.floor(r() * 8), a = pts[k], b = pts[(k + 1) % 8]
      // 1. exactly the glyph: ring and spokes
      const gp = r() < 0.62 ? along(a, b, r()) : along([0, 0], a, r())
      const g = glyph(gp[0], gp[1])
      // 2. the signature in depth: stacked rings, spokes, the edges between layers
      const layer = LAYERS[Math.floor(r() * 5)], shrink = 1 - Math.abs(layer) * 0.17, z = layer * 0.2
      let s
      if (pick < 0.56) s = along(a, b, r()); else if (pick < 0.8) s = along([0, 0], a, Math.sqrt(r())); else s = [a[0], a[1]]
      const sz = pick >= 0.8 ? lerp(-0.4, 0.4, r()) : z
      const sk = pick >= 0.8 ? 1 - Math.abs(sz / 0.2) * 0.17 : shrink
      const K = 1.32 / 19
      data.set([g[0], g[1], g[2], s[0] * sk * K, -s[1] * sk * K, sz], o)
      // 3. the ring: straight out from where it was on the signature, so the change reads as the shape opening and not as a cloud
      const th = Math.atan2(data[o + 4], data[o + 3]) + gauss() * 0.3, rr = 1.6 + gauss() * (r() < 0.8 ? 0.035 : 0.3)
      data.set([Math.cos(th) * rr, Math.sin(th) * rr, gauss() * 0.12], o + 6)
      // 4. the J
      const m = onMark()
      data.set([m[0] * 1.08 + gauss() * 0.007, m[1] * 1.08 + gauss() * 0.007, lerp(-0.14, 0.14, r())], o + 9)
      data.set([r(), r(), r(), r()], o + 12)
    }
    // 4 again: hand out the J's points in the same order round the centre as the ring holds them, so the ring folds into the mark
    const byAngle = (x, y) => Array.from({ length: count }, (_, i) => i).sort((i, j) => Math.atan2(data[i * 16 + y], data[i * 16 + x]) - Math.atan2(data[j * 16 + y], data[j * 16 + x]))
    const from = byAngle(6, 7), to = byAngle(9, 10).map(i => data.slice(i * 16 + 9, i * 16 + 12))
    from.forEach((i, n) => data.set(to[n], i * 16 + 9))
    return data
  }

  // ── shaders ──
  const QUAD_VS = `#version 300 es
  out vec2 vUv;
  void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); vUv = p; gl_Position = vec4(p*2.0-1.0, 0.0, 1.0); }`

  const BG_FS = `#version 300 es
  precision highp float; in vec2 vUv; out vec4 o;
  uniform vec3 uAccent; uniform vec2 uCentre; uniform float uAspect, uGlow, uLift;
  void main(){
    vec2 d = (vUv - uCentre) * vec2(uAspect, 1.0);
    float r = length(d);
    vec3 c = vec3(0.0011, 0.0012, 0.0019) + vec3(0.0022, 0.0023, 0.0035) * uLift * exp(-r*r*2.2);
    c += uAccent * uGlow * (0.011 * exp(-r*r*6.0) + 0.0022 * exp(-r*r*1.6));
    // a faint floor of light under the object
    vec2 f = (vUv - vec2(uCentre.x, 0.06)) * vec2(uAspect*0.42, 3.4);
    c += mix(vec3(0.5), uAccent, 0.5) * 0.005 * uLift * exp(-dot(f,f)*4.0);
    o = vec4(c, 1.0);
  }`

  const METAL_VS = `#version 300 es
  layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm;
  uniform mat4 uVP, uM; out vec3 vPos, vNrm, vLocal;
  void main(){ vec4 w = uM*vec4(aPos,1.0); vPos = w.xyz; vNrm = mat3(uM)*aNrm; vLocal = aPos; gl_Position = uVP*w; }`

  const METAL_FS = `#version 300 es
  precision highp float; in vec3 vPos, vNrm, vLocal; out vec4 o;
  uniform vec3 uCam, uAccent, uBase; uniform float uSweep, uSweepAmp, uGlowAmt, uReveal, uFade, uArc, uKey, uBend;
  float band(float v, float at, float w){ float x = (v-at)/w; return exp(-x*x); }
  vec3 env(vec3 r){
    vec3 c = mix(vec3(0.006,0.006,0.01), vec3(0.07,0.074,0.09), smoothstep(-0.6, 0.9, r.y));
    c += vec3(1.05,1.08,1.15) * band(r.y, 0.62, 0.17) * smoothstep(-0.2, 0.5, r.z+0.35) * uKey;   // overhead softbox
    c += vec3(0.6,0.63,0.72) * band(r.x, -0.72, 0.13) * uKey;                                    // left strip
    c += uAccent * 1.5 * band(r.x, 0.78, 0.22);                                                  // accent edge
    c += uAccent * 0.35 * band(r.y, -0.7, 0.25);
    return c;
  }
  void main(){
    if (uArc < 1.0 && fract(atan(vLocal.x, vLocal.y)/6.2831853 + 1.0) > uArc) discard;
    float edge = 0.0;
    if (uReveal < 1.0) {
      float h = (vLocal.y + 1.1)/2.2;
      if (h > uReveal*1.08) discard;
      edge = smoothstep(0.09, 0.0, uReveal*1.08 - h) * step(0.001, uReveal);
    }
    vec3 n = normalize(vNrm), v = normalize(uCam - vPos);
    // the flat faces are very slightly domed, so the studio light rolls across them instead of leaving them one grey
    if (abs(n.z) > 0.9) n = normalize(n + vec3(vLocal.x*0.42 - 0.06, vLocal.y*0.34 + 0.04, 0.0) * uBend);
    if (dot(n,v) < 0.0) n = -n;
    vec3 r = reflect(-v, n);
    // brushed metal: the reflection is smeared a little along the height
    r = normalize(r + vec3(0.0, (fract(sin(vLocal.x*613.0)*4375.5)-0.5)*0.05, 0.0));
    float fres = pow(1.0 - clamp(dot(n,v), 0.0, 1.0), 4.0);
    vec3 c = env(r) * mix(uBase, vec3(1.0), fres);
    c += uBase * 0.035 * max(dot(n, normalize(vec3(-0.4,0.7,0.6))), 0.0);
    // the one travelling light
    float s = vPos.x*0.62 + vPos.y*0.34 + r.x*0.35 - uSweep;
    c += mix(vec3(1.0), uAccent, 0.3) * uSweepAmp * (band(s, 0.0, 0.11)*1.5 + band(s, 0.0, 0.4)*0.22) * (0.35 + 0.65*uBase.g + fres);
    c += uAccent * uGlowAmt;
    c += mix(uAccent, vec3(1.0), 0.45) * edge * 3.0;
    o = vec4(c*uFade, uFade);
  }`

  const PART_VS = `#version 300 es
  layout(location=0) in vec3 aGlyph; layout(location=1) in vec3 aShape; layout(location=2) in vec3 aRing; layout(location=3) in vec3 aMark; layout(location=4) in vec4 aSeed;
  uniform mat4 uVP, uShapeM, uMarkM, uRingM; uniform float uT, uGather, uLock, uClose, uPx, uAlpha, uCalm;
  out float vA; out float vHot;
  float stage(float g, float s){ float k = clamp(g*1.7 - s*0.7, 0.0, 1.0); return k*k*(3.0-2.0*k); }
  void main(){
    float g = stage(uGather, aSeed.x), l = stage(uLock, aSeed.y), c = stage(uClose, aSeed.z);
    vec3 shape = (uShapeM*vec4(aShape,1.0)).xyz, ring = (uRingM*vec4(aRing,1.0)).xyz, mark = (uMarkM*vec4(aMark,1.0)).xyz;
    vec3 p = mix(aGlyph, shape, g);
    p = mix(p, ring, l);
    p = mix(p, mark, c);
    float swirl = sin(g*3.14159)*0.55 + sin(l*3.14159)*0.05 + sin(c*3.14159)*0.035;
    // into the ring and into the mark the light turns as one body, so it reads as a mechanism closing and not as dust
    float turn = sin(l*3.14159)*0.5 + sin(c*3.14159)*(0.9 + aSeed.w*0.25), tc = cos(turn), ts = sin(turn);
    p.xy = mat2(tc, ts, -ts, tc) * (p.xy - vec2(0.0, 0.2)) + vec2(0.0, 0.2);
    vec3 ph = aSeed.xyz*6.2831 + uT*0.7;
    p += vec3(sin(ph.y + p.y*3.0), cos(ph.z + p.x*3.0), sin(ph.x + p.z*2.0)) * swirl * (0.35 + aSeed.w);
    p += vec3(sin(ph.x), cos(ph.y), sin(ph.z)) * 0.006 * g;
    float dust = step(0.93, aSeed.w);
    vec3 far = vec3((aSeed.x-0.5)*9.0, (aSeed.y-0.5)*5.0 + sin(uT*0.11 + aSeed.z*20.0)*0.2, (aSeed.z-0.5)*5.0);
    p = mix(p, far, dust * g);
    vec4 clip = uVP*vec4(p,1.0);
    gl_Position = clip;
    float big = step(0.985, fract(aSeed.w*37.0));
    gl_PointSize = clamp(uPx * (1.0 + aSeed.y*1.5 + big*3.0) / clip.w, 1.0, 40.0);
    float tw = 0.75 + 0.25*sin(uT*2.3 + aSeed.x*40.0);
    vA = uAlpha * tw * mix(1.0, 0.45, big) * mix(1.0, 0.4, dust) * mix(1.0, uCalm, max(c, 0.0));
    vHot = big + step(0.9, fract(aSeed.x*19.0));
  }`

  const PART_FS = `#version 300 es
  precision highp float; in float vA; in float vHot; out vec4 o;
  uniform vec3 uAccent; uniform float uGain;
  void main(){
    vec2 q = gl_PointCoord*2.0-1.0; float d = dot(q,q);
    if (d > 1.0) discard;
    float a = exp(-d*3.2) * vA;
    vec3 col = mix(uAccent, vec3(0.92,0.94,1.0), clamp(vHot*0.7 + 0.18, 0.0, 1.0));
    o = vec4(col * a * uGain, 0.0);
  }`

  const DOWN_FS = `#version 300 es
  precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uTexel; uniform float uThresh;
  void main(){
    vec3 c = vec3(0.0);
    for (int x=-1; x<=1; x+=2) for (int y=-1; y<=1; y+=2) c += texture(uTex, vUv + vec2(x,y)*uTexel).rgb;
    c = c*0.125 + texture(uTex, vUv).rgb*0.5;
    float l = max(c.r, max(c.g, c.b));
    c *= max(l - uThresh, 0.0) / max(l, 1e-4);
    o = vec4(c, 1.0);
  }`

  const FINAL_FS = `#version 300 es
  precision highp float; in vec2 vUv; out vec4 o;
  uniform sampler2D uScene, uB1, uB2, uB3, uB4; uniform float uTime, uExposure, uBloom, uGain;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
  void main(){
    vec3 c = texture(uScene, vUv).rgb;
    c += (texture(uB1,vUv).rgb*0.34 + texture(uB2,vUv).rgb*0.3 + texture(uB3,vUv).rgb*0.24 + texture(uB4,vUv).rgb*0.2) * uBloom;
    c *= uExposure * uGain;
    c = c*(1.0 + c/7.0)/(1.0 + c);                 // soft shoulder, whites stay white
    c = pow(max(c, 0.0), vec3(1.0/2.2));
    vec2 v = vUv - 0.5; c *= 1.0 - dot(v,v)*0.55;
    c += (hash(vUv*vec2(1733.0,977.0) + fract(uTime*7.0)) - 0.5) * 0.022;
    o = vec4(c, 1.0);
  }`

  // ── the renderer ──
  /**
   * opts: { accent: [r,g,b] 0..1, signature, glyphRect: {x,y,w,h} in CSS px or null, mark: JylliMarkData, quality: 0..1, onLost }
   * Returns null when WebGL2 is not available.
   */
  function create(canvas, opts) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: !opts.allowSlow })
    if (!gl) return null
    const floats = !!gl.getExtension('EXT_color_buffer_float')
    const lin = c => c.map(v => Math.pow(v, 2.2))
    const accent = lin(opts.accent)
    let lost = false
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; opts.onLost && opts.onLost() })

    function program(vs, fs) {
      const p = gl.createProgram()
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type)
        gl.shaderSource(s, src); gl.compileShader(s)
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s))
        gl.attachShader(p, s)
      }
      gl.linkProgram(p)
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p))
      const u = {}
      for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name) }
      return { p, u }
    }
    const prog = { bg: program(QUAD_VS, BG_FS), metal: program(METAL_VS, METAL_FS), part: program(PART_VS, PART_FS), down: program(QUAD_VS, DOWN_FS), final: program(QUAD_VS, FINAL_FS) }
    const empty = gl.createVertexArray()

    function mesh(data) {
      const vao = gl.createVertexArray(), buf = gl.createBuffer()
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0)
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12)
      return { vao, n: data.length / 6 }
    }
    const M = opts.mark
    const meshes = {
      tick: mesh(extrude(rect(0.022, 0.13), 0.05, 0.005)),
      major: mesh(extrude(rect(0.03, 0.21), 0.08, 0.007)),
      ringA: mesh(torus(1.775, 0.011)),
      ringB: mesh(torus(1.43, 0.006)),
      node: mesh(extrude(polygon(6, 0.085, Math.PI / 2), 0.09, 0.018)),
      core: mesh(extrude(polygon(6, 0.034, Math.PI / 2), 0.11, 0.008)),
      front: M.front.map(s => mesh(extrude(s, 0.2, 0.022))),
      back: M.back.map(s => mesh(extrude(s, 0.12, 0.016))),
    }

    // ── targets ──
    let W = 0, H = 0, cssW = 0, cssH = 0, quality = opts.quality || 1
    let msaa = null, sceneT = null, blooms = []
    const fmt = floats ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE]
    const gain = floats ? 1 : 0.5   // 8-bit targets: draw at half and restore in the last pass
    function target(w, h) {
      const tex = gl.createTexture(), fbo = gl.createFramebuffer()
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texImage2D(gl.TEXTURE_2D, 0, fmt[0], w, h, 0, fmt[1], fmt[2], null)
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
      return { tex, fbo, w, h }
    }
    function freeTargets() {
      for (const t of [sceneT, ...blooms]) if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo) }
      if (msaa) { gl.deleteFramebuffer(msaa.fbo); gl.deleteRenderbuffer(msaa.color); gl.deleteRenderbuffer(msaa.depth) }
      sceneT = msaa = null; blooms = []
    }
    function resize() {
      cssW = canvas.clientWidth || root.innerWidth; cssH = canvas.clientHeight || root.innerHeight
      let px = Math.min(root.devicePixelRatio || 1, 2) * quality
      px = Math.min(px, Math.sqrt(2560 * 1440 / (cssW * cssH)))   // a fixed budget on very large screens
      const w = Math.max(2, Math.round(cssW * px)), h = Math.max(2, Math.round(cssH * px))
      if (w === W && h === H && sceneT) return
      W = canvas.width = w; H = canvas.height = h
      freeTargets()
      sceneT = target(W, H)
      const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0)
      msaa = { fbo: gl.createFramebuffer(), color: gl.createRenderbuffer(), depth: gl.createRenderbuffer() }
      gl.bindRenderbuffer(gl.RENDERBUFFER, msaa.color); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, fmt[0], W, H)
      gl.bindRenderbuffer(gl.RENDERBUFFER, msaa.depth); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, W, H)
      gl.bindFramebuffer(gl.FRAMEBUFFER, msaa.fbo)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, msaa.color)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, msaa.depth)
      for (let i = 1; i <= 4; i++) blooms.push(target(Math.max(1, W >> i), Math.max(1, H >> i)))
    }
    resize()

    // ── camera and layout ──
    const camZ = t => lerp(6.9, 6.3, inOut(span(t, 0, 9))) - 0.35 * inOut(span(t, 9, 15)) + 0.2 * inOut(span(t, 17.6, 19.6))
    function view(t, mouse) {
      const still = span(t, 0.2, 2.4)   // the glyph starts exactly where the boot screen drew it, so no parallax yet
      const eye = [(mouse ? mouse[0] : 0) * 0.28 * still, (mouse ? -mouse[1] : 0) * 0.18 * still, camZ(t)]
      return { eye, vp: mul(perspective(FOV, W / H, 0.1, 40), lookAt(eye, [0, 0, 0])) }
    }
    // where a screen point lies on the z = 0 plane at the first frame
    function worldAt(px, py) {
      const half = camZ(0) * Math.tan(FOV / 2)
      return [(px / cssW * 2 - 1) * half * (cssW / cssH), (1 - py / cssH * 2) * half, 0]
    }
    const gr = opts.glyphRect || { x: cssW / 2 - 40, y: cssH / 2 - 40, w: 80, h: 80 }
    const glyph = (x, y) => worldAt(gr.x + gr.w / 2 + x * gr.w / 40, gr.y + gr.h / 2 + y * gr.h / 40)

    const count = quality < 0.8 ? 9000 : 17000
    const field = particleField(count, opts.signature, M, glyph)
    const partVao = gl.createVertexArray(), partBuf = gl.createBuffer()
    gl.bindVertexArray(partVao); gl.bindBuffer(gl.ARRAY_BUFFER, partBuf); gl.bufferData(gl.ARRAY_BUFFER, field, gl.STATIC_DRAW)
    ;[[3, 0], [3, 12], [3, 24], [3, 36], [4, 48]].forEach(([n, off], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 64, off) })

    // ── one frame ──
    const LIFT = 0.2           // the object sits a little above centre, the words below it
    const DIAL = 0.74          // the whole ring of the precision shot, so it sits inside the window with its labels
    const BASE = { steel: lin([0.56, 0.58, 0.64]), graphite: lin([0.34, 0.35, 0.4]), chrome: lin([0.8, 0.82, 0.88]), tinted: lin(opts.accent.map(v => v * 0.62 + 0.12)) }
    let layout = null

    function states(t) {
      const down = inOut(span(t, 17.7, 19.5))   // the mark rises and shrinks to make room for the thank-you
      const markK = 1.08 * lerp(1, 0.64, down), markY = lerp(LIFT, 0.78, down)
      const spin = 0.62 * Math.sin((t - 3.2) * 0.42) * (1 - inOut(span(t, 8.2, 9.4)))
      const shapeM = chain(translate(0, LIFT * smooth(span(t, 2.8, 4.8)), 0), rotX(-0.22 * (1 - span(t, 8.2, 9.4))), rotY(spin), scale(1 + 0.03 * Math.sin(t * 1.3)))
      const ringM = chain(translate(0, LIFT, 0), rotZ(-t * 0.05), scale(DIAL * lerp(1, 0.62, inOut(span(t, 13.6, 15)))))
      const markM = chain(translate(0, markY, 0), rotY(lerp(-0.62, 0, outExpo(span(t, 14.2, 17))) + 0.05 * Math.sin((t - 17) * 0.5) * span(t, 17, 19)), scale(markK / 1.08))
      return { down, markK, markY, shapeM, ringM, markM }
    }

    function drawMesh(m, model, o) {
      const u = prog.metal.u
      gl.uniformMatrix4fv(u.uM, false, model)
      gl.uniform3fv(u.uBase, o.base || BASE.graphite)
      gl.uniform1f(u.uGlowAmt, o.glow || 0)
      gl.uniform1f(u.uReveal, o.reveal == null ? 1 : o.reveal)
      gl.uniform1f(u.uFade, o.fade == null ? 1 : o.fade)
      gl.uniform1f(u.uArc, o.arc == null ? 1 : o.arc)
      gl.uniform1f(u.uBend, o.bend || 0)
      gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n)
    }

    function frame(t, mouse) {
      if (lost) return
      resize()
      const cam = view(t, mouse), S = states(t)
      layout = { cam, S, t }
      const sweeping = t < 17.8
      const sweep = sweeping ? lerp(-2.6, 2.6, inOut(span(t, 15.3, 17.5))) : lerp(-2.4, 2.4, inOut(span(t, 19.6, 22.8)))
      const sweepAmp = sweeping ? Math.sin(Math.PI * span(t, 15.3, 17.5)) : 0.65 * Math.sin(Math.PI * span(t, 19.6, 22.8))

      gl.bindFramebuffer(gl.FRAMEBUFFER, msaa.fbo); gl.viewport(0, 0, W, H)
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)

      // background
      let u = prog.bg.u
      gl.useProgram(prog.bg.p); gl.bindVertexArray(empty)
      const cy = project([0, S.markY * span(t, 14, 15) + LIFT * (1 - span(t, 14, 15)) * span(t, 2.8, 4.8), 0])
      gl.uniform3fv(u.uAccent, accent.map(v => v * gain))
      gl.uniform2f(u.uCentre, cy[0] / cssW, 1 - cy[1] / cssH)
      gl.uniform1f(u.uAspect, W / H)
      gl.uniform1f(u.uGlow, smooth(span(t, 0.3, 3)) * (1 + 1.6 * Math.exp(-Math.pow((t - 15.2) * 1.5, 2))))
      gl.uniform1f(u.uLift, smooth(span(t, 1, 6)))
      gl.drawArrays(gl.TRIANGLES, 0, 3)

      // metal
      gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)   // a part that fades out becomes see-through, not black
      u = prog.metal.u
      gl.useProgram(prog.metal.p)
      gl.uniformMatrix4fv(u.uVP, false, cam.vp)
      gl.uniform3fv(u.uCam, cam.eye)
      gl.uniform3fv(u.uAccent, accent.map(v => v * gain))
      gl.uniform1f(u.uSweep, sweep)
      gl.uniform1f(u.uSweepAmp, sweepAmp * gain)
      gl.uniform1f(u.uKey, gain)

      const closing = inOut(span(t, 13.6, 14.9))
      if (t > 8.4 && t < 15.3) {
        const turn = -(t - 9) * 0.045
        for (let i = 0; i < 120; i++) {
          const k = span(t, 8.45 + (i % 60) * 0.012, 9.5 + (i % 60) * 0.012)
          if (k <= 0) continue
          const e = outExpo(k), major = i % 10 === 0
          const a = i / 120 * TAU + turn + (1 - e) * 0.9
          const radius = lerp(2.9, 1.6, e) * lerp(1, 0.6, closing)
          const depth = (1 - e) * ((i % 7) - 3) * 0.55 - closing * 0.3
          // which of the five tools owns this tick (clockwise from the top)
          const owner = Math.floor(((i + 12) % 120) / 24)
          const lit = span(t, C.CUES.tools[owner] - 0.05, C.CUES.tools[owner] + 0.25)
          const flash = Math.exp(-Math.pow((t - C.CUES.tools[owner] - 0.12) * 4, 2))
          const model = chain(translate(0, LIFT, 0), scale(DIAL), rotZ(-a), translate(0, radius, depth), rotX((1 - e) * 1.8), rotY((1 - e) * 2.4))
          drawMesh(major ? meshes.major : meshes.tick, model, { base: major ? BASE.chrome : BASE.steel, glow: (lit * 0.2 + flash * 0.9) * (1 - closing) * gain, fade: k * (1 - span(t, 14.5, 15.3)) })
        }
        const shrink = lerp(1, 0.6, closing)
        const rings = chain(translate(0, LIFT, -closing * 0.3), scale(shrink * DIAL))
        drawMesh(meshes.ringA, rings, { base: BASE.steel, arc: inOut(span(t, 8.9, 10.4)), fade: 1 - span(t, 14.5, 15.3) })
        drawMesh(meshes.ringB, rings, { base: BASE.graphite, arc: inOut(span(t, 9.3, 11.2)), fade: 1 - span(t, 14.5, 15.2) })
        C.CUES.tools.forEach((at, i) => {
          const k = span(t, at - 0.3, at + 0.3)
          if (k <= 0) return
          const a = i / 5 * TAU
          const model = chain(rings, rotZ(-a), translate(0, 1.775, 0.02), rotZ(a), scale(Math.max(0.01, outBack(k))))
          const flash = Math.exp(-Math.pow((t - at - 0.1) * 3.5, 2))
          drawMesh(meshes.node, model, { base: BASE.chrome, fade: 1 - span(t, 14.3, 15.1) })
          drawMesh(meshes.core, model, { base: BASE.tinted, glow: (0.9 + flash * 2) * k * gain, fade: 1 - span(t, 14.3, 15.1) })
        })
      }
      const reveal = inOut(span(t, 14.55, 16.0))
      if (reveal > 0) {
        const mm = chain(S.markM, scale(1.08))
        const rv = reveal >= 1 ? 1 : reveal
        for (const m of meshes.back) drawMesh(m, chain(mm, translate(0, 0, -0.17)), { base: BASE.tinted, glow: 0.05 * gain, reveal: rv, bend: 1 })
        for (const m of meshes.front) drawMesh(m, chain(mm, translate(0, 0, 0.04)), { base: BASE.chrome, reveal: rv, bend: 1 })
      }

      // particles of light (additive, hidden behind metal by the depth buffer)
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false)
      u = prog.part.u
      gl.useProgram(prog.part.p)
      gl.uniformMatrix4fv(u.uVP, false, cam.vp)
      gl.uniformMatrix4fv(u.uShapeM, false, S.shapeM)
      gl.uniformMatrix4fv(u.uRingM, false, S.ringM)
      gl.uniformMatrix4fv(u.uMarkM, false, chain(S.markM, scale(1)))
      gl.uniform1f(u.uT, t)
      gl.uniform1f(u.uGather, span(t, C.CUES.gather - 0.4, C.CUES.gather + 2.0))
      gl.uniform1f(u.uLock, span(t, 8.3, 10.1))
      gl.uniform1f(u.uClose, span(t, 13.3, 15.4))
      gl.uniform1f(u.uPx, H / 1000 * 17 * lerp(0.8, 1, span(t, 2.4, 4)))
      // exact and quiet over the boot glyph, bright while it gathers, a halo behind the finished mark
      gl.uniform1f(u.uAlpha, smooth(span(t, C.CUES.ignite, 1.5)) * lerp(0.1, 1, span(t, 1.8, 4.2)) * lerp(1, 0.22, span(t, 9.2, 11)) * lerp(1, 0.42, span(t, 15.4, 17.5)) + 0.3 * Math.sin(Math.PI * span(t, 13.4, 15.4)))
      gl.uniform1f(u.uCalm, lerp(1, 0.75, span(t, 15, 17)))
      gl.uniform3fv(u.uAccent, accent)
      gl.uniform1f(u.uGain, 0.62 * gain)
      gl.bindVertexArray(partVao); gl.drawArrays(gl.POINTS, 0, count)
      gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST)

      // resolve, bloom, grade
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msaa.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, sceneT.fbo)
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST)
      gl.useProgram(prog.down.p); gl.bindVertexArray(empty); gl.activeTexture(gl.TEXTURE0)
      let src = sceneT
      blooms.forEach((b, i) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo); gl.viewport(0, 0, b.w, b.h)
        gl.bindTexture(gl.TEXTURE_2D, src.tex)
        gl.uniform1i(prog.down.u.uTex, 0)
        gl.uniform2f(prog.down.u.uTexel, 1 / src.w, 1 / src.h)
        gl.uniform1f(prog.down.u.uThresh, i === 0 ? 0.16 * gain : 0)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        src = b
      })
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H)
      u = prog.final.u
      gl.useProgram(prog.final.p)
      ;[sceneT, ...blooms].forEach((tx, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tx.tex) })
      ;['uScene', 'uB1', 'uB2', 'uB3', 'uB4'].forEach((n, i) => gl.uniform1i(u[n], i))
      gl.uniform1f(u.uTime, t)
      gl.uniform1f(u.uExposure, 1.15)
      gl.uniform1f(u.uBloom, 0.8 + 0.7 * Math.exp(-Math.pow((t - 15.3) * 1.3, 2)))
      gl.uniform1f(u.uGain, 1 / gain)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.activeTexture(gl.TEXTURE0)
    }

    /** World point -> CSS pixels in the canvas, with the camera of the frame being drawn. */
    function project(p, vp) {
      const m = vp || layout.cam.vp
      const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]
      return [(x / w + 1) / 2 * cssW, (1 - y / w) / 2 * cssH]
    }
    /** Screen anchor of tool i's label, just outside the ring. */
    function toolAnchor(i) { const a = i / 5 * TAU; return project([Math.sin(a) * (1.775 * DIAL + 0.19), LIFT + Math.cos(a) * (1.775 * DIAL + 0.19), 0]) }
    /** Left edge of the signature shape, for the hardware names. */
    function shapeEdge() { return { left: project([-1.55, LIFT, 0]), right: project([1.55, LIFT, 0]) } }

    function setQuality(q) { quality = q; W = 0; resize() }
    function destroy() {
      freeTargets()
      const ext = gl.getExtension('WEBGL_lose_context')
      lost = true
      if (ext) ext.loseContext()
    }
    return { frame, toolAnchor, shapeEdge, setQuality, destroy, get quality() { return quality }, get lost() { return lost } }
  }

  const api = { create, extrude, rect, polygon, torus, particleField, signaturePoints, mul, perspective, lookAt }
  root.JylliWelcomeRender = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
