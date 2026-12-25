'use strict'
// Setup's sound, made live from the shared kit (js/audio/synth.js): a low bed that gains one voice per scene, a soft thock for a choice,
// one low note per finding and a dry cadence when the mark closes. The boot score's rules: low-passed, loud hits at 110 Hz or above,
// every bass tail on the same note, no compressor. Quieter than the boot screen.
;(function (root) {
  const CHORD = [110, 164.81, 220, 277.18, 329.63]   // A major, the lock's and the boot screen's
  const NOTES = [220, 277.18, 329.63]

  /** Returns null where sound cannot be made. */
  function create() {
    const Ctx = root.AudioContext
    if (!Ctx || !root.JylliSynth) return null
    let ctx
    try { ctx = new Ctx({ latencyHint: 'interactive' }) } catch { return null }
    const bus = ctx.createGain(); bus.gain.value = 1; bus.connect(ctx.destination)
    const K = root.JylliSynth.studio(ctx, { into: bus })
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    let done = false, layers = 0
    const now = () => ctx.currentTime + 0.03
    return {
      context: ctx,
      /** The bed has at least `n` voices: each scene adds one, going back takes none away. */
      layer(n) {
        while (!done && layers < Math.min(n, CHORD.length)) {
          const i = layers++
          K.voice(now(), CHORD[i], 0.03 / (1 + i * 0.45), 2.2, 90, 4, (i % 2 ? 1 : -1) * i * 0.09, i > 1 ? 0.45 : 0.1)
        }
      },
      move() { if (!done) K.whoosh(now(), 0.8, 110, 700, 0.07, -0.25, 0.25, 0.55, false, 0.25) },
      choose() { if (!done) K.thock(now(), 329.63, 0.08, 0) },
      /** A finding being named. */
      note(i) {
        if (done) return
        const t = now(), f = NOTES[i % NOTES.length], pan = (i - 1) * 0.25
        K.thock(t, f, 0.15, pan)
        K.voice(t, f, 0.022, 0.05, 0.25, 1.1, pan)
      },
      seal() {
        if (done) return
        const t = now()
        K.whoosh(t, 1.2, 110, 1500, 0.15, -0.3, 0.3, 0.7, false, 0.2)
        K.impact(t + 0.85, 150, 110, 0.17, 1.8, true)
        CHORD.slice(0, 4).forEach((f, i) => K.voice(t + 0.85, f, 0.06 / (1 + i * 0.5), 0.2, 0.7, 1.6, (i % 2 ? 1 : -1) * i * 0.12, 0))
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

  root.JylliArrivalScore = { create }
})(typeof window !== 'undefined' ? window : globalThis)
