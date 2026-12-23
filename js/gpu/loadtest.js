'use strict'
// The GPU load generator. The page draws a heavy shader on a canvas while the service samples the card (lib/gpu/speedtest.js decides when to stop and
// writes the report; js/gpu/speed.js is the view, js/auto-opti/bench.js uses it too). Nothing here touches a setting.
// The generator keeps every GPU call short (about 30 ms, never over 80 ms) so Windows never sees a hang, and reports work as billions of shader
// iterations per second, which stays comparable between runs even though the per-frame amount is calibrated to the card.
;(function (root) {
  const api = { runLoad() { return null } }
  root.JylliGpuTest = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const TARGET_MS = 30, MAX_MS = 80, CALIBRATE_MS = 2500, SIZE = 1024, STEPS = 64, PASS_MAX = 512, TEX = 64

  const VS = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }'
  // Arithmetic plus a texture read in every step: the card draws close to what a heavy game draws. Arithmetic alone left an RTX 5070 70 W short,
  // below its lowest power limit. The loop length is fixed (no break: a texture read cannot sit in a loop that may stop early); the number of draws varies.
  // The texture is tiny so every read comes from cache: with 512 px and up the draw at full load moved by 40 W from run to run, under the default limit.
  const MIX = 'a = a * b.wzyx * 0.4999 + s; b = b * a.yxwz * 0.4999 + c; '
  const FS = 'precision highp float; uniform float t; uniform sampler2D tx; void main() { vec4 a = vec4(gl_FragCoord.xy * 0.0013, t * 0.01, 0.5), b = a.wzyx + 0.3, c = vec4(0.11, 0.23, 0.37, 0.41); vec2 u = a.xy; for (int i = 0; i < ' + STEPS + '; i++) { vec4 s = texture2D(tx, u); u = u + s.xy * 0.37 + 0.013; ' + MIX + MIX.replace(' s;', ' c;').repeat(3) + '} gl_FragColor = fract(a + b) * 0.5; }'

  const kits = new WeakMap()
  /** The program, the quad and the texture on one canvas -> { ut } or null. */
  function build(gl) {
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null }
    const vs = mk(gl.VERTEX_SHADER, VS), fs = mk(gl.FRAGMENT_SHADER, FS), prog = gl.createProgram()
    if (!vs || !fs) return null
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null
    gl.useProgram(prog)
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    const data = new Uint8Array(TEX * TEX * 4)
    for (let i = 0; i < data.length; i++) data[i] = (Math.imul(i, 2654435761) >>> 13) & 255
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, TEX, TEX, 0, gl.RGBA, gl.UNSIGNED_BYTE, data)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    return { ut: gl.getUniformLocation(prog, 't') }
  }

  /** Starts drawing on `canvas`. Returns { stop(), done: Promise<{ work, slices, frames, renderer, ms } | { error }> }.
   *  slices: [iterations, busy ms] for each second after calibration (lib/gpu/speedtest.js reads them). */
  function runLoad(canvas, { durationMs = 30000, onTick } = {}) {
    const gl = canvas.getContext('webgl', { powerPreference: 'high-performance', antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true, failIfMajorPerformanceCaveat: true })
    if (!gl) return { stop() {}, done: Promise.resolve({ error: 'webgl' }) }
    // Built once per canvas and reused: the power finder compares runs with each other, so they must all run the very same program.
    const kit = kits.get(canvas) || build(gl)
    if (!kit) return { stop() {}, done: Promise.resolve({ error: 'webgl' }) }
    kits.set(canvas, kit)
    const ut = kit.ut
    const dbg = gl.getExtension('WEBGL_debug_renderer_info')
    const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : ''
    canvas.width = SIZE; canvas.height = SIZE   // the drawing size; CSS decides how big it looks
    const px = new Uint8Array(4), pixels = SIZE * SIZE
    gl.viewport(0, 0, canvas.width, canvas.height)

    let amount = 4, stopped = false, frames = 0, workIt = 0, workMs = 0, raf = 0   // amount: draws in one timed call
    const slices = []
    const t0 = performance.now()
    let resolve
    const done = new Promise(r => { resolve = r })
    const finish = (extra) => {
      stopped = true; cancelAnimationFrame(raf)
      const ms = performance.now() - t0
      resolve(extra || { work: workMs > 0 ? workIt / (workMs / 1000) / 1e9 : null, slices: Array.from(slices, x => x || [0, 0]), frames, renderer, ms })
    }
    function step() {
      if (stopped) return
      const now = performance.now(), el = now - t0
      if (el >= durationMs) return finish()
      const a = performance.now()
      for (let i = 0; i < amount; i++) { gl.uniform1f(ut, el / 1000 + i * 0.001); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4) }
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)   // waits for the card: this is the timing
      const ms = performance.now() - a
      frames++
      if (el >= CALIBRATE_MS) {
        workIt += pixels * STEPS * amount; workMs += ms
        const k = Math.floor((el - CALIBRATE_MS) / 1000), s = slices[k] || (slices[k] = [0, 0])
        s[0] += pixels * STEPS * amount; s[1] += ms
      }
      // aim for TARGET_MS per call while calibrating; afterwards follow only when a call gets long (the card slowed down) or short (it clocked up)
      if (el < CALIBRATE_MS || ms > MAX_MS || ms < TARGET_MS / 2) amount = Math.max(1, Math.min(PASS_MAX, Math.round(amount * Math.max(0.5, Math.min(2, TARGET_MS / Math.max(1, ms))))))
      if (onTick) onTick({ el, n: amount, ms })
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return { stop() { if (!stopped) finish({ error: 'stopped' }) }, done }
  }

  api.runLoad = runLoad
})(typeof window !== 'undefined' ? window : globalThis)
