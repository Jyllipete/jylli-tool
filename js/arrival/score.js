'use strict'
// Setup's sound, made live from the shared kit (js/audio/synth.js), and kept apart from the lock's and the boot screen's: a warm pad
// whose chord moves with each scene, felted mallets for a choice and a finding, and one resolving hit when the mark closes. It only comes
// home to A at that hit. Low-passed, loud hits at 110 Hz or above, no compressor. Quieter than the boot screen.
;(function (root) {
  const PADS = [                  // one per scene: meet, use, found, ask, ready
    [185, 220, 277.18],           // F# minor
    [146.83, 220, 369.99],        // D
    [123.47, 185, 293.66],        // B minor
    [164.81, 246.94, 329.63],     // E sus
    [164.81, 220, 277.18],        // A, over E
  ]
  const NOTES = [246.94, 293.66, 369.99]   // the findings, from the chord that is sounding
  const HOME = [110, 164.81, 220, 277.18]

  /** Returns null where sound cannot be made. */
  function create() {
    const Ctx = root.AudioContext
    if (!Ctx || !root.JylliSynth) return null
    let ctx
    try { ctx = new Ctx({ latencyHint: 'interactive' }) } catch { return null }
    const bus = ctx.createGain(); bus.gain.value = 1; bus.connect(ctx.destination)
    const K = root.JylliSynth.studio(ctx, { into: bus })
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    const soft = ctx.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 900; soft.connect(bus)
    let done = false, pad = null, scene = 0
    const now = () => ctx.currentTime + 0.03
    /** Lets the sounding chord go. */
    const release = (t, s = 1.6) => {
      if (!pad) return
      const { gain, oscs } = pad; pad = null
      gain.gain.cancelScheduledValues(t); gain.gain.setTargetAtTime(0.0001, t, s / 4)
      for (const o of oscs) o.stop(t + s + 0.1)
    }
    return {
      context: ctx,
      /** The pad moves to scene `n`'s chord (1 = the first), forwards or back. */
      layer(n) {
        const i = Math.max(1, Math.min(n, PADS.length))
        if (done || i === scene) return
        scene = i
        const t = now()
        release(t)
        const gain = ctx.createGain(); gain.gain.setValueAtTime(0.0001, t); gain.gain.setTargetAtTime(1, t, 0.6); gain.connect(soft)
        const oscs = []
        PADS[i - 1].forEach((f, k) => {
          for (const det of f < 200 ? [1] : [0.998, 1.002]) {
            const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f * det
            const g = ctx.createGain(); g.gain.value = 0.017 / (1 + k * 0.6)
            o.connect(g); g.connect(gain); o.start(t); oscs.push(o)
          }
        })
        pad = { gain, oscs }
      },
      choose() { if (!done) K.mallet(now(), 220, 0.05, 0) },
      /** A finding being named. */
      note(i) { if (!done) K.mallet(now(), NOTES[i % NOTES.length], 0.11, (i - 1) * 0.25) },
      seal() {
        if (done) return
        const t = now()
        release(t + 0.6, 1)
        K.whoosh(t, 1.2, 110, 1500, 0.15, -0.3, 0.3, 0.7, false, 0.2)
        K.impact(t + 0.85, 150, 110, 0.17, 1.8, true)
        HOME.forEach((f, i) => K.voice(t + 0.85, f, 0.06 / (1 + i * 0.5), 0.2, 0.7, 1.6, (i % 2 ? 1 : -1) * i * 0.12, 0))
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
