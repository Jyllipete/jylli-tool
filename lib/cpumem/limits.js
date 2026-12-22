'use strict'
// "What can hold it back": the only list of checklist rows and how each one gets its state. Pure + UMD: the page re-runs it on live frames.
// A row never claims more than was read: without the reading it is `unknown`, never `clear`.
//   limit   something here holds the CPU or memory back now
//   note    worth knowing, not a problem by itself
//   choice  a protection or setting that costs speed and is on: the user's call
//   clear   read, and nothing is holding back
//   unknown not measured (needs administrator rights, a sensor, or a few more seconds of samples)
;(function (root) {
  const F = root.JylliCpuMemFindings || (typeof require === 'function' ? require('./findings') : null)

  const STATES = ['limit', 'note', 'choice', 'unknown', 'clear']
  const GROUPS = ['cpu', 'mem']

  /**
   * o: { facts: the service facts ({ power, boot, pagefile, mods, vbs, hvci, scheme, flags, baseMHz }), finds: static + live findings,
   *      frames: live frames, temp: °C|null }
   * Returns [{ id, group, state, finds: [finding], vars }]
   */
  function build(o = {}) {
    const facts = o.facts || {}, finds = o.finds || [], frames = (o.frames || []).filter(Boolean)
    const mods = facts.mods || { list: [] }, list = mods.list || [], flags = facts.flags || {}
    const enough = frames.length >= F.T.LIVE_MIN_FRAMES
    const rows = []
    const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
    const row = (id, group, ids, known, vars) => {
      const hit = finds.filter(f => ids.includes(f.id))
      const state = hit.length ? (hit.every(f => f.tone === 'info') ? 'note' : 'limit') : known ? 'clear' : 'unknown'
      const r = { id, group, state, finds: hit, vars: vars || {} }
      rows.push(r)
      return r
    }

    // ── processor
    const caps = F.planCaps(facts.power)
    row('plan', 'cpu', ['plan-capped', 'power-saver'], !!caps)
    const withCpu = frames.filter(f => f.cpu && f.cpu.total)
    const limits = withCpu.map(f => f.cpu.total.limit).filter(v => v > 0)
    row('perf', 'cpu', ['perf-limited'], limits.length >= F.T.LIVE_MIN_FRAMES, { pct: limits.length ? Math.round(mean(limits)) : null })
    const mhz = mean(withCpu.map(f => f.cpu.total.mhz).filter(v => v > 0))
    row('clock', 'cpu', ['clock-held'], enough && !!facts.baseMHz && mhz !== null, { mhz: mhz === null ? null : Math.round(mhz), base: facts.baseMHz || null })
    const temp = o.temp === null || o.temp === undefined ? null : Number(o.temp)
    row('heat', 'cpu', ['thermal'], Number.isFinite(temp), { c: Number.isFinite(temp) ? Math.round(temp) : null })
    row('boot', 'cpu', ['boot-limited', 'boot-timers'], !!facts.boot)
    if (flags.dualCcdX3d) row('vcache', 'cpu', ['x3d-driver', 'x3d-gamemode-off', 'x3d-steering-broken'], true)
    if (flags.raptorLake) row('microcode', 'cpu', ['cpu-microcode'], flags.microcodeRead === true)
    if (flags.hybridWin10) row('scheduler', 'cpu', ['hybrid-win10'], true)
    const sampled = frames.some(f => Array.isArray(f.procs))
    row('background', 'cpu', ['bg-hog'], enough && sampled)
    const virt = row('virt', 'cpu', [], facts.vbs === false && facts.hvci !== true)
    if (facts.vbs === true || facts.hvci === true) { virt.state = 'choice'; virt.finds = finds.filter(f => f.id === 'hvci-costly'); virt.vars = { hvci: facts.hvci === true ? 1 : 0 } }

    // ── memory
    const run = list.map(m => m.runMT).filter(Boolean)
    row('speed', 'mem', ['ram-below-rated'], list.length > 0 && list.every(m => m.ratedMT && m.runMT), { run: run.length ? Math.min(...run) : null, type: (list[0] && list[0].type) || '' })
    row('channels', 'mem', ['ram-single-channel', 'ram-same-channel'], list.length > 0 && !!mods.channelKnown && mods.channels >= 2, { channels: mods.channels || null, n: list.length })
    if (finds.some(f => f.id === 'ram-mixed')) row('mixed', 'mem', ['ram-mixed'], true)
    const last = frames[frames.length - 1]
    const pct = enough ? mean(frames.map(f => (f.mem && f.mem.totalMB ? (f.mem.totalMB - f.mem.availMB) / f.mem.totalMB * 100 : 0))) : null
    row('pressure', 'mem', ['ram-pressure', 'commit-pressure', 'hard-faults'], enough, { pct: pct === null ? null : Math.round(pct), totalMB: last && last.mem ? last.mem.totalMB : null })
    const pf = facts.pagefile || null
    row('pagefile', 'mem', ['no-pagefile'], !!pf && pf.count > 0, { mb: pf ? pf.mb : null })

    return rows
  }

  /** How many rows are in each state: { limit, note, choice, unknown, clear, total }. */
  function summary(rows) {
    const out = { total: (rows || []).length }
    for (const s of STATES) out[s] = (rows || []).filter(r => r.state === s).length
    return out
  }

  /** Problems first, then what is worth knowing, then the rest — inside each group, keeping the list's own order. */
  function order(rows) {
    return (rows || []).slice().sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || STATES.indexOf(a.state) - STATES.indexOf(b.state))
  }

  const exported = { STATES, GROUPS, build, summary, order }
  if (typeof module !== 'undefined' && module.exports) module.exports = exported
  if (typeof window !== 'undefined') window.JylliCpuMemLimits = exported
})(typeof window !== 'undefined' ? window : globalThis)
