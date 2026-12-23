'use strict'
// BIOS tab, pure helpers (no DOM): view ids, state looks, which text a row shows, the headline, the checklist text and small formats.
;(function (root) {
  const VIEWS = ['overview', 'visit', 'settings', 'memory', 'history']
  const VIEW_ICON = { overview: 'gauge-high', visit: 'list-check', settings: 'sliders', memory: 'memory', history: 'clock-rotate-left' }
  const PREMIUM_VIEWS = ['visit', 'settings', 'memory']
  const GROUPS = ['memory', 'performance', 'security', 'start']
  const LOOK = { good: ['ok', 'check'], do: ['warn', 'arrow-up'], check: ['warn', 'triangle-exclamation'], info: ['idle', 'circle-info'], unknown: ['idle', 'circle-question'] }

  /** The text key for a row's value or step: the variant when there is one, else the state. `has` says which keys exist. */
  function rowKey(prefix, row, has) {
    const tries = [row.variant && `${prefix}_${row.id}_${row.variant}`, `${prefix}_${row.id}_${row.state}`, `${prefix}_${row.id}`]
    return tries.find(k => k && has(k)) || null
  }

  /** What the top of the tab says, most urgent first. */
  function headline(m) {
    if (!m) return { id: 'scan', tone: 'idle' }
    if (!m.ok) return { id: 'fail', tone: 'danger' }
    if (m.isVM) return { id: 'vm', tone: 'idle' }
    const v = m.visit
    if (v && v.stage === 'back' && v.results) return { id: 'back_' + v.results.verdict, tone: v.results.verdict === 'all' ? 'ok' : 'warn', lead: 'back', action: 'openVisit' }
    if (m.lost && m.lost.length) return { id: 'lost', tone: 'warn', n: m.lost.length, ids: m.lost.map(l => l.id), from: m.biosChangedFrom, action: 'lost' }
    if (v && v.stage === 'waiting') return { id: 'waiting', tone: 'idle', action: 'openVisit' }
    if (v && v.stage === 'ready') return { id: 'ready', tone: 'idle', n: v.items.length, action: 'openVisit' }
    const todo = m.rows.filter(r => r.state === 'do')
    const checks = m.rows.filter(r => r.state === 'check')
    if (todo.length) return { id: 'do', tone: 'warn', n: todo.length, ids: todo.map(r => r.id), action: 'plan' }
    if (checks.length) return { id: 'check', tone: 'warn', n: checks.length, ids: checks.map(r => r.id), action: checks.some(r => r.visit) ? 'plan' : null }
    const unknown = m.rows.filter(r => r.state === 'unknown').length
    return { id: 'good', tone: 'ok', lead: unknown ? 'goodUnknown' : 'good', n: unknown }
  }

  /** How old a BIOS date is, as { k, n } for the language file. */
  function age(days) {
    if (days == null || days < 0) return null
    if (days < 61) return { k: 'fwAge', n: days }
    if (days < 730) return { k: 'fwAgeMonths', n: Math.round(days / 30.4) }
    return { k: 'fwAgeYears', n: Math.floor(days / 365) }
  }

  const seconds = ms => (ms > 0 ? Math.round(ms / 100) / 10 : null)
  const gb = mb => Math.round(mb / 1024 * 10) / 10

  /** Bars for start times, newest last. Heights 0..1 of the longest. */
  function trend(boots, max = 10) {
    const list = (boots || []).slice(0, max).reverse()
    const top = Math.max(1, ...list.map(b => b.postMs))
    return list.map(b => ({ boot: b.boot, s: seconds(b.postMs), h: b.postMs / top }))
  }

  /** The list as plain text: what a phone photo or a saved file needs, and nothing else. */
  function checklist({ title, board, bios, keys, items }) {
    const out = [title, [board, bios].filter(Boolean).join(' · '), '']
    items.forEach((i, n) => {
      out.push(`${n + 1}. ${i.name}`)
      for (const line of i.lines) out.push('   ' + line)
      out.push('')
    })
    if (keys.length) out.push(...keys)
    return out.join('\n').trim() + '\n'
  }

  /** Which of the five visit steps is current: 0 choose, 1 measure, 2 take, 3 restart, 4 check. */
  function visitStep(visit) {
    if (!visit) return 0
    if (visit.stage === 'back') return 4
    if (visit.stage === 'waiting') return 3
    return visit.speedBefore ? 2 : 1
  }

  /** Speed comparison rows (lib/cpumem/speedtest.compare) -> { id, dir: 'better'|'worse'|'same', pct } */
  function speedRows(list) {
    // rows of lib/auto-opti/bench.compare: change is positive when better, "same" when inside the noise
    return (list || []).map(r => ({ id: r.key, dir: r.verdict, pct: Math.abs(Math.round(r.change)), before: r.before, after: r.after }))
  }

  const api = { VIEWS, VIEW_ICON, PREMIUM_VIEWS, GROUPS, LOOK, rowKey, headline, age, seconds, gb, trend, checklist, visitStep, speedRows }
  root.JylliBiosPure = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
