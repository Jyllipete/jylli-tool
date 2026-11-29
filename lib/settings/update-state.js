// The one description of where an app update stands. main.js feeds it electron-updater's events and sends the result to the page; the page never guesses.
// Pure and UMD.
;(function (root) {
  'use strict'

  const STATUSES = ['idle', 'checking', 'current', 'available', 'downloading', 'ready', 'error', 'unsupported']

  const initial = o => Object.assign({ status: 'idle', version: null, percent: 0, errorKind: null, lastCheckAt: null }, o || {})

  /** offline | missing (no release feed / file) | other */
  function errorKind(message) {
    const m = String(message || '')
    if (/ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK|ERR_CONNECTION|ERR_TIMED_OUT|ENOTFOUND|ETIMEDOUT|ECONNREFUSED|ECONNRESET|net::/i.test(m)) return 'offline'
    if (/404|latest\.yml|Cannot find|No published versions/i.test(m)) return 'missing'
    return 'other'
  }

  const version = e => (e && typeof e.version === 'string' ? e.version.slice(0, 40) : null)

  /** ev: { type: check|available|not-available|download|progress|downloaded|error, version?, percent?, message?, at? } */
  function reduce(state, ev) {
    const s = state || initial()
    if (s.status === 'unsupported' || !ev) return s
    const at = ev.at || s.lastCheckAt
    // A downloaded update stays ready whatever happens later: it installs when the app quits.
    if (s.status === 'ready' && ev.type !== 'downloaded') return ev.type === 'not-available' || ev.type === 'available' ? Object.assign({}, s, { lastCheckAt: at }) : s
    if (s.status === 'downloading' && (ev.type === 'check' || ev.type === 'not-available')) return s
    switch (ev.type) {
      case 'check': return Object.assign({}, s, { status: 'checking', errorKind: null })
      case 'available':
        if (s.status === 'downloading') return Object.assign({}, s, { lastCheckAt: at })
        return Object.assign({}, s, { status: 'available', version: version(ev), percent: 0, errorKind: null, lastCheckAt: at })
      case 'not-available': return Object.assign({}, s, { status: 'current', version: null, errorKind: null, lastCheckAt: at })
      case 'download': return Object.assign({}, s, { status: 'downloading', percent: 0, errorKind: null })
      case 'progress': {
        const p = Number(ev.percent)
        return Object.assign({}, s, { status: 'downloading', percent: Number.isFinite(p) ? Math.max(0, Math.min(100, Math.round(p))) : s.percent })
      }
      case 'downloaded': return Object.assign({}, s, { status: 'ready', version: version(ev) || s.version, percent: 100, errorKind: null })
      case 'error': return Object.assign({}, s, { status: 'error', errorKind: errorKind(ev.message), percent: 0 })
      default: return s
    }
  }

  const api = { STATUSES, initial, errorKind, reduce }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.JylliUpdateState = api
})(typeof window !== 'undefined' ? window : globalThis)
