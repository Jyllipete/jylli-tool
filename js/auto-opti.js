'use strict'
// Auto-Optimize. A full-window flow (scan -> verdict -> boost -> result with a before/after test, plus "welcome back" after the
// restart) built on the engine in lib/auto-opti. The renderer never names a tweak: it sends finding ids and choices, main rebuilds the plan from its own
// cached scan. Every number on screen is a detected or measured value.
// Pure helpers are exported for node tests (test/auto-opti-ui.test.js); the DOM part is guarded by `typeof document`.
;(function (root) {
  const PROBE_ORDER = ['hw', 'cpu2', 'display', 'power', 'gpu', 'gpu2', 'storage', 'storage2', 'windows', 'sys2', 'startup', 'security', 'net', 'net2']
  const MODULE_ORDER = ['display', 'power', 'gpu', 'input', 'windows', 'network', 'startup', 'storage', 'games', 'fivem', 'cleanup']
  const TRAIL = ['scan', 'verdict', 'run', 'result']
  const IMPACT_RANK = { high: 3, medium: 2, low: 1 }

  // ── pure ──
  function groupFindings(list) {
    const l = list || []
    return { weFix: l.filter(f => f.kind === 'fix' && f.evidence !== 'tidy'), tidy: l.filter(f => f.kind === 'fix' && f.evidence === 'tidy'), needsYou: l.filter(f => f.kind === 'manual'), info: l.filter(f => f.kind === 'info') }
  }

  /** Counts for the diagnosis headline. "holding back" = things we can fix or that need the user, never info cards. */
  function headline(list) {
    const g = groupFindings(list)
    const real = [...g.weFix, ...g.needsYou.filter(f => f.evidence !== 'tidy')]
    const by = k => real.filter(f => f.impact === k).length
    return { n: real.length, high: by('high'), medium: by('medium'), low: by('low'), fix: g.weFix.length, manual: g.needsYou.length, healthy: real.filter(f => f.impact !== 'low').length === 0 }
  }

  /** Which fix findings start ticked: the engine's defaultOn. */
  function initialOn(list) { return new Map((list || []).filter(f => f.kind === 'fix').map(f => [f.id, !!f.defaultOn])) }

  /** The user's ticks as the include/exclude lists main understands (only the differences from the defaults travel). */
  function selection(list, on) {
    const include = [], exclude = []
    for (const f of list || []) {
      if (f.kind !== 'fix') continue
      const want = on.get(f.id)
      if (want && !f.defaultOn) include.push(f.id)
      if (!want && f.defaultOn) exclude.push(f.id)
    }
    return { include, exclude }
  }

  /** Plan-scene rows: fix findings grouped by module, in module order, with their tick state. */
  function moduleViews(list, on) {
    const by = new Map()
    for (const f of (list || []).filter(x => x.kind === 'fix' && !(x.risk >= 3))) {   // expert rows live in their own section
      if (!by.has(f.module)) by.set(f.module, [])
      by.get(f.module).push({ ...f, on: !!on.get(f.id) })
    }
    return MODULE_ORDER.filter(m => by.has(m)).map(m => {
      const items = by.get(m)
      return { id: m, items, onCount: items.filter(i => i.on).length, total: items.length, on: items.some(i => i.on) }
    })
  }

  /** Tier 3 rows: shown apart, never ticked by a module switch, each needs the typed word. */
  function expertViews(list) { return (list || []).filter(f => f.kind === 'fix' && f.risk >= 3) }

  /** The one thing to say first: the biggest real problem (measured before assumed), and how many others there are. */
  function verdict(list) {
    const g = groupFindings(list)
    const real = [...g.weFix, ...g.needsYou.filter(f => f.evidence !== 'tidy')]
      .sort((a, b) => (IMPACT_RANK[b.impact] - IMPACT_RANK[a.impact]) || ((b.evidence === 'measured') - (a.evidence === 'measured')))
    const top = real[0] && IMPACT_RANK[real[0].impact] >= 2 ? real[0] : null
    return { top, more: top ? real.length - 1 : real.length }
  }

  function newRun(plan) {
    const steps = new Map(), order = []
    for (const s of (plan && plan.steps) || []) { steps.set(s.stepId, { stepId: s.stepId, module: s.module, findingId: s.findingId, status: 'pending', changes: [], error: null }); order.push(s.stepId) }
    const modules = new Map(((plan && plan.modules) || []).map(m => [m.id, { id: m.id, state: 'planned', total: m.steps, done: 0 }]))
    return { phase: 'measure', steps, order, modules, counters: { settingsChanged: 0, startupRemoved: 0, tasksDisabled: 0, bytesReclaimed: 0 }, confirm: null, current: null, shield: null, finished: null }
  }

  /** Folds one auto-opti-event into the run state. Mutates and returns it. */
  function applyEvent(run, ev) {
    if (!run || !ev) return run
    switch (ev.phase) {
      case 'measure': run.phase = 'measure'; break
      case 'restore-point': run.phase = ev.state === 'done' ? 'steps' : 'restore-point'; break
      case 'module-start': { const m = run.modules.get(ev.module); if (m) m.state = 'running'; run.phase = 'steps'; break }
      case 'module-done': { const m = run.modules.get(ev.module); if (m) m.state = 'done'; break }
      case 'step-start': { const s = run.steps.get(ev.stepId); if (s) s.status = 'running'; run.current = ev.stepId; break }
      case 'step-done': {
        const s = run.steps.get(ev.stepId)
        if (s) { s.status = ev.status || 'ok'; s.changes = ev.changes || []; s.error = ev.error || null }
        const m = run.modules.get(ev.module); if (m) m.done++
        if (ev.counters) run.counters = { ...run.counters, ...ev.counters }
        if (run.current === ev.stepId) run.current = null
        break
      }
      case 'counter': if (ev.counters) run.counters = { ...run.counters, ...ev.counters }; break
      case 'confirm-request': run.confirm = { stepId: ev.stepId, device: ev.device, from: ev.from, to: ev.to, deadline: ev.deadline }; break
      case 'shield-verified': run.shield = { ok: ev.ok, checked: ev.checked, changed: ev.changed || [] }; break
      case 'done': run.phase = 'done'; run.finished = { ok: ev.ok, aborted: !!ev.aborted, reason: ev.reason || null, rebootRequired: !!ev.rebootRequired, stopped: !!ev.stopped }; run.confirm = null; break
    }
    if (ev.phase === 'step-done' && run.confirm && run.confirm.stepId === ev.stepId) run.confirm = null
    return run
  }

  /** 0..1 progress for the reactor core: finished steps over all steps. */
  function progress(run) {
    if (!run || !run.order.length) return 0
    let done = 0
    for (const id of run.order) { const s = run.steps.get(id); if (s && s.status !== 'pending' && s.status !== 'running') done++ }
    return done / run.order.length
  }

  function fmtBytes(b) {
    const n = Number(b)
    if (!Number.isFinite(n) || n <= 0) return '0 MB'
    if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(n >= 10 * 1024 ** 3 ? 0 : 1) + ' GB'
    return Math.max(1, Math.round(n / 1024 ** 2)) + ' MB'
  }
  function fmtDuration(sec) {
    const s = Math.max(0, Math.round(sec))
    return s >= 60 ? `${Math.floor(s / 60)} min ${s % 60 ? (s % 60) + ' s' : ''}`.trim() : `${s} s`
  }
  /** Close is allowed everywhere except while changes are being applied. */
  const canClose = (scene, run) => !(scene === 'run' && run && run.phase !== 'done')
  const trailState = (scene, i) => { const cur = TRAIL.indexOf(scene === 'welcome' ? 'result' : scene === 'proof' ? 'run' : scene); return i < cur ? 'done' : i === cur ? 'active' : 'todo' }
  /** How many settings Undo refused to overwrite because they were changed again since. */
  const conflictCount = res => ((res && res.results) || []).reduce((n, r) => n + ((r.conflicts && r.conflicts.length) || 0), 0)
  /** Failure copy key for a scan/run refusal. */
  const reasonKey = r => ({ 'game-running': 'rGame', 'run-active': 'rBusy', 'scan-active': 'rBusy', 'not-admin': 'rAdmin', 'scan-expired': 'rExpired', 'already-running': 'rBusy', 'empty-plan': 'rEmpty', 'scan-failed': 'rScan', 'restore-point-failed': 'rRestore', 'not_admin': 'rAdmin', 'rRestore': 'rRestore' }[r] || 'rGeneric')

  const pure = { PROBE_ORDER, MODULE_ORDER, TRAIL, IMPACT_RANK, groupFindings, headline, verdict, initialOn, selection, moduleViews, expertViews, newRun, applyEvent, progress, fmtBytes, fmtDuration, canClose, trailState, reasonKey, conflictCount }
  if (typeof module !== 'undefined' && module.exports) module.exports = pure
  if (typeof document === 'undefined') return

  // ── DOM ──
  const g = (k, v) => root.tG('autoOpti', k, v)
  const esc = s => root.escHtml(String(s == null ? '' : s))
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const scale = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--motion-scale')) || 1
  const play = n => { try { root.JylliSound && root.JylliSound.play(n) } catch {} }
  const $ = s => document.querySelector(s)
  const rootEl = () => document.getElementById('auto-opti')
  const gx = (k, fb, v) => { const t = g(k, v); return t === k ? fb : t }

  let A = null   // the open session
  const state = { active: false }

  function fresh() {
    return { scene: 'scan', scanId: null, intensity: 'safe', expertOk: new Set(), maxExtra: 0, profile: null, findings: [], plan: null, useCase: null, on: new Map(), startupOn: null, modsOff: {}, expanded: new Set(), customize: false, prove: true, bench: null, tuner: null, signal: null,
      run: null, result: null, verify: null, probes: {}, reactor: null, unsub: [], busy: false, token: 0, undoBusy: false }
  }

  const value = (v, unit) => {
    if (!v || v.v == null) return '–'
    if (v.fmt === 'onoff') return g(v.v === 'on' ? 'on' : 'off')
    if (unit === 'bytes') return fmtBytes(v.v)
    return unit && unit !== 'bytes' ? `${esc(v.v)} ${esc(unit)}` : esc(v.v)
  }
  const pv = (v, unit) => (v == null ? '–' : unit === 'bytes' ? fmtBytes(v) : unit ? `${esc(v)} ${esc(unit)}` : esc(v))

  // ── shell ──
  function build() {
    const el = rootEl()
    el.innerHTML =
      `<div class="ao-bg" aria-hidden="true"></div>
       <header class="ao-head">
         <div class="ao-brand"><span class="ao-brand-mark"><span class="j-brandmark" aria-hidden="true"></span></span><span id="ao-title">${esc(g('brand'))}</span></div>
         <ol class="ao-trail" aria-label="${esc(g('trailLabel'))}">${TRAIL.map((s, i) => `<li data-s="${s}" data-state="todo">${esc(g('trail_' + s))}</li>`).join('')}</ol>
         <button type="button" class="j-btn j-btn-ghost ao-x" id="ao-close">${JylliIcons.svg('xmark')} ${esc(g('close'))}</button>
       </header>
       <div class="ao-body">
         <section class="ao-left"><div id="ao-reactor"></div><div class="ao-live" id="ao-live" aria-live="polite"></div></section>
         <section class="ao-right" id="ao-right" tabindex="-1"></section>
       </div>`
    $('#ao-close').addEventListener('click', () => close())
    A.reactor = root.JylliReactor.mount($('#ao-reactor'), { modules: MODULE_ORDER, probes: PROBE_ORDER })
  }

  const live = (t, s) => { const el = $('#ao-live'); if (el) el.innerHTML = `<div class="ao-live-t">${esc(t || '')}</div>${s ? `<div class="ao-live-s">${esc(s)}</div>` : ''}` }
  const right = html => { const r = $('#ao-right'); if (!r) return null; r.innerHTML = html; r.scrollTop = 0; return r }
  function setScene(scene) {
    A.scene = scene
    const el = rootEl(); el.dataset.scene = scene
    el.querySelectorAll('.ao-trail li').forEach((li, i) => { li.dataset.state = trailState(scene, i) })
    const x = $('#ao-close'); if (x) x.style.visibility = canClose(scene, A.run) ? '' : 'hidden'
  }

  // ── lifecycle ──
  async function open(opts) {
    if (state.active) return
    if (root.sysInfo && root.sysInfo.isAdmin === false) { root.toast(root.tUI('tkAdminReq'), root.tUI('tkAdminReqMsg'), 'err'); return }
    state.active = true
    A = fresh()
    A.useCase = (opts && opts.useCase) || null
    const el = rootEl()
    el.style.display = 'flex'
    build()
    void el.offsetWidth
    el.classList.add('open')
    A.keydown = e => onKey(e)
    document.addEventListener('keydown', A.keydown, true)
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'ao-title')
    A.prevFocus = document.activeElement
    $('#ao-right').focus()
    await startScan(false)
  }

  function close(force) {
    if (!state.active) return
    if (!force && !canClose(A.scene, A.run)) return
    A.token++
    if (A.signal) A.signal.stopped = true
    for (const u of A.unsub) { try { u() } catch {} }
    document.removeEventListener('keydown', A.keydown, true)
    const el = rootEl()
    el.classList.remove('open')
    const prev = A.prevFocus
    setTimeout(() => { el.style.display = 'none'; el.innerHTML = ''; try { prev && prev.focus && prev.focus() } catch {} }, 260 * scale())
    try { A.reactor && A.reactor.destroy() } catch {}
    state.active = false; A = null
    
  }

  function onKey(e) {
    if (e.key === 'Escape') { if (A.run && A.run.confirm) return; e.preventDefault(); close(); return }
    if (e.key !== 'Tab') return
    const f = [...rootEl().querySelectorAll('button:not([disabled]), input:not([disabled]), [tabindex="0"], a[href]')].filter(n => n.offsetParent !== null)
    if (!f.length) return
    const first = f[0], last = f[f.length - 1]
    if (e.shiftKey && (document.activeElement === first || !rootEl().contains(document.activeElement))) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }

  // ── scene 1: scan ──
  function probeRow(id, st) {
    const s = st || { state: 'idle' }
    const chips = (s.chips || []).filter(c => c.valueText || c.subText).map(c =>
      `<span class="ao-chip" data-status="${esc(c.status)}"><span>${esc(c.valueText)}</span>${c.subText ? `<small>${esc(c.subText)}</small>` : ''}</span>`).join('')
    return `<div class="ao-probe" data-probe="${id}" data-state="${s.state}">
      <span class="ao-pi"></span><div class="ao-probe-t">${esc(g('probe_' + id))}</div>
      <span class="ao-probe-ms">${s.state === 'done' || s.state === 'fail' ? esc(s.ms) + ' ms' : s.state === 'start' ? '…' : ''}</span>
      ${chips ? `<div class="ao-chips">${chips}</div>` : s.state === 'fail' ? `<div class="ao-chips ao-muted">${esc(g('probeFail'))}</div>` : ''}</div>`
  }

  async function startScan(force) {
    const token = ++A.token
    setScene('scan'); A.probes = {}; A.reactor.phase('scan'); A.reactor.scanning(true); A.reactor.allModules('idle'); A.reactor.level(.15)
    A.reactor.center('0/' + PROBE_ORDER.length, g('probesLabel'))
    live(g('scanLive'), g('scanLiveSub'))
    right(`<div class="ao-scene ao-enter"><div><div class="ao-eyebrow">${esc(g('trail_scan'))}</div><h1 class="ao-title">${esc(g('scanTitle'))}</h1></div>
      <p class="ao-lead">${esc(g('scanLead'))}</p><div class="ao-probes" id="ao-probes">${PROBE_ORDER.map(id => probeRow(id)).join('')}</div></div>`)
    const off = root.api.onAoScanProgress(ev => {
      if (!A || token !== A.token || !ev || !PROBE_ORDER.includes(ev.probe)) return
      A.probes[ev.probe] = { state: ev.state, ms: ev.ms, chips: ev.chips }
      const row = $(`.ao-probe[data-probe="${ev.probe}"]`)
      if (row) row.outerHTML = probeRow(ev.probe, A.probes[ev.probe])
      A.reactor.probe(ev.probe, ev.state)
      const done = Object.values(A.probes).filter(p => p.state === 'done' || p.state === 'fail').length
      A.reactor.center(`${done}/${PROBE_ORDER.length}`, g('probesLabel')); A.reactor.level(.15 + .6 * done / PROBE_ORDER.length)
      if (ev.state === 'done') A.reactor.pulse()
    })
    A.unsub.push(off)
    const r = await root.api.aoScan({ force: !!force, useCase: A.useCase || undefined, intensity: wantedIntensity() }).catch(e => ({ ok: false, reason: 'scan-failed', error: String(e) }))
    try { off() } catch {}
    if (!A || token !== A.token) return
    A.reactor.scanning(false)
    if (!r || !r.ok) return showError(r && r.reason, () => startScan(true))
    A.scanId = r.scanId; A.profile = r.profile; A.findings = r.findings; A.useCase = r.useCase; A.intensity = r.intensity || 'safe'; A.maxExtra = r.maxExtra || 0
    for (const p of PROBE_ORDER) if (!A.probes[p]) A.reactor.probe(p, (r.profile.probes[p] || {}).ok ? 'done' : 'fail')
    A.on = initialOn(A.findings)
    const [bench, tuner] = await Promise.all([root.api.aoBenchGet().catch(() => null), root.api.aoTunerStatus().catch(() => null)])
    if (!A || token !== A.token) return
    A.bench = bench; A.tuner = tuner
    // the card follows a game that is running while this screen is open
    if (root.api.onAoTuner) A.unsub.push(root.api.onAoTuner(st => { if (!A || !A.tuner || !st) return; A.tuner = { ...A.tuner, running: st.running, games: st.games }; repaintTuner(rootEl(), true) }))
    await sleep(500 * scale())
    if (A && token === A.token) showVerdict()
  }

  function showError(reason, retry) {
    A.reactor.phase('idle'); A.reactor.center('!', ''); A.reactor.level(.1)
    live(g('errTitle'), '')
    const r = right(`<div class="ao-scene ao-enter"><h1 class="ao-title">${esc(g('errTitle'))}</h1><p class="ao-lead">${esc(g(reasonKey(reason)))}</p>
      <div class="ao-actions"><button class="j-btn j-btn-ghost" id="ao-e-close">${esc(g('close'))}</button>${retry ? `<button class="j-btn j-btn-primary" id="ao-e-retry">${esc(g('retry'))}</button>` : ''}</div></div>`)
    r.querySelector('#ao-e-close').onclick = () => close(true)
    const b = r.querySelector('#ao-e-retry'); if (b) b.onclick = retry
  }

  // ── scene 2: diagnosis ──
  const impactBadge = f => `<span class="ao-badge" data-k="${f.impact}">${esc(g('impact_' + f.impact))}</span>${riskLabel(f)}`
  function baStrip(f) {
    if (!f.before || !f.expectedAfter) return ''
    return `<div class="ao-ba"><span class="from">${pv(f.before.v, f.before.unit)}</span><span class="arrow">→</span><span class="to">${pv(f.expectedAfter.v, f.expectedAfter.unit)}</span></div>`
  }
  function findCard(f) {
    const v = { ...(f.vars || {}) }
    if (v.gb != null) v.gb = String(v.gb)
    const conf = f.confidence === 'likely' ? `<span class="ao-badge" data-k="warn">${esc(g('likely'))}</span>` : ''
    return `<article class="ao-find" data-impact="${f.impact}"><div class="ao-find-t">${esc(g(f.titleKey, v))}</div><div>${f.kind === 'info' ? '' : `<span class="ao-badge" data-k="ev-${f.evidence}">${esc(g('ev_' + f.evidence))}</span> `}${conf} ${f.kind === 'info' || f.evidence === 'tidy' ? '' : impactBadge(f)}</div>
      <div class="ao-find-w">${esc(g(f.whyKey, v))}</div>${baStrip(f)}
      ${f.link ? `<button type="button" class="j-btn j-btn-ghost j-btn-sm ao-find-link" data-link="${esc(f.link)}">${JylliIcons.svg('arrow-up-right-from-square')} ${esc(g('openLink'))}</button>` : ''}
      ${f.optIn === 'hvci' ? `<button type="button" class="j-btn j-btn-ghost j-btn-sm ao-find-link" data-hvci="1">${JylliIcons.svg('shield-halved')} ${esc(g('hvciBtn'))}</button>` : ''}
      ${f.undoable === false ? `<div class="ao-find-w ao-muted">${esc(g('notUndoable'))}</div>` : ''}</article>`
  }
  function shieldHtml(profile) {
    const s = (profile && profile.security) || {}
    const av = (s.thirdPartyAv || [])[0]
    const row = (ok, text) => `<li data-ok="${ok !== false}">${esc(text)}</li>`
    return `<aside class="ao-shield"><div class="ao-shield-t">${JylliIcons.svg('shield-halved')}${esc(g('shieldTitle'))}</div><ul>
      ${row(av ? true : s.defenderRtp, av ? g('shieldAv', { name: av }) : g('shieldDefender'))}${row(s.firewallOn, g('shieldFirewall'))}${row(s.smartScreen !== 'off', g('shieldSmart'))}${row(s.windowsUpdate !== 'disabled', g('shieldUpdate'))}${row(s.uac !== 'off', g('shieldUac'))}</ul>
      <div class="ao-muted">${esc(g('shieldNote'))}</div></aside>`
  }

  const locked = f => !!f.premium && !premiumOn()
  // the Premium feature a finding belongs to, and the way to it from this overlay
  const premiumId = f => (f.premium ? root.JylliPremiumCatalog.ofSwitch('auto', f.id) : null)
  const toPremium = id => { close(); root.JylliSign.show(id) }
  const badges = f => `<span class="ao-badge" data-k="ev-${f.evidence}">${esc(g('ev_' + f.evidence))}</span>${riskLabel(f)}${premiumId(f) ? ` ${root.JylliSign.tag(premiumId(f), { word: true, press: true })}` : ''}`

  /** The game settings the run would change, old and new value, before anything is written. */
  function gameDiff(f) {
    const games = (f.detail && f.detail.games) || []
    // the same row names the Game settings tab uses
    const name = k => { const last = String(k).split('|').pop(), id = 'k_' + last.replace(/[^\w]/g, '_'), t = root.tG('gamecfg', id); return t === id ? last : t }
    return games.map(x => `<div class="ao-diff"><div class="ao-diff-g">${JylliArt.mini({ id: x.id, name: x.name })}${esc(x.name)} <span class="ao-count">${esc(g('basis_' + String(x.basis).replace(/-/g, '_')))}</span></div>
      ${x.items.map(i => `<div class="ao-chg"><span class="k">${esc(name(i.key))}</span><span class="v from">${esc(i.from)}</span><span>→</span><span class="v to">${esc(i.to)}</span></div>`).join('')}</div>`).join('')
  }
  const winRow = f => `<li class="ao-win" data-impact="${f.impact}" data-locked="${locked(f)}"><div class="ao-win-h"><span class="ao-win-t">${esc(g(f.titleKey, f.vars || {}))}</span><span class="ao-win-b">${badges(f)}</span></div>
    ${baStrip(f)}${f.id === 'game-settings' ? gameDiff(f) : ''}${f.id === 'display-refresh' && f.detail ? `<div class="ao-item-s">${f.detail.targets.map(t => `${esc(t.monitor || t.device)}: ${esc(t.from)} → ${esc(t.hz)} Hz`).join(' · ')}</div>` : ''}</li>`

  /** What the run button would do right now: the ticked fixes that matter, best first. */
  const wins = () => groupFindings(A.findings).weFix.filter(f => A.on.get(f.id))

  function healthHtml() {
    const b = A.bench || {}
    const cards = [...(b.health || []).map(h => ({ t: g('hT_' + h.id.replace(/-/g, '_'), h), w: g('hW_' + h.id.replace(/-/g, '_'), h) })),
      ...(b.hogs || []).map(h => ({ t: g('hT_hog', h), w: g('hW_hog', h) }))]
    if (!cards.length) return ''
    return `<h2 class="ao-h2">${esc(g('healthTitle'))} <b>${cards.length}</b></h2><div class="ao-cols">${cards.map(c => `<article class="ao-find" data-impact="medium"><div class="ao-find-t">${esc(c.t)}</div><div class="ao-badge" data-k="ev-measured">${esc(g('ev_measured'))}</div><div class="ao-find-w">${esc(c.w)}</div></article>`).join('')}</div>`
  }

  // ── the live tuner (Premium): offered once, then its results per game ──
  function tunerHtml(offer) {
    const t = A.tuner
    if (!t || !t.ok) return ''
    if (!t.choice) {
      if (!offer) return ''
      return `<aside class="ao-tuner" id="ao-tuner"><div class="ao-tuner-t">${root.JylliSign.tag('liveTuner', { press: true })} ${esc(g('tuTitle'))}</div><p class="ao-item-s">${esc(g('tuLead'))}</p>
        <div class="ao-tuner-a">${t.premium ? `<button type="button" class="j-btn j-btn-primary j-btn-sm" data-tuner="on" ${root.JylliSign.attrs('liveTuner')}>${esc(g('tuOn'))}</button><button type="button" class="j-btn j-btn-ghost j-btn-sm" data-tuner="off">${esc(g('tuNo'))}</button>` : `<button type="button" class="j-btn j-btn-primary j-btn-sm" data-tuner="buy">${esc(g('maxBuyBtn'))}</button>`}</div></aside>`
    }
    if (!t.premium) return ''
    // what it is doing right now, and what stops it: Auto-Pulse would pause it for the whole session without a word
    const run = t.choice === 'on' ? t.running : null
    const doing = !run ? '' : run.phase === 'settle' ? g('tuRunSettle', { game: run.name }) : run.phase === 'paused' ? g(run.pausedBy === 'compete' ? 'tuRunCompete' : 'tuRunPulse', { game: run.name }) : run.phase === 'done' ? g('tuRunDone', { game: run.name }) : g('tuRunTesting', { game: run.name, lever: g('lv_' + run.lever) }) + (run.problem ? ' ' + g('tuWhy_' + run.problem.replace('-', '_')) : '')
    const blocker = t.choice === 'on' && t.autoPulse ? `<p class="ao-item-s ao-tuner-warn">${JylliIcons.svg('triangle-exclamation')} <span>${esc(g('tuAutoPulse'))}</span> <button type="button" class="j-btn j-btn-ghost j-btn-sm" data-tuner="autopulse">${esc(g('tuAutoPulseOff'))}</button></p>` : ''
    // a capped game has no average to gain: there the delay and the slowest frames are the result
    const gain = l => l.capped && l.latPct != null ? g('tvGainCapped', { lat: l.latPct, low: l.lowPct }) : g('tvGain', { avg: l.avgPct, low: l.lowPct }) + (l.latPct >= 1 ? ', ' + g('tvGainDelay', { lat: l.latPct }) : '')
    const row = l => `<div class="ao-chg"><span class="k">${esc(g('lv_' + l.lever))}</span><span class="v ${l.verdict === 'keep' ? 'to' : 'from'}">${esc(l.verdict ? g('tv_' + l.verdict) : g('tvTesting', { n: l.pairs }))}</span>${l.verdict === 'keep' ? `<span class="v">${esc(gain(l))}</span>` : ''}</div>`
    const games = (t.games || []).filter(x => x.levers.length)
    return `<aside class="ao-tuner" id="ao-tuner"><div class="ao-tuner-t">${root.JylliSign.tag('liveTuner')} ${esc(g(t.choice === 'on' ? 'tuIsOn' : 'tuIsOff'))}</div>
      ${t.choice === 'on' && !t.framesAvailable ? `<p class="ao-item-s">${esc(g('tuNoFrames'))}</p>` : ''}
      ${blocker}${doing ? `<p class="ao-item-s" role="status">${esc(doing)}</p>` : ''}
      ${games.map(x => `<div class="ao-diff"><div class="ao-diff-g">${JylliArt.mini({ id: x.id, name: x.name })}${esc(x.name)} <button type="button" class="j-btn j-btn-ghost j-btn-sm" data-tuner="forget" data-id="${esc(x.id)}">${esc(g('tuForget'))}</button></div>${x.levers.map(row).join('')}</div>`).join('') || (t.choice === 'on' ? `<p class="ao-item-s">${esc(g('tuWaiting'))}</p>` : '')}
      ${t.choice === 'on' ? `<label class="ao-tuner-opt">${JylliControls.sw({ as: 'input', on: !!t.power, attrs: { 'data-tuner': 'power' } })} <span>${esc(g('tuPower'))}</span></label>` : ''}
      <div class="ao-tuner-a"><button type="button" class="j-btn j-btn-ghost j-btn-sm" data-tuner="${t.choice === 'on' ? 'off' : 'on'}">${esc(g(t.choice === 'on' ? 'tuTurnOff' : 'tuOn'))}</button></div></aside>`
  }
  function wireTuner(r, offer) {
    r.querySelectorAll('[data-tuner]').forEach(b => { b.onclick = async () => {
      const act = b.dataset.tuner
      if (act === 'buy') { toPremium('liveTuner'); return }
      b.disabled = true
      if (act === 'autopulse') {
        const done = await root.api.gameautoSet({ autoPulse: false }).catch(() => null)
        if (!A) return
        if (done && done.ok !== false) A.tuner = { ...A.tuner, autoPulse: false }
        return repaintTuner(r, offer)
      }
      const res = await (act === 'forget' ? root.api.aoTunerForget({ id: b.dataset.id }) : root.api.aoTunerSet(act === 'power' ? { power: b.checked } : { on: act === 'on' })).catch(() => null)
      if (!A) return
      if (res && res.ok) A.tuner = res
      repaintTuner(r, offer)
    } })
  }
  function repaintTuner(r, offer) {
    const box = $('#ao-tuner'); if (!box) return
    const tmp = document.createElement('div'); tmp.innerHTML = tunerHtml(offer)
    const next = tmp.firstElementChild
    if (next) { box.replaceWith(next); wireTuner(r, offer) } else box.remove()
  }

  function verdictWords() {
    const v = verdict(A.findings)
    if (v.top) return { title: g(v.top.titleKey, v.top.vars || {}), lead: v.more ? g('vdMore', { n: v.more }) : g('vdOnly') }
    return { title: g('vdGood'), lead: v.more ? g('vdSmall', { n: v.more }) : g('diagNoneLead') }
  }

  async function showVerdict() {
    setScene('verdict'); A.reactor.phase('plan'); A.reactor.level(.6); A.reactor.scanning(false)
    const token = A.token
    await refreshPlan(); if (!A || token !== A.token || A.scene !== 'verdict') return
    renderVerdict(true)
  }

  function counts() {
    const p = A.plan, mods = p ? p.modules.map(m => m.id) : []
    MODULE_ORDER.forEach(m => A.reactor.module(m, mods.includes(m) ? 'planned' : 'idle'))
    A.reactor.center(String(p ? p.steps.length : 0), g('stepsLabel'))
    live(g('planLive'), p ? g('vdTime', { time: fmtDuration(p.estSeconds + (A.prove ? 60 : 0)) }) + (p.rebootRequired ? ' · ' + g('vdReboot') : '') : '')
  }

  function summaryHtml() {
    const w = wins(), gr = groupFindings(A.findings)
    const tidy = gr.tidy.filter(f => A.on.get(f.id)).length
    return `${w.length ? `<h2 class="ao-h2">${esc(g('weFix'))} <b>${w.filter(f => !locked(f)).length}</b></h2><ul class="ao-wins">${w.map(winRow).join('')}</ul>` : ''}
      ${w.some(locked) ? `<button type="button" class="j-btn j-btn-ghost j-btn-sm ao-find-link" data-buy="1">${esc(g('maxBuyBtn'))}</button>` : ''}
      ${tidy ? `<div class="ao-note">${JylliIcons.svg('broom')}<span>${esc(g('tidyLine', { n: tidy }))}</span></div>` : ''}`
  }

  function renderVerdict(focus) {
    const gr = groupFindings(A.findings), words = verdictWords(), p = A.plan
    const useKey = (USE.find(u => u[0] === A.useCase) || USE[3])[1]
    const r = right(`<div class="ao-scene ${focus ? 'ao-enter' : ''}">
      <div><div class="ao-eyebrow">${esc(g('trail_verdict'))} · ${esc(g('vdGoal', { goal: g(useKey) }))}</div><h1 class="ao-title">${esc(words.title)}</h1></div>
      <p class="ao-lead">${esc(words.lead)}</p>
      <div id="ao-sum">${summaryHtml()}</div>
      ${gr.needsYou.length ? `<h2 class="ao-h2">${esc(g('needsYou'))} <b>${gr.needsYou.length}</b></h2><div class="ao-cols">${gr.needsYou.map(findCard).join('')}</div>` : ''}
      ${healthHtml()}
      ${tunerHtml(true)}
      <button type="button" class="ao-custom" id="ao-custom" aria-expanded="${A.customize}" aria-controls="ao-custom-body">${JylliIcons.svg('chevron-right', { cls: 'ao-chev' })} ${esc(g('customize'))}</button>
      <div id="ao-custom-body" ${A.customize ? '' : 'hidden'}>${A.customize ? customizeHtml() : ''}</div>
      ${gr.info.length ? `<h2 class="ao-h2">${esc(g('goodToKnow'))}</h2><div class="ao-cols">${gr.info.map(findCard).join('')}</div>` : ''}
      ${shieldHtml(A.profile)}
      <div class="ao-note">${JylliIcons.svg('life-ring')}<span>${esc(g('safetyNote'))}</span></div>
      <div class="ao-actions"><button class="j-btn j-btn-ghost" id="ao-rescan">${esc(g('rescan'))}</button><span class="ao-spacer"></span>
        <label class="ao-prove"><input type="checkbox" class="jy-check" id="ao-prove" ${A.prove ? 'checked' : ''}> ${esc(g('prove'))}</label>
        ${p && p.rebootRequired ? `<span class="ao-prove">${esc(g('vdReboot'))}</span>` : ''}
        <button class="j-btn j-btn-primary ao-boost" id="ao-go" ${p && p.steps.length ? '' : 'disabled'}>${JylliIcons.svg('bolt')} ${esc(g('boost'))}</button></div></div>`)
    counts()
    wireVerdict(r)
    if (focus) { const go = r.querySelector('#ao-go'); if (!go.disabled) go.focus() }
  }

  function wireCards(r) {
    r.querySelectorAll('[data-link]').forEach(b => { b.onclick = () => root.api.openExternal(b.dataset.link) })
    r.querySelectorAll('[data-hvci]').forEach(b => { b.onclick = () => hvciOptIn(b) })
    r.querySelectorAll('[data-buy]').forEach(b => { b.onclick = () => toPremium('maxMode') })
  }

  /** Redraw in place, keeping the scroll position and the focused control. */
  function rerender() {
    if (!A || A.scene !== 'verdict') return
    const box = $('#ao-right'), y = box.scrollTop, el = document.activeElement
    const key = el && box.contains(el) ? (el.id ? '#' + el.id : ['find', 'modOn', 'startup', 'expert', 'use', 'intensity', 'toggleOpen'].map(k => el.dataset[k] != null ? `[data-${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${CSS.escape(el.dataset[k])}"]` : '').join('')) : ''
    renderVerdict(false)
    box.scrollTop = y
    if (key) { const n = box.querySelector(key); if (n) n.focus({ preventScroll: true }) }
  }

  function wireVerdict(r) {
    wireCards(r); wireTuner(r, true)
    r.querySelector('#ao-rescan').onclick = () => startScan(true)
    r.querySelector('#ao-go').onclick = () => boost()
    r.querySelector('#ao-prove').onchange = e => { A.prove = e.target.checked; counts() }
    r.querySelector('#ao-custom').onclick = () => { A.customize = !A.customize; rerender() }
    if (A.customize) wireCustomize(r)
  }

  // Memory Integrity: never part of a run. A separate, explicit choice that reuses the manual tweak (which makes its own restore point).
  async function hvciOptIn(btn) {
    const ok = await root.confirmTier('hvci-offload')
    if (!ok) return
    btn.disabled = true
    const r = await root.api.runTweak('hvci-offload', 'apply').catch(() => null)
    root.toast(g(r && r.ok !== false ? 'hvciDoneT' : 'hvciFailT'), g(r && r.ok !== false ? 'hvciDoneM' : 'hvciFailM'), r && r.ok !== false ? 'ok' : 'err')
    btn.disabled = false
  }

  // ── intensity: Safe (default) or Maximum (Premium) ──
  const premiumOn = () => !!(root.settings && root.settings.isPremium)
  function wantedIntensity() { return root.settings && root.settings.aom_intensity === 'max' && premiumOn() ? 'max' : 'safe' }
  /** Every aoPlan / aoRun request goes through here, so intensity and the typed confirmations can never be dropped by one call site. */
  function planReq(withSelection) {
    return { scanId: A.scanId, useCase: A.useCase, intensity: A.intensity, expertOk: [...A.expertOk],
      ...(withSelection ? { ...selection(A.findings, A.on), modules: A.modsOff, startupItems: A.startupOn ? [...A.startupOn] : undefined } : {}) }
  }
  async function setIntensity(mode) {
    if (mode === 'max' && !premiumOn()) { root.toast(g('maxLockedT'), g('maxLockedM'), 'warn', 8000, { action: { label: root.tUI('premiumLockCta'), run: () => toPremium('maxMode') } }); return }
    if (A.intensity === mode) return
    A.intensity = mode; A.expertOk.clear()
    const s = root.settings; if (s) { s.aom_intensity = mode; try { root.api.saveSettings(s) } catch {} }
    const res = await root.api.aoPlan(planReq(false))
    if (!A || !res || !res.ok) return showError(res && res.reason, () => startScan(true))
    A.findings = res.findings; A.on = initialOn(A.findings); A.startupOn = null; A.modsOff = {}; A.intensity = res.intensity || mode
    await refreshPlan(); rerender()
  }
  const riskLabel = f => (f.risk >= 2 ? `<span class="ao-badge" data-k="risk${f.risk}">${esc(g('risk_' + f.risk))}</span>` : '')
  const riskBlock = f => { const id = f.riskOf || (f.steps && f.steps[0] && f.steps[0].id); const h = id && root.tRisk ? root.tRisk(id) : ''; return h ? `<div class="ao-risk">${h}</div>` : '' }
  function modeSwitchHtml() {
    const b = (id, k, locked) => `<button type="button" class="ao-tile" role="radio" aria-checked="${A.intensity === id}" data-intensity="${id}"${id === 'max' ? ' ' + root.JylliSign.attrs('maxMode') : ''}><b>${esc(g(k))}${id === 'max' ? ' ' + root.JylliSign.tag('maxMode', { word: locked }) : ''}</b><span>${esc(g(k + 'S'))}</span></button>`
    return `<div class="ao-tiles ao-modes" role="radiogroup" aria-label="${esc(g('modeLabel'))}">${b('safe', 'modeSafe', false)}${b('max', 'modeMax', !premiumOn())}</div>`
  }
  function expertHtml() {
    if (A.intensity !== 'max') return ''
    const ex = expertViews(A.findings); if (!ex.length) return ''
    return `<div class="ao-expert"><h2 class="ao-h2">${esc(g('expertTitle'))} <b>${ex.length}</b></h2><p class="ao-item-s">${esc(g('expertLead'))}</p>
      ${ex.map(f => `<div class="ao-item"><input type="checkbox" class="jy-check" id="ao-x-${f.id}" data-expert="${f.id}" ${A.expertOk.has(f.id) ? 'checked' : ''}>
        <div><label for="ao-x-${f.id}" class="ao-item-t">${esc(g(f.titleKey, f.vars || {}))}</label><div class="ao-item-s">${esc(g(f.whyKey, f.vars || {}))}</div>${riskBlock(f)}</div>${riskLabel(f)}</div>`).join('')}</div>`
  }
  function maxHintHtml() {
    if (A.intensity === 'max' || !(A.maxExtra > 0)) return ''
    return `<aside class="ao-note">${JylliIcons.svg('gauge-high')}<span>${esc(g(premiumOn() ? 'maxHint' : 'maxHintLocked', { n: A.maxExtra }))}</span>${premiumOn() ? `<button type="button" class="j-btn j-btn-ghost j-btn-sm" id="ao-max-go">${esc(g('maxHintBtn'))}</button>` : `<button type="button" class="j-btn j-btn-primary j-btn-sm" id="ao-max-buy">${esc(g('maxBuyBtn'))}</button>`}</aside>`
  }

  // ── goal, plan and the Customize panel ──
  const USE = [['fps', 'useFps'], ['open', 'useOpen'], ['stream', 'useStream'], ['mix', 'useMix']]
  async function refreshPlan() {
    const token = A.token
    const r = await root.api.aoPlan(planReq(true))
    if (!A || token !== A.token) return
    if (!r || !r.ok) return showError(r && r.reason, () => startScan(true))
    A.plan = r.plan
    return r
  }
  async function refreshFindings() {
    const res = await root.api.aoPlan(planReq(false))
    if (!A || !res || !res.ok) return showError(res && res.reason, () => startScan(true))
    A.findings = res.findings; A.intensity = res.intensity || A.intensity
    A.on = initialOn(A.findings); A.startupOn = null; A.modsOff = {}
    await refreshPlan(); rerender()
  }

  function itemSub(f) {
    if (f.id === 'startup-apps') {
      const items = (f.detail && f.detail.items) || []
      if (!A.startupOn) A.startupOn = new Set(items.filter(i => i.defaultOn).map(i => i.name))
      return `<div class="ao-sub-list">${items.map(i => `<label><input type="checkbox" class="jy-check" data-startup="${esc(i.name)}" ${A.startupOn.has(i.name) ? 'checked' : ''}> ${esc(i.name)} <span class="ao-count">${esc(g('cat_' + i.category))}</span></label>`).join('')}</div>`
    }
    return ''
  }

  function customizeHtml() {
    return `${modeSwitchHtml()}${maxHintHtml()}
      <div class="ao-tiles" role="radiogroup" aria-label="${esc(g('goalLabel'))}">${USE.map(([id, k]) => `<button type="button" class="ao-tile" role="radio" aria-checked="${A.useCase === id}" data-use="${id}"><b>${esc(g(k))}</b><span>${esc(g(k + 'S'))}</span></button>`).join('')}</div>
      <div class="ao-mods">${moduleViews(A.findings, A.on).map(m => `<div class="ao-mod" data-mod="${m.id}" data-on="${m.on}" data-open="${A.expanded.has(m.id)}">
        <div class="ao-mod-h">${JylliControls.sw({ as: 'input', on: m.on, label: g('mod_' + m.id), attrs: { 'data-mod-on': m.id } })}
          <button type="button" class="ao-mod-open" data-toggle-open="${m.id}" aria-expanded="${A.expanded.has(m.id)}"><b>${esc(g('mod_' + m.id))}</b><span class="ao-count">${m.onCount}/${m.total}</span>${JylliIcons.svg('chevron-right', { cls: 'ao-chev' })}</button></div>
        ${A.expanded.has(m.id) ? `<div class="ao-mod-items">${m.items.map(f => `<div class="ao-item"><input type="checkbox" class="jy-check" id="ao-i-${f.id}" data-find="${f.id}" ${f.on ? 'checked' : ''}>
          <div><label for="ao-i-${f.id}" class="ao-item-t">${esc(g(f.titleKey, f.vars || {}))}</label><div class="ao-item-s">${esc(g(f.whyKey, f.vars || {}))}</div>${f.intensity === 'max' ? riskBlock(f) : ''}${f.on ? itemSub(f) : ''}
            ${f.undoable === false ? `<div class="ao-item-s">${esc(g('notUndoable'))}</div>` : ''}</div><span class="ao-win-b">${badges(f)}</span></div>`).join('')}</div>` : ''}</div>`).join('')}
      ${expertHtml()}</div>`
  }

  function wireCustomize(r) {
    const redraw = async () => { await refreshPlan(); rerender() }
    r.querySelectorAll('[data-intensity]').forEach(b => { b.onclick = () => setIntensity(b.dataset.intensity) })
    const mg = r.querySelector('#ao-max-go'); if (mg) mg.onclick = () => setIntensity('max')
    const mb = r.querySelector('#ao-max-buy'); if (mb) mb.onclick = () => toPremium('maxMode')
    r.querySelectorAll('.ao-tile[data-use]').forEach(b => { b.onclick = () => {
      if (A.useCase === b.dataset.use) return
      A.useCase = b.dataset.use; A.expertOk.clear()   // a typed confirmation belongs to the plan it was given for
      const s = root.settings; if (s) { s.aom_use_case = A.useCase; try { root.api.saveSettings(s) } catch {} }
      refreshFindings()
    } })
    r.querySelectorAll('[data-toggle-open]').forEach(h => { h.onclick = () => { const id = h.dataset.toggleOpen; A.expanded.has(id) ? A.expanded.delete(id) : A.expanded.add(id); rerender() } })
    r.querySelectorAll('[data-mod-on]').forEach(c => { c.onchange = () => { for (const f of A.findings) if (f.kind === 'fix' && f.module === c.dataset.modOn && !(f.risk >= 3)) A.on.set(f.id, c.checked); redraw() } })
    r.querySelectorAll('[data-find]').forEach(c => { c.onchange = () => { A.on.set(c.dataset.find, c.checked); redraw() } })
    r.querySelectorAll('[data-expert]').forEach(c => { c.onchange = async () => {
      const f = A.findings.find(x => x.id === c.dataset.expert); if (!f) return
      if (c.checked) {
        const ok = await root.confirmTier(f.steps[0].id)   // the same typed confirmation the manual tabs use
        if (!A) return
        if (!ok) { c.checked = false; return }
        A.expertOk.add(f.id); A.on.set(f.id, true)
      } else { A.expertOk.delete(f.id); A.on.set(f.id, false) }
      redraw()
    } })
    r.querySelectorAll('[data-startup]').forEach(c => { c.onchange = () => { c.checked ? A.startupOn.add(c.dataset.startup) : A.startupOn.delete(c.dataset.startup); redraw() } })
  }

  // ── the proof test ──
  const BENCH_STOP = { game: 'bnGame', hot: 'bnHot', hidden: 'bnHidden', user: 'bnSkipped' }
  /** Runs one side of the test on screen. -> true when it was measured. A stop or a failure never blocks the boost. */
  async function measure(phase) {
    const token = A.token
    const signal = A.signal = { stopped: false }
    setScene('proof'); A.reactor.phase('scan'); A.reactor.scanning(true); A.reactor.center('0%', g('progressLabel'))
    live(g(phase === 'after' ? 'bnAfter' : 'bnBefore'), g('bnHint'))
    const r = right(`<div class="ao-scene ao-enter"><div><div class="ao-eyebrow">${esc(g('trail_proof'))}</div><h1 class="ao-title">${esc(g(phase === 'after' ? 'bnAfter' : 'bnBefore'))}</h1></div>
      <p class="ao-lead">${esc(g('bnLead'))}</p><canvas class="ao-canvas" id="ao-canvas" width="640" height="360" aria-hidden="true"></canvas>
      <div class="ao-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div><div class="ao-muted" id="ao-bn-part"></div>
      <div class="ao-actions"><span class="ao-spacer"></span><button type="button" class="j-btn j-btn-ghost" id="ao-bn-skip">${esc(g('bnSkip'))}</button></div></div>`)
    r.querySelector('#ao-bn-skip').onclick = () => { signal.stopped = true }
    r.querySelector('#ao-bn-skip').focus()
    let stopped = 'failed', saved = null
    try {
      const guard = await root.api.aoBenchGuard({ reset: true, hogs: phase !== 'after' })
      stopped = guard && guard.stop
      if (!stopped && guard && guard.busy) $('#ao-bn-part').textContent = g('bnBusy', { pct: guard.busyPct })
      if (!stopped && !signal.stopped) {
        const res = await root.JylliBench.run({ canvas: $('#ao-canvas'), signal, onProgress: p => {
          if (!A || token !== A.token) return
          const pct = Math.round(p.done * 100)
          const bar = $('.ao-bar'); if (bar) { bar.setAttribute('aria-valuenow', pct); bar.firstElementChild.style.width = pct + '%' }
          const part = $('#ao-bn-part'); if (part) part.textContent = g('bnPart_' + p.part, { n: p.rep + 1 })
          A.reactor.center(pct + '%', g('progressLabel'))
        } })
        stopped = res.stopped
        if (!stopped) saved = await root.api.aoBenchSave({ phase, reps: res.reps })
      } else if (signal.stopped) stopped = 'user'
    } catch { stopped = 'failed' }
    if (!A || token !== A.token) return false
    A.signal = null; A.reactor.scanning(false)
    if (saved && saved.ok) { A.bench = saved; return true }
    root.toast(g('bnNotMeasured'), g(BENCH_STOP[stopped] || 'bnFailed'), stopped === 'user' ? 'info' : 'warn', 6000)
    return false
  }

  async function boost() {
    if (A.busy || !A.plan || !A.plan.steps.length) return
    A.busy = true
    const token = A.token
    const measured = A.prove ? await measure('before') : false
    if (!A || token !== A.token) return
    A.busy = false
    await startRun(measured)
  }

  function proofHtml() {
    const b = A.bench
    if (!b) return ''
    const unit = k => (k === 'late' ? '%' : '')
    const rows = (b.rows || []).map(x => `<tr><td>${esc(g('bm_' + x.key))}</td><td class="n">${esc(x.before)}${unit(x.key)}</td><td class="n">${esc(x.after)}${unit(x.key)}</td>
      <td class="n ${x.verdict}">${x.verdict === 'same' ? esc(g('bmSame')) : esc(g(x.verdict === 'better' ? 'bmBetter' : 'bmWorse', { n: Math.abs(x.change), unit: x.unit === 'pct' ? '%' : ' ' + g('bmPoints') }))}</td></tr>`).join('')
    const games = (b.games || []).map(x => `<li>${JylliArt.mini({ id: x.id, name: x.name })}${esc(x.name)}: ${esc(x.impact.state === 'need' ? g('gfNeed', { n: x.impact.after, min: x.impact.min }) : g('gf_' + x.impact.verdict, { avg: x.impact.avgPct == null ? '–' : x.impact.avgPct, low: x.impact.lowPct == null ? '–' : x.impact.lowPct }))}</li>`).join('')
    if (!rows && !games) return ''
    return `<h2 class="ao-h2">${esc(g('proofTitle'))}</h2>${rows ? `<table class="ao-table"><thead><tr><th>${esc(g('metric'))}</th><th>${esc(g('before'))}</th><th>${esc(g('after'))}</th><th>${esc(g('bmChange'))}</th></tr></thead><tbody>${rows}</tbody></table><div class="ao-muted">${esc(g('bmNote'))}</div>` : ''}
      ${games ? `<div class="ao-diff"><div class="ao-diff-g">${esc(g('gfTitle'))}</div><ul class="ao-games">${games}</ul></div>` : ''}`
  }

  // A changed-back item from the journal: a known Auto-Optimize control gets its own name, else the tweak name main.js sent,
  // never a raw id.
  const driftName = (d) => {
    const key = String(d.control || d.tweakId || '')
    if (/startup-cleanup/.test(key)) return g('dn_startup')
    if (/display-refresh/.test(key)) return g('dn_display')
    return d.label || g('dn_other')
  }

  // ── scene 4: run ──
  const stepTitle = (stepId, plan) => {
    const s = plan.steps.find(x => x.stepId === stepId); if (!s) return stepId
    const f = A.findings.find(x => x.id === s.findingId)
    return f ? g(f.titleKey, f.vars || {}) : (s.tweakId || s.control)
  }

  function laneHtml(m) {
    const steps = A.plan.steps.filter(s => s.module === m.id)
    return `<div class="ao-lane" data-lane="${m.id}" data-state="${m.state}"><div class="ao-lane-h"><span>${esc(g('mod_' + m.id))}</span><span class="ao-count" data-lane-count="${m.id}">${m.done}/${m.total}</span></div>
      ${steps.map(s => `<div class="ao-step" data-step="${esc(s.stepId)}" data-status="pending"><span class="ao-st"></span><span>${esc(stepTitle(s.stepId, A.plan))}</span><div class="ao-chgs"></div></div>`).join('')}</div>`
  }

  function counterHtml(key, label) { return `<div class="ao-counter"><div class="ao-counter-n" data-counter="${key}">0</div><div class="ao-counter-l">${esc(label)}</div></div>` }
  function setCounters(c) {
    const set = (k, text) => { const el = $(`[data-counter="${k}"]`); if (!el) return; if (el.textContent !== text) el.textContent = text }
    set('settingsChanged', String(c.settingsChanged || 0)); set('startupRemoved', String(c.startupRemoved || 0)); set('tasksDisabled', String(c.tasksDisabled || 0)); set('bytesReclaimed', fmtBytes(c.bytesReclaimed || 0))
  }

  async function startRun(measured) {
    if (A.busy) return
    A.busy = true
    const token = ++A.token
    const run = A.run = newRun(A.plan)
    setScene('run'); A.reactor.phase('run'); A.reactor.level(.2); A.reactor.allModules('idle', A.plan.modules.map(m => m.id))
    A.plan.modules.forEach(m => A.reactor.module(m.id, 'planned'))
    A.reactor.center('0%', g('progressLabel')); A.reactor.scanning(false)
    live(g('runMeasure'), g('runMeasureSub'))
    right(`<div class="ao-scene"><div><div class="ao-eyebrow">${esc(g('trail_run'))}</div><h1 class="ao-title">${esc(g('runTitle'))}</h1></div>
      <div class="ao-counters">${counterHtml('settingsChanged', g('cSettings'))}${counterHtml('startupRemoved', g('cStartup'))}${counterHtml('tasksDisabled', g('cTasks'))}${counterHtml('bytesReclaimed', g('cBytes'))}</div>
      <div class="ao-lanes" id="ao-lanes">${[...run.modules.values()].map(laneHtml).join('')}</div>
      <div class="ao-actions"><span class="ao-spacer ao-muted" id="ao-run-note">${esc(g('runNote'))}</span><button class="j-btn j-btn-ghost" id="ao-stop">${esc(g('stopAfter'))}</button></div></div>`)
    $('#ao-stop').onclick = () => { root.api.aoStop(); const b = $('#ao-stop'); b.disabled = true; b.textContent = g('stopping') }
    const off = root.api.onAoEvent(ev => { if (A && token === A.token) onRunEvent(ev) })
    A.unsub.push(off)
    const res = await root.api.aoRun(planReq(true)).catch(e => ({ ok: false, aborted: true, reason: 'generic', error: String(e) }))
    try { off() } catch {}
    A.busy = false
    if (!A || token !== A.token) return
    A.result = res
    try { root.updateAomNavBadges && root.updateAomNavBadges((res.results || []).filter(r => r.status === 'ok').map(r => (A.plan.steps.find(x => x.stepId === r.stepId) || {}).tweakId).filter(Boolean)) } catch {}
    if (!res || res.aborted || (res.ok === false && !res.results)) { A.run = null; setScene('plan'); return showError(res && res.reason === 'restore-point-failed' ? 'rRestore' : res && res.reason, () => showVerdict()) }
    await sleep(700 * scale())
    if (!A || token !== A.token) return
    // After a restart the second half of the test runs on the welcome-back screen instead.
    if (measured && !res.rebootRequired) await measure('after')
    else if (measured) A.bench = await root.api.aoBenchGet().catch(() => A.bench)
    if (A && token === A.token) showResult()
  }

  function onRunEvent(ev) {
    const run = A.run; applyEvent(run, ev)
    const r = A.reactor
    switch (ev.phase) {
      case 'measure': live(g('runMeasure'), g('runMeasureSub')); r.center('0%', g('progressLabel')); break
      case 'restore-point': live(ev.state === 'done' ? g('runStart') : g('runRestore'), g(ev.state === 'done' ? 'runStartSub' : 'runRestoreSub')); if (ev.state === 'done') r.pulse(); break
      case 'module-start': r.module(ev.module, 'running'); { const l = $(`[data-lane="${ev.module}"]`); if (l) l.dataset.state = 'running' } break
      case 'module-done': r.module(ev.module, 'done'); { const l = $(`[data-lane="${ev.module}"]`); if (l) l.dataset.state = 'done' } break
      case 'step-start': { const el = $(`[data-step="${CSS.escape(ev.stepId)}"]`); if (el) { el.dataset.status = 'running'; el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }
        live(stepTitle(ev.stepId, A.plan), g('mod_' + ev.module)); break }
      case 'step-done': {
        const el = $(`[data-step="${CSS.escape(ev.stepId)}"]`)
        if (el) {
          el.dataset.status = ev.status
          const st = el.querySelector('.ao-st'); st.textContent = ev.status === 'ok' || ev.status === 'already' ? '✓' : ev.status === 'failed' ? '✕' : ev.status === 'partial' || ev.status === 'reverted' ? '!' : ''
          el.querySelector('.ao-chgs').innerHTML = (ev.status === 'already' ? `<div class="ao-chg"><span class="k">${esc(g('alreadyDone'))}</span></div>` : '') +
            (ev.status === 'reverted' ? `<div class="ao-chg"><span class="k">${esc(g('revertedNote'))}</span></div>` : '') +
            (ev.changes || []).slice(0, 8).map(c => `<div class="ao-chg"><span class="k">${esc(chgLabel(c))}</span><span class="v from">${value(c.before, c.unit)}</span><span>→</span><span class="v to">${value(c.after, c.unit)}</span></div>`).join('') +
            (ev.error ? `<div class="ao-err">${esc(ev.error)}</div>` : '')
        }
        const lc = $(`[data-lane-count="${ev.module}"]`); const m = run.modules.get(ev.module); if (lc && m) lc.textContent = `${m.done}/${m.total}`
        if (ev.status === 'ok') play('apply'); r.pulse()
        break }
      case 'counter': break
      case 'confirm-request': showConfirm(ev); break
      case 'shield-verified': break
      case 'done': r.phase('done'); break
    }
    if (ev.counters) setCounters(run.counters)
    const p = progress(run)
    r.level(.2 + .8 * p); if (ev.phase !== 'done') r.center(Math.round(p * 100) + '%', g('progressLabel'))
    else { r.center('✓', g('doneLabel')); live(g('runDone'), '') }
  }

  function chgLabel(c) {
    const base = c.labelKey ? gx('chg_' + c.labelKey, c.label || c.labelKey) : (c.label || '')
    if (c.label && ['startupItem', 'task', 'service', 'adapter', 'gameSetting'].includes(c.labelKey)) return `${base}: ${c.label}`
    return c.labelKey === 'refreshRate' || !c.labelKey ? (c.labelKey === 'refreshRate' ? base : c.label) : base
  }

  function showConfirm(ev) {
    const b = $('.ao-body'); if (!b || $('.ao-sheet')) return
    const ms = Math.max(1000, ev.deadline - Date.now())
    const sheet = document.createElement('div')
    sheet.className = 'ao-sheet'
    sheet.innerHTML = `<div class="ao-sheet-card" role="alertdialog" aria-labelledby="ao-cf-t"><div class="ao-count-ring" style="--ao-dur:${ms}ms"><svg viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="46"/><circle class="fg" cx="50" cy="50" r="46"/></svg><span id="ao-cf-n">${Math.ceil(ms / 1000)}</span></div>
      <h2 id="ao-cf-t" class="ao-live-t">${esc(g('cfTitle', { from: ev.from, to: ev.to }))}</h2><p class="ao-muted">${esc(g('cfBody', { from: ev.from, to: ev.to }))}</p>
      <div class="ao-actions is-static"><button class="j-btn j-btn-ghost" id="ao-cf-no">${esc(g('cfRevert'))}</button><button class="j-btn j-btn-primary" id="ao-cf-yes">${esc(g('cfKeep', { to: ev.to }))}</button></div></div>`
    b.appendChild(sheet)
    const n = sheet.querySelector('#ao-cf-n')
    const tick = setInterval(() => { const left = Math.max(0, Math.ceil((ev.deadline - Date.now()) / 1000)); n.textContent = left; if (!document.body.contains(sheet)) clearInterval(tick) }, 250)
    const answer = keep => { clearInterval(tick); root.api.aoConfirm({ stepId: ev.stepId, keep }); sheet.remove() }
    sheet.querySelector('#ao-cf-yes').onclick = () => answer(true)
    sheet.querySelector('#ao-cf-no').onclick = () => answer(false)
    sheet.querySelector('#ao-cf-yes').focus()
    const poll = setInterval(() => { if (!A || !A.run || !A.run.confirm) { clearInterval(poll); clearInterval(tick); sheet.remove() } }, 400)
  }

  // ── scene 5: result ──
  function rowHtml(r) {
    const label = r.key === 'refresh' ? g('rowRefresh', { monitor: r.label || '' }) : g('row_' + r.key)
    const fmt = v => (r.unit === 'GB' ? `${v} GB` : r.unit ? `${v} ${r.unit}` : String(v))
    return `<tr><td>${esc(label)}</td><td class="n">${esc(fmt(r.before))}</td><td class="n ${r.better}">${esc(fmt(r.after))}</td></tr>`
  }
  function recapRows(res) {
    const c = res.counters || {}, out = []
    if (c.bytesReclaimed) out.push(['rowBytes', fmtBytes(c.bytesReclaimed)])
    if (c.startupRemoved) out.push(['rowStartup', String(c.startupRemoved)])
    if (c.tasksDisabled) out.push(['rowTasks', String(c.tasksDisabled)])
    out.push(['rowSettings', String(c.settingsChanged || 0)])
    return out
  }

  function showResult() {
    const res = A.result; setScene('result')
    A.reactor.scanning(false)
    A.reactor.phase('done'); A.reactor.level(1); A.reactor.center('✓', g('doneLabel')); A.reactor.allModules('done', (A.plan.modules || []).map(m => m.id))
    const rs = res.results || []
    const done = rs.filter(r => r.status === 'ok' || r.status === 'already')
    const ok = done.length, tidy = done.filter(r => (A.findings.find(f => f.id === r.findingId) || {}).evidence === 'tidy').length, perf = ok - tidy, bad = rs.filter(r => r.status === 'failed' || r.status === 'partial')
    const needs = (res.needsYou || []).map(id => A.findings.find(f => f.id === id)).filter(Boolean)
    live(g('resLive', { n: perf }), res.rebootRequired ? g('resLiveReboot') : '')
    play('apply')
    const r = right(`<div class="ao-scene ao-enter">
      <div><div class="ao-eyebrow">${esc(g('trail_result'))}</div><h1 class="ao-title">${esc(g('resTitle', { n: perf }))}</h1></div>
      <p class="ao-lead">${esc(res.rebootRequired ? g('resLeadReboot') : g('resLead'))}</p>
      ${proofHtml()}
      ${A.bench && A.bench.before && !A.bench.after && res.rebootRequired ? `<div class="ao-note">${JylliIcons.svg('gauge-high')}<span>${esc(g('bnAfterRestart'))}</span></div>` : ''}
      ${(res.rows || []).length ? `<h2 class="ao-h2">${esc(g('beforeAfter'))}</h2><table class="ao-table"><thead><tr><th>${esc(g('metric'))}</th><th>${esc(g('before'))}</th><th>${esc(g('after'))}</th></tr></thead><tbody>${res.rows.map(rowHtml).join('')}</tbody></table>
        <div class="ao-muted">${esc(g('afterRestartNote'))}</div>` : ''}
      ${tidy ? `<div class="ao-note">${JylliIcons.svg('broom')}<span>${esc(g('tidyDone', { n: tidy }))} ${esc(recapRows(res).map(([k, v]) => `${g(k)}: ${v}`).join(' · '))}</span></div>` : ''}
      ${tunerHtml(true)}
      ${healthHtml()}
      ${res.shield && res.shield.checked ? `<div class="ao-shield"><div class="ao-shield-t">${JylliIcons.svg('shield-halved')}${esc(res.shield.ok ? g('shieldOk') : g('shieldChanged'))}</div></div>` : ''}
      ${bad.length ? `<h2 class="ao-h2">${esc(g('didntApply'))} <b>${bad.length}</b></h2>${bad.map(b => `<article class="ao-find"><div class="ao-find-t">${esc(stepTitle(b.stepId, A.plan))}</div><div class="ao-find-w">${esc(b.error || g('rGeneric'))}</div></article>`).join('')}` : ''}
      ${needs.length ? `<h2 class="ao-h2">${esc(g('needsYou'))} <b>${needs.length}</b></h2><div class="ao-cols">${needs.map(findCard).join('')}</div>` : ''}
      <div class="ao-actions">${res.batchId ? `<button class="j-btn j-btn-ghost" id="ao-undo">${esc(g('undo'))}</button><button class="j-btn j-btn-ghost" id="ao-history">${esc(g('history'))}</button>` : ''}<span class="ao-spacer"></span>
        <button class="j-btn j-btn-ghost" id="ao-later">${esc(res.rebootRequired || ok ? g('later') : g('done'))}</button>
        ${res.rebootRequired ? `<button class="j-btn j-btn-primary ao-restart" id="ao-restart">${JylliIcons.svg('power-off')} ${esc(g('restartNow'))}</button>` : ''}</div></div>`)
    wireCards(r); wireTuner(r, true)
    r.querySelector('#ao-later').onclick = () => close(true)
    const rb = r.querySelector('#ao-restart'); if (rb) { rb.onclick = () => confirmRestart(); rb.focus() }
    const hb = r.querySelector('#ao-history'); if (hb) hb.onclick = () => { close(true); try { root.showPage('changelog') } catch {} }
    const ub = r.querySelector('#ao-undo'); if (ub) ub.onclick = () => undoRun(res.batchId, false)
  }

  async function confirmRestart() {
    const ok = await root.showConfirm({ title: g('rsTitle'), body: g('rsBody'), okText: g('restartNow'), okStyle: 'warning', icon: 'power-off' })
    if (ok) { await root.api.reboot() }
  }

  async function undoRun(batchId, force) {
    if (A.undoBusy) return
    const ok = await root.showConfirm({ title: g('undoTitle'), body: g('undoBody'), okText: g('undo'), okStyle: 'warning', icon: 'rotate-left' })
    if (!ok) return
    A.undoBusy = true
    const res = await root.api.aoUndo({ batchId, force: !!force }).catch(e => ({ ok: false, error: String(e) }))
    A.undoBusy = false
    if (res && res.ok) { root.toast(g('undoneT'), g('undoneM'), 'ok'); try { root.settings = await root.api.loadSettings() } catch {} close(true); return }
    if (res && res.conflict && !force) {
      const f = await root.showConfirm({ title: g('undoConflictT'), body: g('undoConflictB', { n: conflictCount(res) }), okText: g('undoForce'), okStyle: 'warning', icon: 'triangle-exclamation' })
      if (f) { A.undoBusy = false; return undoRunForce(batchId) }
      return
    }
    root.toast(g('undoFailT'), (res && res.error) || g('rGeneric'), 'err')
  }
  async function undoRunForce(batchId) {
    A.undoBusy = true
    const res = await root.api.aoUndo({ batchId, force: true }).catch(e => ({ ok: false, error: String(e) }))
    A.undoBusy = false
    if (res && res.ok) { root.toast(g('undoneT'), g('undoneM'), 'ok'); close(true) } else root.toast(g('undoFailT'), (res && res.error) || g('rGeneric'), 'err')
  }

  // ── scene 6: welcome back (after the restart) ──
  async function welcomeBack() {
    if (state.active) return
    const s = root.settings
    if (!s || !s.aom_pending_verify) return
    const v = await root.api.aoVerify().catch(() => null)
    if (!v || !v.pending) return
    if (!v.rebooted) {
      if (v.ageMs > 24 * 3600 * 1000) { root.api.aoDismissVerify(); return }
      if (v.rebootRequired && root.toast) root.toast(g('nudgeT'), g('nudgeM'), 'info', 9000)
      return
    }
    state.active = true; A = fresh(); A.verify = v
    const el = rootEl(); el.style.display = 'flex'; build(); void el.offsetWidth; el.classList.add('open')
    A.keydown = e => onKey(e); document.addEventListener('keydown', A.keydown, true)
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'ao-title')
    A.prevFocus = document.activeElement
    A.bench = await root.api.aoBenchGet().catch(() => null)
    if (!A) return
    renderWelcome(v)
    if (v.boot && v.boot.waiting) pollBoot()
  }

  function bootHtml(b) {
    if (!b) return ''
    if (b.waiting) return `<div class="ao-find"><div class="ao-find-t">${esc(g('bootTitle'))}</div><div class="ao-find-w">${esc(g('bootWaiting'))}</div></div>`
    if (b.unavailable) return `<div class="ao-find"><div class="ao-find-t">${esc(g('bootTitle'))}</div><div class="ao-find-w">${esc(g('bootUnavailable'))}</div></div>`
    const s = ms => (ms / 1000).toFixed(1) + ' s'
    return `<div class="ao-find"><div class="ao-find-t">${esc(g('bootTitle'))}</div>
      <div class="ao-boot">${b.beforeMs ? `<span class="from">${s(b.beforeMs)}</span><span>→</span>` : ''}<span class="to">${s(b.afterMs)}</span>${b.deltaMs != null ? `<small>${esc(g(b.deltaMs <= 0 ? 'bootFaster' : 'bootSlower', { s: (Math.abs(b.deltaMs) / 1000).toFixed(1) }))}</small>` : ''}</div></div>`
  }

  function renderWelcome(v) {
    setScene('welcome'); const p = v.persisted || { total: 0, same: 0, drifted: [] }
    A.reactor.phase('done'); A.reactor.level(1); A.reactor.center(`${p.same}/${p.total}`, g('stillLabel')); A.reactor.allModules('done'); A.reactor.scanning(false)
    live(g('wbLive'), '')
    const r = right(`<div class="ao-scene ao-enter">
      <div><div class="ao-eyebrow">${esc(g('wbEyebrow'))}</div><h1 class="ao-title">${esc(p.drifted.length ? g('wbTitleDrift') : g('wbTitle'))}</h1></div>
      <p class="ao-lead">${esc(g('wbLead', { same: p.same, total: p.total }))}</p>
      ${bootHtml(v.boot)}
      ${proofHtml()}
      ${A.bench && A.bench.before && !A.bench.after ? `<div class="ao-note">${JylliIcons.svg('gauge-high')}<span>${esc(g('bnPending'))}</span><button type="button" class="j-btn j-btn-primary j-btn-sm" id="ao-wb-measure">${esc(g('bnNow'))}</button></div>` : ''}
      ${(v.rows || []).length ? `<h2 class="ao-h2">${esc(g('beforeAfter'))}</h2><table class="ao-table"><thead><tr><th>${esc(g('metric'))}</th><th>${esc(g('before'))}</th><th>${esc(g('after'))}</th></tr></thead><tbody>${v.rows.map(rowHtml).join('')}</tbody></table>` : ''}
      ${p.drifted.length ? `<h2 class="ao-h2">${esc(g('drifted'))} <b>${p.drifted.length}</b></h2>${p.drifted.map(d => `<article class="ao-find"><div class="ao-find-t">${esc(driftName(d))}</div><div class="ao-find-w">${esc((d.items || []).join(', '))}</div></article>`).join('')}<div class="ao-muted">${esc(g('driftHint'))}</div>` : ''}
      <div class="ao-actions">${p.drifted.length ? `<button class="j-btn j-btn-ghost" id="ao-again">${esc(g('runAgain'))}</button>` : ''}<span class="ao-spacer"></span><button class="j-btn j-btn-primary" id="ao-wb-done">${esc(g('done'))}</button></div></div>`)
    r.querySelector('#ao-wb-done').onclick = async () => { await root.api.aoDismissVerify(); try { delete root.settings.aom_pending_verify } catch {} close(true) }
    const again = r.querySelector('#ao-again'); if (again) again.onclick = async () => { await root.api.aoDismissVerify(); try { delete root.settings.aom_pending_verify } catch {} close(true); setTimeout(() => open(), 300) }
    r.querySelector('#ao-wb-done').focus()
    const mn = r.querySelector('#ao-wb-measure'); if (mn) mn.onclick = async () => { await measure('after'); if (A) renderWelcome(A.verify || v) }
  }

  async function pollBoot() {
    for (let i = 0; i < 20 && A && A.scene === 'welcome'; i++) {
      await sleep(30000)
      if (!A || A.scene !== 'welcome') return
      const v = await root.api.aoVerify().catch(() => null)
      if (v && v.boot && !v.boot.waiting) { A.verify = v; renderWelcome(v); return }
    }
  }

  root.JylliAutoOpti = Object.assign({ open, close, welcomeBack, get active() { return state.active } }, pure)
  root.runAutoOpti = (o) => open(o)
})(typeof window !== 'undefined' ? window : globalThis)
