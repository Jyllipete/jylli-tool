'use strict'
// Premium welcome film, the sound: synthesised once with an OfflineAudioContext (no files). Deep and smooth, the recipe the owner approved
// for the videos: sub impacts, dark air whooshes, rounded low pops, one warm A major bloom, everything low-passed, a soft dark room.
// Times come from the storyboard cues (js/welcome/pure.js), so picture and sound cannot drift apart.
;(function (root) {
  const C = root.JylliWelcomePure || (typeof require === 'function' ? require('./pure') : null)
  const K = root.JylliSynth || (typeof require === 'function' ? require('../audio/synth') : null)
  const { normalize, PEAK } = K
  const RATE = 48000
  const LENGTH = C.DURATION + 4       // the last chord rings out

  function compose(ctx) {
    const Q = C.CUES
    const { master, impact, whoosh, thock, voice } = K.studio(ctx)

    // the floor: quiet, up to the thank-you; felt more than heard, so it never crowds what plays over it
    voice(0.05, 55, 0.07, 2.6, 15.2, 3.5, 0)
    voice(0.05, 110, 0.048, 3.4, 14.4, 3.5, 0)

    impact(Q.ignite, 116, 55, 0.36, 2.4)
    whoosh(Q.gather - 0.9, 2.3, 120, 1500, 0.5, -0.7, 0.6, 0.55)
    Q.names.forEach((at, i) => {
      thock(at, [220, 246.94, 277.18][i], 0.32, -0.3 + i * 0.3)
      voice(at, [440, 493.88, 554.37][i], 0.028, 0.03, 0.15, 0.9, -0.3 + i * 0.3)
    })
    // the air of the shape: a soft open chord, so small speakers carry something too
    ;[220, 329.63].forEach((f, i) => voice(Q.gather, f, 0.03, 1.8, 2.6, 2.2, i ? 0.35 : -0.35))
    impact(Q.lock, 128, 55, 0.38, 2.2)
    whoosh(8.35, 1.4, 160, 1300, 0.34, 0.6, -0.4, 0.55)
    // five tools, five steps up
    Q.tools.forEach((at, i) => {
      thock(at, [110, 123.47, 138.59, 164.81, 185][i] * 2, 0.24, Math.sin(i / 5 * Math.PI * 2) * 0.55)
      voice(at, [220, 246.94, 277.18, 329.63, 369.99][i], 0.035, 0.05, 0.3, 1.2, Math.sin(i / 5 * Math.PI * 2) * 0.4)
    })
    whoosh(Q.close - 1.0, 2.1, 110, 1900, 0.55, -0.4, 0.4, 0.93, false, 0)
    // the mark: a bare tone and a soft dry chord. Deep bass at this level rattled the owner's headset, so it lands on 110 Hz; no noise, no room
    impact(Q.reveal, 150, 110, 0.2, 2.2, true)
    // what the deep hit leaves ringing, carried over into the thank-you
    ;[110, 164.81, 220, 277.18].forEach((f, i) => voice(Q.reveal, f, 0.07 / (1 + i * 0.5), 0.25, 1.4, 2.4, (i % 2 ? 1 : -1) * i * 0.12, 0))
    // the thank-you: a warm A major bloom
    ;[55, 82.41, 110, 164.81, 220, 277.18, 329.63].forEach((f, i) => voice(Q.thanks - 0.3 + i * 0.09, f, 0.17 / (1 + i * 0.55), 1.1, 2.6, 4.2, (i % 2 ? 1 : -1) * Math.min(0.5, i * 0.1)))
    impact(Q.thanks, 104, 55, 0.2, 2.6)
    thock(Q.actions, 196, 0.16)

    // fade in, and out at the very end
    master.gain.setValueAtTime(0.0001, 0)
    master.gain.exponentialRampToValueAtTime(1, 0.3)
    master.gain.setValueAtTime(1, LENGTH - 1.5)
    master.gain.exponentialRampToValueAtTime(0.0001, LENGTH - 0.05)
  }

  /** Resolves to an AudioBuffer, or null where audio cannot be made. */
  async function render() {
    const Ctx = root.OfflineAudioContext
    if (!Ctx) return null
    const ctx = new Ctx(2, Math.round(RATE * LENGTH), RATE)
    compose(ctx)
    const buf = await ctx.startRendering()
    normalize([buf.getChannelData(0), buf.getChannelData(1)])
    return buf
  }

  const api = { render, normalize, LENGTH, PEAK, RATE }
  root.JylliWelcomeScore = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
