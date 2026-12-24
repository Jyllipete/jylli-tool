'use strict'
// Premium welcome film, the sound: synthesised once with an OfflineAudioContext (no files). Deep and smooth, the recipe the owner approved
// for the videos: sub impacts, dark air whooshes, rounded low pops, one warm A major bloom, everything low-passed, a soft dark room.
// Times come from the storyboard cues (js/welcome/pure.js), so picture and sound cannot drift apart.
;(function (root) {
  const C = root.JylliWelcomePure || (typeof require === 'function' ? require('./pure') : null)
  const RATE = 48000
  const LENGTH = C.DURATION + 4       // the last chord rings out
  const PEAK = 0.84                   // -1.5 dBFS

  /** Scales channels in place so the loudest sample sits at `peak`. Returns the factor. */
  function normalize(channels, peak = PEAK) {
    let max = 0
    for (const ch of channels) for (let i = 0; i < ch.length; i++) { const a = Math.abs(ch[i]); if (a > max) max = a }
    if (!max) return 1
    const k = peak / max
    for (const ch of channels) for (let i = 0; i < ch.length; i++) ch[i] *= k
    return k
  }

  function compose(ctx) {
    const Q = C.CUES
    let seed = 7
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1 }
    const noiseBuf = ctx.createBuffer(1, RATE * 4, RATE)
    { const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = rand() }

    const master = ctx.createGain()
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4200
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 36
    // no compressor: on a mix this low it follows the waveform itself, which buzzes and pumps. The levels below are set to fit; normalize() does the rest
    master.connect(hp); hp.connect(lp); lp.connect(ctx.destination)

    // the room: a dark synthetic tail
    const room = ctx.createConvolver()
    { const n = Math.round(RATE * 2.4), ir = ctx.createBuffer(2, n, RATE)
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let y = 0; for (let i = 0; i < n; i++) { y += 0.22 * (rand() - y); d[i] = y * Math.exp(-i / (n / 6)) } }
      room.buffer = ir }
    const wet = ctx.createGain(); wet.gain.value = 0.32
    room.connect(wet); wet.connect(master)

    const out = (node, { pan = 0, send = 0.3 } = {}) => {
      const p = ctx.createStereoPanner(); p.pan.value = pan
      node.connect(p); p.connect(master)
      if (send) { const s = ctx.createGain(); s.gain.value = send; p.connect(s); s.connect(room) }
      return p
    }
    const env = (at, points) => {   // points: [[seconds after at, level], …]
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, 0); g.gain.setValueAtTime(0.0001, Math.max(0, at))
      for (const [d, v] of points) g.gain.exponentialRampToValueAtTime(Math.max(0.0001, v), at + d)
      return g
    }
    const osc = (type, freq, at, dur) => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, at); o.start(at); o.stop(at + dur); return o }

    function impact(at, f0, f1, level, dur, dry = false) {
      const o = osc('sine', f0, at, dur); o.frequency.exponentialRampToValueAtTime(f1, at + 0.22)
      const g = env(at, [[0.008, level], [dur * 0.3, level * 0.35], [dur, 0.0001]])
      o.connect(g); out(g, { send: dry ? 0 : 0.45 })
      if (dry) return   // the bare tone: no noise, no room
      const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.start(at, 0.3, 0.2)
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 340
      const ng = env(at, [[0.004, level * 0.9], [0.16, 0.0001]])
      n.connect(f); f.connect(ng); out(ng, { send: 0.3 })
    }
    function whoosh(at, dur, lo, hi, level, from, to, peak = 0.6, low = true, send = 0.25) {
      const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true; n.start(at); n.stop(at + dur + 0.05)
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.9
      f.frequency.setValueAtTime(lo, at); f.frequency.exponentialRampToValueAtTime(hi, at + dur * peak); f.frequency.exponentialRampToValueAtTime(lo, at + dur)
      const g = env(at, [[dur * peak, level], [dur, 0.0001]])
      n.connect(f); f.connect(g)
      const p = out(g, { pan: from, send })
      p.pan.setValueAtTime(from, at); p.pan.linearRampToValueAtTime(to, at + dur)
      if (!low) return
      const sub = osc('sine', 90, at, dur); sub.frequency.linearRampToValueAtTime(44, at + dur)
      const sg = env(at, [[dur * peak, level * 0.55], [dur, 0.0001]])
      sub.connect(sg); out(sg, { send: 0.1 })
    }
    function thock(at, f, level, pan = 0) {
      for (const [mult, k] of [[1, 1], [0.5, 0.5]]) {
        const o = osc('sine', f * mult * 1.55, at, 0.5); o.frequency.exponentialRampToValueAtTime(f * mult, at + 0.05)
        const g = env(at, [[0.004, level * k], [0.09, level * k * 0.3], [0.42, 0.0001]])
        o.connect(g); out(g, { pan, send: 0.3 })
      }
    }
    function voice(at, f, level, attack, hold, release, pan, send = 0.5) {
      const dur = attack + hold + release
      const g = env(at, [[attack, level], [attack + hold, level * 0.8], [dur, 0.0001]])
      // a detuned pair only up high: in the bass it beats slowly enough to sound like the sound cutting out
      for (const det of f < 200 ? [1] : [0.9985, 1.0015]) { const o = osc('sine', f * det, at, dur); o.connect(g) }
      out(g, { pan, send })
    }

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
