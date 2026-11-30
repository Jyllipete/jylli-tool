'use strict'
// Processes tab: pure UI rules (verdict, action outcomes, banners). No DOM, unit-tested (test/processes-ui.test.js).
;(function (root) {
  const VIEWS = ['programs', 'all']
  const VIEW_ICON = { programs: 'table-cells-large', all: 'list' }
  const ROW_LIMIT = 60
  const REFRESH = { normal: 5000, game: 10000 }
  // The verdict looks at these, in this order.
  const LIMITS = { cpuBusy: 80, ramFull: 85 }

  /** -> { tone, key, vars } for the stage. `groups` are program rows (lib/processes/model.group), label(row) names them. */
  function verdict(snap, groups, label) {
    const frozen = (groups || []).filter(g => g.frozen === 'jylli')
    if (frozen.length) return { tone: 'accent', key: 'frozen', vars: { n: frozen.length, name: label(frozen[0]) } }
    const top = k => [...(groups || [])].sort((a, b) => (b[k] || 0) - (a[k] || 0))[0]
    if (snap.cpu != null && snap.cpu >= LIMITS.cpuBusy) {
      const g = top('cpu')
      return g ? { tone: 'warn', key: 'cpu', vars: { name: label(g), pct: Math.round(g.cpu || 0) } } : { tone: 'warn', key: 'cpu', vars: { name: '', pct: Math.round(snap.cpu) } }
    }
    if (snap.totalMB && snap.usedMB != null && snap.usedMB / snap.totalMB * 100 >= LIMITS.ramFull) {
      const g = top('ram')
      return { tone: 'warn', key: 'ram', vars: { name: g ? label(g) : '', mb: g ? g.ram : 0, pct: Math.round(snap.usedMB / snap.totalMB * 100) } }
    }
    return { tone: 'ok', key: 'calm', vars: {} }
  }

  const DONE = { kill: ['killed', 'gone'], freeze: ['frozen'], thaw: ['thawed', 'gone', 'mismatch'] }
  const WHY = ['protected', 'denied', 'gone', 'mismatch', 'left', 'failed', 'invalid']

  /** What to tell the user after an action. -> { tone: 'ok'|'warn'|'err'|'info', key, sub, vars, premium } */
  function outcome(kind, res, name) {
    const vars = { name: name || '', n: 0, total: 0 }
    if (!res) return { tone: 'err', key: 'fail_' + kind, sub: 'why_failed', vars }
    if (res.reason === 'premium_required') return { tone: 'info', key: 'premiumT', sub: 'premiumS', vars, premium: true }
    if (res.reason === 'state-write-failed') return { tone: 'err', key: 'fail_' + kind, sub: 'why_noSave', vars }
    vars.n = res.done || 0; vars.total = res.total || 0
    if (kind === 'thaw' && !vars.total) return { tone: 'info', key: 'nothingFrozen', sub: '', vars }
    const bad = (res.results || []).find(r => !DONE[kind].includes(r.status))
    const why = 'why_' + (WHY.includes(bad ? bad.status : res.reason) ? (bad ? bad.status : res.reason) : 'failed')
    if (vars.total && vars.n === vars.total) return { tone: 'ok', key: 'ok_' + kind, sub: 'okS_' + kind, vars }
    if (vars.n > 0) return { tone: 'warn', key: 'part_' + kind, sub: why, vars }
    return { tone: 'err', key: 'fail_' + kind, sub: why, vars }
  }

  /** Notices above the table, most important first. */
  function banners(snap, stale) {
    const out = []
    if (stale) out.push({ id: 'stale', tone: 'warn', icon: 'plug-circle-exclamation' })
    if (!snap) return out
    if (snap.frozen > 0) out.push({ id: 'frozen', tone: 'info', icon: 'snowflake', n: snap.frozen })
    if (!snap.admin) out.push({ id: 'admin', tone: 'warn', icon: 'user-shield' })
    if (!snap.cpuOk) out.push({ id: 'cpu', tone: 'warn', icon: 'gauge-high' })
    return out
  }

  /** 'ascending' | 'descending' | 'none' for a column header. */
  const ariaSort = (sort, key) => (sort.key !== key ? 'none' : sort.dir === 1 ? 'ascending' : 'descending')
  /** Clicking the active column flips it; a new column starts with names A to Z and numbers high to low. */
  const nextSort = (sort, key) => (sort.key === key ? { key, dir: -sort.dir } : { key, dir: key === 'name' ? 1 : -1 })

  /** Keeps the shown order while the user points at or tabs through the list: known ids stay put, new ones go to the end. */
  function holdOrder(prevIds, nextIds) {
    const next = new Set(nextIds), prev = new Set(prevIds)
    return [...prevIds.filter(i => next.has(i)), ...nextIds.filter(i => !prev.has(i))]
  }

  const api = { VIEWS, VIEW_ICON, ROW_LIMIT, REFRESH, LIMITS, verdict, outcome, banners, ariaSort, nextSort, holdOrder }
  root.JylliProcessesPure = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
