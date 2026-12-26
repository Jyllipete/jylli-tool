'use strict'
// Latency tab "Cadence": a seismograph of the longest driver routine each second, the drivers responsible, and recordings that can be
// compared before and after a change. Engine in lib/latency (main.js `// ─── Latency`), pure helpers in js/latency/pure.js, HTML in
// views.js, the chart in seismo.js. The page reads only; the sheets come from js/network/views.js. Root carries `jk nt lt`.
;(function (root) {
  const api = { mount() {}, current: () => null }
  root.JylliLatencyPage = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const BEAT_MS = 20000
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const T = (k, v) => root.tG('latency2', k, v)
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e }
  const still = () => document.documentElement.classList.contains('motion-reduced') || document.body.classList.contains('game-live')
  const lsGet = k => { try { return localStorage.getItem(k) } catch (e) { return null } }
  const lsSet = (k, v) => { try { localStorage.setItem(k, v) } catch (e) { /* storage may be unavailable */ } }
  const toast = (...a) => { try { root.toast(...a) } catch (e) { /* a toast is optional */ } }

  // ── morph: update the DOM in place, so a value that changes every second never steals focus or restarts a hover ──
  function morph(node, html) {
    if (node.__html === html) return
    node.__html = html
    const t = document.createElement('template'); t.innerHTML = html
    morphChildren(node, t.content)
  }
  function morphChildren(from, to) {
    const next = [...to.childNodes]
    const keyed = new Map()
    for (const n of from.childNodes) if (n.nodeType === 1 && n.dataset.key) keyed.set(n.dataset.key, n)
    next.forEach((n, i) => {
      let cur = from.childNodes[i] || null
      if (n.nodeType === 1 && n.dataset.key) {
        const known = keyed.get(n.dataset.key)
        if (!known) { from.insertBefore(n, cur); return }
        if (known !== cur) from.insertBefore(known, cur)
        cur = known
      }
      if (!cur) { from.appendChild(n); return }
      if (cur.nodeType !== n.nodeType || cur.nodeName !== n.nodeName) { from.replaceChild(n, cur); return }
      if (n.nodeType !== 1) { if (cur.nodeValue !== n.nodeValue) cur.nodeValue = n.nodeValue; return }
      for (const a of [...cur.attributes]) if (!n.hasAttribute(a.name)) cur.removeAttribute(a.name)
      for (const a of n.attributes) if (cur.getAttribute(a.name) !== a.value) cur.setAttribute(a.name, a.value)
      morphChildren(cur, n)
    })
    while (from.childNodes.length > next.length) from.removeChild(from.lastChild)
  }

  let current = null

  function mount(c) {
    if (current) current.destroy()
    if (!root.settings || !root.settings.isPremium) return root.JylliPremium.build(c, 'latency')
    const P = root.JylliLatencyPure, V = root.JylliLatencyViews, Se = root.JylliLatencySession, bridge = root.api
    const x = { T, esc, P, D: root.JylliLatencyDrivers, F: root.JylliLatencyFindings, valid: P.validFile, minCompare: Se.MIN_COMPARE_SECONDS }
    const savedDur = lsGet('jt_lat_dur')
    const S = { view: 'now', live: 'starting', fatal: null, frames: [], report: null, capture: null, duration: savedDur === 'open' ? null : P.DURATIONS.includes(Number(savedDur)) ? Number(savedDur) : 10,
      auto: false, hz: 0, sessions: null, detail: null, compare: null, openId: null, timer: null, showAll: false, busy: false, disposed: false }
    const unsubs = []
    let beatTimer = null, frameReq = 0, liveChart = null, detailChart = null, order = [], loadToken = 0

    // ── frame ──
    const host = el('div', 'jk nt lt')
    c.appendChild(host)
    const bar = el('div', 'nt-bar lt-bar')
    const seg = root.JylliTab.seg([{ id: 'now', label: T('seg_now'), icon: 'wave-square' }, { id: 'sessions', label: T('seg_sessions'), icon: 'clock-rotate-left' }], S.view, id => show(id))
    seg.el.dataset.tour = 'lt-views'
    const pill = el('span', 'lt-live'); pill.setAttribute('role', 'status')
    bar.append(seg.el, pill)
    const recSlot = el('div', 'nt-banner-slot lt-rec-slot')
    const views = { now: el('div', 'nt-view'), sessions: el('div', 'nt-view') }
    views.sessions.hidden = true
    host.append(bar, recSlot, views.now, views.sessions)

    const stage = el('section', 'nt-stage lt-stage')
    const head = el('div', 'lt-head'), verdictEl = el('div', 'nt-verdict'), readoutEl = el('div', 'lt-readout')
    verdictEl.setAttribute('aria-live', 'polite')
    head.append(verdictEl, readoutEl)
    const chartEl = el('div', 'lt-chart'); chartEl.dataset.tour = 'lt-chart'
    const legendEl = el('div', 'lt-legend-slot'), statsEl = el('div', 'lt-stats'), footEl = el('p', 'lt-foot')
    stage.append(head, chartEl, legendEl, statsEl, footEl)

    const card = (cls, titleKey, subKey) => {
      const s = el('section', 'nt-card ' + cls)
      s.innerHTML = `<div class="nt-card-h"><div><b>${esc(T(titleKey))}</b>${subKey ? `<span>${esc(T(subKey))}</span>` : ''}</div></div><div class="lt-card-b"></div>`
      return { el: s, body: s.querySelector('.lt-card-b') }
    }
    const cul = card('lt-cul', 'culT', 'culS'), spk = card('lt-spk', 'recentT'), fnd = card('lt-fnd', 'findT'), cor = card('lt-cor', 'coresT', 'coresS'), tim = card('lt-tim', 'timerT', 'timerS')
    cul.el.dataset.tour = 'lt-culprits'; fnd.el.dataset.tour = 'lt-findings'
    const culList = el('div', 'lt-culprits'), culEmpty = el('div'), culMore = el('button', 'nt-link lt-more'); culMore.type = 'button'; culMore.dataset.act = 'show-all'; culMore.hidden = true
    cul.body.append(culList, culEmpty, culMore)
    const grid = el('div', 'lt-grid'), colA = el('div', 'lt-col'), colB = el('div', 'lt-col')
    colA.append(cul.el, spk.el, cor.el); colB.append(fnd.el, tim.el); grid.append(colA, colB)
    views.now.append(stage, grid)

    const sesTop = el('div', 'lt-ses')
    const recCard = el('section', 'nt-card lt-recorder'); recCard.dataset.tour = 'lt-recorder'
    const listCard = card('lt-list', 'listT', 'listS')
    sesTop.append(recCard, listCard.el)
    const detailHost = el('div', 'lt-detail'); detailHost.hidden = true
    views.sessions.append(sesTop, detailHost)

    liveChart = root.JylliLatencySeismo.mount(chartEl, {
      T, still,
      axis: f => (f === 1 ? T('axisNow') : T('axisAgo', { time: P.clock(P.WINDOW * (1 - f)) })),
      pointLabel: pt => pointHtml(pt, V.ago(x, Date.now() - pt.t)),
    })
    function pointHtml(pt, when) {
      const row = (cls, name, us, file) => `<span class="${cls}">${name} <b>${esc(V.dur(x, us))}</b>${file != null && us != null ? ' · ' + esc(V.nameOf(x, file)) : ''}</span>`
      let body = ''
      if (pt.d == null && pt.i == null) {
        const s = pt.s == null ? null : Array.isArray(pt.s) ? pt.s[0] + pt.s[1] : pt.s
        body = `<span class="d">${esc(T('legShare'))} <b>${esc(P.pctText(s, root.currentLang))}</b></span>`
      } else body = row('d', 'DPC', pt.d, pt.d ? pt.dd : null) + row('i', 'ISR', pt.i, pt.i ? pt.id : null)
      return `<em>${esc(when)}</em>${body}`
    }

    // ── painting ──
    function show(id) {
      S.view = id
      seg.set(id)
      for (const k of Object.keys(views)) views[k].hidden = k !== id
      if (id === 'now') { paintNow(); liveChart.redraw() }
      else { paintSessions(); if (detailChart) detailChart.redraw() }
    }
    function schedule() {
      if (frameReq || S.disposed) return
      frameReq = requestAnimationFrame(() => { frameReq = 0; paint() })
    }
    function paint() {
      if (S.disposed) return
      paintBar(); paintBanners()
      if (S.view === 'now') paintNow()
    }
    function paintBar() {
      const state = S.fatal ? 'off' : S.live
      pill.dataset.state = state
      morph(pill, `<i></i>${esc(T('live_' + state))}${state === 'on' && S.report ? `<small>${esc(P.clock(S.report.seconds))}</small>` : ''}`)
      const btn = seg.el.querySelector('[data-id="sessions"]')
      let badge = btn.querySelector('.lt-badge')
      const n = S.sessions ? S.sessions.length : 0
      if (n && !badge) { badge = el('i', 'lt-badge'); btn.appendChild(badge) }
      if (badge) { badge.textContent = String(n); badge.hidden = !n }
    }
    function paintBanners() {
      const cap = S.capture
      if (cap) {
        const p = P.progress(cap, Date.now())
        const title = cap.tag.type === 'game' ? T('bnRecGame', { game: cap.tag.game }) : T('bnRec')
        const time = p.total ? T('bnRecOf', { time: P.clock(p.elapsed), total: P.clock(p.total) }) : P.clock(p.elapsed)
        const sub = !cap.seconds ? T('recKeeps') : cap.traced ? T('bnRecS', { us: V.dur(x, Math.max(cap.dpcUs, cap.isrUs)) }) : T('bnRecCounters')
        morph(recSlot, `<div class="nt-banner lt-rec" data-tone="info"><span class="lt-rec-dot" aria-hidden="true"></span><span class="nt-banner-t"><b>${esc(title)} · <span class="mono">${esc(time)}</span></b><span>${esc(sub)}</span></span><button type="button" class="nt-cta sm" data-act="stop"${S.busy ? ' disabled' : ''}>${JylliIcons.svg('stop')}${esc(T('stop'))}</button>${p.total ? `<span class="lt-rec-bar"><i style="width:${p.pct.toFixed(1)}%"></i></span>` : ''}</div>`)
      } else morph(recSlot, '')
    }

    function paintNow() {
      const r = S.report
      const h = V.headline(x, S)
      verdictEl.dataset.tone = h.tone
      stage.dataset.state = S.fatal ? 'fail' : r && r.verdict.id !== 'waiting' ? 'ready' : 'scan'
      const counters = !!(r && !r.traced && r.seconds >= x.F.T.MIN_SECONDS)
      const canRetry = counters && !(r.trace && r.trace.reason === 'not-admin')
      const record = S.capture
        ? `<button type="button" class="nt-sec" data-act="view-sessions">${JylliIcons.svg('clock-rotate-left')}${esc(T('seeRecordings'))}</button>`
        : `<button type="button" class="${canRetry ? 'nt-sec' : 'nt-cta'}" data-act="record-sheet" ${root.JylliSign.attrs('latency')}>${root.JylliSign.mark('latency', 'j-ic')}${esc(T('recordCta'))}</button>`
      const actions = S.fatal || (S.live === 'off' && !document.hidden)
        ? `<button type="button" class="nt-cta" data-act="retry">${JylliIcons.svg('rotate-right')}${esc(T('retry'))}</button>`
        : (canRetry ? `<button type="button" class="nt-cta" data-act="retry">${JylliIcons.svg('rotate-right')}${esc(T('retry'))}</button>` : '') + record + (S.sessions && S.sessions.length && !S.capture ? `<button type="button" class="nt-sec" data-act="view-sessions">${JylliIcons.svg('code-compare')}${esc(T('compareCta'))}</button>` : '')
      morph(verdictEl, `<span class="nt-eyebrow"><span class="nt-dot"></span>${esc(h.eyebrow)}</span><h2 class="nt-title" data-sg-home>${root.JylliSign.tag('latency', { cls: 'sg-lg' })} ${esc(h.title)}</h2><p class="nt-lead">${esc(h.lead)}</p><div class="nt-actions">${actions}</div>`)
      readoutEl.dataset.tone = h.tone
      readoutEl.hidden = !h.readout
      morph(readoutEl, h.readout ? `<span class="lt-ro-k">${esc(h.readout.label)}</span><b class="lt-ro-v mono">${h.readout.value}</b><span class="lt-ro-s">${esc(h.readout.sub)}</span>` : '')
      grid.hidden = !!S.fatal && !r
      morph(legendEl, V.legend(x, counters))
      morph(statsEl, V.stats(x, r, !!S.fatal))
      statsEl.hidden = !!S.fatal && !r
      if (!r) drawLive()
      const foot = []
      if (r) {
        if (r.own != null) foot.push(T('footOwn', { pct: P.pctText(r.own, root.currentLang) }))
        foot.push(T(r.traced ? 'footTrace' : 'footCounters'))
        foot.push(r.hz ? T('footHz', { hz: r.hz }) : T('footHzAssumed'))
      } else foot.push(T('footStart'))
      morph(footEl, foot.map(t => `<span>${esc(t)}</span>`).join(''))
      paintCulprits()
      morph(fnd.body, r ? V.findings(x, r.findings.filter(f => f.id !== 'counters')) : waiting())   // the headline already says why there is no trace
      morph(spk.body, V.spikes(x, r, Date.now()))
      morph(cor.body, V.cores(x, r))
      paintTimer()
    }
    const waiting = () => `<div class="lt-sk-list"><span class="nt-sk"></span><span class="nt-sk"></span><span class="nt-sk"></span></div>`
    function drawLive() {
      const r = S.report
      const counters = !!(r && !r.traced && r.seconds >= x.F.T.MIN_SECONDS)
      liveChart.set({ points: S.frames.map(Se.rowOf), slots: P.WINDOW, frameMs: r ? r.frameMs : x.F.frameMs(S.hz), hz: S.hz, counters, empty: S.frames.length ? '' : T(S.fatal || S.live === 'off' ? 'chartOff' : 'chartWaiting') })
      if (r && (r.seconds % 5 === 0 || r.seconds < 5)) liveChart.describe(T(r.traced ? 'chartLabel' : 'chartLabelCounters', { time: P.clock(r.seconds), us: r.traced ? V.dur(x, Math.max(r.dpc.maxUs, r.isr.maxUs)) : '' }))
    }
    function paintTimer() { morph(tim.body, V.timer(x, S, S.report, !!S.capture)) }

    // the leaderboard keeps its order while the pointer or the focus is on it, so a row never moves away from under a click
    function paintCulprits() {
      const r = S.report
      let rows = P.culprits(r)
      const held = culList.matches(':hover') || culList.contains(document.activeElement)
      if (held) rows = P.holdOrder(rows, order)
      order = rows.map(row => row.file)
      const shown = S.showAll ? rows : rows.slice(0, 7)
      cul.el.dataset.held = held ? '1' : '0'
      if (!shown.length) {
        morph(culList, '')
        morph(culEmpty, r && !r.traced && r.seconds >= x.F.T.MIN_SECONDS ? `<div class="lt-empty">${JylliIcons.svg('lock')}<span>${esc(T('culUntraced'))}</span></div>` : waiting())
      } else {
        morph(culEmpty, '')
        morph(culList, shown.map(row => V.culpritButton(x, row).replace('<button ', `<button data-key="${esc(row.file || '-')}" `)).join(''))
      }
      culMore.hidden = rows.length <= 7
      culMore.textContent = S.showAll ? T('showLess') : T('showAll', { n: rows.length })
    }

    // ── recordings ──
    function paintRecorder() { morph(recCard, V.recorder(x, S)); const box = recCard.querySelector('input[data-act="auto"]'); if (box) box.checked = S.auto }
    function paintSessions() {
      const inDetail = !!(S.openId || S.compare)
      sesTop.hidden = inDetail; detailHost.hidden = !inDetail
      if (!inDetail) { paintRecorder(); morph(listCard.body, V.sessionList(x, S.sessions)) }
    }
    function dropChart() { if (detailChart) { detailChart.destroy(); detailChart = null } }
    function renderDetail() {
      dropChart()
      if (S.compare) { detailHost.innerHTML = V.compare(x, S.compare); return }
      const s = S.detail
      if (!s) { detailHost.innerHTML = waiting(); return }
      detailHost.innerHTML = V.detail(x, s, !!(S.sessions && S.sessions.length > 1))
      const r = s.report, points = s.timeline
      detailChart = root.JylliLatencySeismo.mount(detailHost.querySelector('[data-chart]'), {
        T, still: () => true,
        axis: f => P.clock(r.seconds * f),
        pointLabel: pt => pointHtml(pt, '+' + P.clock((pt.t - s.startedAt) / 1000)),
      })
      detailChart.set({ points, slots: points.length, frameMs: r.frameMs, hz: r.hz, counters: !r.traced })
      detailChart.describe(T(r.traced ? 'chartLabel' : 'chartLabelCounters', { time: P.clock(r.seconds), us: r.traced ? V.dur(x, Math.max(r.dpc.maxUs, r.isr.maxUs)) : '' }))
    }
    async function loadSessions() {
      let r = null
      try { r = await bridge.latency2Sessions() } catch (e) { r = null }
      if (S.disposed) return
      if (r && r.ok) { S.sessions = r.sessions; S.auto = r.auto; S.capture = r.capture }
      else if (S.sessions == null) S.sessions = []
      if (S.view === 'sessions') paintSessions()
      schedule()
    }
    async function openSession(id) {
      const token = ++loadToken
      S.openId = id; S.detail = null; S.compare = null
      show('sessions'); renderDetail()
      let r = null
      try { r = await bridge.latency2Session({ id }) } catch (e) { r = null }
      if (S.disposed || token !== loadToken) return
      if (!r || !r.ok) { toast(T('openFailT'), T('openFailS'), 'err'); if (r && r.sessions) S.sessions = r.sessions; closeDetail(); return }
      S.detail = r.session
      renderDetail()
      const back = detailHost.querySelector('[data-act="back"]'); if (back) back.focus({ preventScroll: true })
      host.scrollIntoView({ block: 'start' })
    }
    function closeDetail() {
      loadToken++
      if (S.compare && S.openId && S.detail) { S.compare = null; renderDetail(); paintSessions(); return }
      S.openId = null; S.detail = null; S.compare = null; dropChart(); detailHost.innerHTML = ''
      paintSessions()
    }
    async function exportSession() {
      const id = S.openId; if (!id) return
      let r = null
      try { r = await bridge.latency2SessionExport({ id }) } catch (e) { r = null }
      if (r && r.ok) toast(T('exportOkT'), T('exportOkS', { n: r.rows }), 'ok')
      else if (!r || r.error !== 'cancelled') toast(T('exportFailT'), T('exportFailS'), 'err')
    }
    async function deleteSession() {
      const id = S.openId; if (!id) return
      try { await root.showConfirm({ title: T('delT'), body: esc(T('delS')), okText: T('delete'), okStyle: 'danger', icon: 'trash' }) } catch (e) { return }
      let r = null
      try { r = await bridge.latency2SessionRemove({ id }) } catch (e) { r = null }
      if (S.disposed) return
      if (!r || !r.ok) { toast(T('delFailT'), T('delFailS'), 'err'); return }
      S.sessions = r.sessions; closeDetail(); schedule()
    }
    async function compareWith() {
      const id = S.openId; if (!id || !S.sessions || S.sessions.length < 2) return
      const sheet = openSheet(V.comparePicker(x, S.sessions, id), T('pickT'))
      sheet.wrap.addEventListener('click', e => { const b = e.target.closest('[data-pick]'); if (b) root.JylliNetworkViews.closeSheet(b.dataset.pick) })
      const first = sheet.wrap.querySelector('[data-pick]'); if (first) first.focus()
      const other = await sheet.p
      if (!other || S.disposed) return
      let r = null
      try { r = await bridge.latency2Compare({ a: id, b: other }) } catch (e) { r = null }
      if (S.disposed || S.openId !== id) return
      if (!r || !r.ok) { toast(T('openFailT'), T('openFailS'), 'err'); return }
      S.compare = r; renderDetail()
      const back = detailHost.querySelector('[data-act="back"]'); if (back) back.focus({ preventScroll: true })
    }

    // ── sheets ──
    const openSheet = (html, label) => root.JylliNetworkViews.openSheet({ el, T, esc }, html, label)
    function openDriver(file) {
      const report = S.view === 'sessions' && S.detail ? S.detail.report : S.report
      const row = P.culprits(report).find(r => r.file === file) || null
      const sheet = openSheet(V.driverSheet(x, file, row, report), V.nameOf(x, file))
      sheet.wrap.addEventListener('click', async e => {
        const open = e.target.closest('[data-open]')
        if (open) { const tab = open.dataset.open; root.JylliNetworkViews.closeSheet(); root.showPage(x.D.TAB_PAGE[tab], tab); return }
        const copy = e.target.closest('[data-copy]')
        if (copy) {
          try { await navigator.clipboard.writeText(file); copy.innerHTML = `${JylliIcons.svg('check')}${esc(T('shCopied'))}` }
          catch (err) { toast(T('shCopyFailT'), file, 'err') }
        }
      })
      const first = sheet.wrap.querySelector('[data-open], .nt-sheet-f [data-close]'); if (first) first.focus()
      const facts = sheet.wrap.querySelector('[data-facts]')
      if (facts && bridge.latency2Driver) bridge.latency2Driver({ file }).catch(() => null).then(r => { if (facts.isConnected) facts.innerHTML = V.driverFacts(x, r) })
    }
    async function recordSheet() {
      const body = () => `<header class="nt-sheet-h"><h3>${esc(T('recT'))}</h3><p>${esc(T('recS'))}</p></header><div class="lt-sh-body">${V.durationChips(x, S.duration)}<p class="lt-note">${esc(T('recKeeps'))}</p>${V.autoRow(x, S.auto)}</div>
        <footer class="nt-sheet-f"><button type="button" class="nt-sec" data-close>${esc(T('cancel'))}</button><button type="button" class="nt-cta" data-go>${JylliIcons.svg('circle-dot')}${esc(T('recStart'))}</button></footer>`
      const sheet = openSheet(body(), T('recT'))
      sheet.wrap.addEventListener('click', e => {
        const d = e.target.closest('[data-act="duration"]')
        if (d) { setDuration(d.dataset.min); sheet.wrap.querySelectorAll('[data-act="duration"]').forEach(b => b.setAttribute('aria-pressed', String(b === d))) }
        if (e.target.closest('[data-go]')) root.JylliNetworkViews.closeSheet(true)
      })
      sheet.wrap.addEventListener('change', e => { if (e.target.dataset.act === 'auto') setAuto(e.target) })
      sheet.wrap.querySelector('[data-go]').focus()
      if (await sheet.p === true) startCapture()
    }

    // ── actions ──
    function setDuration(value) {
      S.duration = value === '' ? null : Number(value)
      lsSet('jt_lat_dur', value === '' ? 'open' : value)
    }
    async function setAuto(box) {
      const on = box.checked
      box.disabled = true
      let r = null
      try { r = await bridge.latency2AutoSet({ on }) } catch (e) { r = null }
      box.disabled = false
      if (!r || !r.ok) { box.checked = !on; toast(T('autoFailT'), T('autoFailS'), 'err'); return }
      S.auto = r.auto
      if (S.view === 'sessions' && !S.openId) paintRecorder()
      toast(T(r.auto ? 'autoOnT' : 'autoOffT'), r.auto ? T('autoOnS') : '', 'ok')
    }
    async function startCapture() {
      if (S.busy || S.capture) return
      S.busy = true
      let r = null
      try { r = await bridge.latency2CaptureStart({ minutes: S.duration }) } catch (e) { r = null }
      S.busy = false
      if (S.disposed) return
      if (r && r.ok) { S.capture = r.capture; toast(T('recStartedT'), T('recKeeps'), 'ok') }
      else { if (r && r.capture) S.capture = r.capture; toast(T('recFailT'), T(r && r.error === 'busy' ? 'recBusyS' : 'recFailS'), 'err') }
      schedule()
      if (S.view === 'sessions' && !S.openId) paintRecorder()
    }
    async function stopCapture() {
      if (S.busy || !S.capture) return
      S.busy = true; schedule()
      try { await bridge.latency2CaptureStop() } catch (e) { toast(T('recFailT'), T('recFailS'), 'err') }
      S.busy = false; schedule()
    }
    async function findTimer() {
      if ((S.timer && S.timer.busy) || S.capture) return
      S.timer = { busy: true }; paintTimer()
      let r = null
      try { r = await bridge.latency2Timer() } catch (e) { r = null }
      if (S.disposed) return
      S.timer = r && r.ok ? { requests: r.requests, at: r.at } : { error: (r && r.error) || 'unreadable' }
      paintTimer()
    }
    async function retry() {
      S.fatal = null; S.live = 'starting'; S.frames = []; S.report = null; drawLive(); paint()
      let r = null
      try { r = await bridge.latency2Retry() } catch (e) { r = null }
      if (S.disposed) return
      if (!r || !r.ok) { S.live = 'off'; S.fatal = (r && r.error) || 'unavailable' }
      else S.capture = r.capture
      beat(); schedule()
    }

    // ── events ──
    function onClick(e) {
      const b = e.target.closest('[data-act]')
      if (!b || b.disabled || b.tagName === 'INPUT') return
      const act = b.dataset.act
      if (act === 'driver') openDriver(b.dataset.file)
      else if (act === 'record-sheet') recordSheet()
      else if (act === 'record') startCapture()
      else if (act === 'stop') stopCapture()
      else if (act === 'retry') retry()
      else if (act === 'timer') findTimer()
      else if (act === 'timer-focus') { tim.el.scrollIntoView({ block: 'center', behavior: still() ? 'auto' : 'smooth' }); const t = tim.el.querySelector('[data-act="timer"]'); if (t) t.focus({ preventScroll: true }) }
      else if (act === 'show-all') { S.showAll = !S.showAll; paintCulprits() }
      else if (act === 'view-sessions') show('sessions')
      else if (act === 'duration') { setDuration(b.dataset.min); paintRecorder() }
      else if (act === 'open') openSession(b.dataset.id)
      else if (act === 'back') closeDetail()
      else if (act === 'export') exportSession()
      else if (act === 'delete') deleteSession()
      else if (act === 'compare') compareWith()
    }
    host.addEventListener('click', onClick)
    host.addEventListener('change', e => { if (e.target.dataset.act === 'auto') setAuto(e.target) })

    // ── live ──
    function recompute() { S.report = S.frames.length ? Se.summarize(S.frames, { hz: S.hz }) : null }
    function onLive(msg) {
      if (S.disposed || !msg) return
      if (msg.fatal) { S.fatal = msg.fatal; S.live = 'off'; drawLive(); schedule(); return }
      if (msg.ended) { S.live = 'off'; schedule(); return }
      const f = msg.frame; if (!f) return
      S.live = 'on'; S.fatal = null; S.capture = msg.capture || null
      if (msg.hz) S.hz = msg.hz
      if (!S.frames.length || f.t > S.frames[S.frames.length - 1].t) S.frames.push(f)
      if (S.frames.length > P.WINDOW) S.frames.splice(0, S.frames.length - P.WINDOW)
      recompute()
      if (S.view === 'now') drawLive()
      schedule()
    }
    function onCapture(msg) {
      if (S.disposed || !msg) return
      S.capture = msg.capture || null
      if (!msg.capture) {
        if (msg.ok === false) toast(T('saveFailT'), T('saveFailS'), 'err')
        else if (msg.discarded && msg.reason === 'interrupted') toast(T('recFailT'), T('recFailS'), 'err')
        else if (msg.discarded) toast(T('shortT'), T('shortS'), 'info')
        else if (msg.saved) {
          toast(T('savedT'), T('savedS', { time: P.clock(msg.saved.seconds) }), 'ok')
          const jump = msg.reason === 'user' || msg.reason === 'done'
          loadSessions().then(() => { if (!S.disposed && jump && !document.querySelector('.nt-sheet-wrap:not(.out)')) openSession(msg.saved.id) })
        }
      }
      if (S.view === 'sessions' && !S.openId) paintRecorder()
      schedule()
    }
    function beat() {
      clearInterval(beatTimer)
      beatTimer = setInterval(() => { try { bridge.latency2LiveBeat() } catch (e) { /* main process gone */ } }, BEAT_MS)
    }
    async function liveStart() {
      if (S.disposed) return
      S.live = 'starting'; schedule()
      let r = null
      try { r = await bridge.latency2LiveStart() } catch (e) { r = null }
      if (S.disposed) return
      if (!r || !r.ok) { S.live = 'off'; S.fatal = (r && r.error) || 'unavailable'; schedule(); return }
      S.hz = r.hz || S.hz; S.capture = r.capture
      if (r.frames && r.frames.length) { S.frames = r.frames.slice(-P.WINDOW); recompute(); S.live = 'on'; drawLive() }
      beat(); schedule()
    }
    function liveStop() {
      clearInterval(beatTimer); beatTimer = null
      try { bridge.latency2LiveStop() } catch (e) { /* already stopped */ }
      S.live = 'off'
    }
    // a hidden window stops the sampler (a recording keeps it); coming back starts a fresh window, so old seconds are never shown as new
    const onVis = () => { if (S.disposed) return; if (document.hidden) { liveStop(); S.frames = [] } else { S.report = null; liveStart(); loadSessions() } }
    document.addEventListener('visibilitychange', onVis)
    if (bridge.onLatency2Live) unsubs.push(bridge.onLatency2Live(onLive))
    if (bridge.onLatency2Capture) unsubs.push(bridge.onLatency2Capture(onCapture))
    const themeWatch = new MutationObserver(() => { liveChart.redraw(); if (detailChart) detailChart.redraw() })
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-scheme', 'data-theme', 'style', 'class'] })

    paint(); drawLive()
    ;(async () => {
      try { const st = await bridge.latency2Status(); if (!S.disposed && st && st.ok) { S.auto = st.auto; S.hz = st.hz; S.capture = st.capture; if (st.timer) S.timer = { requests: st.timer.requests, at: st.timer.at } } } catch (e) { /* the live start says what is wrong */ }
      loadSessions()
      liveStart()
    })()

    const inst = {
      S, show, openSession,
      destroy() {
        if (S.disposed) return
        S.disposed = true; cancelAnimationFrame(frameReq)
        document.removeEventListener('visibilitychange', onVis)
        themeWatch.disconnect()
        liveStop()
        unsubs.forEach(u => { try { if (typeof u === 'function') u() } catch (e) { /* already gone */ } })
        liveChart.destroy(); dropChart()
        const N = root.JylliNetworkViews; if (N && N.closeSheet) N.closeSheet()
        host.remove(); if (current === inst) current = null
      },
    }
    current = inst
    root.registerPageCleanup('latency-monitor', () => inst.destroy())
    return inst
  }

  api.mount = mount
  api.current = () => current
})(typeof window !== 'undefined' ? window : globalThis)
