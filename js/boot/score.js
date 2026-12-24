'use strict'
// The boot screen's sound, made live from the shared kit (js/audio/synth.js): a low bed, one soft thock per part climbing one chord,
// an air sweep for the fold and a warm dry chord on the seal. Same rules as the film: low-passed, the loud hits at 110 Hz or above,
// every bass tail on the same note, no compressor. Quieter than the film, and a normal start is quieter still.
;(function (root) {
  const LEVEL = { first: 1.25, later: 0.7 }
  // A major, climbing; the sub octave the thock carries never goes under 110 Hz
  const STEPS = [220, 246.94, 277.18, 329.63, 369.99, 415.3, 440]

  /** first: the full score. Returns null where sound cannot be made. */
  function create({ first = false } = {}) {
    const Ctx = root.AudioContext
    if (!Ctx || !root.JylliSynth) return null
    let ctx
    try { ctx = new Ctx({ latencyHint: 'interactive' }) } catch { return null }
    const bus = ctx.createGain(); bus.gain.value = LEVEL[first ? 'first' : 'later']; bus.connect(ctx.destination)
    const K = root.JylliSynth.studio(ctx, { into: bus })
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    let n = 0, done = false
    const now = () => ctx.currentTime + 0.03
    const api = {
      context: ctx,
      bed() {
        if (done || !first) return
        const t = now()
        K.voice(t, 110, 0.05, 1.1, 2.6, 1.6, -0.1, 0.4)
        K.voice(t, 164.81, 0.028, 1.6, 2.2, 1.6, 0.14, 0.4)
        K.whoosh(t, 1.3, 110, 700, 0.12, -0.3, 0.3, 0.7, false, 0.3)
      },
      /** A part seating itself. */
      lock() {
        if (done) return
        const i = Math.min(n++, STEPS.length - 1), t = now()
        K.thock(t, STEPS[i], first ? 0.2 : 0.13, Math.sin(i * 1.7) * 0.35)
        if (first) K.voice(t, STEPS[i], 0.022, 0.04, 0.2, 0.9, Math.sin(i * 1.7) * 0.3)
      },
      fold(dur) { if (!done) K.whoosh(now(), dur + 0.25, 110, 1500, first ? 0.3 : 0.16, -0.35, 0.35, 0.75, false, 0.2) },
      /** The mark closes: a bare tone and a soft dry chord, no bass noise. */
      seal() {
        if (done) return
        const t = now()
        K.impact(t, 150, 110, first ? 0.2 : 0.12, first ? 1.8 : 0.9, true)
        ;[110, 164.81, 220, 277.18].forEach((f, i) => K.voice(t, f, (first ? 0.07 : 0.042) / (1 + i * 0.5), 0.2, first ? 0.8 : 0.3, first ? 1.6 : 0.8, (i % 2 ? 1 : -1) * i * 0.12, 0))
      },
      /** Fades out over `ms` and releases the device. */
      stop(ms = 400) {
        if (done) return
        done = true
        const t = ctx.currentTime, s = Math.max(0.03, ms / 1000)
        try { bus.gain.cancelScheduledValues(t); bus.gain.setValueAtTime(bus.gain.value, t); bus.gain.linearRampToValueAtTime(0, t + s) } catch {}
        setTimeout(() => ctx.close().catch(() => {}), ms + 120)
      },
    }
    return api
  }

  root.JylliBootScore = { create }
})(typeof window !== 'undefined' ? window : globalThis)
