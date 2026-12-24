'use strict'
// Windows › All switches: search, filters and collapsible areas. Switches that write one value are one choice.
;(function (root) {
  if (typeof document === 'undefined') return
  const api = { paintChips() {}, paint() {}, build() {} }
  root.JylliWindowsSwitches = api
  const facts = () => { const si = root.sysInfo || {}; return { laptop: !!si.isLaptop, ramGB: si.ramGB || 0 } }
  const lsGet = k => { try { return localStorage.getItem(k) } catch (e) { return null } }
  api.laneCollapsed = id => { const v = lsGet('sec_col_wn_' + id); return v == null ? (id === 'expert' || id === 'retired') : v === '1' }
  api.setLane = (id, collapsed) => { try { localStorage.setItem('sec_col_wn_' + id, collapsed ? '1' : '0') } catch (e) { /* storage may be unavailable */ } }

  /** The static frame: search box, chip bar and the list. */
  api.build = function (slot, ctx) {
    const { T, esc } = ctx
    slot.innerHTML = `<div class="wn-tools"><label class="wn-search">${JylliIcons.svg('magnifying-glass')}<input type="search" data-q placeholder="${esc(T('search'))}" aria-label="${esc(T('search'))}"></label><div class="wn-chips-bar" role="group" aria-label="${esc(T('filterBy'))}"></div></div><p class="wn-legend">${['lock', 'circle-half-stroke', 'circle'].map((g, i) => `<span>${JylliIcons.svg(g)}${esc(T(['lgNative', 'lgPartial', 'lgOff'][i]))}</span>`).join('')}<span>${esc(T('lgUndo'))}</span></p><div class="wn-lanes"></div>`
  }

  api.paintChips = function (slot, ctx) {
    const { S, T, esc, P, model } = ctx
    const m = model(), counts = m ? P.chipCounts(m.items) : {}
    slot.querySelector('.wn-chips-bar').innerHTML = !m ? '' : P.CHIPS.map(ch => ((ch === 'drifted' || ch === 'restart') && !counts[ch]) ? ''
      : `<button type="button" class="wn-chip" data-chip="${ch}" aria-pressed="${S.chip === ch}">${esc(T('chip_' + ch))}<b>${counts[ch] || 0}</b></button>`).join('')
  }

  api.paint = function (slot, ctx) {
    const { S, T, esc, ui, P, nameOf, descOf, model } = ctx
    const list = slot.querySelector('.wn-lanes')
    const m = model()
    if (!m) { list.innerHTML = root.JylliTab.skeleton('rows', 8); return }
    const active = document.activeElement
    const focused = active && list.contains(active) && active.closest('.wn-row')
    const focusKey = focused ? [focused.id, active.dataset.act || '', active.dataset.id || ''] : null
    const searching = !!S.q.trim()
    const hit = it => P.chipMatch(it, S.chip) && P.matches(it, S.q, nameOf(it.id) + ' ' + descOf(it.id) + (it.group ? ' ' + T('grp_' + it.group) : ''))
    let shown = 0, first = true
    const html = m.lanes.map(l => {
      const rows = P.entries(m, l.ids).filter(e => (e.type === 'row' ? hit(e.it) : e.members.some(hit)))
      if (!rows.length) return ''
      shown += rows.length
      const col = !searching && S.chip === 'all' && api.laneCollapsed(l.id)
      const set = P.entries(m, l.ids).filter(e => (e.type === 'row' ? P.chipMatch(e.it, 'set') : !!e.selected)).length
      const total = P.entries(m, l.ids).filter(e => e.type === 'choice' || e.it.status !== 'absent').length
      const body = col ? '' : rows.map(e => { const h = e.type === 'row' ? rowHtml(e.it, first) : choiceHtml(e, first); first = false; return h }).join('')
      const warn = !col && (l.id === 'expert' || l.id === 'retired') ? `<p class="wn-lane-warn">${JylliIcons.svg('triangle-exclamation')}${esc(T(l.id === 'expert' ? 'expertWarn' : 'retiredWarn'))}</p>` : ''
      return `<section class="wn-lane" data-lane="${l.id}" data-collapsed="${col ? '1' : '0'}"><button type="button" class="wn-lane-h" data-act="lane" data-lane="${l.id}" aria-expanded="${!col}"><span class="wn-lane-ico">${JylliIcons.svg(P.LANE_ICON[l.id] || 'circle')}</span><span class="wn-lane-t"><b>${esc(T('lane_' + l.id))}</b><span>${esc(T('laneSub_' + l.id))}</span></span><span class="wn-lane-n">${l.id === 'retired' ? '' : esc(T('laneCount', { n: set, total }))}</span><span class="wn-lane-chev">${JylliIcons.svg('chevron-down')}</span></button>${warn}<div class="wn-rows">${body}</div></section>`
    }).join('')
    list.innerHTML = shown ? html : `<div class="wn-empty">${JylliIcons.svg('magnifying-glass')}<b>${esc(T('noMatchT'))}</b><span>${esc(T('noMatchS', { q: S.q }))}</span><button type="button" class="wn-sec sm" data-act="clear">${esc(T('clearFilter'))}</button></div>`
    for (const id of S.open) { const d = list.querySelector('#wnd-' + CSS.escape(id)); if (d && !d.hidden) root.JylliWindowsViews.details(d, ctx.item(id), ctx) }
    if (focusKey) {
      const row = list.querySelector('#' + CSS.escape(focusKey[0]))
      const f = row && (row.querySelector(`[data-act="${focusKey[1]}"]${focusKey[2] ? `[data-id="${focusKey[2]}"]` : ''}`) || row.querySelector('.wn-head'))
      if (f) f.focus({ preventScroll: true })
    }

    function notesOf(it) {
      const notes = []
      if (it.caution) notes.push(ui('applic_' + it.caution))
      for (const w of P.warnsFor(it, facts())) notes.push(w.vars.n ? ui(w.key).replace('{n}', w.vars.n) : ui(w.key))
      return notes.map(n => `<span class="wn-note">${JylliIcons.svg('circle-exclamation')}${esc(n)}</span>`).join('')
    }
    function chipsOf(it) {
      const c = []
      if (it.rec) c.push(`<span class="wn-chip-s rec">${esc(T('tagRec'))}</span>`)
      if (it.reboot) c.push(`<span class="wn-chip-s">${esc(T('tagRestart'))}</span>`)
      if (it.tier >= 3) c.push(`<span class="wn-chip-s risk3">${esc(T('tagExpert'))}</span>`)
      else if (it.tier === 2) c.push(`<span class="wn-chip-s risk2">${esc(T('tagCaution'))}</span>`)
      return c.join('')
    }
    function headHtml(id, open, glyphIt, name, desc, notes, chips) {
      const look = P.statusLook(glyphIt.status)
      return `<button type="button" class="wn-head" data-act="open" data-id="${esc(id)}" aria-expanded="${open}" aria-controls="wnd-${esc(id)}"><span class="wn-glyph" data-tone="${look.tone}">${JylliIcons.svg(look.glyph)}</span><span class="wn-txt"><span class="wn-name">${esc(name)}<span class="wn-chips">${chips}</span></span><span class="wn-desc">${esc(desc)}</span>${notes}</span></button>`
    }

    function rowHtml(it, isFirst) {
      const id = it.id, look = P.statusLook(it.status), on = P.isOn(it), busy = S.runIds.has(id), open = S.open.has(id)
      let ctl = ''
      if (it.status === 'absent') ctl = ''
      else if (it.retired) ctl = it.remembered === 'applied' ? `<button type="button" class="wn-sec sm" data-act="flip" data-id="${esc(id)}"${busy ? ' disabled' : ''}>${esc(T('restore'))}</button>` : ''
      else if (it.status === 'drifted') ctl = `<button type="button" class="wn-sec sm warn" data-act="flip" data-id="${esc(id)}"${busy ? ' disabled' : ''}>${esc(T('putBack'))}</button>`
      else if (it.tier >= 3 && !on) ctl = `<button type="button" class="wn-sec sm" data-act="flip" data-id="${esc(id)}"${busy ? ' disabled' : ''}>${esc(T('review'))}</button>`
      else ctl = `<button type="button" role="switch" class="wn-sw${busy ? ' busy' : ''}" aria-checked="${on}" aria-label="${esc(nameOf(id))}" data-act="flip" data-id="${esc(id)}"${busy || P.isLocked(it) ? ' disabled' : ''}${P.isLocked(it) ? ` title="${esc(T('lockedWhy'))}"` : ''}><span class="wn-knob"></span></button>`
      return `<article class="wn-row" id="tcw-${esc(id)}" data-tweak-id="${esc(id)}" data-members="${esc(id)}" data-status="${it.status}" data-tier="${it.tier}" data-applied="${on ? '1' : '0'}"${S.flash[id] ? ` data-flash="${S.flash[id]}"` : ''}${isFirst ? ' data-tour="tweak-row"' : ''}${open ? ' data-open="1"' : ''}>
        <div class="wn-main">${headHtml(id, open, it, nameOf(id), descOf(id), notesOf(it), chipsOf(it))}<span class="wn-state" data-tone="${look.tone}">${esc(ctx.statusText(it))}</span><div class="wn-ctl">${ctl}</div></div>
        <div class="wn-details" id="wnd-${esc(id)}"${open ? '' : ' hidden'}></div></article>`
    }

    function choiceHtml(e, isFirst) {
      const shown = e.selected || e.members.find(x => x.status === 'drifted' || x.status === 'partial') || e.members[0]
      const id = shown.id, look = P.statusLook(shown.status), open = S.open.has(id), busy = e.members.some(x => S.runIds.has(x.id))
      // a value Windows already has from elsewhere cannot be lowered from here: Jylli only undoes what it set
      const native = !!e.selected && e.selected.status === 'native'
      const opt = (val, label, on, disabled) => `<button type="button" role="radio" aria-checked="${on}" data-act="choose" data-group="${esc(e.group)}" data-id="${esc(val)}"${disabled || busy ? ' disabled' : ''}>${esc(label)}</button>`
      const opts = opt('', T('optDefault'), !e.selected, native) + e.members.map((x, i) => opt(x.id, T('opt_' + x.id), e.selected === x, native && i < e.members.indexOf(e.selected))).join('')
      return `<article class="wn-row wn-choice" id="tcw-${esc(id)}" data-tweak-id="${esc(id)}" data-members="${esc(e.members.map(x => x.id).join(' '))}" data-status="${shown.status}" data-applied="${e.selected ? '1' : '0'}"${S.flash[id] ? ` data-flash="${S.flash[id]}"` : ''}${isFirst ? ' data-tour="tweak-row"' : ''}${open ? ' data-open="1"' : ''}>
        <div class="wn-main">${headHtml(id, open, shown, T('grp_' + e.group), e.selected ? descOf(e.selected.id) : T('grpS_' + e.group), e.members.map(notesOf).join(''), chipsOf(shown))}<span class="wn-state" data-tone="${look.tone}">${esc(ctx.statusText(shown))}</span></div>
        <div class="wn-opts" role="radiogroup" aria-label="${esc(T('grp_' + e.group))}">${opts}</div>
        <div class="wn-details" id="wnd-${esc(id)}"${open ? '' : ' hidden'}></div></article>`
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
