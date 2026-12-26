'use strict'
// Home: mounted by buildDashboard (js/pages/home.js). This file is the frame: the markup, the shared state, loading and clean-up.
// The sections are their own files: status.js (headline, score line, why, since your last visit), catchup.js (what to do, the run),
// play.js (games), now.js (live readings and the Timeline), legacy.js. A section repaints only when its own markup changes, and one
// failing section never blanks the others. Copy: LANG group `home2` (js/lang/home-*.js).
;(function (root) {
  if (typeof document === 'undefined') return
  const V = root.JylliHomeViews, P = root.JylliHomePure
  const { esc, ic } = V
  const H = root.JylliHome = root.JylliHome || {}
  const hasKey = k => { try { return !!((LANG[currentLang] && LANG[currentLang].home2 && k in LANG[currentLang].home2) || (LANG.en.home2 && k in LANG.en.home2)) } catch (e) { return false } }
  // one / many: a call with n = 1 (or d = 1) uses the key plus _1 when that key exists
  const T = (k, v) => tG('home2', v && (v.n === 1 || v.d === 1) && hasKey(k + '_1') ? k + '_1' : k, v)
  const A = () => root.api
  const DAY = 86400000
  const reduced = () => document.documentElement.classList.contains('motion-reduced') || document.body.classList.contains('motion-reduced') || (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v } catch { return d } },
    set(k, v) { try { localStorage.setItem(k, v) } catch { /* private window */ } },
  }

  /** Replace a host's content only when it changed; keep the keyboard focus and opened disclosures across the repaint. */
  function set(host, html) {
    if (!host || host._html === html) return
    const act = document.activeElement
    const key = act && act !== host && host.contains(act) ? act.dataset.key : null
    const open = [...host.querySelectorAll('details[open]')].map(d => d.closest('[data-step]')).filter(Boolean).map(li => li.dataset.step)
    host._html = html
    host.innerHTML = html
    for (const id of open) { const d = host.querySelector(`[data-step="${id}"] details`); if (d) d.open = true }
    if (key) { const n = host.querySelector(`[data-key="${CSS.escape(key)}"]`); if (n) n.focus({ preventScroll: true }) }
  }

  function markup(si) {
    const head = (id, title, extra) => `<header class="hm-h"><h3 id="${id}">${esc(title)}</h3>${extra || ''}</header>`
    return `
      <div class="hm-id"><div id="db-identity-card" class="hm-id-l"></div>
        <div class="hm-pop" id="hm-notes" role="region" aria-label="${esc(T('notesTitle'))}" hidden></div>
        <div class="hm-pop" id="hm-wn-pop" role="region" hidden></div></div>
      ${root.settings && root.JylliArrival && root.JylliArrival.unfinished(root.settings) ? `<div class="hm-resume"><div><b>${esc(tG('arrival', 'resumeCard'))}</b><span>${esc(tG('arrival', 'resumeSub'))}</span></div><button type="button" class="j-btn j-btn-primary j-btn-sm" data-act="resume-setup">${esc(tG('arrival', 'resumeGo'))}</button></div>` : ''}
      <section class="hm-status" id="db-hero" data-tour="home-rig" data-tone="idle" data-verify="1" aria-busy="true" aria-labelledby="hm-headline">
        <div class="hm-say">
          <h2 id="hm-headline">${esc(T('verdictLoading'))}</h2>
          <p id="hm-lead"></p>
          <div id="hm-pillars" class="hm-pillars"></div>
          <p id="hm-age" class="hm-age"></p>
        </div>
        <div class="hm-scorebox" data-tour="home-ring">
          <div class="hm-score-h"><span class="hm-score-n"><span class="hm-sr">${esc(T('dialAria'))} </span><b id="hm-score">–</b><small>/100</small></span><span id="hm-trend" class="hm-trend" data-tone="idle"></span></div>
          <div id="hm-line" class="hm-line" role="group"></div>
          <p id="hm-readout" class="hm-readout" aria-hidden="true"></p>
        </div>
      </section>
      <section class="hm-why" id="hm-why" hidden aria-label="${esc(T('whyTitle'))}"></section>
      <section class="hm-sec hm-catch" id="hm-catch" data-tour="home-moves" aria-busy="true" aria-labelledby="hm-catch-t">
        <header class="hm-h" id="hm-catch-h"><div><h3 id="hm-catch-t">${esc(T('cuTitle'))}</h3></div></header>
        <div id="hm-catch-b"><div class="hm-skel"></div></div>
        <div id="hm-needs" class="hm-needs"></div>
        <p class="hm-sr" id="hm-live" aria-live="polite"></p>
      </section>
      <section class="hm-sec" id="hm-since" aria-labelledby="hm-since-t" hidden>
        <header class="hm-h" id="hm-since-h"><h3 id="hm-since-t">${esc(T('sinceTitle'))}</h3></header>
        <ul id="hm-since-l" class="hm-since"></ul>
      </section>
      <section class="hm-sec" id="hm-play" aria-busy="true" aria-labelledby="hm-play-t">
        ${head('hm-play-t', T('playTitle'), `<button type="button" class="j-btn j-btn-ghost j-btn-sm" data-act="games" id="hm-play-more" hidden><span></span>${ic('arrow-right')}</button>`)}
        <div id="hm-play-b"><div class="hm-skel hm-skel-games"></div></div>
      </section>
      <section class="hm-sec" id="panel-util" aria-labelledby="hm-now-t">
        ${head('hm-now-t', T('nowTitle'), `<button type="button" class="j-btn j-btn-ghost j-btn-sm" data-act="now-toggle" aria-expanded="false" aria-controls="hm-tl-wrap"><span>${esc(T('nowMore'))}</span>${ic('chevron-down')}</button>`)}
        <ul class="hm-vitals">${['cpu', 'gpu', 'ram', 'temp', 'fps'].map(id => V.vital(T, { id })).join('')}</ul>
        <div id="hm-tl-wrap" class="hm-tlc" hidden>
          <p class="hm-sub">${esc(T('trLead'))}</p>
          ${V.timelineHead(T)}
          <div class="hm-lgs" id="hm-tl-lg"></div>
          <div class="hm-tl" id="hm-tl"></div>
          <p class="hm-tl-n" id="hm-tl-n"></p>
          <div class="hm-rw-d" id="hm-tl-d"></div>
        </div>
      </section>
      <section class="hm-sec" id="hm-ledger-s" aria-labelledby="hm-ledger-t" hidden>
        ${head('hm-ledger-t', T('proofTitle'), `<p>${esc(T('proofLead'))}</p>`)}
        <div id="hm-ledger"></div>
      </section>
      ${H.legacy.html(V)}
      <div class="hm-dock" id="quick-actions-row" role="group" aria-label="${esc(T('quickTitle'))}">${V.dock(T, si.isAdmin)}</div>`
  }

  let current = null
  function mount(c) {
    const S = { snap: null, remembered: false, entries: [], visit: null, whyOpen: false, disposed: false, driftAsked: false, profTries: 0 }
    const si = (typeof sysInfo !== 'undefined' && sysInfo) || {}   // a global let in index.html, so not on window
    const offs = [], timers = new Set()
    const el = document.createElement('div')
    el.className = 'jk hm'
    el.id = 'home-root'
    el.innerHTML = markup(si)
    c.appendChild(el)
    const q = s => el.querySelector(s)
    const on = (target, ev, fn, o) => { target.addEventListener(ev, fn, o); offs.push(() => target.removeEventListener(ev, fn, o)) }
    const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); if (!S.disposed) fn() }, ms); timers.add(t); return t }
    const safe = fn => { try { fn() } catch (e) { console.error('[home]', e) } }

    const agoText = ts => { if (!ts) return ''; const a = P.ago(ts, Date.now()); return a ? T(a.key, { n: a.n }) : T('agoNow') }
    const snoozed = now => { const s = settings.homeSnooze || {}; return Object.keys(s).filter(id => s[id] > now) }
    /** Every move the ranking knows right now, Concierge's included: what "do this" acts on. */
    function movesNow() {
      const f = S.snap && S.snap.facts
      if (!f) return null
      const cg = settings.concierge || {}, now = Date.now()
      const conc = cg.hidden ? [] : (cg.moves || []).filter(m => !JylliConcierge.isDone(m, settings)).map(m => ({ ...m, kind: 'concierge' }))
      return JylliHomeMoves.rank({ ...f, now, concierge: conc, dismissed: [...(cg.dismissed || []), ...snoozed(now)], done: cg.done || [] })
    }
    /** The catch-up list: the same candidates main builds its steps from (no Concierge), plus Concierge's under "needs you". */
    function planNow() {
      const f = S.snap && S.snap.facts
      if (!f) return null
      const now = Date.now()
      const plan = JylliHomeQueue.plan({ moves: JylliHomeMoves.rank({ ...f, now, dismissed: snoozed(now) }).all, facts: f })
      const extra = (movesNow().all || []).filter(m => m.kind === 'concierge')
      return { ...plan, needs: plan.needs.concat(extra) }
    }
    const copyOf = m => {
      const c0 = P.moveCopy(m), vars = P.moveVars(m)
      if (!c0.group) return { title: c0.title, why: c0.why }
      const one = c0.group === 'home2' && vars && vars.n === 1 && hasKey(c0.titleKey + '_1')
      return { title: tG(c0.group, one ? c0.titleKey + '_1' : c0.titleKey, vars), why: tG(c0.group, c0.whyKey, vars) }
    }

    const ctx = {
      el, q, S, T, A, V, P, set, on, store, later, agoText, movesNow, planNow, copyOf, reduced, sysInfo: si,
      settings: () => settings,
      locale: () => (settings.language === 'fi' ? 'fi-FI' : 'en-GB'),
      disposed: () => S.disposed,
      confirm: async o => { try { return !!(await showConfirm(o)) } catch { return false } },
      refresh: () => refresh(),
      changed: () => { now.loadHistory(); play.load() },
      repaintStatus: () => safe(status.paint),
      paintLedger: () => safe(paintLedger),
    }
    const status = H.status(ctx), catchup = H.catchup(ctx), play = H.play(ctx), now = H.now(ctx)

    // ── recent changes ──
    function lastBatchUndoable() {
      const b = S.snap && S.snap.proof && S.snap.proof.lastBatchId
      const id = b || (settings.aom_last_run && settings.aom_last_run.batchId)
      if (!id) return null
      const es = S.entries.filter(e => e.batchId === id)
      return es.length && !es.some(e => e.undoneBy) ? id : null
    }
    function paintLedger() {
      const L = S.snap && S.snap.proof
      const html = L && L.hasProof ? V.ledger(T, L, !!lastBatchUndoable()) : ''
      q('#hm-ledger-s').hidden = !html
      set(q('#hm-ledger'), html)
    }
    async function undoLast() {
      const id = lastBatchUndoable()
      if (!id) return
      const ok = await ctx.confirm({ title: T('undoTitle'), body: T('undoLastBody'), okText: T('undo'), okStyle: 'warning', icon: 'rotate-left' })
      if (!ok) return
      let r = null
      try { r = await A().aoUndo({ batchId: id }) } catch {}
      if (!r || !r.ok) root.toast(T('undo'), T(r && r.conflict ? 'undoConflict' : 'undoFailed'), 'err')
      await refresh(); now.loadHistory()
    }

    // the sidebar dot: shown while the Index is below 70
    function paintNavDot(idx) {
      const nav = document.querySelector('[data-page="dashboard"]')
      if (!nav) return
      const ex = nav.querySelector('.health-score-badge')
      if (idx.score == null || idx.score >= 70) { if (ex) ex.remove(); return }
      const b = ex || document.createElement('span')
      b.className = 'health-score-badge'
      b.dataset.tone = idx.score < 55 ? 'danger' : 'warn'
      b.title = T('navDot')
      b.setAttribute('role', 'img')
      b.setAttribute('aria-label', T('navDot'))
      if (!ex) nav.appendChild(b)
    }

    function paintAll() {
      const idx = S.snap.index
      safe(status.paint); safe(catchup.paint); safe(paintLedger); safe(now.syncEvents)
      root._lastHealthScore = idx.score == null ? 0 : idx.score
      safe(() => paintNavDot(idx))
      safe(() => JylliTelemetry.applyToDom())
    }
    function paintFail() {
      const hero = q('#db-hero')
      hero.dataset.verify = '0'; hero.removeAttribute('aria-busy')
      q('#hm-headline').textContent = T('verdictFail')
      q('#hm-lead').textContent = T('failLead')
      q('#hm-catch').removeAttribute('aria-busy')
      set(q('#hm-catch-b'), `${V.empty('triangle-exclamation', T('failEyebrow'), T('failLead'))}<div class="hm-cu-f">${V.btn('retry', T('retry'), { cls: 'j-btn-primary', icon: 'arrows-rotate', key: 'retry' })}</div>`)
    }

    // ── data ──
    let refreshing = null, again = false
    function refresh() {
      if (refreshing) { again = true; return refreshing }
      refreshing = (async () => {
        do {
          again = false
          try {
            const r = await A().home2Snapshot()
            if (S.disposed) return
            if (r && r.ok) { S.snap = r; S.remembered = false; paintAll(); followUps() }
            else if (!S.snap) paintFail()
          } catch { if (!S.snap && !S.disposed) paintFail() }
        } while (again && !S.disposed)
      })().finally(() => { refreshing = null })
      return refreshing
    }
    // Things that complete the picture in the background: the hardware profile (Tuned) and a drift check (are the applied tweaks still there?).
    function followUps() {
      const f = S.snap.facts
      if (!f.profiled && ++S.profTries <= 8) later(refresh, 15000)
      const any = f.tuned ? f.tuned.applied : Object.keys(settings).some(k => k.startsWith('tweak_') && settings[k] === 'applied')
      if (!S.driftAsked && !f.game && any && (!f.driftCheckedAt || f.now - f.driftCheckedAt > DAY)) {
        S.driftAsked = true
        A().home2Drift().then(() => { if (!S.disposed) refresh() }).catch(() => {})
      }
    }
    let soon = null
    const refreshSoon = () => { clearTimeout(soon); timers.delete(soon); soon = later(refresh, 1200) }

    // ── actions ──
    const dockRun = async (b, fn) => {
      if (b.getAttribute('aria-busy') === 'true') return
      b.setAttribute('aria-busy', 'true')
      try { await fn() } catch { /* the action reports its own result */ }
      b.removeAttribute('aria-busy')
    }
    const acts = {
      ...H.legacy.acts, ...status.acts, ...catchup.acts, ...play.acts, ...now.acts,
      retry: () => { q('#hm-headline').textContent = T('verdictLoading'); refresh(); play.load() },
      'undo-last': undoLast,
      rp: b => dockRun(b, async () => { await quickCreateRP(); await refresh() }),
      ram: () => quickCleanRam(),                 // disables its own button (#btn-ram-clean) while it runs
      dns: b => dockRun(b, quickFlushDNS),
      temp: b => dockRun(b, quickClearTemp),
      specs: () => refreshSpecs(),
      'resume-setup': () => root.startOnboarding(),
    }
    on(el, 'click', e => {
      const b = e.target.closest('[data-act]')
      if (!b || !el.contains(b)) { if (!e.target.closest('.hm-pop')) status.closePops(); return }
      const fn = acts[b.dataset.act]
      if (fn) safe(() => fn(b))
    })
    on(el, 'keydown', e => { if (e.key === 'Escape') status.escape() })

    // ── start ──
    safe(() => H.legacy.init())
    safe(status.paintIdentity)
    safe(now.start)
    safe(() => JylliTelemetry.applyToDom())
    ;(async () => {                      // remembered values first, verified in place when the fresh snapshot lands
      try { const r = await A().home2Cached(); if (!S.disposed && !S.snap && r && r.last) { S.snap = r.last; S.remembered = true; paintAll() } } catch {}
    })()
    refresh().then(() => {
      if (S.disposed || !S.snap) return
      catchup.load()
      status.loadVisit()
      if (!S.snap.facts.diag && !S.snap.facts.legacy) A().home2Legacy().then(() => { if (!S.disposed) refresh() }).catch(() => {})
    })
    play.load()
    now.loadHistory()

    // 1 Hz: the uptime and the live readings; nothing while the window is hidden
    const tick = setInterval(() => {
      if (S.disposed || document.hidden) return
      safe(() => {
        const up = root.JylliTelemetry ? JylliTelemetry.value('sys.uptime') : null, upEl = q('#db-identity-uptime')
        if (upEl && typeof up === 'number') upEl.textContent = fmtUptime(Math.floor(up))
        now.tick()
      })
    }, 1000)

    const api = A()
    const sub = (name, fn) => { try { if (typeof api[name] === 'function') { const off = api[name](fn); if (typeof off === 'function') offs.push(off) } } catch {} }
    const gameChange = started => d => { now.pin({ kind: 'game', t: Date.now(), started, name: d && d.name }); refreshSoon(); later(play.load, 1500) }
    sub('onSettingsPatch', refreshSoon)
    sub('onAutoSnapshotDone', () => { now.pin({ kind: 'restore', t: Date.now() }); refreshSoon() })
    sub('onSessionSaved', () => { refreshSoon(); later(play.load, 1500) })
    sub('onGameDetected', gameChange(true))
    sub('onGameExited', gameChange(false))
    sub('onTierUpdate', () => { refreshSoon(); later(play.load, 1500) })
    sub('onTwinTelemetry', now.ingest)
    sub('onAriaFpsTick', now.fpsTick)
    sub('onHome2RunProgress', catchup.onProgress)
    on(document, 'visibilitychange', () => { if (!document.hidden) refreshSoon() })

    current = { refresh: () => { if (!S.disposed) refreshSoon() } }
    registerPageCleanup('dashboard', () => {
      S.disposed = true
      current = null
      clearInterval(tick)
      timers.forEach(clearTimeout)
      offs.forEach(f => { try { f() } catch {} })
      now.destroy()
    })
  }

  root.JylliHomePage = { mount, refresh: () => current && current.refresh() }
})(typeof window !== 'undefined' ? window : globalThis)
