'use strict'
// "What can hold it back": the only list of the GPU checklist rows and how each one gets its state. Pure + UMD: the page re-runs it on live frames.
// Same rule as lib/cpumem/limits.js — a row never claims more than was read: without the reading it is `unknown`, never `clear`.
//   limit   something here holds the card back now
//   note    worth knowing, not a problem by itself
//   choice  a setting that costs speed and is on: the user's call
//   clear   read, and nothing is holding back
//   unknown not measured yet (heat, power and the PCIe link only show while the card works: a speed check measures them)
;(function (root) {
  const F = root.JylliGpuFindings || (typeof require === 'function' ? require('./findings') : null)
  const L = root.JylliGpuLimiter || (typeof require === 'function' ? require('./limiter') : null)

  const STATES = ['limit', 'note', 'choice', 'unknown', 'clear']
  const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
  const round = v => (v == null ? null : Math.round(v))

  /**
   * o: { facts: the service facts ({ gpu, displays, remote, resets, bgRecord, hags, smi, limits }), finds: static + live findings,
   *      frames: live frames, test: the newest speed check report for this card, games: { total, elsewhere, unset } | null }
   * Returns [{ id, state, finds: [finding], vars }]
   */
  function build(o = {}) {
    const facts = o.facts || {}, gpu = facts.gpu || null, lim = facts.limits || {}
    const finds = (o.finds || []).slice(), frames = (o.frames || []).filter(Boolean)
    const test = o.test && o.test.ok && !o.test.wrongGpu ? o.test : null
    const MIN = F.T.LIVE_MIN_FRAMES, enough = frames.length >= MIN
    const rows = []
    const row = (id, ids, known, vars) => {
      const hit = finds.filter(f => ids.includes(f.id))
      const state = hit.length ? (hit.every(f => f.tone === 'info') ? 'note' : 'limit') : known ? 'clear' : 'unknown'
      const r = { id, state, finds: hit, vars: vars || {} }
      rows.push(r)
      return r
    }
    const loaded = frames.filter(x => { const l = L.rails(x, lim)[0].value; return l != null && l >= L.T.LOADED })

    // ── driver
    row('driver', ['no-driver', 'driver-old'], !!gpu && gpu.driverDays != null, { days: gpu ? gpu.driverDays : null, months: gpu && gpu.driverDays != null ? Math.round(gpu.driverDays / 30) : null, version: gpu ? gpu.driver : null })
    row('crashes', ['driver-resets'], !!facts.resets, { n: facts.resets ? facts.resets.count : null })

    // ── under load: live frames, or the last speed check
    const temps = loaded.map(x => (x.smi && x.smi.temp != null ? x.smi.temp : x.sensor && x.sensor.tempCore != null ? x.sensor.tempCore : null)).filter(v => v != null)
    if (test && test.limiter && test.limiter.id === 'thermal' && !finds.some(f => f.id === 'thermal-throttle')) finds.push({ id: 'thermal-throttle', kind: 'test', tone: 'warn', vars: { pct: test.limiter.pct }, action: null })
    const peak = temps.length >= MIN ? Math.max(...temps) : test ? test.tempPeak : null
    row('heat', ['thermal-throttle', 'hotspot-delta', 'fan-stopped-hot'], peak != null, { c: round(peak), fromTest: temps.length < MIN && !!test })

    const reasons = loaded.filter(x => x.smi && L.decodeReasons(x.smi.reasons))
    const watts = mean(loaded.map(x => x.smi && x.smi.power).filter(v => v != null))
    row('power', ['power-capped', 'hw-slowdown', 'power-limit-custom'], reasons.length >= MIN || !!(test && test.limiter),
      { w: round(watts != null ? watts : test ? test.powerAvg : null), limit: round(lim.powerLimitW), fromTest: reasons.length < MIN && !!test })

    const gm = lim.pcieGenMax, wm = lim.pcieWidthMax
    const linked = loaded.filter(x => x.smi && x.smi.genCur != null && x.smi.widthCur != null)
    const link = linked.length >= MIN ? { gen: linked[linked.length - 1].smi.genCur, width: linked[linked.length - 1].smi.widthCur }
      : test && test.pcieGen && test.pcieWidth ? { gen: test.pcieGen, width: test.pcieWidth } : null
    if (link && linked.length < MIN && ((gm && link.gen < gm) || (wm && link.width < wm)) && !finds.some(f => f.id === 'pcie-link-low'))
      finds.push({ id: 'pcie-link-low', kind: 'test', tone: 'warn', vars: { gen: link.gen, genMax: gm || '?', width: link.width, widthMax: wm || '?' }, action: null })
    row('link', ['pcie-link-low'], !!link && !!(gm || wm), { gen: link ? link.gen : null, width: link ? link.width : null })

    const vr = frames.map(x => L.rails(x, lim)[4]).filter(r => r.pct != null)
    row('vram', ['vram-full'], vr.length >= MIN, { usedMB: round(mean(vr.map(r => r.value))), totalGB: gpu ? gpu.vramGB : null })

    // ── set up
    if (gpu && gpu.vendor === 'nvidia') row('rebar', ['rebar-off'], !!facts.smi && facts.smi.rebar != null)
    const h = facts.hags || null
    const sched = row('hags', ['fg-needs-hags'], !!h && h.supported !== false, { on: h ? h.running : null, pending: !!(h && h.pending) })
    if (h && h.pending && sched.state !== 'limit') sched.state = 'note'
    const D = facts.displays || []
    row('refresh', ['display-on-igpu', 'refresh-below-max', 'link-limited'], D.length > 0 && !facts.remote, { hz: D.length ? Math.max(...D.map(d => d.cur.hz)) : null, n: D.length })

    if (gpu && gpu.hybrid) {
      const games = o.games && o.games.total ? o.games : null
      const r = row('gamescard', ['hybrid-games-igpu'], !!games, { total: games ? games.total : null, elsewhere: games ? games.elsewhere : null, unset: games ? games.unset || 0 : null })
      // What each game is actually set to beats the guess from the switch. "Let Windows decide" is not proof of either card.
      if (games) { r.state = games.elsewhere > 0 ? 'limit' : games.unset > 0 ? 'note' : 'clear'; r.finds = [] }
    }

    // ── behaviour
    const rec = row('recording', ['recording-now', 'record-background'], enough && typeof facts.bgRecord === 'boolean', { name: (finds.find(f => f.id === 'recording-now') || { vars: {} }).vars.name || null })
    if (rec.finds.length && rec.finds.every(f => f.id === 'record-background')) rec.state = 'choice'
    const idle = frames.filter(x => x.load != null && x.load < F.T.IDLE_LOAD && x.smi && x.smi.clock != null)
    row('idle', ['idle-clocks'], idle.length >= MIN, { mhz: idle.length ? round(mean(idle.map(x => x.smi.clock))) : null })

    return rows
  }

  /** How many rows are in each state: { limit, note, choice, unknown, clear, total }. */
  function summary(rows) {
    const out = { total: (rows || []).length }
    for (const s of STATES) out[s] = (rows || []).filter(r => r.state === s).length
    return out
  }

  /** Problems first, then what is worth knowing, then the rest, keeping the list's own order inside each state. */
  const order = rows => (rows || []).slice().sort((a, b) => STATES.indexOf(a.state) - STATES.indexOf(b.state))

  const exported = { STATES, build, summary, order }
  if (typeof module !== 'undefined' && module.exports) module.exports = exported
  if (typeof window !== 'undefined') window.JylliGpuLimits = exported
})(typeof window !== 'undefined' ? window : globalThis)
