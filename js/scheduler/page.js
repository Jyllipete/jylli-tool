'use strict'
// Scheduler tab "Rhythm": routines, the week ahead, what each run really did. Engine: lib/scheduler (main.js `// ─── Scheduler`).
// Root carries `jk nt sd` (reuses the shared nt- buttons / chips / banners / switch / sheet). This file owns state, events, timers and focus.
;(function (root) {
  const api = { mount() {} }
  root.JylliSchedulerPage = api
  if (typeof document === 'undefined') return

  const P = root.JylliSchedulerPure, V = root.JylliSchedulerViews
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e }
  const toast = (...a) => { try { root.toast(...a) } catch (e) { /* toast is optional */ } }
  // LANG / currentLang are page-level lets, not window properties: read them as globals.
  const hasKey = k => { try { const D = LANG[currentLang] && LANG[currentLang].sched2; return !!((D && k in D) || (LANG.en.sched2 && k in LANG.en.sched2)) } catch (e) { return false } }
  const T = (k, v) => root.tG('sched2', v && v.n === 1 && hasKey(k + '_1') ? k + '_1' : k, v)
  const locale = () => { try { return currentLang === 'fi' ? 'fi-FI' : undefined } catch (e) { return undefined } }
  const FRESH_MS = 15000, PAINT_EVERY = 30000, RUN_POLL_MS = 3000, RUN_GIVE_UP_MS = 11 * 60000
  let current = null

  function mount(c) {
    if (current) current.destroy()
    const host = el('div', 'jk nt sd')
    c.appendChild(host)
    const S = { snap: null, failed: false, loadedAt: 0, sel: new Set(), menu: null, pending: new Set(), running: new Map(), flash: null, busy: false, disposed: false }
    const ctx = { T, esc, P, S, locale }
    const unsubs = []
    let tickTimer = null, pollTimer = null, reloadTimer = null, flashTimer = null, dueTimer = null, dueFor = null, paintedAt = 0, pressing = false, sheetOpen = false
    const setHtml = (n, h) => { if (n.__h === h) return false; n.__h = h; n.innerHTML = h; return true }

    const banners = el('div', 'nt-banner-slot')
    const stage = el('section', 'sd-stage')
    const hero = el('div', 'sd-hero'), week = el('div', 'sd-week')
    stage.append(hero, week)
    const finds = el('div', 'sd-finds')
    const listCard = el('section', 'sd-list'); listCard.id = 'sd-routines'
    const listHead = el('header', 'sd-list-h')
    const headSlot = el('div', 'sd-head-slot')
    const compose = el('button', 'nt-cta sm', `<i class="fa fa-plus" aria-hidden="true"></i>${esc(T('newBtn'))}`); compose.type = 'button'; compose.id = 'sd-compose'; compose.dataset.act = 'new'
    listHead.append(headSlot, compose)
    const listBody = el('div', 'sd-list-body')
    listCard.append(listHead, listBody)
    const foot = el('footer', 'sd-foot', `<p><i class="fa fa-circle-info" aria-hidden="true"></i>${esc(T('footNote'))}</p>
      <button type="button" class="nt-sec sm" data-act="rescan"><i class="fa fa-arrows-rotate" aria-hidden="true"></i>${esc(T('rescan'))}</button>`)
    const live = el('div', 'sd-sr'); live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite')
    host.append(banners, stage, finds, listCard, foot, live)
    const say = msg => { live.textContent = ''; setTimeout(() => { live.textContent = msg }, 30) }
    const routine = id => (S.snap ? S.snap.routines.find(r => r.id === id) : null)
    const nameOf = id => V.nameOf(ctx, id)
    const errText = r => {
      const code = r && r.error
      const base = code && hasKey('r_' + code) ? T('r_' + code) : T('r_failed')
      const why = r && (r.reason || (r.failed && r.failed[0] && r.failed[0].reason))
      return why && (code === 'register_failed' || code === 'start_failed' || code === 'not_confirmed') ? base + ' (' + why + ')' : base
    }

    // ── paint ──
    /** Repaints without losing the keyboard's place: the same control is focused again if its element was replaced. */
    function keepFocus(fn) {
      const a = document.activeElement
      const key = a && a !== compose && host.contains(a) ? { box: [stage, finds, listCard, banners].find(n => n.contains(a)), act: a.dataset.act, id: a.dataset.id, fid: a.dataset.fid, sel: a.dataset.sel, label: a.getAttribute('aria-label') } : null
      fn()
      if (!key || !key.box || key.box.contains(document.activeElement)) return
      const attr = (n, v) => (v == null ? '' : `[data-${n}="${CSS.escape(v)}"]`)
      const q = key.sel != null ? attr('sel', key.sel) : key.act ? attr('act', key.act) + attr('id', key.id) + attr('fid', key.fid) : null
      if (!q) return
      const found = [...key.box.querySelectorAll(q)]
      // A switch's label flips with its state (Pause / Resume), so the label only breaks ties.
      const n = found.find(x => x.getAttribute('aria-label') === key.label) || found[0]
      if (n && !n.disabled) n.focus({ preventScroll: true })
    }
    function paint() {
      if (S.disposed) return
      keepFocus(paintAll)
    }
    function paintAll() {
      paintedAt = Date.now()
      setHtml(banners, V.banners(ctx))
      stage.dataset.tone = V.stageTone(ctx)
      stage.dataset.state = !S.snap && !S.failed ? 'scan' : S.running.size ? 'run' : 'ready'
      stage.dataset.empty = S.snap && !S.snap.routines.length ? '1' : '0'
      setHtml(hero, V.hero(ctx))
      week.hidden = !S.snap
      setHtml(week, S.snap ? V.week(ctx) : '')
      const f = V.findings(ctx); finds.hidden = !f; setHtml(finds, f)
      drawList()
      compose.disabled = !S.snap
    }
    function drawList() {
      setHtml(headSlot, V.listHead(ctx))
      setHtml(listBody, V.list(ctx))
    }
    const paintList = () => keepFocus(drawList)

    // ── data ──
    function adopt(snap) {
      if (!snap || !snap.ok || !snap.routines) return false
      S.snap = snap; S.failed = false; S.loadedAt = Date.now()
      const ids = new Set(snap.routines.map(r => r.id))
      for (const id of [...S.sel]) if (!ids.has(id)) S.sel.delete(id)
      if (S.menu && !ids.has(S.menu)) S.menu = null
      for (const id of snap.watching || []) if (ids.has(id) && !S.running.has(id)) S.running.set(id, Date.now())
      return true
    }
    async function load({ force = false, quiet = false } = {}) {
      if (S.disposed) return
      if (!S.snap) { S.failed = false; paint() }
      let r = null
      try { r = await root.api.sched2Scan({ force }) } catch (e) { r = null }
      if (S.disposed) return
      if (!adopt(r)) {
        S.failed = !S.snap
        if (!quiet && S.snap) toast(T('title'), T('failT'), 'warn')
        paint(); return
      }
      // A run we started has ended when neither the service nor Windows reports it any more (the event may have been missed).
      for (const [id, at] of [...S.running]) {
        const x = routine(id)
        if (!x || (!x.running && !(r.watching || []).includes(id) && Date.now() - at > 2000) || Date.now() - at > RUN_GIVE_UP_MS) finishRun(id)
      }
      paint(); schedulePoll(); scheduleTick()
    }

    function schedulePoll() {
      clearTimeout(pollTimer)
      if (S.running.size && !S.disposed) pollTimer = setTimeout(() => load({ force: true, quiet: true }), RUN_POLL_MS)
    }
    function scheduleTick() {
      clearTimeout(tickTimer)
      if (S.disposed) return
      const next = S.snap && S.snap.summary.next
      tickTimer = setTimeout(tick, P.tickDelay(next ? next.at : null, Date.now()))
    }
    function tick() {
      if (S.disposed) return
      if (!document.hidden && host.isConnected && S.snap) {
        for (const n of host.querySelectorAll('[data-count]')) {
          const at = Number(n.dataset.count)
          n.textContent = at <= Date.now() ? T('dueNow') : V.left(ctx, at)
          // A run that was due has happened: read again shortly, once per due time.
          if (at <= Date.now() && dueFor !== at) { dueFor = at; clearTimeout(dueTimer); dueTimer = setTimeout(() => load({ force: true, quiet: true }), 20000) }
        }
        if (Date.now() - paintedAt >= PAINT_EVERY && !pressing && !S.menu) paint()
      }
      scheduleTick()
    }

    async function finishRun(id, info) {
      if (!S.running.has(id)) return
      const startedAt = S.running.get(id)
      S.running.delete(id)
      let receipt = info && info.receipt
      if (!receipt) {
        try { const h = await root.api.sched2History({ id }); receipt = h && h.ok && h.runs[0] && h.runs[0].at >= startedAt - 5000 ? h.runs[0] : null } catch (e) { receipt = null }
      }
      if (S.disposed) return
      const name = nameOf(id)
      let msg, tone = 'ok'
      if (info && info.phase === 'timeout') { msg = T('tTimeout', { name }); tone = 'info' } else if (!receipt) {
        const x = routine(id)
        msg = x && x.failing ? T('tDoneFail', { name }) : T('tDoneNoRecord', { name }); tone = x && x.failing ? 'err' : 'info'
      } else if (receipt.status === 'failed') { msg = T('tDoneFail', { name }); tone = 'err' } else if (receipt.status === 'skipped') { msg = T(receipt.reason === 'game' ? 'tDoneGame' : 'tDoneSkip', { name }); tone = 'info' } else msg = receipt.freed ? T('tDone', { name, freed: P.fmtBytes(receipt.freed) }) : T('tDonePlain', { name })
      toast(T('title'), msg, tone, 7000, receipt ? { action: { label: T('hist'), onClick: () => openHistory(id) } } : undefined)
      say(msg)
      flash(id)
      load({ force: true, quiet: true })
    }
    function flash(id) {
      S.flash = id; paintList()
      clearTimeout(flashTimer); flashTimer = setTimeout(() => { S.flash = null; if (!S.disposed) paintList() }, 2200)
    }
    function show(id) {
      flash(id)
      const row = listBody.querySelector(`.sd-row[data-id="${CSS.escape(id)}"]`)
      if (!row) return
      row.scrollIntoView({ block: 'center', behavior: document.body.classList.contains('game-live') || document.documentElement.classList.contains('motion-reduced') ? 'auto' : 'smooth' })
      const b = row.querySelector('[data-act="run"]'); if (b && !b.disabled) b.focus({ preventScroll: true })
    }

    // ── changes ──
    /** One change at a time; the service reads it back and the page shows only what that read says. */
    async function change(ids, call, okMsg) {
      if (S.busy) { toast(T('title'), T('r_busy'), 'info'); return null }
      S.busy = true; ids.forEach(i => S.pending.add(i)); paintList()
      let r = null
      try { r = await call() } catch (e) { r = { ok: false, error: 'failed', reason: String((e && e.message) || e) } }
      S.busy = false; ids.forEach(i => S.pending.delete(i))
      if (S.disposed) return r
      if (r && r.snapshot) adopt(r.snapshot)
      if (r && r.ok) { const m = typeof okMsg === 'function' ? okMsg(r) : okMsg; toast(T('title'), m, 'ok'); say(m) } else { const m = errText(r); toast(T('title'), m, 'err', 9000); say(m) }
      paint(); scheduleTick()
      return r
    }
    const toggle = (ids, on) => change(ids, () => root.api.sched2Toggle({ ids, on }), r => T(on ? 'tResumed' : 'tPaused', { n: r.changed.length, name: nameOf(r.changed[0]) }))
    async function remove(ids) {
      const one = ids.length === 1 ? nameOf(ids[0]) : null
      try { await root.showConfirm({ title: one ? T('delT', { name: one }) : T('delTn', { n: ids.length }), body: esc(T(one ? 'delB' : 'delBn')), okText: T('delOk'), okStyle: 'danger', icon: 'fa-trash' }) } catch (e) { return }
      const r = await change(ids, () => root.api.sched2Remove({ ids }), x => T('tRemoved', { n: x.changed.length, name: one || '' }))
      if (r && r.ok) { ids.forEach(i => S.sel.delete(i)); paint() }
    }
    async function run(id) {
      if (S.running.has(id)) return
      const name = nameOf(id)
      S.running.set(id, Date.now()); paint()
      let r = null
      try { r = await root.api.sched2Run({ id }) } catch (e) { r = null }
      if (S.disposed) return
      if (!r || !r.ok) { S.running.delete(id); toast(T('title'), errText(r), 'err', 9000); paint(); return }
      say(T('tStarted', { name })); toast(T('title'), T('tStarted', { name }), 'info', 2500)
      schedulePoll()
    }
    const upgrade = id => change([id], () => root.api.sched2Upgrade({ id }), () => T('tUpgraded')).then(r => { if (r && r.id) show(r.id) })
    async function amend(id, patch) {
      const x = routine(id)
      if (!x) return
      const d = P.draft(x)
      const spec = { ...P.specOf({ ...d, when: { ...d.when, ...(patch.when || {}) }, opts: { ...d.opts, ...(patch.opts || {}) } }), ack: true }
      const r = await change([id], () => root.api.sched2Update({ id, spec }), T('tSaved'))
      if (r && r.ok) flash(id)
    }
    function fix(fid) {
      const f = S.snap && S.snap.findings.find(x => x.id === fid)
      if (!f || !f.fix) return
      const id = f.fix.id, x = routine(id)
      switch (f.fix.act) {
        case 'history': openHistory(id); break
        case 'wake': amend(id, { opts: { wake: true } }); break
        case 'weekly': amend(id, { when: { kind: 'weekly', days: [0], every: 1, time: (x && x.when.time) || '04:00' } }); break
        case 'daily': amend(id, { when: { kind: 'daily', time: (x && x.when.time) || '03:00' } }); break
        case 'upgrade': upgrade(id); break
        case 'pause': toggle([id], false); break
        case 'show': show(id); break
        default: break
      }
    }
    async function dismiss(fid) {
      let r = null
      try { r = await root.api.sched2Dismiss({ id: fid }) } catch (e) { r = null }
      if (r && r.ok) { adopt(r.snapshot); paint() }
    }
    async function ack() {
      let r = null
      try { r = await root.api.sched2Ack() } catch (e) { r = null }
      if (r && r.ok) { adopt(r.snapshot); paint() }
    }

    // ── sheets ──
    async function openHistory(id) {
      const x = routine(id), N = root.JylliNetworkViews
      if (!x || !N || !N.openSheet) return
      let data = null
      try { data = await root.api.sched2History({ id }) } catch (e) { data = null }
      if (S.disposed) return
      if (!data || !data.ok) { toast(T('title'), errText(data), 'warn'); return }
      const { wrap, p } = N.openSheet({ el, T, esc }, V.history(ctx, x, data), T('histT'))
      wrap.classList.add('sd-sheetwrap'); sheetOpen = true
      p.then(() => { sheetOpen = false })
      const close = wrap.querySelector('[data-close].nt-sec'); if (close) close.focus()
    }

    function openComposer(mode, from) {
      const N = root.JylliNetworkViews
      if (!S.snap || !N || !N.openSheet) return
      const editId = mode === 'edit' ? from.id : null
      let d = P.draft(from)
      // Unavailable steps (wrong GPU) are never carried into a new routine.
      const usable = new Set(S.snap.steps.filter(s => s.available).map(s => s.id))
      if (mode !== 'edit') d.steps = d.steps.filter(s => usable.has(s))
      d.ack = mode === 'edit' && S.snap.steps.some(s => s.lane === 'permanent' && d.steps.includes(s.id))
      if (mode === 'dup' && d.label) d.label = T('copyOf', { name: d.label }).slice(0, 60)
      const { wrap, p } = N.openSheet({ el, T, esc }, V.composer(ctx, mode), T(mode === 'edit' ? 'cmpEdit' : 'cmpNew'))
      wrap.classList.add('sd-sheetwrap', 'sd-wide'); sheetOpen = true
      const $ = q => wrap.querySelector(q), $$ = q => [...wrap.querySelectorAll(q)]
      const preview = $('[data-preview]'), errEl = $('[data-err]'), save = $('[data-save]'), nameIn = $('[data-name]'), timeIn = $('[data-time]'), ackIn = $('[data-ack]')
      let pv = null, pvTimer = null, seq = 0, saving = false, closed = false, serverErr = ''
      nameIn.value = d.label; timeIn.value = d.when.time; ackIn.checked = d.ack

      function sync({ ask = true } = {}) {
        for (const b of $$('[data-step]')) b.setAttribute('aria-pressed', String(d.steps.includes(b.dataset.step)))
        for (const b of $$('[data-set]')) b.setAttribute('aria-pressed', String(String(d.when[b.dataset.set]) === b.dataset.v))
        for (const b of $$('[data-day]')) b.setAttribute('aria-pressed', String(d.when.days.includes(Number(b.dataset.day))))
        for (const b of $$('[data-opt]')) b.setAttribute('aria-checked', String(!!d.opts[b.dataset.opt]))
        for (const n of $$('[data-for]')) n.hidden = !n.dataset.for.split(' ').includes(d.when.kind)
        const timed = d.when.kind === 'hourly' || d.when.kind === 'daily' || d.when.kind === 'weekly'
        for (const n of $$('[data-cond="wake"],[data-cond="catchUp"]')) n.hidden = !timed
        for (const b of $$('[data-starter]')) { const s = S.snap.starters.find(x => x.id === b.dataset.starter); b.setAttribute('aria-pressed', String(!!s && s.steps.join() === d.steps.join() && s.when.kind === d.when.kind)) }
        nameIn.placeholder = d.steps.length ? P.defaultName(T, d.steps, d.when) : T('namePh')
        const permanent = S.snap.steps.some(s => s.lane === 'permanent' && d.steps.includes(s.id))
        $('[data-ack-row]').hidden = !permanent
        if (!permanent) { d.ack = false; ackIn.checked = false }
        const problems = P.problems(d, S.snap.steps)
        const msg = serverErr || (problems.length && problems[0] !== 'ack' ? T('r_' + problems[0]) : '')   // the tick box says what is missing
        errEl.hidden = !msg; errEl.textContent = msg; errEl.dataset.soft = serverErr ? '0' : '1'
        save.disabled = saving || !!problems.length
        preview.innerHTML = V.preview(ctx, d, pv)
        if (!ask) return
        clearTimeout(pvTimer)
        const mine = ++seq
        pvTimer = setTimeout(async () => {
          let r = null
          try { r = await root.api.sched2Preview({ spec: P.specOf(d) }) } catch (e) { r = null }
          if (closed || mine !== seq) return
          pv = r && r.ok ? r : null
          if (pv) preview.innerHTML = V.preview(ctx, d, pv)
        }, 180)
      }
      // The old preview is wrong as soon as the steps or the kind of schedule change; smaller edits keep it until the new one arrives.
      const edit = fn => { const before = d.steps.join() + '|' + d.when.kind; fn(); serverErr = ''; if (before !== d.steps.join() + '|' + d.when.kind) pv = null; sync() }

      wrap.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b || b.disabled || saving) return
        if (b.dataset.step) edit(() => { const id = b.dataset.step; d.steps = d.steps.includes(id) ? d.steps.filter(x => x !== id) : S.snap.steps.map(s => s.id).filter(s => d.steps.includes(s) || s === id) })
        else if (b.dataset.set) edit(() => { d.when[b.dataset.set] = b.dataset.set === 'kind' ? b.dataset.v : Number(b.dataset.v) })
        else if (b.dataset.day != null) edit(() => { const n = Number(b.dataset.day); d.when.days = d.when.days.includes(n) ? d.when.days.filter(x => x !== n) : [...d.when.days, n].sort((x, y) => x - y) })
        else if (b.dataset.opt) edit(() => { d.opts[b.dataset.opt] = !d.opts[b.dataset.opt] })
        else if (b.dataset.starter) {
          const s = S.snap.starters.find(x => x.id === b.dataset.starter)
          if (s) edit(() => { const label = d.label; d = P.draft(s); d.label = label; timeIn.value = d.when.time })
        } else if (b.hasAttribute('data-save')) commit()
      })
      nameIn.addEventListener('input', () => edit(() => { d.label = nameIn.value }))
      timeIn.addEventListener('input', () => edit(() => { d.when.time = timeIn.value }))
      ackIn.addEventListener('change', () => edit(() => { d.ack = ackIn.checked }))
      nameIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (!save.disabled) commit() } })

      async function commit() {
        if (saving || P.problems(d, S.snap.steps).length) return
        saving = true; serverErr = ''; save.disabled = true
        save.querySelector('span').textContent = T('saving'); save.querySelector('i').className = 'fa fa-spinner fa-spin'
        const spec = P.specOf(d)
        let r = null
        try { r = editId ? await root.api.sched2Update({ id: editId, spec }) : await root.api.sched2Create({ spec }) } catch (e) { r = { ok: false, error: 'failed', reason: String((e && e.message) || e) } }
        saving = false
        if (S.disposed) return
        if (r && r.snapshot) adopt(r.snapshot)
        if (r && r.ok) {
          if (!closed) N.closeSheet()
          const name = nameOf(r.id)
          const msg = editId ? T('tSaved') : T('tCreated', { name })
          toast(T('title'), msg, 'ok'); say(msg); paint(); scheduleTick(); show(r.id)
          return
        }
        const first = r && r.errors && Object.values(r.errors)[0]
        serverErr = first ? T('r_' + first) : errText(r)
        paint()
        if (closed) { toast(T('title'), serverErr, 'err', 9000); return }
        save.querySelector('span').textContent = T(editId ? 'save' : 'create'); save.querySelector('i').className = 'fa fa-check'
        sync({ ask: false })
      }
      p.then(() => { closed = true; sheetOpen = false; clearTimeout(pvTimer) })
      sync()
      const first = $('[data-starter]') || $('[data-step]:not([disabled])'); if (first) first.focus()
    }

    // ── events ──
    function onClick(e) {
      const b = e.target.closest('[data-act]')
      if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true') return
      const act = b.dataset.act, id = b.dataset.id
      if (act !== 'menu' && S.menu) { S.menu = null; if (act !== 'delete') paintList() }
      switch (act) {
        case 'new': openComposer('new'); break
        case 'starter': openComposer('new', S.snap.starters.find(s => s.id === id)); break
        case 'edit': { const x = routine(id); if (x) openComposer('edit', x); break }
        case 'duplicate': { const x = routine(id); if (x) openComposer('dup', x); break }
        case 'history': openHistory(id); break
        case 'delete': paintList(); remove([id]); break
        case 'run': run(id); break
        case 'toggle': toggle([id], b.getAttribute('aria-checked') !== 'true'); break
        case 'menu': { S.menu = S.menu === id ? null : id; paintList(); const m = listBody.querySelector('.sd-menu button'); if (m) m.focus(); break }
        case 'upgrade': upgrade(id); break
        case 'show': show(id); break
        case 'open-restore': root.showPage('restore-points'); break
        case 'fix': fix(b.dataset.fid); break
        case 'dismiss': dismiss(b.dataset.fid); break
        case 'ack': ack(); break
        case 'rescan': load({ force: true }); break
        case 'relaunch': root.api.relaunchAdmin && root.api.relaunchAdmin(); break
        case 'select-all': S.snap.routines.forEach(r => S.sel.add(r.id)); paintList(); break
        case 'bulk-clear': S.sel.clear(); paintList(); break
        case 'bulk-pause': toggle([...S.sel], false); break
        case 'bulk-resume': toggle([...S.sel], true); break
        case 'bulk-delete': remove([...S.sel]); break
        default: break
      }
    }
    host.addEventListener('click', onClick)
    host.addEventListener('change', e => {
      const c = e.target.closest('[data-sel]'); if (!c) return
      if (c.checked) S.sel.add(c.dataset.sel); else S.sel.delete(c.dataset.sel)
      paintList()
    })
    const outside = e => { if (S.menu && !e.target.closest('.sd-menu,[data-act="menu"]')) { S.menu = null; paintList() } }
    const escape = e => {
      if (e.key !== 'Escape' || !S.menu || sheetOpen) return
      const id = S.menu; S.menu = null; paintList()
      const b = listBody.querySelector(`[data-act="menu"][data-id="${CSS.escape(id)}"]`); if (b) b.focus()
    }
    const release = () => setTimeout(() => { pressing = false }, 0)
    const onFocus = () => { if (!S.disposed && host.isConnected && Date.now() - S.loadedAt > FRESH_MS) load({ force: true, quiet: true }) }
    host.addEventListener('pointerdown', () => { pressing = true })
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape)
    document.addEventListener('pointerup', release); document.addEventListener('pointercancel', release)
    root.addEventListener('focus', onFocus)

    // ── lifecycle ──
    unsubs.push(root.api.onSched2Changed ? root.api.onSched2Changed(() => { if (S.busy) return; clearTimeout(reloadTimer); reloadTimer = setTimeout(() => load({ quiet: true }), 500) }) : null)
    unsubs.push(root.api.onSched2Run ? root.api.onSched2Run(d => { if (d && d.id && d.phase !== 'running') finishRun(d.id, d) }) : null)
    const obj = {
      destroy() {
        S.disposed = true
        clearTimeout(tickTimer); clearTimeout(pollTimer); clearTimeout(reloadTimer); clearTimeout(flashTimer); clearTimeout(dueTimer)
        for (const u of unsubs) { try { u && u() } catch (e) { /* already gone */ } }
        document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape)
        document.removeEventListener('pointerup', release); document.removeEventListener('pointercancel', release)
        root.removeEventListener('focus', onFocus)
        if (sheetOpen && root.JylliNetworkViews) root.JylliNetworkViews.closeSheet()
        host.remove()
        if (current === obj) current = null
      },
    }
    current = obj
    paint()
    load()
    return obj
  }

  api.mount = mount
})(typeof window !== 'undefined' ? window : globalThis)
