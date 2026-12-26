'use strict'
// CPU & Memory tab: what is holding this PC's CPU and memory back? Five views (Overview, Switches, Speed check, Per game, History).
// This file owns state, actions and the lifecycle; each view is its own file (overview, switches, speed, games) and patches its own nodes.
// Engine in lib/cpumem (main.js `// ─── CPU & Memory`), pure helpers in js/cpumem/pure.js, checklist rules in lib/cpumem/limits.js.
// Sheets, receipt and row details come from js/network/views.js and its `net2` strings: T() asks `cpumem2` first, then `net2`.
// Root carries `jk nt cm`: .jk keeps the legacy #page-content resets out, .nt styles the shared sheet / receipt / details (css/network.css).
;(function (root) {
  const P = root.JylliCpuMemPure || (typeof require === 'function' ? require('./pure') : null)
  const api = { mount() {}, sync() {}, reveal() {} }
  root.JylliCpuMemPage = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const has = k => { try { const L = LANG; return !!((L[currentLang] && L[currentLang].cpumem2 && k in L[currentLang].cpumem2) || (L.en.cpumem2 && k in L.en.cpumem2)) } catch (e) { return false } }
  const T = (k, v) => root.tG(has(k) ? 'cpumem2' : 'net2', k, v)
  /** A count with a real singular: `<key>_1` when n is 1. */
  const Tn = (k, n, v) => T(n === 1 && has(k + '_1') ? k + '_1' : k, { ...v, n })
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const still = () => document.documentElement.classList.contains('motion-reduced') || document.body.classList.contains('game-live')
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e }
  const ui = k => root.tUI(k)
  const nameOf = id => (root.tName && root.tName(id)) || (root._tweakMeta && root._tweakMeta[id] && root._tweakMeta[id].name) || id
  const descOf = id => (root.tDesc && root.tDesc(id)) || ''
  const BEAT_MS = 20000, WATCH_MS = 4000
  const FRAMES_MAX = 60, FINDS_EVERY = 5
  const TONE_ORDER = { bad: 0, warn: 1, info: 2 }

  let current = null

  function mount(c) {
    if (current) current.destroy()
    const host = el('div', 'jk nt cm')
    c.appendChild(host)
    const S = { model: null, facts: null, rules: { rules: {}, pinned: {}, priority: {}, quiet: {} }, premium: false, stale: false, when: null, read: false, phase: 'ready', reading: true, q: '', chip: 'all',
      open: new Set(), receipt: null, history: null, lastBatch: null, progress: null, runIds: new Set(), flash: {}, disposed: false, view: 'overview', failed: false,
      live: 'off', frame: null, frames: [], liveFinds: [] }
    const unsubs = []
    let rescanTimer = null, beatTimer = null, watchTimer = null, frameN = 0, liveUnsub = null

    const model = () => S.model
    const item = id => (S.model ? S.model.items.find(i => i.id === id) : null)
    const base = () => (S.facts && S.facts.baseMHz) || 0
    const finds = () => [...S.liveFinds, ...((S.facts && S.facts.findings) || [])].sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone])
    const agoText = ms => { const a = P.ago(ms); return a ? T('ago_' + a.k, { n: a.n }) : '' }

    // ── frame ──
    const bar = el('div', 'cm-bar-views'); bar.dataset.tour = 'cm-views'
    const seg = root.JylliTab.seg(P.VIEWS.map(v => ({ id: v, label: T('seg_' + v), icon: P.VIEW_ICON[v] })), 'overview', id => show(id))
    bar.appendChild(seg.el)
    const bannerSlot = el('div', 'nt-banner-slot'), receiptSlot = el('div', 'nt-receipt-slot')
    const slots = Object.fromEntries(P.VIEWS.map(v => { const d = el('div', 'cm-view'); d.hidden = v !== S.view; d.dataset.view = v; return [v, d] }))
    host.append(bar, bannerSlot, receiptSlot, ...P.VIEWS.map(v => slots[v]))

    const ctx = {
      T, Tn, has, esc, el, ui, S, P, still, nameOf, descOf, host, model, item, finds, base, agoText, api: root.api,
      toast: (...a) => { try { root.toast(...a) } catch (e) { /* toast is optional */ } },
      loadHistory, undo, execute, rescan, flip,
      // a CPU priority entry has no switch id, only its journal control
      entryName: x => (x.tweakId ? nameOf(x.tweakId) : T('histPriority', { exe: String(x.control || '').replace('cpumem:priority:', '') })),
      applyRules: r => {
        const rules = r && r.rules && r.rules.rules ? r.rules : r
        if (rules) S.rules = { rules: rules.rules || {}, pinned: rules.pinned || {}, priority: rules.priority || {}, quiet: rules.quiet || {} }
      },
    }

    const views = {
      overview: root.JylliCpuMemOverview.mount(slots.overview, ctx),
      switches: root.JylliCpuMemSwitches.mount(slots.switches, ctx),
      speed: null, games: null,
    }

    function show(id) {
      S.view = id
      seg.set(id)
      for (const v of P.VIEWS) slots[v].hidden = v !== id
      if (id === 'overview') { views.overview.paint(); if (S.frame) views.overview.onFrame(S.frame) }
      else if (id === 'switches') views.switches.paint()
      else if (id === 'speed') { if (!views.speed) views.speed = root.JylliCpuMemSpeed.mount(slots.speed, ctx); views.speed.load() }
      else if (id === 'games') { if (!views.games) views.games = root.JylliCpuMemGames.mount(slots.games, ctx); views.games.load() }
      else if (id === 'history') paintHistory()
    }

    // ── paint ──
    function paintAll() {
      if (S.disposed) return
      paintBanner(); paintReceipt()
      views.overview.paint()
      if (S.view === 'switches') views.switches.paint()
      else if (S.view === 'speed' && views.speed) views.speed.paint()
      else if (S.view === 'games' && views.games) views.games.paint()
      else if (S.view === 'history') paintHistory()
    }
    function paintReceipt() { const V = root.JylliNetworkViews; if (V) V.receipt(receiptSlot, ctx) }
    function paintHistory() { const V = root.JylliNetworkViews; if (V) V.history(slots.history, ctx) }
    function paintBanner() {
      const m = model(), rows = []
      if (m && !S.read) rows.push({ tone: 'warn', icon: 'plug-circle-exclamation', t: T('bnUnreadT'), s: T('bnUnreadS'), act: 'rescan', label: T('retry') })
      else if (S.stale && !S.reading) rows.push({ tone: 'warn', icon: 'clock', t: T('bnStaleT', { when: agoText(S.when) }), s: T('bnStaleS'), act: 'rescan', label: T('retry') })
      if (S.facts && S.facts.admin === false) rows.push({ tone: 'info', icon: 'shield-halved', t: T('bnAdminT'), s: T('bnAdminS') })
      if (m && m.pendingRestart.length) rows.push({ tone: 'info', icon: 'rotate-right', t: Tn('bnRestartT', m.pendingRestart.length), s: T('bnRestartS'), act: 'reboot', label: T('restartNow') })
      bannerSlot.innerHTML = rows.map(r => `<div class="nt-banner" data-tone="${r.tone}"><span class="nt-banner-ico">${JylliIcons.svg(r.icon)}</span><span class="nt-banner-t"><b>${esc(r.t)}</b><span>${esc(r.s)}</span></span>${r.act ? `<button type="button" class="nt-sec sm" data-act="${r.act}">${esc(r.label)}</button>` : ''}</div>`).join('')
    }

    // ── events shared by the headline, banners and checklist ──
    host.addEventListener('click', e => {
      const t = e.target.closest('[data-act]')
      if (!t || !host.contains(t)) return
      // the switches view and the per-game view handle their own buttons
      if (slots.switches.contains(t) || slots.games.contains(t) || slots.speed.contains(t)) return
      switch (t.dataset.act) {
        case 'rescan': rescan(); break
        case 'recommended': batch(model().recommendedIds, 'apply', 'pvRecTitle'); break
        case 'putback': batch(model().drifted, 'apply', 'pvPutTitle'); break
        case 'reboot': if (root.genRebootNow) root.genRebootNow(); break
        case 'undolast': undoLast(); break
        case 'find': doFind(t.dataset.fid); break
        case 'reveal': reveal(t.dataset.id); break
        default: break
      }
    })

    function doFind(fid) {
      const f = finds().find(x => x.id === fid), a = f && P.actionOf(f)
      if (!a) return
      if (a.kind === 'tab') { if (root.showPage) { if (root.JylliBiosPage && a.row) root.JylliBiosPage.reveal(a.row); root.showPage('bios-tuner') } }
      else if (a.kind === 'consumers') { const p = slots.overview.querySelector('.cm-programs'); if (p) p.scrollIntoView({ behavior: still() ? 'auto' : 'smooth', block: 'center' }) }
      else if (a.kind === 'switch') { if (item(a.id)) flip(a.id) }
      else if (a.kind === 'reveal') reveal(a.id)
      else if (a.kind === 'url') { try { root.api.openExternal(a.url) } catch (e) { /* no browser */ } }
    }

    function reveal(id) {
      if (!model()) { S.pendingReveal = id; return }
      if (!item(id)) return
      show('switches')
      views.switches.reveal(id)
    }

    // ── changing things ──
    async function gate(ids) {
      for (const id of ids) {
        const cf = root.checkSmartConflict ? await root.checkSmartConflict(id) : null
        if (cf) { try { await root.showConfirm({ title: cf.title, body: cf.body, okText: ui('conflictEngineApplyAnyway'), okStyle: cf.severity || 'warning', icon: cf.icon || 'triangle-exclamation' }) } catch (e) { return false } }
        if (root.confirmTier && !(await root.confirmTier(id))) return false
        // a boot entry change on a BitLocker drive can ask for the recovery key at the next start: that is agreed to first
        const it = item(id), warn = S.facts && S.facts.bitlocker && it && (it.warn || []).find(w => w.when === 'bitlocker')
        if (warn && root.showConfirm) { try { await root.showConfirm({ title: nameOf(id), body: has(warn.key) ? T(warn.key) : ui(warn.key), okText: T('bitlockerOk'), okStyle: 'warning', icon: 'triangle-exclamation' }) } catch (e) { return false } }
      }
      return true
    }
    async function flip(id) {
      const it = item(id); if (!it || S.phase !== 'ready') return
      if (it.locked) { root.JylliSign.show(root.JylliPremiumCatalog.ofSwitch('cpumem', it.id)); return }
      const action = P.flipAction(it)
      if (it.status === 'drifted' || action === 'apply') {
        if (!(await gate([id]))) { paintAll(); return }
        if (root.JylliStage && root.JylliStage.shouldStage(id, 'apply')) { root.JylliStage.add(id, 'apply'); return }
        return execute([id], 'apply', { single: true })
      }
      return execute([id], 'restore', { single: true })
    }
    async function batch(ids, action, titleKey) {
      const m = model(); if (!m || !ids || !ids.length || S.phase !== 'ready') return
      const chosen = await root.JylliNetworkViews.preview(ctx, { ids, action, titleKey })
      if (!chosen || !chosen.length) return
      if (!(await gate(chosen))) return
      return execute(chosen, action, { single: false })
    }
    function takeSnap(res) {
      S.model = res.model; S.facts = res.facts || S.facts; S.when = res.when; S.stale = !!res.stale; S.read = !!res.read || !!res.when
      if (res.rules) S.rules = res.rules
      if (typeof res.premium === 'boolean') S.premium = res.premium
      computeLive()
    }
    async function execute(ids, action, o = {}) {
      if (S.phase !== 'ready' || !ids.length) return null
      S.phase = 'running'; S.runIds = new Set(ids); S.progress = null; S.receipt = null
      paintAll()
      const unsub = root.api.onBatchProgress ? root.api.onBatchProgress(p => { if (p && p.label === 'cpumem' && !S.disposed) { S.progress = p; views.overview.paintHead() } }) : null
      let res
      try { res = await root.api.cpumem2Run({ ids, action }) } catch (e) { res = { ok: false, error: String((e && e.message) || e) } }
      if (typeof unsub === 'function') unsub()
      S.phase = 'ready'; S.runIds = new Set()
      if (S.disposed) return res
      if (!res || !res.ok) {
        if (res && res.aborted) ctx.toast(T('rpFailT'), res.guidance || T('rpFailS'), 'err', 9000)
        else if (res && res.error === 'premium_required') { ctx.toast(T('premiumT'), T('premiumS'), 'info'); root.JylliSign.show('corePower') }
        else ctx.toast(T('runFailT'), (res && res.error) || T('runFailS'), 'err')
        paintAll(); return res
      }
      takeSnap(res)
      const r = res.receipt
      for (const i of r.items) if (i.status === 'ok') S.flash[i.id] = i.verified === false ? 'warn' : 'ok'
      setTimeout(() => { S.flash = {}; if (!S.disposed && S.view === 'switches') views.switches.paint() }, 2200)
      const name = nameOf(r.items[0] && r.items[0].id)
      if (o.single) {
        const i = r.items[0]
        if (!i || i.status !== 'ok') ctx.toast(T('failedName', { name }), (i && i.error) || T('runFailS'), 'err')
        else if (i.verified === false) ctx.toast(T('mismatchT', { name }), T('mismatchS'), 'warn', 8000)
        else if (action === 'apply' && root.showUndoSnackbar && i.journalId) root.showUndoSnackbar(i.id, name, i.journalId)
        else ctx.toast(T('restoredName', { name }), '', 'info')
      } else S.receipt = r
      await loadHistory()
      paintAll()
      if (!still() && !o.single) { const rs = receiptSlot.firstElementChild; if (rs) rs.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }
      return res
    }
    async function loadHistory() {
      try {
        const h = await root.api.cpumem2History()
        if (S.disposed || !h || !h.ok) return
        S.history = h
        S.lastBatch = h.batches.find(b => b.via !== 'undo' && b.entries.some(x => !x.undone && x.via !== 'undo')) || null
      } catch (e) { /* history is optional */ }
    }
    async function undo(target, force) {
      let r = null
      try { r = await root.api.cpumem2Undo({ target, force: !!force }) } catch (e) { r = null }
      if (r && !r.ok && r.conflict && !force) {
        try { await root.showConfirm({ title: T('conflictT'), body: esc(T('conflictS')), okText: T('conflictOk'), okStyle: 'warning', icon: 'triangle-exclamation' }) } catch (e) { return r }
        return undo(target, true)
      }
      if (S.disposed) return r
      if (r && r.model) takeSnap({ ...r, read: true })
      if (r && r.ok) { S.receipt = null; ctx.toast(T('undoneT'), '', 'ok') } else ctx.toast(T('undoFailT'), (r && r.error) || '', 'err')
      await loadHistory(); paintAll()
      return r
    }
    async function undoLast() {
      const b = S.lastBatch; if (!b) return
      try { await root.showConfirm({ title: T('undoLastT'), body: esc(Tn('undoLastS', b.entries.filter(x => !x.undone).length)), okText: T('undoLast'), okStyle: 'warning', icon: 'rotate-left' }) } catch (e) { return }
      await undo({ batchId: b.batchId })
    }

    // ── live: one frame a second while this tab is open and visible; findings re-run on the rolling window ──
    function onLive(msg) {
      if (S.disposed || !msg) return
      if (msg.rules) { scheduleRescan(); return }
      if (msg.paused) { S.live = 'paused'; views.overview.paintLive(); return }
      if (msg.resumed) { S.live = 'on'; S.frames = []; views.overview.paintLive(); return }
      if (msg.ended) { S.live = 'off'; views.overview.paintLive(); return }
      const f = msg.frame; if (!f) return
      const first = S.live !== 'on'
      S.live = 'on'
      S.frame = f; S.frames.push(f); if (S.frames.length > FRAMES_MAX) S.frames.shift()
      // nothing is drawn while another view is open: the frames are kept and painted on return
      if (S.view === 'overview') views.overview.onFrame(f)
      if (++frameN % FINDS_EVERY === 0) { computeLive(); if (S.view === 'overview') views.overview.paintLive() }
      else if (first && S.view === 'overview') views.overview.paintHead()
    }
    function computeLive() {
      const F = root.JylliCpuMemFindings
      if (!F) return
      const temp = root.JylliTelemetry && root.JylliTelemetry.value ? root.JylliTelemetry.value('cpu.temp.package') : null
      S.liveFinds = F.live(S.frames, { base: base(), cpuTemp: temp, games: (S.facts && S.facts.games) || [] })
    }
    function liveStart() {
      if (S.disposed || !root.api.cpumem2LiveStart) return
      if (!liveUnsub && root.api.onCpumem2Live) liveUnsub = root.api.onCpumem2Live(onLive)
      root.api.cpumem2LiveStart().then(r => { if (S.disposed) return; S.live = r && r.ok ? (r.paused ? 'paused' : 'on') : 'off'; views.overview.paintHead() }).catch(() => {})
      clearInterval(beatTimer); beatTimer = setInterval(() => { try { root.api.cpumem2LiveBeat() } catch (e) { /* main process gone */ } }, BEAT_MS)
    }
    function liveStop() {
      clearInterval(beatTimer); beatTimer = null
      try { root.api.cpumem2LiveStop() } catch (e) { /* already stopped */ }
      if (S.live === 'on') S.live = 'off'
    }
    const onVis = () => { if (S.disposed) return; if (document.hidden) liveStop(); else liveStart() }
    document.addEventListener('visibilitychange', onVis)

    // ── scan ──
    async function rescan() {
      if (S.disposed || S.phase !== 'ready') return
      S.reading = true; views.overview.paintHead()
      let r = null
      try { r = await root.api.cpumem2Scan() } catch (e) { r = null }
      if (S.disposed) return
      S.reading = false
      if (r && r.ok) { takeSnap(r); S.failed = false }
      else { S.failed = true; ctx.toast(T('scanFailT'), T('scanFailS'), 'err') }
      paintAll()
      if (S.pendingReveal && model()) { const id = S.pendingReveal; S.pendingReveal = null; reveal(id) }
    }
    function scheduleRescan() {
      if (S.disposed || S.phase !== 'ready') return
      clearTimeout(rescanTimer)
      rescanTimer = setTimeout(() => { if (!S.disposed && S.phase === 'ready') rescan() }, 900)
    }

    // ── start ──
    paintAll()
    ;(async () => {
      try { const warm = await root.api.cpumem2Cached(); if (!S.disposed && warm && warm.ok && !S.model) { takeSnap(warm); S.stale = true; paintAll() } } catch (e) { /* no warm start */ }
      loadHistory().then(() => { if (!S.disposed) views.overview.paintHead() })
      liveStart()
      await rescan()
    })()
    if (root.api.onSettingsPatch) { const u = root.api.onSettingsPatch(() => scheduleRescan()); if (typeof u === 'function') unsubs.push(u) }
    // The legacy hardware page shares one cleanup with the GPU and Power tabs, which does not run on a tab change: stop on our own when this tab is gone.
    watchTimer = setInterval(() => { if (!S.disposed && !host.isConnected) inst.destroy() }, WATCH_MS)
    const inst = {
      S, reveal, scheduleRescan, show,
      destroy() {
        if (S.disposed) return
        S.disposed = true; clearTimeout(rescanTimer); clearInterval(watchTimer)
        document.removeEventListener('visibilitychange', onVis)
        liveStop()
        if (typeof liveUnsub === 'function') { try { liveUnsub() } catch (e) { /* already gone */ } }
        unsubs.forEach(u => { try { u() } catch (e) { /* already gone */ } })
        for (const v of Object.values(views)) if (v) v.destroy()
        const V = root.JylliNetworkViews; if (V && V.closeSheet) V.closeSheet()
        host.remove(); if (current === inst) current = null
      },
    }
    current = inst
    root.registerPageCleanup('hardware', () => inst.destroy())
    return inst
  }

  api.mount = mount
  api.sync = () => { if (current) current.scheduleRescan() }
  api.reveal = id => { if (current) current.reveal(id) }
  api.current = () => current
})(typeof window !== 'undefined' ? window : globalThis)
