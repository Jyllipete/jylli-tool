'use strict'
// Status bar facts (renderer): the last journalled change with Undo, and the restore-point age. Both come from existing read-only
// IPC (journalList, getRestoreStatus). Undo runs the same journal path as the toast and History (js/ui-helpers.js undoLastTweak),
// which asks again when something changed since. While a game runs the live numbers are replaced by the game state.
;(function (root) {
  const $ = id => document.getElementById(id)
  const T = k => (typeof tUI === 'function' ? tUI(k) : k)
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  function ago(ts) {
    const s = Math.max(0, (Date.now() - ts) / 1000)
    const n = s < 60 ? null : s < 3600 ? Math.round(s / 60) + ' min' : s < 86400 ? Math.round(s / 3600) + ' h' : Math.round(s / 86400) + ' d'
    return n === null ? T('sbNow') : T('sbAgo').replace('{n}', n)
  }
  const real = e => e && e.via !== 'undo' && e.action === 'apply'
  let last = null, undoing = false

  async function paintLast() {
    const el = $('sb-last'); if (!el) return
    let list = null
    try { list = await root.api.journalList({ limit: 40 }) } catch {}
    last = Array.isArray(list) ? list.find(real) || null : null
    if (!last) { el.innerHTML = `<span>${esc(T('sbLast'))}: ${esc(T('sbNone'))}</span>`; return }
    const active = !last.undoneBy
    el.innerHTML = `<span>${esc(T('sbLast'))} · ${esc(ago(last.ts))}</span>` + (active ? ` <button type="button" class="j-sb-undo" id="sb-undo">${esc(T('sbUndo'))}</button>` : '')
    const b = $('sb-undo')
    if (b) b.onclick = () => {
      // one undo at a time: a second click while the first is running would fall through to undoLastTweak's own-Restore fallback
      if (undoing || typeof undoLastTweak !== 'function') return
      undoing = true; b.disabled = true
      root._journalUndoTarget = { entryId: last.id }
      undoLastTweak().catch(e => { try { console.error('[status undo]', e) } catch {} if (typeof toast === 'function') toast(T('undoFailed'), '', 'err') }).then(() => { undoing = false; paintLast() })
    }
  }

  async function paintRestore() {
    const el = $('sb-rp'); if (!el) return
    let r = null
    try { r = await root.api.getRestoreStatus() } catch {}
    const N = root.JylliRestoreNudge
    const st = N && N.restoreStatus ? N.restoreStatus({ newestAt: r && r.newestAt, lastCreatedAt: (r && r.lastCreatedAt) || (root.settings || {}).lastRestorePointAt }) : null
    el.textContent = st && st.at ? `${T('sbRestore')} · ${ago(st.at)}` : (r && r.unknown ? '' : T('sbNoRestore'))
    el.dataset.level = st ? st.level : 'never'
  }

  const paint = () => { paintLast(); paintRestore() }
  function game(on) {
    ;['sb-cpu', 'sb-ram', 'sb-gpu'].forEach(id => { const e = $(id); if (e) e.hidden = !!on })
    const g = $('sb-live-off'); if (g) { g.hidden = !on; g.textContent = on ? T('sbGame') : '' }
  }
  root.JylliShellStatus = { paint, game, ago }
  if (typeof document !== 'undefined') { document.addEventListener('DOMContentLoaded', () => setTimeout(paint, 1500)); setInterval(paint, 60000) }
})(typeof window !== 'undefined' ? window : globalThis)
