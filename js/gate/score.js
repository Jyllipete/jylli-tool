'use strict'
// The sign-in screen's sound, made live from the shared kit (js/audio/synth.js): a low opening tone, one soft thock per ring climbing the
// boot screen's A major chord, two quiet falling notes on a refusal, soft ticks for the last seconds and a warm chord on unlock. Same
// rules as the boot score: low-passed, loud hits at 110 Hz or above, every bass tail on the same note, no compressor.
;(function (root) {
  const STEPS = [220, 277.18, 329.63, 440]

  /** Returns null where sound cannot be made. */
  function create() {
    const Ctx = root.AudioContext
    if (!Ctx || !root.JylliSynth) return null
    let ctx
    try { ctx = new Ctx({ latencyHint: 'interactive' }) } catch { return null }
    const bus = ctx.createGain(); bus.gain.value = 1.25; bus.connect(ctx.destination)
    const K = root.JylliSynth.studio(ctx, { into: bus })
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    let done = false
    const now = () => ctx.currentTime + 0.03
    return {
      context: ctx,
      intro() {
        if (done) return
        const t = now()
        K.voice(t, 110, 0.045, 0.7, 0.6, 1.8, -0.1, 0.4)
        K.voice(t, 164.81, 0.026, 1.0, 0.4, 1.8, 0.14, 0.4)
        K.whoosh(t, 1.1, 110, 800, 0.11, -0.35, 0.35, 0.65, false, 0.3)
      },
      /** A ring seating; `after` seconds from now, so it lands with the picture. */
      ring(i, after = 0) {
        if (done) return
        const t = now() + after, pan = Math.sin(i * 1.9) * 0.3
        K.thock(t, STEPS[i] || 440, 0.17, pan)
        K.voice(t, STEPS[i] || 440, 0.02, 0.03, 0.14, 0.8, pan)
      },
      fail(after = 0) {
        if (done) return
        const t = now() + after
        K.thock(t, 277.18, 0.11, -0.15)
        K.thock(t + 0.2, 220, 0.11, 0.15)
      },
      tick() { if (!done) K.thock(now(), 440, 0.035, 0) },
      /** A language chosen at the threshold: the lock moves off to its place. */
      choose() {
        if (done) return
        const t = now()
        K.thock(t, 220, 0.16, 0)
        K.whoosh(t + 0.05, 0.9, 110, 900, 0.09, -0.3, 0.45, 0.6, false, 0.25)
      },
      /** The slots are lined up and the lock opens. */
      unlock() {
        if (done) return
        const t = now()
        K.whoosh(t, 1.0, 110, 1600, 0.2, -0.3, 0.3, 0.55, false, 0.2)
        K.impact(t + 0.34, 150, 110, 0.17, 1.6, true)
        ;[110, 164.81, 220, 277.18, 329.63].forEach((f, i) => K.voice(t + 0.34 + i * 0.03, f, 0.06 / (1 + i * 0.5), 0.18, 0.5, 1.5, (i % 2 ? 1 : -1) * i * 0.1, i > 1 ? 0.4 : 0))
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
  }

  root.JylliGateScore = { create }
})(typeof window !== 'undefined' ? window : globalThis)
