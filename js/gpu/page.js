'use strict'
// GPU tab: what is holding this graphics card back, what should be changed, and did it help? Six views (Overview, Switches, Speed & power, Per game,
// Monitors, History). This file owns state, actions and the lifecycle; each view is its own file (overview, switches, speed, games, display) and patches
// its own nodes. Engine in lib/gpu (main.js `// ─── GPU`), pure helpers in js/gpu/pure.js, checklist rules in lib/gpu/limits.js.
// Sheets, receipt, row details and history come from js/network/views.js and its `net2` strings: T() asks `gpu2` first, then `net2`.
// Root carries `jk nt gp`: .jk keeps the legacy #page-content resets out, .nt styles the shared sheet / receipt / details (css/network.css).
;(function (root) {
  const P = root.JylliGpuPure || (typeof require === 'function' ? require('./pure') : null)
  const api = { mount() {}, sync() {}, reveal() {} }
  root.JylliGpuPage = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const has = k => { try { const L = LANG; return !!((L[currentLang] && L[currentLang].gpu2 && k in L[currentLang].gpu2) || (L.en.gpu2 && k in L.en.gpu2)) } catch (e) { return false } }
  const T = (k, v) => root.tG(has(k) ? 'gpu2' : 'net2', k, v)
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
    const host = el('div', 'jk nt gp')
    c.appendChild(host)
    const S = { model: null, facts: null, premium: false, stale: false, when: null, read: false, phase: 'ready', reading: true, q: '', chip: 'all',
      open: new Set(), receipt: null, history: null, lastBatch: null, progress: null, runIds: new Set(), flash: {}, disposed: false, view: 'overview', failed: false,
      live: 'off', frame: null, frames: [], liveFinds: [], findKey: '', tests: [], sweep: null, games: null, gamesLoading: false, gamesError: false, writing: false, played: null }
    const unsubs = []
    let rescanTimer = null, beatTimer = null, watchTimer = null, frameN = 0, liveUnsub = null

    const model = () => S.model
    const item = id => (S.model ? S.model.items.find(i => i.id === id) : null)
    const limits = () => (S.facts && S.facts.limits) || {}
    const finds = () => [...S.liveFinds, ...((S.facts && S.facts.findings) || [])].sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone])
    const agoText = ms => { const a = P.ago(ms); return a ? T('ago_' + a.k, { n: a.n }) : '' }
    const lastTest = () => S.tests.find(t => t.ok && (!S.facts || !S.facts.gpu || t.gpu === S.facts.gpu.name)) || null

    // ── frame ──
    const bar = el('div', 'gp-bar-views'); bar.dataset.tour = 'gp-views'
    const seg = root.JylliTab.seg(P.VIEWS.map(v => ({ id: v, label: T('seg_' + v), icon: P.VIEW_ICON[v] })), 'overview', id => show(id))
    bar.appendChild(seg.el)
    const bannerSlot = el('div', 'nt-banner-slot'), receiptSlot = el('div', 'nt-receipt-slot')
    const slots = Object.fromEntries(P.VIEWS.map(v => { const d = el('div', 'gp-view'); d.hidden = v !== S.view; d.dataset.view = v; return [v, d] }))
    host.append(bar, bannerSlot, receiptSlot, ...P.VIEWS.map(v => slots[v]))

    const ctx = {
      T, Tn, has, esc, el, ui, S, P, still, nameOf, descOf, host, model, item, finds, agoText, lastTest, api: root.api, root,
      toast: (...a) => { try { root.toast(...a) } catch (e) { /* toast is optional */ } },
      loadHistory, undo, execute, rescan, flip, setHags, setDriver, setCard, loadGames, loadTests,
      take: res => { takeSnap(res); paintAll() },
      refreshAll: () => paintAll(),
      onTested: () => { views.overview.paintChecks() },
      entryName,
    }

    const views = {
      overview: root.JylliGpuOverview.mount(slots.overview, ctx),
      switches: null, speed: null, games: null, monitors: null,
    }

    function show(id) {
      S.view = id
      seg.set(id)
      for (const v of P.VIEWS) slots[v].hidden = v !== id
      if (id === 'overview') views.overview.paint()
      else if (id === 'switches') { if (!views.switches) views.switches = root.JylliGpuSwitches.mount(slots.switches, ctx); loadGames(); views.switches.paint() }
      else if (id === 'speed') { if (!views.speed) views.speed = root.JylliGpuSpeed.mount(slots.speed, ctx); views.speed.load() }
      else if (id === 'games') { if (!views.games) views.games = root.JylliGpuPerGame.mount(slots.games, ctx); views.games.load() }
      else if (id === 'monitors') { if (!views.monitors) views.monitors = root.JylliGpuDisplay.mount(slots.monitors, ctx); else views.monitors.paint() }
      else if (id === 'history') paintHistory()
    }

    // ── paint ──
    function paintAll() {
      if (S.disposed) return
      paintBanner(); paintReceipt()
      views.overview.paint()
      paintView()
    }
    /** The view on screen, when it is not the overview. */
    function paintView() {
      if (S.disposed) return
      if (S.view === 'switches' && views.switches) views.switches.paint()
      else if (S.view === 'speed' && views.speed) views.speed.paint()
      else if (S.view === 'games' && views.games) views.games.paint()
      else if (S.view === 'monitors' && views.monitors) views.monitors.paint()
      else if (S.view === 'history') paintHistory()
    }
    function paintReceipt() { const V = root.JylliNetworkViews; if (V) V.receipt(receiptSlot, ctx) }
    function paintHistory() { const V = root.JylliNetworkViews; if (V) V.history(slots.history, ctx) }
    function paintBanner() {
      const m = model(), rows = []
      if (m && !S.read) rows.push({ tone: 'warn', icon: 'plug-circle-exclamation', t: T('bnUnreadT'), s: T('bnUnreadS'), act: 'rescan', label: T('retry') })
      else if (S.stale && !S.reading) rows.push({ tone: 'warn', icon: 'clock', t: T('bnStaleT', { when: agoText(S.when) }), s: T('bnStaleS'), act: 'rescan', label: T('retry') })
      if (m && m.pendingRestart.length) rows.push({ tone: 'info', icon: 'rotate-right', t: Tn('bnRestartT', m.pendingRestart.length), s: T('bnRestartS'), act: 'reboot', label: T('restartNow') })
      bannerSlot.innerHTML = rows.map(r => `<div class="nt-banner" data-tone="${r.tone}"><span class="nt-banner-ico">${JylliIcons.svg(r.icon)}</span><span class="nt-banner-t"><b>${esc(r.t)}</b><span>${esc(r.s)}</span></span><button type="button" class="nt-sec sm" data-act="${r.act}">${esc(r.label)}</button></div>`).join('')
    }

    /** A journal entry without a switch id, as History names it. */
    function entryName(x) {
      if (x.tweakId) return nameOf(x.tweakId)
      const c = String(x.control || ''), d = x.detail || {}
      const n = v => (v == null ? '?' : v)
      if (c === 'gpu-power-limit') return T('histPower', { from: n(d.from), to: n(d.to) })
      if (c.startsWith('gpu2:display:')) return T('histDisplay', { monitor: T('dispMonitor', { n: (/DISPLAY(\d+)/.exec(c) || [])[1] || 1 }), from: n(d.from), to: n(d.to) })
      if (c === 'gpu2:hags') return T('histHags')
      if (c.startsWith('gpu2:card:')) { const g = S.games && S.games.games.find(x2 => c === 'gpu2:card:' + x2.id); return g ? T('histCard', { game: g.name }) : T('histCardAny') }
      if (c.startsWith('gpu2:driver:')) { const name = T('set_' + (d.key || c.split(':').pop())); return d.game ? T('histDriverGame', { name, game: d.game }) : T('histDriver', { name }) }
      return c
    }

    // ── events shared by the headline, banners and checklist ──
    host.addEventListener('click', e => {
      const t = e.target.closest('[data-act]')
      if (!t || !host.contains(t)) return
      // the other views handle their own buttons
      if (['switches', 'speed', 'games', 'monitors', 'history'].some(v => slots[v].contains(t))) return
      switch (t.dataset.act) {
        case 'rescan': rescan(); break
        case 'recommended': batch(model().recommendedIds, 'apply', 'pvRecTitle'); break
        case 'putback': batch(model().drifted, 'apply', 'pvPutTitle'); break
        case 'reboot': if (root.genRebootNow) root.genRebootNow(); break
        case 'undolast': undoLast(); break
        case 'find': doFind(t.dataset.fid); break
        case 'view': show(t.dataset.view); break
        default: break
      }
    })

    function doFind(fid) {
      const f = finds().find(x => x.id === fid), a = f && P.actionOf(f)
      if (!a) return
      if (a.kind === 'tab') { if (root.showPage) { if (root.JylliBiosPage && a.row) root.JylliBiosPage.reveal(a.row); root.showPage('bios-tuner') } }
      else if (a.kind === 'view') show(a.view)
      else if (a.kind === 'switch') { if (item(a.id)) flip(a.id) }
      else if (a.kind === 'reveal') reveal(a.id)
      else if (a.kind === 'windows') { if (root.showPage) root.showPage('windows-opti'); if (root.JylliWindowsPage) root.JylliWindowsPage.reveal(a.id) }
      else if (a.kind === 'url') { try { root.api.openExternal(a.url) } catch (e) { /* no browser */ } }
    }

    function reveal(id) {
      if (!model()) { S.pendingReveal = id; return }
      if (!item(id)) return
      show('switches')
      views.switches.reveal(id)
    }

    // ── changing switches ──
    async function gate(ids) {
      for (const id of ids) {
        const cf = root.checkSmartConflict ? await root.checkSmartConflict(id) : null
        if (cf) { try { await root.showConfirm({ title: cf.title, body: cf.body, okText: ui('conflictEngineApplyAnyway'), okStyle: cf.severity || 'warning', icon: cf.icon || 'triangle-exclamation' }) } catch (e) { return false } }
        if (root.confirmTier && !(await root.confirmTier(id))) return false
      }
      return true
    }
    async function flip(id) {
      const it = item(id); if (!it || S.phase !== 'ready') return
      if (it.locked) { if (root.JylliPremium) root.JylliPremium.open(); return }
      const action = P.flipAction(it)
      if (it.status === 'drifted' || action === 'apply') {
        if (!(await gate([id]))) { paintAll(); return }
        if (root.JylliStage && root.JylliStage.shouldStage(id, 'apply')) { root.JylliStage.add(id, 'apply'); return }
        return execute([id], 'apply', { single: true })
      }
      return execute([id], 'restore', { single: true })
    }
    /** Hardware scheduling: 'default' removes the override, 'on' / 'off' set it. All three wait for a restart. */
    async function setHags(v) {
      const h = S.facts && S.facts.hags
      if (!h || h.set === v || S.phase !== 'ready') return
      if (v !== 'default') {
        const id = v === 'on' ? 'gpu-hwsch' : 'gpu-hags-off', it = item(id)
        if (!it) return
        if (it.locked) { if (root.JylliPremium) root.JylliPremium.open(); return }
        if (!(await gate([id]))) return
        return execute([id], 'apply', { single: true })
      }
      let r = null
      try { r = await root.api.gpu2HagsDefault() } catch (e) { r = null }
      if (S.disposed) return
      if (r && r.ok) { takeSnap(r); ctx.toast(T('hagsDefaultT'), T('bnRestartS'), 'ok') } else ctx.toast(T('runFailT'), (r && r.error) || T('runFailS'), 'err')
      await loadHistory(); paintAll()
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
      if (typeof res.premium === 'boolean') S.premium = res.premium
      computeLive()
    }
    async function execute(ids, action, o = {}) {
      if (S.phase !== 'ready' || !ids.length) return null
      S.phase = 'running'; S.runIds = new Set(ids); S.progress = null; S.receipt = null
      paintAll()
      const unsub = root.api.onBatchProgress ? root.api.onBatchProgress(p => { if (p && p.label === 'gpu' && !S.disposed) { S.progress = p; views.overview.paintHead() } }) : null
      let res
      try { res = await root.api.gpu2Run({ ids, action }) } catch (e) { res = { ok: false, error: String((e && e.message) || e) } }
      if (typeof unsub === 'function') unsub()
      S.phase = 'ready'; S.runIds = new Set()
      if (S.disposed) return res
      if (!res || !res.ok) {
        if (res && res.aborted) ctx.toast(T('rpFailT'), res.guidance || T('rpFailS'), 'err', 9000)
        else if (res && res.error === 'premium_required') { ctx.toast(T('premiumT'), T('premiumS'), 'info'); if (root.JylliPremium) root.JylliPremium.open() }
        else ctx.toast(T('runFailT'), (res && res.error) || T('runFailS'), 'err')
        paintAll(); return res
      }
      takeSnap(res)
      const r = res.receipt
      for (const i of r.items) if (i.status === 'ok') S.flash[i.id] = i.verified === false ? 'warn' : 'ok'
      setTimeout(() => { S.flash = {}; if (!S.disposed && S.view === 'switches' && views.switches) views.switches.paint() }, 2200)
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

    // ── driver settings and the card each game uses ──
    async function write(call) {
      if (S.writing) return
      S.writing = true; paintView()
      let r = null
      try { r = await call() } catch (e) { r = null }
      S.writing = false
      if (S.disposed) return
      if (r && r.ok) {
        S.games = r
        if (!r.unchanged) { try { root.JylliSound.play('apply') } catch (e) { /* no sound */ } ctx.toast(T('setDoneT'), T('setDoneS'), 'ok') }
        await loadHistory()
      } else {
        const code = String((r && r.error) || 'failed').replace(/-/g, '_')
        ctx.toast(T('setFailT'), T(has('setErr_' + code) ? 'setErr_' + code : 'setErr_failed'), 'err', 8000)
        if (r && r.error === 'premium_required' && root.JylliPremium) root.JylliPremium.open()
        await loadGames(true)
      }
      views.overview.paintChecks(); paintView()
    }
    async function setDriver(scope, key, choice) {
      if (scope === 'all' && key === 'powerMode' && choice === 'max') {
        try { await root.showConfirm({ title: T('maxAllT'), body: esc(T('maxAllS')), okText: T('maxAllOk'), okStyle: 'warning', icon: 'triangle-exclamation' }) } catch (e) { paintView(); return }
      }
      return write(() => root.api.gpu2DriverSet({ scope, key, choice }))
    }
    function setCard(id, card) { return write(() => root.api.gpu2CardSet({ id, card })) }

    async function loadGames(force) {
      if (S.gamesLoading || (S.games && !force) || !root.api.gpu2Games) return
      S.gamesLoading = true; S.gamesError = false
      paintView()
      let r = null
      try { r = await root.api.gpu2Games() } catch (e) { r = null }
      S.gamesLoading = false
      if (S.disposed) return
      if (r && r.ok) S.games = r; else S.gamesError = true
      views.overview.paintChecks(); paintView()
    }
    async function loadPlayed() {
      let r = null
      try { r = await root.api.gpu2Played() } catch (e) { r = null }
      if (S.disposed) return
      S.played = r && r.ok ? r.games : []
      views.overview.paintPlayed()
      if (S.view === 'games' && views.games) views.games.paint()
    }
    async function loadTests() {
      let r = null
      try { r = await root.api.gpu2Tests() } catch (e) { r = null }
      if (S.disposed || !r || !r.ok) return
      S.tests = r.tests || []; S.sweep = r.sweep || null
    }

    async function loadHistory() {
      try {
        const h = await root.api.gpu2History()
        if (S.disposed || !h || !h.ok) return
        S.history = h
        S.lastBatch = h.batches.find(b => b.via !== 'undo' && b.entries.some(x => !x.undone && x.via !== 'undo')) || null
      } catch (e) { /* history is optional */ }
    }
    async function undo(target, force) {
      let r = null
      try { r = await root.api.gpu2Undo({ target, force: !!force }) } catch (e) { r = null }
      if (r && !r.ok && r.conflict && !force) {
        try { await root.showConfirm({ title: T('conflictT'), body: esc(T('conflictS')), okText: T('conflictOk'), okStyle: 'warning', icon: 'triangle-exclamation' }) } catch (e) { return r }
        return undo(target, true)
      }
      if (S.disposed) return r
      if (r && r.model) takeSnap({ ...r, read: true })
      if (r && r.ok) { S.receipt = null; ctx.toast(T('undoneT'), '', 'ok') } else ctx.toast(T('undoFailT'), (r && r.error) || '', 'err')
      await loadHistory()
      if (S.games) await loadGames(true)        // an undo can change a driver setting or a game's card
      paintAll()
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
      const speed = () => { if (S.view === 'speed' && views.speed) views.speed.paint() }
      if (msg.paused) { S.live = 'paused'; views.overview.paintHead(); views.overview.paintLive(); speed(); return }
      if (msg.resumed) { S.live = 'on'; S.frames = []; views.overview.paintHead(); views.overview.paintLive(); speed(); return }
      if (msg.ended) { S.live = 'off'; views.overview.paintHead(); views.overview.paintLive(); return }
      const f = msg.frame; if (!f) return
      const first = S.live !== 'on'
      S.live = 'on'
      S.frame = f; S.frames.push(f); if (S.frames.length > FRAMES_MAX) S.frames.shift()
      // nothing is drawn while another view is open: the frames are kept and painted on return
      if (S.view === 'overview') views.overview.onFrame(f)
      else if (S.view === 'speed' && views.speed) views.speed.onFrame(f)
      if (++frameN % FINDS_EVERY === 0) {
        computeLive()
        if (S.view === 'overview') { views.overview.paintChecks(); views.overview.paintHead() }
      } else if (first && S.view === 'overview') views.overview.paintHead()
    }
    function computeLive() {
      const F = root.JylliGpuFindings
      if (F) S.liveFinds = F.live(S.frames, { facts: limits() })
    }
    function liveStart() {
      if (S.disposed || !root.api.gpu2LiveStart) return
      if (!liveUnsub && root.api.onGpu2Live) liveUnsub = root.api.onGpu2Live(onLive)
      root.api.gpu2LiveStart().then(r => { if (S.disposed) return; S.live = r && r.ok ? (r.paused ? 'paused' : 'on') : 'off'; views.overview.paintHead() }).catch(() => {})
      clearInterval(beatTimer); beatTimer = setInterval(() => { try { root.api.gpu2LiveBeat() } catch (e) { /* main process gone */ } }, BEAT_MS)
    }
    function liveStop() {
      clearInterval(beatTimer); beatTimer = null
      try { root.api.gpu2LiveStop() } catch (e) { /* already stopped */ }
      if (S.live === 'on') S.live = 'off'
    }
    const onVis = () => {
      if (S.disposed) return
      if (document.hidden) { if (views.speed) views.speed.aborted('hidden'); liveStop() } else liveStart()
    }
    document.addEventListener('visibilitychange', onVis)

    // ── scan ──
    async function rescan() {
      if (S.disposed || S.phase !== 'ready') return
      S.reading = true; views.overview.paintHead()
      let r = null
      try { r = await root.api.gpu2Scan() } catch (e) { r = null }
      if (S.disposed) return
      S.reading = false
      if (r && r.ok) { takeSnap(r); S.failed = false }
      else { S.failed = true; ctx.toast(T('scanFailT'), T('scanFailS'), 'err') }
      paintAll()
      // two graphics chips: the checklist row about games needs what each game is set to
      if (S.facts && S.facts.gpu && S.facts.gpu.hybrid) loadGames()
      if (S.pendingReveal && model()) { const id = S.pendingReveal; S.pendingReveal = null; reveal(id) }
    }
    function scheduleRescan() {
      if (S.disposed || S.phase !== 'ready') return
      clearTimeout(rescanTimer)
      rescanTimer = setTimeout(() => { if (!S.disposed && S.phase === 'ready') rescan() }, 900)
    }

    // ── start ──
    const on = (name, fn) => { if (root.api[name]) { const u = root.api[name](fn); if (typeof u === 'function') unsubs.push(u) } }
    on('onGpu2Test', ev => { if (ev && ev.phase === 'abort' && views.speed) views.speed.aborted(ev.reason) })
    on('onGpu2Sweep', ev => {
      if (!ev) return
      if (ev.phase === 'abort' && views.speed) views.speed.aborted(ev.reason)
      if (ev.phase === 'restore-failed' || ev.restored === false) ctx.toast(T('fiRestoreT'), T('stop_restore_failed'), 'err', 12000)
    })
    on('onGpu2Display', ev => { if (views.monitors) views.monitors.onEvent(ev) })
    on('onSessionSaved', () => loadPlayed())
    on('onSettingsPatch', () => scheduleRescan())
    paintAll()
    ;(async () => {
      try { const warm = await root.api.gpu2Cached(); if (!S.disposed && warm && warm.ok && !S.model) { takeSnap(warm); S.stale = true; paintAll() } } catch (e) { /* no warm start */ }
      loadHistory().then(() => { if (!S.disposed) views.overview.paintHead() })
      loadTests().then(() => { if (!S.disposed) views.overview.paintChecks() })
      loadPlayed()
      liveStart()
      await rescan()
    })()
    // The legacy hardware page shares one cleanup with the CPU and Power tabs, which does not run on a tab change: stop on our own when this tab is gone.
    watchTimer = setInterval(() => { if (!S.disposed && !host.isConnected) inst.destroy() }, WATCH_MS)
    const inst = {
      S, reveal, scheduleRescan, show,
      destroy() {
        if (S.disposed) return
        S.disposed = true; clearTimeout(rescanTimer); clearInterval(watchTimer)
        document.removeEventListener('visibilitychange', onVis)
        for (const v of Object.values(views)) if (v) v.destroy()
        liveStop()
        if (typeof liveUnsub === 'function') { try { liveUnsub() } catch (e) { /* already gone */ } }
        unsubs.forEach(u => { try { u() } catch (e) { /* already gone */ } })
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
