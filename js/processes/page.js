'use strict'
// System > Processes: what is using the PC right now, with End and Freeze that report what really happened.
// Engine: lib/processes (main.js `// ─── Processes`). Root carries `jk nt px` (reuses the shared nt- stage / buttons / banners / sheet).
// The list refreshes while the tab is visible; rows are patched in place so focus and scroll position survive.
;(function (root) {
  const P = root.JylliProcessesPure || (typeof require === 'function' ? require('./pure') : null)
  const api = { mount() {} }
  root.JylliProcessesPage = api
  if (typeof document === 'undefined') return

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e }
  const lsGet = k => { try { return localStorage.getItem(k) } catch (e) { return null } }
  const lsSet = (k, v) => { try { localStorage.setItem(k, v) } catch (e) { /* storage may be unavailable */ } }
  const hasKey = (g, k) => { try { const D = LANG[currentLang] && LANG[currentLang][g]; return !!((D && k in D) || (LANG.en[g] && k in LANG.en[g])) } catch (e) { return false } }
  const T = (k, v) => root.tG('proc2', v && v.n === 1 && hasKey('proc2', k + '_1') ? k + '_1' : k, v)

  let current = null

  function mount(c) {
    if (current) current.destroy()
    const M = root.JylliProcModel, A = root.JylliAppsPure, V = root.JylliProcessesViews, Sheet = root.JylliNetworkViews
    const host = el('div', 'jk nt px')
    c.appendChild(host)
    const savedSort = (lsGet('px_sort') || 'ram:-1').split(':')
    const S = {
      snap: null, groups: [], loading: true, failed: false, stale: false, paused: false, disposed: false,
      view: P.VIEWS.includes(lsGet('px_view')) ? lsGet('px_view') : 'programs',
      sort: { key: M.SORTS.includes(savedSort[0]) ? savedSort[0] : 'ram', dir: savedSort[1] === '1' ? 1 : -1 },
      q: '', all: false, busy: new Set(), rows: [], order: [],
    }

    const label = r => (r.appId ? A.nameOf(r.appId) : r.homeId && hasKey('home2', 'pn_' + r.homeId) ? root.tG('home2', 'pn_' + r.homeId) : r.name)
    const about = r => {
      if (r.homeId && hasKey('home2', 'pr_' + r.homeId)) return root.tG('home2', 'pr_' + r.homeId)
      if (r.appId) { const a = root.JylliAppsKnown.BY_ID[r.appId]; return T('aboutApp', { role: root.tG('apps2', 'role_' + a.role), vendor: a.vendor }) }
      return T('aboutUnknown')
    }
    // a single-process row ('p:<pid>') shows its executable name; a program row shows the program's name
    const labelFor = r => (r.id.startsWith('p:') ? r.name : label(r))
    const ctx = { T, esc, P, S, label: labelFor, about, fmtMem: A.fmtMem, fmtPct: A.fmtPct }

    const bannerSlot = el('div', 'nt-banner-slot')
    const stage = el('section', 'nt-stage px-stage')
    const rail = el('section', 'px-rail')
    rail.dataset.tour = 'processes-hogs'
    rail.innerHTML = `<div class="px-h"><h3>${esc(T('railT'))}</h3><p>${esc(T('railS'))}</p></div><div class="px-hogs" data-hogs></div><p class="px-sr" role="status" aria-live="polite" data-live></p>`
    const tools = el('div', 'nt-tools px-tools')
    tools.innerHTML = `<label class="nt-search" data-tour="processes-filter"><i class="fa fa-magnifying-glass" aria-hidden="true"></i><input type="search" data-q autocomplete="off" placeholder="${esc(T('filter'))}" aria-label="${esc(T('filter'))}"></label>
      <span data-seg></span><span class="px-count" data-count></span><span class="px-grow"></span>
      <button type="button" class="nt-sec sm" data-act="pause" aria-pressed="false"></button>
      <button type="button" class="nt-sec sm" data-act="rescan"><i class="fa fa-arrows-rotate" aria-hidden="true"></i><span>${esc(T('refresh'))}</span></button>`
    const seg = root.JylliTab.seg(P.VIEWS.map(v => ({ id: v, label: T('view_' + v), icon: P.VIEW_ICON[v] })), S.view, id => { S.view = id; S.order = []; S.all = false; lsSet('px_view', id); paintList() })
    tools.querySelector('[data-seg]').replaceWith(seg.el)
    const listWrap = el('div', 'px-list')
    listWrap.dataset.tour = 'processes-list'
    const th = (key, text) => `<th scope="col" data-col="${key}"><button type="button" data-act="sort" data-key="${key}"><span>${esc(text)}</span><i class="fa fa-sort" aria-hidden="true"></i></button></th>`
    listWrap.innerHTML = `<div class="px-scroll"><table class="px-table"><caption class="px-sr">${esc(T('tableCaption'))}</caption><thead><tr>${th('name', T('colProgram'))}${th('cpu', 'CPU')}${th('ram', T('colRam'))}<th scope="col"><span class="px-sr">${esc(T('colActions'))}</span></th></tr></thead><tbody data-body></tbody></table></div><div data-extra></div>`
    host.append(bannerSlot, stage, rail, tools, listWrap)
    const body = listWrap.querySelector('[data-body]'), extra = listWrap.querySelector('[data-extra]'), hogsEl = rail.querySelector('[data-hogs]'), liveEl = rail.querySelector('[data-live]')
    const qIn = tools.querySelector('[data-q]')
    let qTimer = null, timer = null, loading = null, pressing = false, announced = ''
    qIn.addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => { S.q = qIn.value; S.order = []; paintList() }, 120) })

    const setHtml = (n, h) => { if (n.__h === h) return false; n.__h = h; n.innerHTML = h; return true }
    /** Keyed children: nodes are reused by data-key, only changed markup is rewritten, and a node that holds focus is never moved. */
    function patchList(parent, items, tag, cls) {
      const have = new Map([...parent.children].filter(n => n.dataset.key).map(n => [n.dataset.key, n]))
      ;[...parent.children].filter(n => !n.dataset.key).forEach(n => n.remove())
      let at = parent.firstElementChild
      for (const it of items) {
        let n = have.get(it.key)
        if (!n) { n = document.createElement(tag); n.className = cls; n.dataset.key = it.key }
        have.delete(it.key)
        const focused = n.contains(document.activeElement) ? { act: document.activeElement.dataset.act } : null
        // the button that was focused may have become another one (Freeze -> Resume): focus its successor in the action cell
        if (setHtml(n, it.html) && focused) { const f = n.querySelector(`[data-act="${focused.act}"]`) || n.querySelector('.px-acts button, .px-hog-act button') || n.querySelector('button'); if (f) f.focus({ preventScroll: true }) }
        for (const [k, v] of Object.entries(it.data || {})) n.dataset[k] = v
        if (n === at) at = at.nextElementSibling
        else parent.insertBefore(n, at)
      }
      for (const n of have.values()) n.remove()
    }

    // ── data ──
    async function load({ force = false } = {}) {
      if (S.disposed) return
      if (loading) { await loading; if (!force) return }
      clearTimeout(timer)
      loading = (async () => {
        let r = null
        try { r = await root.api.proc2Scan({ force }) } catch (e) { r = null }
        if (S.disposed) return
        S.loading = false
        if (r && r.ok) { S.snap = r; S.groups = M.group(r.procs); S.failed = false; S.stale = false }
        else if (S.snap) S.stale = true
        else S.failed = true
        paint()
      })()
      try { await loading } finally { loading = null; schedule() }
    }
    function schedule() {
      clearTimeout(timer)
      if (S.disposed || S.paused || S.failed) return
      timer = setTimeout(tick, S.snap && S.snap.game ? P.REFRESH.game : P.REFRESH.normal)
    }
    function tick() {
      if (S.disposed) return
      if (!host.isConnected) return destroy()
      if (document.hidden || pressing || document.querySelector('.nt-sheet-wrap')) return schedule()   // never replace what is being clicked or read
      load()
    }

    // ── paint ──
    function paint() { if (S.disposed) return; paintBanners(); paintStage(); paintRail(); paintTools(); paintList() }

    function paintBanners() {
      const rows = P.banners(S.snap, S.stale)
      const act = { stale: ['rescan', T('retry')], frozen: ['thawAll', T('resumeAll')] }
      setHtml(bannerSlot, rows.map(b => `<div class="nt-banner" data-tone="${b.tone}"><span class="nt-banner-ico"><i class="fa fa-${b.icon}" aria-hidden="true"></i></span><span class="nt-banner-t"><b>${esc(T('bn_' + b.id, { n: b.n }))}</b><span>${esc(T('bnS_' + b.id))}</span></span>${act[b.id] ? `<button type="button" class="nt-sec sm" data-act="${act[b.id][0]}"${S.busy.has('all') ? ' disabled' : ''}>${esc(act[b.id][1])}</button>` : ''}</div>`).join(''))
    }

    function paintStage() {
      const s = S.snap
      stage.dataset.state = S.loading ? 'scan' : 'ready'
      let tone = 'idle', eyebrow, title, lead, facts = '', actions = ''
      if (!s) {
        tone = S.failed ? 'warn' : 'idle'
        eyebrow = T(S.failed ? 'eyeFail' : 'eyeScan'); title = T(S.failed ? 'vFail' : 'vScan'); lead = T(S.failed ? 'vFailS' : 'vScanS')
        if (S.failed) actions = `<button type="button" class="nt-cta" data-act="rescan"><i class="fa fa-arrows-rotate" aria-hidden="true"></i>${esc(T('retry'))}</button>`
      } else {
        const v = P.verdict(s, S.groups, label)
        tone = v.tone
        eyebrow = T(S.paused ? 'eyePaused' : s.game ? 'eyeGame' : 'eyeLive')
        title = T('v_' + v.key, v.vars)
        lead = T('vS_' + v.key, { ...v.vars, mem: A.fmtMem(v.vars.mb) })
        const fact = (icon, text) => `<span class="nt-fact"><i class="fa fa-${icon}" aria-hidden="true"></i>${esc(text)}</span>`
        facts = fact('microchip', 'CPU ' + (s.cpu == null ? '–' : A.fmtPct(s.cpu))) +
          (s.totalMB ? fact('memory', 'RAM ' + A.fmtMem(s.usedMB) + ' / ' + A.fmtMem(s.totalMB)) : '') +
          fact('layer-group', T('factProcs', { n: s.procs.length }))
      }
      setHtml(stage, `<div class="nt-verdict" data-tone="${tone === 'accent' ? '' : tone}"><div class="nt-eyebrow"><span class="nt-dot"></span>${esc(eyebrow)}</div><h2 class="nt-title">${esc(title)}</h2><p class="nt-lead">${esc(lead)}</p>${facts ? `<div class="nt-facts-row">${facts}</div>` : ''}${actions ? `<div class="nt-actions">${actions}</div>` : ''}</div>`)
    }

    function paintRail() {
      rail.hidden = !S.snap
      if (!S.snap) return
      const hogs = M.hogs(S.groups)
      if (!hogs.length) { hogsEl.innerHTML = ''; hogsEl.appendChild(el('p', 'px-quiet', esc(T('railNone', { pct: M.HOG.cpu })))) }
      else patchList(hogsEl, hogs.map(r => ({ key: r.id, html: V.hogCard(ctx, r), data: { frozen: r.frozen === 'jylli' ? '1' : '0' } })), 'article', 'px-hog')
      // announce only when what is frozen changes, not on every refresh
      const names = hogs.filter(r => r.frozen === 'jylli').map(label).join(', ')
      if (names !== announced) { announced = names; liveEl.textContent = names ? T('liveFrozen', { names }) : T('liveNoneFrozen') }
    }

    function paintTools() {
      const b = tools.querySelector('[data-act="pause"]')
      b.setAttribute('aria-pressed', String(S.paused))
      setHtml(b, `<i class="fa fa-${S.paused ? 'play' : 'pause'}" aria-hidden="true"></i><span>${esc(T(S.paused ? 'unpause' : 'pause'))}</span>`)
    }

    function paintList() {
      if (S.disposed) return
      for (const h of listWrap.querySelectorAll('th[data-col]')) {
        const k = h.dataset.col, sort = P.ariaSort(S.sort, k)
        h.setAttribute('aria-sort', sort)
        h.querySelector('i').className = 'fa fa-' + (sort === 'none' ? 'sort' : sort === 'ascending' ? 'sort-up' : 'sort-down')
      }
      const count = tools.querySelector('[data-count]')
      if (!S.snap) {
        listWrap.hidden = S.failed; tools.hidden = S.failed
        count.textContent = ''
        if (!S.failed && !body.querySelector('.px-sk')) body.innerHTML = Array.from({ length: 8 }, () => '<tr class="px-sk" aria-hidden="true"><td><span class="j-skeleton"></span></td><td><span class="j-skeleton"></span></td><td><span class="j-skeleton"></span></td><td></td></tr>').join('')
        return
      }
      listWrap.hidden = false; tools.hidden = false
      const all = S.view === 'all' ? M.rows(S.snap.procs, 'all') : S.groups
      const found = M.filter(M.sort(all, S.sort.key, S.sort.dir, labelFor), S.q, labelFor)
      const pointing = listWrap.matches(':hover') || (body.contains(document.activeElement))
      let ids = found.map(r => r.id)
      if (pointing && S.order.length) ids = P.holdOrder(S.order, ids)
      const byId = new Map(found.map(r => [r.id, r]))
      const shown = ids.map(i => byId.get(i)).slice(0, S.all ? undefined : P.ROW_LIMIT)
      S.order = ids
      S.rows = all
      const max = { cpu: Math.max(...shown.map(r => r.cpu || 0), 1), ram: Math.max(...shown.map(r => r.ram || 0), 1) }
      patchList(body, shown.map(r => ({ key: r.id, html: V.cells(ctx, r, max), data: { frozen: r.frozen === 'jylli' ? '1' : '0' } })), 'tr', 'px-row')
      count.textContent = S.q ? T('countFiltered', { n: found.length, total: all.length }) : T(S.view === 'all' ? 'countProcesses' : 'countPrograms', { n: all.length })
      extra.textContent = ''
      if (!found.length) extra.appendChild(root.JylliTab.noMatch(S.q, () => { S.q = ''; qIn.value = ''; paintList(); qIn.focus() }))
      else if (found.length > shown.length) { const b = el('button', 'nt-sec sm px-more', esc(T('showAll', { n: found.length }))); b.type = 'button'; b.dataset.act = 'all'; extra.appendChild(b) }
      else if (S.all && found.length > P.ROW_LIMIT) { const b = el('button', 'nt-sec sm px-more', esc(T('showLess'))); b.type = 'button'; b.dataset.act = 'less'; extra.appendChild(b) }
    }

    // ── actions ──
    const findRow = id => (S.snap ? [...(S.rows || []), ...S.groups].find(r => r.id === id) || M.rows(S.snap.procs, 'all').find(r => r.id === id) : null)
    const sheetCtx = { el, esc, T }
    function say(kind, res, name) {
      const o = P.outcome(kind, res, name)
      const tone = o.tone === 'ok' ? 'ok' : o.tone === 'info' ? 'info' : o.tone === 'warn' ? 'warn' : 'err'
      try { root.toast(T(o.key, o.vars), o.sub ? T(o.sub, o.vars) : '', tone) } catch (e) { /* toast is optional */ }
      try { root.JylliSound && root.JylliSound.play(o.tone === 'ok' ? (kind === 'thaw' ? 'undo' : 'apply') : 'warning') } catch (e) { /* no sound */ }
      if (o.premium && root.JylliPremium) root.JylliPremium.open()
    }
    async function run(kind, key, name, call) {
      if (S.busy.has(key)) return
      S.busy.add(key); paint()
      let res = null
      try { res = await call() } catch (e) { res = null }
      S.busy.delete(key)
      if (S.disposed) return
      say(kind, res, name)
      await load({ force: true })
      paint()
    }
    function doAction(act, r) {
      const name = labelFor(r)
      if (act === 'premium') { if (root.JylliPremium) root.JylliPremium.open(); return }
      if (act === 'freeze') return run('freeze', r.id, name, () => root.api.proc2Freeze(r.targets))
      if (act === 'thaw') return run('thaw', r.id, name, () => root.api.proc2Thaw(r.frozenTargets.map(t => t.pid)))
      if (act === 'kill') {
        const { wrap, p } = Sheet.openSheet(sheetCtx, V.killConfirm(ctx, r), T('killT', { name }))
        wrap.querySelector('[data-go]').addEventListener('click', () => Sheet.closeSheet(true))
        wrap.querySelector('[data-close].nt-sec').focus()
        p.then(go => { if (go && !S.disposed) run('kill', r.id, name, () => root.api.proc2Kill(r.targets)) })
      }
    }
    function details(r) {
      const { wrap } = Sheet.openSheet(sheetCtx, V.detail(ctx, r), labelFor(r))
      wrap.querySelector('[data-close].nt-sec').focus()
      wrap.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b) return; Sheet.closeSheet(); doAction(b.dataset.act, r) })
    }

    host.addEventListener('click', e => {
      const b = e.target.closest('[data-act]')
      if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true') return
      const act = b.dataset.act
      if (act === 'sort') { S.sort = P.nextSort(S.sort, b.dataset.key); S.order = []; lsSet('px_sort', S.sort.key + ':' + S.sort.dir); return paintList() }
      if (act === 'rescan') { S.order = []; if (S.failed) { S.failed = false; S.loading = true; paint() } return load({ force: true }) }
      if (act === 'pause') { S.paused = !S.paused; paintTools(); paintStage(); return S.paused ? clearTimeout(timer) : load({ force: true }) }
      if (act === 'all' || act === 'less') { S.all = act === 'all'; return paintList() }
      if (act === 'thawAll') return run('thaw', 'all', '', () => root.api.proc2Thaw(null))
      // a rail card is always a program row, even in the all-processes view
      const inRail = rail.contains(b)
      const r = inRail ? S.groups.find(g => g.id === b.dataset.id) : findRow(b.dataset.id)
      if (!r) return
      if (act === 'details') return details(r)
      doAction(act, r)
    })
    const down = () => { pressing = true }, up = () => { setTimeout(() => { pressing = false }, 0) }
    host.addEventListener('pointerdown', down); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
    const visible = () => { if (!document.hidden && !S.paused && !S.disposed) load() }
    document.addEventListener('visibilitychange', visible)
    const off = root.api.onProc2Changed ? root.api.onProc2Changed(() => { if (!S.busy.size) load({ force: true }) }) : null

    function destroy() {
      if (S.disposed) return
      S.disposed = true
      clearTimeout(timer); clearTimeout(qTimer)
      window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up)
      document.removeEventListener('visibilitychange', visible)
      try { off && off() } catch (e) { /* gone */ }
      if (Sheet) Sheet.closeSheet()
      host.remove()
      if (current && current.destroy === destroy) current = null
    }
    paint()
    load()
    current = { destroy }
    return current
  }

  api.mount = mount
})(typeof window !== 'undefined' ? window : globalThis)
