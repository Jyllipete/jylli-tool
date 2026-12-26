'use strict'
// Competitive Mode: the parts of the page that need no DOM (which changes exist and how sure we are of each, what the status line
// says, game search, custom core presets, what a finished session showed). Unit-tested (test/compete-ui.test.js). Copy: LANG group
// `compete`.
;(function (root) {
  const STORES = { steam: 'Steam', epic: 'Epic Games', xbox: 'Xbox', cfx: 'Cfx.re', custom: 'Custom' }
  // id, kind, premium. `kind`: level | select | check. Order = order on screen.
  const GROUPS = [
    { id: 'graphics', icon: 'display', rows: [{ id: 'graphics', kind: 'level', premium: true }] },
    { id: 'smooth', icon: 'wave-square', rows: [{ id: 'guard', kind: 'check', premium: true }, { id: 'proof', kind: 'check', premium: true }, { id: 'shield', kind: 'check', premium: true }, { id: 'services', kind: 'check', premium: true }] },
    { id: 'game', icon: 'gamepad', rows: [{ id: 'priority', kind: 'select' }, { id: 'eco', kind: 'check' }, { id: 'cores', kind: 'select', premium: true }] },
    { id: 'pc', icon: 'bolt', rows: [{ id: 'power', kind: 'check' }, { id: 'standby', kind: 'check' }, { id: 'tray', kind: 'check' }] },
  ]
  const DEFAULTS = { graphics: 'look', priority: 'above', eco: true, power: true, standby: false, cores: 'all', customCpus: [], shield: false, services: false, guard: true, proof: true, tray: false }
  const LEVELS = ['off', 'look', 'balanced', 'max']
  // How sure we are that a change helps. 'known': Windows or the game documents the cost it removes. Everything else is unmeasured
  // until the test on this PC says otherwise.
  const KNOWN = new Set(['graphics', 'guard', 'eco'])
  const HOUSEKEEPING = new Set(['tray', 'proof'])          // not changes to the game, so they carry no tag

  const normalize = o => Object.assign({}, DEFAULTS, o || {})

  /** Games matching the typed text (all words, any order, punctuation ignored). */
  function filterGames(games, q) {
    const words = String(q || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
    if (!words.length) return games.slice()
    return games.filter(g => { const n = String(g.name).toLowerCase().replace(/[^a-z0-9]+/g, ' '); return words.every(w => n.includes(w)) })
  }

  /** Select options for the core plan row: only plans valid on this PC, then Custom when there are enough CPUs. */
  function coreChoices(cores, current) {
    const kinds = cores && Array.isArray(cores.kinds) ? cores.kinds : []
    // "Skip core 0" has no measured gain and pins the game off a core: offered only to someone who already chose it
    const out = ['all', ...['pcores', 'vcache', 'skip0'].filter(k => kinds.includes(k) && (k !== 'skip0' || current === 'skip0'))]
    if (cores && cores.logical >= 8 && cores.logical <= 64) out.push('custom')
    return out
  }

  /** Custom-grid presets: which CPUs a button selects. cpus = [{ n, smt }]. */
  function presetCpus(kind, cpus) {
    const list = cpus || []
    if (kind === 'all') return list.map(c => c.n)
    if (kind === 'none') return []
    if (kind === 'smtOff') return list.filter(c => !c.smt).map(c => c.n)
    if (kind === 'smtOn') return list.map(c => c.n)
    return []
  }

  const counted = s => (s.steps || []).filter(x => x.state === 'apply' && x.ok && x.id !== 'tray' && x.id !== 'guard').length

  /** What the status line says: { key, vars }. s = session view from the service, games = list length, ended = last receipt. */
  function statusFor(s, games, ended) {
    s = s || { state: 'idle' }
    if (s.state === 'waiting') return { key: s.attached ? 'joining' : 'waiting', vars: { name: s.name || '' } }
    if (s.state === 'ending') return { key: 'ending', vars: {} }
    if (s.state === 'running') {
      if (s.armed === false) return { key: 'arming', vars: { name: s.name || '' } }
      const n = counted(s)
      return n ? { key: 'running', vars: { name: s.name || '', n } } : { key: 'runningNone', vars: { name: s.name || '' } }
    }
    if (ended) {
      if (ended.why === 'no-game-found') return { key: 'endedNone', vars: { name: ended.name || '' } }
      if (ended.graphics && ended.graphics.state === 'pending') return { key: 'endedPending', vars: { name: ended.name || '' } }
      return ended.why === 'stopped' ? { key: 'endedStop', vars: { reverted: ended.reverted } } : { key: 'endedGame', vars: { applied: ended.applied, reverted: ended.reverted } }
    }
    if (!games) return { key: 'noneFound', vars: {} }
    return games === 1 ? { key: 'foundOne', vars: {} } : { key: 'found', vars: { n: games } }
  }

  /** Per-row state while planning or playing. -> { kind: 'ok'|'will'|'testing'|'skip'|'lock', reason?, detail? } | null */
  function badgeFor(rowId, steps) {
    const r = (steps || []).find(x => x.id === rowId)
    if (!r) return null
    if (r.state === 'locked') return { kind: 'lock' }
    if (r.state === 'skipped') return { kind: 'skip', reason: r.reason }
    if (r.state === 'testing') return { kind: 'testing' }
    if (r.ok === undefined) return { kind: 'will', detail: r.detail }
    return r.ok ? { kind: 'ok', detail: r.detail } : null
  }

  /** How sure: 'measured' (kept by the test on this PC) | 'testing' | 'known' | 'unmeasured' | null. */
  function tagFor(rowId, step) {
    if (HOUSEKEEPING.has(rowId)) return null
    if (step && step.measured) return 'measured'
    if (step && step.state === 'testing') return 'testing'
    if (step && step.state === 'skipped' && step.reason === 'no-gain') return 'measured'
    return KNOWN.has(rowId) ? 'known' : 'unmeasured'
  }

  /** The options the engine receives: customCpus only matter with cores === 'custom'. */
  function requestOpts(o) {
    const x = normalize(o)
    return { graphics: LEVELS.includes(x.graphics) ? x.graphics : 'look', priority: x.priority, eco: !!x.eco, power: !!x.power, standby: !!x.standby, cores: x.cores,
      customCpus: x.cores === 'custom' ? x.customCpus.slice() : [], shield: !!x.shield, services: !!x.services, guard: !!x.guard, proof: !!x.proof, tray: !!x.tray }
  }

  /** true when the options are exactly Jylli's own pick. */
  const isPick = o => { const a = requestOpts(o), b = requestOpts({}); return Object.keys(b).every(k => JSON.stringify(a[k]) === JSON.stringify(b[k])) }

  const num = v => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)

  /** A finished session's headline numbers against the usual ones. -> [{ key, now, usual, beats, of, better }] (only what was measured) */
  function resultRows(summary) {
    if (!summary) return []
    const metrics = (summary.compare && summary.compare.metrics) || {}
    return [['avg', 'avgFps', 'up'], ['low1', 'low1Fps', 'up'], ['display', 'displayMs', 'down']].map(([key, field, better]) => {
      const now = num(summary[field]), m = metrics[key]
      if (now == null) return null
      return { key, now: Math.round(now * (key === 'display' ? 10 : 1)) / (key === 'display' ? 10 : 1), usual: m ? m.usual : null, beats: m ? m.beats : null, of: m ? m.of : null, better }
    }).filter(Boolean)
  }

  const api = { STORES, GROUPS, DEFAULTS, LEVELS, normalize, filterGames, coreChoices, presetCpus, statusFor, badgeFor, tagFor, requestOpts, isPick, resultRows, counted }
  root.JylliCompetePure = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
