'use strict'
// GPU › Switches: the NVIDIA driver's settings for all games (lib/gpu/nvdrs.js, read back after every change), then the Windows switches with live state,
// search and chips. Hardware scheduling is one Windows value behind two ids, so it is one Default / On / Off row. Details and the review sheet come from
// js/network/views.js.
;(function (root) {
  const api = { mount() { return null } }
  root.JylliGpuSwitches = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const lsGet = k => { try { return localStorage.getItem(k) } catch (e) { return null } }
  const lsSet = (k, v) => { try { localStorage.setItem(k, v) } catch (e) { /* storage may be unavailable */ } }
  const laneCollapsed = id => { const v = lsGet('sec_col_gp_' + id); return v == null ? id === 'retired' : v === '1' }
  const HAGS = ['gpu-hwsch', 'gpu-hags-off']

  api.mount = function (slot, ctx) {
    const { T, Tn, esc, ui, S, P, nameOf, descOf, model, item } = ctx
    slot.innerHTML = `<section class="gp-block gp-first" data-driver></section>
      <section class="gp-block"><div class="gp-sh"><h3 class="gp-h">${esc(T('winTitle'))}</h3><span class="gp-muted">${esc(T('winSub'))}</span></div>
      <div class="gp-tools"><label class="gp-search">${JylliIcons.svg('magnifying-glass')}<input type="search" data-q placeholder="${esc(T('search'))}" aria-label="${esc(T('search'))}"></label><div class="gp-chips-bar" role="group" aria-label="${esc(T('chips'))}"></div></div><div class="gp-lanes"></div><p class="gp-muted" data-foot hidden></p></section>`
    const chipsEl = slot.querySelector('.gp-chips-bar'), list = slot.querySelector('.gp-lanes'), foot = slot.querySelector('[data-foot]'), qIn = slot.querySelector('[data-q]'), driver = slot.querySelector('[data-driver]')
    let qTimer = null
    qIn.addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => { S.q = qIn.value; paintLanes() }, 120) })

    // ── NVIDIA driver, all games ──
    function paintDriver() {
      const gpu = S.facts && S.facts.gpu
      const head = `<div class="gp-sh"><h3 class="gp-h">${esc(T('drvTitle'))}</h3><span class="gp-muted">${esc(T('drvSub'))}</span></div>`
      const note = t => `<p class="gp-muted">${esc(t)}</p>`
      let body = ''
      const g = S.games
      if (!gpu) body = S.reading ? '<div class="gp-sk"></div>' : note(T('gpuUnknown'))
      else if (gpu.vendor !== 'nvidia') body = note(T('drvOther'))
      else if (!g) body = S.gamesError ? `<div class="gp-line">${note(T('drvFail'))}<button type="button" class="gp-sec sm" data-act="reload">${esc(T('retry'))}</button></div>` : '<div class="gp-sk"></div>'
      else if (!g.global) body = `<div class="gp-line">${note(T('drvFail'))}<button type="button" class="gp-sec sm" data-act="reload">${esc(T('retry'))}</button></div>`
      else {
        body = `<ul class="gp-settings">${P.GLOBAL_SETTINGS.map(key => {
          const cur = g.global.choices[key]
          const other = cur === 'other' || cur == null
          const raw = key === 'shaderCache' && g.global.shaderCache != null && g.global.shaderCache !== 0xffffffff ? Math.round(g.global.shaderCache / 1024) : null
          const opts = P.CHOICES[key].map(c => `<option value="${c}"${c === cur ? ' selected' : ''}>${esc(T('ch_' + key + '_' + c))}</option>`).join('')
          const custom = other ? `<option value="" selected disabled>${esc(cur == null ? T('drvUnread') : raw != null ? T('ch_shaderCache_custom', { n: raw }) : T('ch_custom'))}</option>` : ''
          return `<li class="gp-line"><span class="gp-line-t"><b id="gpd-${key}">${esc(T('set_' + key))}</b><span>${esc(T('setS_' + key))}</span></span><select data-set="${key}" aria-labelledby="gpd-${key}"${S.writing || cur == null ? ' disabled' : ''}>${custom}${opts}</select></li>`
        }).join('')}</ul>`
        const cap = g.global.choices.frameCap
        if (cap != null && cap !== 'default' && cap !== 'off') body += note(T('drvGlobalCap', { n: g.global.frameCap }))
        body += note(T('drvNote'))
      }
      const focus = driver.contains(document.activeElement) ? document.activeElement.dataset.set : null
      const html = head + body
      if (driver.__html !== html) { driver.__html = html; driver.innerHTML = html; if (focus) { const f = driver.querySelector(`[data-set="${focus}"]`); if (f) f.focus({ preventScroll: true }) } }
    }
    driver.addEventListener('change', e => {
      const s = e.target.closest('[data-set]'); if (!s || !s.value) return
      driver.__html = null
      ctx.setDriver('all', s.dataset.set, s.value)
    })

    // ── Windows switches ──
    function paintChips() {
      const m = model(), counts = m ? P.chipCounts(m.items) : {}
      const focus = chipsEl.contains(document.activeElement) ? document.activeElement.dataset.chip : null
      chipsEl.innerHTML = !m ? '' : P.CHIPS.map(ch => (ch === 'drifted' && !counts[ch]) ? '' : `<button type="button" class="gp-chip" data-chip="${ch}" aria-pressed="${S.chip === ch}">${esc(T('chip_' + ch))}<b>${counts[ch] || 0}</b></button>`).join('')
      if (focus) { const f = chipsEl.querySelector(`[data-chip="${focus}"]`); if (f) f.focus({ preventScroll: true }) }
    }

    const statusText = it => (it.locked ? T('st_locked') : it.status === 'unknown' ? T(it.remembered === 'applied' ? 'st_unknownApplied' : 'st_unknown') : T('st_' + it.status))
    const chipsOf = it => [it.rec ? `<span class="gp-tag rec">${esc(T('tagRec'))}</span>` : '', it.reboot ? `<span class="gp-tag">${esc(T('tagRestart'))}</span>` : '', it.tier >= 2 ? `<span class="gp-tag risk">${esc(T('tagCaution'))}</span>` : '',
      // the Premium mark comes after Caution, so it never reads as a recommendation
      it.premium || it.sig ? root.JylliSign.tag(it.sig || sigOf(it), { word: true, press: !!it.locked }) : ''].join('')
    const sigOf = it => root.JylliPremiumCatalog.ofSwitch('gpu', it.id)
    const noteHtml = text => `<span class="gp-note">${JylliIcons.svg('circle-exclamation')}${esc(text)}</span>`
    const shell = (it, o) => `<article class="gp-row" id="tcw-${esc(it.id)}" data-tweak-id="${esc(it.id)}" data-status="${it.status}" data-tier="${it.tier}" data-applied="${o.on ? '1' : '0'}"${S.flash[it.id] ? ` data-flash="${S.flash[it.id]}"` : ''}${o.first ? ' data-tour="tweak-row"' : ''}${S.open.has(it.id) ? ' data-open="1"' : ''}>
        <div class="gp-main"><button type="button" class="gp-row-h" data-act="open" data-id="${esc(it.id)}" aria-expanded="${S.open.has(it.id)}" aria-controls="gpd-${esc(it.id)}"><span class="gp-glyph" data-tone="${o.look.tone}">${JylliIcons.svg(o.look.glyph)}</span><span class="gp-txt"><span class="gp-name">${esc(o.name)}<span class="gp-tags">${chipsOf(it)}</span></span><span class="gp-desc">${esc(o.desc)}</span>${o.notes}</span></button><span class="gp-state" data-tone="${o.look.tone}">${esc(o.state)}</span><div class="gp-ctl">${o.ctl}</div></div>
        <div class="gp-details" id="gpd-${esc(it.id)}"${S.open.has(it.id) ? '' : ' hidden'}></div></article>`

    function rowHtml(it, first) {
      const id = it.id, on = P.isOn(it), busy = S.runIds.has(id)
      const flip = (label, cls) => `<button type="button" class="gp-sec sm${cls || ''}" data-act="flip" data-id="${esc(id)}"${busy ? ' disabled' : ''}>${esc(label)}</button>`
      let ctl = ''
      if (it.locked) ctl = `<button type="button" class="gp-sec sm" data-sg-open="${sigOf(it)}">${esc(T('unlock'))}</button>`
      else if (it.retired) ctl = it.remembered === 'applied' ? flip(T('restore')) : ''
      else if (it.status === 'drifted') ctl = flip(T('putBack'), ' warn')
      else ctl = JylliControls.sw({ on, busy, locked: !busy && P.isLocked(it), title: P.isLocked(it) ? T('lockedWhy') : null, label: nameOf(id), attrs: { 'data-act': 'flip', 'data-id': id, ...(it.premium ? { 'data-sig': sigOf(it) } : {}) } })
      return shell(it, { first, on, look: P.statusLook(it.status), name: nameOf(id), desc: descOf(id), notes: it.caution ? noteHtml(ui('applic_' + it.caution)) : '', state: statusText(it), ctl })
    }

    /** Hardware scheduling: Default / On / Off, with what Windows really runs next to it. */
    function hagsHtml(it, first) {
      const h = S.facts.hags, off = item('gpu-hags-off'), busy = HAGS.some(id => S.runIds.has(id))
      const locked = !S.premium && !!off && off.remembered !== 'applied'
      const btn = v => `<button type="button" data-act="hags" data-v="${v}" aria-pressed="${h.set === v}"${busy || h.supported === false ? ' disabled' : ''}>${v === 'off' && locked ? root.JylliSign.mark('gpuSched', 'j-ic') : ''}${esc(T('hags_' + v))}</button>`
      const state = h.supported === false ? T('hagsNo') : h.pending ? T('hagsPending') : T(h.running ? 'hagsOn' : 'hagsOff')
      const tone = h.pending ? { glyph: 'arrows-rotate', tone: 'accent' } : h.running ? { glyph: 'check', tone: 'ok' } : { glyph: 'minus', tone: '' }
      const ctl = `<div class="gp-toggle" role="group" ${root.JylliSign.attrs('gpuSched')} aria-label="${esc(T('hagsName'))}">${btn('default')}${btn('on')}${btn('off')}</div>`
      const shown = { ...it, id: 'gpu-hwsch', rec: false, premium: false, sig: 'gpuSched', locked, tier: 1, reboot: true }
      return shell(shown, { first, on: h.running, look: tone, name: T('hagsName'), desc: T('hagsDesc'), notes: h.byDefault != null ? `<span class="gp-desc">${esc(T(h.byDefault ? 'hagsByDefaultOn' : 'hagsByDefaultOff'))}</span>` : '', state, ctl })
    }

    function paintLanes() {
      const m = model()
      foot.hidden = true
      if (!m) { list.innerHTML = root.JylliTab.skeleton('rows', 4); return }
      const active = document.activeElement
      const row = active && list.contains(active) && active.closest('.gp-row')
      const key = row ? [row.id, active.dataset.act || '', active.dataset.v || ''] : null
      const laneFocus = active && list.contains(active) && active.dataset.act === 'lane' ? active.dataset.lane : null
      const searching = !!S.q.trim(), hags = S.facts && S.facts.hags
      let first = true
      const match = it => P.chipMatch(it, S.chip) && P.matches(it, S.q, nameOf(it.id) + ' ' + descOf(it.id) + (HAGS.includes(it.id) ? ' ' + T('hagsName') : ''))
      const html = m.lanes.map(l => {
        const all = l.ids.map(id => item(id))
        const pair = hags ? all.filter(it => HAGS.includes(it.id)) : []
        const rows = []
        if (pair.length && pair.some(match)) rows.push({ hags: true, it: item('gpu-hwsch') || pair[0] })
        for (const it of all) if (!(hags && HAGS.includes(it.id)) && match(it)) rows.push({ it })
        if (!rows.length) return ''
        const col = !searching && S.chip === 'all' && laneCollapsed(l.id)
        const body = col ? '' : rows.map(r => { const h = r.hags ? hagsHtml(r.it, first) : rowHtml(r.it, first); first = false; return h }).join('')
        const merged = pair.length === 2 ? 1 : 0                                   // two ids, one row
        const total = l.total - merged, on = l.on
        return `<section class="gp-lane" data-lane="${l.id}" data-collapsed="${col ? '1' : '0'}"><button type="button" class="gp-lane-h" data-act="lane" data-lane="${l.id}" aria-expanded="${!col}"><span class="gp-lane-t"><b>${esc(T('lane_' + l.id))}</b><span>${esc(T('laneSub_' + l.id))}</span></span><span class="gp-lane-n">${l.id === 'retired' ? '' : esc(T('laneCount', { n: Math.min(on, total), total }))}</span>${JylliIcons.svg('chevron-down', { cls: 'gp-chev' })}</button><div class="gp-rows">${body}</div></section>`
      }).join('')
      list.innerHTML = html || `<div class="gp-empty">${JylliIcons.svg('magnifying-glass')}<b>${esc(T('noMatchT'))}</b><span>${esc(T('noMatchS', { q: S.q }))}</span><button type="button" class="gp-sec sm" data-act="clear">${esc(T('clearFilters'))}</button></div>`
      for (const id of S.open) { const r = list.querySelector('#tcw-' + CSS.escape(id)); if (r) details(r, id) }
      if (key) { const r = list.querySelector('#' + CSS.escape(key[0])); const f = r && (r.querySelector(`[data-act="${key[1]}"]${key[2] ? `[data-v="${key[2]}"]` : ''}`) || r.querySelector('.gp-row-h')); if (f) f.focus({ preventScroll: true }) }
      else if (laneFocus) { const f = list.querySelector(`.gp-lane-h[data-lane="${laneFocus}"]`); if (f) f.focus({ preventScroll: true }) }
      const na = m.items.filter(i => i.status === 'unknown' && !i.retired && !HAGS.includes(i.id))
      if (na.length) { foot.hidden = false; foot.textContent = Tn('unreadN', na.length); foot.title = na.map(i => nameOf(i.id)).join(', ') }
    }

    function details(row, id) { const V = root.JylliNetworkViews, d = row.querySelector('.gp-details'), it = item(id); if (V && d && it) V.details(d, it, ctx) }

    slot.addEventListener('click', e => {
      const t = e.target.closest('[data-act],[data-chip]')
      if (!t || !slot.contains(t)) return
      if (t.dataset.chip) { S.chip = S.chip === t.dataset.chip ? 'all' : t.dataset.chip; paintChips(); paintLanes(); return }
      const id = t.dataset.id
      if (t.dataset.act === 'open') {
        const row = t.closest('.gp-row'), open = !S.open.has(id)
        if (open) S.open.add(id); else S.open.delete(id)
        row.toggleAttribute('data-open', open)
        t.setAttribute('aria-expanded', String(open))
        row.querySelector('.gp-details').hidden = !open
        if (open) details(row, id)
      } else if (t.dataset.act === 'flip') ctx.flip(id)
      else if (t.dataset.act === 'hags') ctx.setHags(t.dataset.v)
      else if (t.dataset.act === 'reload') ctx.loadGames(true)
      else if (t.dataset.act === 'lane') { const l = t.dataset.lane; lsSet('sec_col_gp_' + l, laneCollapsed(l) ? '0' : '1'); paintLanes() }
      else if (t.dataset.act === 'clear') { S.q = ''; S.chip = 'all'; qIn.value = ''; paintChips(); paintLanes(); qIn.focus() }
    })

    return {
      paint() { paintDriver(); paintChips(); paintLanes() },
      paintDriver,
      reveal(id) {
        const it = item(id); if (!it) return
        const rowId = S.facts && S.facts.hags && HAGS.includes(id) ? 'gpu-hwsch' : id
        S.q = ''; qIn.value = ''; S.chip = 'all'
        lsSet('sec_col_gp_' + it.lane, '0')
        S.open.add(rowId)
        paintChips(); paintLanes()
        const row = list.querySelector('#tcw-' + CSS.escape(rowId)); if (!row) return
        row.scrollIntoView({ behavior: ctx.still() ? 'auto' : 'smooth', block: 'center' })
        row.classList.remove('gp-flash'); void row.offsetWidth; row.classList.add('gp-flash')
        const h = row.querySelector('.gp-row-h'); if (h) h.focus({ preventScroll: true })
        setTimeout(() => row.classList.remove('gp-flash'), 1600)
      },
      destroy() { clearTimeout(qTimer) },
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
