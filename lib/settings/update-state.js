// The one description of where an app update stands. main.js feeds it electron-updater's events and sends the result to the page; the page never guesses.
// Pure and UMD. docs/UPDATE_EVIDENCE.md.
;(function (root) {
  'use strict'

  const STATUSES = ['idle', 'checking', 'current', 'available', 'downloading', 'ready', 'error', 'unsupported']
  // Which step an 'error' came from: it decides what "Try again" does.
  const PHASES = ['check', 'download', 'install']

  const NOTE_LIMIT = { releases: 8, items: 40, text: 400, json: 60000 }

  const initial = o => Object.assign({
    status: 'idle', version: null, from: null, percent: 0, errorKind: null, phase: null, lastCheckAt: null,
    size: null, notes: null, transferred: 0, total: 0, rate: 0, samples: 0, eta: null, game: false,
  }, o || {})

  /** offline | missing (no release feed / file) | damaged (did not match its checksum) | disk | other */
  function errorKind(message) {
    const m = String(message || '')
    if (/ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK|ERR_CONNECTION|ERR_TIMED_OUT|ENOTFOUND|ETIMEDOUT|ECONNREFUSED|ECONNRESET|net::/i.test(m)) return 'offline'
    if (/checksum|sha512|sha2 /i.test(m)) return 'damaged'
    if (/ENOSPC|not enough space|disk full/i.test(m)) return 'disk'
    if (/404|latest\.yml|Cannot find|No published versions/i.test(m)) return 'missing'
    return 'other'
  }

  const version = e => (e && typeof e.version === 'string' ? e.version.slice(0, 40) : null)
  const count = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : 0)

  /** Release notes travel inside latest.yml, so they are untrusted: known shape, plain strings, bounded. null when unusable. */
  function notes(raw) {
    let list = raw
    if (typeof list === 'string') {
      if (list.length > NOTE_LIMIT.json) return null
      try { list = JSON.parse(list) } catch { return null }
    }
    if (!Array.isArray(list)) return null
    const lines = a => (Array.isArray(a) ? a.filter(t => typeof t === 'string' && t.trim()).slice(0, NOTE_LIMIT.items).map(t => t.trim().slice(0, NOTE_LIMIT.text)) : [])
    const out = []
    for (const r of list.slice(0, NOTE_LIMIT.releases)) {
      if (!r || typeof r.version !== 'string' || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(r.version)) continue
      const items = lines(r.items)
      if (items.length) out.push({ version: r.version, date: typeof r.date === 'string' ? r.date.slice(0, 30) : '', items, items_fi: lines(r.items_fi) })
    }
    return out.length ? out : null
  }

  const resetTransfer = { percent: 0, transferred: 0, total: 0, rate: 0, samples: 0, eta: null }

  /** Speed smoothed over the last events; the time left is shown only once it has settled. */
  function progress(s, ev) {
    const p = Number(ev.percent)
    const transferred = count(ev.transferred) || s.transferred
    const total = count(ev.total) || s.total
    const speed = count(ev.bytesPerSecond)
    const rate = speed ? (s.rate ? Math.round(s.rate * 0.7 + speed * 0.3) : speed) : s.rate
    const samples = speed ? s.samples + 1 : s.samples
    const eta = samples >= 3 && rate && total > transferred ? Math.max(1, Math.ceil((total - transferred) / rate)) : null
    return Object.assign({}, s, { percent: Number.isFinite(p) ? Math.max(0, Math.min(100, Math.round(p))) : s.percent, transferred, total, rate, samples, eta })
  }

  /** A download or install that failed keeps its version on screen until it is retried. */
  const stuck = s => s.status === 'error' && (s.phase === 'download' || s.phase === 'install')

  /** ev: { type: check|available|not-available|download|progress|downloaded|cancelled|install-failed|error|game, version?, percent?, message?, at?, size?, notes?, on? } */
  function reduce(state, ev) {
    const s = state || initial()
    if (s.status === 'unsupported' || !ev) return s
    if (ev.type === 'game') return s.game === !!ev.on ? s : Object.assign({}, s, { game: !!ev.on })
    const at = ev.at || s.lastCheckAt
    const seen = () => Object.assign({}, s, { lastCheckAt: at })
    // A downloaded update stays ready whatever happens later: it installs when the app quits.
    if (s.status === 'ready' && ev.type !== 'downloaded') return ev.type === 'not-available' || ev.type === 'available' ? seen() : s
    if (s.status === 'downloading' && (ev.type === 'check' || ev.type === 'not-available' || ev.type === 'available')) return seen()
    switch (ev.type) {
      // A check while something is already on offer must not make the offer disappear.
      case 'check': return s.status === 'available' || stuck(s) ? s : Object.assign({}, s, { status: 'checking', errorKind: null, phase: null })
      case 'available': {
        const v = version(ev)
        const found = { size: count(ev.size) || null, notes: notes(ev.notes) }
        if (stuck(s) && s.version === v) return Object.assign({}, s, { size: found.size || s.size, notes: found.notes || s.notes, lastCheckAt: at })
        return Object.assign({}, s, resetTransfer, found, { status: 'available', version: v, errorKind: null, phase: null, lastCheckAt: at })
      }
      case 'not-available': return Object.assign({}, s, resetTransfer, { status: 'current', version: null, size: null, notes: null, errorKind: null, phase: null, lastCheckAt: at })
      case 'download': return Object.assign({}, s, resetTransfer, { status: 'downloading', errorKind: null, phase: null })
      // only while downloading: a late event after a cancel must not bring the download back
      case 'progress': return s.status === 'downloading' ? progress(s, ev) : s
      case 'downloaded': return Object.assign({}, s, { status: 'ready', version: version(ev) || s.version, percent: 100, eta: null, errorKind: null, phase: null })
      case 'cancelled': return s.status === 'downloading' ? Object.assign({}, s, resetTransfer, { status: 'available' }) : s
      case 'install-failed': return Object.assign({}, s, resetTransfer, { status: 'error', phase: 'install', version: version(ev), errorKind: 'other' })
      case 'error': {
        if (s.status === 'available') return s   // a later check failed: the known update is still there
        const kind = errorKind(ev.message)
        if (s.status === 'downloading') return Object.assign({}, s, resetTransfer, { status: 'error', phase: 'download', errorKind: kind })
        if (stuck(s)) return s
        return Object.assign({}, s, resetTransfer, { status: 'error', phase: 'check', errorKind: kind })
      }
      default: return s
    }
  }

  const api = { STATUSES, PHASES, NOTE_LIMIT, initial, errorKind, notes, reduce }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.JylliUpdateState = api
})(typeof window !== 'undefined' ? window : globalThis)
