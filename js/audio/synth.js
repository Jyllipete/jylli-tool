'use strict'
// The sound kit shared by the Premium welcome film and the boot screen: deep, smooth, synthesised (no files). Sub impacts, dark air
// whooshes, rounded low pops and warm voices into a soft dark room, everything low-passed. Works on an offline or a live AudioContext.
;(function (root) {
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

  /** The instruments on a context. `into` = where the master goes (default the speakers). Times are on the context's clock. */
  function studio(ctx, { seed = 7, into = null } = {}) {
    const RATE = ctx.sampleRate
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1 }
    const noiseBuf = ctx.createBuffer(1, RATE * 4, RATE)
    { const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = rand() }

    const master = ctx.createGain()
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4200
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 36
    // no compressor: on a mix this low it follows the waveform itself, which buzzes and pumps. Levels are set to fit
    master.connect(hp); hp.connect(lp); lp.connect(into || ctx.destination)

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

    /** A dry mechanical click: a few milliseconds of band-limited noise, for parts seating. No tone, so no melody. */
    function click(at, level, pan = 0, freq = 900, send = 0.06) {
      const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.start(at, 0.7, 0.08)
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.1
      const g = env(at, [[0.002, level], [0.012, level * 0.25], [0.05, 0.0001]])
      n.connect(f); f.connect(g); out(g, { pan, send })
    }
    /** A soft felted mallet on a wooden bar: a rounded attack and one faint partial that dies first. */
    function mallet(at, f, level, pan = 0) {
      for (const [mult, k, dur] of [[1, 1, 0.9], [4, 0.07, 0.12]]) {
        const o = osc('sine', f * mult, at, dur)
        const g = env(at, [[0.014, level * k], [dur * 0.3, level * k * 0.35], [dur, 0.0001]])
        o.connect(g); out(g, { pan, send: 0.4 })
      }
    }

    return { master, impact, whoosh, thock, voice, click, mallet }
  }

  const api = { studio, normalize, PEAK }
  root.JylliSynth = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
