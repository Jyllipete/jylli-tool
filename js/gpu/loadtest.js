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

  const TARGET_MS = 30, MAX_MS = 80, CALIBRATE_MS = 2500, N_MIN = 16, N_MAX = 8192

  const VS = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }'
  const FS = 'precision highp float; uniform float n; uniform float t; void main() { vec2 z = gl_FragCoord.xy * 0.001; float a = t; for (int i = 0; i < 8192; i++) { if (float(i) >= n) break; a = sin(a * 1.0001 + z.x) * cos(a + z.y) + a * 0.9999; z = z.yx * 0.999 + vec2(a * 0.001); } gl_FragColor = vec4(fract(a), fract(z.x * 7.0), fract(z.y * 5.0), 1.0); }'

  /** Starts drawing on `canvas`. Returns { stop(), done: Promise<{ work, slices, frames, renderer, ms } | { error }> }.
   *  slices: [iterations, busy ms] for each second after calibration (lib/gpu/speedtest.js reads them). */
  function runLoad(canvas, { durationMs = 30000, onTick } = {}) {
    const gl = canvas.getContext('webgl', { powerPreference: 'high-performance', antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true, failIfMajorPerformanceCaveat: true })
    if (!gl) return { stop() {}, done: Promise.resolve({ error: 'webgl' }) }
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null }
    const vs = mk(gl.VERTEX_SHADER, VS), fs = mk(gl.FRAGMENT_SHADER, FS), prog = gl.createProgram()
    if (!vs || !fs) return { stop() {}, done: Promise.resolve({ error: 'webgl' }) }
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return { stop() {}, done: Promise.resolve({ error: 'webgl' }) }
    gl.useProgram(prog)
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    const un = gl.getUniformLocation(prog, 'n'), ut = gl.getUniformLocation(prog, 't')
    const dbg = gl.getExtension('WEBGL_debug_renderer_info')
    const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : ''
    const px = new Uint8Array(4), pixels = canvas.width * canvas.height
    gl.viewport(0, 0, canvas.width, canvas.height)

    let n = 128, stopped = false, frames = 0, workIt = 0, workMs = 0, raf = 0
    const slices = []
    const t0 = performance.now()
    let resolve
    const done = new Promise(r => { resolve = r })
    const finish = (extra) => {
      stopped = true; cancelAnimationFrame(raf)
      try { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext() } catch (e) { /* context already gone */ }
      const ms = performance.now() - t0
      resolve(extra || { work: workMs > 0 ? workIt / (workMs / 1000) / 1e9 : null, slices: Array.from(slices, x => x || [0, 0]), frames, renderer, ms })
    }
    function step() {
      if (stopped) return
      const now = performance.now(), el = now - t0
      if (el >= durationMs) return finish()
      gl.uniform1f(un, n); gl.uniform1f(ut, el / 1000)
      const a = performance.now()
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)   // waits for the card: this is the timing
      const ms = performance.now() - a
      frames++
      if (el >= CALIBRATE_MS) {
        workIt += pixels * n; workMs += ms
        const k = Math.floor((el - CALIBRATE_MS) / 1000), s = slices[k] || (slices[k] = [0, 0])
        s[0] += pixels * n; s[1] += ms
      }
      // aim for TARGET_MS per call while calibrating; afterwards only back off if a call gets long (the card slowed down)
      if (el < CALIBRATE_MS || ms > MAX_MS) n = Math.max(N_MIN, Math.min(N_MAX, Math.round(n * Math.max(0.5, Math.min(2, TARGET_MS / Math.max(1, ms))))))
      if (onTick) onTick({ el, n, ms })
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return { stop() { if (!stopped) finish({ error: 'stopped' }) }, done }
  }

  api.runLoad = runLoad
})(typeof window !== 'undefined' ? window : globalThis)
