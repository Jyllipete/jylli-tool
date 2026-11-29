'use strict'
// Scheduler tab "Rhythm": HTML builders. Pure string functions of the page context { T, esc, P, S }; page.js owns state, events and focus.
;(function (root) {
  const V = {}
  root.JylliSchedulerViews = V
  if (typeof module !== 'undefined' && module.exports) module.exports = V

  const icon = (n, extra) => `<i class="fa fa-${n}${extra ? ' ' + extra : ''}" aria-hidden="true"></i>`
  const now = () => Date.now()

  const fmt = (ctx, ts, opts) => { try { return new Date(ts).toLocaleString(ctx.locale(), opts) } catch (e) { return '' } }
  const clock = (ctx, ts) => fmt(ctx, ts, { hour: '2-digit', minute: '2-digit', hour12: false })
  V.dayName = (ctx, ts) => {
    const a = new Date(ts), b = new Date(now())
    const diff = Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()) - new Date(b.getFullYear(), b.getMonth(), b.getDate())) / 86400000)
    return diff === 0 ? ctx.T('wkToday') : diff === 1 ? ctx.T('wkTomorrow') : ctx.T('dow' + a.getDay()) + ' ' + a.getDate() + '.' + (a.getMonth() + 1) + '.'
  }
  const left = (ctx, ts) => { const c = ctx.P.countdown(ts - now()); return ctx.T(c.key, c.vars) }
  const ago = (ctx, ts) => { const a = ctx.P.age(now() - ts); return ctx.T(a.key, a.vars) }
  V.left = left
  V.nameOf = (ctx, id) => { const r = ctx.S.snap && ctx.S.snap.routines.find(x => x.id === id); return r ? ctx.P.nameOf(ctx.T, r) : id.replace(/^JT_/, '') }
  const stepIcon = (ctx, id) => { const s = ctx.S.snap && ctx.S.snap.steps.find(x => x.id === id); return s ? s.icon : 'clock' }

  // ── banners ──
  V.banners = ctx => {
    const { T, esc, P, S } = ctx
    const s = S.snap
    if (!s) return ''
    let h = ''
    if (s.admin === false) {
      h += `<div class="nt-banner"><span class="nt-banner-ico">${icon('shield-halved')}</span><span class="nt-banner-t"><b>${esc(T('adminT'))}</b><span>${esc(T('adminB'))}</span></span>
        <button type="button" class="nt-sec sm" data-act="relaunch">${esc(T('relaunch'))}</button></div>`
    }
    const a = s.away
    if (a) {
      const bits = [T('awayRuns', { n: a.runs })]
      if (a.freed) bits.push(T('awayFreed', { freed: P.fmtBytes(a.freed) }))
      if (a.failed) bits.push(T('awayFailed', { n: a.failed }))
      if (a.game) bits.push(T('awayGame', { n: a.game }))
      if (a.skipped - a.game > 0) bits.push(T('awaySkipped', { n: a.skipped - a.game }))
      const items = (a.items || []).map(i => `<li data-status="${esc(i.status)}">${icon(i.status === 'ok' ? 'circle-check' : i.status === 'failed' ? 'triangle-exclamation' : 'forward')}<span>${esc(V.nameOf(ctx, i.task))}</span><em>${esc(i.status === 'ok' && i.freed ? P.fmtBytes(i.freed) : T('h_' + i.status))} · ${esc(ago(ctx, i.at))}</em></li>`).join('')
      h += `<div class="nt-banner sd-away" data-tone="info"><span class="nt-banner-ico">${icon('moon')}</span><span class="nt-banner-t"><b>${esc(T('awayT'))}</b><span>${esc(bits.join(' · '))}</span></span>
        <button type="button" class="nt-sec sm" data-act="ack">${esc(T('awayAck'))}</button><ul class="sd-away-list">${items}</ul></div>`
    }
    return h
  }

  // ── stage ──
  V.stageTone = ctx => (ctx.S.snap ? ctx.S.snap.verdict.tone : ctx.S.failed ? 'danger' : 'idle')

  V.starterCards = ctx => {
    const { T, esc, P, S } = ctx
    const cards = ((S.snap && S.snap.starters) || []).map(s => `<button type="button" class="sd-starter" data-act="starter" data-id="${esc(s.id)}">
      <span class="sd-starter-ico">${icon(s.icon)}</span><b>${esc(T('st_' + s.id))}</b><span>${esc(T('st_' + s.id + '_d'))}</span><em>${esc(P.whenText(T, s.when))}</em></button>`).join('')
    return `<div class="sd-starters">${cards}<button type="button" class="sd-starter own" data-act="new"><span class="sd-starter-ico">${icon('plus')}</span><b>${esc(T('st_custom'))}</b><span>${esc(T('st_custom_d'))}</span></button></div>`
  }

  V.hero = ctx => {
    const { T, esc, P, S } = ctx
    const s = S.snap
    if (!s) {
      if (S.failed) {
        return `<div class="sd-eyebrow"><span class="sd-dot"></span>${esc(T('failEyebrow'))}</div><h2 class="sd-title">${esc(T('failT'))}</h2><p class="sd-lead">${esc(T('failS'))}</p>
          <div class="sd-actions"><button type="button" class="nt-cta" data-act="rescan">${icon('arrows-rotate')}${esc(T('retry'))}</button></div>`
      }
      return `<div class="sd-eyebrow"><span class="sd-dot"></span>${esc(T('loading'))}</div><div class="nt-sk sd-sk-big"></div><div class="nt-sk sd-sk-line"></div><div class="sd-stats">${'<div class="nt-sk sd-sk-stat"></div>'.repeat(4)}</div>`
    }
    const v = s.verdict
    const eyebrow = `<div class="sd-eyebrow"><span class="sd-dot"></span>${esc(T('v_' + v.kind, { n: v.n }))}</div>`
    if (v.kind === 'none') return `${eyebrow}<h2 class="sd-title">${esc(T('noneT'))}</h2><p class="sd-lead">${esc(T('noneS'))}</p>${V.starterCards(ctx)}`
    const m = s.summary
    const running = s.routines.filter(r => r.running || S.running.has(r.id))
    let big, sub
    if (running.length) { big = T('runningBig'); sub = running.map(r => P.nameOf(T, r)).join(', ') } else if (m.next) {
      const r = s.routines.find(x => x.id === m.next.id)
      big = m.next.at <= now() ? T('dueNow') : left(ctx, m.next.at)
      sub = T('untilNext', { name: P.nameOf(T, r), day: V.dayName(ctx, m.next.at), time: clock(ctx, m.next.at) })
    } else {
      const ev = s.routines.find(r => r.enabled && r.when && (r.when.kind === 'startup' || r.when.kind === 'logon'))
      big = ev ? T(ev.when.kind === 'startup' ? 'atStartupBig' : 'atLogonBig') : T('nothingBig')
      sub = ev ? P.nameOf(T, ev) : T('nothingS')
    }
    const stat = (k, value, tone) => `<div${tone ? ` data-tone="${tone}"` : ''}><dd>${esc(value)}</dd><dt>${esc(T(k))}</dt></div>`
    const counted = m.runs30 - m.skipped30
    return `${eyebrow}
      <div class="sd-next"><div class="sd-big" ${m.next && !running.length ? `data-count="${m.next.at}"` : ''}>${esc(big)}</div><p class="sd-sub">${esc(sub)}</p></div>
      <dl class="sd-stats">${stat('stActive', m.active)}${stat('stPaused', m.paused)}${stat('stFreed', m.runs30 ? P.fmtBytes(m.freed30) : '–', m.freed30 ? 'ok' : '')}${stat('stRuns', counted > 0 ? m.ok30 + '/' + counted : '–', m.failed30 ? 'warn' : '')}</dl>`
  }

  // ── the week ──
  V.week = ctx => {
    const { T, esc, P, S } = ctx
    const s = S.snap
    const w = P.week(s ? s.routines : [], now(), s ? s.restore : null)
    const label = m => (m.restore ? T('wkRestoreMark', { day: V.dayName(ctx, m.at), time: clock(ctx, m.at) }) : T('wkMark', { name: V.nameOf(ctx, m.id), day: V.dayName(ctx, m.at), time: clock(ctx, m.at) }))
    let i = 0
    const rows = w.days.map((d, di) => {
      const date = new Date(d.start)
      const marks = d.marks.map(m => `<button type="button" class="sd-mark ${m.restore ? 'restore' : 'sd-c' + m.c}" style="--x:${(m.x * 100).toFixed(2)}%;--lane:${m.lane};--i:${i++}" ${m.restore ? 'data-act="open-restore"' : `data-act="show" data-id="${esc(m.id)}"`} aria-label="${esc(label(m))}" title="${esc(label(m))}"><span></span></button>`).join('')
      const bands = d.bands.map((b, bi) => {
        const text = T('wkBand', { name: V.nameOf(ctx, b.id), n: b.n })
        return `<button type="button" class="sd-band sd-c${b.c}" style="--x:${(b.from * 100).toFixed(2)}%;--w:${((b.to - b.from) * 100).toFixed(2)}%;--lane:${bi % 3}" data-act="show" data-id="${esc(b.id)}" aria-label="${esc(text)}" title="${esc(text)}"><span></span></button>`
      }).join('')
      return `<div class="sd-day${di === 0 ? ' today' : ''}"><span class="sd-day-n"><b${di === 0 ? ` title="${esc(T('wkToday'))}"` : ''}>${esc(T('dow' + date.getDay()))}</b><em>${date.getDate()}.${date.getMonth() + 1}.</em></span>
        <div class="sd-track">${bands}${marks}${di === 0 ? `<i class="sd-now" style="--x:${(w.nowX * 100).toFixed(2)}%" title="${esc(T('wkNow'))}"></i>` : ''}</div></div>`
    }).join('')
    const events = w.events.map(e => `<button type="button" class="sd-event sd-c${e.c}" data-act="show" data-id="${esc(e.id)}"><span class="sd-swatch"></span><em>${esc(T(e.kind === 'startup' ? 'wkStartup' : 'wkLogon'))}</em>${esc(V.nameOf(ctx, e.id))}</button>`).join('')
    const restore = s && s.restore && s.restore.days ? `<button type="button" class="sd-event restore" data-act="open-restore" title="${esc(T('wkRestoreNote'))}"><span class="sd-swatch"></span><em>${esc(T('wkRestore'))}</em>${esc(T('wkRestoreEvery', { n: s.restore.days }))}</button>` : ''
    const agenda = w.agenda.length ? w.agenda.map(a => `<li><button type="button" class="sd-agenda-b ${a.restore ? 'restore' : 'sd-c' + a.c}" ${a.restore ? 'data-act="open-restore"' : `data-act="show" data-id="${esc(a.id)}"`}><span class="sd-swatch"></span><span class="sd-agenda-n">${esc(a.restore ? T('wkRestore') : V.nameOf(ctx, a.id))}</span><em>${esc(V.dayName(ctx, a.at))} ${esc(clock(ctx, a.at))}</em></button></li>`).join('') : `<li class="sd-agenda-none">${esc(T('wkEmpty'))}</li>`
    return `<header class="sd-week-h"><b>${esc(T('wkTitle'))}</b><span>${esc(w.empty ? T('wkEmpty') : T('wkHint'))}</span></header>
      <div class="sd-ribbon"><div class="sd-axis" aria-hidden="true"><span></span><div><i>00</i><i>06</i><i>12</i><i>18</i><i>24</i></div></div>${rows}</div>
      <ol class="sd-agenda">${agenda}</ol>
      ${events || restore ? `<div class="sd-events">${events}${restore}</div>` : ''}`
  }

  // ── findings ──
  V.findings = ctx => {
    const { T, esc, S } = ctx
    const list = (S.snap && S.snap.findings) || []
    return list.map(f => {
      const vars = { ...f.vars, name: V.nameOf(ctx, f.routines[0]) }
      if (vars.step) vars.step = T('s_' + vars.step)
      const act = f.fix ? `<button type="button" class="nt-sec sm" data-act="fix" data-fid="${esc(f.id)}">${esc(T('fa_' + f.fix.act))}</button>` : ''
      const x = f.dismissible ? `<button type="button" class="sd-x" data-act="dismiss" data-fid="${esc(f.id)}" aria-label="${esc(T('dismiss'))}" title="${esc(T('dismiss'))}">${icon('xmark')}</button>` : ''
      return `<div class="sd-find" data-tone="${esc(f.tone)}"><span class="sd-find-ico">${icon(f.tone === 'bad' ? 'triangle-exclamation' : f.tone === 'warn' ? 'circle-exclamation' : 'lightbulb')}</span>
        <span class="sd-find-t"><b>${esc(T('fT_' + f.kind, vars))}</b><span>${esc(T('fS_' + f.kind, vars))}</span></span><span class="sd-find-act">${act}${x}</span></div>`
    }).join('')
  }

  // ── routines ──
  V.lastText = (ctx, r) => {
    const { T, P } = ctx
    if (r.running) return T('last_running')
    if (!r.lastAt) return T('last_never')
    const v = { ago: ago(ctx, r.lastAt), code: r.codeHex, freed: r.lastFreed != null ? P.fmtBytes(r.lastFreed) : '' }
    switch (r.lastStatus) {
      case 'ok': return T(r.lastFreed ? 'last_ok' : 'last_okPlain', v)
      case 'skipped': return T(r.lastReason === 'game' ? 'last_game' : 'last_skipped', v)
      case 'failed': return T(r.codeHex && r.codeHex !== '0x0' ? 'last_failedCode' : 'last_failed', v)
      case 'refused': return T('last_refused', v)
      case 'stopped': return T('last_stopped', v)
      case 'running': return T('last_running')
      default: return T('last_never')
    }
  }
  function nextCell(ctx, r) {
    const { T, esc } = ctx
    if (!r.enabled) return `<b>${esc(T('nx_paused'))}</b>`
    if (r.nextAt) return `<b data-count="${r.nextAt}">${esc(r.nextAt <= now() ? T('dueNow') : left(ctx, r.nextAt))}</b><span>${esc(V.dayName(ctx, r.nextAt))} ${esc(clock(ctx, r.nextAt))}</span>`
    const k = r.when && r.when.kind
    return `<b>${esc(T(k === 'startup' ? 'nx_startup' : k === 'logon' ? 'nx_logon' : 'nx_none'))}</b>`
  }
  function bars(ctx, r) {
    const { T, esc, P } = ctx
    if (r.origin !== 'jylli') return `<span class="sd-nobars">${esc(T('noRecords'))}</span>`
    const c = P.barCounts(r.bars)
    const cells = Array.from({ length: 10 - r.bars.length }, () => '<i class="none"></i>').join('') + r.bars.map(b => `<i data-s="${esc(b.status)}" style="--h:${b.h.toFixed(2)}"></i>`).join('')
    return `<button type="button" class="sd-bars" data-act="history" data-id="${esc(r.id)}" aria-label="${esc(c.n ? T('barsAria', c) : T('last_never'))}" title="${esc(c.n ? T('barsAria', c) : T('last_never'))}">${cells}</button>`
  }

  V.row = (ctx, r) => {
    const { T, esc, P, S } = ctx
    const name = P.nameOf(T, r)
    const running = r.running || S.running.has(r.id)
    const state = running ? 'running' : r.state
    const colour = P.colourMap(S.snap.routines)[r.id]
    const shown = r.steps.length > 3 ? 2 : r.steps.length   // at most three discs: two steps and a count
    const icons = (shown ? r.steps.slice(0, shown) : [null]).map(id => `<span>${icon(id ? stepIcon(ctx, id) : 'clock')}</span>`).join('') + (r.steps.length > shown && shown ? `<span class="more">+${r.steps.length - shown}</span>` : '')
    const conds = P.condList(T, r.opts, r.when)
    const sentence = [P.whenText(T, r.when), ...conds].join(' · ')
    const legacy = r.origin === 'legacy'
    return `<li class="sd-row sd-c${colour}" data-id="${esc(r.id)}" data-state="${state}"${S.flash === r.id ? ' data-flash="1"' : ''}>
      <label class="sd-check"><input type="checkbox" data-sel="${esc(r.id)}"${S.sel.has(r.id) ? ' checked' : ''} aria-label="${esc(T('selectRow', { name }))}"></label>
      <span class="sd-icons" aria-hidden="true">${icons}</span>
      <div class="sd-row-main">
        <div class="sd-row-name"><b title="${esc(r.steps.map(s => T('s_' + s)).join(', '))}">${esc(name)}</b><span class="sd-pill" data-state="${state}">${esc(T('st_' + state))}</span>${legacy ? `<span class="nt-chip-s risk2">${esc(T('legacyTag'))}</span>` : ''}</div>
        <p class="sd-row-when">${esc(sentence)}</p>
        <p class="sd-row-last" data-status="${esc(running ? 'running' : r.lastStatus)}">${esc(running ? T('last_running') : V.lastText(ctx, r))}</p>
      </div>
      <div class="sd-row-next">${nextCell(ctx, r)}</div>
      <div class="sd-row-bars">${bars(ctx, r)}</div>
      <div class="sd-row-act">
        ${legacy && r.upgradable ? `<button type="button" class="nt-sec sm warn" data-act="upgrade" data-id="${esc(r.id)}">${icon('circle-up')}${esc(T('upgrade'))}</button>` : ''}
        <button type="button" class="nt-sec sm sd-run" data-act="run" data-id="${esc(r.id)}"${running ? ' aria-disabled="true"' : ''}>${running ? icon('spinner', 'fa-spin') : icon('play')}<span>${esc(running ? T('running') : T('runNow'))}</span></button>
        <button type="button" class="nt-sw${S.pending.has(r.id) ? ' busy' : ''}" role="switch" aria-checked="${r.enabled}" data-act="toggle" data-id="${esc(r.id)}" aria-label="${esc(T(r.enabled ? 'swPause' : 'swResume', { name }))}"${S.pending.has(r.id) ? ' aria-disabled="true"' : ''}><span class="nt-knob"></span></button>
        ${legacy ? '' : `<button type="button" class="sd-icobtn" data-act="edit" data-id="${esc(r.id)}" aria-label="${esc(T('editName', { name }))}" title="${esc(T('edit'))}"${running ? ' disabled' : ''}>${icon('pen')}</button>`}
        <button type="button" class="sd-icobtn" data-act="menu" data-id="${esc(r.id)}" aria-haspopup="true" aria-expanded="${S.menu === r.id}" aria-label="${esc(T('moreName', { name }))}" title="${esc(T('more'))}">${icon('ellipsis')}</button>
        ${S.menu === r.id ? `<div class="sd-menu">
          ${r.steps.length ? `<button type="button" data-act="duplicate" data-id="${esc(r.id)}">${icon('clone')}${esc(T('dup'))}</button>` : ''}
          <button type="button" data-act="history" data-id="${esc(r.id)}">${icon('clock-rotate-left')}${esc(T('hist'))}</button>
          <button type="button" class="danger" data-act="delete" data-id="${esc(r.id)}">${icon('trash')}${esc(T('del'))}</button></div>` : ''}
      </div></li>`
  }

  V.list = ctx => {
    const { T, esc, S } = ctx
    if (!S.snap) {
      if (S.failed) return `<div class="nt-empty">${icon('plug-circle-xmark')}<b>${esc(T('failT'))}</b><span>${esc(T('failS'))}</span></div>`
      return `<div class="sd-sk-rows">${'<div class="nt-sk sd-sk-row"></div>'.repeat(3)}</div>`
    }
    if (!S.snap.routines.length) return `<div class="nt-empty">${icon('calendar-plus')}<b>${esc(T('emptyT'))}</b><span>${esc(T('emptyS'))}</span></div>`
    return `<ul class="sd-rows">${S.snap.routines.map(r => V.row(ctx, r)).join('')}</ul>`
  }

  V.listHead = ctx => {
    const { T, esc, S } = ctx
    const rows = (S.snap && S.snap.routines) || []
    if (S.sel.size) {
      return `<div class="sd-bulk" role="toolbar" aria-label="${esc(T('bulkLabel'))}"><b>${esc(T('selected', { n: S.sel.size }))}</b>
        <button type="button" class="nt-sec sm" data-act="bulk-pause">${icon('pause')}${esc(T('pause'))}</button>
        <button type="button" class="nt-sec sm" data-act="bulk-resume">${icon('play')}${esc(T('resume'))}</button>
        <button type="button" class="nt-sec sm sd-danger" data-act="bulk-delete">${icon('trash')}${esc(T('del'))}</button>
        <button type="button" class="nt-sec sm" data-act="bulk-clear">${esc(T('clear'))}</button></div>`
    }
    return `<div class="sd-list-t"><b>${esc(T('listT'))}</b>${rows.length ? `<span>${esc(T('listN', { n: rows.length }))}</span>` : ''}</div>
      ${rows.length > 1 ? `<button type="button" class="nt-sec sm" data-act="select-all">${icon('check-double')}${esc(T('selectAll'))}</button>` : ''}`
  }

  // ── history sheet ──
  V.history = (ctx, r, data) => {
    const { T, esc, P } = ctx
    const name = P.nameOf(T, r)
    const runs = (data && data.runs) || []
    const stepLine = s => {
      const bits = []
      if (s.skipped === 'app') bits.push(T('hStepApp'))
      else if (!s.ok) bits.push(s.err === 'purge_failed' ? T('hStepPurge') : s.err || T('hStepFail'))
      else if (s.id === 'free-ram') bits.push(T('hStepMem', { mb: s.memMB }))
      else if (s.files || s.freed) bits.push(T('hStepFreed', { freed: P.fmtBytes(s.freed), n: s.files }))
      else bits.push(T('hStepOk'))
      if (s.tooNew) bits.push(T('hStepNew', { n: s.tooNew }))
      if (s.personal) bits.push(T('hStepPersonal', { n: s.personal }))
      if (s.inUse) bits.push(T('hStepInUse', { n: s.inUse }))
      return `<li data-ok="${s.ok}">${icon(s.skipped ? 'forward' : s.ok ? 'check' : 'xmark')}<b>${esc(T('s_' + s.id))}</b><span>${esc(bits.join(' · '))}</span></li>`
    }
    const items = runs.map((x, i) => {
      const t = P.took(x.ms)
      const summary = x.status === 'skipped' ? T(x.reason === 'game' ? 'hSkippedGame' : 'h_skipped') : [x.freed ? T('awayFreed', { freed: P.fmtBytes(x.freed) }) : T('h_' + x.status), T(t.key, t.vars)].join(' · ')
      return `<li class="sd-hrun" data-status="${esc(x.status)}" style="--i:${Math.min(i, 12)}"><span class="sd-hdot">${icon(x.status === 'ok' ? 'check' : x.status === 'failed' ? 'xmark' : 'forward')}</span>
        <div><div class="sd-hrun-h"><b>${esc(fmt(ctx, x.at, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }))}</b><span>${esc(summary)}</span></div>
        ${x.steps.length ? `<ul>${x.steps.map(stepLine).join('')}</ul>` : ''}</div></li>`
    }).join('')
    const empty = `<div class="nt-empty">${icon('clock-rotate-left')}<b>${esc(T('histEmpty'))}</b><span>${esc(T(r.origin === 'legacy' ? 'histLegacy' : 'histEmptyS'))}</span></div>`
    const tot = data && data.totals
    return `<header class="nt-sheet-h"><h3>${esc(name)}</h3><p>${esc(tot && tot.runs ? T('hTotal', { n: tot.runs, freed: P.fmtBytes(tot.freed) }) : T('histT'))}</p></header>
      ${r.lastStatus === 'failed' && r.codeHex && r.codeHex !== '0x0' ? `<p class="sd-hcode">${esc(T('hCode', { code: r.codeHex }))}</p>` : ''}
      <div class="sd-hbody" tabindex="0">${items ? `<ol class="sd-htimeline">${items}</ol>` : empty}</div>
      <footer class="nt-sheet-f"><button type="button" class="nt-sec" data-close>${esc(T('close'))}</button></footer>`
  }

  // ── composer sheet: every control is rendered once; page.js only flips attributes, so focus never jumps ──
  const segBtn = (ctx, group, value, label) => `<button type="button" class="sd-seg-b" data-set="${group}" data-v="${value}" aria-pressed="false">${ctx.esc(label)}</button>`

  V.composer = (ctx, mode) => {
    const { T, esc, S } = ctx
    const steps = S.snap.steps
    const groups = ['clean', 'speed', 'network'].map(g => `<div class="sd-group"><span class="sd-group-n">${esc(T('g_' + g))}</span><div class="sd-tiles">${steps.filter(s => s.group === g).map(s => `
      <button type="button" class="sd-tile" data-step="${s.id}" aria-pressed="false"${s.available ? '' : ' disabled'}>
        <span class="sd-tile-ico">${icon(s.icon)}</span><span class="sd-tile-t"><b>${esc(T('s_' + s.id))}</b><span>${esc(s.available ? T('sd_' + s.id) : T(s.why === 'gpu' ? 'why_' + s.requires : 'why_profile'))}</span></span>
        <span class="sd-lane" data-lane="${s.lane}">${esc(T('lane_' + s.lane))}</span><span class="sd-tick">${icon('check')}</span></button>`).join('')}</div></div>`).join('')
    const sw = (k) => `<div class="sd-cond" data-cond="${k}"><span><b id="sd-o-${k}">${esc(T('o_' + k))}</b><span>${esc(T('oh_' + k))}</span></span><button type="button" class="nt-sw" role="switch" aria-checked="false" aria-labelledby="sd-o-${k}" data-opt="${k}"><span class="nt-knob"></span></button></div>`
    const starters = mode === 'new' && S.snap.starters.length ? `<div class="sd-sec"><h4>${esc(T('starters'))}</h4><div class="sd-chips">${S.snap.starters.map(s => `<button type="button" class="nt-chip" data-starter="${esc(s.id)}" aria-pressed="false">${icon(s.icon)}${esc(T('st_' + s.id))}</button>`).join('')}</div></div>` : ''
    return `<header class="nt-sheet-h"><h3>${esc(T(mode === 'edit' ? 'cmpEdit' : mode === 'dup' ? 'cmpDup' : 'cmpNew'))}</h3><p>${esc(T('cmpSub'))}</p></header>
      <div class="sd-comp">
        <div class="sd-form">
          ${starters}
          <div class="sd-sec"><h4>${esc(T('whatH'))}</h4>${groups}</div>
          <div class="sd-sec"><h4>${esc(T('whenH'))}</h4>
            <div class="sd-seg" role="group" aria-label="${esc(T('whenH'))}">${ctx.P.KINDS.map(k => segBtn(ctx, 'kind', k, T('k_' + k))).join('')}</div>
            <div class="sd-field" data-for="startup logon"><span>${esc(T('delayL'))}</span><div class="sd-seg" role="group" aria-label="${esc(T('delayL'))}">${[0, 2, 5, 10].map(n => segBtn(ctx, 'delay', n, n ? T('minN', { n }) : T('delay0'))).join('')}</div></div>
            <div class="sd-field" data-for="hourly"><span>${esc(T('hoursL'))}</span><div class="sd-seg" role="group" aria-label="${esc(T('hoursL'))}">${[1, 2, 4, 6, 12].map(n => segBtn(ctx, 'hours', n, T('hourN', { n }))).join('')}</div></div>
            <div class="sd-field" data-for="weekly"><span>${esc(T('daysL'))}</span><div class="sd-days" role="group" aria-label="${esc(T('daysL'))}">${[1, 2, 3, 4, 5, 6, 0].map(d => `<button type="button" class="sd-dayb" data-day="${d}" aria-pressed="false" aria-label="${esc(T('dowL' + d))}">${esc(T('dow' + d))}</button>`).join('')}</div></div>
            <div class="sd-inline">
              <label class="sd-field" data-for="daily weekly"><span>${esc(T('timeL'))}</span><input type="time" class="sd-input" data-time required></label>
              <div class="sd-field" data-for="weekly"><span>${esc(T('everyL'))}</span><div class="sd-seg" role="group" aria-label="${esc(T('everyL'))}">${[1, 2, 4].map(n => segBtn(ctx, 'every', n, T('every' + n))).join('')}</div></div>
            </div>
          </div>
          <div class="sd-sec"><h4>${esc(T('condH'))}</h4><div class="sd-conds">${['skipGame', 'acOnly', 'catchUp', 'wake'].map(sw).join('')}</div></div>
          <div class="sd-sec"><label class="sd-field"><span>${esc(T('nameL'))}</span><input type="text" class="sd-input" data-name maxlength="60" autocomplete="off" spellcheck="false"></label></div>
        </div>
        <aside class="sd-preview" aria-label="${esc(T('pvT'))}"><div data-preview></div></aside>
      </div>
      <div class="sd-comp-f">
        <label class="sd-ack" data-ack-row hidden><input type="checkbox" data-ack><span>${esc(T('ackL'))}</span></label>
        <p class="sd-err" role="alert" data-err hidden></p>
        <footer class="nt-sheet-f"><button type="button" class="nt-sec" data-close>${esc(T('cancel'))}</button><button type="button" class="nt-cta" data-save>${icon('check')}<span>${esc(T(mode === 'edit' ? 'save' : 'create'))}</span></button></footer>
      </div>`
  }

  /** The right side of the composer: a plain sentence, the next runs and exactly what will be touched. */
  V.preview = (ctx, d, pv) => {
    const { T, esc, P } = ctx
    if (!d.steps.length) return `<div class="sd-pv-empty">${icon('hand-pointer')}<span>${esc(T('pvPick'))}</span></div>`
    const name = d.label.trim() || P.defaultName(T, d.steps, d.when)
    const conds = P.condList(T, d.opts, d.when)
    const timed = d.when.kind !== 'startup' && d.when.kind !== 'logon'
    let runs = `<p class="sd-pv-note">${esc(T('pvEvent'))}</p>`
    if (timed) runs = pv && pv.runs.length ? `<ol class="sd-pv-runs">${pv.runs.map(t => `<li><b>${esc(V.dayName(ctx, t))}</b><span>${esc(clock(ctx, t))}</span></li>`).join('')}</ol>` : `<p class="sd-pv-note">${esc(T('pvNoRuns'))}</p>`
    const touch = !pv ? '<div class="nt-sk sd-sk-line"></div>' : pv.touches.map(t => {
      let body = `<p>${esc(T('pv_' + t.id, { drive: pv.systemDrive + ':' }))}</p>`
      if (t.paths) {
        const rules = [t.hours >= 48 ? T('pvAgeDays', { n: Math.round(t.hours / 24) }) : t.hours ? T('pvAge', { n: t.hours }) : T('pvAll')]
        if (t.protect) rules.push(T('pvKeep'))
        body = `<p>${esc(rules.join(' · '))}</p><ul>${t.paths.map(p => `<li${p.exists ? '' : ' class="missing"'}><code>${esc(p.path)}</code>${p.exists ? '' : `<em>${esc(T('pvMissing'))}</em>`}</li>`).join('')}${t.more ? `<li><em>${esc(T('pvMore', { n: t.more }))}</em></li>` : ''}</ul>`
      }
      return `<div class="sd-pv-step"><b>${icon(stepIcon(ctx, t.id))}${esc(T('s_' + t.id))}</b>${body}</div>`
    }).join('')
    return `<h4>${esc(T('pvT'))}</h4><p class="sd-pv-name">${esc(name)}</p><p class="sd-pv-when">${esc([P.whenText(T, d.when), ...conds].join(' · '))}</p>
      <h5>${esc(T('pvRuns'))}</h5>${runs}
      <h5>${esc(T('pvTouches'))}</h5>${touch}
      ${pv && d.opts.skipGame && pv.games ? `<p class="sd-pv-note">${icon('gamepad')}${esc(T('pvGames', { n: pv.games }))}</p>` : ''}`
  }
})(typeof window !== 'undefined' ? window : globalThis)
