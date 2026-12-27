'use strict'
// The Compete page as a whole: the session itself (js/compete/page.js), the recorded sessions, the automatic rules with the in-game
// overlay settings, and the PC check. Live frames, stutter causes and vitals come from lib/pulse (the measuring engine, IPC pulse2-*);
// their markup is js/pulse/ui.js.
;(function (root) {
  const UI = () => root.JylliPulseUI
  const T = (k, v) => tG('pulse2', k, v)
  const VIEWS = ['play', 'sessions', 'rules', 'check']
  let active = null, pending = null

  function mount(c) {
    if (active) active.destroy()
    const S = { view: 'play', live: null, sessions: null, deb: null, prefs: null, pf: null, ga: null, debRiver: null, dead: false, offs: [], limKey: '' }
    const el = document.createElement('div')
    el.className = 'jk pu'
    el.innerHTML = `<div class="pu-bar" id="cp-bar"></div>
      <div class="pu-view" data-view="play"><div data-slot="compete"></div><div data-slot="pc" hidden><section class="pu-card"><div id="cp-hits"></div></section><div id="cp-vitals"></div></div></div>
      <div class="pu-view" data-view="sessions" hidden></div><div class="pu-view" data-view="rules" hidden></div><div class="pu-view" data-view="check" hidden></div>`
    c.innerHTML = ''; c.appendChild(el)
    const q = s => el.querySelector(s)
    const views = {}; for (const v of VIEWS) views[v] = q(`[data-view="${v}"]`)
    const esc = s => UI().esc(s)
    const panel = root.JylliCompetePage.mount(q('[data-slot="compete"]'))
    const ask = p => p.catch(() => null)

    // While a game renders: what stutters and why, and how hot and busy the PC is
    function paintLive() {
      const L = S.live, pc = q('[data-slot="pc"]')
      pc.hidden = !(L && L.fresh)
      if (pc.hidden) return
      UI().paintVitals(q('#cp-vitals'), L.vitals, T)
      const key = JSON.stringify([L.limiter.id, L.limiter.evidence, UI().hitLog(L, 5)])
      if (key !== S.limKey) { S.limKey = key; q('#cp-hits').innerHTML = UI().limiterHtml(L.limiter, T) + UI().hitLogHtml(L, T) }
    }

    async function loadSessions() {
      const r = await ask(api.pulse2Sessions()); if (S.dead) return
      S.sessions = r && r.ok ? r.sessions : []
      paintSessions()
    }
    function paintSessions() {
      if (S.debRiver) { S.debRiver.destroy(); S.debRiver = null }
      const v = views.sessions
      if (!S.deb) { v.innerHTML = S.sessions == null ? JylliTab.skeleton('rows', 4) : UI().sessionsHtml(S.sessions, T); return }
      v.innerHTML = `<div class="pu-bar"><button type="button" class="pu-ghost" data-act="back">${JylliIcons.svg('arrow-left')}<span>${esc(T('back'))}</span></button><div class="pu-eyebrow"><span>${esc((S.deb.session.game && S.deb.session.game.name) || '')}</span></div></div>` + UI().debriefHtml(S.deb.debrief, T)
      const host = v.querySelector('[data-river="session"]')
      S.debRiver = JylliPulseRiverView.mount(host, { mode: 'session', label: (col, i, n) => T('tipSession', { at: UI().clock(i / Math.max(1, n - 1) * S.deb.debrief.durationSec), fps: col.med > 0 ? UI().n0(1000 / col.med) : '–', worst: UI().n1(col.hi) }) })
      S.debRiver.update(JylliPulseRiverView.fromDebrief(S.deb.debrief))
    }
    function openSession(id) {
      show('sessions')
      ask(api.pulse2Session(id)).then(r => { if (S.dead || !r || !r.ok) return; S.deb = r; paintSessions() })
    }

    function buildRules() {
      views.rules.innerHTML = '<div data-slot="ga"></div><section class="pu-card" id="cp-prefs"></section>'
      S.ga = root.JylliGameAuto.mount(views.rules.querySelector('[data-slot="ga"]'), { where: 'compete' })
      ask(api.pulse2Prefs()).then(r => { if (!S.dead && r && r.ok) { S.prefs = r.prefs; paintPrefs() } })
    }
    const save = patch => ask(api.pulse2SetPrefs(patch)).then(r => { if (!S.dead && r && r.ok) S.prefs = r.prefs; paintPrefs() })
    const opacity = root.JylliControls.saver({ send: v => api.pulse2SetPrefs({ hud: { opacity: v / 100 } }), done: r => { S.prefs = r.prefs }, fail: () => paintPrefs() })
    function paintPrefs() {
      const p = S.prefs, host = el.querySelector('#cp-prefs'); if (!p || !host) return
      const seg = (name, vals, cur, label) => `<div class="pu-seg" role="group" aria-label="${esc(label)}">${vals.map(v => `<button type="button" data-act="pref" data-name="${name}" data-val="${v}" aria-pressed="${v === cur}">${esc(T(name + '_' + v))}</button>`).join('')}</div>`
      const row = (title, body, why) => `<div class="pu-rule-row"><div class="pu-rule-main"><h4>${esc(title)}</h4>${why ? `<p class="pu-muted">${esc(why)}</p>` : ''}</div>${body}</div>`
      host.innerHTML = `<h3 class="pu-h">${esc(T('hudTitle'))}</h3><p class="pu-muted">${esc(T('hudWhy'))}</p><div class="pu-rules">
        ${row(T('hudLayout'), seg('layout', ['minimal', 'standard', 'full'], p.hud.layout, T('hudLayout')))}
        ${row(T('hudCorner'), seg('corner', ['tl', 'tr', 'bl', 'br'], p.hud.corner, T('hudCorner')))}
        ${row(T('hudOpacity'), root.JylliControls.range({ min: 30, max: 100, step: 5, value: Math.round(p.hud.opacity * 100), def: 90, unit: '%', label: T('hudOpacity'), attrs: { 'data-act': 'opacity' } }))}
        ${row(T('hotkeys'), `<div class="pu-keys"><label>${esc(T('keyHud'))}<input class="pu-in" data-act="key" data-name="hud" value="${esc(p.keys.hud)}" spellcheck="false"></label><label>${esc(T('keyMark'))}<input class="pu-in" data-act="key" data-name="mark" value="${esc(p.keys.mark)}" spellcheck="false"></label></div>`, T('hotkeysWhy'))}
        </div><div class="pu-bar"><button type="button" class="pu-sec" data-act="hud">${JylliIcons.svg('window-restore')}<span>${esc(T('hudToggle'))}</span></button></div>`
    }

    async function runCheck() {
      views.check.innerHTML = `<div class="pu-bar"><div class="pu-muted">${esc(T('pfRunning'))}</div></div>` + JylliTab.skeleton('rows', 5)
      const r = await ask(api.pulse2Preflight()); if (S.dead) return
      S.pf = r && r.ok ? r : null
      views.check.innerHTML = `<div class="pu-bar"><div><h3 class="pu-h">${esc(T('pfTitle'))}</h3><p class="pu-muted">${esc(T('pfLead'))}</p></div><button type="button" class="pu-sec" data-act="pf-run">${JylliIcons.svg('rotate')}<span>${esc(T('pfRun'))}</span></button></div>` + (S.pf ? UI().preflightHtml(S.pf, T) : `<p class="pu-muted">${esc(T('pfFailed'))}</p>`)
    }

    const bar = JylliTab.seg([{ id: 'play', label: T('seg_play'), icon: 'trophy' }, { id: 'sessions', label: T('seg_sessions'), icon: 'clock-rotate-left' }, { id: 'rules', label: T('seg_rules'), icon: 'sliders' }, { id: 'check', label: T('seg_preflight'), icon: 'list-check' }], 'play', show)
    q('#cp-bar').appendChild(bar.el)
    function show(id) {
      if (!VIEWS.includes(id)) return
      if ((id === 'sessions' || id === 'check') && !settings.isPremium) { bar.set(S.view); root.JylliSign.show('compete'); return }
      S.view = id; bar.set(id)
      for (const v of VIEWS) views[v].hidden = v !== id
      if (id === 'sessions') { if (S.sessions == null) loadSessions(); else paintSessions() }
      if (id === 'rules' && !S.ga) buildRules()
      if (id === 'check' && !S.pf) runCheck()
    }

    el.addEventListener('click', e => {
      const b = e.target.closest('[data-act]'); if (!b || b.tagName === 'INPUT') return
      const act = b.dataset.act
      if (act === 'hud') api.pulse2Hud()
      else if (act === 'mark') api.pulse2Mark('')
      else if (act === 'pf-run') runCheck()
      else if (act === 'open-session') openSession(b.dataset.id)
      else if (act === 'back') { S.deb = null; paintSessions() }
      else if (act === 'pref') save(b.dataset.name === 'layout' ? { hud: { layout: b.dataset.val } } : { hud: { corner: b.dataset.val } })
      else if (act === 'fix' || act === 'suggest') {
        // the PC check points at a rule or at starting a session
        show(b.dataset.kind === 'rule' || b.dataset.target === 'thermal' ? 'rules' : 'play')
      }
    })
    el.addEventListener('change', e => {
      const t = e.target, act = t.dataset && t.dataset.act
      if (act === 'key') save({ keys: { [t.dataset.name]: t.value.trim() } })
      else if (act === 'opacity') opacity.push(Number(t.value), true)
    })
    el.addEventListener('input', e => { if (e.target.dataset && e.target.dataset.act === 'opacity') opacity.push(Number(e.target.value), false) })

    S.offs.push(api.onPulse2Live(l => { S.live = l; paintLive() }))
    S.offs.push(api.onPulse2Event(m => {
      if (S.dead || !m || m.type !== 'game-end') return
      S.sessions = null
      if (S.view === 'sessions' && !S.deb) loadSessions()
      if (m.debrief) toast(T('sessionSaved'), T('sessionSavedWhy', { game: (m.game && m.game.name) || '' }), 'ok', 6000, { action: { label: T('openDebrief'), run: () => openSession(m.debrief.id) } })
    }))
    ask(api.pulse2Subscribe()).then(r => { if (!S.dead && r && r.ok) { S.live = r.live; paintLive() } })

    const hub = {
      show, openSession,
      destroy() {
        if (S.dead) return
        S.dead = true
        if (S.ga) { try { S.ga.destroy() } catch { /* gone */ } }
        for (const u of S.offs) { try { u() } catch { /* gone */ } }
        try { api.pulse2Unsubscribe() } catch { /* gone */ }
        if (S.debRiver) S.debRiver.destroy()
        panel.destroy()
        if (active === hub) active = null
      },
    }
    active = hub
    if (pending) { const p = pending; pending = null; show(p) }
    return hub
  }

  /** Opens the page at one of its sections ('sessions', 'rules', 'check'). */
  function open(view) {
    pending = view
    showPage(root.JylliMode && root.JylliMode.isSimple(settings) ? 'sm-compete' : 'compete')
    if (pending && active) { const p = pending; pending = null; active.show(p) }
  }

  root.JylliCompeteHub = { mount, open }
})(window)
