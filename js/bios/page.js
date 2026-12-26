'use strict'
// BIOS tab: what is this PC's BIOS set to, what is worth changing, and did the change take effect?
// This file owns the model, the headline, banners, the shared write confirmation and the lifecycle. Each view is its own file
// (overview, visit, settings, memory, history) with { render(slot, ctx), act?, input?, enter? } and keeps its state in ctx.S.<view>.
// Engine in lib/bios (IPC `bios2-*`), pure helpers in js/bios/pure.js. Root carries `jk nt bs`: .jk keeps the legacy resets out,
// .nt styles the shared sheet / chips / banners (css/network.css).
;(function (root) {
  const P = root.JylliBiosPure
  const api = { mount() {}, reveal() {}, current: () => null }
  root.JylliBiosPage = api
  if (typeof document === 'undefined') return

  const has = k => { try { const L = LANG; return !!((L[currentLang] && L[currentLang].bios && k in L[currentLang].bios) || (L.en.bios && k in L.en.bios)) } catch (e) { return false } }
  const T = (k, v) => root.tG(has(k) ? 'bios' : 'net2', k, v)
  /** A count with a real singular: `<key>_1` when n is 1. */
  const Tn = (k, n, v) => T(n === 1 && has(k + '_1') ? k + '_1' : k, { ...v, n })
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const still = () => document.documentElement.classList.contains('motion-reduced') || document.body.classList.contains('game-live')
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e }
  const locale = () => (currentLang === 'fi' ? 'fi-FI' : undefined)
  const fmtDate = ts => { try { return new Date(ts).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) } catch (e) { return '' } }
  const errText = e => (e && has('err_' + e) ? T('err_' + e) : T('err_generic', { e: e || '?' }))
  const WATCH_MS = 4000
  const OLD_RAM_KEY = 'jt_bios_proof'

  let current = null
  let keptView = 'overview'   // the view stays put when the tab is rebuilt (language switch, coming back)

  function mount(c) {
    if (current) current.destroy()
    const host = el('div', 'jk nt bs')
    c.appendChild(host)
    const S = { model: null, view: keptView, loading: true, disposed: false, open: new Set(), doctorOpen: false, trial: null, pendingReveal: null,
      visit: {}, settings: {}, memory: {}, history: {} }
    const unsubs = []
    let watchTimer = null

    // ── frame ──
    const head = el('section', 'bs-head')
    const bar = el('div', 'bs-bar'); bar.dataset.tour = 'bs-views'
    const seg = root.JylliTab.seg(P.VIEWS.map(v => ({ id: v, label: T('seg_' + v), icon: P.VIEW_ICON[v] })), S.view, id => show(id))
    bar.appendChild(seg.el)
    const bannerSlot = el('div', 'nt-banner-slot')
    const slots = Object.fromEntries(P.VIEWS.map(v => { const d = el('div', 'bs-view'); d.hidden = v !== S.view; d.dataset.view = v; return [v, d] }))
    // the three Premium views carry their feature's mark above them; pressing anything inside counts as having opened it
    const SIGS = { visit: 'biosVisit', settings: 'biosSettings', memory: 'memCheck' }
    for (const v of P.VIEWS) if (SIGS[v]) slots[v].dataset.sig = SIGS[v]
    const sigHead = el('div', 'sg-head-row')
    host.append(head, bar, bannerSlot, sigHead, ...P.VIEWS.map(v => slots[v]))

    const ctx = {
      T, Tn, has, esc, el, S, P, still, fmtDate, errText, host, api: root.api,
      toast: (...a) => { try { root.toast(...a) } catch (e) { /* toast is optional */ } },
      premium: () => root.JylliSign.show('biosVisit'),
      show, refresh, repaint, loadTrial, planVisit, addToVisit, confirmWrite, writeResult,
      sheet: (html, label) => root.JylliNetworkViews.openSheet(ctx, html, label),
      closeSheet: r => root.JylliNetworkViews.closeSheet(r),
    }
    const views = { overview: root.JylliBiosOverview, visit: root.JylliBiosVisit, settings: root.JylliBiosSettings, memory: root.JylliBiosMemory, history: root.JylliBiosHistory }

    const name = id => T('n_' + id)

    // ── paint ──
    function paintHead() {
      const h = P.headline(S.loading && !S.model ? null : S.model)
      const m = S.model, f = (m && m.ok && m.facts) || null
      const eyebrow = !m ? T('eyeScan') : f && f.board ? T('eyeBoard', { board: f.board }) : T('eyeNoBoard')
      const list = (h.ids || []).map(name).join(', ')
      let title, lead = ''
      if (h.id.startsWith('back_')) { title = T('h_' + h.id); lead = T('l_back') }
      else if (h.id === 'lost') { title = Tn('h_lost', h.n); lead = h.from ? T('l_lostUpdate', { list, from: h.from }) : T('l_lost', { list }) }
      else if (h.id === 'ready') { title = T('h_ready'); lead = Tn('l_ready', h.n) }
      else if (h.id === 'do') { title = Tn('h_do', h.n); lead = T('l_do', { list }) }
      else if (h.id === 'check') { title = Tn('h_check', h.n); lead = T('l_do', { list }) }
      else if (h.id === 'good') { title = T('h_good'); lead = h.lead === 'goodUnknown' ? T('l_goodUnknown', { n: h.n }) : T('l_good') }
      else { title = T('h_' + h.id); lead = T('l_' + h.id) }
      const pro = !!(m && m.premium)
      const btn = (cls, act, icon, label, sig) => `<button type="button" class="${cls}" data-act="${act}"${sig ? ' ' + root.JylliSign.attrs(sig) : ''}>${JylliIcons.svg(icon)}<span>${esc(label)}</span>${sig ? root.JylliSign.tag(sig, { word: !pro }) : ''}</button>`
      const actions = []
      const onVisit = S.view === 'visit'   // the visit view has its own next step
      if (h.action === 'plan' && !onVisit) actions.push(btn('nt-cta', 'plan', 'list-check', T('a_plan'), 'biosVisit'))
      else if (h.action === 'openVisit' && !onVisit) actions.push(btn('nt-cta', 'openVisit', 'list-check', T('a_openVisit')))
      else if (h.action === 'lost') actions.push(btn('nt-cta', 'lostPlan', 'rotate-left', T('a_lostPlan')), btn('nt-sec', 'lostKeep', 'check', T('a_lostKeep')))
      if (h.id !== 'scan') actions.push(btn('nt-sec' + (S.loading ? ' bs-busy' : ''), 'rescan', S.loading ? 'spinner' : 'rotate-right', T('a_rescan')))
      head.dataset.tone = h.tone
      head.setAttribute('aria-busy', String(S.loading))
      head.innerHTML = `<p class="bs-eyebrow"><i class="bs-dot" aria-hidden="true"></i>${esc(eyebrow)}</p><h2 class="bs-title">${esc(title)}</h2><p class="bs-lead" role="status">${esc(lead)}</p>${actions.length ? `<div class="bs-actions">${actions.join('')}</div>` : ''}`
      const rb = head.querySelector('[data-act="rescan"]'); if (rb) rb.disabled = S.loading
    }

    function paintBanners() {
      const m = S.model, rows = []
      if (m && m.ok && !m.isVM) {
        const t = S.trial
        if (t && t.status === 'armed') rows.push({ tone: 'info', icon: 'shield-halved', t: T('bnTrialArmedT'), s: T('bnTrialArmedS'), act: 'trialOff', label: T('bnTrialOff') })
        else if (t && (t.status === 'reverted' || t.status === 'revert_failed')) {
          const k = t.status === 'reverted' ? 'bnTrialReverted' : 'bnTrialFailed'
          rows.push({ tone: 'warn', icon: 'rotate-left', t: T(k + 'T'), s: T(k + 'S', { names: (t.names || []).join(', ') }), act: 'trialOff', label: T('bnTrialOk') })
        }
        if (m.pending) rows.push({ tone: 'info', icon: 'rotate-right', t: T('bnPendingT'), s: T('bnPendingS') })
        if (m.uefi === false) rows.push({ tone: 'warn', icon: 'triangle-exclamation', t: T('bnLegacyT'), s: T('bnLegacyS') })
        if (m.elevated === false) rows.push({ tone: 'info', icon: 'shield-halved', t: T('bnAdminT'), s: T('bnAdminS') })
      }
      bannerSlot.innerHTML = rows.map(r => `<div class="nt-banner" data-tone="${r.tone}"><span class="nt-banner-ico">${JylliIcons.svg(r.icon)}</span><span class="nt-banner-t"><b>${esc(r.t)}</b><span>${esc(r.s)}</span></span>${r.act ? `<button type="button" class="nt-sec sm" data-act="${r.act}">${esc(r.label)}</button>` : ''}</div>`).join('')
    }

    function paintView() {
      const v = S.view, mod = views[v]
      for (const id of P.VIEWS) slots[id].hidden = id !== v
      const sig = S.model && S.model.premium ? SIGS[v] : null
      sigHead.hidden = !sig
      if (sig) sigHead.innerHTML = root.JylliSign.head(sig)
      else sigHead.textContent = ''
      if (!mod) return
      // keep the keyboard where it was: the view is rebuilt, so the focused control is found again by what it does
      const a = document.activeElement
      const key = a && slots[v].contains(a) ? { act: a.dataset.act, id: a.dataset.id, field: a.dataset.field, pos: a.selectionStart } : null
      mod.render(slots[v], ctx)
      if (key && (key.act || key.field)) {
        const sel = (key.field ? `[data-field="${CSS.escape(key.field)}"]` : `[data-act="${key.act}"]`) + (key.id ? `[data-id="${CSS.escape(key.id)}"]` : '')
        const n = slots[v].querySelector(sel)
        if (n) { n.focus({ preventScroll: true }); if (key.pos != null && n.setSelectionRange) { try { n.setSelectionRange(key.pos, key.pos) } catch (e) { /* not a text field */ } } }
      }
    }
    function repaint() { if (S.disposed) return; paintHead(); paintBanners(); paintView() }

    function show(id) {
      if (!P.VIEWS.includes(id)) return
      S.view = keptView = id
      seg.set(id)
      paintHead()
      paintView()
      const mod = views[id]
      if (mod && mod.enter) mod.enter(ctx)
    }

    function reveal(rowId) {
      if (!S.model) { S.pendingReveal = rowId; return }
      if (!S.model.ok || !S.model.rows.some(r => r.id === rowId)) return
      S.open.add(rowId)
      show('overview')
      const n = slots.overview.querySelector(`[data-row="${CSS.escape(rowId)}"]`)
      if (n) { n.scrollIntoView({ behavior: still() ? 'auto' : 'smooth', block: 'center' }); n.querySelector('button').focus({ preventScroll: true }) }
    }

    // ── data ──
    async function refresh(fresh) {
      if (S.disposed) return
      S.loading = true; paintHead()
      let m = null
      try { m = await root.api.bios2View({ fresh: !!fresh }) } catch (e) { m = null }
      if (S.disposed) return
      S.loading = false
      S.model = m && (m.ok || m.error) ? m : { ok: false, error: 'scan_failed' }
      repaint()
      if (S.pendingReveal && S.model.ok) { const id = S.pendingReveal; S.pendingReveal = null; reveal(id) }
    }

    async function loadTrial() {
      if (!(S.model && S.model.premium)) { S.trial = null; return }
      let r = null
      try { r = await root.api.bios2Trial() } catch (e) { r = null }
      if (S.disposed) return
      S.trial = r && r.ok ? r.trial : null
      paintBanners()
    }

    // ── the visit ──
    async function planVisit(ids) {
      let r = null
      try { r = await root.api.bios2Visit({ action: 'plan', items: ids }) } catch (e) { r = null }
      if (S.disposed) return false
      if (!r || !r.ok) {
        if (r && r.reason === 'premium_required') ctx.premium()
        else ctx.toast(errText(r && r.error), '', 'err')
        return false
      }
      await refresh(false)
      return true
    }

    async function addToVisit(id) {
      if (!S.model.premium) return ctx.premium()
      const v = S.model.visit
      // a list that is already made grows; a new one starts from what is picked on the visit view
      if (v && v.stage !== 'back') { if (!(await planVisit([...v.items.map(i => i.id), id]))) return }
      else { if (!S.visit.pick) S.visit.pick = new Set(S.model.rows.filter(r => r.visit && r.state === 'do').map(r => r.id)); S.visit.pick.add(id) }
      show('visit')
    }

    // ── writing to the BIOS (supported PCs only) ──
    /** The one confirmation for every write. Resolves the typed word ('' when none is needed) or null when cancelled. */
    function confirmWrite({ title, rows, critical, typed }) {
      const needsWord = !!(critical || typed)
      const sheet = ctx.sheet(`<header class="nt-sheet-h"><h3>${esc(title)}</h3><p>${esc(T('commitNote'))}</p></header>
        <ul class="bs-changes">${rows.map(r => `<li><span>${esc(r.name)}</span><span class="mono">${esc(r.from)} → ${esc(r.to)}</span>${r.tier && r.tier !== 'normal' ? `<i data-tier="${esc(r.tier)}">${esc(T('tier_' + r.tier))}</i>` : '<i></i>'}</li>`).join('')}</ul>
        ${needsWord ? `<div class="bs-recovery"><b>${esc(T('recoveryT'))}</b><p>${esc(T('recoveryB', { word: 'WRITE' }))}</p><input class="bs-input mono" data-typed autocomplete="off" spellcheck="false" aria-label="${esc(T('recoveryB', { word: 'WRITE' }))}"></div>` : ''}
        <footer class="nt-sheet-f"><button type="button" class="nt-sec" data-close>${esc(T('a_cancel'))}</button><button type="button" class="nt-cta" data-go>${JylliIcons.svg('pen-to-square')}${esc(T(root.JylliFriction && root.JylliFriction.holdToApply() ? 'holdToWrite' : 'write'))}</button></footer>`, title)
      const go = sheet.wrap.querySelector('[data-go]'), input = sheet.wrap.querySelector('[data-typed]')
      let result = null
      const run = () => {
        const word = input ? input.value.trim() : ''
        if (input && word !== 'WRITE') { input.focus(); ctx.toast(T('typedWrong', { word: 'WRITE' }), '', 'warn'); return }
        result = word; ctx.closeSheet(true)
      }
      if (root.JylliHold) root.JylliHold.attach(go, 650, run)
      go.addEventListener('click', () => { if (!(root.JylliFriction && root.JylliFriction.holdToApply())) run() })
      ;(input || go).focus()
      return sheet.p.then(() => result)
    }

    /** Says what a write or restore really did, including what could not be put back. */
    function writeResult(r) {
      if (r && r.ok) {
        ctx.toast(T('committedT'), T('committedB', { n: r.applied }) + (r.trial === 'armed' ? ' ' + T('trialNote') : r.trial === 'failed' ? ' ' + T('trialFailedNote') : ''), 'ok', 9000)
        return true
      }
      const manual = r && r.partial && r.manual ? ' ' + T('manualNote', { list: r.manual.map(m => m.name + ' = ' + m.value).join('; ') }) : ''
      ctx.toast(T('failedT'), errText(r && r.error) + (r && r.reverted ? ' ' + T('revertedNote') : '') + manual, 'err', 12000)
      return false
    }

    // ── events ──
    async function onHead(act) {
      const m = S.model
      switch (act) {
        case 'rescan': await refresh(true); if (S.view !== 'overview') { const mod = views[S.view]; if (mod && mod.enter) mod.enter(ctx) } break
        case 'plan':
        case 'openVisit': show('visit'); break
        case 'lostPlan': if (await planVisit(m.lost.map(l => l.id))) show('visit'); break
        case 'lostKeep': try { await root.api.bios2WatchDismiss({ ids: m.lost.map(l => l.id) }) } catch (e) { /* asked again next time */ } await refresh(false); break
        case 'trialOff': try { await root.api.bios2TrialDisarm() } catch (e) { /* the banner stays */ } await loadTrial(); break
        default: break
      }
    }

    host.addEventListener('click', e => {
      const t = e.target.closest('[data-act]')
      if (!t || !host.contains(t) || t.disabled) return
      const act = t.dataset.act
      if (head.contains(t) || bannerSlot.contains(t)) return onHead(act)
      const mod = views[S.view]
      if (S.view === 'overview') {
        if (act === 'row') { const id = t.dataset.id; if (S.open.has(id)) S.open.delete(id); else S.open.add(id); paintView() }
        else if (act === 'doctor') S.doctorOpen = !S.doctorOpen
        else if (act === 'addvisit') addToVisit(t.dataset.id)
        return
      }
      if (mod && mod.act) mod.act(act, t, ctx)
    })
    const onField = e => { const mod = views[S.view]; const t = e.target.closest('[data-field]'); if (t && slots[S.view].contains(t) && mod && mod.input) mod.input(t, ctx, e.type) }
    host.addEventListener('input', onField)
    host.addEventListener('change', onField)

    if (root.api.onBios2Mem) unsubs.push(root.api.onBios2Mem(m => { if (!S.disposed && root.JylliBiosMemory) root.JylliBiosMemory.onEvent(m, ctx) }))
    if (root.api.onCpumem2Speed) unsubs.push(root.api.onCpumem2Speed(m => { if (!S.disposed && root.JylliBiosVisit) root.JylliBiosVisit.onSpeed(m, ctx) }))

    // results of the RAM test the old tab kept in the page's storage move into History once
    async function moveOldRuns() {
      let raw = null
      try { raw = localStorage.getItem(OLD_RAM_KEY) } catch (e) { return }
      if (!raw || !(S.model && S.model.premium)) return
      try {
        const r = await root.api.bios2Mem({ action: 'import', runs: JSON.parse(raw) })
        if (r && r.ok) localStorage.removeItem(OLD_RAM_KEY)
      } catch (e) { /* kept for next time */ }
    }

    // ── start ──
    repaint()
    ;(async () => {
      await refresh(false)
      if (S.disposed) return
      const mod = views[S.view]; if (mod && mod.enter) mod.enter(ctx)
      loadTrial()
      moveOldRuns()
    })()
    watchTimer = setInterval(() => { if (!S.disposed && !host.isConnected) inst.destroy() }, WATCH_MS)
    const inst = {
      S, ctx, host, reveal, show, refresh,
      destroy() {
        if (S.disposed) return
        S.disposed = true; clearInterval(watchTimer)
        unsubs.forEach(u => { try { u && u() } catch (e) { /* already gone */ } })
        const V = root.JylliNetworkViews; if (V && V.closeSheet) V.closeSheet()
        host.remove(); if (current === inst) current = null
      },
    }
    current = inst
    root.registerPageCleanup('bios-tuner', () => inst.destroy())
    return inst
  }

  api.mount = mount
  // links elsewhere call reveal and then open the tab, which builds it again: the row is remembered for that build
  api.reveal = id => { api.pending = id; if (current && current.host.isConnected) current.reveal(id) }
  api.current = () => current
  api.build = c => { const i = mount(c); if (api.pending) { i.reveal(api.pending); api.pending = null } return i }
})(typeof window !== 'undefined' ? window : globalThis)
