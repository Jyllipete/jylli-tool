'use strict'
// Windows tab, pure helpers (no DOM): status looks, verdict, chips, switchboard columns, preview grouping, warnings. Unit-tested; page.js and views.js use them.
;(function (root) {
  // glyph = Font Awesome name, tone = ok | warn | info | idle (css maps tone -> token)
  const STATUS = {
    on:      { glyph: 'check',              tone: 'ok' },
    native:  { glyph: 'lock',               tone: 'ok' },
    partial: { glyph: 'circle-half-stroke', tone: 'warn' },
    off:     { glyph: 'circle',             tone: 'idle' },
    drifted: { glyph: 'rotate-left',        tone: 'warn' },
    restart: { glyph: 'rotate-right',       tone: 'info' },
    unknown: { glyph: 'circle-question',    tone: 'idle' },
    absent:  { glyph: 'minus',              tone: 'idle' },
  }
  const LANE_ICON = { gaming: 'gamepad', input: 'computer-mouse', quiet: 'volume-xmark', graphics: 'display', memory: 'memory', privacy: 'user-shield', expert: 'triangle-exclamation', retired: 'box-archive',
    ai: 'camera-retro', updates: 'arrows-rotate', 'qol-search': 'magnifying-glass', 'qol-quiet': 'bell-slash', 'qol-explorer': 'folder-open' }
  const CHIPS = ['all', 'rec', 'everyday', 'set', 'open', 'drifted', 'restart', 'risky']

  const statusLook = s => STATUS[s] || STATUS.unknown
  /** Is the switch shown as on? native = Windows already has it (shown on, but locked: Jylli did not set it, so Jylli does not undo it). */
  const isOn = it => it.status === 'on' || it.status === 'native' || it.status === 'restart' || (it.status === 'unknown' && it.remembered === 'applied')
  const isLocked = it => it.status === 'native'
  /** What flipping the switch does. */
  const flipAction = it => (isOn(it) ? 'restore' : 'apply')
  const isExpert = it => it.tier >= 3

  function chipMatch(it, chip) {
    switch (chip) {
      case 'rec': return !!it.rec
      case 'everyday': return !!it.everyday
      case 'set': return it.status === 'on' || it.status === 'native' || it.status === 'restart'
      case 'open': return it.status === 'off' || it.status === 'partial' || it.status === 'drifted'
      case 'drifted': return it.status === 'drifted'
      case 'restart': return it.status === 'restart' || (it.reboot && it.status !== 'native')
      case 'risky': return it.tier >= 2
      default: return true
    }
  }
  function chipCounts(items) { const o = {}; for (const c of CHIPS) o[c] = items.filter(i => chipMatch(i, c)).length; return o }
  function matches(it, q, text) { q = String(q || '').trim().toLowerCase(); return !q || (String(text || '') + ' ' + it.id).toLowerCase().includes(q) }

  /** Relative time of the live read: { k: 'now'|'min'|'hour'|'day', n } */
  function ago(ms, now) {
    if (!ms) return null
    const d = Math.max(0, (now || Date.now()) - ms), m = Math.round(d / 60000)
    if (m < 1) return { k: 'now', n: 0 }
    if (m < 60) return { k: 'min', n: m }
    if (m < 1440) return { k: 'hour', n: Math.round(m / 60) }
    return { k: 'day', n: Math.round(m / 1440) }
  }

  /** The one sentence at the top and its one action. Most urgent first. */
  function headline(model, stale) {
    const v = model.verdict
    if (!model.live) return { key: 'Unread', tone: 'idle', n: 0, action: 'rescan' }
    if (v.drifted) return { key: 'Drift', tone: 'warn', n: v.drifted, action: 'putback' }
    if (v.restart) return { key: 'Restart', tone: 'info', n: v.restart, action: 'reboot' }
    if (v.rec) return { key: 'Open', tone: stale ? 'idle' : 'accent', n: v.rec, action: 'recommended' }
    return { key: 'Clean', tone: stale ? 'idle' : 'ok', n: 0, action: null }
  }

  const SET = ['on', 'native', 'restart']
  const chosen = it => SET.includes(it.status) || (it.status === 'unknown' && it.remembered === 'applied')

  /** Rows of one lane: switches that write one value (same group) become one choice, placed where the first of them sits. */
  function entries(model, ids) {
    const byId = Object.fromEntries(model.items.map(i => [i.id, i]))
    const order = model.items.map(i => i.id)
    const seen = new Set(), out = []
    for (const id of ids) {
      const it = byId[id]
      if (!it) continue
      const members = it.group && !it.retired ? model.items.filter(i => i.group === it.group && !i.retired && i.status !== 'absent') : []
      if (members.length < 2) { out.push({ type: 'row', it }); continue }
      if (seen.has(it.group)) continue
      seen.add(it.group)
      members.sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id))
      // the strongest one Windows has wins (the list runs from mild to strong)
      const selected = members.slice().reverse().find(chosen) || null
      out.push({ type: 'choice', group: it.group, members, selected })
    }
    return out
  }

  /** Preview before a batch: items grouped by lane, with what the batch will cost. */
  function previewGroups(model, ids) {
    const set = new Set(ids), groups = []
    for (const l of model.lanes) {
      const list = l.ids.filter(id => set.has(id))
      if (list.length) groups.push({ lane: l.id, ids: list })
    }
    const items = model.items.filter(i => set.has(i.id))
    return { groups, n: items.length, restart: items.filter(i => i.reboot).length, restorePoint: items.some(i => i.tier >= 2) || items.length > 5, expert: items.filter(i => i.tier >= 3).map(i => i.id) }
  }

  /** Situation warnings for a row: facts = { laptop, ramGB } -> [{ key, vars }] */
  function warnsFor(it, facts) {
    const out = [], f = facts || {}
    for (const w of it.warn || []) {
      if (w.when === 'laptop' && f.laptop) out.push({ key: w.key, vars: {} })
      else if (w.when === 'ramBelow' && f.ramGB > 0 && f.ramGB < w.n) out.push({ key: w.key, vars: { n: f.ramGB } })
    }
    return out
  }

  /** Receipt wording numbers: what changed, what was read back, what needs attention. */
  function receiptNumbers(r) {
    const c = r.counts || {}
    return { ok: c.ok || 0, failed: c.failed || 0, verified: c.verified || 0, mismatch: c.mismatch || 0, restart: c.restart || 0, total: (r.items || []).length }
  }

  const api = { STATUS, LANE_ICON, CHIPS, statusLook, isOn, isLocked, flipAction, isExpert, chipMatch, chipCounts, matches, ago, headline, entries, previewGroups, warnsFor, receiptNumbers }
  root.JylliWindowsPure = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
