'use strict'
// Runs the proof test in the page: three repeats of graphics work, one-core work and frame delivery. main.js watches the PC
// beside it (auto-opti-bench-guard) and says when to stop. Nothing here changes a setting.
;(function (root) {
  const PLAN = { reps: 3, gpuMs: 8000, cpuMs: 3000, lateMs: 3000 }
  const api = { PLAN, run: null }
  root.JylliBench = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const sleep = ms => new Promise(r => setTimeout(r, ms))

  function cpuScore(ms) {
    return new Promise(resolve => {
      let w
      try { w = new Worker('js/auto-opti/bench-worker.js') } catch { return resolve(null) }
      const done = v => { clearTimeout(t); w.terminate(); resolve(v) }
      const t = setTimeout(() => done(null), ms + 5000)
      w.onmessage = e => done(e.data && e.data.score > 0 ? e.data.score : null)
      w.onerror = () => done(null)
      w.postMessage({ ms })
    })
  }

  function frameIntervals(ms) {
    return new Promise(resolve => {
      const out = []
      let last = 0
      const t0 = performance.now()
      const step = now => { if (last) out.push(now - last); last = now; if (now - t0 < ms) requestAnimationFrame(step); else resolve(out) }
      requestAnimationFrame(step)
      setTimeout(() => resolve(out), ms + 2000)   // a hidden window gets no frames
    })
  }

  /**
   * opts: { canvas, onProgress({ rep, part, done }), signal: { stopped }, latePct(intervals) }.
   * Resolves { reps } or { stopped: 'game'|'hot'|'hidden'|'user' }.
   */
  async function run({ canvas, onProgress, signal = {} }) {
    let stop = null, load = null
    const halt = why => { if (!stop) stop = why; if (load) load.stop() }
    const watch = setInterval(async () => {
      if (signal.stopped) return halt('user')
      if (document.hidden) return halt('hidden')
      const g = await root.api.aoBenchGuard({}).catch(() => null)
      if (g && g.stop) halt(g.stop)
    }, 2000)
    const reps = []
    const total = PLAN.reps * 3
    let done = 0
    const tell = (rep, part) => onProgress && onProgress({ rep, part, done: done / total })
    try {
      for (let i = 0; i < PLAN.reps && !stop; i++) {
        const r = { gpu: null, cpu: null, late: null }
        tell(i, 'gpu')
        load = root.JylliGpuTest.runLoad(canvas, { durationMs: PLAN.gpuMs })
        const g = await load.done
        load = null
        if (g && g.work > 0) r.gpu = g.work
        done++; if (stop) break
        await sleep(400)   // let the card finish before the processor is timed
        tell(i, 'cpu'); r.cpu = await cpuScore(PLAN.cpuMs); done++; if (stop) break
        tell(i, 'late'); r.intervals = await frameIntervals(PLAN.lateMs); done++
        reps.push(r)
      }
    } finally { clearInterval(watch) }
    return stop ? { stopped: stop } : { reps }
  }
  api.run = run
})(typeof window !== 'undefined' ? window : globalThis)
