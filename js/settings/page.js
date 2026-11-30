// Settings tab "Switchboard": every preference, what it is really set to, and what this app keeps on the PC. Engine: lib/settings (schema is the only
// list of settings); main.js `// ─── Settings`. Values are written only through APPLY below, which uses the app's own setters, so a switch here, a
// reset and an imported backup all have exactly the same effect. Root carries `jk nt st` (reuses the shared nt- buttons / switch / banner / sheet).
;(function (root) {
  const api = { mount() {}, destroy() {}, reveal() {}, refresh() {}, searchHits() { return [] } }
  root.JylliSettingsPage = api
  if (typeof document === 'undefined') return

  const SC = root.JylliSettingsSchema, M = root.JylliSettingsModel, Q = root.JylliSettingsSearch, P = root.JylliSettingsPure, V = root.JylliSettingsViews, U0 = root.JylliUpdateState
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e }
  const toast = (...a) => { try { root.toast(...a) } catch (e) { /* toast is optional */ } }
  // LANG / currentLang / settings / THEMES are page-level bindings, not window properties: read them as globals.
  const hasKey = k => { try { const D = LANG[currentLang] && LANG[currentLang].settings2; return !!((D && k in D) || (LANG.en.settings2 && k in LANG.en.settings2)) } catch (e) { return false } }
  const T = (k, v) => root.tG('settings2', v && v.n === 1 && hasKey(k + '_1') ? k + '_1' : k, v)
  const U = k => tUI(k)
  const G = (g, k) => tG(g, k)
  const tweakName = id => { try { return tName(id) || id } catch (e) { return id } }
  const baseCtx = () => ({ T, U, G, esc, P, M, SC, Q, themes: THEMES, tweakName })

  /** Settings as they are in effect: the Discord preferences live in main, so the live status wins over the page's copy. */
  const effective = presence => (presence && presence.prefs ? Object.assign({}, settings, { discordPresence: presence.prefs }) : settings)

  const save = async () => { try { return { ok: (await root.api.saveSettings(settings)) !== false } } catch (e) { return { ok: false } } }

  // ── the only writers ──
  const APPLY = {
    language: v => root.setLanguage(v),
    startAtLogin: v => root.settingsToggleStartup(v),
    startInTray: v => root.settingsToggleStartInTray(v),
    hideOnGame: v => root.settingsToggleHideOnGame(v),
    applyMode: v => { settings.applyMode = v; if (v === 'immediate' && root.JylliStage && JylliStage.count) JylliStage.discard(); return save() },
    advancedMode: v => { if (!!settings.advancedMode !== v) root.toggleAdvancedMode(); return { ok: true } },
    theme: v => { settings.theme = v; delete settings.accentColor; root.applyTheme(v); return save() },
    accentColor: v => { if (v) { settings.accentColor = v; root.applyAccentColor(v) } else { delete settings.accentColor; root.applyTheme(settings.theme || 'jylli', { animate: false }) } return save() },
    colorScheme: v => root.settingsSetScheme(v),
    motionMode: v => root.settingsSetMotionMode(v),
    uiMode: async v => {
      settings.uiMode = v
      const r = await save()
      const was = document.body.classList.contains('world-on')
      try { JylliWorld.apply() } catch (e) { /* the world layer is optional */ }
      if (was !== document.body.classList.contains('world-on')) { try { root.showPage(currentPage) } catch (e) { /* the page re-attaches its twin slot */ } }
      return r
    },
    visuals3d: v => { settings.visuals3d = v; try { JylliTwin.applySetting() } catch (e) { /* no 3D layer */ } return save() },
    uiSounds: v => root.settingsToggleUiSounds(v),
    toursEnabled: v => root.settingsToggleTours(v),
    silentModeEnabled: v => root.settingsToggleSilentMode(v),
    lowResourceMode: v => root.settingsToggleLowResourceMode(v),
    thermalGuardEnabled: v => root.settingsToggleThermalGuard(v),
    ariaEnabled: v => root.settingsToggleAria(v),
    ariaFpsHudEnabled: v => root.settingsToggleFpsHud(v),
    discordRpcEnabled: v => root.settingsToggleDiscordRpc(v),
    analyticsConsent: v => root.settingsToggleAnalytics(v),
  }
  async function applyValue(entry, value) {
    try {
      if (entry.presence) {
        const st = await root.api.discordPresenceConfig({ [entry.presence]: value })
        if (!st || !st.prefs) return { ok: false }
        settings.discordPresence = st.prefs
        return { ok: true, presence: st }
      }
      const before = settings[entry.key]
      const had = Object.prototype.hasOwnProperty.call(settings, entry.key)
      const r = await APPLY[entry.key](value)
      if (r && r.ok === false) {
        if (had) settings[entry.key] = before; else delete settings[entry.key]
        return r
      }
      return Object.assign({ ok: true }, r)
    } catch (e) { return { ok: false, error: String((e && e.message) || e) } }
  }

  // What can be found by search besides the settings themselves.
  const BLOCKS = () => [
    ['tours-actions', 'sound', G('tour', 'reset') + ' ' + G('tour', 'welcomeAgain'), 'tour welcome onboarding kierros tervetulo'],
    ['sensors', 'sensors', T('sec_sensors') + ' ' + P.SENSOR_GROUPS.map(g => g[1].map(k => U('sensorKey_' + k)).join(' ')).join(' '), 'sensor driver temperature fan cpu gpu ram disk anturi lämpötila'],
    ['account', 'account', T('sec_account') + ' ' + U('settingsUnlink'), 'discord account login unlink premium tili kirjaudu'],
    ['report', 'privacy', root.tG('support2', 'rowT'), 'report support bundle ticket export raportti tuki tukipaketti tiketti'],
    ['backup', 'privacy', T('backupT') + ' ' + T('backupExport') + ' ' + T('backupImport'), 'backup restore import export transfer varmuuskopio tuo vie'],
    ['data', 'privacy', T('dataT') + ' ' + T('dataOpen'), 'data folder storage disk size logs kansio tallennus'],
    ['reset', 'privacy', T('resetT'), 'reset default factory palauta oletus'],
    ['update', 'about', T('upCheck') + ' ' + T('buildT'), 'update version upgrade päivitys versio'],
    ['health', 'about', T('healthT'), 'verify health reverted tweak tarkista'],
    ['build', 'about', T('buildT') + ' Electron Chromium Node ' + T('copyDetails'), 'version build path admin support versio'],
    ['community', 'about', T('communityT') + ' Discord', 'help community support invite yhteisö tuki'],
  ]
  function searchItems() {
    const c = baseCtx()
    // Both languages are searched, whichever one is showing.
    const both = (group, key) => ['en', 'fi'].map(l => (LANG[l] && LANG[l][group] && LANG[l][group][key]) || '').join(' ')
    const rows = SC.LIST.map(e => ({ id: e.key, section: e.section, title: V.title(c, e), desc: V.desc(c, e), words: [e.words || '', both(...e.label), both(...e.desc), both('settings2', 'sec_' + e.section)].join(' ') }))
    const themeWords = SC.THEME_IDS.map(id => (THEMES[id] ? THEMES[id].label : id) + ' ' + T('themeDesc_' + id)).join(' ')
    rows.forEach(r => { if (r.id === 'theme') r.words += ' ' + themeWords })
    return rows.concat(BLOCKS().map(([id, section, title, words]) => ({ id: 'block:' + id, section, title, desc: '', words: words + ' ' + both('settings2', 'sec_' + section) })))
  }
  /** For the command palette: settings that match, best first. */
  api.searchHits = (q, limit) => {
    const items = searchItems()
    const hits = Q.match(items, q) || []
    return hits.filter(h => !h.id.startsWith('block:')).slice(0, limit || 6).map(h => { const it = items.find(i => i.id === h.id); return { key: h.id, title: it.title, section: T('sec_' + it.section) } })
  }

  let current = null, pendingReveal = null, carry = null

  function mount(c) {
    if (current) current.destroy()
    const host = el('div', 'jk nt st')
    c.appendChild(host)
    const S = Object.assign({ q: '', active: 'general', save: {}, info: undefined, usage: undefined, sensors: undefined, account: undefined, avatar: null, presence: undefined, update: undefined, health: null, busy: null, sensorsBusy: false, usageBusy: false, disposed: false, premium: !!settings.isPremium, version: appVersion || '', now: () => Date.now() }, carry ? carry.keep : null)
    const unsubs = [], timers = []
    const saveTimers = {}
    let previewing = false, spyFrame = 0, spyMute = 0
    const ctx = Object.assign(baseCtx(), { S })
    // Where the page is scrolled to, for a rebuild of the open tab.
    const scroller = c.closest('#page-content') || c
    let scrollTop = 0
    const onScroll = () => {
      if (!host.isConnected) return
      scrollTop = scroller.scrollTop
      if (!spyFrame) spyFrame = requestAnimationFrame(spy)
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    unsubs.push(() => scroller.removeEventListener('scroll', onScroll))
    let lastFk = null   // the focused control: a rebuild of the tab (scheme, interface style) gives it the focus back
    host.addEventListener('focusin', e => { lastFk = e.target.getAttribute('data-fk') })
    host.addEventListener('focusout', e => { if (e.relatedTarget && !host.contains(e.relatedTarget)) lastFk = null })

    // ── shell ──
    const bannerSlot = el('div', 'nt-banner-slot'); bannerSlot.id = 'fingerprint-slot'
    const top = el('div', 'st-top')
    top.innerHTML = `<form class="st-search" role="search" novalidate><i class="fa fa-magnifying-glass" aria-hidden="true"></i><input type="search" id="st-search-input" autocomplete="off" spellcheck="false" placeholder="${esc(T('searchPh'))}" aria-label="${esc(T('searchPh'))}"><span class="st-count mono" aria-live="polite"></span><kbd aria-hidden="true">/</kbd></form>`
    const tiles = el('div', 'st-tiles'); tiles.setAttribute('role', 'group'); tiles.setAttribute('aria-label', T('statusLabel'))
    const body = el('div', 'st-body')
    const rail = el('nav', 'st-rail'); rail.setAttribute('aria-label', T('navLabel'))
    const main = el('div', 'st-main')
    const empty = el('div', 'st-nomatch'); empty.hidden = true
    const secEls = {}
    for (const id of SC.SECTIONS) {
      const s = el('section', 'st-sec')
      s.id = 'set-sec-' + id; s.dataset.sec = id; s.dataset.tour = `settings-${id}`; s.setAttribute('aria-labelledby', 'st-h-' + id)
      const h = el('header', 'st-h'), b = el('div', 'st-sec-b')
      s.append(h, b); main.append(s)
      secEls[id] = { s, h, b }
    }
    main.append(empty)
    body.append(rail, main)
    const live = el('div', 'st-sr'); live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite')
    const swatches = el('style')
    host.append(swatches, bannerSlot, top, tiles, body, live)
    const searchIn = top.querySelector('#st-search-input'), countEl = top.querySelector('.st-count'), form = top.querySelector('form')
    searchIn.value = S.q

    const say = msg => { live.textContent = ''; setTimeout(() => { live.textContent = msg }, 30) }
    /** Writes only when the markup changed, and puts keyboard focus back on the same control afterwards. */
    function setHtml(n, h) {
      if (n.__h === h) return false
      const a = document.activeElement
      const fk = a && n.contains(a) ? a.getAttribute('data-fk') : null
      n.__h = h; n.innerHTML = h
      if (fk) { const next = n.querySelector(`[data-fk="${CSS.escape(fk)}"]`) || (fk.startsWith('reset:') ? n.querySelector(`[data-fk^="${CSS.escape(fk.slice(6))}"]`) : null); if (next) next.focus({ preventScroll: true }) }
      return true
    }
    // Swatch colours come from THEMES (their one source) through a stylesheet of their own, so no colour goes into the markup.
    function paintSwatches(accent) {
      const now = /^#[0-9a-f]{6}$/i.test(accent || '') ? accent : settings.accentColor || THEMES[settings.theme || 'jylli'].accent
      swatches.textContent = SC.THEME_IDS.filter(id => THEMES[id]).map(id => `.st .st-theme[data-theme="${id}"]{--swatch:${THEMES[id].accent}}`).join('') + `.st .st-swatch span{--swatch:${now}}`
    }
    /** Sizes that must be set through the DOM. */
    function dress(n) {
      n.querySelectorAll('[data-w]').forEach(b => b.style.setProperty('--w', b.dataset.w + '%'))
      n.querySelectorAll('img[data-avatar]').forEach(img => { img.onerror = () => { S.avatar = null; paintTiles(); paintSection('account') } })
    }

    // ── what each section shows ──
    const surfaceColour = () => getComputedStyle(document.documentElement).getPropertyValue('--surface-1').trim()
    const accentRatio = hex => P.contrast(hex, surfaceColour())
    function row(key, hits) {
      const e = SC.get(key)
      if (hits && !hits.has(key)) return null
      const value = M.read(effective(S.presence), e)
      const o = { value }
      if (e.premium && !S.premium) { o.locked = true; o.value = e.def }
      if (key === 'startAtLogin') {
        const st = P.startupState(value, S.info)
        if (st === 'dev') { o.disabled = true; o.note = T('startupDev') }
        else if (st === 'broken') { o.note = T('startupBroken'); o.noteTone = 'warn'; o.control = V.button(ctx, { act: 'repair-startup', text: T('repair'), icon: 'wrench' }) + V.switchCtl(ctx, e, value) }
      }
      if (key === 'lowResourceMode' && value) o.note = T('lowResNote')
      if (key === 'ariaFpsHudEnabled' && !o.locked) o.control = V.button(ctx, { act: 'hud-config', text: U('ariaFpsHudConfigure'), icon: 'sliders' }) + V.switchCtl(ctx, e, value)
      if (key === 'visuals3d') o.note = visuals3dStatus()
      if (key === 'uiMode') o.note = stageStats()
      if (key === 'discordRpcEnabled') o.value = settings.discordRpcEnabled !== false
      return V.row(ctx, e, o)
    }
    const rows = (keys, hits) => keys.map(k => row(k, hits)).filter(Boolean)
    const block = (id, html, hits) => (!hits || hits.has('block:' + id) ? html() : '')

    function visuals3dStatus() {
      const tw = root.JylliTwin
      if (!tw) return ''
      const why = { 'off-by-setting': 'twinWhyOff', 'webgl-unavailable': 'twinWhyWebgl', 'software-renderer': 'twinWhySoftware', 'too-slow': 'twinWhySlow', 'bundle-missing': 'twinWhyBundle', 'context-lost': 'twinWhyLost', 'quality-static': 'twinWhyOff' }
      return tw.state === 'live' ? U('twinStateLive') + ' (' + tw.quality + ')' : tw.state === 'static' ? U(why[tw.reason] || 'twinWhyOff') : ''
    }
    function stageStats() {
      const s = root.JylliTwin && JylliTwin.stats
      return s && (s.gameRendered || s.gameSkipped) ? tUIf('stageStats', { r: s.gameRendered, s: s.gameSkipped }) : ''
    }

    const BODY = {
      general: h => V.group(rows(['language', 'startAtLogin', 'startInTray', 'hideOnGame'], h)) + V.group(rows(['applyMode', 'advancedMode'], h)),
      appearance: h => {
        const parts = []
        if (!h || h.has('theme')) parts.push(`<div class="st-block"><div class="st-block-h"><span class="st-name">${esc(T('theme'))}</span><span class="st-desc">${esc(T('themeHint'))}</span></div>${V.themes(ctx, settings.theme || 'jylli')}</div>`)
        const list = []
        if (!h || h.has('accentColor')) {
          const e = SC.get('accentColor'), themeAccent = THEMES[settings.theme || 'jylli'].accent
          const ratio = accentRatio(settings.accentColor || themeAccent)
          list.push(V.row(ctx, e, { value: M.read(settings, e), control: V.accent(ctx, settings.accentColor, themeAccent, ratio), note: V.accentNote(ctx, ratio), noteTone: ratio != null && ratio < 3 ? 'warn' : 'quiet' }))
        }
        parts.push(V.group(list.concat(rows(['colorScheme', 'motionMode', 'uiMode', 'visuals3d'], h))))
        return parts.join('')
      },
      sound: h => {
        const actions = block('tours-actions', () => `${V.actionRow(ctx, { id: 'tours-reset', title: G('tour', 'reset'), control: V.button(ctx, { act: 'tours-reset', text: G('tour', 'reset'), icon: 'rotate' }) })}${V.actionRow(ctx, { id: 'welcome', title: G('tour', 'welcomeAgain'), desc: G('tour', 'welcomeAgainSub'), control: V.button(ctx, { act: 'welcome', text: G('tour', 'welcomeAgain'), icon: 'door-open' }) })}`, h)
        const tours = rows(['toursEnabled'], h).concat(actions ? [actions] : [])
        return V.group(rows(['uiSounds'], h)) + V.group(tours, ' data-tour="settings-tours"')
      },
      gaming: h => {
        const list = rows(['silentModeEnabled', 'lowResourceMode', 'thermalGuardEnabled', 'ariaEnabled', 'ariaFpsHudEnabled'], h)
        return V.group(list) + (h ? '' : `<p class="st-aside"><i class="fa fa-bolt" aria-hidden="true"></i><span>${esc(U('launchRulesManaged'))}</span><button type="button" class="nt-link" data-act="pulse" data-fk="pulse">${esc(U('launchRulesTitle'))}</button></p>`)
      },
      sensors: h => block('sensors', () => V.sensors(ctx), h),
      discord: h => {
        const list = rows(['discordRpcEnabled', 'discordPresence.detail', 'discordPresence.showGame', 'discordPresence.whenHidden', 'discordPresence.buttons'], h)
        if (!list.length) return ''
        return `<div class="st-dp-grid"><div>${V.group(list)}</div><div class="st-dp-col">${V.discordLive(ctx)}<p class="st-aside"><i class="fa fa-user-shield" aria-hidden="true"></i><span>${esc(U('dpPrivacy'))}</span></p></div></div>`
      },
      account: h => block('account', () => V.account(ctx), h),
      privacy: h => V.group(rows(['analyticsConsent'], h).concat(block('report', () => V.report(ctx), h) || []))
        + block('backup', () => V.backup(ctx), h) + block('data', () => V.data(ctx), h) + block('reset', () => V.reset(ctx, M.resetPlan(effective(S.presence), 'all').length), h),
      about: h => block('update', () => V.update(ctx), h) + block('health', () => V.health(ctx), h) + block('build', () => V.build(ctx), h) + block('community', () => V.community(ctx), h),
    }

    function currentHits() {
      const m = Q.match(searchItems(), S.q)
      return m ? new Set(m.map(x => x.id)) : null
    }
    function paintSection(id, hits) {
      if (S.disposed) return
      const h = hits === undefined ? currentHits() : hits
      const html = BODY[id](h)
      const { s, h: head, b } = secEls[id]
      const changed = M.resetPlan(effective(S.presence), id).length
      setHtml(head, V.sectionHead(ctx, id, changed))
      if (setHtml(b, html)) dress(b)
      s.hidden = !!h && !html.trim()
      if (id === 'discord') tickPresence()
    }
    function paintRail(hits) {
      const shown = SC.SECTIONS.filter(id => !secEls[id].s.hidden)
      setHtml(rail, V.rail(ctx, shown, M.changedBySection(effective(S.presence)), S.active))
      empty.hidden = !hits || shown.length > 0
      setHtml(empty, empty.hidden ? '' : V.noMatch(ctx))
      const n = hits ? [...hits].length : 0
      countEl.textContent = hits ? T('searchCount', { n }) : ''
    }
    function paintTiles() {
      if (S.disposed) return
      const a = S.account, u = S.update, st = S.presence
      const sx = S.sensors && P.sensors(S.sensors.capabilities)
      const sup = P.startupState(!!settings.startAtLogin, S.info)
      const dpName = { off: 'dpStateOff', connecting: 'dpStateConnecting', waiting: 'dpStateWaiting', live: 'dpStateLive', paused: 'dpStatePaused' }
      const up = u && u.status
      setHtml(tiles, V.tiles(ctx, [
        { id: 'version', sec: 'about', icon: 'cube', label: S.version ? 'v' + S.version : T('tVersion'), loading: u === undefined, value: u === undefined ? ' ' : u === null ? T('unknown') : T('up_' + up, { v: u.version || '', p: u.percent }), tone: up === 'current' ? 'ok' : up === 'available' || up === 'ready' ? 'accent' : up === 'error' ? 'warn' : 'idle' },
        { id: 'account', sec: 'account', icon: 'discord', brand: true, avatar: S.avatar, label: a && a.linked ? T(S.premium ? 'premium' : 'free') : T('tAccount'), loading: a === undefined, value: a === undefined ? ' ' : a === null ? T('unknown') : a.linked ? (a.profile && a.profile.name) || T('acctUnnamed') : U('settingsNotLinked'), tone: a && a.linked ? 'ok' : a === undefined ? 'idle' : 'warn' },
        { id: 'startup', sec: 'general', icon: 'power-off', label: T('tStartup'), loading: S.info === undefined, value: S.info === undefined ? ' ' : T('su_' + sup), tone: sup === 'on' ? 'ok' : sup === 'broken' ? 'warn' : 'idle' },
        { id: 'discord', sec: 'discord', icon: 'tower-broadcast', label: T('sec_discord'), loading: st === undefined, value: st === undefined ? ' ' : st === null ? T('unknown') : U(dpName[st.state] || 'dpStateOff'), tone: st && st.state === 'live' ? 'ok' : st && st.state === 'waiting' ? 'warn' : 'idle' },
        { id: 'sensors', sec: 'sensors', icon: 'microchip', label: T('sec_sensors'), loading: S.sensors === undefined, value: S.sensors === undefined ? ' ' : sx ? T('sensorsN', { n: sx.ok, total: sx.total }) : T('unknown'), tone: sx ? (sx.ok === sx.total ? 'ok' : sx.ok ? 'idle' : 'warn') : 'idle' },
      ]))
      dress(tiles)
    }
    function paintBanner() {
      let list = []
      const dismissed = Date.now() - (settings.fingerprintDismissedTs || 0) < 7 * 86400000
      if (!dismissed) { try { list = scanFingerprintMismatches() } catch (e) { list = [] } }
      setHtml(bannerSlot, list.length ? `<div class="nt-banner" id="fingerprint-banner"><span class="nt-banner-ico"><i class="fa fa-triangle-exclamation" aria-hidden="true"></i></span><div class="nt-banner-t"><b>${esc(U('fingerprintBannerTitle'))}</b><span>${esc(T(list.length === 1 ? 'fingerprint_1' : 'fingerprint', { n: list.length }))}</span></div>
        <button type="button" class="nt-sec sm" data-act="fp-review" data-arg="${esc(list[0].id)}">${esc(U('fingerprintBannerReview').replace(/\s*→\s*$/, ''))}</button><button type="button" class="st-icobtn" data-act="fp-dismiss" aria-label="${esc(U('fingerprintDismiss'))}" title="${esc(U('fingerprintDismiss'))}"><i class="fa fa-xmark" aria-hidden="true"></i></button></div>` : '')
    }
    function paintAll() {
      if (S.disposed) return
      const hits = currentHits()
      paintSwatches()
      for (const id of SC.SECTIONS) paintSection(id, hits)
      paintRail(hits); paintTiles(); paintBanner()
    }

    // ── Discord clock and help line ──
    function tickPresence() {
      const st = S.presence
      if (!st) return
      const clock = host.querySelector('#dp-elapsed')
      if (clock) {
        const t = Math.max(0, Math.floor((Date.now() - Number(clock.dataset.since)) / 1000)), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60
        clock.textContent = tUIf('dpElapsed', { t: (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(s).padStart(2, '0') })
      }
      const help = host.querySelector('#dp-help')
      if (!help) return
      const secs = st.nextRetryAt ? Math.max(0, Math.ceil((st.nextRetryAt - Date.now()) / 1000)) : 0
      const key = st.state === 'off' ? 'dpHelpOff' : st.state === 'connecting' ? 'dpHelpConnecting' : st.state === 'live' ? 'dpHelpLive'
        : st.state === 'paused' ? (st.reason === 'silent' ? 'dpHelpPausedSilent' : 'dpHelpPausedHidden') : st.reason === 'lost' ? 'dpHelpLost' : st.reason === 'send-failed' ? 'dpHelpFailed' : 'dpHelpWaiting'
      help.textContent = tUIf(key, { s: secs })
    }

    // ── loading ──
    async function ask(fn) { try { const r = await fn(); return r === undefined ? null : r } catch (e) { return null } }
    const loaders = {
      info: async () => { const r = await ask(() => root.api.settings2Info()); S.info = r && r.dataPath !== undefined ? r : null; if (S.info && S.info.appVersion) S.version = S.info.appVersion; return ['general', 'about'] },
      usage: async () => { const r = await ask(() => root.api.settings2Usage()); S.usage = r && r.ok ? r : null; return ['privacy'] },
      sensors: async () => { const r = await ask(() => root.api.telemetryCapabilities()); S.sensors = r && r.capabilities ? r : null; return ['sensors'] },
      account: async () => {
        const r = await ask(() => root.api.authAccount())   // main answers from the signed-in session, so it is the same after a restart or a tray reload
        S.account = r && typeof r.linked === 'boolean' ? r : null
        const p = S.account && S.account.profile
        S.avatar = p && p.avatar && /^\d{5,25}$/.test(String(S.account.discordUserId)) && /^[a-z0-9_]{2,64}$/i.test(String(p.avatar)) ? `https://cdn.discordapp.com/avatars/${S.account.discordUserId}/${p.avatar}.png?size=128` : null
        return ['account']
      },
      presence: async () => { const r = await ask(() => root.api.discordPresenceStatus()); S.presence = r && r.state ? r : null; return ['discord', 'privacy'] },
      update: async () => { const r = await ask(() => root.api.settings2UpdateState()); S.update = r && U0.STATUSES.includes(r.status) ? r : null; return ['about'] },
    }
    async function load(name) {
      const secs = await loaders[name]()
      if (S.disposed) return
      const hits = currentHits()
      secs.forEach(id => paintSection(id, hits))
      paintTiles(); paintRail(hits)
    }

    // ── changing one setting ──
    function flag(key, state, msg) {
      clearTimeout(saveTimers[key])
      if (!state) delete S.save[key]; else S.save[key] = { state, msg }
      if (state === 'saved') saveTimers[key] = setTimeout(() => { delete S.save[key]; const n = host.querySelector(`.st-row[data-key="${CSS.escape(key)}"] .st-saved`); if (n) n.dataset.on = '0' }, 1800)
    }
    function repaintFor(e) {
      const hits = currentHits()
      paintSwatches()
      paintSection(e.section, hits)
      if (e.section !== 'privacy') paintSection('privacy', hits)   // the reset count
      paintRail(hits); paintTiles()
    }
    async function change(key, value) {
      const e = SC.get(key)
      if (!e || (S.save[key] && S.save[key].state === 'saving')) return
      if (e.premium && !S.premium) return
      if (M.same(M.read(effective(S.presence), e), value)) return
      flag(key, 'saving'); repaintFor(e)
      const r = await applyValue(e, value)
      if (r.presence) S.presence = r.presence
      // setLanguage rebuilds the page: the instance that replaced this one is told what happened
      if (current && current.S !== S) { current.saved(key, r.ok); return }
      if (S.disposed) return
      saved(key, r.ok)
      if (key === 'startAtLogin' || key === 'startInTray') load('info')
      if (key === 'discordRpcEnabled') load('presence')
    }
    function saved(key, ok) {
      const e = SC.get(key)
      flag(key, ok ? 'saved' : 'error', ok ? null : key === 'startAtLogin' || key === 'startInTray' ? U('startupTaskFailed') : T('saveFailed'))
      repaintFor(e)
      say(V.title(ctx, e) + ': ' + (ok ? T('saved') : T('saveFailed')))
    }

    // ── reset and import: preview, apply in order, offer undo ──
    async function runChanges(changes) {
      let ok = 0
      for (const ch of changes) {
        const r = await applyValue(SC.get(ch.key), ch.to)
        if (r.ok) ok++
        if (r.presence && current) current.S.presence = r.presence
      }
      api.refresh()
      if (current) { current.reload('info'); current.reload('presence') }
      return ok
    }
    async function confirmSheet(o) {
      const N = root.JylliNetworkViews
      const { wrap, p } = N.openSheet({ el, T, esc }, V.sheet(ctx, o), o.title)
      wrap.classList.add('st-sheet-wrap')
      const go = wrap.querySelector('[data-go]')
      if (go) go.addEventListener('click', () => N.closeSheet(true))
      const first = wrap.querySelector('.nt-sheet-f button'); if (first) first.focus()
      return (await p) === true
    }
    async function applyWithUndo(changes, doneKey) {
      const ok = await runChanges(changes)
      const failed = changes.length - ok
      const back = M.invert(changes)
      toast(T(doneKey, { n: ok }), failed ? T('partialFail', { n: failed }) : '', failed ? 'warn' : 'ok', 12000,
        ok ? { action: { label: T('undo'), run: async () => { await runChanges(back); toast(T('undone'), '', 'info') } } } : undefined)
    }
    async function reset(scope) {
      const changes = M.resetPlan(effective(S.presence), scope)
      if (!changes.length) return
      const name = scope === 'all' ? T('allSettings') : T('sec_' + scope)
      if (await confirmSheet({ title: T('resetSheetT', { name }), sub: T('resetSheetS', { n: changes.length }), changes, go: T('resetGo', { n: changes.length }) })) await applyWithUndo(changes, 'resetDone')
    }
    async function importFile() {
      S.busy = 'import'; paintSection('privacy')
      const r = await ask(() => root.api.settings2Import())
      S.busy = null
      if (S.disposed) return
      paintSection('privacy')
      if (!r || !r.ok) { if (!r || r.reason !== 'cancelled') toast(T('importFailT'), T('importErr_' + ((r && r.reason) || 'unreadable')), 'err', 7000); return }
      const changes = r.changes || []
      if (await confirmSheet({ title: T('importT'), sub: T('importS', { file: r.file }) + (r.same ? ' · ' + T('importSame', { n: r.same }) : ''), changes, rejected: r.rejected, none: T('importNone'), go: T('importGo', { n: changes.length }) })) await applyWithUndo(changes, 'importDone')
    }
    async function copy(text) {
      try { await navigator.clipboard.writeText(text); toast(T('copied'), '', 'ok', 2200) } catch (e) { toast(T('copyFail'), '', 'err') }
    }

    // ── actions ──
    function goto(sec, flashKey) {
      const target = flashKey ? host.querySelector(flashKey === 'theme' ? '.st-themes' : `.st-row[data-key="${CSS.escape(flashKey)}"]`) : null
      const node = target || secEls[sec].s
      setActive(sec); spyMute = Date.now() + 700
      node.scrollIntoView({ behavior: document.documentElement.classList.contains('motion-reduced') ? 'auto' : 'smooth', block: target ? 'center' : 'start' })
      if (target) {
        target.classList.remove('flash'); void target.offsetWidth; target.classList.add('flash')
        const f = target.querySelector('[role="switch"], [role="radio"][aria-checked="true"], input, button')
        if (f) f.focus({ preventScroll: true })
      }
    }
    function setActive(id) {
      S.active = id
      rail.querySelectorAll('[data-sec-btn]').forEach(b => { if (b.dataset.secBtn === id) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current') })
      const on = rail.querySelector('[aria-current]')
      if (on && rail.scrollWidth > rail.clientWidth) rail.scrollLeft = on.offsetLeft - 16
    }
    function search(q) {
      S.q = q.slice(0, 60)
      if (searchIn.value !== S.q) searchIn.value = S.q
      paintAll()
    }
    async function review(id) {
      // Where each tweak lives: [legacy page, tab id]. Anything unlisted is a Windows tweak.
      const W = ['windows-opti', 'windows'], HW = t => ['hardware', t], NET = ['network', 'network'], CM = HW('cpumem'), GP = HW('gpu'), PW = HW('power')
      const where = { 'gpu-hwsch': GP, 'gpu-hags-off': GP, 'msi-mode': GP, 'disable-mpo': GP, 'vrr-borderless': GP, 'gpu-per-app-preference': GP, 'tdr-delay': GP, 'intel-power-plan': PW, 'amd-power-plan': PW, 'pcie-power': PW, 'trim-enable': PW, 'fast-startup-off': PW,
        'usb-suspend': W, 'sysmain': CM, 'power-throttling': CM, 'global-timer-resolution': CM, 'memory-compression': CM, 'spectre-meltdown': CM, 'cpu-parking': CM, 'cstates': CM, 'hvci-offload': CM, 'vbs-disable': CM,
        'hypervisor-off': CM, 'full-mitigation-wipe': CM, 'pagefile-auto': CM, 'x3d-balanced': CM, 'power-balanced-restore': CM, 'nic-interrupt-mod': NET, 'nic-flow-control': NET, 'nic-energy-efficient': NET, 'nic-offloads': NET, 'nic-rss-affinity': NET, 'nic-ndis-poll': NET }
      const [page, tab] = where[id] || W
      root.showPage(page, tab)
      setTimeout(() => {
        const live = (pg, t, obj) => page === pg && (!t || tab === t) && obj && obj.current()
        if (live('windows-opti', null, root.JylliWindowsPage)) return JylliWindowsPage.reveal(id)
        if (live('hardware', 'gpu', root.JylliGpuPage)) return JylliGpuPage.reveal(id)
        if (live('hardware', 'power', root.JylliPowerPage)) return JylliPowerPage.reveal(id)
        if (live('hardware', 'cpumem', root.JylliCpuMemPage)) return JylliCpuMemPage.reveal(id)
        if (live('network', null, root.JylliNetworkPage)) return JylliNetworkPage.reveal(id)
        const n = document.getElementById(`tcw-${id}`) || document.querySelector(`[data-tweak-id="${CSS.escape(id)}"]`)
        if (n) { n.scrollIntoView({ behavior: 'smooth', block: 'center' }); n.classList.add('highlight-pulse'); setTimeout(() => n.classList.remove('highlight-pulse'), 2000) }
      }, 300)
    }
    async function health() {
      S.health = 'busy'; paintSection('about')
      const r = await ask(() => root.api.runTweakHealth())
      S.health = r && Array.isArray(r.reverted) ? r : { failed: true }
      paintSection('about')
    }

    const ACT = {
      toggle: b => change(b.dataset.key, b.getAttribute('aria-checked') !== 'true'),
      seg: b => change(b.dataset.key, b.dataset.val),
      theme: b => { previewing = false; if (b.dataset.theme === (settings.theme || 'jylli')) { if (settings.accentColor) change('accentColor', null); return } change('theme', b.dataset.theme) },
      'reset-key': b => change(b.dataset.key, SC.get(b.dataset.key).def),
      'reset-section': b => reset(b.dataset.arg),
      goto: b => { if (S.q) search(''); goto(b.dataset.arg) },
      'clear-search': () => { search(''); searchIn.focus() },
      premium: () => root.JylliPremium && JylliPremium.open(),
      'repair-startup': async () => { flag('startAtLogin', 'saving'); const r = await applyValue(SC.get('startAtLogin'), true); await load('info'); saved('startAtLogin', r.ok) },
      'hud-config': () => root.api.openFpsHudSettings().catch(() => toast(T('saveFailed'), '', 'err')),
      pulse: () => root.showPage('pulse'),
      'tours-reset': () => root.JylliTour && JylliTour.reset(),
      welcome: () => root.startOnboarding(),
      'sensors-refresh': async () => { S.sensorsBusy = true; paintSection('sensors'); await load('sensors'); S.sensorsBusy = false; paintSection('sensors') },
      'presence-refresh': () => load('presence'),
      'presence-retry': async () => { const r = await ask(() => root.api.discordPresenceRetry()); if (r && r.state) { S.presence = r; paintSection('discord'); paintTiles() } },
      'account-refresh': () => load('account'),
      'copy-id': () => copy(String(S.account && S.account.discordUserId || '')),
      unlink: () => root.settingsUnlinkDiscord(),
      report: async () => {
        S.busy = 'report'; paintSection('privacy')
        const r = await ask(() => root.api.support2Build())
        S.busy = null; paintSection('privacy')
        const again = document.querySelector('[data-act="report"]'); if (again) again.focus({ preventScroll: true })   // the sheet gives focus back to it
        if (r && r.ok) root.JylliSupportSheet.open({ el, T, esc }, r)
        else toast(root.tG('support2', 'sheetT'), root.tG('support2', 'buildFail'), 'err')
      },
      export: async () => {
        S.busy = 'export'; paintSection('privacy')
        const r = await ask(() => root.api.settings2Export())
        S.busy = null; paintSection('privacy')
        if (r && r.ok) toast(T('exportOk', { n: r.count }), r.file, 'ok', 6000)
        else if (!r || r.reason !== 'cancelled') toast(T('exportFail'), (r && r.detail) || '', 'err', 7000)
      },
      import: importFile,
      'open-data': async () => { const r = await ask(() => root.api.settings2OpenData()); if (!r || !r.ok) toast(T('openFail'), (r && r.error) || '', 'err') },
      'usage-refresh': async () => { S.usageBusy = true; paintSection('privacy'); await load('usage'); S.usageBusy = false; paintSection('privacy') },
      'update-refresh': () => load('update'),
      'update-check': async () => {
        S.update = U0.reduce(S.update || U0.initial(), { type: 'check' }); paintSection('about'); paintTiles()
        await ask(() => root.api.checkUpdate())
        await load('update')
      },
      'update-download': () => { root.api.downloadUpdate().catch(() => {}).then(() => load('update')) },
      'update-install': () => root.api.installUpdate(),
      'whats-new': b => root.showWhatsNew(b.dataset.arg || undefined),
      health,
      reapply: async () => { S.busy = 'reapply'; paintSection('about'); await root.reapplyReverted((S.health && S.health.reverted) || []); S.busy = null; await health() },
      'info-refresh': () => load('info'),
      'copy-build': () => copy(P.buildDetails(S.info)),
      'relaunch-admin': () => root.api.relaunchAdmin(),
      discord: () => root.api.openExternal('https://discord.gg/jylligraffat'),
      'fp-review': b => review(b.dataset.arg),
      'fp-dismiss': () => { settings.fingerprintDismissedTs = Date.now(); root.api.saveSettings(settings); paintBanner() },
    }
    host.addEventListener('click', e => {
      const b = e.target.closest('[data-act]')
      if (!b || !host.contains(b) || b.disabled) return
      const fn = ACT[b.dataset.act]
      if (fn) { e.preventDefault(); lastFk = b.getAttribute('data-fk') || lastFk; fn(b) }
    })

    // Radio groups: arrows move the choice.
    host.addEventListener('keydown', e => {
      const r = e.target.closest('[role="radio"]')
      if (!r || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
      const all = [...r.parentElement.querySelectorAll('[role="radio"]:not([disabled])')]
      const i = all.indexOf(r)
      const next = e.key === 'Home' ? all[0] : e.key === 'End' ? all[all.length - 1] : all[(i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + all.length) % all.length]
      if (!next || next === r) return
      e.preventDefault(); next.focus(); next.click()
    })

    // Themes preview while pointed at or focused; the saved theme comes back on leave.
    const restoreTheme = () => { if (!previewing) return; previewing = false; root.applyTheme(settings.theme || 'jylli', { animate: false }); if (settings.accentColor) root.applyAccentColor(settings.accentColor) }
    const preview = e => { const b = e.target.closest('.st-theme'); if (!b) return; previewing = true; root.applyTheme(b.dataset.theme, { animate: false }) }
    const leave = e => { const b = e.target.closest('.st-theme'); if (b && !b.contains(e.relatedTarget) && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.st-theme'))) restoreTheme() }
    host.addEventListener('pointerover', preview); host.addEventListener('focusin', preview)
    host.addEventListener('pointerout', leave); host.addEventListener('focusout', leave)

    // The colour dialog stays open while it is used: only the swatch and the hex follow, the row repaints when the colour is chosen.
    host.addEventListener('input', e => {
      if (e.target === searchIn) return search(searchIn.value)
      if (e.target.id !== 'accent-color-picker') return
      const hex = e.target.value
      root.applyAccentColor(hex)
      const row = e.target.closest('.st-row')
      paintSwatches(hex)
      row.querySelector('[data-hex]').textContent = hex.toUpperCase()
    })
    host.addEventListener('change', e => { if (e.target.id === 'accent-color-picker') change('accentColor', e.target.value.toLowerCase()) })
    form.addEventListener('submit', e => {
      e.preventDefault()
      const m = Q.match(searchItems(), S.q)
      if (m && m.length) { const id = m[0].id; const it = searchItems().find(i => i.id === id); goto(it.section, id.startsWith('block:') ? null : id) }
    })
    const onKey = e => {
      if (!host.isConnected || document.querySelector('.nt-sheet-wrap')) return
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '')
      if ((e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f')) { e.preventDefault(); searchIn.focus(); searchIn.select() }
      else if (e.key === 'Escape' && document.activeElement === searchIn && S.q) { e.preventDefault(); search('') }
    }
    document.addEventListener('keydown', onKey)
    unsubs.push(() => document.removeEventListener('keydown', onKey))

    // ── live data ──
    const sub = (name, cb) => { try { const off = root.api[name] && root.api[name](cb); if (typeof off === 'function') unsubs.push(off) } catch (e) { /* optional */ } }
    sub('onDiscordPresenceStatus', st => { if (S.disposed || !st) return; S.presence = st; if (!S.save['discordRpcEnabled']) paintSection('discord'); paintTiles() })
    sub('onSettings2Update', u => { if (S.disposed || !u) return; S.update = u; paintSection('about'); paintTiles() })
    sub('onSettingsPatch', () => setTimeout(() => api.refresh(), 0))
    timers.push(setInterval(() => { if (!host.isConnected) return destroy(); tickPresence() }, 1000))
    timers.push(setInterval(() => { if (S.update && S.update.lastCheckAt) paintSection('about') }, 60000))

    // The rail marks the section in view: the last one whose heading has passed the upper third.
    function spy() {
      spyFrame = 0
      if (S.disposed || Date.now() < spyMute) return
      const shown = SC.SECTIONS.filter(id => !secEls[id].s.hidden)
      if (!shown.length) return
      const line = scroller.getBoundingClientRect().top + Math.min(180, scroller.clientHeight * 0.3)
      let on = shown[0]
      for (const id of shown) if (secEls[id].s.getBoundingClientRect().top <= line) on = id
      if (scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) on = shown[shown.length - 1]
      if (on !== S.active) setActive(on)
    }

    function destroy() {
      if (S.disposed) return
      restoreTheme()
      S.disposed = true
      timers.forEach(clearInterval); Object.values(saveTimers).forEach(clearTimeout)
      unsubs.forEach(f => { try { f() } catch (e) { /* already gone */ } })
      cancelAnimationFrame(spyFrame)
      host.remove()
      if (current && current.S === S) current = null
    }
    function reveal(key) {
      const e = SC.get(key)
      if (!e) return
      if (S.q) search('')
      requestAnimationFrame(() => goto(e.section, key))
    }
    current = { S, destroy, reveal, refresh: () => { S.premium = !!settings.isPremium; paintAll() }, saved, reload: load, host, scroll: () => scrollTop, focused: () => lastFk }

    paintAll()
    const restored = carry
    carry = null
    if (restored) {
      scroller.scrollTo({ top: restored.scroll, behavior: 'instant' }); scrollTop = restored.scroll
      const n = restored.focus && host.querySelector(`[data-fk="${CSS.escape(restored.focus)}"]`)
      if (n) n.focus({ preventScroll: true })
      for (const key of Object.keys(S.save)) { if (S.save[key].state === 'saving') delete S.save[key]; else flag(key, S.save[key].state, S.save[key].msg) }
      paintAll()
    }
    Object.keys(loaders).forEach(load)
    if (pendingReveal) { const k = pendingReveal; pendingReveal = null; setTimeout(() => { if (!S.disposed) reveal(k) }, 120) }
  }

  api.mount = c => {
    // A rebuild of the tab that is already open (language, interface style) keeps the search, the section and what was already loaded.
    if (current && current.host.isConnected === false) { const S = current.S; carry = { keep: { q: S.q, active: S.active, save: Object.assign({}, S.save), info: S.info, usage: S.usage, sensors: S.sensors, account: S.account, avatar: S.avatar, presence: S.presence, update: S.update, health: S.health }, scroll: current.scroll(), focus: current.focused() } }
    mount(c)
  }
  api.destroy = () => { if (current) current.destroy() }
  api.refresh = () => { if (current) current.refresh() }
  api.reveal = key => { if (current && current.host.isConnected) current.reveal(key); else pendingReveal = key }
})(typeof window !== 'undefined' ? window : globalThis)
