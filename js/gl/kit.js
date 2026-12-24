'use strict'
// The graphics kit shared by the boot instrument (js/boot/core.js) and the Premium welcome film (js/welcome/render.js): small maths,
// machined shapes, the brushed-metal shader, and a stage that draws with 4x MSAA into a float target, blooms it and grades it.
;(function (root) {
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

  const QUAD_VS = `#version 300 es
  out vec2 vUv;
  void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); vUv = p; gl_Position = vec4(p*2.0-1.0, 0.0, 1.0); }`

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

  // ── the stage ──
  /**
   * opts: { allowSlow, quality, maxPixels, onLost }. Returns null when WebGL2 is not available.
   * One frame: resize(); begin(); ...draw...; end({ time, exposure, bloom }).
   */
  function stage(canvas, opts = {}) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: !opts.allowSlow })
    if (!gl) return null
    const floats = !!gl.getExtension('EXT_color_buffer_float')
    let lost = false
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); const gone = lost; lost = true; if (!gone && opts.onLost) opts.onLost() })   // destroy() loses it on purpose

    function program(vs, fs) {
      const p = gl.createProgram()
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type)
        gl.shaderSource(s, src); gl.compileShader(s)
        gl.attachShader(p, s)
      }
      gl.linkProgram(p)
      // one question for both stages: each status read waits for the graphics process
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('shader: ' + [gl.getProgramInfoLog(p), ...gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s))].filter(Boolean).join(' '))
      const u = {}
      for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name) }
      return { p, u }
    }
    const down = program(QUAD_VS, DOWN_FS), final = program(QUAD_VS, FINAL_FS)
    const empty = gl.createVertexArray()

    function mesh(data) {
      const vao = gl.createVertexArray(), buf = gl.createBuffer()
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0)
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12)
      return { vao, buf, n: data.length / 6 }
    }
    const dropMesh = m => { gl.deleteVertexArray(m.vao); gl.deleteBuffer(m.buf) }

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
      px = Math.min(px, Math.sqrt((opts.maxPixels || 2560 * 1440) / (cssW * cssH)))   // a fixed budget on very large screens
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

    function begin() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, msaa.fbo); gl.viewport(0, 0, W, H)
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    }
    /** A full-screen pass (the background) with the program already in use. */
    function fill() { gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3) }
    // resolve, bloom, grade
    function end({ time, exposure = 1.15, bloom = 0.8 }) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msaa.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, sceneT.fbo)
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST)
      gl.useProgram(down.p); gl.bindVertexArray(empty); gl.activeTexture(gl.TEXTURE0)
      let src = sceneT
      blooms.forEach((b, i) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo); gl.viewport(0, 0, b.w, b.h)
        gl.bindTexture(gl.TEXTURE_2D, src.tex)
        gl.uniform1i(down.u.uTex, 0)
        gl.uniform2f(down.u.uTexel, 1 / src.w, 1 / src.h)
        gl.uniform1f(down.u.uThresh, i === 0 ? 0.16 * gain : 0)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        src = b
      })
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H)
      const u = final.u
      gl.useProgram(final.p)
      ;[sceneT, ...blooms].forEach((tx, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tx.tex) })
      ;['uScene', 'uB1', 'uB2', 'uB3', 'uB4'].forEach((n, i) => gl.uniform1i(u[n], i))
      gl.uniform1f(u.uTime, time)
      gl.uniform1f(u.uExposure, exposure)
      gl.uniform1f(u.uBloom, bloom)
      gl.uniform1f(u.uGain, 1 / gain)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.activeTexture(gl.TEXTURE0)
    }
    function setQuality(q) { quality = q; W = 0; resize() }
    function destroy() {
      freeTargets()
      const ext = gl.getExtension('WEBGL_lose_context')
      lost = true
      if (ext) ext.loseContext()
    }
    return {
      gl, gain, program, mesh, dropMesh, resize, begin, fill, end, setQuality, destroy,
      get width() { return W }, get height() { return H }, get cssWidth() { return cssW }, get cssHeight() { return cssH },
      get quality() { return quality }, get lost() { return lost },
    }
  }

  /** sRGB 0..1 -> linear light. */
  const linear = c => c.map(v => Math.pow(v, 2.2))

  const api = {
    TAU, clamp, lerp, span, smooth, outExpo, inOut, outBack, ident, mul, translate, scale, rotX, rotY, rotZ, chain, perspective, lookAt, rng,
    extrude, rect, polygon, torus, linear, QUAD_VS, METAL_VS, METAL_FS, stage,
  }
  root.JylliGL = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
