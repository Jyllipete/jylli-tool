'use strict'
// GPU tab, pure helpers (no DOM): view ids, the headline, the live chart, the power finder chart, setting choices, monitor and program rows, formats.
// Builds on js/network/pure.js (status looks, chips, receipt numbers, batch preview groups): one vocabulary for every verified-switch tab. Unit-tested.
;(function (root) {
  const N = root.JylliNetworkPure || (typeof require === 'function' ? require('../network/pure') : {})
  const L = root.JylliGpuLimiter || (typeof require === 'function' ? require('../../lib/gpu/limiter') : null)

  const LANE_ICON = { scheduling: 'microchip', displaypath: 'display', stability: 'shield-halved', retired: 'box-archive' }
  const VIEWS = ['overview', 'switches', 'speed', 'games', 'monitors', 'history']
  const VIEW_ICON = { overview: 'gauge-high', switches: 'sliders', speed: 'stopwatch', games: 'gamepad', monitors: 'display', history: 'clock-rotate-left' }
  const STATE_GLYPH = { limit: 'triangle-exclamation', note: 'circle-info', choice: 'shield-halved', unknown: 'circle-question', clear: 'check' }
  const CHECK_GROUPS = { load: ['driver', 'crashes', 'heat', 'power', 'link', 'vram'], setup: ['rebar', 'hags', 'refresh', 'gamescard', 'recording', 'idle'] }
  const ENGINES = ['gfx', 'compute', 'copy', 'decode', 'encode']
  const TRACE_LEN = 60
  const ARCH = { rtx50: 'RTX 50 series (Blackwell)', rtx40: 'RTX 40 series (Ada)', rtx30: 'RTX 30 series (Ampere)', rtx20: 'RTX 20 series (Turing)', gtx16: 'GTX 16 series', gtx10: 'GTX 10 series', older: 'Older GeForce', rdna4: 'RDNA 4', rdna3: 'RDNA 3', rdna2: 'RDNA 2', rdna1: 'RDNA 1', gcn: 'GCN', vega: 'Vega', 'arc-alchemist': 'Arc Alchemist', 'arc-battlemage': 'Arc Battlemage', uhd: 'UHD Graphics', xe: 'Xe Graphics' }

  // Driver settings the page offers, per scope. The values behind each choice live in lib/gpu/nvdrs.js (test/gpu-ui.test.js keeps the two equal).
  const GLOBAL_SETTINGS = ['shaderCache', 'powerMode', 'textureQuality']
  const GAME_SETTINGS = ['powerMode', 'frameCap', 'dlssModel']
  const CHOICES = {
    shaderCache: ['default', 'gb10', 'gb100', 'unlimited'],
    powerMode: ['default', 'optimal', 'adaptive', 'max'],
    textureQuality: ['default', 'highQuality', 'quality', 'performance', 'highPerformance'],
    frameCap: ['default', 'off'],
    dlssModel: ['default', 'latest'],
  }
  const CAP_MIN = 30, CAP_MAX = 1000

  const r1 = v => Math.round(v * 10) / 10
  const num = v => (v != null && Number.isFinite(Number(v)) ? Number(v) : null)
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

  /** MB -> "6.1 GB" / "640 MB" */
  const fmtMB = mb => (num(mb) == null ? '–' : mb >= 1024 ? r1(mb / 1024) + ' GB' : Math.round(mb) + ' MB')
  /** MHz -> "2.52" (GHz, 2 decimals) or "–" */
  const fmtGHz = mhz => (num(mhz) > 0 ? (mhz / 1000).toFixed(2) : '–')
  const pct = v => (num(v) == null ? '–' : Math.round(v) + '%')
  /** delta -> "+1.2" / "−50" / null */
  function signed(v, d = 0) { if (v == null) return null; const a = Math.abs(v), s = d ? a.toFixed(d) : String(Math.round(a)); return (v > 0 ? '+' : v < 0 ? '−' : '±') + s }

  /** The five live readings of one frame: [{ id, value (text or null), ceil, tone }]. An unknown value stays null, never 0. */
  function readings(frame, facts) {
    const r = L.rails(frame || {}, facts || {})
    const by = Object.fromEntries(r.map(x => [x.id, x]))
    const out = (id, value, ceil, tone) => ({ id, value, ceil: ceil || null, tone: tone || '' })
    const have = x => frame && num(x.value) != null
    return [
      out('load', have(by.load) ? Math.round(by.load.value) + ' %' : null),
      out('clock', have(by.clock) ? fmtGHz(by.clock.value) + ' GHz' : null, have(by.clock) && by.clock.max ? fmtGHz(by.clock.max) + ' GHz' : null),
      out('power', have(by.power) ? Math.round(by.power.value) + ' W' : null, have(by.power) && by.power.max ? Math.round(by.power.max) + ' W' : null),
      out('temp', have(by.temp) ? Math.round(by.temp.value) + ' °C' : null, have(by.temp) && by.temp.hot != null ? Math.round(by.temp.hot) + ' °C' : null, by.temp.tone),
      out('vram', have(by.vram) ? fmtMB(by.vram.value) : null, have(by.vram) && by.vram.max ? fmtMB(by.vram.max) : null, by.vram.tone),
    ]
  }

  /** values -> SVG polyline point strings in a w x h box; null breaks the line. The box always holds the last TRACE_LEN seconds. */
  function segments(values, w, h, lo, hi) {
    if (!values.some(v => v != null) || !(hi > lo)) return []
    const step = w / (TRACE_LEN - 1), off = w - (values.length - 1) * step
    const segs = []; let cur = []
    values.forEach((v, i) => {
      if (v == null) { if (cur.length) segs.push(cur.join(' ')); cur = []; return }
      cur.push(r1(off + i * step) + ',' + r1(h - 1 - clamp((v - lo) / (hi - lo), 0, 1) * (h - 2)))
    })
    if (cur.length) segs.push(cur.join(' '))
    return segs
  }

  /**
   * The last minute as the chart draws it. Clock against its ceiling where the driver says the clock, else load against 100 %.
   * -> { mode: 'clock'|'load'|'none', top, ceil, ceilY, line: [points], ribbon: [{ id, x, w }], now: { id, value }, share: { id, pct }|null }
   * ribbon = what limited each second (lib/gpu/limiter.js); share = the most common limit while the card was working.
   */
  function chartModel(frames, facts, w = 600, h = 120) {
    const list = (frames || []).filter(Boolean).slice(-TRACE_LEN)
    const rows = list.map(f => { const r = L.rails(f, facts || {}); return { load: num(r[0].value), clock: num(r[1].value), max: num(r[1].max), id: L.limiterOf(f, facts || {}).id } })
    const mode = rows.some(x => x.clock != null) ? 'clock' : rows.some(x => x.load != null) ? 'load' : 'none'
    const ceil = mode === 'clock' ? Math.max(1, ...rows.map(x => x.max || x.clock || 0)) : 100
    const top = ceil * 1.08
    const values = rows.map(x => (mode === 'clock' ? x.clock : x.load))
    const step = w / (TRACE_LEN - 1), off = w - (rows.length - 1) * step
    const ribbon = []
    rows.forEach((x, i) => {
      const at = clamp(off + i * step - step / 2, 0, w), end = clamp(off + i * step + step / 2, 0, w)
      const prev = ribbon[ribbon.length - 1]
      if (prev && prev.id === x.id) prev.w = r1(end - prev.x)
      else ribbon.push({ id: x.id, x: r1(at), w: r1(end - at) })
    })
    const busy = rows.filter(x => x.id !== 'idle' && x.id !== 'unknown')
    const count = {}
    for (const x of busy) count[x.id] = (count[x.id] || 0) + 1
    const lead = Object.entries(count).sort((a, b) => b[1] - a[1])[0]
    const last = rows[rows.length - 1] || null
    return {
      mode, top, ceil, ceilY: r1(h - 1 - clamp(ceil / top, 0, 1) * (h - 2)), line: mode === 'none' ? [] : segments(values, w, h, 0, top), ribbon,
      now: last ? { id: last.id, value: mode === 'clock' ? last.clock : last.load } : null,
      share: lead ? { id: lead[0], pct: Math.round(lead[1] / busy.length * 100) } : null,
    }
  }

  /**
   * Power finder points -> a small scatter: speed (as % of the default limit) against watts.
   * -> { dots: [{ x, y, watts, speed, isDefault, isPick }], xTicks: [watts], yLo, yHi } or null with fewer than two points.
   */
  function finderChart(result, w = 600, h = 140) {
    const pts = ((result && result.points) || []).filter(p => p.speed > 0 && p.watts > 0)
    if (pts.length < 2) return null
    const def = result.default || Math.max(...pts.map(p => p.watts))
    const refs = pts.filter(p => p.watts === def)
    const ref = (refs.length ? refs : pts).reduce((n, p) => n + p.speed, 0) / (refs.length ? refs.length : pts.length)
    const rel = pts.map(p => ({ watts: p.watts, speed: r1(p.speed / ref * 100) }))
    const lo = Math.min(...rel.map(p => p.watts)), hi = Math.max(...rel.map(p => p.watts))
    const yLo = Math.min(96, Math.floor(Math.min(...rel.map(p => p.speed)) - 2)), yHi = Math.max(102, Math.ceil(Math.max(...rel.map(p => p.speed)) + 1))
    const X = v => r1(12 + (hi > lo ? (v - lo) / (hi - lo) : 0.5) * (w - 24)), Y = v => r1(h - 10 - (v - yLo) / (yHi - yLo) * (h - 20))
    return {
      dots: rel.map(p => ({ x: X(p.watts), y: Y(p.speed), watts: p.watts, speed: p.speed, isDefault: p.watts === def, isPick: result.verdict === 'save' && p.watts === result.watts })),
      xTicks: [...new Set(rel.map(p => p.watts))].sort((a, b) => a - b).map(v => ({ watts: v, x: X(v) })), y100: Y(100), yLo, yHi,
    }
  }

  /**
   * The headline: the worst finding wins, then Windows reverting something, then open recommended switches, then clean.
   * Returns { kind, id|null, finding|null, tone: 'danger'|'warn'|'ok'|'idle'|'accent', vars }
   */
  function verdict(model, finds, paused) {
    const out = (kind, tone, vars, finding) => ({ kind, id: finding ? finding.id : null, finding: finding || null, tone, vars: vars || {} })
    if (!model) return out('unread', 'idle')
    const list = finds || []
    const bad = list.find(f => f.tone === 'bad')
    if (bad) return out('finding', 'danger', flat(bad.vars), bad)
    if (model.drifted && model.drifted.length) return out('drift', 'warn', { n: model.drifted.length })
    const warn = list.find(f => f.tone === 'warn')
    if (warn) return out('finding', 'warn', flat(warn.vars), warn)
    if (model.recommendedIds && model.recommendedIds.length) return out('open', 'accent', { n: model.recommendedIds.length })
    return out('clean', paused ? 'idle' : 'ok', { paused: !!paused })
  }
  function flat(v) {
    const o = {}
    for (const [k, x] of Object.entries(v || {})) if (x != null && typeof x !== 'object') o[k] = typeof x === 'number' ? r1(x) : x
    return o
  }

  /** What a finding's action button does, as { kind, label key, ... } for the page. */
  function actionOf(f) {
    const a = f && f.action
    if (!a) return null
    if (a.kind === 'bios') return { kind: 'tab', tab: 'bios', label: 'actBios' }
    if (a.kind === 'display') return { kind: 'view', view: 'monitors', label: 'actDisplay' }
    if (a.kind === 'switch') return { kind: 'switch', id: a.id, label: 'actReveal' }
    if (a.kind === 'reveal') return { kind: 'reveal', id: a.id, label: 'actReveal' }
    if (a.kind === 'windows') return { kind: 'windows', id: a.id, label: 'actWindows' }
    if (a.kind === 'url') return { kind: 'url', url: a.url, label: 'actDriver' }
    return null
  }

  /** Identity chips next to the card's name: [{ k, vars }] only for what is known. facts = snapshot.facts */
  function identity(facts) {
    const g = facts && facts.gpu
    if (!g) return []
    const out = []
    if (g.arch) out.push({ k: 'arch', vars: { arch: ARCH[g.arch] || g.arch } })
    if (g.vramGB) out.push({ k: 'vram', vars: { gb: g.vramGB } })
    if (g.driver) out.push({ k: 'driver', vars: { v: g.driver, days: g.driverDays == null ? '' : g.driverDays } })
    const s = facts.smi
    if (s && s.pcieGenMax) out.push({ k: 'pcie', vars: { gen: s.pcieGenMax, w: s.pcieWidthMax || '?' } })
    if (s && s.rebar != null) out.push({ k: s.rebar ? 'rebarOn' : 'rebarOff', vars: {} })
    return out
  }

  /** Frame-cap numbers worth offering: just under and at the monitor's rate, the common caps, and whatever is set now. */
  function capChoices(hz, current) {
    const list = [60, 120, 144]
    if (num(hz) >= CAP_MIN + 3) list.push(hz - 3, hz)
    if (num(current) >= CAP_MIN && current <= CAP_MAX) list.push(current)
    return [...CHOICES.frameCap, ...[...new Set(list.map(Number))].sort((a, b) => a - b)]
  }

  /** Before/after rows of the speed check -> one word. */
  function speedOutcome(rows) {
    if (!rows || !rows.length) return 'none'
    const up = rows.some(x => x.verdict === 'better'), down = rows.some(x => x.verdict === 'worse')
    return up && down ? 'mixed' : up ? 'better' : down ? 'worse' : 'same'
  }

  /** Monitors -> rows for the Monitors view. */
  function displayRows(displays) {
    return (displays || []).map(d => {
      const same = (d.modes || []).filter(m => m.w === d.cur.w && m.h === d.cur.h)
      const hzs = [...new Set(same.map(m => m.hz))].sort((a, b) => b - a)
      const best = hzs[0] || d.cur.hz
      return { device: d.device, monitor: d.monitor || '', primary: !!d.primary, w: d.cur.w, h: d.cur.h, hz: d.cur.hz, best, hzs,
        below: best - d.cur.hz >= 3, edid: d.edidMaxHz || null, linkLimited: !!(d.edidMaxHz && d.edidMaxHz - d.maxHzAtCur >= 20), index: Number((/DISPLAY(\d+)/.exec(d.device) || [])[1]) || 0 }
    })
  }

  /** Engine bars from one frame. */
  const engineRows = frame => ENGINES.map(id => ({ id, v: frame && frame.eng ? Math.round(frame.eng[id] || 0) : null }))
  /** Top programs: by GPU time, then by memory; names without .exe. */
  function procRows(frame, max = 6) {
    const list = ((frame && frame.procs) || []).slice().sort((a, b) => (b.util - a.util) || (b.mb - a.mb)).slice(0, max)
    return list.map(p => ({ pid: p.pid, name: String(p.name || '?').replace(/\.exe$/i, ''), util: Math.round(p.util), mb: p.mb }))
  }

  const api = { ...N, LANE_ICON, VIEWS, VIEW_ICON, STATE_GLYPH, CHECK_GROUPS, ENGINES, TRACE_LEN, GLOBAL_SETTINGS, GAME_SETTINGS, CHOICES, CAP_MIN, CAP_MAX,
    fmtMB, fmtGHz, pct, signed, readings, segments, chartModel, finderChart, verdict, actionOf, identity, capChoices, speedOutcome, displayRows, engineRows, procRows }
  root.JylliGpuPure = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
