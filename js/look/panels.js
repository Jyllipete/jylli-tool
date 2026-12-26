'use strict'
// Personalize: the markup of each part of the page. Every function takes the page context and returns escaped HTML; page.js handles the events.
;(function (root) {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const icon = n => root.JylliIcons.svg(n)
  const Ctl = () => root.JylliControls
  const PRESET_KEY = { 'clear-glass': 'p_clear', frosted: 'p_frosted', 'dark-glass': 'p_dark', 'quiet-mica': 'p_mica', 'from-wallpaper': 'p_wall' }

  const btn = (act, label, cls, ic, extra) => `<button type="button" class="j-btn ${cls || 'j-btn-secondary'} j-btn-md" data-act="${act}"${extra || ''}>${ic ? icon(ic) : ''}<span>${esc(label)}</span></button>`
  const seg = (act, label, items, on) => `<div class="j-seg jk lk-seg" role="group" aria-label="${esc(label)}">${items.map(([v, t]) => `<button type="button" class="j-seg-item${v === on ? ' j-seg-active' : ''}" data-act="${act}" data-v="${esc(v)}" aria-pressed="${v === on}">${esc(t)}</button>`).join('')}</div>`
  const select = (act, label, items, on, extra) => `<select class="lk-select" data-ch="${act}" aria-label="${esc(label)}"${extra || ''}>${items.map(([v, t]) => `<option value="${esc(v)}"${v === on ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`

  function banners(ctx) {
    const { T, S } = ctx, st = S.view.status, out = []
    const add = (tone, t, s, act, label) => out.push(`<div class="lk-note" data-tone="${tone}" role="status">${icon(tone === 'warn' ? 'triangle-exclamation' : 'circle-info')}<div><b>${esc(t)}</b><span>${esc(s)}</span></div>${act ? btn(act, label, 'j-btn-secondary') : ''}</div>`)
    if (st.safeMode) add('warn', T('safeT'), T('safeS'), 'reset-all', T('resetAll'))
    if (S.conflicts) add('warn', T('conflictT'), T('conflictS', { list: S.conflicts.map(k => T('c_' + k)).join(', ') }), 'reset-force', T('conflictGo'))
    if (S.error) add('warn', T('errT'), T('err_' + S.error) === 'err_' + S.error ? T('errGeneric') : T('err_' + S.error))
    if (S.doc.windows && S.doc.windows.enabled && st.current && st.current.transparency === false) add('warn', T('transT'), T('transS'), 'transparency-on', T('transGo'))
    if (st.highContrast) add('info', T('hcT'), T('hcS'))
    if (st.paused === 'game') add('info', T('gameT'), T('gameS'))
    const off = Object.keys(st.off || {})   // { effect: why } from the helper
    if (off.length) add('warn', T('offT'), T('offS', { list: off.join(', ') }))
    if (st.caps && !st.caps.win11) add('info', T('win10T'), T('win10S'))
    return out.join('')
  }

  function presets(ctx) {
    const { T, S } = ctx, v = S.view
    const card = (id, name, sub, mine) => `<button type="button" class="lk-preset" data-act="pick" data-id="${esc(id)}" aria-pressed="${S.picked === id}" data-preset="${esc(id)}"><span class="lk-chipwin" data-kind="${esc(mine ? 'own' : id)}" aria-hidden="true"><i></i></span><b>${esc(name)}</b><small>${esc(sub)}</small></button>`
    return v.presets.map(p => card(p.id, T(PRESET_KEY[p.id]), T(PRESET_KEY[p.id] + 'S'))).join('') +
      (v.premium ? v.themes.map(t => card(t.id, t.name, T('ownTheme'), true)).join('') : '')
  }

  function actions(ctx) {
    const { T, S } = ctx
    const warns = S.pickedWarnings || []
    // Window styles, programs' own rules, the schedule and the taskbar are not Windows settings, so changedByJylli does not list them.
    const d = S.doc, something = (S.view.status.changedByJylli || []).length || (d.windows && d.windows.enabled) || (d.rules || []).length || d.schedule || d.taskbar
    return `${btn('try', T('try'), 'j-btn-primary', 'wand-sparkles', !S.picked || S.busy ? ' disabled' : '')}${btn('reset-all', T('resetAll'), 'j-btn-ghost', 'rotate-left', S.busy || !something ? ' disabled' : '')}
      <div class="lk-warns">${warns.map(w => `<span>${icon('triangle-exclamation')}${esc(T('w_' + w.k, { ratio: w.ratio }))}</span>`).join('')}</div>`
  }

  // ── areas ────────────────────────────────────────────────────────────
  const AREAS = ['colours', 'taskbar', 'start', 'motion', 'windows', 'pointer', 'desktop', 'explorer']
  const PRO = ['glass', 'programs', 'auto', 'themes', 'experimental']

  const row = (T, k, title, control, note, changed) => `<div class="lk-row"><div class="lk-row-t"><b>${esc(title)}</b>${note ? `<small>${esc(note)}</small>` : ''}</div>${changed ? `<button type="button" class="lk-reset" data-act="reset" data-what="${k}" title="${esc(T('resetOne'))}" aria-label="${esc(T('resetOne') + ': ' + title)}">${icon('rotate-left')}</button>` : ''}<div class="lk-row-c">${control}</div></div>`

  const valueOf = (ctx, e) => {
    const kept = (ctx.S.doc.system || {}).settings || {}, now = (ctx.S.view.status.current || {}).settings || {}
    return kept[e.id] !== undefined ? kept[e.id] : now[e.id] !== undefined ? now[e.id] : e.def
  }
  const isChanged = (ctx, e) => (ctx.S.view.status.changedByJylli || []).includes('set:' + e.id)

  function setting(ctx, e) {
    const { T } = ctx, name = T('s_' + e.id), v = valueOf(ctx, e)
    let ui
    if (e.range) ui = Ctl().range({ min: e.range[0], max: e.range[1], value: v, def: e.def, unit: '', label: name, attrs: { 'data-ch': 'set-' + e.id } })
    else if (e.options) ui = `<div class="j-seg jk lk-seg" role="group" aria-label="${esc(name)}">${e.options.map(o => `<button type="button" class="j-seg-item${o === v ? ' j-seg-active' : ''}" data-act="set-choice" data-id="${e.id}" data-v="${esc(o)}" aria-pressed="${o === v}">${esc(T('sv_' + e.id + '_' + o))}</button>`).join('')}</div>`
    else ui = Ctl().sw({ on: v === true, label: name, key: 'lk-s-' + e.id, attrs: { 'data-act': 'set-toggle', 'data-id': e.id } })
    const hint = T('sh_' + e.id)
    return row(T, 'set:' + e.id, name, ui, hint === 'sh_' + e.id ? '' : hint, isChanged(ctx, e))
  }

  function colours(ctx) {
    const { T, S } = ctx, v = S.view, st = v.status, cur = st.current || {}, sys = S.doc.system || {}
    const changed = st.changedByJylli || []
    const light = k => (typeof sys[k] === 'boolean' ? sys[k] : cur[k] !== false)
    const accent = (sys.accent || cur.accent || root.JylliLookColor.WIN.accent).toLowerCase()
    const swatches = [...new Set([...((v.palette && v.palette.swatches) || []).slice(0, 4), ...root.JylliLookColor.SWATCHES])].slice(0, 10)
    const line = (k, control, note) => row(T, k, T('c_' + k), control, note, changed.includes(k))
    const modes = k => seg('mode-' + k, T('c_' + k), [['light', T('light')], ['dark', T('dark')]], light(k) ? 'light' : 'dark')
    const flag = k => Ctl().sw({ on: typeof sys[k] === 'boolean' ? sys[k] : cur[k] === true, label: T('c_' + k), key: 'lk-' + k, attrs: { 'data-act': 'sys-toggle', 'data-id': k } })
    const mons = cur.monitors || []
    const pos = (sys.wallpaper && sys.wallpaper.position) || cur.position || 'fill'
    return `${line('appsLight', modes('appsLight'), T('followsNote'))}
      ${line('systemLight', modes('systemLight'))}
      ${line('accent', `<div class="lk-swatches">${swatches.map(c => `<button type="button" class="lk-swatch" data-act="accent" data-v="${c}" style="background:${c}" aria-label="${esc(T('c_accent') + ' ' + c)}" aria-pressed="${c.toLowerCase() === accent}"></button>`).join('')}<input type="color" class="lk-color" data-ch="accent" value="${accent}" aria-label="${esc(T('customColor'))}"></div>`, T('followsNote'))}
      ${v.premium ? line('accentOnTitles', flag('accentOnTitles')) + line('accentOnTaskbar', flag('accentOnTaskbar'), T('h_accentOnTaskbar')) : ''}
      ${line('wallpaper', `<div class="lk-walls">${mons.length > 1 ? mons.map((m, i) => btn('wall', T('wallMon', { n: i + 1 }), 'j-btn-secondary', 'image', ` data-mon="${esc(m.id)}"`)).join('') : ''}${btn('wall', T(mons.length > 1 ? 'wallAll' : 'wallPick'), 'j-btn-secondary', 'image', ' data-mon="*"')}</div>`, cur.backgroundType === 2 ? T('slideshowNote') : cur.backgroundType === 3 ? T('spotlightNote') : '')}
      ${v.premium ? row(T, '', T('position'), select('position', T('position'), ['fill', 'fit', 'stretch', 'center', 'tile', 'span'].map(p => [p, T('pos_' + p)]), pos, sys.wallpaper ? '' : ' disabled'), sys.wallpaper ? '' : T('positionHint')) : ''}`
  }

  // Simple mode keeps the basics: the areas most people look for.
  const SIMPLE_AREAS = ['colours', 'taskbar', 'start', 'pointer', 'desktop']
  const areaOf = ctx => (ctx.simple() && !SIMPLE_AREAS.includes(ctx.S.area) ? 'taskbar' : ctx.S.area)

  /** The area list. Premium areas stay visible with their mark, so it is clear what there is. */
  function nav(ctx) {
    const { T, S } = ctx
    const item = k => `<button type="button" class="lk-area" data-act="area" data-v="${k}" aria-pressed="${areaOf(ctx) === k && !S.query && !S.onlyChanged}">${esc(T('area_' + k))}${!S.view.premium && PRO.includes(k) ? icon('lock') : ''}</button>`
    if (ctx.simple()) return `<div class="lk-areas" role="group" aria-label="${esc(T('areasT'))}">${SIMPLE_AREAS.map(item).join('')}</div><p class="lk-hint">${esc(T('moreAdv'))}</p>`
    return `<div class="lk-areas" role="group" aria-label="${esc(T('areasT'))}">${AREAS.map(item).join('')}<span class="lk-area-gap" aria-hidden="true"></span>${PRO.map(item).join('')}</div>`
  }

  function found(ctx) {
    const { T, S } = ctx, q = S.query.trim().toLowerCase()
    const hits = S.view.settings.filter(e => (!q || (T('s_' + e.id) + ' ' + T('area_' + e.area)).toLowerCase().includes(q)) && (!S.onlyChanged || isChanged(ctx, e)))
    if (!hits.length) return `<p class="lk-hint">${esc(T(S.onlyChanged && !q ? 'noChanged' : 'noHits'))}</p>`
    return AREAS.map(a => { const list = hits.filter(e => e.area === a); return list.length ? `<h4>${esc(T('area_' + a))}</h4>${list.map(e => setting(ctx, e)).join('')}` : '' }).join('')
  }

  function panel(ctx) {
    const { T, S } = ctx, v = S.view
    if (S.query.trim() || S.onlyChanged) return `<section class="lk-card"><h3>${esc(T(S.onlyChanged ? 'changedT' : 'foundT'))}</h3>${found(ctx)}</section>`
    const k = areaOf(ctx)
    if (PRO.includes(k)) {
      if (!v.premium) return `<section class="lk-card lk-locked" data-sg-home>${root.JylliSign.tag('themes', { press: true })}<div><b>${esc(T('lockT'))}</b><span>${esc(T('lockS'))}</span></div>${btn('premium', T('unlock'), 'j-btn-primary')}</section>`
      return `<section class="lk-card" ${root.JylliSign.attrs('themes')} data-sg-home><h3>${root.JylliSign.tag('themes')} ${esc(T('area_' + k))}</h3><div class="lk-adv">${TABS[k](ctx)}</div></section>`
    }
    const body = k === 'colours' ? colours(ctx) : v.settings.filter(e => e.area === k).map(e => setting(ctx, e)).join('') + effects(ctx, k)
    return `<section class="lk-card"><h3>${esc(T('area_' + k))}</h3>${body}</section>`
  }

  // ── taskbar and Start effects (Windhawk) ─────────────────────────────
  const themeName = v => v.replace(/_variant_/g, ' · ').replace(/_/g, ' ')

  function fxControl(ctx, e, c, on) {
    const { T } = ctx, key = 'k_' + e.id + '_' + c.key, name = T(key), attrs = { 'data-id': e.id, 'data-k': c.key }
    const v = on[c.key] !== undefined ? on[c.key] : c.def
    let ui
    if (c.options) {
      const label = o => (c.key === 'theme' ? themeName(o) : T('kv_' + e.id + '_' + c.key + '_' + o))
      const locked = o => !ctx.S.view.premium && c.freeOptions && !c.freeOptions.includes(o)
      ui = c.options.length > 4 || c.key === 'theme'
        ? `<select class="j-select jk lk-select" data-ch="fx" data-id="${e.id}" data-k="${c.key}" aria-label="${esc(name)}">${c.options.map(o => `<option value="${esc(o)}"${o === v ? ' selected' : ''}${locked(o) ? ' disabled' : ''}>${esc(label(o))}</option>`).join('')}</select>`
        : `<div class="j-seg jk lk-seg" role="group" aria-label="${esc(name)}">${c.options.map(o => `<button type="button" class="j-seg-item${o === v ? ' j-seg-active' : ''}" data-act="fx-choice" data-id="${e.id}" data-k="${c.key}" data-v="${esc(o)}" aria-pressed="${o === v}">${esc(label(o))}</button>`).join('')}</div>`
    } else if (c.on !== undefined) ui = Ctl().sw({ on: v === true, label: name, key: 'lk-fx-' + e.id + c.key, attrs: { ...attrs, 'data-act': 'fx-flag' } })
    else ui = Ctl().range({ min: c.min, max: c.max, value: v, def: c.def, label: name, attrs: { ...attrs, 'data-ch': 'fx' } })
    return `<div class="lk-row lk-fx-sub"><div class="lk-row-t"><b>${esc(name)}</b></div><div class="lk-row-c">${ui}</div></div>`
  }

  function fxRow(ctx, e) {
    const { T, S } = ctx, on = (S.doc.effects || {})[e.id], locked = !e.free && !S.view.premium
    const ui = locked ? `<button type="button" class="lk-area" data-act="premium">${icon('lock')}${esc(T('fxPremium'))}</button>`
      : Ctl().sw({ on: !!on, label: T('e_' + e.id), key: 'lk-fx-' + e.id, attrs: { 'data-act': 'fx-toggle', 'data-id': e.id } })
    const note = T('eh_' + e.id) + ' ' + T('fxRam', { mb: e.ram })
    return `<div class="lk-row"><div class="lk-row-t"><b>${esc(T('e_' + e.id))}</b><small>${esc(note)}</small></div><div class="lk-row-c">${ui}</div></div>${on && !locked ? e.controls.map(c => fxControl(ctx, e, c, on)).join('') : ''}`
  }

  /** The effects of one area: what they need first, or their switches. */
  function effects(ctx, area) {
    const { T, S } = ctx, v = S.view, g = v.engine || {}, list = (v.effects || []).filter(e => e.area === area)
    if (!list.length) return ''
    const head = `<h4>${esc(T('fxT'))}</h4>`
    if (g.state === 'unsupported' || g.state === 'foreign') return head + `<p class="lk-hint">${esc(T(g.state === 'foreign' ? 'fxForeign' : 'fxUnsupported'))}</p>`
    if (g.state === 'installing') return head + `<div class="lk-fx-progress" role="status"><b>${esc(T('fxStep_' + (g.phase || 'download')))}</b><progress max="100" value="${Number(g.percent) || 0}"></progress></div>`
    if (g.state !== 'ready') {
      const facts = [T('fxWhat1', { mb: Math.round(g.bytes / 1048576), disk: g.diskMb }), T('fxWhat2'), T('fxWhat3'), T('fxRam', { mb: g.ram })]
      return head + `<div class="lk-fx-consent"><p>${esc(T('fxIntro', { n: (v.effects || []).length }))}</p><ul class="lk-cant">${facts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>
        ${g.error ? `<p class="lk-hint" role="alert">${esc(T('err_engine_' + g.error) === 'err_engine_' + g.error ? T('err_engine_failed') : T('err_engine_' + g.error))}</p>` : ''}
        ${btn('engine-setup', T('fxSetup'), 'j-btn-primary', 'download')}<p class="lk-hint">${esc(T('fxCredits'))}</p></div>`
    }
    return head + (g.crashedOut ? `<p class="lk-hint" role="alert">${esc(T('fxCrashed'))}</p>` : '') + (g.tested ? '' : `<p class="lk-hint">${esc(T('fxUntested'))}</p>`)
      + list.map(e => fxRow(ctx, e)).join('')
      + `<div class="lk-foot">${btn('engine-remove', T(S.confirmRemove ? 'fxRemoveSure' : 'fxRemove'), 'j-btn-ghost', 'trash')}</div><p class="lk-hint">${esc(T('fxCredits'))}</p>`
  }

  /** Ready-made desktops: each says what it changes and what it costs before anything happens. */
  function desktops(ctx) {
    const { T, S } = ctx, v = S.view
    const value = (id, x) => (typeof x === 'boolean' ? T(x ? 'valOn' : 'valOff') : T('sv_' + id + '_' + x))
    const card = d => {
      const lines = [...Object.entries(d.settings).map(([id, x]) => T('s_' + id) + ': ' + value(id, x)), ...Object.keys(d.effects).map(id => T('e_' + id) + ': ' + T('valOn'))]
      return `<div class="lk-desktop"><b>${esc(T('dt_' + d.id))}${v.premium ? '' : icon('lock')}</b><span>${esc(T('ds_' + d.id))}</span><small>${esc(d.ramMb ? T('fxRam', { mb: d.ramMb }) : T('dtNoRam'))}</small>
        <details><summary>${esc(T('dtChanges', { n: lines.length }))}</summary><ul>${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul></details>
        ${btn(v.premium ? 'desktop' : 'premium', T(v.premium ? 'dtTry' : 'fxPremium'), 'j-btn-secondary j-btn-sm', null, ` data-id="${d.id}"`)}</div>`
    }
    return (v.desktops || []).length ? `<h3>${esc(T('dtT'))}</h3><div class="lk-desktop-row">${v.desktops.map(card).join('')}</div>` : ''
  }

  /** What Personalize costs while the app is closed. Windows' own settings add nothing. */
  function memory(ctx) {
    const { T, S } = ctx, mb = S.view.ramMb || 0
    return `<div class="lk-ram" data-on="${mb > 0}">${icon('memory')}<b>${esc(mb ? T('ramOn', { mb, max: S.view.limitMb || 40 }) : T('ramNone'))}</b><span>${esc(T(mb ? 'ramOnS' : 'ramNoneS'))}</span></div>`
  }

  // ── advanced ─────────────────────────────────────────────────────────
  function control(ctx, c, w) {
    const { T, S } = ctx, caps = S.view.status.caps || {}
    const see = w.material === 'clear' || w.material === 'glass'
    const flat = !see && (c.id === 'opacity' || c.id === 'tint' || c.id === 'tintStrength')
    const off = (c.need && !caps[c.need]) || flat
    const set = w[c.id] !== undefined
    let ui = ''
    if (c.type === 'choice') ui = select('win-' + c.id, T('c_' + c.id), c.options.map(o => [o, T('o_' + c.id + '_' + o)]), w[c.id] || c.options[0], off ? ' disabled' : '')
    else if (c.type === 'range') ui = Ctl().range({ min: c.min, max: c.max, value: w[c.id] == null ? c.def : w[c.id], def: c.def, unit: '%', label: T('c_' + c.id), disabled: !!off, attrs: { 'data-ch': 'win-' + c.id } })
    else if (c.type === 'toggle') ui = Ctl().sw({ on: w[c.id] === true, disabled: !!off, label: T('c_' + c.id), key: 'lk-' + c.id, attrs: { 'data-act': 'win-toggle', 'data-id': c.id } })
    else if (c.type === 'color') ui = `<input type="color" class="lk-color" data-ch="win-${c.id}" value="${esc(/^#/.test(w[c.id] || '') ? w[c.id] : root.JylliLookColor.WIN.unset)}" data-empty="${set ? '0' : '1'}" aria-label="${esc(T('c_' + c.id))}"${off ? ' disabled' : ''}>` +
      (c.id === 'border' ? `<button type="button" class="j-btn j-btn-ghost j-btn-sm" data-act="border-none" aria-pressed="${w.border === 'none'}"${off ? ' disabled' : ''}>${esc(T('noBorder'))}</button>` : '')
    const note = flat ? T('why_solid') : off ? T('why_' + c.why) : T('h_' + c.id) === 'h_' + c.id ? T('m_' + c.method) : T('m_' + c.method) + '. ' + T('h_' + c.id)
    return `<div class="lk-row"${off ? ' data-off="1"' : ''}><div class="lk-row-t"><b>${esc(T('c_' + c.id))}</b><small>${esc(note)}</small></div>
      ${set && !off ? `<button type="button" class="lk-reset" data-act="unset" data-id="${c.id}" title="${esc(T('resetOne'))}" aria-label="${esc(T('resetOne') + ': ' + T('c_' + c.id))}">${icon('rotate-left')}</button>` : ''}<div class="lk-row-c">${ui}</div></div>`
  }

  function glass(ctx) {
    const { T, S } = ctx, w = S.doc.windows || {}
    const part = S.inactive ? { ...w, ...(w.inactive || {}) } : w
    const list = S.view.controls.filter(c => (c.section === 'glass' || c.section === 'frame'))
    return `<p class="lk-hint">${esc(S.view.ramMb ? T('glassCostNow', { mb: S.view.ramMb }) : T('glassCost'))}</p><div class="lk-row"><div class="lk-row-t"><b>${esc(T('glassOn'))}</b><small>${esc(T('glassOnS'))}</small></div><div class="lk-row-c">${Ctl().sw({ on: !!w.enabled, label: T('glassOn'), key: 'lk-on', attrs: { 'data-act': 'win-enabled' } })}</div></div>
      ${w.enabled ? `${seg('state', T('stateLabel'), [['active', T('stateActive')], ['inactive', T('stateInactive')]], S.inactive ? 'inactive' : 'active')}
      ${S.inactive ? `<p class="lk-hint">${esc(T('inactiveHint'))}</p>` : ''}
      ${list.map(c => control(ctx, c, part)).join('')}
      <p class="lk-hint">${esc(T('contrastNote'))}</p>
      <div class="lk-foot">${btn('reset', T('resetSection'), 'j-btn-ghost', 'rotate-left', ' data-what="windows"')}</div>` : ''}`
  }

  function programs(ctx) {
    const { T, S } = ctx
    if (!S.programs) return `<div class="j-skeleton lk-sk" role="status" aria-label="${esc(T('loading'))}"></div>`
    const rules = new Map((S.doc.rules || []).map(r => [r.exe, r]))
    const excluded = new Set(S.doc.excluded || [])
    const open = new Map(S.programs.map(p => [p.exe.toLowerCase(), p]))
    const names = [...new Set([...open.keys(), ...rules.keys(), ...excluded])].sort()
    const rows = names.map(exe => {
      const p = open.get(exe), r = rules.get(exe)
      const mode = excluded.has(exe) || (r && r.mode === 'exclude') ? 'exclude' : r ? 'custom' : 'default'
      const fixed = p && (p.status === 'elevated' || p.status === 'game')
      const notes = [p ? '' : T('notOpen'), p && p.status !== 'ok' && p.status !== 'excluded' ? T('s_' + p.status) : '', p && p.ownTitleBar ? T('ownTitle') : '', p && p.ownTransparency ? T('ownTrans') : ''].filter(Boolean)
      return `<div class="lk-row lk-app"><div class="lk-row-t"><b>${esc(exe)}</b><small>${esc(notes.join('. ') || T('allWorks'))}</small></div><div class="lk-row-c">
        ${fixed ? `<span class="lk-tag">${esc(T('alwaysSkipped'))}</span>` : select('rule', exe, [['default', T(S.doc.programs ? 'ruleDefault' : 'ruleOff')], ['exclude', T('ruleExclude')], ['custom', T('ruleCustom')]], mode, ` data-exe="${esc(exe)}"`)}
        ${mode === 'custom' ? select('rule-material', T('c_material'), ['none', 'clear', 'glass', 'mica', 'micaalt', 'acrylic'].map(o => [o, T('o_material_' + o)]), (r.windows && r.windows.material) || 'none', ` data-exe="${esc(exe)}"`) +
          (r.windows && (r.windows.material === 'clear' || r.windows.material === 'glass') ? Ctl().range({ min: 60, max: 100, value: r.windows.opacity || 100, unit: '%', label: T('c_opacity') + ' ' + exe, attrs: { 'data-ch': 'rule-opacity', 'data-exe': exe } }) : '') : ''}
      </div></div>`
    })
    return `<div class="lk-row"><div class="lk-row-t"><b>${esc(T('progT'))}</b><small>${esc(T('progS'))}</small></div><div class="lk-row-c">${Ctl().sw({ on: S.doc.programs === true, label: T('progT'), key: 'lk-prog', attrs: { 'data-act': 'all-programs' } })}</div></div><p class="lk-hint">${esc(T('appsHint'))}</p>${rows.join('') || `<p class="lk-hint">${esc(T('noApps'))}</p>`}<div class="lk-foot">${btn('programs', T('refresh'), 'j-btn-ghost', 'rotate-left')}</div>`
  }

  function auto(ctx) {
    const { T, S } = ctx, v = S.view, sc = S.doc.schedule || { mode: 'off' }
    const options = [['', T('pickTheme')], ...v.presets.map(p => [p.id, T(PRESET_KEY[p.id])]), ...v.themes.map(t => [t.id, t.name])]
    const rows = sc.mode === 'time' ? sc.entries.map((e, i) => `<div class="lk-row"><div class="lk-row-t"><b>${esc(T('from'))}</b></div><div class="lk-row-c"><input type="time" class="lk-time" data-ch="sched-time" data-i="${i}" value="${esc(e.from)}" aria-label="${esc(T('from'))}">${select('sched-theme', T('themeLabel'), options, e.theme || '', ` data-i="${i}"`)}<button type="button" class="lk-reset" data-act="sched-del" data-i="${i}" aria-label="${esc(T('remove'))}" title="${esc(T('remove'))}">${icon('trash')}</button></div></div>`).join('') + (sc.entries.length < 6 ? `<div class="lk-foot">${btn('sched-add', T('addTime'), 'j-btn-ghost', 'plus')}</div>` : '')
      : sc.mode === 'theme' ? ['light', 'dark'].map(k => `<div class="lk-row"><div class="lk-row-t"><b>${esc(T(k === 'light' ? 'whenLight' : 'whenDark'))}</b></div><div class="lk-row-c">${select('sched-variant', T(k === 'light' ? 'whenLight' : 'whenDark'), options, (sc[k] && sc[k].theme) || '', ` data-i="${k}"`)}</div></div>`).join('') : ''
    return `<div class="lk-row"><div class="lk-row-t"><b>${esc(T('autoT'))}</b><small>${esc(T('autoS'))}</small></div><div class="lk-row-c">${seg('sched-mode', T('autoT'), [['off', T('autoOff')], ['time', T('autoTime')], ['theme', T('autoTheme')]], sc.mode)}</div></div>${rows}
      <div class="lk-row"><div class="lk-row-t"><b>${esc(T('batteryT'))}</b><small>${esc(T('batteryS'))}</small></div><div class="lk-row-c">${select('battery', T('batteryT'), [['reduce', T('bat_reduce')], ['off', T('bat_off')], ['keep', T('bat_keep')]], S.doc.battery || 'reduce')}</div></div>`
  }

  function themes(ctx) {
    const { T, S } = ctx, list = S.view.themes
    return `<div class="lk-row"><div class="lk-row-t"><b>${esc(T('saveT'))}</b><small>${esc(T('saveS'))}</small></div><div class="lk-row-c"><input type="text" class="lk-name" maxlength="40" placeholder="${esc(T('namePh'))}" aria-label="${esc(T('namePh'))}">${btn('theme-save', T('save'), 'j-btn-secondary', 'floppy-disk')}${btn('theme-import', T('import'), 'j-btn-ghost', 'download')}</div></div>
      ${list.map(t => `<div class="lk-row"><div class="lk-row-t"><input type="text" class="lk-name lk-name-own" maxlength="40" value="${esc(t.name)}" data-ch="theme-rename" data-id="${esc(t.id)}" aria-label="${esc(T('rename'))}"></div><div class="lk-row-c">${btn('pick', T('show'), 'j-btn-ghost', null, ` data-id="${esc(t.id)}"`)}${btn('theme-duplicate', T('duplicate'), 'j-btn-ghost', 'copy', ` data-id="${esc(t.id)}"`)}${btn('theme-export', T('export'), 'j-btn-ghost', 'file-export', ` data-id="${esc(t.id)}"`)}${btn('theme-delete', S.confirmDelete === t.id ? T('deleteSure') : T('delete'), 'j-btn-ghost', 'trash', ` data-id="${esc(t.id)}"`)}</div></div>`).join('') || `<p class="lk-hint">${esc(T('noThemes'))}</p>`}`
  }

  function experimental(ctx) {
    const { T, S } = ctx, c = S.view.controls.find(x => x.id === 'seethrough'), caps = S.view.status.caps || {}
    const on = S.doc.experimental === true, ok = !!caps.taskbarSeethrough
    return `<div class="lk-row"><div class="lk-row-t"><b>${esc(T('expT'))}</b><small>${esc(T('expS'))}</small></div><div class="lk-row-c">${Ctl().sw({ on, label: T('expT'), key: 'lk-exp', attrs: { 'data-act': 'exp' } })}</div></div>
      ${on ? `<div class="lk-row"${ok ? '' : ' data-off="1"'}><div class="lk-row-t"><b>${esc(T('c_seethrough'))}</b><small>${esc(ok ? T('h_seethrough') : T('why_needs22621'))}</small></div>
        <div class="lk-row-c">${Ctl().sw({ on: !!S.doc.taskbar, disabled: !ok, label: T('c_seethrough'), key: 'lk-see', attrs: { 'data-act': 'seethrough' } })}${S.doc.taskbar ? Ctl().range({ min: c.min, max: c.max, value: S.doc.taskbar.seethrough, def: c.def, unit: '%', label: T('c_seethrough'), attrs: { 'data-ch': 'seethrough' } }) : ''}</div></div>` : ''}
      <h4>${esc(T('cantT'))}</h4><ul class="lk-cant">${['cantPrograms', 'cantApps', 'cantBlur', 'cantInside', 'cantColors'].map(k => `<li>${esc(T(k))}</li>`).join('')}</ul>`
  }

  const TABS = { glass, programs, auto, themes, experimental }

  const api = { desktops, banners, presets, actions, nav, panel, memory, btn, PRESET_KEY, AREAS, PRO }
  root.JylliLookPanels = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
