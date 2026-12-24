'use strict'
// Simple mode "Speed up": the list of areas, and "Make my PC faster" over the Auto-Optimize engine. It asks for Maximum mode (the engine
// lowers it to Safe on a free account) and never sends a typed confirmation, so nothing that lowers Windows protection can run from here.
;(function (root) {
  if (typeof document === 'undefined') return
  const { T, plain, esc, btn, card, call, list, tiles, loading, screen, premium, premiumTag } = root.JylliSimpleKit

  const AREAS = ['sm-windows', 'sm-cpu', 'sm-gpu', 'sm-power', 'sm-net']
  // Auto-Optimize module -> the plain heading its changes are listed under.
  const GROUP = { games: 'games', fivem: 'games', display: 'screen', gpu: 'screen', power: 'power', windows: 'windows', input: 'windows', network: 'internet', startup: 'startup', storage: 'files', cleanup: 'files' }
  /** The only request the screen ever sends to plan or run. expertOk stays empty: that is what keeps protection on. */
  const request = (scanId, useCase) => ({ scanId, useCase, intensity: 'max', expertOk: [] })

  const g = (k, v) => root.tG('autoOpti', k, v)
  const title = f => plain('f_' + f.id, f.vars || {}) || g(f.titleKey, f.vars || {})

  // Kept outside the screen: a run goes on while the user looks elsewhere, and coming back shows where it is.
  const M = { state: 'start', paint: () => {} }
  const reset = () => { for (const k of Object.keys(M)) if (k !== 'paint') delete M[k]; M.state = 'start' }

  async function look() {
    M.state = 'looking'; M.problem = null; M.paint()
    const s = await call(() => root.api.aoScan({}))
    if (!s || !s.ok) return fail(s && s.reason)
    if (!s.profile.admin) { M.state = 'admin'; return M.paint() }
    const r = await call(() => root.api.aoPlan(request(s.scanId, s.useCase)))
    if (!r || !r.ok) return fail(r && r.reason)
    M.scanId = s.scanId; M.useCase = r.useCase; M.findings = r.findings; M.plan = r.plan
    M.state = 'plan'; M.paint()
  }

  function fail(reason) {
    M.state = 'failed'
    M.problem = reason === 'game-running' ? T('gameB') : reason === 'run-active' || reason === 'already-running' ? T('boostBusy') : reason === 'restore-point-failed' ? T('boostNoSafety') : T('failedB')
    M.paint()
  }

  const findingOf = id => (M.findings || []).find(f => f.id === id)
  const stepName = step => { const f = findingOf(step.findingId); return f ? title(f) : step.stepId }

  function onEvent(ev) {
    if (ev.phase === 'restore-point') M.now = ev.state === 'done' ? '' : T('safeWorking')
    else if (ev.phase === 'step-start') { const s = M.plan.steps.find(x => x.stepId === ev.stepId); M.now = s ? stepName(s) : '' }
    else if (ev.phase === 'step-done') M.done = (M.done || 0) + 1
    else if (ev.phase === 'confirm-request') { M.confirm = ev; tick() }
    else if (ev.phase === 'done') M.confirm = null
    M.paint()
  }
  // The screen-refresh question counts down; the engine goes back by itself when nobody answers.
  let timer = null
  function tick() {
    clearInterval(timer)
    timer = setInterval(() => {
      if (!M.confirm || Date.now() >= M.confirm.deadline) { clearInterval(timer); M.confirm = null }
      M.paint()
    }, 500)
  }

  async function go() {
    M.state = 'running'; M.done = 0; M.now = ''; M.confirm = null; M.paint()
    const off = root.api.onAoEvent(onEvent)
    const r = await call(() => root.api.aoRun(request(M.scanId, M.useCase)))
    try { off() } catch (e) { /* already gone */ }
    clearInterval(timer)
    M.confirm = null
    if (!r || r.aborted || (r.ok === false && !r.results)) return fail(r && r.reason)
    M.result = r; M.state = 'done'
    try { root.settings = await root.api.loadSettings() } catch (e) { /* the next start reads it */ }
    M.paint()
  }

  const manualList = () => (M.findings || []).filter(f => f.kind === 'manual').map(title)
  const manualCard = () => { const l = manualList(); return l.length ? card(T('manualT'), T('manualB'), '', { icon: 'circle-question', extra: list(l) }) : '' }

  function planHtml() {
    const ids = M.plan.selected, chosen = ids.map(findingOf).filter(Boolean)
    if (!chosen.length) return card(T('boostNoneT'), T('boostNoneB'), btn('look', T('checkAgain')), { icon: 'circle-check', cls: 'sm-hero sm-ok' }) + manualCard()
    const groups = new Map()
    for (const f of chosen) { const k = GROUP[f.module] || 'windows'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(title(f) + (f.undoable === false ? ' (' + T('noUndo') + ')' : '')) }
    const body = [...groups].map(([k, l]) => `<h4 class="sm-h4">${esc(T('grp_' + k))}</h4>${list(l)}`).join('')
    const notes = [M.plan.rebootRequired ? T('boostRestart') : '', T('boostSafety')].filter(Boolean).map(n => `<p class="sm-note">${esc(n)}</p>`).join('')
    const more = premium() ? '' : `<p class="sm-note">${esc(T('boostMore'))} ${premiumTag()}</p>`
    return card(T('boostPlanT', { n: chosen.length }), T('boostPlanB'), btn('go', T('runGo'), { primary: true, big: true, icon: 'rocket' }) + btn('again', T('notNow')), { icon: 'rocket', cls: 'sm-hero', extra: body + notes + more }) + manualCard()
  }

  function doneHtml() {
    const r = M.result, bad = (r.results || []).filter(x => x.status === 'failed' || x.status === 'partial' || x.status === 'skipped')
    const ok = (r.results || []).filter(x => x.status === 'ok').length
    const names = bad.map(x => { const s = M.plan.steps.find(y => y.stepId === x.stepId); return s ? stepName(s) : x.stepId })
    const undo = M.undone ? '' : btn('undo-all', T('undoAll'), { icon: 'rotate-left' })
    const main = M.undone
      ? card(T('undoneT'), T('boostUndone'), btn('again', T('close')), { icon: 'rotate-left', cls: 'sm-hero' })
      : card(T('boostDoneT', { n: ok }), r.rebootRequired ? T('st_rebootB') : T('boostDoneB'), undo, { icon: 'circle-check', cls: 'sm-hero sm-ok' })
    return main + (names.length ? card(T('partT'), T('boostSkipped'), '', { icon: 'triangle-exclamation', extra: list(names) }) : '') + manualCard()
  }

  const view = {
    html() {
      if (M.state === 'looking') return loading(T('looking'))
      if (M.state === 'admin') return card(T('adminT'), T('adminB'), btn('admin', T('adminGo'), { primary: true, icon: 'lock' }), { icon: 'lock', cls: 'sm-hero' })
      if (M.state === 'failed') return card(T('failedT'), M.problem, btn('look', T('retry'), { primary: true }), { icon: 'triangle-exclamation' })
      if (M.state === 'plan') return planHtml()
      if (M.state === 'done') return doneHtml()
      if (M.state === 'running') {
        const total = M.plan.steps.length
        const q = M.confirm ? card(T('seeT'), T('seeB', { to: M.confirm.to, s: Math.max(0, Math.ceil((M.confirm.deadline - Date.now()) / 1000)) }), btn('keep', T('seeKeep'), { primary: true, big: true }) + btn('revert', T('seeBack')), { icon: 'display', cls: 'sm-hero sm-ask' }) : ''
        return q + loading(T('boostRunning', { n: Math.min(M.done + 1, total), total }) + (M.now ? ' · ' + M.now : ''))
      }
      return card(T('boostT'), T('boostB'), btn('look', T('boostGo'), { primary: true, big: true, icon: 'rocket' }), { icon: 'rocket', cls: 'sm-hero' })
    },
    acts: {
      look: () => look(),
      again: ({ paint }) => { reset(); paint() },
      go: () => go(),
      keep: () => answer(true),
      revert: () => answer(false),
      async admin() {
        if (await root.JylliSimpleKit.ask({ title: T('adminT'), body: esc(T('adminAsk')), okText: T('adminGo'), okStyle: 'warning', icon: 'lock' })) root.api.relaunchAdmin()
      },
      async 'undo-all'() {
        if (!(await root.JylliSimpleKit.ask({ title: T('undoAll'), body: esc(T('undoAsk')), okText: T('undo'), okStyle: 'warning', icon: 'rotate-left' }))) return
        const r = await call(() => root.api.aoUndo({ batchId: M.result.batchId }))
        if (!r || !r.ok) return root.JylliSimpleKit.failedToast(T('undoFailB'))
        M.undone = true
        try { root.settings = await root.api.loadSettings() } catch (e) { /* the next start reads it */ }
        M.paint()
      },
    },
  }
  function answer(keep) {
    if (!M.confirm) return
    root.api.aoConfirm({ stepId: M.confirm.stepId, keep })
    M.confirm = null; clearInterval(timer); M.paint()
  }

  root.JylliSimple.register('sm-boost', c => {
    if (M.state === 'done' || M.state === 'failed') reset()
    screen(c, 'sm-boost', Object.assign({}, view, { load: ({ paint }) => { M.paint = paint; paint() } }))
  })

  // ── The Speed up page ──
  root.JylliSimple.register('sm-speed', c => screen(c, 'sm-speed', {
    html: () => card(T('boostT'), T('boostB'), btn('open', T('boostGo'), { id: 'sm-boost', primary: true, big: true, icon: 'rocket' }), { icon: 'rocket', cls: 'sm-hero', tour: 'sm-boost' })
      + `<p class="sm-lead">${esc(T('areasLead'))}</p>` + `<div data-tour="sm-areas">${tiles(AREAS)}</div>`,
    acts: {},
  }))

  root.JylliSimple.BOOST = { request, GROUP, AREAS }
})(typeof window !== 'undefined' ? window : globalThis)
