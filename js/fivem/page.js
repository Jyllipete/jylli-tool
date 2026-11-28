'use strict'
// FiveM "Uplink": the frame and the Uplink view (servers, Route Radar, verdict, pre-flight). The other four views (Sessions,
// Graphics, Client, Crash lab) live in js/fivem/views.js. Everything shown comes from lib/fivem (scan report, measured route rounds,
// recorded sessions); nothing is estimated here. Pure helpers are exported for node tests.
;(function (root) {
  const TONE = { measuring: 'idle', clean: 'ok', 'no-replies': 'danger', unreachable: 'danger', 'loss-home': 'danger', 'loss-isp': 'danger', 'loss-transit': 'danger', 'loss-server': 'danger',
    'jitter-home': 'warn', 'jitter-path': 'warn', spikes: 'warn', far: 'warn' }
  const VIEWS = ['uplink', 'sessions', 'graphics', 'client', 'crash']
  const HOME_VERDICTS = ['loss-home', 'jitter-home']   // the cause is on the player's side of the route: the Network tab can help
  const FRESH_MS = 10 * 60000, FRESH_ROUNDS = 60      // coming back to the tab shows a result this recent instead of measuring again

  // ── pure ──
  const toneOf = id => TONE[id] || 'idle'
  // Numbers follow the app language (1,2 ms in Finnish). No setting, as in node tests, means English.
const fmt = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString(typeof root.settings !== 'undefined' && root.settings && root.settings.language === 'fi' ? 'fi-FI' : 'en-US', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false }) : null)
  /** "12 / 64" players, or null when the server did not report them. */
  const players = (n, max) => (n == null ? null : max ? `${n} / ${max}` : String(n))
  function age(ms) { const m = Math.max(0, Math.round(ms / 60000)); return m < 1 ? { k: 'now', n: 0 } : m < 60 ? { k: 'min', n: m } : m < 2880 ? { k: 'hour', n: Math.round(m / 60) } : { k: 'day', n: Math.round(m / 1440) } }
  /** Numbers for the stat row from an analysis (null = not measured, shown as a dash). */
  function statRow(a, mtu) {
    const e = a && a.end, t = a && a.tcp && a.tcp.got ? a.tcp : null
    const ref = e && e.got ? e : t
    return { icmp: e && e.got ? fmt(e.avg, 1) : null, tcp: t ? fmt(t.avg, 1) : null, jitter: ref ? fmt(ref.jitter, 1) : null, loss: ref && ref.lossPct != null ? fmt(ref.lossPct, 1) : null, hops: a ? a.hops.length : 0, mtu: mtu || null }
  }

  /** The values a verdict lead (vd_<id>) may use, from the evidence the verdict carries. */
  function verdictVars(ev, T) {
    const e = ev || {}
    return { ip: e.ip || '', ttl: e.ttl != null ? e.ttl : '', loss: fmt(e.loss, 1) || '', endLoss: fmt(e.endLoss, 1) || '', jitter: fmt(e.jitter, 1) || '', avg: fmt(e.avg, 0) || '', p95: fmt(e.p95, 0) || '', via: e.via ? T('via_' + e.via) : '', n: e.rounds != null ? e.rounds : '', need: e.need != null ? e.need : '' }
  }
  /** Plain text of a finished trace, to send to an ISP or server staff. Measured numbers only; a dash where nothing was measured.
   *  r: { server: { name, host, port }, ip, analysis, mtu, when } */
  function reportText(r, T) {
    const a = r.analysis, v = a.verdict, row = statRow(a, r.mtu)
    const n = x => (x == null ? '-' : x)
    const hops = a.hops.map(h => [h.ttl, h.ip || T('hiddenHop'), T('seg_' + h.seg), n(h.hidden ? null : fmt(h.stats.avg, 1)), n(h.hidden ? null : fmt(h.stats.jitter, 1)), n(h.hidden ? null : fmt(h.stats.lossPct, 1))].join('\t'))
    return [
      T('rep_title'),
      T('rep_server', { name: r.server.name || r.server.host, addr: r.server.host + ':' + r.server.port, ip: r.ip || '-' }),
      T('rep_when', { when: r.when, n: a.rounds }),
      T('rep_verdict', { v: T('v_' + v.id) }),
      T('vd_' + v.id, verdictVars(v.ev, T)),
      '',
      T('rep_numbers', { icmp: n(row.icmp), tcp: n(row.tcp), jitter: n(row.jitter), loss: n(row.loss), mtu: n(row.mtu) }),
      '',
      ['#', T('th_addr'), T('th_seg'), T('th_avg'), T('th_jitter'), T('th_loss')].join('\t'),
      ...hops,
      '',
      T('hopNote'),
    ].join('\n')
  }

  const api = { TONE, VIEWS, HOME_VERDICTS, toneOf, fmt, players, age, statRow, verdictVars, reportText }
  root.JylliFivemPage = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const T = (k, v) => root.tG('fivem2', k, v)
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e }
  const ago = ms => { const a = age(ms); return T('ago_' + a.k, { n: a.n }) }
  const A = () => root.api
  const dash = '<span class="fv-na" aria-label="—">–</span>'

  async function mount(c) {
    if (!root.settings || !root.settings.isPremium) { await root.JylliPremium.build(c, 'fivem'); return }
    const Route = root.JylliFivemRoute
    const host = el('div', 'jk fv')
    c.appendChild(host)
    // route + meta hold the trace that is running (tracing) or the last finished one (done); seq drops answers to a replaced start.
    const S = { view: 'uplink', report: null, scanError: false, servers: [], active: null, route: null, meta: null, tracing: false, starting: false, seq: 0, max: 0, done: null, live: {}, mtu: null, adding: false, addError: null, clearAdd: false, paused: false, fit: null, fitBusy: false, hist: null, pass: null, disposed: false, unsub: [], paintT: 0, scanning: false }
    const ctx = { T, esc, el, ago, A, S, show: id => show(id), rescan: () => scan(), toast: (a, b, c2) => { try { root.toast(a, b || '', c2 || 'ok') } catch { /* not ready */ } }, confirm: o => root.showConfirm(o), noReport: () => noReport() }
    /** Rewrites a block only when its markup changed, and puts keyboard focus back on the same control afterwards. */
    function setHtml(node, html) {
      if (node._html === html) return
      const f = node.contains(document.activeElement) ? document.activeElement : null
      const key = f && f.dataset.act ? `[data-act="${f.dataset.act}"]` + (f.dataset.id ? `[data-id="${f.dataset.id}"]` : '') : null
      node.innerHTML = html; node._html = html
      if (key) { const n = node.querySelector(key); if (n && !n.disabled) n.focus() }
    }
    const noReport = () => (S.scanError ? `<div class="fv-banner" data-tone="warn" role="alert"><span>${esc(T('scanFail'))}</span><button type="button" class="fv-sec" data-act="rescan">${esc(T('retry'))}</button></div>` : `<p class="fv-muted" role="status">${esc(T('checking'))}</p>`)

    // ── frame ──
    const bar = el('div', 'fv-bar')
    const sw = root.JylliTab.seg(VIEWS.map(id => ({ id, label: T('seg_' + id), icon: { uplink: 'satellite-dish', sessions: 'chart-line', graphics: 'sliders', client: 'screwdriver-wrench', crash: 'bug' }[id] })), S.view, id => show(id))
    const chips = el('div', 'fv-chips')
    bar.append(sw.el, chips)
    host.appendChild(bar)
    const views = {}
    for (const k of VIEWS) { views[k] = el('div', 'fv-view'); views[k].dataset.view = k; host.appendChild(views[k]) }
    const built = {}
    function show(id) {
      S.view = id; sw.set(id)
      for (const k of VIEWS) views[k].hidden = k !== id
      if (radar) paintLive()                  // the radar stops drawing while another view is open
      if (id !== 'uplink' && root.JylliFivemViews && root.JylliFivemViews[id]) {
        if (!built[id]) built[id] = root.JylliFivemViews[id](views[id], ctx) || {}
        else if (built[id].refresh) built[id].refresh()
      }
    }
    function paintChips() {
      const r = S.report
      if (!r) { chips.innerHTML = ''; return }
      const cs = []
      cs.push(r.loc.installed ? `<span class="fv-chip" data-tone="ok">${esc(T('chInstalled'))}</span>` : `<span class="fv-chip" data-tone="idle">${esc(T('chNotInstalled'))}</span>`)
      if (r.running) cs.push(`<span class="fv-chip" data-tone="warn">${esc(T('chRunning'))}</span>`)
      if (!r.admin) cs.push(`<span class="fv-chip" data-tone="idle" title="${esc(T('chNoAdminWhy'))}">${esc(T('chNoAdmin'))}</span>`)
      chips.innerHTML = cs.join('')
    }

    // ── Uplink ──
    const uv = views.uplink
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
    const findings = el('div', 'fv-findings')
    uv.append(stage, findings)

    const vText = el('div', 'fv-vtext'), vActions = el('div', 'fv-actions'), live = el('p', 'fv-sr')
    live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite')
    verdict.append(vText, vActions, live)
    let announced = ''

    var radar = root.JylliFivemRadar.mount(radarHost, {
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
          `<button type="button" class="fv-x" data-act="remove" data-id="${esc(s.id)}" aria-label="${esc(T('removeServer', { name: s.name || s.host }))}"><i class="fa fa-xmark" aria-hidden="true"></i></button></div>`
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
      const btn = (act, icon, label, off, cls) => `<button type="button" class="${cls || 'fv-sec'}" data-act="${act}"${off ? ' disabled' : ''}><i class="fa fa-${icon}" aria-hidden="true"></i><span>${esc(label)}</span></button>`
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

    function paintFindings() {
      const r = S.report
      if (!r) { setHtml(findings, noReport()); return }
      const list = r.findings.filter(f => f.id !== 'route')
      const items = list.map(f => `<article class="fv-find" data-sev="${esc(f.sev)}"><div class="fv-find-t"><h4>${esc(T('t_' + f.id, f.vars))}</h4><p>${esc(T('w_' + f.id, f.vars))}</p></div>${f.action ? `<button type="button" class="fv-sec" data-act="${esc(f.action)}">${esc(T('a_' + f.id))}</button>` : ''}</article>`).join('')
      const ok = r.passed.filter(id => id !== 'route').length
      const head = `<div class="fv-sh"><h3 class="fv-h">${esc(T('preflight'))}</h3><button type="button" class="fv-sec" data-act="rescan"${S.scanning ? ' disabled' : ''}><i class="fa fa-rotate" aria-hidden="true"></i><span>${esc(S.scanning ? T('checking') : T('recheck'))}</span></button></div>`
      setHtml(findings, `${head}${S.scanError ? noReport() : ''}${items || `<p class="fv-muted">${esc(T('allClear'))}</p>`}${items && ok ? `<p class="fv-muted">${esc(T('passedN', { n: ok }))}</p>` : ''}`)
    }

    function paintLive() { radar.setActive(S.tracing && S.view === 'uplink'); radar.update({ analysis: analysis() }); paintVerdict(); paintStats(); paintHops() }
    // Rounds arriving while another view is open are only counted; show('uplink') repaints.
    function schedule() { if (S.paintT || S.disposed || S.view !== 'uplink') return; S.paintT = setTimeout(() => { S.paintT = 0; if (!S.disposed) paintLive() }, 400) }
    function paintAll() { paintChips(); paintRail(); paintLive(); paintFindings(); paintFit(); paintHist(); paintPass() }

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
      if (act === 'rescan') return scan()
      if (act === 'network') { try { root.showPage('network') } catch { /* navigation is optional */ } return }
      const go = { 'open-client': 'client', 'open-graphics': 'graphics', 'open-crash': 'crash', 'open-uplink': 'uplink' }[act]
      if (go) show(go)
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

    async function scan() {
      if (S.scanning) return
      S.scanning = true; S.scanError = false; paintFindings()
      const r = await A().fivem2Scan().catch(() => null)
      S.scanning = false
      if (S.disposed || (r && r.reason === 'premium_required')) return
      if (r && r.ok) { S.report = r.report; S.servers = r.servers; S.active = r.active; paintAll() }
      else { S.scanError = true; paintFindings(); ctx.toast(T('scanFail'), '', 'err') }
      for (const k of Object.keys(built)) if (built[k].refresh) built[k].refresh()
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
    ;(async () => {
      try { const raw = localStorage.getItem('fivem_bookmarks'); if (raw) { const list = JSON.parse(raw); if (Array.isArray(list) && list.length) await A().fivem2ImportBookmarks({ list }) } } catch { /* nothing to import */ }
      // Saved servers and any earlier measurement first: neither should wait for the scan.
      const [saved, snap] = await Promise.all([A().fivem2Servers().catch(() => null), A().fivem2RouteSnapshot().catch(() => null)])
      if (S.disposed) return
      if (saved && saved.ok) { S.servers = saved.servers; S.active = saved.active }
      const last = snap && snap.ok ? snap.last : null
      if (snap && snap.ok && snap.running && snap.state) { S.route = snap.state; S.meta = snap.meta; S.max = snap.meta.max || 0; S.tracing = true }
      else if (last && last.meta.id === S.active && last.state.rounds >= FRESH_ROUNDS && Date.now() - last.at < FRESH_MS) { S.route = last.state; S.meta = last.meta; S.done = { at: last.at, reason: 'earlier' } }
      paintAll()
      await scan()
      if (S.disposed) return
      loadHist(); loadPass()
      if (!S.tracing && !S.done && !S.starting && activeServer()) startTrace()
      if (activeServer()) refreshLive(S.active)
    })()

    root.registerPageCleanup('fivem', () => {
      S.disposed = true
      clearTimeout(S.paintT)
      for (const u of S.unsub) { try { u() } catch { /* gone */ } }
      try { A().fivem2RouteStop() } catch { /* gone */ }
      radar.destroy()
    })
  }
  api.mount = mount
})(typeof window !== 'undefined' ? window : globalThis)
