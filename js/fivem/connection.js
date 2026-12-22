'use strict'
// FiveM › Connection: your servers, the Route Radar with its verdict, the fit check, the server passport and route memory.
// Nothing probes until this view is opened, and automatic traces stay off while the game runs.
;(function (root) {
  if (typeof document === 'undefined') return
  const NS = root.JylliFivem

  NS.views.connection = function (host, ctx) {
    const { T, esc, el, A, S, ago } = ctx
    const { fmt, players, statRow, verdictVars, reportText, toneOf, HOME_VERDICTS, FRESH_MS, FRESH_ROUNDS } = NS.pure
    const Route = root.JylliFivemRoute
    const dash = ctx.dash
    function setHtml(node, html) { ctx.setHtml(node, html) }

    // ── Uplink ──
    const uv = el('div', 'fv-conn')
    host.appendChild(uv)
    const stage = el('section', 'fv-stage')
    const rail = el('aside', 'fv-rail')
    const main = el('div', 'fv-main')
    const radarHost = el('div', 'fv-radar')
    const verdict = el('div', 'fv-verdict')
    const stats = el('dl', 'fv-stats')
    const hopsBox = el('details', 'fv-hops')
    const fitBox = el('section', 'fv-fit')
    const histBox = el('section', 'fv-hist')
    const passBox = el('section', 'fv-hist')
    main.append(radarHost, verdict, stats, hopsBox, fitBox, passBox, histBox)
    stage.append(rail, main)
    uv.append(stage)

    const vText = el('div', 'fv-vtext'), vActions = el('div', 'fv-actions'), live = el('p', 'fv-sr')
    live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite')
    verdict.append(vText, vActions, live)
    let announced = ''

    const radar = root.JylliFivemRadar.mount(radarHost, {
      ariaLabel: T('radarAria'), youLabel: T('you'), serverLabel: T('server'), label: seg => T('seg_' + seg),
      tip: n => (n.you ? T('you') : `${n.ip || T('hiddenHop')} · ${n.stats && n.stats.avg != null ? Math.round(n.stats.avg) + ' ms' : '–'} · ${n.stats && n.stats.lossPct != null ? n.stats.lossPct + '%' : '–'}`),
    })

    const activeServer = () => S.servers.find(s => s.id === S.active) || null
    /** The analysis on screen: the running trace, or the finished one, and only for the selected server. */
    const analysis = () => (S.route && S.meta && S.meta.id === S.active && (S.tracing || S.done) ? Route.analyze(S.route) : null)

    function paintRail() {
      const rows = S.servers.map(s => {
        const lv = S.live[s.id] || {}
        const pl = players(lv.players, lv.max)
        return `<div class="fv-srv" data-active="${s.id === S.active}"><button type="button" class="fv-srv-main" data-act="use" data-id="${esc(s.id)}" aria-pressed="${s.id === S.active}">` +
          `<span class="fv-srv-name">${esc(s.name || s.host)}</span><span class="fv-srv-sub">${esc(s.host)}:${s.port}${pl ? ' · ' + esc(pl) : lv.hidden ? ' · ' + esc(T('infoHidden')) : ''}</span></button>` +
          `<button type="button" class="fv-x" data-act="remove" data-id="${esc(s.id)}" aria-label="${esc(T('removeServer', { name: s.name || s.host }))}">${JylliIcons.svg('xmark')}</button></div>`
      }).join('')
      const old = rail.querySelector('#fv-add-in'), typed = old && !S.clearAdd ? old.value : '', typing = !!old && document.activeElement === old
      S.clearAdd = false
      setHtml(rail, `<h3 class="fv-h">${esc(T('servers'))}</h3><div class="fv-srvs">${rows || `<p class="fv-muted">${esc(T('noServers'))}</p>`}</div>` +
        `<form class="fv-add"><label class="fv-lbl" for="fv-add-in">${esc(T('addLabel'))}</label><div class="fv-add-row"><input id="fv-add-in" class="fv-in" type="text" autocomplete="off" spellcheck="false" maxlength="300" placeholder="${esc(T('addPlaceholder'))}"${S.adding ? ' disabled' : ''}>` +
        `<button type="submit" class="fv-sec"${S.adding ? ' disabled' : ''}>${esc(S.adding ? T('adding') : T('add'))}</button></div>` +
        `<p class="fv-err" role="status">${S.addError ? esc(T('addErr_' + S.addError)) : ''}</p></form>`)
      // A repaint (player counts arriving) must not wipe an address being typed.
      const inp = rail.querySelector('#fv-add-in')
      if (inp && inp !== old && typed) inp.value = typed
      if (inp && inp !== old && typing && !inp.disabled) inp.focus()
    }

    function paintVerdict() {
      const a = analysis(), sv = activeServer()
      let tone = 'idle', eyebrow, title, lead, note = ''
      if (!sv) { eyebrow = T('eyNone'); title = T('tNone'); lead = T('lNone') }
      else if (!a) { eyebrow = `${sv.host}:${sv.port}`; title = S.starting ? T('tStarting') : S.paused ? T('tPaused') : T('tReady'); lead = S.paused ? T('lPaused') : T('lReady') }
      else {
        const v = a.verdict
        tone = toneOf(v.id)
        const state = !S.tracing ? T('doneN', { n: a.rounds, ago: ago(Date.now() - S.done.at) }) : S.max && S.max <= 200 ? T('roundN', { n: a.rounds, max: S.max }) : T('roundLive', { n: a.rounds })
        eyebrow = `${sv.name || sv.host} · ${S.meta.ip || sv.host}:${sv.port} · ${state}`
        title = T('v_' + v.id)
        lead = T('vd_' + v.id, verdictVars(v.ev, T))
        if (!S.tracing && S.done.reason === 'game') note = T('doneGame')
        if (!S.tracing && S.done.reason === 'helper-stopped') note = T('doneHelper')
      }
      verdict.dataset.tone = tone
      verdict.dataset.live = String(S.tracing)
      setHtml(vText, `<div class="fv-eyebrow"><span class="fv-dot"></span><span>${esc(eyebrow)}</span></div><h2 class="fv-title">${esc(title)}</h2><p class="fv-lead">${esc(lead)}</p>${note ? `<p class="fv-muted">${esc(note)}</p>` : ''}`)
      const btn = (act, icon, label, off, cls) => `<button type="button" class="${cls || 'fv-sec'}" data-act="${act}"${off ? ' disabled' : ''}>${JylliIcons.svg(icon)}<span>${esc(label)}</span></button>`
      const traceLabel = S.starting ? T('starting') : S.tracing ? T('stopTrace') : a ? T('traceAgain') : T('startTrace')
      setHtml(vActions, !sv ? '' : [
        btn('connect', 'rocket', T('connect'), false, 'fv-cta'),
        btn('fit', 'clipboard-check', S.fitBusy ? T('fitBusy') : T('fitRun'), S.fitBusy),
        btn('trace', S.tracing ? 'stop' : 'play', traceLabel, S.starting),
        btn('mtu', 'ruler-horizontal', S.mtu === 'busy' ? T('mtuBusy') : T('mtuRun'), S.mtu === 'busy'),
        a && !S.tracing ? btn('report', 'copy', T('repCopy')) : '',
        a && HOME_VERDICTS.includes(a.verdict.id) ? btn('network', 'wifi', T('openNetwork')) : '',
      ].join(''))
      // Screen readers hear a new finding and the end of a trace, not every round.
      const key = a && a.verdict.id !== 'measuring' ? (S.tracing ? 'live:' : 'done:') + a.verdict.id : ''
      if (key !== announced) { announced = key; live.textContent = key ? (S.tracing ? title : T('traceDone', { v: title })) : '' }
    }

    function paintStats() {
      const a = analysis(), r = statRow(a, typeof S.mtu === 'number' ? S.mtu : null)
      const cell = (k, v, unit) => `<div><dt>${esc(T('st_' + k))}</dt><dd>${v == null ? dash : esc(v) + (unit ? `<small>${esc(unit)}</small>` : '')}</dd></div>`
      setHtml(stats, cell('icmp', r.icmp, 'ms') + cell('tcp', r.tcp, 'ms') + cell('jitter', r.jitter, 'ms') + cell('loss', r.loss, '%') + cell('hops', a ? String(r.hops) : null, '') + cell('mtu', r.mtu != null ? String(r.mtu) : null, ''))
    }

    function paintHops() {
      const a = analysis(), open = hopsBox.open
      if (!a || !a.hops.length) { hopsBox.hidden = true; return }
      hopsBox.hidden = false
      if (!open && hopsBox.dataset.built === '1') return                       // closed: nothing to keep fresh
      const rows = a.hops.map(h => {
        const s = h.stats
        return `<tr data-hidden="${h.hidden}"><td>${h.ttl}</td><td class="fv-mono">${esc(h.ip || T('hiddenHop'))}</td><td>${esc(T('seg_' + h.seg))}</td><td class="fv-num">${s.avg != null ? fmt(s.avg, 1) : '–'}</td><td class="fv-num">${s.jitter != null ? fmt(s.jitter, 1) : '–'}</td><td class="fv-num">${s.lossPct != null ? fmt(s.lossPct, 1) : '–'}</td></tr>`
      }).join('')
      setHtml(hopsBox, `<summary data-act="hops">${esc(T('hopTable', { n: a.hops.length }))}</summary><div class="fv-tw"><table class="fv-table"><thead><tr><th scope="col">#</th><th scope="col">${esc(T('th_addr'))}</th><th scope="col">${esc(T('th_seg'))}</th><th scope="col">${esc(T('th_avg'))}</th><th scope="col">${esc(T('th_jitter'))}</th><th scope="col">${esc(T('th_loss'))}</th></tr></thead><tbody>${rows}</tbody></table></div><p class="fv-muted">${esc(T('hopNote'))}</p>`)
      hopsBox.dataset.built = '1'
    }
    hopsBox.addEventListener('toggle', () => { if (hopsBox.open) { hopsBox.dataset.built = '0'; paintHops() } })

    // ── Fit Check: one read-only look at this server and this PC ──
    function paintFit() {
      const f = S.fit
      if (!f || !activeServer() || f.serverId !== S.active) { fitBox.hidden = true; fitBox.innerHTML = ''; return }
      fitBox.hidden = false
      const items = f.items.map(i => `<article class="fv-find" data-sev="${esc(i.sev)}"><div class="fv-find-t"><h4>${esc(T('ft_' + i.id, i.vars))}</h4><p>${esc(T('fw_' + i.id, i.vars))}</p></div></article>`).join('')
      const sv = f.server || {}, t = f.tcp || {}
      const facts = [sv.players != null ? players(sv.players, sv.max) + ' ' + T('fitPlayers') : null, sv.build != null ? T('fitBuild', { n: sv.build }) : null, sv.resources != null ? T('fitRes', { n: sv.resources }) : null, t.avg != null ? T('fitTcp', { avg: fmt(t.avg, 0), loss: fmt(t.lossPct, 0), n: t.n }) : null].filter(Boolean)
      fitBox.innerHTML = `<h3 class="fv-h">${esc(T('fitT', { name: sv.name || '' }))}</h3>${items || `<p class="fv-muted">${esc(T('fitOk'))}</p>`}<p class="fv-muted">${esc(facts.join(' · ') || T('fitNoFacts'))}</p><p class="fv-muted">${esc(T('fitNote'))}</p>`
    }
    async function runFit() {
      const sv = activeServer(); if (!sv || S.fitBusy) return
      S.fitBusy = true; paintVerdict()
      const r = await A().fivem2Fit({ id: sv.id }).catch(() => null)
      S.fitBusy = false; if (S.disposed) return
      S.fit = r && r.ok ? { ...r, serverId: sv.id } : null
      paintVerdict(); paintFit()
      if (!r || !r.ok) ctx.toast(T('fitFail'), '', 'err')
    }

    // ── Server Passport: what this PC measured on this server, against everywhere else ──
    function paintPass() {
      const p = S.pass
      if (!p) { passBox.hidden = true; passBox.innerHTML = ''; return }
      passBox.hidden = false
      const h = p.here, e = p.elsewhere
      const cell = (k, v, unit) => `<div><dt>${esc(T('pp_' + k))}</dt><dd>${v == null ? dash : esc(v) + (unit ? `<small>${esc(unit)}</small>` : '')}</dd></div>`
      const cmp = p.enough && p.deltaPct != null ? T(p.deltaPct === 0 ? 'ppSame' : p.deltaPct > 0 ? 'ppBetter' : 'ppWorse', { pct: Math.abs(p.deltaPct), n: e.n }) : T('ppFew')
      passBox.innerHTML = `<h3 class="fv-h">${esc(T('ppT'))}</h3><dl class="fv-stats">${cell('sessions', String(h.n), '')}${cell('minutes', String(h.minutes), 'min')}${cell('avg', h.avg == null ? null : fmt(h.avg, 0), 'fps')}${cell('low1', h.low1 == null ? null : fmt(h.low1, 0), 'fps')}${e ? cell('elseAvg', e.avg == null ? null : fmt(e.avg, 0), 'fps') : ''}</dl><p class="fv-muted">${esc(cmp)}</p><p class="fv-muted">${esc(T('ppNote'))}</p>`
    }
    async function loadPass() {
      const id = S.active; if (!id) { S.pass = null; paintPass(); return }
      const r = await A().fivem2Passport({ id }).catch(() => null)
      if (S.disposed || id !== S.active) return
      S.pass = r && r.ok ? r.passport : null; paintPass()
    }

    // ── Route memory: what earlier traces of this server showed ──
    function paintHist() {
      const h = S.hist
      if (!h || !h.entries.length) { histBox.hidden = true; histBox.innerHTML = ''; return }
      histBox.hidden = false
      const p = h.pattern
      const cells = Object.keys(p.buckets).map(b => { const x = p.buckets[b]; return `<div data-tone="${x.n === 0 ? 'idle' : x.bad / x.n >= 0.5 ? 'danger' : x.bad ? 'warn' : 'ok'}"><dt>${esc(T('hb_' + b))}</dt><dd>${x.n ? esc(x.bad + ' / ' + x.n) : dash}</dd></div>` }).join('')
      const lines = []
      lines.push(T('histRuns', { n: p.runs, bad: p.badRuns }))
      if (p.worst) lines.push(T('histWorst', { when: T('hb_' + p.worst.bucket).toLowerCase(), bad: p.worst.bad, n: p.worst.n }))
      if (p.repeat) lines.push(T('histRepeat', { what: T('v_' + p.repeat.verdict), n: p.repeat.count }))
      if (!p.enough) lines.push(T('histFew'))
      histBox.innerHTML = `<h3 class="fv-h">${esc(T('histT'))}</h3><dl class="fv-stats">${cells}</dl>${lines.map(l => `<p class="fv-muted">${esc(l)}</p>`).join('')}`
    }
    async function loadHist() {
      const id = S.active; if (!id) { S.hist = null; paintHist(); return }
      const r = await A().fivem2RouteHistory({ id }).catch(() => null)
      if (S.disposed || id !== S.active) return
      S.hist = r && r.ok ? r : null; paintHist()
    }

    function paintLive() { radar.setActive(S.tracing && S.view === 'connection'); radar.update({ analysis: analysis() }); paintVerdict(); paintStats(); paintHops() }
    // Rounds arriving while another view is open are only counted; showing this view repaints.
    function schedule() { if (S.paintT || S.disposed || S.view !== 'connection') return; S.paintT = setTimeout(() => { S.paintT = 0; if (!S.disposed) paintLive() }, 400) }
    function paintAll() { paintRail(); paintLive(); paintFit(); paintHist(); paintPass() }

    // ── events ──
    uv.addEventListener('click', async e => {
      const b = e.target.closest('[data-act]'); if (!b || b.disabled) return
      const act = b.dataset.act, id = b.dataset.id
      if (act === 'use') return useServer(id)
      if (act === 'remove') return removeServer(id)
      if (act === 'connect') return connect()
      if (act === 'trace') return S.tracing ? stopTrace() : startTrace(true)
      if (act === 'mtu') return runMtu()
      if (act === 'fit') return runFit()
      if (act === 'report') return copyReport()
      if (act === 'network') { try { root.showPage('network') } catch { /* navigation is optional */ } return }
    })
    rail.addEventListener('submit', async e => {
      e.preventDefault()
      const inp = rail.querySelector('#fv-add-in'); const v = inp && inp.value.trim(); if (!v || S.adding) return
      S.adding = true; S.addError = null; paintRail()
      const r = await A().fivem2ServerAdd({ input: v }).catch(() => ({ ok: false, error: 'network' }))
      S.adding = false
      if (S.disposed) return
      if (!r || !r.ok) { S.addError = ['bad-input', 'bad-code', 'unresolved', 'too-many', 'network'].includes(r && r.error) ? r.error : 'network'; paintRail(); return }
      const had = S.active
      S.servers = r.servers; S.active = r.active; S.live[r.server.id] = r.live || {}; S.clearAdd = true; paintRail()
      // The server just added is the one the player wants to look at.
      if (had && r.server.id !== r.active) return useServer(r.server.id)
      loadHist(); loadPass(); if (!S.tracing) startTrace()
    })

    async function useServer(id) {
      if (id === S.active) return
      const wasTracing = S.tracing || S.starting
      if (wasTracing) await stopTrace()
      const r = await A().fivem2ServerUse({ id }); if (S.disposed) return
      S.servers = r.servers; S.active = r.active; clearTrace(); S.mtu = null; S.fit = null; paintRail(); paintFit(); paintLive(); loadHist(); loadPass()
      if (wasTracing) startTrace()
      refreshLive(id)
    }
    async function removeServer(id) {
      const sv = S.servers.find(s => s.id === id); if (!sv) return
      try { await ctx.confirm({ title: T('rm_title'), body: T('rm_body', { name: sv.name || sv.host }), okText: T('rm_ok'), okStyle: 'warning', icon: 'trash' }) } catch { return }
      const was = S.active, wasTracing = S.tracing || S.starting
      if (id === was && wasTracing) await stopTrace()
      const r = await A().fivem2ServerRemove({ id }); if (S.disposed) return
      S.servers = r.servers; S.active = r.active
      if (id === was) { clearTrace(); S.mtu = null; S.fit = null; loadHist(); loadPass(); if (wasTracing && S.active) startTrace() }
      paintRail(); paintFit(); paintLive()
    }
    async function refreshLive(id) {
      const r = await A().fivem2ServerLive({ id }).catch(() => null)
      if (S.disposed || !r || !r.ok) return
      S.live[id] = { players: r.players, max: r.max, httpMs: r.httpMs, hidden: r.hidden === true }; paintRail()
    }

    // ── trace ──
    function clearTrace() { S.route = null; S.meta = null; S.done = null }
    /** The trace is over: keep what it measured on screen, unless it ran too short to say anything. */
    function endTrace(reason, at) {
      S.tracing = false
      if (S.route && S.route.rounds >= Route.MIN_ROUNDS) S.done = { at: at || Date.now(), reason }
      else clearTrace()
    }
    // force = the player pressed Start. Automatic starts are refused by the service while the game runs (nothing probes beside the game).
    async function startTrace(force) {
      const sv = activeServer(); if (!sv) return
      const seq = ++S.seq
      S.starting = true; paintVerdict()
      const r = await A().fivem2RouteStart({ id: sv.id, force: force === true }).catch(() => null)
      if (S.disposed || seq !== S.seq) return
      S.starting = false
      if (r && r.error === 'superseded') { paintVerdict(); return }
      if (r && r.error === 'game-running' && !force) { S.tracing = false; S.paused = true; paintLive(); return }
      S.paused = false
      if (!r || !r.ok) { S.tracing = false; paintLive(); ctx.toast(T('traceFail'), T('traceFail_' + ((r && r.error) || 'x')), 'err'); return }
      S.route = Route.create(); S.meta = { id: sv.id, ip: r.ip }; S.max = r.max || 0; S.done = null; S.tracing = true; paintLive()
    }
    async function stopTrace() {
      S.seq++; S.starting = false
      if (S.tracing) endTrace('user')
      await A().fivem2RouteStop().catch(() => {})
      if (S.disposed) return
      paintLive(); loadHist()
    }
    async function copyReport() {
      const a = analysis(), sv = activeServer(); if (!a || !sv) return
      const text = reportText({ server: sv, ip: S.meta.ip, analysis: a, mtu: typeof S.mtu === 'number' ? S.mtu : null, when: new Date(S.done ? S.done.at : Date.now()).toLocaleString() }, T)
      let ok = false; try { await navigator.clipboard.writeText(text); ok = true } catch { ok = false }
      ctx.toast(ok ? T('repCopied') : T('copyFail'), ok ? T('repCopiedB') : '', ok ? 'ok' : 'err')
    }

    async function runMtu() {
      const sv = activeServer(); if (!sv || S.mtu === 'busy') return
      S.mtu = 'busy'; paintVerdict()
      const r = await A().fivem2Mtu({ id: sv.id }).catch(() => null); if (S.disposed || sv.id !== S.active) return
      S.mtu = r && r.ok ? r.mtu : null; paintVerdict(); paintStats()
      if (r && r.ok) ctx.toast(T('mtuDone', { n: r.mtu }), r.mtu < 1400 ? T('mtuLow') : T('mtuOk'), r.mtu < 1400 ? 'warn' : 'ok')
      else ctx.toast(T('mtuFail'), '', 'err')
    }
    async function connect() {
      const sv = activeServer(); if (!sv) return
      const r = await A().fivem2Connect({ id: sv.id }).catch(() => null)
      ctx.toast(r && r.ok ? T('connecting', { name: sv.name || sv.host }) : T('connectFail'), '', r && r.ok ? 'ok' : 'err')
      // The game is about to start: the measurement stops here rather than running beside its loading.
      if (r && r.ok && S.tracing && !S.disposed) stopTrace()
    }

    // ── boot ──
    S.unsub.push(A().onFivem2Route(m => {
      if (S.disposed || !S.tracing || !S.route || !S.meta || m.id !== S.meta.id) return
      Route.ingest(S.route, m.round); schedule()
    }))
    S.unsub.push(A().onFivem2RouteDone(m => {
      if (S.disposed || !S.tracing || !S.meta || m.id !== S.meta.id) return
      endTrace(m.reason, m.at)
      if (m.reason === 'game') S.paused = true
      if (m.reason === 'helper-stopped' && !S.done) ctx.toast(T('traceFail'), T('doneHelper'), 'err')
      paintLive(); loadHist()
    }))
    paintAll()
    let shown = S.active
    ;(async () => {
      const snap = await A().fivem2RouteSnapshot().catch(() => null)
      if (S.disposed) return
      const last = snap && snap.ok ? snap.last : null
      if (snap && snap.ok && snap.running && snap.state) { S.route = snap.state; S.meta = snap.meta; S.max = snap.meta.max || 0; S.tracing = true }
      else if (last && last.meta.id === S.active && last.state.rounds >= FRESH_ROUNDS && Date.now() - last.at < FRESH_MS) { S.route = last.state; S.meta = last.meta; S.done = { at: last.at, reason: 'earlier' } }
      paintAll(); loadHist(); loadPass()
      if (!S.tracing && !S.done && !S.starting && activeServer()) startTrace()
      if (activeServer()) refreshLive(S.active)
    })()

    return {
      /** The server list or the selection may have changed on the Overview. */
      refresh() {
        if (S.active !== shown) { shown = S.active; if (S.meta && S.meta.id !== S.active) { if (S.tracing) stopTrace(); clearTrace(); S.mtu = null; S.fit = null } loadHist(); loadPass(); if (S.active) refreshLive(S.active) }
        paintAll()
      },
      hidden() { paintLive() },
      destroy() { clearTimeout(S.paintT); try { A().fivem2RouteStop() } catch { /* gone */ } radar.destroy() },
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
