'use strict'
// FiveM tab frame: the view switch, the shared state and what the views share (ctx). Each view is its own file in js/fivem/ and
// registers in JylliFivem.views; a view builder returns { refresh?, hidden?, destroy? }. Everything shown comes from lib/fivem.
;(function (root) {
  const ICONS = { overview: 'house', performance: 'gauge-high', graphics: 'sliders', fov: 'eye', connection: 'satellite-dish', mods: 'puzzle-piece', repair: 'screwdriver-wrench' }

  async function mount(c) {
    if (!root.settings || !root.settings.isPremium) { await root.JylliPremium.build(c, 'fivem'); return }
    const NS = root.JylliFivem
    const { VIEWS, age } = NS.pure
    const T = (k, v) => root.tG('fivem2', k, v)
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
    const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e }
    const A = () => root.api

    const host = el('div', 'jk fv')
    c.appendChild(host)
    // servers/active are shared by Overview and Connection; report is the full scan, overview the light read of the latest runs.
    const S = { view: 'overview', report: null, scanError: false, scanning: false, overview: null, overviewError: false, loading: false, servers: [], active: null, disposed: false, unsub: [],
      // Route trace state (Connection view).
      route: null, meta: null, tracing: false, starting: false, seq: 0, max: 0, done: null, live: {}, mtu: null, adding: false, addError: null, clearAdd: false, paused: false, fit: null, fitBusy: false, hist: null, pass: null, paintT: 0 }

    /** Rewrites a block only when its markup changed, and puts keyboard focus back on the same control afterwards. */
    function setHtml(node, html) {
      if (node._html === html) return
      const f = node.contains(document.activeElement) ? document.activeElement : null
      const key = f && f.dataset.act ? `[data-act="${f.dataset.act}"]` + (f.dataset.id ? `[data-id="${f.dataset.id}"]` : '') : null
      node.innerHTML = html; node._html = html
      if (key) { const n = node.querySelector(key); if (n && !n.disabled) n.focus() }
    }

    const sw = root.JylliTab.seg(VIEWS.map(id => ({ id, label: T('seg_' + id), icon: ICONS[id] })), S.view, id => show(id))
    const bar = el('div', 'fv-bar')
    const chips = el('div', 'fv-chips')
    bar.append(sw.el, chips)
    host.appendChild(bar)
    const panes = {}, built = {}
    for (const k of VIEWS) { panes[k] = el('div', 'fv-view'); panes[k].dataset.view = k; panes[k].hidden = k !== S.view; host.appendChild(panes[k]) }

    const ctx = {
      T, esc, el, A, S, setHtml,
      dash: '<span class="fv-na" aria-label="—">–</span>',
      ago: ms => { const a = age(ms); return T('ago_' + a.k, { n: a.n }) },
      show: id => show(id),
      rescan: () => reload(),
      /** A change was made: the Overview's next steps are out of date. */
      stale: () => loadOverview(true),
      toast: (a, b, kind) => { try { root.toast(a, b || '', kind || 'ok') } catch { /* not ready */ } },
      confirm: o => root.showConfirm(o),
      noReport: () => (S.scanError ? `<div class="fv-banner" data-tone="warn" role="alert"><span>${esc(T('scanFail'))}</span><button type="button" class="fv-sec" data-act="rescan">${esc(T('retry'))}</button></div>` : `<p class="fv-muted" role="status">${esc(T('checking'))}</p>`),
      connect,
      useServer,
    }

    function show(id) {
      if (!VIEWS.includes(id)) return
      const prev = S.view
      S.view = id; sw.set(id)
      for (const k of VIEWS) panes[k].hidden = k !== id
      if (prev !== id && built[prev] && built[prev].hidden) built[prev].hidden()
      if (!built[id]) built[id] = NS.views[id](panes[id], ctx) || {}
      else if (built[id].refresh) built[id].refresh()
    }
    function refreshViews() { for (const k of Object.keys(built)) if (built[k].refresh) built[k].refresh() }

    function paintChips() {
      const o = S.overview, r = S.report
      const installed = r ? r.loc.installed : o ? o.installed : null
      const cs = []
      if (installed != null) cs.push(`<span class="fv-chip" data-tone="${installed ? 'ok' : 'idle'}">${esc(T(installed ? 'chInstalled' : 'chNotInstalled'))}</span>`)
      if ((r && r.running) || (!r && o && o.running)) cs.push(`<span class="fv-chip" data-tone="warn">${esc(T('chRunning'))}</span>`)
      if (r && !r.admin) cs.push(`<span class="fv-chip" data-tone="idle" title="${esc(T('chNoAdminWhy'))}">${esc(T('chNoAdmin'))}</span>`)
      chips.innerHTML = cs.join('')
    }

    async function connect(id) {
      const sv = S.servers.find(s => s.id === (id || S.active)); if (!sv) return
      const r = await A().fivem2Connect({ id: sv.id }).catch(() => null)
      ctx.toast(r && r.ok ? T('connecting', { name: sv.name || sv.host }) : T('connectFail'), '', r && r.ok ? 'ok' : 'err')
      // The game is about to start: a running route measurement stops here rather than running beside its loading.
      if (r && r.ok && S.tracing && !S.disposed) { S.tracing = false; S.seq++; A().fivem2RouteStop().catch(() => {}) }
    }
    async function useServer(id) {
      const r = await A().fivem2ServerUse({ id }).catch(() => null)
      if (S.disposed || !r || !r.servers) return
      S.servers = r.servers; S.active = r.active; refreshViews()
    }

    async function loadOverview(quiet) {
      if (S.loading) return
      S.loading = true; S.overviewError = false
      if (!quiet) refreshViews()
      const o = await A().fivem2Overview().catch(() => null)
      S.loading = false
      if (S.disposed || (o && o.reason === 'premium_required')) return
      if (o && o.ok) { S.overview = o; if (o.servers) { S.servers = o.servers; S.active = o.active } } else S.overviewError = true
      paintChips(); refreshViews()
    }
    async function scan() {
      if (S.scanning) return
      S.scanning = true; S.scanError = false
      const r = await A().fivem2Scan().catch(() => null)
      S.scanning = false
      if (S.disposed || (r && r.reason === 'premium_required')) return
      if (r && r.ok) { S.report = r.report; S.servers = r.servers; S.active = r.active }
      else { S.scanError = true; ctx.toast(T('scanFail'), '', 'err') }
      paintChips(); refreshViews()
    }
    async function reload() { await loadOverview(true); await scan() }

    root.registerPageCleanup('fivem', () => {
      S.disposed = true
      clearTimeout(S.paintT)
      for (const u of S.unsub) { try { u() } catch { /* gone */ } }
      for (const k of Object.keys(built)) if (built[k].destroy) built[k].destroy()
    })

    show('overview')
    ;(async () => {
      try { const raw = localStorage.getItem('fivem_bookmarks'); if (raw) { const list = JSON.parse(raw); if (Array.isArray(list) && list.length) await A().fivem2ImportBookmarks({ list }) } } catch { /* nothing to import */ }
      // The Overview reads files only and comes first; the full check (registry, processes) follows.
      await loadOverview()
      if (S.disposed) return
      await scan()
    })()
  }

  const api = { mount }
  root.JylliFivemPage = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
