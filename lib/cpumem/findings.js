'use strict'
// The only list of what the CPU & Memory tab may say about this PC. A finding exists only when its evidence is in the input, and every threshold
// below has a name and is documented in docs/CPUMEM_EVIDENCE.md. Pure + UMD: the service runs `statics` from a scan, the page re-runs `live` on live frames.
;(function (root) {
  const T = {
    LIVE_MIN_FRAMES: 10,         // a live finding needs this many one-second frames, so one spike never counts
    RAM_PRESSURE_PCT: 90,        // average memory in use
    COMMIT_PRESSURE_PCT: 90,     // average committed memory against the commit limit
    FAULT_READS: 200,            // average page reads per second that had to come from disk ...
    FAULT_RAM_PCT: 85,           // ... while memory in use is at least this high
    THERMAL_C: 95,               // package temperature, only when a sensor reports it
    CLOCK_HELD_LOAD: 60,         // average CPU load (%) ...
    CLOCK_HELD_RATIO: 0.5,       // ... with the effective clock at or below this share of the base clock
    BG_HOG_CPU: 25,              // one non-game program using this much CPU (%) in the consumers snapshot
    BELOW_RATED: 0.95,           // a module running below this share of its rated speed
    MICROCODE_MIN: 0x12F,        // Raptor Lake desktop: first microcode revision with the full Vmin Shift fix
    MICROCODE_HIGH: 0x12B,       // below this the instability risk is high
    LOW_RAM_GB: 12,              // under this, memory pressure is a likely limit (used only to word the pressure finding)
    CAP_PCT: 100,                // a plan "maximum processor state" below this is a cap
    PERF_LIMIT_PCT: 95,          // average "% Performance Limit" below this ...
    PERF_LIMIT_LOAD: 20,         // ... while average load is at least this (an idle platform is left alone)
    PROC_SAMPLES: 3,             // a program is judged on at least this many process samples (one every 3 s)
  }

  const RANK = { bad: 0, warn: 1, info: 2 }

  const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

  /** Caps the active plan puts on the CPU while plugged in: { max: % | null, freq: MHz | null, boostOff: bool } — null when nothing was read. */
  function planCaps(p) {
    const max = num(p && p.max), freq = num(p && p.freq), boost = num(p && p.boost)
    if (max === null && freq === null && boost === null) return null
    return { max: max !== null && max < T.CAP_PCT ? max : null, freq: freq !== null && freq > 0 ? freq : null, boostOff: boost === 0 }
  }
  const capped = c => !!(c && (c.max !== null || c.freq !== null || c.boostOff))

  /**
   * Static findings. i = { caps, topo, mods (memory.modules), status: {tweakId: 'on'|'native'|'off'|...}, scheme, gameMode (0 = off, null = unset/default), base,
   *                       power: {max,freq,boost}, boot: {numproc,...}|null, pagefile: {count,configured}|null }
   * Returns [{ id, kind:'static', tone:'bad'|'warn'|'info', vars, action }]
   */
  function statics(i = {}) {
    const out = []
    const caps = i.caps || {}, cpu = caps.cpu || null, sec = caps.sec || {}, st = i.status || {}
    const add = (id, tone, vars, action) => out.push({ id, kind: 'static', tone, vars: vars || {}, action: action || null })
    const set = id => st[id] === 'on' || st[id] === 'native'
    const mods = i.mods || { list: [] }

    const below = (mods.list || []).filter(m => m.below)
    if (below.length) add('ram-below-rated', 'warn', { cur: Math.min(...below.map(m => m.runMT)), rated: Math.max(...below.map(m => m.ratedMT)), type: below[0].type || '' }, { kind: 'bios' })
    else if (caps.ram && caps.ram.xmp === 'off') add('ram-below-rated', 'warn', { cur: '', rated: '', type: caps.ram.type || '' }, { kind: 'bios' })
    if (mods.singleChannel) add('ram-single-channel', caps.form === 'laptop' ? 'info' : 'warn', { type: (mods.list[0] && mods.list[0].type) || '' })
    const sizes = new Set((mods.list || []).map(m => m.capGB)), rates = new Set((mods.list || []).map(m => m.ratedMT).filter(Boolean))
    if ((mods.list || []).length > 1 && (sizes.size > 1 || rates.size > 1)) add('ram-mixed', 'info', { n: mods.list.length })

    if (cpu && cpu.raptorLakeDesktop && cpu.microcode != null && cpu.microcode < T.MICROCODE_MIN)
      add('cpu-microcode', cpu.microcode < T.MICROCODE_HIGH ? 'bad' : 'warn', { cpu: cpu.name, rev: '0x' + cpu.microcode.toString(16).toUpperCase(), need: '0x' + T.MICROCODE_MIN.toString(16).toUpperCase() }, { kind: 'bios' })
    if (cpu && cpu.dualCcdX3d) {
      if (caps.tools && caps.tools.amd3dSvc !== true) add('x3d-driver', 'warn', { cpu: cpu.name }, { kind: 'url', url: 'https://www.amd.com/en/support/download/drivers.html' })
      // AMD's chipset driver relies on Windows Game Mode / Game Bar to know a game is running (reported by Hardware Busters, Neowin, Notebookcheck). Absent value = Windows default = on.
      if (i.gameMode === 0) add('x3d-gamemode-off', 'warn', { cpu: cpu.name })
      if (set('cpu-parking') || (i.scheme && i.scheme !== 'balanced')) add('x3d-steering-broken', 'warn', { cpu: cpu.name }, { kind: 'reveal', id: set('cpu-parking') ? 'cpu-parking' : 'x3d-balanced' })
    }
    if (cpu && cpu.vendor === 'intel' && cpu.hybrid === true && caps.os && caps.os.win10Eol === true) add('hybrid-win10', 'warn', { cpu: cpu.name })
    if (sec.hvciRunning === true && cpu && cpu.hvciCostly === true && !set('hvci-offload')) add('hvci-costly', 'info', { cpu: cpu.name }, { kind: 'reveal', id: 'hvci-offload' })
    if (i.scheme === 'saver') add('power-saver', 'warn', {}, { kind: 'switch', id: 'power-balanced-restore' })
    const c = planCaps(i.power)
    if (i.scheme !== 'saver' && capped(c)) add('plan-capped', caps.form === 'laptop' ? 'info' : 'warn', { max: c.max, freq: c.freq, boost: c.boostOff ? 1 : 0 }, { kind: 'switch', id: 'cpu-cap-clear' })
    const boot = i.boot || null
    if (boot && (boot.numproc || boot.truncatememory || boot.removememory))
      add('boot-limited', 'warn', { cores: num(boot.numproc), removedMB: num(boot.removememory), maxMB: boot.truncatememory ? Math.round(Number(boot.truncatememory) / 1048576) || null : null }, { kind: 'switch', id: 'boot-limits-clear' })
    if (boot) {
      const forced = ['useplatformclock', 'useplatformtick', 'disabledynamictick'].filter(n => boot[n] === 'yes')
      if (forced.length) add('boot-timers', forced.includes('useplatformclock') ? 'warn' : 'info', { list: forced.join(', ') }, { kind: 'switch', id: 'boot-timers-default' })
    }
    if (mods.sameChannel) add('ram-same-channel', caps.form === 'laptop' ? 'info' : 'warn', { n: mods.list.length })
    const pf = i.pagefile || null
    if (pf && pf.count === 0 && pf.configured === 0) add('no-pagefile', 'warn', {}, { kind: 'switch', id: 'pagefile-auto' })
    return sort(out)
  }

  const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0)

  /** Programs over the frames that carry a process sample: average CPU (% of the whole CPU), latest memory, and the CPU trend oldest first. */
  function topPrograms(frames, games) {
    const samples = (frames || []).filter(x => x && Array.isArray(x.procs))
    if (!samples.length) return []
    const gameSet = new Set((games || []).map(g => String(g).toLowerCase().replace(/\.exe$/, '')))
    const by = new Map()
    samples.forEach((s, k) => {
      for (const p of s.procs) {
        let e = by.get(p.name)
        if (!e) { e = { name: p.name, trend: samples.map(() => 0), mb: 0, n: 0, game: gameSet.has(String(p.name).toLowerCase()) }; by.set(p.name, e) }
        e.trend[k] = p.cpu
        if (k === samples.length - 1) { e.mb = p.mb; e.n = p.n; e.alive = true }
      }
    })
    return [...by.values()].filter(e => e.alive).map(e => ({ name: e.name, cpu: Math.round(mean(e.trend) * 10) / 10, mb: e.mb, n: e.n, game: e.game, trend: e.trend, samples: samples.length }))
  }

  /**
   * Live findings over a window of frames (lib/cpumem/live.js). ctx = { base: MHz, cpuTemp: °C|null, games: [exe], consumers: [{name, cpu, game}]|null }
   * Without `consumers` the programs come from the process samples in the frames.
   * Returns [] until LIVE_MIN_FRAMES frames exist.
   */
  function live(frames, ctx = {}) {
    const out = []
    const f = (frames || []).filter(Boolean)
    if (f.length < T.LIVE_MIN_FRAMES) return out
    const add = (id, tone, vars, action) => out.push({ id, kind: 'live', tone, vars: vars || {}, action: action || null })
    const ramPct = mean(f.map(x => x.mem.totalMB ? (x.mem.totalMB - x.mem.availMB) / x.mem.totalMB * 100 : 0))
    const commitPct = mean(f.map(x => x.mem.commitLimitMB ? x.mem.committedMB / x.mem.commitLimitMB * 100 : 0))
    const reads = mean(f.map(x => x.mem.pageReads))
    const totalGB = (f[f.length - 1].mem.totalMB || 0) / 1024
    if (ramPct >= T.RAM_PRESSURE_PCT) add('ram-pressure', 'bad', { pct: Math.round(ramPct), gb: Math.round(totalGB), low: totalGB > 0 && totalGB < T.LOW_RAM_GB ? 1 : 0 }, { kind: 'consumers' })
    if (commitPct >= T.COMMIT_PRESSURE_PCT) add('commit-pressure', 'warn', { pct: Math.round(commitPct) }, { kind: 'consumers' })
    if (reads >= T.FAULT_READS && ramPct >= T.FAULT_RAM_PCT) add('hard-faults', 'warn', { reads: Math.round(reads), pct: Math.round(ramPct) }, { kind: 'consumers' })
    const temp = Number(ctx.cpuTemp)
    if (Number.isFinite(temp) && temp >= T.THERMAL_C) add('thermal', 'bad', { c: Math.round(temp) })
    const base = Number(ctx.base) || 0
    const withCpu = f.filter(x => x.cpu && x.cpu.total)
    if (base && withCpu.length >= T.LIVE_MIN_FRAMES) {
      const load = mean(withCpu.map(x => x.cpu.total.util)), mhz = mean(withCpu.map(x => x.cpu.total.mhz))
      if (load >= T.CLOCK_HELD_LOAD && mhz > 0 && mhz <= base * T.CLOCK_HELD_RATIO) add('clock-held', 'warn', { load: Math.round(load), mhz: Math.round(mhz), base })
    }
    const limited = withCpu.map(x => x.cpu.total.limit).filter(v => v > 0)
    if (limited.length >= T.LIVE_MIN_FRAMES) {
      const lim = mean(limited), load = mean(withCpu.map(x => x.cpu.total.util))
      if (lim < T.PERF_LIMIT_PCT && load >= T.PERF_LIMIT_LOAD) add('perf-limited', 'warn', { pct: Math.round(lim) })
    }
    const sampled = topPrograms(f, ctx.games).filter(c => c.samples >= T.PROC_SAMPLES).sort((a, b) => b.cpu - a.cpu)
    const hog = (ctx.consumers || sampled).find(c => !c.game && Number(c.cpu) >= T.BG_HOG_CPU)
    if (hog) add('bg-hog', 'warn', { name: hog.name, cpu: Math.round(hog.cpu) }, { kind: 'consumers' })
    return sort(out)
  }

  function sort(list) { return list.sort((a, b) => RANK[a.tone] - RANK[b.tone]) }

  /** Active plan GUID -> 'balanced' | 'saver' | 'high' | 'other' | null (the three built-in plans; a custom plan is 'other'). */
  function schemeKind(guid) {
    const g = String(guid || '').toLowerCase()
    if (!g) return null
    if (g === '381b4222-f694-41f0-9685-ff5bb260df2e') return 'balanced'
    if (g === 'a1841308-3541-4fab-bc81-f71556f20b4a') return 'saver'
    if (g === '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c') return 'high'
    if (g === 'e9a42b02-d5df-448d-aa00-03f14749eb61') return 'ultimate'
    return 'other'
  }

  const IDS = ['ram-below-rated', 'ram-single-channel', 'ram-mixed', 'cpu-microcode', 'x3d-driver', 'x3d-gamemode-off', 'x3d-steering-broken', 'hybrid-win10', 'hvci-costly', 'power-saver',
    'plan-capped', 'boot-limited', 'boot-timers', 'ram-same-channel', 'no-pagefile',
    'ram-pressure', 'commit-pressure', 'hard-faults', 'thermal', 'clock-held', 'perf-limited', 'bg-hog']

  const exported = { T, IDS, statics, live, schemeKind, planCaps, topPrograms }
  if (typeof module !== 'undefined' && module.exports) module.exports = exported
  if (typeof window !== 'undefined') window.JylliCpuMemFindings = exported
})(typeof window !== 'undefined' ? window : globalThis)
