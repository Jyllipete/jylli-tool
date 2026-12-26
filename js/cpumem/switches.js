'use strict'
// CPU & Memory › Switches: search, status chips and collapsible areas. Every row shows what Windows really has; details and the review sheet come from
// js/network/views.js.
;(function (root) {
  const api = { mount() { return null } }
  root.JylliCpuMemSwitches = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const lsGet = k => { try { return localStorage.getItem(k) } catch (e) { return null } }
  const lsSet = (k, v) => { try { localStorage.setItem(k, v) } catch (e) { /* storage may be unavailable */ } }
  const laneCollapsed = id => { const v = lsGet('sec_col_cm_' + id); return v == null ? id === 'retired' : v === '1' }

  api.mount = function (slot, ctx) {
    const { T, Tn, esc, ui, S, P, nameOf, descOf, model, item } = ctx
    slot.innerHTML = `<div class="cm-tools"><label class="cm-search">${JylliIcons.svg('magnifying-glass')}<input type="search" data-q placeholder="${esc(T('search'))}" aria-label="${esc(T('search'))}"></label><div class="cm-chips-bar" role="group" aria-label="${esc(T('chips'))}"></div></div><div class="cm-lanes"></div><p class="cm-muted" data-foot hidden></p>`
    const chipsEl = slot.querySelector('.cm-chips-bar'), list = slot.querySelector('.cm-lanes'), foot = slot.querySelector('[data-foot]'), qIn = slot.querySelector('[data-q]')
    let qTimer = null
    qIn.addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => { S.q = qIn.value; paintLanes() }, 120) })

    function paintChips() {
      const m = model(), counts = m ? P.chipCounts(m.items) : {}
      const focus = chipsEl.contains(document.activeElement) ? document.activeElement.dataset.chip : null
      chipsEl.innerHTML = !m ? '' : P.CHIPS.map(ch => (ch === 'drifted' && !counts[ch]) ? '' : `<button type="button" class="cm-chip" data-chip="${ch}" aria-pressed="${S.chip === ch}">${esc(T('chip_' + ch))}<b>${counts[ch] || 0}</b></button>`).join('')
      if (focus) { const f = chipsEl.querySelector(`[data-chip="${focus}"]`); if (f) f.focus({ preventScroll: true }) }
    }

    const statusText = it => (it.locked ? T('st_locked') : it.pending ? T('st_restart') : it.status === 'unknown' ? T(it.remembered === 'applied' ? 'st_unknownApplied' : 'st_unknown') : it.lane === 'repair' && it.status === 'off' ? T('st_found') : it.lane === 'repair' && it.status === 'native' ? T('st_default') : T('st_' + it.status))

    function notesOf(it) {
      const notes = []
      if (it.caution) notes.push(ui('applic_' + it.caution))
      const si = root.sysInfo || {}, f = { laptop: !!si.isLaptop, ramGB: si.ramGB || 0 }
      const hits = root.JylliWindowsPure ? root.JylliWindowsPure.warnsFor(it, f) : []
      if (S.facts && S.facts.bitlocker) for (const w of it.warn || []) if (w.when === 'bitlocker') hits.push({ key: w.key, vars: {} })
      for (const w of hits) { const text = ctx.has(w.key) ? T(w.key) : ui(w.key); notes.push(w.vars.n ? text.replace('{n}', w.vars.n) : text) }
      return notes.map(n => `<span class="cm-note">${JylliIcons.svg('circle-exclamation')}${esc(n)}</span>`).join('')
    }
    const sigOf = it => root.JylliPremiumCatalog.ofSwitch('cpumem', it.id)
    function chipsOf(it) {
      const c = []
      if (it.rec) c.push(`<span class="cm-tag rec">${esc(T('tagRec'))}</span>`)
      if (it.reboot) c.push(`<span class="cm-tag">${esc(T('tagRestart'))}</span>`)
      if (it.tier >= 2) c.push(`<span class="cm-tag risk">${esc(T('tagCaution'))}</span>`)
      // the Premium mark comes after Caution, so it never reads as a recommendation
      if (it.premium) c.push(root.JylliSign.tag(sigOf(it), { word: true, press: !!it.locked }))
      return c.join('')
    }

    function rowHtml(it, isFirst) {
      const id = it.id, look = it.status === 'restart' ? { glyph: 'arrows-rotate', tone: 'accent' } : it.lane === 'repair' && it.status === 'off' ? { glyph: 'triangle-exclamation', tone: 'warn' } : P.statusLook(it.status), on = P.isOn(it), busy = S.runIds.has(id), open = S.open.has(id)
      const flip = (label, cls) => `<button type="button" class="cm-sec sm${cls || ''}" data-act="flip" data-id="${esc(id)}"${busy ? ' disabled' : ''}>${esc(label)}</button>`
      let ctl = ''
      if (it.locked) ctl = `<button type="button" class="cm-sec sm" data-sg-open="${sigOf(it)}">${esc(T('unlock'))}</button>`
      else if (it.retired) ctl = it.remembered === 'applied' ? flip(T('restore')) : ''
      else if (it.lane === 'repair' && it.status === 'native') ctl = ''                  // nothing was limited, so there is nothing to flip
      else if (it.status === 'drifted') ctl = flip(T('putBack'), ' warn')
      else ctl = JylliControls.sw({ on, busy, locked: !busy && P.isLocked(it), title: P.isLocked(it) ? T('lockedWhy') : null, label: nameOf(id), attrs: { 'data-act': 'flip', 'data-id': id, ...(it.premium ? { 'data-sig': sigOf(it) } : {}) } })
      return `<article class="cm-row" id="tcw-${esc(id)}" data-tweak-id="${esc(id)}" data-status="${it.status}" data-tier="${it.tier}" data-applied="${on ? '1' : '0'}"${S.flash[id] ? ` data-flash="${S.flash[id]}"` : ''}${isFirst ? ' data-tour="tweak-row"' : ''}${open ? ' data-open="1"' : ''}>
        <div class="cm-main"><button type="button" class="cm-row-h" data-act="open" data-id="${esc(id)}" aria-expanded="${open}" aria-controls="cmd-${esc(id)}"><span class="cm-glyph" data-tone="${look.tone}">${JylliIcons.svg(look.glyph)}</span><span class="cm-txt"><span class="cm-name">${esc(nameOf(id))}<span class="cm-tags">${chipsOf(it)}</span></span><span class="cm-desc">${esc(descOf(id))}</span>${notesOf(it)}</span></button><span class="cm-state" data-tone="${look.tone}">${esc(statusText(it))}</span><div class="cm-ctl">${ctl}</div></div>
        <div class="cm-details" id="cmd-${esc(id)}"${open ? '' : ' hidden'}></div></article>`
    }

    const repairCount = ids => { const n = ids.filter(id => item(id).status === 'off').length; return n ? Tn('laneRepairN', n) : T('laneRepairOk') }

    function paintLanes() {
      const m = model()
      foot.hidden = true
      if (!m) { list.innerHTML = root.JylliTab.skeleton('rows', 6); return }
      const active = document.activeElement
      const row = active && list.contains(active) && active.closest('.cm-row')
      const key = row ? [row.id, active.dataset.act || ''] : null
      const laneFocus = active && list.contains(active) && active.dataset.act === 'lane' ? active.dataset.lane : null
      const searching = !!S.q.trim()
      let first = true
      const html = m.lanes.map(l => {
        const rows = l.ids.map(id => item(id)).filter(it => P.chipMatch(it, S.chip) && P.matches(it, S.q, nameOf(it.id) + ' ' + descOf(it.id)))
        if (!rows.length) return ''
        const col = !searching && S.chip === 'all' && laneCollapsed(l.id)
        const body = col ? '' : rows.map(it => { const h = rowHtml(it, first); first = false; return h }).join('')
        return `<section class="cm-lane" data-lane="${l.id}" data-collapsed="${col ? '1' : '0'}"><button type="button" class="cm-lane-h" data-act="lane" data-lane="${l.id}" aria-expanded="${!col}"><span class="cm-lane-t"><b>${esc(T('lane_' + l.id))}</b><span>${esc(T('laneSub_' + l.id))}</span></span><span class="cm-lane-n">${l.id === 'retired' ? '' : esc(l.id === 'repair' ? repairCount(l.ids) : T('laneCount', { n: l.on, total: l.total }))}</span>${JylliIcons.svg('chevron-down', { cls: 'cm-chev' })}</button><div class="cm-rows">${body}</div></section>`
      }).join('')
      list.innerHTML = html || `<div class="cm-empty">${JylliIcons.svg('magnifying-glass')}<b>${esc(T('noMatchT'))}</b><span>${esc(T('noMatchS', { q: S.q }))}</span><button type="button" class="cm-sec sm" data-act="clear">${esc(T('clearFilters'))}</button></div>`
      for (const id of S.open) { const r = list.querySelector('#tcw-' + CSS.escape(id)); if (r) details(r, id) }
      if (key) { const r = list.querySelector('#' + CSS.escape(key[0])); const f = r && (r.querySelector(`[data-act="${key[1]}"]`) || r.querySelector('.cm-row-h')); if (f) f.focus({ preventScroll: true }) }
      else if (laneFocus) { const f = list.querySelector(`.cm-lane-h[data-lane="${laneFocus}"]`); if (f) f.focus({ preventScroll: true }) }
      const na = m.items.filter(i => i.status === 'unknown' && !i.retired)
      if (na.length) { foot.hidden = false; foot.textContent = Tn('unreadN', na.length); foot.title = na.map(i => nameOf(i.id)).join(', ') }
    }

    function details(row, id) { const V = root.JylliNetworkViews, d = row.querySelector('.cm-details'), it = item(id); if (V && d && it) V.details(d, it, ctx) }

    slot.addEventListener('click', e => {
      const t = e.target.closest('[data-act],[data-chip]')
      if (!t || !slot.contains(t)) return
      if (t.dataset.chip) { S.chip = S.chip === t.dataset.chip ? 'all' : t.dataset.chip; paintChips(); paintLanes(); return }
      const id = t.dataset.id
      if (t.dataset.act === 'open') {
        const row = t.closest('.cm-row'), open = !S.open.has(id)
        if (open) S.open.add(id); else S.open.delete(id)
        row.toggleAttribute('data-open', open)
        t.setAttribute('aria-expanded', String(open))
        row.querySelector('.cm-details').hidden = !open
        if (open) details(row, id)
      } else if (t.dataset.act === 'flip') ctx.flip(id)
      else if (t.dataset.act === 'lane') { const l = t.dataset.lane; lsSet('sec_col_cm_' + l, laneCollapsed(l) ? '0' : '1'); paintLanes() }
      else if (t.dataset.act === 'clear') { S.q = ''; S.chip = 'all'; qIn.value = ''; paintChips(); paintLanes(); qIn.focus() }
    })

    return {
      paint() { paintChips(); paintLanes() },
      reveal(id) {
        const it = item(id); if (!it) return
        S.q = ''; qIn.value = ''; S.chip = 'all'
        lsSet('sec_col_cm_' + it.lane, '0')
        S.open.add(id)
        paintChips(); paintLanes()
        const row = list.querySelector('#tcw-' + CSS.escape(id)); if (!row) return
        row.scrollIntoView({ behavior: ctx.still() ? 'auto' : 'smooth', block: 'center' })
        row.classList.remove('cm-flash'); void row.offsetWidth; row.classList.add('cm-flash')
        const h = row.querySelector('.cm-row-h'); if (h) h.focus({ preventScroll: true })
        setTimeout(() => row.classList.remove('cm-flash'), 1600)
      },
      destroy() { clearTimeout(qTimer) },
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
