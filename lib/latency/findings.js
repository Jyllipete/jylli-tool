'use strict'
// The only list of what the Latency tab may say about a measurement, and the one verdict rule. Every threshold is named here.
// Input is a report from lib/latency/session.js (the live three minutes and a saved recording use the same shape). UMD, pure.
// Text lives in LANG latency2: `fT_<id>` / `fS_<id>` for findings, `vT_<id>` / `vS_<id>` for verdicts (hyphens become underscores).
;(function (root) {
  const T = {
    DPC_WARN_US: 500,        // one deferred driver routine this long is worth naming
    DPC_BAD_US: 2000,        // long enough to risk an audio buffer underrun or a visibly late frame
    ISR_WARN_US: 500,
    ISR_BAD_US: 1000,        // an interrupt routine blocks deferred routines too, so its severe line is lower
    SEVERE_REPEAT: 2,        // one severe stall is a warning; this many (or one at twice the line) is the bad verdict
    REPEAT_MIN: 3,           // this many long stalls from one driver makes it a pattern
    CORE_LOAD_PCT: 10,       // a processor spending this share of its time on driver work
    CORE_HOG_SHARE: 0.7,     // one processor doing this share of all driver work ...
    CORE_HOG_MIN_PCT: 2,     // ... counts only when that is at least this much of its time
    CORE_HOG_MIN_CORES: 4,
    TIMER_RAISED_MS: 15,     // the Windows default is 15.625 ms
    SHARE_WARN_PCT: 10,      // counters only: the busiest processor's driver time
    MIN_SECONDS: 3,          // no verdict before this much data
  }

  const frameMs = hz => (Number(hz) > 0 ? 1000 / hz : 1000 / 60)
  const TONE_ORDER = { bad: 0, warn: 1, info: 2 }

  function evaluate(r) {
    if (!r || !r.seconds) return []
    const out = []
    const add = (id, tone, vars = {}, driver = null) => out.push({ id, tone, vars, driver })
    for (const [kind, peak, warn, bad] of [['dpc', r.dpc, T.DPC_WARN_US, T.DPC_BAD_US], ['isr', r.isr, T.ISR_WARN_US, T.ISR_BAD_US]]) {
      if (!peak || peak.maxUs < warn) continue
      const severe = (r.spikes || []).filter(s => s.kind === kind && s.us >= bad).length
      if (peak.maxUs < bad) add(kind + '-warn', 'warn', { us: peak.maxUs }, peak.driver)
      else if (severe >= T.SEVERE_REPEAT || peak.maxUs >= bad * 2) add(kind + '-bad', 'bad', { us: peak.maxUs, n: Math.max(1, severe) }, peak.driver)
      else add(kind + '-once', 'warn', { us: peak.maxUs }, peak.driver)
    }
    if (r.longFrames > 0) add('frame-stall', 'bad', { n: r.longFrames, frame: r.frameMs, hz: r.hz }, r.longFrameDriver)
    const repeat = (r.drivers || []).filter(d => d.over >= T.REPEAT_MIN).sort((a, b) => b.over - a.over)[0]
    if (repeat) add('repeat', 'warn', { n: repeat.over, seconds: r.seconds }, repeat.file)

    const cores = r.cores || []
    if (cores.length) {
      const load = c => c.dpc + c.isr
      const busiest = cores.reduce((a, c) => (load(c) > load(a) ? c : a), cores[0])
      if (load(busiest) >= T.CORE_LOAD_PCT) add('core-load', 'warn', { cpu: busiest.n, pct: load(busiest) })
      else {
        const total = cores.reduce((s, c) => s + load(c), 0)
        if (cores.length >= T.CORE_HOG_MIN_CORES && load(busiest) >= T.CORE_HOG_MIN_PCT && total > 0 && load(busiest) / total >= T.CORE_HOG_SHARE) add('core-hog', 'info', { cpu: busiest.n, share: load(busiest) / total * 100 })
      }
    }
    if (r.timer && r.timer.curMs != null && r.timer.curMs < T.TIMER_RAISED_MS) add('timer-raised', 'info', { ms: r.timer.curMs })
    if (!r.traced && r.seconds >= T.MIN_SECONDS) add('counters', 'info', { reason: (r.trace && r.trace.reason) || 'failed' })
    if (r.lost > 0) add('lost', 'info', { n: r.lost })
    return out.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone])
  }

  /** The one tone rule. { id, tone: ok|warn|danger|idle, vars, driver } */
  function verdict(r, list) {
    const finds = list || evaluate(r)
    if (!r || r.seconds < T.MIN_SECONDS) return { id: 'waiting', tone: 'idle', vars: {}, driver: null }
    if (!r.traced) {
      const busy = finds.find(f => f.id === 'core-load')
      return busy ? { id: 'share', tone: 'warn', vars: busy.vars, driver: null } : { id: 'counters', tone: 'idle', vars: {}, driver: null }
    }
    // the worst single stall decides the headline; a DPC and an ISR are compared by how far past their own bad line they are
    const peaks = [['dpc', r.dpc, T.DPC_BAD_US], ['isr', r.isr, T.ISR_BAD_US]].filter(p => p[1])
    const worst = peaks.sort((a, b) => b[1].maxUs / b[2] - a[1].maxUs / a[2])[0]
    const vars = worst ? { us: worst[1].maxUs, kind: worst[0], frame: r.frameMs, pct: r.frameMs ? worst[1].maxUs / 1000 / r.frameMs * 100 : 0 } : {}
    const driver = worst ? worst[1].driver : null
    if (finds.some(f => f.tone === 'bad')) return { id: 'bad', tone: 'danger', vars, driver }
    if (finds.some(f => f.tone === 'warn')) return { id: 'warn', tone: 'warn', vars, driver }
    return { id: 'calm', tone: 'ok', vars, driver }
  }

  /** Where one duration sits against its kind's lines: ok | warn | bad. */
  const grade = (us, kind) => (us >= (kind === 'isr' ? T.ISR_BAD_US : T.DPC_BAD_US) ? 'bad' : us >= (kind === 'isr' ? T.ISR_WARN_US : T.DPC_WARN_US) ? 'warn' : 'ok')

  const api = { T, frameMs, evaluate, verdict, grade }
  root.JylliLatencyFindings = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
