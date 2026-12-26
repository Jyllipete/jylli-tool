'use strict'
// The BIOS visit: choose, measure, take the list with you, restart, check. The plan, its stage and its results live in lib/bios
// (visit.js rules); this view only shows them and asks. Premium.
;(function (root) {
  const P = root.JylliBiosPure
  const STEPS = ['choose', 'measure', 'take', 'restart', 'back']

  const st = ctx => ctx.S.visit
  const rowOf = (ctx, id) => ctx.S.model.rows.find(r => r.id === id)
  const nameOf = (ctx, id) => ctx.T('n_' + id)

  function locked(ctx) {
    const { T, esc } = ctx
    return `<div class="bs-block bs-pro" data-sg-home><div><h3 class="bs-h">${root.JylliSign.tag('biosVisit', { press: true })} ${esc(T('proH'))}</h3><p>${esc(T('proL'))}</p></div><button type="button" class="nt-cta" data-sg-open="biosVisit">${root.JylliSign.mark('biosVisit', 'j-ic')}${esc(T('proGo'))}</button></div>`
  }

  function stepper(ctx, at) {
    const { T, esc } = ctx
    return `<ol class="bs-steps">${STEPS.map((s, i) => `<li data-state="${i < at ? 'done' : i === at ? 'now' : 'next'}"${i === at ? ' aria-current="step"' : ''}><b>${i < at ? JylliIcons.svg('check') : i + 1}</b><span>${esc(T('step_' + s))}</span></li>`).join('')}</ol>`
  }

  // ── step 1: choose ──
  function choices(ctx) {
    const m = ctx.S.model
    const preset = new Set(m.presets.flatMap(p => p.items))
    return m.rows.filter(r => r.visit && (r.state === 'do' || r.state === 'check' || preset.has(r.id)))
  }

  function picked(ctx) {
    const s = st(ctx)
    if (!s.pick) s.pick = new Set(choices(ctx).filter(r => r.state === 'do').map(r => r.id))
    return s.pick
  }

  function choose(ctx) {
    const { T, esc, S } = ctx
    const list = choices(ctx)
    if (!list.length) return `<div class="bs-block"><p class="nt-empty">${esc(T('chooseEmpty'))}</p></div>`
    const pick = picked(ctx)
    const n = list.filter(r => pick.has(r.id)).length
    return `<div class="bs-block">
      <p>${esc(T('chooseL'))}</p>
      <div class="bs-chips">${S.model.presets.map(p => `<button type="button" class="nt-chip" data-act="preset" data-id="${esc(p.id)}" aria-pressed="${p.items.length > 0 && p.items.length === n && p.items.every(i => pick.has(i))}"${p.items.length ? '' : ' disabled'} title="${p.items.length ? '' : esc(T('presetEmpty'))}">${esc(T('preset_' + p.id))}</button>`).join('')}</div>
      <ul class="bs-picks">${list.map(r => {
        const t = root.JylliBiosOverview.rowText(ctx, r)
        return `<li><label><input type="checkbox" class="jy-check" data-field="pick" data-id="${esc(r.id)}"${pick.has(r.id) ? ' checked' : ''}><span><b>${esc(t.name)}</b><small>${esc(t.why)}</small></span><em data-tone="${(P.LOOK[r.state] || P.LOOK.info)[0]}">${esc(t.value)}</em></label></li>`
      }).join('')}</ul>
      <div class="bs-actions"><button type="button" class="nt-cta" data-act="make"${n ? '' : ' disabled'}>${JylliIcons.svg('list-check')}${esc(T('a_makeList'))}</button></div>
    </div>`
  }

  // ── the list itself (on screen, on a sheet for the phone, and as text) ──
  function listItems(ctx) {
    const O = root.JylliBiosOverview
    return ctx.S.model.visit.items.map(i => {
      const row = rowOf(ctx, i.id)
      // the row as it was when the list was made, so the steps stay even if the reading has changed since
      const r = { ...(row || {}), id: i.id, state: i.before.state, variant: i.before.variant, vars: i.before.vars, step: row && row.step }
      const t = O.rowText(ctx, r)
      const lines = [t.how, ...O.whereLines(ctx, r)].filter(Boolean)
      for (const c of i.changes) lines.push(`${c.name}: ${c.toLabel}`)
      return { id: i.id, name: t.name, lines, applied: i.applied }
    })
  }

  function keyLines(ctx) {
    const k = ctx.S.model.keys || {}
    return [k.advanced && ctx.T('keyAdvanced', { key: k.advanced }), k.save && ctx.T('keySave', { key: k.save })].filter(Boolean)
  }

  function listText(ctx) {
    const { T } = ctx
    const f = ctx.S.model.facts
    return P.checklist({ title: T('sheetT'), board: f.board ? T('sheetBoard', { board: f.board }) : '', bios: f.biosVersion ? T('sheetBios', { v: f.biosVersion }) : '', keys: keyLines(ctx), items: listItems(ctx) })
  }

  const listHtml = (ctx, big) => {
    const keys = keyLines(ctx)
    return `<ol class="bs-list${big ? ' bs-big' : ''}">${listItems(ctx).map(i => `<li><b>${ctx.esc(i.name)}</b>${i.lines.map(l => `<p>${ctx.esc(l)}</p>`).join('')}${i.applied ? `<p class="bs-tag">${JylliIcons.svg('check')}${ctx.esc(ctx.T('committedT'))}</p>` : ''}</li>`).join('')}</ol>${keys.length ? `<p class="bs-muted">${keys.map(ctx.esc).join(' ')}</p>` : ''}`
  }

  // ── speed before / after ──
  function speedControls(ctx, phase) {
    const { T, esc } = ctx
    const s = st(ctx)
    if (s.run && s.run.phase === phase) {
      return `<div class="bs-prog"><div class="bs-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${s.run.pct}"><i style="--p:${s.run.pct / 100}"></i></div><span role="status">${esc(T('measureRunning', { p: s.run.pct }))}</span><button type="button" class="nt-sec sm" data-act="speedCancel">${esc(T('a_cancel'))}</button></div>`
    }
    const v = ctx.S.model.visit
    const have = phase === 'before' ? v.speedBefore : v.speedAfter
    const err = s.speedError ? `<p class="bs-bad" role="alert">${esc(T(s.speedError === 'game' ? 'measureGame' : 'measureFail'))}</p>` : ''
    return `${have && phase === 'before' ? `<p class="bs-tag">${JylliIcons.svg('check')}${esc(T('measureDone'))}</p>` : ''}
      <div class="bs-actions"><button type="button" class="nt-sec" data-act="speed" data-id="${phase}">${JylliIcons.svg('stopwatch')}${esc(T(have ? 'a_speedAgain' : phase === 'before' ? 'a_speedBefore' : 'a_speedAfter'))}</button></div>${err}`
  }

  // what the reader must know before trusting the figures
  function speedNotes(ctx) {
    const { T, esc } = ctx
    const v = ctx.S.model.visit
    if (!v.speedBefore) return ''
    const notes = [!v.speedRelevant && 'speedNotThis', v.speedCaveat === 'early' && 'speedEarly', v.speedCaveat === 'noisy' && 'speedNoisy', v.settling && 'speedWait']
    return notes.filter(Boolean).map(k => `<p class="bs-muted" role="status">${esc(T(k))}</p>`).join('')
  }

  function speedTable(ctx) {
    const { T, esc } = ctx
    const rows = P.speedRows(ctx.S.model.visit.speed)
    if (!rows.length) return ''
    return `<table class="bs-table"><tbody>${rows.map(r => `<tr><th scope="row">${esc(T('sp_' + r.id))}</th><td class="mono">${esc(r.before)} → ${esc(r.after)}</td><td data-dir="${r.dir}">${esc(r.dir === 'unsure' ? T('speedUnsure') : r.dir === 'same' ? T('speedSame') : T(r.dir === 'better' ? 'speedBetter' : 'speedWorse', { p: r.pct }))}</td></tr>`).join('')}</tbody></table>`
  }

  // ── steps 2-4 ──
  function prepare(ctx) {
    const { T, esc, S } = ctx
    const m = S.model, v = m.visit, s = st(ctx)
    const toApply = v.items.filter(i => i.changes.length && !i.applied)
    return `<div class="bs-block"><h3 class="bs-h">${esc(T('step_measure'))}</h3><p>${esc(T('measureL'))}</p>${speedControls(ctx, 'before')}</div>
      <div class="bs-block"><h3 class="bs-h">${esc(T('step_take'))}</h3><p>${esc(T('takeL'))}</p>${listHtml(ctx)}
        <div class="bs-actions"><button type="button" class="nt-sec" data-act="phone">${JylliIcons.svg('mobile-screen')}${esc(T('a_phone'))}</button><button type="button" class="nt-sec" data-act="save">${JylliIcons.svg('floppy-disk')}${esc(T('a_save'))}</button></div></div>
      ${m.writable && toApply.length ? `<div class="bs-block"><h3 class="bs-h">${esc(T('a_apply'))}</h3><p>${esc(T('applyL'))}</p><div class="bs-actions"><button type="button" class="nt-sec" data-act="apply"${s.busy ? ' disabled' : ''}>${JylliIcons.svg('pen-to-square')}${esc(T('a_apply'))}</button></div></div>` : ''}
      <div class="bs-block"><h3 class="bs-h">${esc(T('step_restart'))}</h3>
        <p>${esc(T(m.uefi === false ? 'restartUefi' : v.stage === 'waiting' ? 'restartAsked' : 'restartL'))}</p>
        ${s.restartFailed ? `<p class="bs-bad" role="alert">${esc(T('restartFail'))}</p>` : ''}
        <div class="bs-actions">${m.uefi === false ? '' : `<button type="button" class="nt-cta" data-act="restart">${JylliIcons.svg('power-off')}${esc(T('a_restart'))}</button>`}<button type="button" class="nt-link" data-act="discard">${esc(T('a_discard'))}</button></div></div>`
  }

  // ── step 5 ──
  function back(ctx) {
    const { T, esc, S } = ctx
    const v = S.model.visit, s = st(ctx)
    const res = v.results.items.map(i => {
      const tone = i.result === 'applied' ? 'ok' : i.result === 'not' ? 'warn' : 'idle'
      const icon = i.result === 'applied' ? 'check' : i.result === 'not' ? 'xmark' : 'circle-question'
      const row = rowOf(ctx, i.id)
      return `<li data-tone="${tone}">${JylliIcons.svg(icon)}<b>${esc(nameOf(ctx, i.id))}</b><span>${esc(row ? root.JylliBiosOverview.rowText(ctx, row).value : '')}</span><em>${esc(T('res_' + i.result))}</em></li>`
    }).join('')
    const since = s.since === undefined ? '' : s.since === null ? T('sinceFail') : s.since.count ? T('sinceSome', { n: s.since.count, hw: s.since.hardware }) : T('sinceNone')
    return `<div class="bs-block"><ul class="bs-results">${res}</ul></div>
      <div class="bs-block"><h3 class="bs-h">${esc(T('speedH'))}</h3>${speedNotes(ctx)}${speedTable(ctx)}${v.speedBefore ? speedControls(ctx, 'after') : `<p class="bs-muted">${esc(T('speedNone'))}</p>`}</div>
      ${v.memory ? `<div class="bs-block"><h3 class="bs-h">${esc(T('memH'))}</h3><p>${esc(v.mem ? T('memResult', { errors: v.mem.errors, mb: v.mem.mb }) : T('memL'))}</p><div class="bs-actions"><button type="button" class="nt-sec" data-act="memory">${JylliIcons.svg('memory')}${esc(T('a_memory'))}</button></div></div>` : ''}
      <div class="bs-block"><h3 class="bs-h">${esc(T('sinceH'))}</h3>${since ? `<p role="status"${s.since && s.since.count ? ' class="bs-bad"' : ''}>${esc(since)}</p>` : ''}<div class="bs-actions"><button type="button" class="nt-sec" data-act="since"${s.sinceBusy ? ' disabled' : ''}>${JylliIcons.svg(s.sinceBusy ? 'spinner' : 'magnifying-glass')}${esc(T('a_since'))}</button></div></div>
      <div class="bs-block"><div class="bs-actions"><button type="button" class="nt-cta" data-act="done">${JylliIcons.svg('check')}${esc(T('a_done'))}</button></div></div>`
  }

  function render(slot, ctx) {
    const m = ctx.S.model
    if (!m || !m.ok || m.isVM) { slot.innerHTML = m && m.isVM ? `<div class="bs-block"><p class="nt-empty">${ctx.esc(ctx.T('l_vm'))}</p></div>` : ''; return }
    if (!m.premium) { slot.innerHTML = locked(ctx); return }
    const v = m.visit
    slot.innerHTML = stepper(ctx, P.visitStep(v)) + (!v ? choose(ctx) : v.stage === 'back' ? back(ctx) : prepare(ctx))
  }

  // ── actions ──
  const call = async (ctx, req) => { try { return await ctx.api.bios2Visit(req) } catch (e) { return null } }

  async function startSpeed(ctx, phase) {
    const s = st(ctx)
    if (s.run) return
    s.speedError = null; s.run = { phase, pct: 0 }; ctx.repaint()
    let r = null
    try { r = await ctx.api.cpumem2SpeedStart() } catch (e) { r = null }
    if (!r || !r.ok) { s.run = null; s.speedError = (r && r.error) || 'x'; ctx.repaint() }
  }

  /** Progress and end of the speed check (the same one CPU & Memory runs); only a run started here is kept. */
  async function onSpeed(msg, ctx) {
    const s = ctx.S.visit
    if (!s.run || !msg) return
    if (!msg.done) {
      const phases = ['cores', 'hold', 'copy', 'latency']
      const at = Math.max(0, phases.indexOf(msg.phase))
      const pct = Math.min(99, Math.round((at + (msg.n ? (msg.i - 1) / msg.n : 0)) / phases.length * 100))
      if (pct > s.run.pct) { s.run.pct = pct; if (ctx.S.view === 'visit') ctx.repaint() }
      return
    }
    const phase = s.run.phase
    s.run = null
    if (msg.ok) await call(ctx, { action: 'speed', phase })
    else if (msg.error !== 'cancelled') s.speedError = msg.error || 'x'
    await ctx.refresh(false)
  }

  async function restart(ctx) {
    const { T, esc } = ctx
    const sheet = ctx.sheet(`<header class="nt-sheet-h"><h3>${esc(T('restartConfirmT'))}</h3><p>${esc(T('restartConfirmS'))}</p></header>
      <footer class="nt-sheet-f"><button type="button" class="nt-sec" data-close>${esc(T('a_cancel'))}</button><button type="button" class="nt-cta" data-go>${JylliIcons.svg('power-off')}${esc(T(root.JylliFriction && root.JylliFriction.holdToApply() ? 'a_restartHold' : 'a_restart'))}</button></footer>`, T('restartConfirmT'))
    const go = sheet.wrap.querySelector('[data-go]')
    const run = () => ctx.closeSheet(true)
    if (root.JylliHold) root.JylliHold.attach(go, 650, run)
    go.addEventListener('click', () => { if (!(root.JylliFriction && root.JylliFriction.holdToApply())) run() })
    go.focus()
    if (!(await sheet.p)) return
    let r = null
    try { r = await ctx.api.bios2Restart({ toBios: true, confirm: true }) } catch (e) { r = null }
    st(ctx).restartFailed = !r || !r.ok
    await ctx.refresh(false)
  }

  async function apply(ctx) {
    const { T, Tn } = ctx
    const m = ctx.S.model, v = m.visit
    const changes = v.items.filter(i => !i.applied).flatMap(i => i.changes)
    if (!changes.length) return
    const rows = changes.map(c => ({ name: c.name, from: '', to: c.toLabel }))
    const typed = await ctx.confirmWrite({ title: Tn('commitT', rows.length), rows, typed: true })
    if (typed == null) return
    st(ctx).busy = true; ctx.repaint()
    let r = null
    try { r = await ctx.api.bios2Commit({ engine: m.engine, changes: changes.map(c => ({ id: c.id, value: c.value })), typed }) } catch (e) { r = null }
    st(ctx).busy = false
    ctx.writeResult(r)
    await ctx.refresh(true)
    ctx.loadTrial()
  }

  async function save(ctx) {
    let r = null
    try { r = await ctx.api.bios2SaveList({ text: listText(ctx) }) } catch (e) { r = null }
    if (r && r.ok) ctx.toast(ctx.T('a_save'), r.path || '', 'ok')
    else if (!r || r.error !== 'cancelled') ctx.toast(ctx.errText(r && r.error), '', 'err')
  }

  function phone(ctx) {
    const { T, esc } = ctx
    ctx.sheet(`<header class="nt-sheet-h"><h3>${esc(T('sheetT'))}</h3><p>${esc([ctx.S.model.facts.board, ctx.S.model.facts.biosVersion].filter(Boolean).join(' · '))}</p></header>${listHtml(ctx, true)}
      <footer class="nt-sheet-f"><button type="button" class="nt-cta" data-close>${esc(T('a_close'))}</button></footer>`, T('sheetT'))
  }

  async function since(ctx) {
    const s = st(ctx)
    s.sinceBusy = true; ctx.repaint()
    const r = await call(ctx, { action: 'since' })
    s.sinceBusy = false; s.since = r && r.ok ? r : null
    ctx.repaint()
  }

  async function close(ctx, discard) {
    await call(ctx, { action: 'close', discard })
    ctx.S.visit = {}
    await ctx.refresh(false)
  }

  async function act(name, t, ctx) {
    const s = st(ctx)
    switch (name) {
      case 'preset': { const p = ctx.S.model.presets.find(x => x.id === t.dataset.id); if (p) { s.pick = new Set(p.items); ctx.repaint() } break }
      case 'make': if (await ctx.planVisit([...picked(ctx)])) s.pick = null; break
      case 'phone': phone(ctx); break
      case 'save': await save(ctx); break
      case 'speed': await startSpeed(ctx, t.dataset.id); break
      case 'speedCancel': try { await ctx.api.cpumem2SpeedCancel() } catch (e) { /* already over */ } s.run = null; ctx.repaint(); break
      case 'restart': await restart(ctx); break
      case 'apply': await apply(ctx); break
      case 'discard': await close(ctx, true); break
      case 'done': await close(ctx, false); break
      case 'memory': ctx.show('memory'); break
      case 'since': await since(ctx); break
      default: break
    }
  }

  function input(t, ctx, type) {
    if (t.dataset.field !== 'pick' || type !== 'change') return
    const pick = picked(ctx)
    if (t.checked) pick.add(t.dataset.id); else pick.delete(t.dataset.id)
    ctx.repaint()
  }

  root.JylliBiosVisit = { render, act, input, onSpeed }
})(typeof window !== 'undefined' ? window : globalThis)
