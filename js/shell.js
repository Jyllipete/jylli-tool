'use strict'
// Main-window shell for the UI: sidebar sections, section header with tabs, breadcrumb, status bar and the activity drawer.
// Page content is still built by the legacy builders; this file decides which builder a tab runs (see TAB_BUILDERS) and draws the chrome.
// Depends on globals from index.html (settings, tUI, showPage, build*), js/ui.js and js/routes.js.
;(function (root) {
  const { html, raw } = root.ui
  const R = root.JylliRoutes

  // LANG ui keys. Labels are looked up at render time so a language switch only needs a re-render.
  const SECTION_KEYS = { home: 'navHome', optimize: 'navOptimize', gaming: 'navGaming', clean: 'navClean', system: 'navSystem', settings: 'navSettings', personalize: 'navPersonalize', premium: 'navPremium' }
  const SECTION_SUB_KEYS = { home: 'navHomeSub', optimize: 'navOptimizeSub', gaming: 'navGamingSub', clean: 'navCleanSub', system: 'navSystemSub', settings: 'navSettingsSub', personalize: 'navPersonalizeSub', premium: 'navPremiumSub' }
  const TAB_KEYS = {
    personalize: 'navPersonalize', premium: 'navPremium', windows: 'tabWindows', cpumem: 'tabCPUMem', gpu: 'tabGPU', power: 'tabPower', network: 'tabNetwork', fixes: 'tabFixes',
    compete: 'tabCompete', pulse: 'tabPulse', games: 'tabGames', apps: 'tabApps', fivem: 'tabFiveM', latency: 'tabLatency', replay: 'tabReplay',
    cleanup: 'tabCleanup', debloat: 'tabDebloater', startup: 'tabStartup',
    diagnostics: 'tabDiagnostics', processes: 'tabProcesses', devices: 'tabDevices', bios: 'tabBios', scheduler: 'tabScheduler', restore: 'tabRestore', history: 'tabHistory',
  }

  // tab id -> async (container) builder. Each runs exactly what the matching legacy page ran, so behaviour is unchanged.
  const TAB_BUILDERS = {
    home: c => buildDashboard(c),
    windows: c => buildWindowsOpti(c),
    cpumem: c => JylliCpuMemPage.mount(c),   // js/cpumem: overview, switches, speed check, per game, history (free for everyone; its Premium switches lock inline)
    gpu: c => JylliGpuPage.mount(c),   // js/gpu: Overview / Switches / Speed & power / Per game / Monitors / History (free for everyone; its Premium parts lock inline)
    power: c => JylliPowerPage.mount(c),   // js/power: Current stage, Overview / Plans / Sleep & wake / Energy / Tune / History (free for everyone; its Premium switches lock inline)
    network: c => JylliNetworkPage.mount(c),   // js/network: the Path stage, Overview / Tune / Measure / History
    fixes: c => buildFixes(c),
    pulse: c => buildPulse(c),
    compete: c => buildCompete(c),   // js/compete: one game, what will change, live view and result (free core; Premium parts lock inline)
    games: async c => { await buildGameOpti(c) },   // the game library; free accounts see the Premium pitch under it
    apps: c => buildAppOptimizer(c),
    fivem: c => JylliFivemPage.mount(c),
    latency: c => JylliLatencyPage.mount(c),
    replay: c => buildReplay(c),
    cleanup: c => buildCleanup(c),
    debloat: c => buildDebloater(c),
    startup: c => buildStartupManager(c),
    diagnostics: c => buildPreflight(c),
    processes: c => buildProcessManager(c),
    devices: c => JylliDevicesPage.mount(c),   // js/devices: mice, keyboards, monitors, audio, controllers; every fact with its source and confidence (free for everyone)
    bios: c => { JylliBiosPage.build(c) },
    scheduler: c => buildScheduler(c),
    restore: c => buildRestorePoints(c),
    history: c => buildChangelog(c),
    premium: c => JylliPremiumPage.mount(c),   // js/premium: everything Premium opens, with its state and a way there
    personalize: c => JylliLookPage.mount(c),   // js/look: presets, desktop model, 15 second trial; free basics, Premium depth
    settings: c => buildSettings(c),
  }

  const sectionLabel = id => tUI(SECTION_KEYS[id])
  const tabLabel = id => tUI(TAB_KEYS[id] || id)

  function navItem(s) {
    const e = R.entry(s.id, (root._activeTab || {})[s.id])
    return html`<button class="j-nav-item" type="button" data-section="${s.id}" data-page="${e.page}" title="${sectionLabel(s.id)}" onclick="Shell.go('${s.id}')">${raw(root.JylliSign.navIcon(s.icon))}<span>${sectionLabel(s.id)}</span>${s.id === 'system' ? html`<span class="j-nav-dot" id="badge-restore" style="display:none" aria-hidden="true"></span><span class="j-nav-count" id="badge-preflight" style="display:none">!</span><span class="j-nav-count" id="badge-boost" style="display:none">LIVE</span>` : ''}</button>`
  }

  const simpleLabel = x => tG(x.key[0], x.key[1])
  const simpleNavItem = x => html`<button class="j-nav-item" type="button" data-section="${x.id}" data-page="${x.page}" title="${simpleLabel(x)}" onclick="showPage('${x.page}')">${raw(root.JylliSign.navIcon(x.icon))}<span>${simpleLabel(x)}</span></button>`
  const modeSwitch = simple => html`<div class="md-switch" role="group" aria-label="${tG('simple', 'modeSwitch')}">${['simple', 'advanced'].map(m => html`<button type="button" data-mode="${m}" aria-pressed="${String((m === 'simple') === simple)}" onclick="settingsSetMode('${m}')">${tG('simple', m === 'simple' ? 'modeSimple' : 'modeAdvanced')}</button>`)}</div>`

  // Built once per language and mode; afterwards only the active item changes, so badge state set elsewhere survives page changes.
  function renderNav(active) {
    const nav = document.getElementById('j-nav')
    if (!nav) return
    const simple = root.JylliMode.isSimple(settings)
    const built = currentLang + (simple ? '|simple' : '|advanced')
    if (nav.dataset.lang !== built) {
      const keep = ['badge-preflight', 'badge-boost', 'badge-restore'].map(id => { const el = document.getElementById(id); return el && [id, el.style.display, el.textContent, el.className] })
      // Premium is a reference page, so it sits at the bottom above Settings, not among the sections used every day
      const foot = ['premium', 'settings']
      const main = R.SECTIONS.filter(s => !foot.includes(s.id))
      const items = simple ? root.JylliMode.SIMPLE.filter(x => !foot.includes(x.id)) : null
      nav.innerHTML = String(html`${items ? items.map(simpleNavItem) : main.map(navItem)}<div class="j-nav-spacer"></div>${foot.map(id => simple ? simpleNavItem(root.JylliMode.simpleItem(id)) : navItem(R.section(id)))}${modeSwitch(simple)}<button class="j-nav-item" type="button" id="sidebar-toggle-btn" onclick="toggleSidebar()" title="${tUI('sidebarCollapse')}"><span class="j-ic-wrap" id="sidebar-toggle-icon" aria-hidden="true">${raw(root.JylliIcons.svg('angles-left'))}</span><span id="sidebar-toggle-label">${tUI('sidebarCollapse')}</span></button>`)
      keep.forEach(k => { const el = k && document.getElementById(k[0]); if (el) { el.style.display = k[1]; el.textContent = k[2]; if (k[3]) el.className = k[3] } })
      nav.dataset.lang = built
    }
    const activeKey = simple ? (root.JylliMode.simpleItem(activePage) || {}).id : active
    nav.querySelectorAll('.j-nav-item[data-section]').forEach(b => {
      const on = b.dataset.section === activeKey
      b.classList.toggle('j-nav-active', on)
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current')
    })
  }

  // Redesign: Latency, Processes and Firmware are shown to everyone (owner decision 2026-12-08); Advanced mode no longer hides tabs.
  function visibleTabs(s) { return s.tabs }

  function renderHead(route) {
    const head = document.getElementById('j-head')
    if (!head) return
    const s = R.section(route.section)
    const single = !s || s.tabs.length === 1   // Simple mode's own "Speed up" has no section of tabs
    // opening a page that is Premium as a whole counts as having opened the feature
    const whole = id => root.JylliPremiumCatalog.ofTab(id)
    if (route.premium && whole(route.tab)) root.JylliSign.markUsed(whole(route.tab))
    const tabs = single ? '' : root.ui.tabs(visibleTabs(s, route.tab).map(t => ({ id: t.id, label: tabLabel(t.id), tag: t.premium && root.JylliSign.tag(whole(t.id)) })), route.tab, "Shell.tab('{id}')")
    const rp = route.section === 'home' ? root.ui.button({ label: tUI('createRp'), icon: 'shield-halved', variant: 'secondary', size: 'sm', id: 'create-rp-btn', onclick: 'quickCreateRP()' }) : ''
    const help = root.ui.button({ label: tG('tour', 'help'), icon: 'circle-question', variant: 'ghost', size: 'sm', id: 'tour-help-btn', title: tG('tour', 'help') + ' (F1)', onclick: 'JylliTour.replay()' })
    const actions = root.ui.html`${rp}${help}`
    const item = root.JylliMode.isSimple(settings) && root.JylliMode.simpleItem(route.page)
    const crumb = document.getElementById('j-crumb')
    if (item) {
      const sub = root.JylliMode.view(route.page)
      if (sub && !sub.hub) {
        const title = tG('simple', 'v_' + route.page.slice(3))
        const back = root.ui.button({ label: tG('simple', 'back'), icon: 'arrow-left', variant: 'ghost', size: 'sm', id: 'sm-back-btn', onclick: `showPage('${item.page}')` })
        head.innerHTML = String(root.ui.section({ title, sub: tG('simple', 's_' + route.page.slice(3)), actions: back, tabs: '' }))
        if (crumb) crumb.innerHTML = String(html`<span>${simpleLabel(item)}</span><span>/</span><b>${title}</b>`)
        return
      }
      head.innerHTML = String(root.ui.section({ title: simpleLabel(item), sub: tG('simple', 'sub_' + item.id), actions: help, tabs: '' }))
      if (crumb) crumb.innerHTML = String(html`<b>${simpleLabel(item)}</b>`)
      return
    }
    head.innerHTML = String(root.ui.section({ title: sectionLabel(route.section), sub: tUI(SECTION_SUB_KEYS[route.section]), actions, tabs }))
    if (crumb) crumb.innerHTML = String(single ? html`<b>${sectionLabel(route.section)}</b>` : html`<span>${sectionLabel(route.section)}</span><span>/</span><b>${tabLabel(route.tab)}</b>`)
  }

  let activePage = 'dashboard'

  // Called by showPage once the destination is known.
  function render(route) {
    root._activeTab = root._activeTab || {}
    root._activeTab[route.section] = route.tab
    activePage = route.page
    renderNav(route.section)
    renderHead(route)
    if (root.JylliRestoreUI) root.JylliRestoreUI.paint()
    announce('jylli-route')
    if (root.JylliSign) root.JylliSign.paintDot()   // after the dock has been rebuilt for this route
  }
  // the Liquid Glass shell follows the route and the game state (js/glass/)
  const announce = type => { if (root.dispatchEvent && root.CustomEvent) root.dispatchEvent(new root.CustomEvent(type)) }

  const Shell = {
    TAB_BUILDERS,
    sectionLabel,
    tabLabel,
    render,
    renderHead,
    // Sidebar click: open the section on the tab last used there.
    go(sectionId) {
      const e = R.entry(sectionId, (root._activeTab || {})[sectionId])
      if (e) showPage(e.page, e.tab)
    },
    // Tab click inside the current section.
    tab(tabId) {
      const cur = R.resolve(currentPage, (root._activeTab || {})[R.resolve(currentPage)?.section])
      const s = cur && R.section(cur.section)
      const t = s && s.tabs.find(x => x.id === tabId)
      if (t) showPage(t.page, t.id)
    },
    // Re-draw header/tabs only (Advanced mode toggled, tier changed).
    refresh() {
      const r = R.resolve(currentPage, (root._activeTab || {})[(R.resolve(currentPage) || {}).section])
      if (r) { renderNav(r.section); renderHead(r); if (root.JylliRestoreUI) root.JylliRestoreUI.paint(); announce('jylli-route') }
    },
    // Simple/Advanced changed: the sidebar is rebuilt on the next render.
    modeChanged() { const nav = document.getElementById('j-nav'); if (nav) nav.dataset.lang = '' },
    // Live status bar.
    metrics(m) {
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v }
      if (m.cpu != null) set('sb-cpu', `CPU ${m.cpu}%`)
      if (m.ram != null) set('sb-ram', `RAM ${m.ram}%`)
      if (m.gpu != null) set('sb-gpu', `GPU ${m.gpu}%`)
    },
    // state: idle | game | pulse
    state(s) {
      const pill = document.getElementById('j-state')
      if (!pill) return
      const key = { idle: 'shellStatusIdle', game: 'shellStatusGame', pulse: 'shellStatusPulse' }[s] || 'shellStatusIdle'
      pill.innerHTML = String(html`<span class="${'j-dot ' + (s === 'pulse' ? 'j-dot-accent' : s === 'game' ? 'j-dot-ok' : '')}"></span>${tUI(key)}`)
      pill.dataset.state = s
      if (root.JylliShellStatus) root.JylliShellStatus.game(s !== 'idle')
      announce('jylli-state')
    },
  }

  root.Shell = Shell

  // --view-h = visible height of the scrolling page area. Sticky side panels size from it: 100vh is taller than
  // that area (title bar, header, status bar), which cut their bottom off.
  const view = root.document && root.document.getElementById('page-content')
  if (view && root.ResizeObserver) new root.ResizeObserver(([e]) => view.style.setProperty('--view-h', Math.floor(e.contentRect.height) + 'px')).observe(view)
  if (typeof module !== 'undefined' && module.exports) module.exports = Shell
})(typeof window !== 'undefined' ? window : globalThis)
