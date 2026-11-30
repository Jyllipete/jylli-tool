'use strict'
// System > History: every change the app made, from the change journal (the only truth), with Undo that says what happened, search, source filters
// and export. The older tweak log is kept below, collapsed. Rules: js/history/pure.js. Root carries `jk nt hs` (shared nt- stage / buttons / chips).
;(function (root) {
  const P = root.JylliHistoryPure || (typeof require === 'function' ? require('./pure') : null)
  const api = { mount() {} }
  root.JylliHistoryPage = api
  if (typeof document === 'undefined') return

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e }
  const T = (k, v) => root.tG('hist2', k, v)
  const LIMIT = 2000
  let current = null

  function mount(c) {
    if (current) current.destroy()
    const V = root.JylliHistoryViews
    const host = el('div', 'jk nt hs')
    c.appendChild(host)
    const locale = currentLang === 'fi' ? 'fi-FI' : undefined
    const S = {
      entries: null, failed: false, legacy: [], legacyFailed: false, restorable: new Set(), known: new Set(), disposed: false,
      q: '', source: 'all', via: '', shown: P.PAGE, busy: null, errors: new Map(), open: new Set(), exporting: false,
    }
    const helpers = {
      tweak: id => (typeof tName === 'function' && tName(id)) || null,
      g: (group, key, vars) => { try { const has = (LANG[currentLang] && LANG[currentLang][group] && key in LANG[currentLang][group]) || (LANG.en[group] && key in LANG.en[group]); return has ? root.tG(group, key, vars) : null } catch (e) { return null } },
      t: (k, v) => T(k, v),
    }
    const names = new Map()
    const name = e => { const k = e.id; let n = names.get(k); if (!n) { n = P.nameOf(e, helpers); names.set(k, n) } return n }
    const canUndo = e => P.canUndo(e, S.restorable)
    const ctx = {
      T, P, esc, S, locale, name, canUndo,
      tweakName: id => helpers.tweak(id) || P.human(id),
      time: ts => new Date(ts).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
      day: ts => new Date(ts).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      undoableIn: (field, id) => (S.entries || []).filter(e => e[field] === id && canUndo(e)).length,
    }
    const ago = ts => { const m = Math.floor(Math.max(0, Date.now() - ts) / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24); return d ? T(d === 1 ? 'ago_d_1' : 'ago_d', { n: d }) : h ? T('ago_h', { n: h }) : m ? T('ago_m', { n: m }) : T('ago_now') }

    const stage = el('section', 'nt-stage hs-stage'); stage.dataset.tour = 'history-journal'
    const tools = el('div', 'nt-tools hs-tools')
    tools.innerHTML = `<label class="nt-search"><i class="fa fa-magnifying-glass" aria-hidden="true"></i><input type="search" data-q autocomplete="off" placeholder="${esc(T('search'))}" aria-label="${esc(T('search'))}"></label>
      <label class="hs-via"><span>${esc(T('viaLabel'))}</span><select data-via><option value="">${esc(T('viaAll'))}</option>${P.VIAS.map(v => `<option value="${v}">${esc(T('via_' + v))}</option>`).join('')}</select></label>
      <div class="nt-chips-bar" role="group" aria-label="${esc(T('chipsLabel'))}" data-chips></div>`
    const list = el('div', 'hs-list')
    const older = el('details', 'hs-older'); older.dataset.tour = 'history-list'
    older.innerHTML = `<summary><span><b>${esc(T('olderT'))}</b><i>${esc(T('olderS'))}</i></span><span class="hs-count" data-oldcount></span></summary><div class="hs-older-b"><div data-oldlist></div><div class="hs-older-f"><span class="hs-foot" data-path></span><button type="button" class="nt-sec sm warn" data-act="old-clear"><i class="fa fa-trash" aria-hidden="true"></i>${esc(T('olderClear'))}</button></div></div>`
    host.append(stage, tools, list, older)
    const qIn = tools.querySelector('[data-q]'), chipsEl = tools.querySelector('[data-chips]'), viaEl = tools.querySelector('[data-via]')
    let qTimer = null
    qIn.addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => { S.q = qIn.value; S.shown = P.PAGE; paintList() }, 150) })
    viaEl.addEventListener('change', () => { S.via = viaEl.value; S.shown = P.PAGE; paintList() })

    // ── data ──
    async function load() {
      let entries = null
      try { entries = await root.api.journalList({ limit: LIMIT }) } catch (e) { entries = null }
      if (S.disposed) return
      if (!Array.isArray(entries)) { S.failed = true; return paint() }
      S.failed = false; S.entries = entries; names.clear()
      let legacy = null
      try { legacy = await root.api.getChangelog() } catch (e) { legacy = null }
      S.legacyFailed = !Array.isArray(legacy); S.legacy = Array.isArray(legacy) ? legacy : []
      // which tweaks have their own Restore: needed for entries whose values could not be followed, and for the older log
      const ids = [...new Set([...entries.filter(e => e.tweakId && !P.realChanges(e)).map(e => e.tweakId), ...S.legacy.map(e => e.id)])].slice(0, 400)
      if (ids.length) {
        try { const meta = await root.api.getTweakMeta(ids); S.restorable = new Set((meta || []).filter(m => m.hasRestore).map(m => m.id)); S.known = new Set((meta || []).map(m => m.id)) } catch (e) { /* Undo is then offered only for recorded values */ }
      }
      if (!S.disposed) paint()
    }

    // ── paint ──
    function paint() { if (S.disposed) return; paintStage(); paintList(); paintOlder() }

    function paintStage() {
      let tone = 'idle', eyebrow, title, lead, facts = '', actions = ''
      const btn = (act, text, cls, icon, off) => `<button type="button" class="${cls}" data-act="${act}"${off ? ' aria-disabled="true"' : ''}><i class="fa fa-${icon}" aria-hidden="true"></i>${esc(text)}</button>`
      if (S.failed) { tone = 'warn'; eyebrow = T('eyeFail'); title = T('vFail'); lead = T('vFailS'); actions = btn('reload', T('retry'), 'nt-cta', 'arrows-rotate') }
      else if (!S.entries) { eyebrow = T('eyeLoad'); title = T('vLoad'); lead = T('lead') }
      else {
        const st = P.stats(S.entries, S.restorable, Date.now())
        tone = st.total ? '' : 'idle'
        eyebrow = st.last ? T('eyeLast', { ago: ago(st.last) }) : T('eyeNone')
        title = st.total ? T(st.total === 1 ? 'vCount_1' : 'vCount', { n: S.entries.length >= LIMIT ? LIMIT + '+' : st.total }) : T('vNone')
        lead = st.total ? T('lead') : T('vNoneS')
        const fact = (icon, text) => `<span class="nt-fact"><i class="fa fa-${icon}" aria-hidden="true"></i>${esc(text)}</span>`
        if (st.total) {
          facts = fact('calendar-day', T('factToday', { n: st.today })) + fact('rotate-left', T('factUndoable', { n: st.undoable })) + fact('check', T('factUndone', { n: st.undone }))
          actions = btn('export-csv', T('exportCsv'), 'nt-sec', 'file-csv', S.exporting) + btn('export-json', T('exportJson'), 'nt-sec', 'file-code', S.exporting)
        }
      }
      stage.dataset.state = !S.entries && !S.failed ? 'scan' : 'ready'
      stage.innerHTML = `<div class="nt-verdict" data-tone="${tone}"><div class="nt-eyebrow"><span class="nt-dot"></span>${esc(eyebrow)}</div><h2 class="nt-title">${esc(title)}</h2><p class="nt-lead">${esc(lead)}</p>${facts ? `<div class="nt-facts-row">${facts}</div>` : ''}${actions ? `<div class="nt-actions">${actions}</div>` : ''}</div>`
    }

    function paintList() {
      if (S.disposed) return
      const has = !!(S.entries && S.entries.length)
      tools.hidden = !has
      if (S.failed) { list.innerHTML = ''; return }
      if (!S.entries) { list.innerHTML = root.JylliTab.skeleton('row', 6); return }
      if (!has) { list.innerHTML = ''; return }
      const base = P.filter(S.entries, { q: S.q, via: S.via }, name)
      const counts = P.sourceCounts(base)
      chipsEl.innerHTML = ['all', ...P.SOURCES].filter(s => s === 'all' || counts[s] || s === S.source).map(s => `<button type="button" class="nt-chip" data-act="chip" data-chip="${s}" aria-pressed="${s === S.source}">${esc(T(s === 'all' ? 'chipAll' : 'src_' + s))}<b>${counts[s] || 0}</b></button>`).join('')
      const found = P.filter(base, { source: S.source }, name)
      if (!found.length) {
        list.innerHTML = ''
        list.appendChild(root.JylliTab.noMatch(S.q, () => { S.q = ''; S.via = ''; S.source = 'all'; qIn.value = ''; viaEl.value = ''; paintList(); qIn.focus() }))
        return
      }
      const focus = list.contains(document.activeElement) ? { act: document.activeElement.dataset.act, id: document.activeElement.dataset.id, row: document.activeElement.closest('details') && document.activeElement.closest('details').dataset.open } : null
      list.innerHTML = V.sessions(ctx, P.group(found.slice(0, S.shown))) + (found.length > S.shown ? `<button type="button" class="nt-sec sm hs-more" data-act="more">${esc(T('showMore', { n: Math.min(P.PAGE, found.length - S.shown), left: found.length - S.shown }))}</button>` : '')
      if (focus) {
        const n = (focus.act && focus.id && list.querySelector(`[data-act="${CSS.escape(focus.act)}"][data-id="${CSS.escape(focus.id)}"]`)) || (focus.row && list.querySelector(`details[data-open="${CSS.escape(focus.row)}"] > summary`)) || (focus.id && list.querySelector(`details[data-open="${CSS.escape(focus.id)}"] > summary`))
        if (n) n.focus({ preventScroll: true })
      }
    }

    function paintOlder() {
      let diffs = []
      try { diffs = JSON.parse(localStorage.getItem('tweak_diff_log') || '[]') } catch (e) { diffs = [] }
      S.diffs = diffs
      older.querySelector('[data-oldcount]').textContent = S.legacyFailed ? '' : T(S.legacy.length === 1 ? 'nEntries_1' : 'nEntries', { n: S.legacy.length })
      older.querySelector('[data-oldlist]').innerHTML = V.legacy(ctx, S.legacy, diffs)
      older.querySelector('[data-act="old-clear"]').hidden = !S.legacy.length
      older.hidden = !S.entries
    }

    // ── actions ──
    const ask = async (title, body, okText) => { try { await root.showConfirm({ title, body: esc(body), okText, okStyle: 'warning', icon: 'fa-rotate-left' }); return true } catch (e) { return false } }

    async function undo(target, key) {
      if (S.busy) return
      S.busy = key; S.errors.delete(key); paintList()
      let res = null
      try {
        res = await root.api.journalUndo({ target })
        if (res && res.conflict) {
          if (!(await ask(root.tUI('undoConflictTitle'), root.tUI('undoConflictBody'), root.tUI('undoOverwrite')))) { S.busy = null; return paintList() }
          res = await root.api.journalUndo({ target, force: true })
        }
      } catch (e) { res = null }
      S.busy = null
      if (S.disposed) return
      if (res && res.ok) {
        try { root.JylliWorld && root.JylliWorld.undoPulse(null, list) } catch (e) { /* decoration */ }
        try { root.JylliSound && root.JylliSound.play('undo') } catch (e) { /* no sound */ }
        const n = (res.results || []).length
        root.toast(T(n === 1 ? 'undoneN_1' : 'undoneN', { n }), (res.results || []).some(r => r.fallback) ? T('undoneFallback') : T('undoneS'), 'ok')
      } else {
        const why = P.undoFailure(res, S.entries)
        const done = res && res.results ? res.results.filter(r => r.ok).length : 0
        const text = T(why.key, { what: why.label }) + (done ? ' ' + T(done === 1 ? 'uf_partial_1' : 'uf_partial', { n: done }) : '')
        S.errors.set(key, text)
        root.toast(T('undoFailed'), text, 'err')
      }
      try { root.invalidatePageCache('changelog') } catch (e) { /* not cached */ }
      await load()
    }

    async function exportAs(format) {
      if (S.exporting) return
      S.exporting = true; paintStage()
      let r = null
      try { r = await root.api.history2Export({ format }) } catch (e) { r = null }
      S.exporting = false
      if (S.disposed) return
      paintStage()
      if (r && r.ok) root.toast(T('exportOk'), T('exportOkS', { n: r.count, file: r.file }), 'ok')
      else if (!r || r.reason !== 'cancelled') root.toast(T('exportFail'), T(r && r.reason === 'empty' ? 'vNone' : 'exportFailS'), 'err')
      const b = stage.querySelector(`[data-act="export-${format}"]`); if (b) b.focus({ preventScroll: true })
    }

    async function oldFlip(entry) {
      if (S.busy) return
      S.busy = 'old'; paintOlder()
      // window.applyTweak runs the same confirmations and restore point as the tweak's own switch, logs it and reports the result
      try { await root.applyTweak(entry.id, entry.action === 'apply' ? 'restore' : 'apply') } catch (e) { root.toast(T('undoFailed'), T('uf_noAnswer'), 'err') }
      S.busy = null
      if (!S.disposed) await load()
    }

    host.addEventListener('click', async e => {
      const b = e.target.closest('[data-act]')
      if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true') return
      const act = b.dataset.act, id = b.dataset.id
      if (act === 'reload') { S.failed = false; S.entries = null; paint(); return load() }
      if (act === 'chip') { S.source = b.dataset.chip; S.shown = P.PAGE; paintList(); const n = chipsEl.querySelector(`[data-chip="${S.source}"]`); if (n) n.focus(); return }
      if (act === 'more') { const first = S.shown; S.shown += P.PAGE; paintList(); const rows = list.querySelectorAll('.hs-row summary'); if (rows[first]) rows[first].focus(); return }
      if (act === 'export-csv' || act === 'export-json') return exportAs(act.slice(7))
      if (act === 'undo') {
        const entry = S.entries.find(x => x.id === id)
        if (!entry) return
        if (P.fidelitySummary(entry).unresolved && !(await ask(T('partialT'), T('partialB', { name: name(entry) }), T('undo')))) return
        return undo({ entryId: id }, 'entry:' + id)
      }
      if (act === 'undo-batch') { if (await ask(root.tG('histx', 'undoBatchTitle'), root.tG('histx', 'undoBatchBody'), T('undo'))) undo({ batchId: id }, 'batch:' + id); return }
      if (act === 'undo-session') { if (await ask(root.tG('histx', 'undoSessionTitle'), root.tG('histx', 'undoSessionBody'), T('undo'))) undo({ sessionId: id }, 'session:' + id); return }
      if (act === 'diff') { const d = P.diffFor(S.diffs, S.legacy[+b.dataset.i]); if (d) root.openTweakDiff(d.id, d.ts); return }
      if (act === 'old-flip') return oldFlip(S.legacy[+b.dataset.i])
      if (act === 'old-clear') {
        try { await root.showConfirm({ title: T('olderClearT'), body: esc(T('olderClearB')), okText: T('olderClear'), okStyle: 'warning', icon: 'fa-trash' }) } catch (er) { return }
        let r = null
        try { r = await root.api.clearChangelog() } catch (er) { r = null }
        if (r && r.ok !== false) root.toast(T('olderCleared'), '', 'ok'); else root.toast(T('olderClearFail'), '', 'err')
        return load()
      }
    })
    // the table of one change is built when its row is first opened
    host.addEventListener('toggle', e => {
      const d = e.target
      if (!d.dataset || !d.dataset.open) return
      const id = d.dataset.open
      if (d.open) { S.open.add(id); if (d.children.length === 1) { const entry = S.entries.find(x => x.id === id); if (entry) d.insertAdjacentHTML('beforeend', V.diff(ctx, entry)) } }
      else S.open.delete(id)
    }, true)

    root.api.history2Info && root.api.history2Info().then(i => { if (i && i.changelogFile && !S.disposed) older.querySelector('[data-path]').textContent = T('olderPath', { path: i.changelogFile }) }).catch(() => {})
    const offRestore = root.api.onRestore2Changed ? root.api.onRestore2Changed(() => load()) : null

    function destroy() {
      if (S.disposed) return
      S.disposed = true
      clearTimeout(qTimer)
      try { offRestore && offRestore() } catch (e) { /* gone */ }
      host.remove()
      if (current && current.destroy === destroy) current = null
    }
    paint()
    load()
    current = { destroy }
    return current
  }

  api.mount = mount
})(typeof window !== 'undefined' ? window : globalThis)
