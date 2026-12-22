'use strict'
// Windows tab: what Windows says, what is worth changing, and every switch with its live state, read back after each change.
// Engine in lib/windows (main.js `// ─── Windows`), pure helpers in pure.js, the two views in overview.js and switches.js,
// sheets/receipt/history in views.js. This file owns the state and every action. Root carries .jk so legacy resets stay out.
;(function (root) {
  const P = root.JylliWindowsPure || (typeof require === 'function' ? require('./pure') : null)
  const api = { mount() {}, sync() {}, reveal() {} }
  root.JylliWindowsPage = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const T = (k, v) => root.tG('windows2', k, v)
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const still = () => document.documentElement.classList.contains('motion-reduced') || document.body.classList.contains('game-live')
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e }
  const ui = k => root.tUI(k)
  const nameOf = id => (root.tName && root.tName(id)) || (root._tweakMeta && root._tweakMeta[id] && root._tweakMeta[id].name) || id
  const descOf = id => (root.tDesc && root.tDesc(id)) || ''

  let current = null

  function mount(c) {
    if (current) current.destroy()
    const host = el('div', 'jk wn')
    c.appendChild(host)
    const S = { model: null, facts: null, changes: [], quiet: [], quietBusy: false, quietCompare: null, stale: false, when: null, read: false, phase: 'ready', reading: true, q: '', chip: 'all',
      open: new Set(), receipt: null, history: null, lastBatch: null, progress: null, runIds: new Set(), flash: {}, disposed: false, view: 'overview' }
    const unsubs = []
    let rescanTimer = null, scanToken = 0, qTimer = null
    const model = () => S.model
    const item = id => (S.model ? S.model.items.find(i => i.id === id) || null : null)

    // ── frame ──
    const bar = el('div', 'wn-bar')
    bar.dataset.tour = 'windows-views'
    const seg = root.JylliTab.seg([{ id: 'overview', label: T('segOverview'), icon: 'gauge' }, { id: 'switches', label: T('segSwitches'), icon: 'toggle-on' }, { id: 'history', label: T('segHistory'), icon: 'clock-rotate-left' }], S.view, id => show(id))
    bar.appendChild(seg.el)
    const bannerSlot = el('div', 'wn-banner-slot')
    const receiptSlot = el('div', 'wn-receipt-slot')
    const views = { overview: el('div', 'wn-view'), switches: el('div', 'wn-view'), history: el('div', 'wn-view') }
    views.switches.hidden = views.history.hidden = true
    host.append(bar, bannerSlot, receiptSlot, views.overview, views.switches, views.history)

    function agoText(ms) {
      const a = P.ago(ms)
      return a ? T('ago_' + a.k, { n: a.n }) : ''
    }
    function statusText(it) {
      if (it.status === 'unknown') return T(it.remembered === 'applied' ? 'st_unknownApplied' : 'st_unknown')
      return T('st_' + it.status)
    }
    const ctx = {
      T, esc, el, ui, S, still, nameOf, descOf, P, host, model, item, agoText, statusText,
      toast: (...a) => { try { root.toast(...a) } catch (e) { /* toast is optional */ } },
      refreshAll: () => paintAll(), loadHistory, undo, execute, rescan,
    }
    root.JylliWindowsSwitches.build(views.switches, ctx)
    const qIn = views.switches.querySelector('[data-q]')
    qIn.addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => { S.q = qIn.value; paintList() }, 120) })

    function show(id) {
      S.view = id
      seg.set(id)
      for (const k of Object.keys(views)) views[k].hidden = k !== id
      paintBanner(); paintView()
    }

    // ── paint ──
    function paintBanner() {
      const rows = []
      if (S.model && !S.read && S.view !== 'overview') rows.push({ t: T('bnUnreadT'), s: T('bnUnreadS') })
      else if (S.stale && !S.reading) rows.push({ t: T('bnStaleT', { when: agoText(S.when) }), s: T('bnStaleS') })
      bannerSlot.innerHTML = rows.map(r => `<div class="wn-banner" role="alert">${JylliIcons.svg('triangle-exclamation')}<span class="wn-banner-t"><b>${esc(r.t)}</b><span>${esc(r.s)}</span></span><button type="button" class="wn-sec sm" data-act="rescan">${esc(T('retry'))}</button></div>`).join('')
    }
    const paintList = () => { const Sw = root.JylliWindowsSwitches; Sw.paintChips(views.switches, ctx); Sw.paint(views.switches, ctx) }
    function paintView() {
      if (S.view === 'overview') {
        const focus = views.overview.contains(document.activeElement) ? [document.activeElement.dataset.act, document.activeElement.dataset.goal || document.activeElement.dataset.id] : null
        root.JylliWindowsOverview.paint(views.overview, ctx)
        if (focus && focus[0]) {
          const f = [...views.overview.querySelectorAll(`[data-act="${focus[0]}"]`)].find(b => !focus[1] || (b.dataset.goal || b.dataset.id) === focus[1])
          if (f) f.focus({ preventScroll: true })
        }
      } else if (S.view === 'switches') paintList()
      else if (root.JylliWindowsViews) root.JylliWindowsViews.history(views.history, ctx)
    }
    function paintAll() {
      if (S.disposed) return
      host.dataset.state = S.phase === 'running' ? 'run' : S.reading ? 'scan' : 'ready'
      paintBanner(); paintView()
      if (root.JylliWindowsViews) root.JylliWindowsViews.receipt(receiptSlot, ctx)
    }

    // ── events ──
    host.addEventListener('click', e => {
      const t = e.target.closest('[data-act],[data-chip]')
      if (!t || !host.contains(t) || t.disabled) return
      if (t.dataset.chip) { S.chip = S.chip === t.dataset.chip ? 'all' : t.dataset.chip; paintList(); return }
      const id = t.dataset.id
      switch (t.dataset.act) {
        case 'open': toggleOpen(id); break
        case 'flip': flip(id); break
        case 'choose': choose(t.dataset.group, id); break
        case 'lane': { const l = t.dataset.lane; const Sw = root.JylliWindowsSwitches; Sw.setLane(l, !Sw.laneCollapsed(l)); paintList(); break }
        case 'jump': reveal(id); break
        case 'clear': S.q = ''; S.chip = 'all'; qIn.value = ''; paintList(); break
        case 'rescan': rescan(); break
        case 'recommended': batch(S.model.recommendedIds, 'apply', 'pvRecTitle'); break
        case 'putback': batch(S.model.drifted, 'apply', 'pvPutTitle'); break
        case 'goal': { const g = S.model.goals.find(x => x.id === t.dataset.goal); if (g) batch(g.todo, 'apply', 'pvGoalTitle'); break }
        case 'reboot': if (root.genRebootNow) root.genRebootNow(); break
        case 'undolast': undoLast(); break
        case 'seen': S.changes = []; paintAll(); root.api.win2ChangesSeen().catch(() => {}); break
        case 'quiet': runQuiet(); break
        case 'save': saveSetup(); break
        case 'load': loadSetup(); break
        default: break
      }
    })

    // Arrow keys move inside a choice; choosing still takes Enter or Space, because it changes Windows.
    host.addEventListener('keydown', e => {
      const b = e.target.closest('.wn-opts [role="radio"]')
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
      if (!b || !step) return
      const all = [...b.parentElement.querySelectorAll('[role="radio"]:not([disabled])')]
      e.preventDefault()
      all[(all.indexOf(b) + step + all.length) % all.length].focus()
    })

    function toggleOpen(id) {
      const d = views.switches.querySelector('#wnd-' + CSS.escape(id)); if (!d) return
      const row = d.closest('.wn-row'), open = !S.open.has(id)
      if (open) S.open.add(id); else S.open.delete(id)
      row.toggleAttribute('data-open', open)
      row.querySelector('.wn-head').setAttribute('aria-expanded', String(open))
      d.hidden = !open
      if (open) root.JylliWindowsViews.details(d, item(id), ctx)
    }

    function reveal(id) {
      if (!S.model) { S.pendingReveal = id; return }
      const it = item(id)
      if (!it) return
      S.q = ''; qIn.value = ''; S.chip = 'all'
      root.JylliWindowsSwitches.setLane(it.lane, false)
      S.open.add(id)
      show('switches')
      const row = views.switches.querySelector(`.wn-row[data-members~="${CSS.escape(id)}"]`); if (!row) return
      row.scrollIntoView({ behavior: still() ? 'auto' : 'smooth', block: 'center' })
      row.querySelector('.wn-head').focus({ preventScroll: true })
      row.classList.remove('wn-flash'); void row.offsetWidth; row.classList.add('wn-flash')
      setTimeout(() => row.classList.remove('wn-flash'), 1600)
    }

    // ── changing things: one path for toggle, choice, batch and put-back ──
    async function gate(ids) {
      for (const id of ids) {
        const cf = root.checkSmartConflict ? await root.checkSmartConflict(id) : null
        if (cf) { try { await root.showConfirm({ title: cf.title, body: cf.body, okText: ui('conflictEngineApplyAnyway'), okStyle: cf.severity || 'warning', icon: cf.icon || 'triangle-exclamation' }) } catch (e) { return false } }
        if (root.confirmTier && !(await root.confirmTier(id))) return false
        if (root._guardLghubCheck && !(await root._guardLghubCheck(id, 'apply'))) return false
      }
      return true
    }

    async function flip(id) {
      const it = item(id); if (!it || S.phase === 'running') return
      const action = P.flipAction(it)
      if (it.status === 'drifted' || action === 'apply') {
        if (!(await gate([id]))) { paintAll(); return }
        if (root.JylliStage && root.JylliStage.shouldStage(id, 'apply')) { root.JylliStage.add(id, 'apply'); return }
        return execute([id], 'apply', { single: true })
      }
      return execute([id], 'restore', { single: true })
    }

    /** One value, several strengths: what Jylli set is restored first, so no extra value of the old choice stays behind. */
    async function choose(group, id) {
      const m = S.model; if (!m || S.phase === 'running') return
      const members = m.items.filter(i => i.group === group && !i.retired)
      const mine = members.filter(i => i.remembered === 'applied' && i.id !== id)
      if (id) {
        const it = item(id)
        if (!it || (P.isOn(it) && !mine.length)) return
        if (!(await gate([id]))) return
      }
      if (mine.length) {
        const r = await execute(mine.map(i => i.id), 'restore', { single: true, quiet: !!id })
        if (!r || !r.ok) return
      }
      if (id) return execute([id], 'apply', { single: true })
    }

    async function batch(ids, action, titleKey, notes) {
      const m = S.model; if (!m || !ids || !ids.length || S.phase === 'running') return
      const chosen = await root.JylliWindowsViews.preview(ctx, { ids, action, titleKey, notes })
      if (!chosen || !chosen.length) return
      for (const id of chosen) { const it = item(id); if (it && it.tier >= 3 && root.confirmTier && !(await root.confirmTier(id))) return }
      if (root._guardLghubCheck) for (const id of chosen) if (!(await root._guardLghubCheck(id, action))) return
      return execute(chosen, action, { single: false })
    }

    /** Everything a service answer carries. */
    function take(r) {
      if (r.model) S.model = r.model
      if (r.facts !== undefined) S.facts = r.facts
      if (r.changes) S.changes = r.changes
      if (r.quiet) S.quiet = r.quiet
      if (r.quietResult !== undefined) S.quietCompare = r.quietResult
    }

    // A repaint while a change runs disables the control that started it, so the keyboard position is remembered and given back.
    function keepFocus() {
      const a = document.activeElement
      if (!a || !host.contains(a) || !a.dataset.act) return () => {}
      const sel = ['act', 'id', 'group', 'goal'].filter(k => a.dataset[k] !== undefined && !(k === 'id' && a.dataset.group)).map(k => `[data-${k}="${CSS.escape(a.dataset[k])}"]`).join('')
      const choice = a.dataset.group ? `[data-id="${CSS.escape(a.dataset.id)}"]` : ''
      return () => {
        if (S.disposed || (document.activeElement && document.activeElement !== document.body)) return
        const f = host.querySelector(`.wn-view:not([hidden]) ${sel}${choice}`)
        if (f && !f.disabled) f.focus({ preventScroll: true })
      }
    }

    async function execute(ids, action, o = {}) {
      if (S.phase === 'running' || !ids.length) return null
      const giveBack = o.giveBack || keepFocus()
      S.phase = 'running'; S.runIds = new Set(ids); S.progress = null; S.receipt = null
      paintAll()
      const unsub = root.api.onBatchProgress ? root.api.onBatchProgress(p => { if (p && p.label === 'windows' && !S.disposed) { S.progress = p; if (S.view === 'overview') paintView() } }) : null
      let res
      try { res = await root.api.win2Run({ ids, action }) } catch (e) { res = { ok: false, error: String((e && e.message) || e) } }
      if (typeof unsub === 'function') unsub()
      S.phase = 'ready'; S.runIds = new Set()
      if (S.disposed) return res
      if (!res || !res.ok) {
        if (res && res.aborted) ctx.toast(T('rpFailT'), res.guidance || T('rpFailS'), 'err', 9000)
        else ctx.toast(T('runFailT'), (res && res.error) || T('runFailS'), 'err')
        paintAll(); giveBack(); return res
      }
      take(res); S.when = res.when; S.stale = !!res.stale; S.read = !!res.when
      const r = res.receipt
      for (const i of r.items) if (i.status === 'ok') S.flash[i.id] = i.verified === false ? 'warn' : 'ok'
      setTimeout(() => { S.flash = {}; if (!S.disposed && S.view === 'switches') paintList() }, 2200)
      if (o.single) {
        const i = r.items[0]
        if (!i || i.status !== 'ok') ctx.toast(T('failedName', { name: nameOf(ids[0]) }), (i && i.error) || T('runFailS'), 'err')
        else if (i.verified === false) ctx.toast(T('mismatchT', { name: nameOf(ids[0]) }), T('mismatchS'), 'warn', 8000)
        else if (!o.quiet && action === 'apply' && root.showUndoSnackbar) root.showUndoSnackbar(ids[0], nameOf(ids[0]), i.journalId)
        else if (!o.quiet) ctx.toast(T('restoredName', { name: nameOf(ids[0]) }), '', 'info')
      } else S.receipt = r
      await loadHistory()
      paintAll()
      giveBack()
      if (!still() && !o.single && receiptSlot.firstElementChild) receiptSlot.firstElementChild.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      return res
    }

    async function loadHistory() {
      try {
        const h = await root.api.win2History()
        if (S.disposed || !h || !h.ok) return
        S.history = h
        S.lastBatch = h.batches.find(b => b.via !== 'undo' && b.entries.some(x => !x.undone && x.via !== 'undo')) || null
      } catch (e) { /* history is optional */ }
    }

    async function undo(target, force) {
      let r = await root.api.win2Undo({ target, force: !!force })
      if (r && !r.ok && r.conflict && !force) {
        try { await root.showConfirm({ title: T('conflictT'), body: esc(T('conflictS')), okText: T('conflictOk'), okStyle: 'warning', icon: 'triangle-exclamation' }) } catch (e) { return r }
        r = await root.api.win2Undo({ target, force: true })
      }
      if (r && r.model) { take(r); S.when = r.when; S.stale = false; S.read = true }
      if (r && r.ok) { S.receipt = null; ctx.toast(T('undoneT'), '', 'ok') } else ctx.toast(T('undoFailT'), (r && r.error) || '', 'err')
      await loadHistory(); paintAll()
      return r
    }

    async function undoLast() {
      const b = S.lastBatch; if (!b) return
      try { await root.showConfirm({ title: T('undoLastT'), body: esc(T('undoLastS', { n: b.entries.filter(x => !x.undone).length })), okText: T('undoLast'), okStyle: 'warning', icon: 'rotate-left' }) } catch (e) { return }
      await undo({ batchId: b.batchId })
    }

    // ── background check and setup file ──
    async function runQuiet() {
      if (S.quietBusy) return
      S.quietBusy = true; paintAll()
      let r
      try { r = await root.api.win2Quiet() } catch (e) { r = null }
      if (S.disposed) return
      S.quietBusy = false
      if (r && r.ok) { S.quiet = r.quiet; S.quietCompare = r.result }
      else ctx.toast(T('qFailT'), T(r && r.error === 'game-running' ? 'qFailGame' : r && r.error === 'busy' ? 'qFailBusy' : 'qFailS'), 'warn')
      paintAll()
    }

    async function saveSetup() {
      let r
      try { r = await root.api.win2SetupSave() } catch (e) { r = null }
      if (r && r.ok) ctx.toast(T('suSaved', { n: r.count }), '', 'ok')
      else if (!r || !r.canceled) ctx.toast(T('suFailT'), T('suFailSave'), 'err')
    }

    async function loadSetup() {
      let r
      try { r = await root.api.win2SetupOpen() } catch (e) { r = null }
      if (S.disposed || (r && r.canceled)) return
      if (!r || !r.ok) {
        const why = { 'not-a-setup': 'suBadFile', 'too-large': 'suBadFile', newer: 'suNewer', 'not-read': 'bnUnreadT' }[r && r.error] || 'suFailLoad'
        ctx.toast(T('suFailT'), T(why), 'err'); return
      }
      const notes = []
      if (r.already) notes.push(T('suAlready', { n: r.already }))
      if (r.skipped.length) notes.push(T('suSkipped', { n: r.skipped.length }))
      if (!r.apply.length) { ctx.toast(T('suNothingT'), notes.join(' '), 'info', 8000); return }
      await batch(r.apply, 'apply', 'pvSetupTitle', notes)
    }

    // ── scan ──
    async function rescan() {
      const token = ++scanToken
      S.reading = true
      paintAll()
      let r
      try { r = await root.api.win2Scan() } catch (e) { r = null }
      if (S.disposed || token !== scanToken) return
      S.reading = false
      if (r && r.ok) { take(r); S.when = r.when; S.stale = !!r.stale; S.read = !!r.read }
      else ctx.toast(T('scanFailT'), T('scanFailS'), 'err')
      paintAll()
      if (S.pendingReveal && S.model) { const id = S.pendingReveal; S.pendingReveal = null; reveal(id) }
    }

    function scheduleRescan() {
      if (S.disposed || S.phase === 'running') return
      clearTimeout(rescanTimer)
      rescanTimer = setTimeout(() => { if (!S.disposed && S.phase !== 'running') rescan() }, 900)
    }

    // ── start ──
    paintAll()
    ;(async () => {
      try { const warm = await root.api.win2Cached(); if (!S.disposed && warm && warm.ok && !S.model) { take(warm); S.when = warm.when; S.stale = !!warm.stale; S.read = !!warm.read; paintAll() } } catch (e) { /* no warm start */ }
      loadHistory().then(() => { if (!S.disposed && S.view === 'overview') paintView() })
      rescan()
    })()
    if (root.api.onSettingsPatch) { const u = root.api.onSettingsPatch(() => scheduleRescan()); if (typeof u === 'function') unsubs.push(u) }
    const inst = {
      S, reveal, scheduleRescan,
      destroy() { S.disposed = true; clearTimeout(rescanTimer); clearTimeout(qTimer); unsubs.forEach(u => { try { u() } catch (e) { /* already gone */ } }); const V = root.JylliWindowsViews; if (V && V.closeSheet) V.closeSheet(); host.remove(); if (current === inst) current = null },
    }
    current = inst
    root.registerPageCleanup('windows-opti', () => inst.destroy())
    return inst
  }

  api.mount = mount
  api.sync = () => { if (current) current.scheduleRescan() }
  api.reveal = id => { if (current) current.reveal(id) }
  api.current = () => current
})(typeof window !== 'undefined' ? window : globalThis)
