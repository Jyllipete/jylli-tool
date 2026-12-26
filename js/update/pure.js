// Update card: formatting and decisions with no DOM and no IPC (tested in test/update.test.js). docs/UPDATE_EVIDENCE.md.
;(function (root) {
  'use strict'

  const RELEASES_URL = 'https://github.com/Jyllipete/jylli-tool/releases/latest'
  const num = v => String(v || '').split('.').map(n => parseInt(n, 10) || 0)
  function compare(a, b) {
    const x = num(a), y = num(b)
    for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1
    return 0
  }

  const KINDS = { new: 'new', uusi: 'new', uutta: 'new', improved: 'improved', parannus: 'improved', update: 'improved', päivitys: 'improved', fix: 'fix', korjaus: 'fix', security: 'security', tietoturva: 'security' }
  const RANK = { security: 0, new: 1, improved: 2, '': 2, fix: 3 }
  /** "Fix — text" -> { kind: 'fix', text: 'text' } */
  function item(raw) {
    const m = /^([^\s—–-]+)(?:\s+fix)?\s*[—–]\s*([\s\S]+)$/i.exec(String(raw))
    const kind = m && KINDS[m[1].toLowerCase()]
    return kind ? { kind, text: m[2] } : { kind: '', text: String(raw) }
  }

  /** Every change between the installed version and the offered one, most important first. */
  function changes(notes, from, to, lang) {
    const releases = (notes || []).filter(r => (!from || compare(r.version, from) > 0) && (!to || compare(r.version, to) <= 0))
      .sort((a, b) => compare(b.version, a.version))
    const all = []
    for (const r of releases) for (const t of (lang === 'fi' && r.items_fi && r.items_fi.length ? r.items_fi : r.items)) all.push(item(t))
    return all.map((c, i) => [c, i]).sort((a, b) => RANK[a[0].kind] - RANK[b[0].kind] || a[1] - b[1]).map(x => x[0])
  }

  const mb = bytes => { const v = (Number(bytes) || 0) / 1048576; return v < 10 ? (Math.round(v * 10) / 10).toFixed(1) : String(Math.round(v)) }
  /** { key, n } for the left_* strings, or null when unknown. */
  function left(eta) {
    if (!eta) return null
    return eta < 60 ? { key: 'leftS', n: eta } : { key: 'leftMin', n: Math.ceil(eta / 60) }
  }

  /** What the card and the title bar button show, or null when there is nothing to offer. */
  function view(s) {
    if (!s || !s.version) return null
    if (s.status === 'available') return 'available'
    if (s.status === 'downloading') return 'downloading'
    if (s.status === 'ready') return s.game ? 'waiting' : 'ready'
    if (s.status === 'error' && s.phase === 'download') return 'failed'
    if (s.status === 'error' && s.phase === 'install') return 'notInstalled'
    return null
  }

  /** Should the card open by itself for this view? A docked version stays docked; with automatic downloads only "ready" speaks up. */
  function opensItself(v, version, docked, auto) {
    if (!v || docked === version) return false
    if (auto) return v === 'ready' || v === 'notInstalled'
    return v === 'available' || v === 'ready' || v === 'notInstalled'
  }

  const api = { RELEASES_URL, compare, item, changes, mb, left, view, opensItself }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.JylliUpdatePure = api
})(typeof window !== 'undefined' ? window : globalThis)
