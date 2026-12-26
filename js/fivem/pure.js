'use strict'
// Pure helpers of the FiveM tab (no DOM); the views in js/fivem/ read them from JylliFivem.pure, node tests require this file.
;(function (root) {
  const TONE = { measuring: 'idle', clean: 'ok', 'no-replies': 'danger', unreachable: 'danger', 'loss-home': 'danger', 'loss-isp': 'danger', 'loss-transit': 'danger', 'loss-server': 'danger',
    'jitter-home': 'warn', 'jitter-path': 'warn', spikes: 'warn', far: 'warn' }
  const VIEWS = ['overview', 'performance', 'graphics', 'fov', 'connection', 'mods', 'repair']
  const HOME_VERDICTS = ['loss-home', 'jitter-home']   // the cause is on the player's side of the route: the Network tab can help
  const FRESH_MS = 10 * 60000, FRESH_ROUNDS = 60      // coming back to the tab shows a result this recent instead of measuring again

  // ── pure ──
  const toneOf = id => TONE[id] || 'idle'
  // Numbers follow the app language (1,2 ms in Finnish). No setting, as in node tests, means English.
const fmt = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString(typeof root.settings !== 'undefined' && root.settings && root.settings.language === 'fi' ? 'fi-FI' : 'en-US', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false }) : null)
  /** "12 / 64" players, or null when the server did not report them. */
  const players = (n, max) => (n == null ? null : max ? `${n} / ${max}` : String(n))
  function age(ms) { const m = Math.max(0, Math.round(ms / 60000)); return m < 1 ? { k: 'now', n: 0 } : m < 60 ? { k: 'min', n: m } : m < 2880 ? { k: 'hour', n: Math.round(m / 60) } : { k: 'day', n: Math.round(m / 1440) } }
  /** Numbers for the stat row from an analysis (null = not measured, shown as a dash). */
  function statRow(a, mtu) {
    const e = a && a.end, t = a && a.tcp && a.tcp.got ? a.tcp : null
    const ref = e && e.got ? e : t
    return { icmp: e && e.got ? fmt(e.avg, 1) : null, tcp: t ? fmt(t.avg, 1) : null, jitter: ref ? fmt(ref.jitter, 1) : null, loss: ref && ref.lossPct != null ? fmt(ref.lossPct, 1) : null, hops: a ? a.hops.length : 0, mtu: mtu || null }
  }

  /** The values a verdict lead (vd_<id>) may use, from the evidence the verdict carries. */
  function verdictVars(ev, T) {
    const e = ev || {}
    return { ip: e.ip || '', ttl: e.ttl != null ? e.ttl : '', loss: fmt(e.loss, 1) || '', endLoss: fmt(e.endLoss, 1) || '', jitter: fmt(e.jitter, 1) || '', avg: fmt(e.avg, 0) || '', p95: fmt(e.p95, 0) || '', via: e.via ? T('via_' + e.via) : '', n: e.rounds != null ? e.rounds : '', need: e.need != null ? e.need : '' }
  }
  /** Plain text of a finished trace, to send to an ISP or server staff. Measured numbers only; a dash where nothing was measured.
   *  r: { server: { name, host, port }, ip, analysis, mtu, when } */
  function reportText(r, T) {
    const a = r.analysis, v = a.verdict, row = statRow(a, r.mtu)
    const n = x => (x == null ? '-' : x)
    const hops = a.hops.map(h => [h.ttl, h.ip || T('hiddenHop'), T('seg_' + h.seg), n(h.hidden ? null : fmt(h.stats.avg, 1)), n(h.hidden ? null : fmt(h.stats.jitter, 1)), n(h.hidden ? null : fmt(h.stats.lossPct, 1))].join('\t'))
    return [
      T('rep_title'),
      T('rep_server', { name: r.server.name || r.server.host, addr: r.server.host + ':' + r.server.port, ip: r.ip || '-' }),
      T('rep_when', { when: r.when, n: a.rounds }),
      T('rep_verdict', { v: T('v_' + v.id) }),
      T('vd_' + v.id, verdictVars(v.ev, T)),
      '',
      T('rep_numbers', { icmp: n(row.icmp), tcp: n(row.tcp), jitter: n(row.jitter), loss: n(row.loss), mtu: n(row.mtu) }),
      '',
      ['#', T('th_addr'), T('th_seg'), T('th_avg'), T('th_jitter'), T('th_loss')].join('\t'),
      ...hops,
      '',
      T('hopNote'),
    ].join('\n')
  }

  /** Polyline path over `vals` (null breaks the line), scaled into w x h between lo and hi. */
  function pathOf(vals, w, h, lo, hi) {
    const n = vals.length
    if (n < 2) return ''
    const span = hi - lo || 1
    let d = '', pen = false
    for (let i = 0; i < n; i++) {
      const v = vals[i]
      if (v == null || !Number.isFinite(v)) { pen = false; continue }
      const x = (i / (n - 1)) * w, y = h - ((Math.min(hi, Math.max(lo, v)) - lo) / span) * h
      d += (pen ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1)
      pen = true
    }
    return d
  }
  const secs = s => { const m = Math.floor(s / 60), r = Math.round(s % 60); return m + ':' + String(r).padStart(2, '0') }
  const CAUSE_TONE = { thermal: 'danger', 'vram-full': 'danger', 'ram-pressure': 'warn', 'gpu-bound': 'warn', 'cpu-bound': 'warn', 'clock-drop': 'warn', unknown: 'idle' }
  /** hitch list -> { cause: count } by primary cause. */
  const causeCounts = hs => hs.reduce((o, h) => { o[h.primary] = (o[h.primary] || 0) + 1; return o }, {})
  /** pending changes merged over the file's values. */
  const merged = (values, pending) => ({ ...values, ...pending })
  const GFX_STEP_LABEL = /^[a-z]/i
  const APPLY_ERRORS = ['admin-required', 'not-installed', 'reg-failed', 'ps-failed', 'no-exe', 'bad-path', 'defender-refused', 'owned-elsewhere', 'not-verified', 'unknown', 'failed']
  /** Copy key for an apply error; anything unexpected reads as "try again", never as a raw code. */
  const applyErrorKey = code => 'aerr_' + (APPLY_ERRORS.includes(code) ? code : 'x')
  const undoErrorKey = code => (code === 'nothing' ? 'uerr_nothing' : code === 'admin-required' ? 'aerr_admin-required' : code === 'game-running' ? 'werr_game-running' : 'uerr_x')
  /** What a client change row may claim and offer. t: a tweak row from the service; o: { admin, undoable: { id: true } }.
   *  state: blocked (no game executable known yet) | applied (by this tab) | outside (set, but not by this tab) | partial | off | unknown */
  function tweakView(t, o) {
    const mine = !!(o && o.undoable && o.undoable[t.id])
    const c = t.coverage
    const state = t.blocked ? 'blocked' : t.applied === true ? (mine ? 'applied' : 'outside') : t.applied !== false ? 'unknown' : c && c.set > 0 && c.set < c.of ? 'partial' : 'off'
    return { state, canApply: state === 'off' || state === 'partial', canUndo: mine, needsAdmin: !!t.admin && !(o && o.admin) }
  }
  /** "+4.2%" / "-3%" / "0%" in the given number format. */
  const signedPct = (v, num) => (v > 0 ? '+' : '') + (num ? num(v) : String(v)) + '%'

  /** "12 s", "1 min 18 s", "1 h 4 min": the same words in English and Finnish. */
  function dur(ms) {
    const s = Math.max(0, Math.round(ms / 1000))
    if (s < 60) return s + ' s'
    if (s < 3600) return Math.floor(s / 60) + ' min' + (s % 60 ? ' ' + (s % 60) + ' s' : '')
    return Math.floor(s / 3600) + ' h ' + Math.floor((s % 3600) / 60) + ' min'
  }

  const api = { TONE, VIEWS, HOME_VERDICTS, FRESH_MS, FRESH_ROUNDS, toneOf, fmt, players, age, statRow, verdictVars, reportText,
    pathOf, secs, dur, CAUSE_TONE, causeCounts, merged, tweakView, applyErrorKey, undoErrorKey, signedPct }
  const ns = root.JylliFivem = root.JylliFivem || { views: {} }
  ns.pure = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
