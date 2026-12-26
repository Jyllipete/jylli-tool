// One spring for every Liquid Glass movement (UMD, pure). step() drives the live parts (lens, dock) and can be retargeted
// mid-move without a jump; linear() samples the same spring into a CSS easing, so CSS and JS move alike.
;(function (root) {
  const SPRINGS = {
    soft: { k: 170, c: 24 },      // panels and pages: settles with a hint of overshoot
    snappy: { k: 420, c: 34 },    // lens, rail flyout
    bouncy: { k: 380, c: 22 },    // dock icons, switch thumbs
  }
  const SUB = 1 / 240             // fixed sub-step: the same path at 60, 165 or 200 Hz

  /** Advance {x, v} toward target by dt seconds. */
  function step(s, target, dt, spring) {
    let left = Math.min(dt, 0.1)
    while (left > 1e-9) {
      const h = Math.min(SUB, left)
      s.v += (spring.k * (target - s.x) - spring.c * s.v) * h
      s.x += s.v * h
      left -= h
    }
    return s
  }
  const settled = (s, target, eps) => Math.abs(target - s.x) < (eps || 0.001) && Math.abs(s.v) < (eps || 0.001) * 20

  /** Sample 0 -> 1: { ms, css: 'linear(...)' }. */
  function linear(spring, points) {
    const n = points || 40
    const s = { x: 0, v: 0 }
    let t = 0
    while (t < 3 && !(t > 0.05 && settled(s, 1, 0.001))) { step(s, 1, SUB, spring); t += SUB }
    const run = { x: 0, v: 0 }, out = []
    for (let i = 0; i <= n; i++) {
      if (i) step(run, 1, t / n, spring)
      out.push(i === n ? 1 : +run.x.toFixed(4))
    }
    return { ms: Math.round(t * 1000), css: 'linear(' + out.join(', ') + ')' }
  }

  const api = { SPRINGS, step, settled, linear }
  root.JylliSpring = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
