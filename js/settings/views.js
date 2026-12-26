// Settings tab: HTML builders only (the page owns the DOM, the state and every action). Each builder takes a context
// { T (settings2 text), U (tUI), G (tG), esc, P (pure), M (model), SC (schema), Q (search), S (page state), themes }.
;(function (root) {
  'use strict'
  const V = {}

  const label = (c, pair) => (pair[0] === 'ui' ? c.U(pair[1]) : pair[0] === 'settings2' ? c.T(pair[1]) : c.G(pair[0], pair[1]))
  V.title = (c, e) => label(c, e.label)
  V.desc = (c, e) => label(c, e.desc)

  const mark = (c, text) => (c.S.q ? c.Q.highlight(text, c.S.q).map(p => (p.hit ? `<mark>${c.esc(p.text)}</mark>` : c.esc(p.text))).join('') : c.esc(text))
  const icon = (name, brand) => brand ? `<i class="fab fa-${name}" aria-hidden="true"></i>` : JylliIcons.svg(name)
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1)

  /** The words for one value of a setting: used by the segmented controls and by the reset / import preview. */
  V.valueText = function (c, e, v) {
    if (e.type === 'bool') return c.T(v ? 'on' : 'off')
    if (e.type === 'color') return v || c.T('themeColour')
    const U = c.U
    switch (e.key) {
      case 'language': return v === 'fi' ? 'Suomi' : 'English'
      case 'experienceMode': return U(v === 'simple' ? 'modeSimple' : 'modeAdvanced')
      case 'theme': { const t = c.themes[v]; return t ? (t.labelKey ? U(t.labelKey) : t.label) : v }
      case 'applyMode': return U('applyMode_' + v)
      case 'colorScheme': return U('scheme' + cap(v))
      case 'glassBackdrop': return c.T('backdrop_' + v)
      case 'motionMode': return U('motion' + cap(v))
      case 'discordPresence.detail': return U(v === 'full' ? 'dpFull' : 'dpMinimal')
      case 'discordPresence.whenHidden': return U(v === 'clear' ? 'dpTrayClear' : 'dpTrayKeep')
      default: return String(v)
    }
  }

  const SWITCH_IDS = { startAtLogin: 'settings-startup-check', startInTray: 'settings-start-tray-check', hideOnGame: 'settings-hide-on-game-check' }
  const SEG_ATTR = { applyMode: 'data-applymode', colorScheme: 'data-scheme', 'discordPresence.detail': 'data-dp-detail', 'discordPresence.whenHidden': 'data-dp-hidden' }

  V.switchCtl = function (c, e, value, disabled) {
    const busy = c.S.save[e.key] && c.S.save[e.key].state === 'saving'
    return JylliControls.sw({ id: SWITCH_IDS[e.key], on: !!value, busy: !!busy, disabled: !!disabled, label: V.title(c, e), attrs: { 'data-act': 'toggle', 'data-key': e.key, 'data-fk': e.key } })
  }

  V.segCtl = function (c, e, value, disabled) {
    const attr = SEG_ATTR[e.key]
    return `<div class="st-seg" role="radiogroup" aria-label="${c.esc(V.title(c, e))}">${e.values.map(v => {
      const on = v === value
      const extra = (attr ? ` ${attr}="${v}"` : '') + (e.key === 'motionMode' ? ` id="motion-${v}-btn"` : '')
      return `<button type="button" class="st-seg-i" role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}" data-act="seg" data-key="${e.key}" data-val="${v}" data-fk="${e.key}:${v}"${extra}${disabled ? ' disabled' : ''}>${c.esc(V.valueText(c, e, v))}</button>`
    }).join('')}</div>`
  }

  /** The note under a row: why it is locked or broken, how the last save went, or an extra fact. */
  function note(c, e, row) {
    const save = c.S.save[e.key]
    if (save && save.state === 'error') return `<span class="st-note" data-tone="err" role="alert">${icon('triangle-exclamation')}${c.esc(save.msg || c.T('saveFailed'))}</span>`
    return row.note ? `<span class="st-note"${row.noteTone ? ` data-tone="${row.noteTone}"` : ''}>${row.noteTone === 'warn' ? icon('triangle-exclamation') : ''}${c.esc(row.note)}</span>` : ''
  }

  /** One setting. row: { value, note, noteTone, disabled, locked, wide, control (custom HTML) } */
  V.row = function (c, e, row) {
    // a Premium setting carries its feature's tag, for owners too
    const sig = e.premium && root.JylliSign ? root.JylliPremiumCatalog.ofSwitch('setting', e.key) : null
    const changed = e.track && !c.M.same(row.value, e.def)
    const saved = c.S.save[e.key] && c.S.save[e.key].state === 'saved'
    const canReset = changed && e.reset && !row.disabled && !row.locked
    const control = row.locked
      ? `<button type="button" class="nt-sec sm" data-act="premium"${sig ? ` data-feature="${sig}"` : ''} data-fk="${e.key}">${c.esc(c.T('getPremium'))}</button>`
      : row.control != null ? row.control : e.type === 'bool' ? V.switchCtl(c, e, row.value, row.disabled) : V.segCtl(c, e, row.value, row.disabled)
    return `<div class="st-row${row.wide ? ' wide' : ''}" data-key="${e.key}"${changed ? ' data-changed="1"' : ''}${sig && !row.locked ? ' ' + root.JylliSign.attrs(sig) : ''}${sig ? ' data-sg-home' : ''}>
      <div class="st-txt"><span class="st-name">${mark(c, V.title(c, e))}${sig ? root.JylliSign.tag(sig, { word: true, press: !!row.locked }) : ''}${changed ? `<span class="st-dot" role="img" aria-label="${c.esc(c.T('changedMark'))}" title="${c.esc(c.T('changedMark'))}"></span>` : ''}</span>
        <span class="st-desc">${mark(c, row.desc != null ? row.desc : V.desc(c, e))}</span>${note(c, e, row)}</div>
      <div class="st-side"><span class="st-saved" data-on="${saved ? 1 : 0}" aria-hidden="true">${icon('check')}${c.esc(c.T('saved'))}</span>
        ${canReset ? `<button type="button" class="st-icobtn st-reset" data-act="reset-key" data-key="${e.key}" data-fk="reset:${e.key}" aria-label="${c.esc(c.T('resetRow') + ': ' + V.title(c, e))}" title="${c.esc(c.T('resetRow') + ' (' + V.valueText(c, e, e.def) + ')')}">${icon('rotate-left')}</button>` : ''}
        ${control}</div></div>`
  }

  V.group = (rows, extra) => (rows.length ? `<div class="st-card"${extra || ''}>${rows.join('')}</div>` : '')

  /** A row that runs something instead of holding a value. */
  V.actionRow = (c, a) => `<div class="st-row" data-block="${a.id}"><div class="st-txt"><span class="st-name">${mark(c, a.title)}</span>${a.desc ? `<span class="st-desc">${mark(c, a.desc)}</span>` : ''}</div><div class="st-side">${a.control}</div></div>`
  V.button = (c, o) => `<button type="button" class="${o.primary ? 'nt-cta' : 'nt-sec'} sm${o.warn ? ' warn' : ''}"${o.id ? ` id="${o.id}"` : ''} data-act="${o.act}" data-fk="${o.fk || o.act}"${o.arg ? ` data-arg="${c.esc(o.arg)}"` : ''}${o.disabled ? ' disabled' : ''}${o.busy ? ' aria-busy="true"' : ''}>${o.busy ? icon('spinner spin') : o.icon ? icon(o.icon, o.brand) : ''}${c.esc(o.text)}</button>`

  V.skeleton = n => `<div class="st-card" aria-busy="true">${Array.from({ length: n }, () => '<div class="st-row sk"><span class="st-sk"></span><span class="st-sk short"></span></div>').join('')}</div>`
  V.failed = (c, text, act) => `<div class="st-card st-empty">${icon('plug-circle-xmark')}<b>${c.esc(text)}</b>${V.button(c, { act, text: c.T('retry'), icon: 'rotate' })}</div>`

  // ── top of the page ──
  V.tiles = (c, tiles) => tiles.map(t => `<button type="button" class="st-tile" data-act="goto" data-arg="${t.sec}" data-fk="tile:${t.id}" data-tone="${t.tone || 'idle'}">
      <span class="st-tile-ico">${t.avatar ? `<img src="${c.esc(t.avatar)}" alt="" data-avatar>` : icon(t.icon, t.brand)}</span>
      <span class="st-tile-t"><em>${c.esc(t.label)}</em><b${t.loading ? ' class="st-sk"' : ''}>${c.esc(t.value)}</b></span></button>`).join('')

  V.rail = (c, secs, counts, active) => secs.map(id => `<button type="button" class="st-nav" data-act="goto" data-arg="${id}" data-sec-btn="${id}" data-fk="nav:${id}"${id === active ? ' aria-current="true"' : ''}>${icon(c.SC.SECTION_ICONS[id])}<span>${c.esc(c.T('sec_' + id))}</span>${counts[id] ? `<b title="${c.esc(c.T('changedCount', { n: counts[id] }))}">${counts[id]}</b>` : ''}</button>`).join('')

  V.sectionHead = (c, id, changed) => `<div class="st-h-t"><h2 id="st-h-${id}">${c.esc(c.T('sec_' + id))}</h2><p>${c.esc(c.T('sub_' + id))}</p></div>${changed && !c.S.q ? V.button(c, { act: 'reset-section', arg: id, fk: 'reset-sec:' + id, text: c.T('resetSection'), icon: 'rotate-left' }) : ''}`

  V.noMatch = c => `<div class="st-card st-empty">${icon('magnifying-glass')}<b>${c.esc(c.T('searchNone', { q: c.S.q }))}</b><span>${c.esc(c.T('searchNoneSub'))}</span>${V.button(c, { act: 'clear-search', text: c.T('searchClear'), icon: 'xmark' })}</div>`

  // ── appearance ──
  V.themes = function (c, current) {
    return `<div class="st-themes" role="radiogroup" aria-label="${c.esc(c.T('theme'))}">${c.SC.THEME_IDS.filter(id => c.themes[id]).map(id => {
      const t = c.themes[id], on = id === current, name = t.labelKey ? c.U(t.labelKey) : t.label
      return `<button type="button" class="st-theme" role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}" data-act="theme" data-theme="${id}" data-fk="theme:${id}">
        <span class="st-mock" aria-hidden="true"><span class="st-m-rail"><i class="on"></i><i></i><i></i></span><span class="st-m-body"><i class="st-m-h"></i><i class="st-m-l"></i><span class="st-m-row"><i class="st-m-chip"></i><i class="st-m-btn"></i></span></span></span>
        <span class="st-theme-n">${mark(c, name)}${on ? icon('circle-check') : ''}</span><span class="st-theme-d">${mark(c, c.T('themeDesc_' + id))}</span></button>`
    }).join('')}</div>`
  }


  // ── sensors ──
  V.sensors = function (c) {
    const s = c.S.sensors
    if (s === undefined) return V.skeleton(3)
    if (s === null) return V.failed(c, c.U('sensorsUnavailable'), 'sensors-refresh')
    const x = c.P.sensors(s.capabilities)
    const why = { 'needs-driver': 'metricNeedsDriver', 'not-supported': 'metricNotSupported', 'no-sensor': 'metricNoSensor', stale: 'metricStale', premium: 'metricPremium' }
    const groupName = { cpu: 'CPU', gpu: 'GPU', ram: 'RAM', disk: c.T('grpDisk'), net: c.T('grpNet') }
    return `<div class="st-card" data-block="sensors"><div class="st-cover"><div><b class="mono">${x.ok}<small>/${x.total}</small></b><span>${c.esc(c.T('sensorsCoverage'))}</span></div>
        <div class="st-meter" role="img" aria-label="${c.esc(c.T('sensorsCoverageAria', { n: x.ok, total: x.total }))}">${x.groups.map(g => g.rows.map(r => `<i data-on="${r.available ? 1 : 0}"></i>`).join('')).join('')}</div>
        ${V.button(c, { act: 'sensors-refresh', text: c.T('refresh'), icon: 'rotate', busy: c.S.sensorsBusy })}</div>
      <div class="st-sensors">${x.groups.map(g => `<div class="st-sgroup"><h3>${c.esc(groupName[g.id])}</h3><ul>${g.rows.map(r => `<li data-on="${r.available ? 1 : 0}">${icon(r.available ? 'circle-check' : 'circle-minus')}<span class="st-sname">${mark(c, c.U('sensorKey_' + r.key))}</span><span class="st-swhy">${c.esc(r.available ? [r.source, r.rateHz ? r.rateHz + '/s' : ''].filter(Boolean).join(' · ') : c.U(why[r.reason] || 'metricNoSensor'))}</span></li>`).join('')}</ul></div>`).join('')}</div>
      <p class="st-foot">${c.esc(c.U('sensorsDriverNote'))}</p></div>`
  }

  // ── Discord ──
  V.discordLive = function (c) {
    const st = c.S.presence
    if (st === undefined) return V.skeleton(2)
    if (st === null) return V.failed(c, c.T('presenceFail'), 'presence-refresh')
    const names = { off: 'dpStateOff', connecting: 'dpStateConnecting', waiting: 'dpStateWaiting', live: 'dpStateLive', paused: 'dpStatePaused' }
    const state = names[st.state] ? st.state : 'off'
    const a = st.activity
    const body = a ? `<div class="st-dp-card"><div class="st-dp-head">${c.esc(c.U('dpCardHead'))}</div><div class="st-dp-body"><img class="st-dp-art" src="assets/icon.png" alt="">
        <div class="st-dp-text"><b>Jylli Tool</b>${a.details ? `<span>${c.esc(a.details)}</span>` : ''}${a.state ? `<span>${c.esc(a.state)}</span>` : ''}${a.startTimestamp ? `<span class="mono" id="dp-elapsed" data-since="${Number(a.startTimestamp) || 0}"></span>` : ''}</div></div>
        ${a.buttons ? `<div class="st-dp-btns">${a.buttons.map(b => `<span class="st-dp-btn">${c.esc(b.label)}</span>`).join('')}</div>` : ''}</div>`
      : `<div class="st-dp-none">${c.esc(c.U('dpNoPreview'))}</div>`
    return `<div class="st-card st-dp" data-block="presence" aria-live="polite"><div class="st-dp-top"><span>${c.esc(c.U('dpLive'))}</span><span class="st-pill" data-state="${state}">${c.esc(c.U(names[state]))}</span></div>
      ${state === 'off' ? '' : body}<p class="st-dp-help" id="dp-help"></p>${state === 'waiting' ? `<div>${V.button(c, { act: 'presence-retry', text: c.U('dpRetry'), icon: 'rotate' })}</div>` : ''}</div>`
  }

  // ── account ──
  V.account = function (c) {
    const a = c.S.account
    if (a === undefined) return V.skeleton(1)
    if (a === null) return V.failed(c, c.T('acctFail'), 'account-refresh')
    const name = (a.profile && a.profile.name) || (a.linked ? c.T('acctUnnamed') : c.U('settingsNotLinked'))
    const av = c.S.avatar
    return `<div class="st-card st-acct" data-block="account"><div class="st-acct-top"><span class="st-avatar">${av ? `<img src="${c.esc(av)}" alt="" data-avatar>` : icon('discord', true)}</span>
        <div class="st-acct-t"><span class="st-acct-n"><b>${c.esc(name)}</b>${a.linked ? `<span class="st-pill" data-state="${c.S.premium ? 'premium' : 'free'}">${c.esc(c.T(c.S.premium ? 'premium' : 'free'))}</span>` : ''}</span>
          <span class="st-desc">${c.esc(a.linked ? c.T(c.S.premium ? 'acctPremiumS' : 'acctFreeS') : c.T('acctNoneS'))}</span>
          ${a.linked && a.discordUserId ? `<span class="st-id"><span>Discord ID</span><code class="mono">${c.esc(a.discordUserId)}</code><button type="button" class="st-icobtn" data-act="copy-id" data-fk="copy-id" aria-label="${c.esc(c.T('copyId'))}" title="${c.esc(c.T('copyId'))}">${icon('copy')}</button></span>` : ''}</div>
        <div class="st-acct-a">${a.linked && c.S.premium ? V.button(c, { act: 'welcome-film', text: c.T('welcomeFilm'), icon: 'star' }) : ''}${a.linked && !c.S.premium ? V.button(c, { act: 'premium', text: c.T('getPremium'), icon: 'unlock' }) : ''}${V.button(c, { act: 'unlink', id: 'settings-discord-unlink-btn', text: c.U('settingsUnlink'), icon: 'right-from-bracket', disabled: !a.linked })}</div></div></div>`
  }

  // ── privacy & data ──
  V.backup = c => V.group([
    V.actionRow(c, { id: 'backup', title: c.T('backupT'), desc: c.T('backupS'), control: V.button(c, { act: 'export', text: c.T('backupExport'), icon: 'file-export', busy: c.S.busy === 'export' }) + V.button(c, { act: 'import', text: c.T('backupImport'), icon: 'file-import', busy: c.S.busy === 'import' }) }),
  ])
  V.report = c => V.actionRow(c, { id: 'report', title: root.tG('support2', 'rowT'), desc: root.tG('support2', 'rowS'), control: V.button(c, { act: 'report', text: root.tG('support2', 'create'), icon: 'life-ring', busy: c.S.busy === 'report' }) })
  V.reset = (c, n) => V.group([
    V.actionRow(c, { id: 'reset', title: c.T('resetT'), desc: n ? c.T('resetCount', { n }) : c.T('resetNone'), control: V.button(c, { act: 'reset-section', arg: 'all', fk: 'reset-all', text: c.T('resetAll'), icon: 'rotate-left', warn: true, disabled: !n }) }),
  ])

  V.data = function (c) {
    const u = c.S.usage
    if (u === undefined) return V.skeleton(2)
    if (!u || !u.ok) return V.failed(c, c.T('dataFail'), 'usage-refresh')
    const shown = u.buckets.filter(b => b.bytes > 0).sort((a, b) => b.bytes - a.bytes)
    return `<div class="st-card st-data" data-block="data"><div class="st-data-h"><div><span class="st-name">${mark(c, c.T('dataT'))}</span><span class="st-desc">${c.esc(c.T('dataS'))}</span></div><b class="mono">${c.esc(c.P.bytes(u.total))}</b></div>
      <div class="st-bar" aria-hidden="true">${shown.map(b => `<i data-b="${b.id}" data-w="${u.total ? (b.bytes / u.total * 100).toFixed(2) : 0}"></i>`).join('')}</div>
      <ul class="st-legend">${shown.map(b => `<li><i data-b="${b.id}"></i><span>${c.esc(c.T('b_' + b.id))}</span><b class="mono">${c.esc(c.P.bytes(b.bytes))}</b></li>`).join('')}</ul>
      ${u.truncated ? `<p class="st-foot">${c.esc(c.T('dataPartial'))}</p>` : ''}
      <div class="st-card-a">${V.button(c, { act: 'open-data', text: c.T('dataOpen'), icon: 'folder-open' })}${V.button(c, { act: 'usage-refresh', text: c.T('refresh'), icon: 'rotate', busy: c.S.usageBusy })}</div></div>`
  }

  // ── about ──
  V.update = function (c) {
    const u = c.S.update
    if (u === undefined) return V.skeleton(1)
    if (u === null) return V.failed(c, c.T('upS_error_other'), 'update-refresh')
    const v = c.S.version || '…'
    const st = u.status
    const ico = { idle: 'circle-question', checking: 'rotate spin', current: 'circle-check', available: 'circle-arrow-up', downloading: 'download', ready: 'power-off', error: 'triangle-exclamation', unsupported: 'code' }[st] || 'circle-question'
    const tone = { current: 'ok', available: 'accent', ready: 'accent', error: 'warn' }[st] || 'idle'
    const failed = st === 'error' && (u.phase === 'download' || u.phase === 'install') ? u.phase : null
    const waiting = st === 'ready' && u.game
    const vars = { v: u.version || '', from: u.from || v }
    const title = waiting ? c.T('upT_waiting') : failed ? c.T('upT_error_' + failed, vars) : c.T('upT_' + st, vars)
    const sub = waiting ? c.T('upS_waiting') : failed === 'install' ? c.T('upS_error_install') : st === 'error' ? c.T('upS_error_' + (u.errorKind || 'other')) : c.T('upS_' + st, vars)
    const when = c.P.age(u.lastCheckAt, c.S.now())
    const retry = () => V.button(c, { act: 'update-download', text: c.T('retry'), icon: 'rotate', primary: true })
    const notes = () => V.button(c, { act: 'whats-new', arg: u.version || '', text: c.T('upNotes'), icon: 'star' })
    const actions = failed ? retry() + (failed === 'install' ? V.button(c, { act: 'update-page', text: c.T('upPage'), icon: 'arrow-up-right-from-square' }) : '')
      : st === 'available' ? V.button(c, { act: 'update-download', text: c.T('upDownload'), icon: 'download', primary: true }) + notes()
      : st === 'downloading' ? V.button(c, { act: 'update-cancel', text: c.T('cancel') })
      : st === 'ready' ? (waiting ? '' : V.button(c, { act: 'update-install', text: c.T('upRestart'), icon: 'power-off', primary: true })) + notes()
      : st === 'unsupported' ? ''
      : V.button(c, { act: 'update-check', id: 'settings-check-update-btn', text: c.T(st === 'error' ? 'retry' : 'upCheck'), icon: 'rotate', busy: st === 'checking', disabled: st === 'checking' })
    const mb = n => Math.round(n / 1048576)
    const amount = st === 'downloading' && u.total ? c.T('upAmount', { p: u.percent, a: mb(u.transferred), b: mb(u.total) }) : ''
    return `<div class="st-card st-up" data-block="update" data-tone="${tone}"><div class="st-up-top"><span class="st-up-ico">${icon(ico)}</span>
        <div class="st-up-t" aria-live="polite"><b>${c.esc(title)}</b><span>${c.esc(sub)}</span></div><div class="st-up-a">${actions}</div></div>
      ${st === 'downloading' ? `<div class="st-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${u.percent}" aria-label="${c.esc(c.T('upT_downloading'))}"><i data-w="${u.percent}"></i></div>` : ''}
      <div class="st-up-meta"><span>${c.esc(c.T('installed'))} <b class="mono" id="settings-ver-label">${c.esc(v)}</b></span>${amount ? `<span class="mono">${c.esc(amount)}</span>` : ''}${st === 'unsupported' ? '' : `<span>${c.esc(when ? c.T('lastChecked', { t: c.T(when.key, { n: when.n }) }) : c.T('neverChecked'))}</span>`}</div></div>`
  }

  V.health = function (c) {
    const h = c.S.health
    let result = ''
    if (h && h !== 'busy') {
      if (h.failed) result = `<p class="st-note" data-tone="warn">${icon('triangle-exclamation')}${c.esc(c.T('healthFail'))}</p>`
      else if (!h.checked) result = `<p class="st-note">${c.esc(c.T(h.unknown && h.unknown.length ? 'healthUnread' : 'healthNone', { n: (h.unknown || []).length }))}</p>`
      else {
        const off = (h.reverted || []).length
        result = `<div class="st-health" data-tone="${off ? 'warn' : 'ok'}">${icon(off ? 'triangle-exclamation' : 'circle-check')}<div><b>${c.esc(off ? c.T('healthOff', { n: off }) : c.T('healthOk', { n: h.checked }))}</b>
          ${off ? `<span>${c.esc((h.reverted || []).map(id => c.tweakName(id)).join(', '))}</span>` : ''}${h.unknown && h.unknown.length ? `<span>${c.esc(c.T('healthUnknown', { n: h.unknown.length }))}</span>` : ''}</div>
          ${off ? V.button(c, { act: 'reapply', text: c.U('healthApply'), icon: 'rotate-left', busy: c.S.busy === 'reapply' }) : ''}</div>`
      }
    }
    return `<div class="st-card" id="settings-health-result">${V.actionRow(c, { id: 'health', title: c.T('healthT'), desc: c.T('healthS'), control: V.button(c, { act: 'health', text: c.T('healthRun'), icon: 'stethoscope', busy: h === 'busy', disabled: h === 'busy' }) })}${result ? `<div class="st-health-wrap" aria-live="polite">${result}</div>` : ''}</div>`
  }

  V.build = function (c) {
    const i = c.S.info
    if (i === undefined) return V.skeleton(3)
    if (i === null) return V.failed(c, c.T('infoFail'), 'info-refresh')
    const q = v => (v ? String(v) : c.T('unknown'))
    const facts = [['Jylli Tool', q(i.appVersion)], ['Electron', q(i.electron)], ['Chromium', q(i.chrome)], ['Node.js', q(i.node)], [c.T('f_os'), q(i.os)],
      [c.T('f_run'), i.admin === true ? c.T('runAdmin') : i.admin === false ? c.T('runUser') : c.T('unknown')], [c.T('f_install'), q(i.installPath), 1], [c.T('f_data'), q(i.dataPath), 1]]
    return `<div class="st-card st-build" data-block="build"><div class="st-data-h"><div><span class="st-name">${mark(c, c.T('buildT'))}</span><span class="st-desc">${c.esc(c.T('buildS'))}</span></div></div>
      <dl>${facts.map(([k, v, wide]) => `<div${wide ? ' class="wide"' : ''}><dt>${c.esc(k)}</dt><dd class="mono" title="${c.esc(v)}">${c.esc(v)}</dd></div>`).join('')}</dl>
      <div class="st-card-a">${V.button(c, { act: 'copy-build', text: c.T('copyDetails'), icon: 'copy' })}${i.admin === false ? V.button(c, { act: 'relaunch-admin', text: c.T('relaunchAdmin'), icon: 'shield-halved' }) : ''}</div></div>`
  }
  V.community = c => V.group([V.actionRow(c, { id: 'community', title: c.T('communityT'), desc: c.T('communityS'), control: V.button(c, { act: 'discord', text: 'Discord', icon: 'discord', brand: true }) })])

  // ── the preview before a reset or an import ──
  V.sheet = function (c, o) {
    const line = ch => {
      const e = c.SC.get(ch.key)
      return `<li><span class="st-pv-n">${c.esc(V.title(c, e))}<em>${c.esc(c.T('sec_' + e.section))}${e.machine ? ' · ' + c.esc(c.T('machineNote')) : ''}</em></span><span class="st-pv-v"><s>${c.esc(V.valueText(c, e, ch.from))}</s>${icon('arrow-right')}<b>${c.esc(V.valueText(c, e, ch.to))}</b></span></li>`
    }
    const rejected = (o.rejected || []).length ? `<div class="st-pv-rej"><b>${c.esc(c.T('rejectedT'))}</b><ul>${o.rejected.map(r => { const e = c.SC.get(r.key); return `<li><span>${c.esc(e ? V.title(c, e) : r.key)}</span><em>${c.esc(c.T('rej_' + r.reason))}</em></li>` }).join('')}</ul></div>` : ''
    return `<header class="nt-sheet-h"><h3>${c.esc(o.title)}</h3><p>${c.esc(o.sub)}</p></header>
      <div class="st-pv">${o.changes.length ? `<ul>${o.changes.map(line).join('')}</ul>` : `<p class="st-pv-none">${c.esc(o.none || '')}</p>`}${rejected}</div>
      <footer class="nt-sheet-f"><button type="button" class="nt-sec" data-close>${c.esc(c.T(o.changes.length ? 'cancel' : 'close'))}</button>${o.changes.length ? `<button type="button" class="nt-cta" data-go>${icon('check')}${c.esc(o.go)}</button>` : ''}</footer>`
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = V
  else root.JylliSettingsViews = V
})(typeof window !== 'undefined' ? window : globalThis)
