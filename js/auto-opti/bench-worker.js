'use strict'
// Single-thread speed: how many rounds of a fixed integer and float kernel one core finishes in the time given.
onmessage = e => {
  const ms = Math.min(10000, Math.max(100, Number(e.data && e.data.ms) || 3000))
  let x = 2463534242, f = 0, rounds = 0
  const end = performance.now() + ms, t0 = performance.now()
  do {
    for (let i = 0; i < 20000; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; f += Math.sqrt((x >>> 0) % 1000) }
    rounds++
  } while (performance.now() < end)
  postMessage({ score: rounds / ((performance.now() - t0) / 1000), check: f > 0 })
}
