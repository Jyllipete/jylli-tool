'use strict'
// Latency tab: HTML builders. Every function takes `x` ({ T, esc, P, D }) and plain data and returns a string; page.js owns state,
// the DOM and every action (data-act attributes). Anything unread is drawn as a dash with the reason, never as a zero.
;(function (root) {
  const ico = (name, extra = '') => `<i class="fa fa-${name}${extra ? ' ' + extra : ''}" aria-hidden="true"></i>`
  const lang = () => root.currentLang || 'en'

  const nameOf = (x, file) => { const i = x.D.lookup(file); return i.id === 'unknown' ? i.file : x.T('dn_' + i.id) }
  const dur = (x, us) => x.P.durText(us, lang())
  const big = (x, us) => { const d = x.P.dur(us, lang()); return `${d.v}${d.u ? `<small>${d.u}</small>` : ''}` }
  const span = (x, seconds) => x.P.clock(seconds)
  const date = ts => { try { return new Date(ts).toLocaleString(lang() === 'fi' ? 'fi-FI' : undefined, { dateStyle: 'medium', timeStyle: 'short' }) } catch (e) { return '' } }
  const ago = (x, ms) => { const a = x.P.ago(ms); return x.T('ago_' + a.k, { n: a.n }) }

  // ── findings ──
  function findingVars(x, f) {
    const v = { ...f.vars, driver: f.driver != null ? nameOf(x, f.driver) : '' }
    if (v.us != null) v.us = dur(x, v.us)
    if (v.frame != null) v.frame = x.P.num(v.frame, 1, lang())
    if (v.ms != null) v.ms = x.P.num(v.ms, v.ms < 1 ? 2 : 1, lang())
    if (v.pct != null) v.pct = x.P.pctText(v.pct, lang())
    if (v.share != null) v.share = x.P.pctText(v.share, lang())
    if (v.seconds != null) v.time = span(x, v.seconds)
    if (v.reason != null) v.reason = x.T('why_' + String(v.reason).replace(/-/g, '_'))
    if (v.hz != null) v.hz = v.hz || 60
    return v
  }
  const FIND_ICON = { bad: 'triangle-exclamation', warn: 'circle-exclamation', info: 'circle-info' }
  function findings(x, list, { live = true } = {}) {
    if (!list.length) return `<div class="lt-empty ok">${ico('circle-check')}<span>${x.esc(x.T(live ? 'findNoneLive' : 'findNone'))}</span></div>`
    return `<ul class="lt-finds">${list.map(f => {
      const v = findingVars(x, f), key = f.id.replace(/-/g, '_')
      let act = ''
      if (f.driver != null) act = `<button type="button" class="nt-sec sm" data-act="driver" data-file="${x.esc(f.driver)}">${x.esc(x.T('findDriver'))}</button>`
      else if (f.id === 'timer-raised' && live) act = `<button type="button" class="nt-sec sm" data-act="timer-focus">${x.esc(x.T('timerCta'))}</button>`
      return `<li class="lt-find" data-tone="${f.tone}"><span class="lt-find-ico">${ico(FIND_ICON[f.tone])}</span><span class="lt-find-t"><b>${x.esc(x.T('fT_' + key, v))}</b><span>${x.esc(x.T('fS_' + key, v))}</span></span>${act}</li>`
    }).join('')}</ul>`
  }

  // ── headline ──
  /** { tone, eyebrow, title, lead, readout: { value(html), label, sub } | null } */
  function headline(x, state) {
    const r = state.report
    if (state.fatal) return { tone: 'danger', eyebrow: x.T('eyeFail'), title: x.T('vFailT'), lead: x.T('vFailS', { why: state.fatal }), readout: null }
    if (!r || r.verdict.id === 'waiting') return { tone: 'idle', eyebrow: x.T('eyeStart'), title: x.T('vStartT'), lead: x.T('vStartS'), readout: null }
    const v = r.verdict, vars = { driver: v.driver != null ? nameOf(x, v.driver) : '', time: span(x, r.seconds) }
    if (v.vars.us != null) { vars.us = dur(x, v.vars.us); vars.pct = x.P.pctText(v.vars.pct, lang()) }
    if (v.id === 'share') { vars.cpu = v.vars.cpu; vars.pct = x.P.pctText(v.vars.pct, lang()) }
    if (!r.traced) vars.reason = x.T('why_' + String((r.trace && r.trace.reason) || 'failed').replace(/-/g, '_'))
    const busiest = x.P.busiestCore(r)
    const readout = r.traced
      ? { value: big(x, v.vars.us), label: x.T('readLongest'), sub: x.T('readFrame', { pct: vars.pct }) }
      : busiest ? { value: `${x.esc(x.P.pctText(busiest.total, lang()).replace(' %', ''))}<small>%</small>`, label: x.T('readShare'), sub: x.T('readShareSub', { cpu: busiest.n }) } : null
    return { tone: v.tone, eyebrow: x.T('eyeWindow', { time: vars.time }), title: x.T('vT_' + v.id, vars), lead: x.T('vS_' + v.id, vars), readout }
  }

  function stat(x, o) {
    const tag = o.file != null ? 'button' : 'div'
    return `<${tag} class="lt-stat" data-tone="${o.tone || ''}"${o.file != null ? ` type="button" data-act="driver" data-file="${x.esc(o.file)}"` : ''}><span class="lt-stat-k">${x.esc(o.k)}</span><b class="lt-stat-v">${o.v}</b><span class="lt-stat-s">${x.esc(o.s)}</span></${tag}>`
  }
  function stats(x, r, off) {
    const idle = off ? 'statOff' : 'statWaiting'
    const dash = '–'
    const peak = (p, kind, k) => stat(x, p
      ? { k, v: big(x, p.maxUs), s: p.count ? nameOf(x, p.driver) : x.T('statNone'), tone: x.F.grade(p.maxUs, kind), file: p.count ? p.driver : null }
      : { k, v: dash, s: x.T(r ? 'statUntraced' : idle) })
    const core = r ? x.P.busiestCore(r) : null
    const timer = r && r.timer
    return peak(r && r.dpc, 'dpc', x.T('statDpc'))
      + peak(r && r.isr, 'isr', x.T('statIsr'))
      + stat(x, core ? { k: x.T('statCore'), v: `${x.esc(x.P.pctText(core.total, lang()).replace(' %', ''))}<small>%</small>`, s: x.T('statCoreS', { cpu: core.n }), tone: core.level >= 4 ? 'warn' : 'ok' } : { k: x.T('statCore'), v: dash, s: x.T(idle) })
      + stat(x, timer ? { k: x.T('statTimer'), v: `${x.P.num(timer.curMs, timer.curMs < 1 ? 2 : 1, lang())}<small>ms</small>`, s: x.T(timer.curMs < x.F.T.TIMER_RAISED_MS ? 'statTimerFast' : 'statTimerDefault') } : { k: x.T('statTimer'), v: dash, s: x.T(idle) })
  }

  // ── the leaderboard: page.js keeps one <button> per file and rewrites only its inside ──
  function culpritInner(x, row) {
    const i = row.info
    const sub = i.id === 'unknown' ? x.T('dk_other') : row.file ? `${row.file} · ${x.T('dk_' + i.kind)}` : x.T('dk_other')
    return `<span class="lt-cu-ico">${ico(i.icon)}</span>
      <span class="lt-cu-name"><b>${x.esc(nameOf(x, row.file))}</b><span>${x.esc(sub)}</span></span>
      <span class="lt-cu-bar" aria-hidden="true"><i style="width:${row.bar.toFixed(1)}%"></i><s style="left:${(x.P.logPos(x.F.T.DPC_WARN_US) * 100).toFixed(1)}%"></s><s class="b" style="left:${(x.P.logPos(x.F.T.DPC_BAD_US) * 100).toFixed(1)}%"></s></span>
      <span class="lt-cu-peak mono"><b>${x.esc(dur(x, row.peakUs))}</b><span>${row.peakKind === 'isr' ? 'ISR' : 'DPC'}</span></span>
      <span class="lt-cu-rate mono"><b>${x.esc(x.P.countText(Math.round(row.perSec)))}</b><span>${x.esc(x.T('perSec'))}</span></span>
      <span class="lt-cu-share mono"><b>${x.esc(x.P.pctText(row.share, lang()))}</b><span>${x.esc(x.T('ofDriverTime'))}</span></span>
      <span class="lt-cu-go">${ico('chevron-right')}</span>`
  }
  const culpritLabel = (x, row) => x.T('rowLabel', { driver: nameOf(x, row.file), us: dur(x, row.peakUs), share: x.P.pctText(row.share, lang()) })
  const culpritButton = (x, row) => `<button type="button" class="lt-cu" data-act="driver" data-file="${x.esc(row.file)}" data-tone="${row.grade}" aria-label="${x.esc(culpritLabel(x, row))}">${culpritInner(x, row)}</button>`

  function cores(x, r) {
    const cells = x.P.coreCells(r)
    if (!cells.length) return `<div class="lt-empty">${ico('microchip')}<span>${x.esc(x.T(r ? 'coresUnread' : 'statWaiting'))}</span></div>`
    return `<ul class="lt-cores">${cells.map(c => `<li data-level="${c.level}" title="${x.esc(x.T('coreTip', { cpu: c.n, dpc: x.P.pctText(c.dpc, lang()), isr: x.P.pctText(c.isr, lang()) }))}"><span class="lt-core-bar"><i style="height:${c.fill.toFixed(0)}%"></i></span><b class="mono">${x.esc(x.P.pctText(c.total, lang()))}</b><span>${x.esc(x.T('cpuN', { cpu: c.n }))}</span></li>`).join('')}</ul>`
  }

  function spikeRows(x, list, frameMs, when) {
    return `<ul class="lt-spikes">${list.map(s => {
      const g = x.F.grade(s.us, s.kind), frame = s.us >= frameMs * 1000
      return `<li><button type="button" data-act="driver" data-file="${x.esc(s.driver)}" data-tone="${g}"><span class="lt-sp-t mono">${x.esc(when(s.t))}</span><b class="mono">${x.esc(dur(x, s.us))}</b><span class="lt-sp-d">${x.esc(nameOf(x, s.driver))}</span><span class="lt-sp-m">${s.kind === 'isr' ? 'ISR' : 'DPC'} · ${x.esc(x.T('cpuN', { cpu: s.cpu }))}${frame ? ` · <em>${x.esc(x.T('overFrame'))}</em>` : ''}</span></button></li>`
    }).join('')}</ul>`
  }
  function spikes(x, r, now) {
    if (!r || !r.traced) return `<div class="lt-empty">${ico('wave-square')}<span>${x.esc(x.T(r ? 'statUntraced' : 'statWaiting'))}</span></div>`
    const list = x.P.recentSpikes(r, 8)
    if (!list.length) return `<div class="lt-empty ok">${ico('circle-check')}<span>${x.esc(x.T('spikesNone', { time: span(x, r.seconds), us: dur(x, x.F.T.DPC_WARN_US) }))}</span></div>`
    return spikeRows(x, list, r.frameMs, t => ago(x, now - t))
  }

  // ── timer ──
  function timer(x, state, r, recording) {
    const t = state.timer
    const cur = r && r.timer ? `${x.P.num(r.timer.curMs, r.timer.curMs < 1 ? 2 : 1, lang())} ms` : null
    let body = `<p class="lt-note">${x.esc(cur ? x.T(r.timer.curMs < x.F.T.TIMER_RAISED_MS ? 'timerNowFast' : 'timerNowDefault', { ms: cur }) : x.T('statWaiting'))}</p>`
    if (t && t.busy) body += `<div class="lt-timer-busy" role="status">${ico('circle-notch', 'fa-spin')}<span>${x.esc(x.T('timerBusy'))}</span></div>`
    else if (t && t.error) body += `<p class="lt-note warn" role="alert">${x.esc(x.T('timerErr_' + t.error.replace(/-/g, '_')))}</p>`
    else if (t && t.requests) {
      body += t.requests.length
        ? `<ul class="lt-timer-list">${t.requests.map(q => `<li title="${x.esc(q.path)}"><span><b>${x.esc(q.exe)}</b><span>${x.esc(q.processes > 1 ? x.T('timerProcs', { n: q.processes }) : q.path)}</span></span><b class="mono">${x.P.num(q.periodMs, q.periodMs % 1 ? 2 : 0, lang())} ms</b></li>`).join('')}</ul>`
        : `<div class="lt-empty ok">${ico('circle-check')}<span>${x.esc(x.T('timerNone'))}</span></div>`
      body += `<p class="lt-note">${x.esc(x.T('timerAt', { when: date(t.at) }))}</p>`
    }
    const busy = !!(t && t.busy)
    return `${body}<button type="button" class="nt-sec sm" data-act="timer"${busy || recording ? ' disabled' : ''}>${ico('magnifying-glass')}${x.esc(x.T(t && t.requests ? 'timerAgain' : 'timerCta'))}</button>${recording ? `<p class="lt-note">${x.esc(x.T('timerErr_recording'))}</p>` : ''}`
  }

  // ── driver sheet ──
  function driverSheet(x, file, row, r) {
    const i = x.D.lookup(file)
    const cell = (k, v) => `<div><dt>${x.esc(k)}</dt><dd class="mono">${v}</dd></div>`
    const nums = row ? `<dl class="lt-sh-nums">${cell(x.T('shMaxDpc'), x.esc(row.maxDpcUs ? dur(x, row.maxDpcUs) : '–'))}${cell(x.T('shMaxIsr'), x.esc(row.maxIsrUs ? dur(x, row.maxIsrUs) : '–'))}${cell(x.T('shLong'), String(row.over))}${cell(x.T('shShare'), x.esc(x.P.pctText(row.share, lang())))}</dl>` : ''
    const facts = x.valid(file) ? `<section class="lt-sh-sec"><h4>${x.esc(x.T('shFile'))}</h4><div data-facts><p class="lt-note">${ico('circle-notch', 'fa-spin')} ${x.esc(x.T('shReading'))}</p></div></section>` : ''
    return `<header class="nt-sheet-h lt-sh-h"><span class="lt-cu-ico">${ico(i.icon)}</span><div><h3>${x.esc(nameOf(x, file))}</h3><p class="mono">${x.esc(file || x.T('dk_other'))} · ${x.esc(x.T('dk_' + i.kind))}</p></div></header>
      <div class="lt-sh-body">${nums}${r ? `<p class="lt-note">${x.esc(x.T('shWindow', { time: span(x, r.seconds) }))}</p>` : ''}
        <section class="lt-sh-sec"><h4>${x.esc(x.T('shWhat'))}</h4><p>${x.esc(x.T('dw_' + i.id))}</p></section>
        <section class="lt-sh-sec"><h4>${x.esc(x.T('shHelp'))}</h4><p>${x.esc(x.T('dh_' + i.id))}</p></section>${facts}</div>
      <footer class="nt-sheet-f lt-sh-f">${file ? `<button type="button" class="nt-sec" data-copy>${ico('copy')}${x.esc(x.T('shCopy'))}</button>` : ''}<span class="lt-sp"></span><button type="button" class="nt-sec" data-close>${x.esc(x.T('close'))}</button>${i.tab ? `<button type="button" class="nt-cta" data-open="${i.tab}">${ico('arrow-right')}${x.esc(x.T('openTab', { tab: x.T('tab_' + i.tab) }))}</button>` : ''}</footer>`
  }
  function driverFacts(x, res) {
    if (!res || !res.ok) return `<p class="lt-note warn">${x.esc(x.T('shUnread'))}</p>`
    const f = res.info
    if (f.missing) return `<p class="lt-note">${x.esc(x.T('shMissing'))}</p>`
    const row = (k, v) => (v ? `<div><dt>${x.esc(k)}</dt><dd>${x.esc(v)}</dd></div>` : '')
    return `<dl class="lt-sh-facts">${row(x.T('shCompany'), f.company)}${row(x.T('shDesc'), f.description)}${row(x.T('shVersion'), f.version)}${row(x.T('shDate'), f.date)}${row(x.T('shPath'), f.path)}</dl>`
  }

  // ── recordings ──
  function durationChips(x, picked) {
    return `<div class="nt-chips-bar" role="group" aria-label="${x.esc(x.T('durLabel'))}">${x.P.DURATIONS.map(m => `<button type="button" class="nt-chip" data-act="duration" data-min="${m == null ? '' : m}" aria-pressed="${m === picked}">${x.esc(m == null ? x.T('durOpen') : x.T('durMin', { n: m }))}</button>`).join('')}</div>`
  }
  function autoRow(x, on) {
    return `<div class="lt-auto"><span><b>${x.esc(x.T('autoT'))}</b><span>${x.esc(x.T('autoS'))}</span></span><label class="j-switch"><input type="checkbox" data-act="auto"${on ? ' checked' : ''} aria-label="${x.esc(x.T('autoT'))}"><span class="j-switch-track"></span></label></div>`
  }
  function recorder(x, s) {
    return `<div class="nt-card-h"><div><b>${x.esc(x.T('recT'))}</b><span>${x.esc(x.T('recS'))}</span></div></div>
      ${durationChips(x, s.duration)}
      <div class="lt-rec-go"><button type="button" class="nt-cta" data-act="record"${s.capture ? ' disabled' : ''}>${ico('circle-dot')}${x.esc(x.T(s.capture ? 'recRunning' : 'recStart'))}</button><span class="lt-note">${x.esc(x.T('recKeeps'))}</span></div>
      ${autoRow(x, s.auto)}`
  }
  const sessionTitle = (x, s) => (s.tag && s.tag.type === 'game' ? s.tag.game : x.T('manual'))
  const toneName = (x, tone) => x.T('tone_' + (tone || 'idle'))
  function sessionList(x, list) {
    if (list == null) return `<div class="lt-sk-list"><span class="nt-sk"></span><span class="nt-sk"></span></div>`
    if (!list.length) return `<div class="lt-intro"><span class="lt-intro-ico">${ico('wave-square')}</span><b>${x.esc(x.T('emptyT'))}</b><p>${x.esc(x.T('emptyS'))}</p><ol>${[1, 2, 3].map(n => `<li><span>${n}</span>${x.esc(x.T('emptyStep' + n))}</li>`).join('')}</ol></div>`
    return `<ul class="lt-sessions">${list.map(s => `<li><button type="button" data-act="open" data-id="${x.esc(s.id)}" data-tone="${s.tone}">
      <span class="lt-se-ico">${ico(s.tag && s.tag.type === 'game' ? 'gamepad' : 'circle-dot')}</span>
      <span class="lt-se-name"><b>${x.esc(sessionTitle(x, s))}</b><span>${x.esc(date(s.startedAt))} · ${x.esc(span(x, s.seconds))}</span></span>
      <span class="lt-se-tone">${x.esc(toneName(x, s.tone))}</span>
      <span class="lt-se-v mono"><b>${x.esc(s.maxDpcUs == null ? '–' : dur(x, Math.max(s.maxDpcUs, s.maxIsrUs || 0)))}</b><span>${x.esc(x.T('readLongest'))}</span></span>
      <span class="lt-se-v mono"><b>${x.esc(s.spikesPerMin == null ? '–' : x.P.num(s.spikesPerMin, 1, lang()))}</b><span>${x.esc(x.T('perMin'))}</span></span>
      <span class="lt-se-d">${x.esc(s.traced ? nameOf(x, s.driver) : x.T('statUntraced'))}</span>
      <span class="lt-cu-go">${ico('chevron-right')}</span></button></li>`).join('')}</ul>`
  }

  function histogram(x, r) {
    const h = x.P.histogram(r, lang())
    if (!h) return `<div class="lt-empty">${ico('chart-column')}<span>${x.esc(x.T('statUntraced'))}</span></div>`
    return `<ul class="lt-hist">${h.map(b => `<li data-grade="${b.grade}" title="${x.esc(x.T('histTip', { range: b.label, dpc: b.dpc.toLocaleString(), isr: b.isr.toLocaleString() }))}"><span class="lt-hist-n mono">${x.P.countText(b.dpc + b.isr)}</span><span class="lt-hist-bars"><i class="d" style="height:${b.dpcH.toFixed(1)}%"></i><i class="i" style="height:${b.isrH.toFixed(1)}%"></i></span><span class="lt-hist-l">${x.esc(b.label)}</span></li>`).join('')}</ul>`
  }
  const legend = (x, counters) => `<ul class="lt-legend"><li><i class="d"></i>${x.esc(x.T(counters ? 'legDpcShare' : 'legDpc'))}</li><li><i class="i"></i>${x.esc(x.T(counters ? 'legIsrShare' : 'legIsr'))}</li>${counters ? '' : `<li><i class="w"></i>${x.esc(x.T('legWarn'))}</li><li><i class="b"></i>${x.esc(x.T('legBad'))}</li>`}</ul>`

  function detail(x, s, others) {
    const r = s.report, rows = x.P.culprits(r).slice(0, 10), worst = x.P.worstSpikes(r, 15)
    const h = headline(x, { report: r })
    const stop = s.reason && s.reason !== 'user' && s.reason !== 'done' ? `<span class="nt-chip-s">${x.esc(x.T('end_' + s.reason.replace(/-/g, '_')))}</span>` : ''
    const cell = (k, v, tone) => `<div data-tone="${tone || ''}"><dt>${x.esc(k)}</dt><dd class="mono">${v}</dd></div>`
    return `<div class="lt-de-bar"><button type="button" class="nt-sec sm" data-act="back">${ico('arrow-left')}${x.esc(x.T('back'))}</button><span class="lt-sp"></span>
        <button type="button" class="nt-cta sm" data-act="compare"${others ? '' : ' disabled'} title="${x.esc(others ? '' : x.T('cmpNeedTwo'))}">${ico('code-compare')}${x.esc(x.T('compare'))}</button>
        <button type="button" class="nt-sec sm" data-act="export">${ico('file-export')}${x.esc(x.T('export'))}</button>
        <button type="button" class="nt-sec sm" data-act="delete">${ico('trash')}${x.esc(x.T('delete'))}</button></div>
      <section class="nt-stage lt-stage lt-de-stage">
        <div class="nt-verdict" data-tone="${h.tone}"><span class="nt-eyebrow"><span class="nt-dot"></span>${x.esc(sessionTitle(x, s))} · ${x.esc(date(s.startedAt))} · ${x.esc(span(x, r.seconds))} ${stop}</span><h2 class="nt-title">${x.esc(h.title)}</h2><p class="nt-lead">${x.esc(h.lead)}</p></div>
        <div data-chart></div>${legend(x, !r.traced)}
        <dl class="lt-de-nums">${cell(x.T('statDpc'), r.dpc ? big(x, r.dpc.maxUs) : '–', r.dpc && x.F.grade(r.dpc.maxUs, 'dpc'))}${cell(x.T('p99'), r.dpc ? big(x, r.dpc.p99Us) : '–', r.dpc && x.F.grade(r.dpc.p99Us, 'dpc'))}${cell(x.T('statIsr'), r.isr ? big(x, r.isr.maxUs) : '–', r.isr && x.F.grade(r.isr.maxUs, 'isr'))}${cell(x.T('longPerMin'), r.spikesPerMin == null ? '–' : x.P.num(r.spikesPerMin, 1, lang()))}</dl>
      </section>
      <div class="lt-grid">
        <div class="lt-col">
          <section class="nt-card"><div class="nt-card-h"><div><b>${x.esc(x.T('culT'))}</b><span>${x.esc(x.T('culSRec'))}</span></div></div>${rows.length ? `<div class="lt-culprits">${rows.map(row => culpritButton(x, row)).join('')}</div>` : `<div class="lt-empty">${ico('wave-square')}<span>${x.esc(x.T('statUntraced'))}</span></div>`}</section>
          <section class="nt-card"><div class="nt-card-h"><div><b>${x.esc(x.T('coresT'))}</b><span>${x.esc(x.T('coresSRec'))}</span></div></div>${cores(x, r)}</section>
          <section class="nt-card"><div class="nt-card-h"><div><b>${x.esc(x.T('histT'))}</b><span>${x.esc(x.T('histS'))}</span></div></div>${histogram(x, r)}</section>
        </div>
        <div class="lt-col">
          <section class="nt-card"><div class="nt-card-h"><div><b>${x.esc(x.T('findT'))}</b></div></div>${findings(x, r.findings, { live: false })}</section>
          <section class="nt-card"><div class="nt-card-h"><div><b>${x.esc(x.T('worstT'))}</b></div></div>${worst.length ? spikeRows(x, worst, r.frameMs, t => '+' + span(x, (t - s.startedAt) / 1000)) : `<div class="lt-empty ok">${ico('circle-check')}<span>${x.esc(r.traced ? x.T('spikesNone', { time: span(x, r.seconds), us: dur(x, x.F.T.DPC_WARN_US) }) : x.T('statUntraced'))}</span></div>`}</section>
        </div>
      </div>`
  }

  function comparePicker(x, list, currentId) {
    return `<header class="nt-sheet-h"><h3>${x.esc(x.T('pickT'))}</h3><p>${x.esc(x.T('pickS'))}</p></header>
      <div class="lt-sh-body"><ul class="lt-pick">${list.filter(s => s.id !== currentId).map(s => `<li><button type="button" data-pick="${x.esc(s.id)}" data-tone="${s.tone}"><span><b>${x.esc(sessionTitle(x, s))}</b><span>${x.esc(date(s.startedAt))} · ${x.esc(span(x, s.seconds))}</span></span><span class="lt-se-tone">${x.esc(toneName(x, s.tone))}</span></button></li>`).join('')}</ul></div>
      <footer class="nt-sheet-f"><button type="button" class="nt-sec" data-close>${x.esc(x.T('cancel'))}</button></footer>`
  }

  const DIR_ICON = { better: 'arrow-down', worse: 'arrow-up', same: 'equals' }
  const CMP_TONE = { better: 'ok', worse: 'danger', mixed: 'warn', same: 'idle' }
  function compare(x, c) {
    const res = c.result
    const bar = `<div class="lt-de-bar"><button type="button" class="nt-sec sm" data-act="back">${ico('arrow-left')}${x.esc(x.T('back'))}</button></div>`
    const who = (m, k) => `<div class="lt-cmp-who"><span>${x.esc(x.T(k))}</span><b>${x.esc(sessionTitle(x, m))}</b><span>${x.esc(date(m.startedAt))} · ${x.esc(span(x, m.seconds))}</span></div>`
    const heads = `<div class="lt-cmp-heads">${who(c.before, 'before')}<span class="lt-cmp-arrow">${ico('arrow-right')}</span>${who(c.after, 'after')}</div>`
    if (!res.ok) return `${bar}<section class="nt-stage lt-stage">${heads}<div class="nt-verdict" data-tone="idle"><h2 class="nt-title">${x.esc(x.T('cmpNoT'))}</h2><p class="nt-lead">${x.esc(x.T('cmpNo_' + res.why, { n: x.minCompare }))}</p></div></section>`
    const value = (key, v) => (key === 'rate' ? x.P.num(v, 1, lang()) : dur(x, v))
    return `${bar}<section class="nt-stage lt-stage">${heads}
        <div class="nt-verdict" data-tone="${CMP_TONE[res.headline]}"><span class="nt-eyebrow"><span class="nt-dot"></span>${x.esc(x.T('cmpEye'))}</span><h2 class="nt-title">${x.esc(x.T('cmpT_' + res.headline))}</h2><p class="nt-lead">${x.esc(x.T('cmpS_' + res.headline))}</p>${res.sameContext ? '' : `<p class="lt-note warn">${ico('triangle-exclamation')} ${x.esc(x.T('cmpContext'))}</p>`}</div></section>
      <section class="nt-card"><div class="nt-card-h"><div><b>${x.esc(x.T('cmpNumT'))}</b><span>${x.esc(x.T('cmpNumS'))}</span></div></div>
        <ul class="lt-cmp">${res.rows.map(m => `<li data-dir="${m.dir}"${m.primary ? ' data-primary="1"' : ''}><span class="lt-cmp-k"><b>${x.esc(x.T('m_' + m.key))}</b><span>${x.esc(x.T(m.primary ? 'cmpPrimary' : 'cmpSecondary'))}</span></span><span class="mono">${x.esc(value(m.key, m.a))}</span>${ico('arrow-right')}<b class="mono">${x.esc(value(m.key, m.b))}</b><span class="lt-cmp-d">${ico(DIR_ICON[m.dir])}${x.esc(x.T('dir_' + m.dir))}</span></li>`).join('')}</ul></section>
      <section class="nt-card"><div class="nt-card-h"><div><b>${x.esc(x.T('cmpDrvT'))}</b><span>${x.esc(x.T('cmpDrvS'))}</span></div></div>
        ${res.drivers.length ? `<ul class="lt-cmp">${res.drivers.map(d => `<li data-dir="${d.dir}"><span class="lt-cmp-k"><b>${x.esc(nameOf(x, d.file))}</b><span class="mono">${x.esc(d.file)}</span></span><span class="mono">${x.esc(d.a ? dur(x, d.a) : '–')}</span>${ico('arrow-right')}<b class="mono">${x.esc(d.b ? dur(x, d.b) : '–')}</b><span class="lt-cmp-d">${ico(DIR_ICON[d.dir])}${x.esc(x.T('dir_' + d.dir))}</span></li>`).join('')}</ul>` : `<div class="lt-empty">${ico('equals')}<span>${x.esc(x.T('cmpDrvNone'))}</span></div>`}</section>`
  }

  root.JylliLatencyViews = { nameOf, findings, headline, stats, culpritInner, culpritLabel, culpritButton, cores, spikes, timer, driverSheet, driverFacts, durationChips, autoRow, recorder, sessionTitle, sessionList, histogram, legend, detail, comparePicker, compare, date, dur, ago }
  if (typeof module !== 'undefined' && module.exports) module.exports = root.JylliLatencyViews
})(typeof window !== 'undefined' ? window : globalThis)
