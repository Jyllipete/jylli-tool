'use strict'
// Memory check: patterns written to free memory from every thread and read back (lib/bios/memcheck.js). An error proves a problem;
// a clean run proves nothing more than what was tested, and the view says so. Premium.
;(function (root) {
  const P = root.JylliBiosPure
  const SIZES = ['quick', 'half', 'most']
  const PASSES = [1, 3, 10]

  const st = ctx => {
    const s = ctx.S.memory
    if (!s.size) Object.assign(s, { size: 'half', passes: 3, plan: null, run: null, last: null, error: null, runs: [] })
    return s
  }

  async function enter(ctx) {
    const m = ctx.S.model
    if (!m || !m.ok || !m.premium) return
    const s = st(ctx)
    let plan = null, hist = null
    try { plan = await ctx.api.bios2Mem({ action: 'plan' }) } catch (e) { plan = null }
    try { hist = await ctx.api.bios2History() } catch (e) { hist = null }
    s.plan = plan && plan.ok ? plan : null
    s.runs = hist && hist.ok ? hist.memchecks : []
    if (m.memRunning && !s.run) s.run = { mb: null, pct: 0, errors: 0 }
    ctx.repaint()
  }

  const seg = (name, items, value, label) => `<div class="bs-chips" role="group" aria-label="${label}">${items.map(i => `<button type="button" class="nt-chip" data-act="${name}" data-id="${i.id}" aria-pressed="${i.id === value}"${i.off ? ' disabled' : ''}>${i.label}</button>`).join('')}</div>`

  const runLine = (ctx, r) => `<li><span>${ctx.esc(ctx.fmtDate(r.at))}${r.old ? ` · ${ctx.esc(ctx.T('memOld'))}` : ''}</span><span class="mono" data-tone="${r.errors ? 'warn' : 'ok'}">${ctx.esc(ctx.T('memLine', { gb: P.gb(r.mb), passes: r.passes, errors: r.errors }))}</span></li>`

  function render(slot, ctx) {
    const { T, esc, S } = ctx
    const m = S.model
    if (!m || !m.ok || m.isVM) { slot.innerHTML = m && m.isVM ? `<div class="bs-block"><p class="nt-empty">${esc(T('l_vm'))}</p></div>` : ''; return }
    if (!m.premium) { slot.innerHTML = `<div class="bs-block bs-pro" data-sg-home><div><h3 class="bs-h">${root.JylliSign.tag('memCheck', { press: true })} ${esc(T('proH'))}</h3><p>${esc(T('proL'))}</p></div><button type="button" class="nt-cta" data-sg-open="memCheck">${root.JylliSign.mark('memCheck', 'j-ic')}${esc(T('proGo'))}</button></div>`; return }
    const s = st(ctx)
    const size = k => (s.plan && s.plan.sizes[k]) || 0
    const noRoom = s.plan && !size(s.size)
    let body
    if (s.run) {
      body = `<div class="bs-prog"><div class="bs-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${s.run.pct}"><i style="--p:${s.run.pct / 100}"></i></div>
        <span role="status">${esc(T('memRunning', { gb: s.run.mb ? P.gb(s.run.mb) : '…', p: s.run.pct }))}</span>${s.run.errors ? `<b class="bs-bad">${esc(T('memErrorsSoFar', { n: s.run.errors }))}</b>` : ''}
        <button type="button" class="nt-sec sm" data-act="cancel">${esc(T('a_cancel'))}</button></div>`
    } else {
      body = `<div class="bs-field"><span class="bs-k">${esc(T('memSize'))}</span>${seg('size', SIZES.map(k => ({ id: k, off: !!(s.plan && !size(k)), label: esc(T('size_' + k)) + (size(k) ? ` <span class="mono">${esc(T('sizeGB', { gb: P.gb(size(k)) }))}</span>` : '') })), s.size, esc(T('memSize')))}</div>
        <div class="bs-field"><span class="bs-k">${esc(T('memPasses'))}</span>${seg('passes', PASSES.map(n => ({ id: n, label: esc(T('passesN', { n })) })), s.passes, esc(T('memPasses')))}</div>
        ${s.error ? `<p class="bs-bad" role="alert">${esc(T(s.error === 'game' ? 'memGame' : s.error === 'no_room' ? 'memNoRoom' : 'memFailS'))}</p>` : noRoom ? `<p class="bs-bad">${esc(T('memNoRoom'))}</p>` : ''}
        <div class="bs-actions"><button type="button" class="nt-cta" data-act="start"${noRoom ? ' disabled' : ''}>${JylliIcons.svg('play')}${esc(T('memStart'))}</button></div>`
    }
    const l = s.last
    const result = !s.run && l ? `<div class="bs-block bs-verdict" data-tone="${l.errors ? 'warn' : 'ok'}" role="status">${JylliIcons.svg(l.errors ? 'triangle-exclamation' : 'circle-check')}<div><h3 class="bs-h">${esc(l.errors ? T('memBadT', { n: l.errors }) : T('memOkT'))}</h3><p>${esc(l.errors ? T('memBadS') : T('memOkS', { gb: P.gb(l.mb), passes: l.passes, secs: l.seconds }))}</p></div></div>` : ''
    slot.innerHTML = `${result}<div class="bs-block"><h3 class="bs-h">${esc(T('memT'))}</h3><p>${esc(T('memL'))}</p><p class="bs-muted">${esc(T('memHonest'))}</p>${body}</div>
      ${s.runs.length ? `<div class="bs-block"><h3 class="bs-h">${esc(T('memPrev'))}</h3><ul class="bs-log">${s.runs.slice(0, 8).map(r => runLine(ctx, r)).join('')}</ul></div>` : ''}`
  }

  /** Events from the running check: progress, then one final message. */
  async function onEvent(msg, ctx) {
    const s = st(ctx)
    if (!msg) return
    if (!msg.done) {
      if (!s.run) s.run = { mb: null, pct: 0, errors: 0 }
      if (msg.phase === 'start') s.run.mb = msg.mb
      else { s.run.pct = Math.min(99, Math.round(msg.i / msg.n * 100)); s.run.errors = msg.errors }
      if (ctx.S.view === 'memory') ctx.repaint()
      return
    }
    s.run = null
    if (msg.ok) { s.last = msg; s.error = null }
    else s.error = msg.error === 'cancelled' ? null : msg.error
    await enter(ctx)
    ctx.refresh(false)
  }

  async function act(name, t, ctx) {
    const s = st(ctx)
    if (name === 'size') { s.size = t.dataset.id; s.error = null; ctx.repaint() }
    else if (name === 'passes') { s.passes = Number(t.dataset.id); ctx.repaint() }
    else if (name === 'start') {
      s.error = null; s.last = null; s.run = { mb: null, pct: 0, errors: 0 }; ctx.repaint()
      let r = null
      try { r = await ctx.api.bios2Mem({ action: 'start', size: s.size, passes: s.passes }) } catch (e) { r = null }
      if (!r || !r.ok) { s.run = null; s.error = (r && (r.error || r.reason)) || 'x' } else if (s.run) s.run.mb = r.mb
      ctx.repaint()
    } else if (name === 'cancel') {
      try { await ctx.api.bios2Mem({ action: 'cancel' }) } catch (e) { /* already over */ }
      s.run = null; ctx.repaint()
    }
  }

  root.JylliBiosMemory = { render, enter, act, onEvent }
})(typeof window !== 'undefined' ? window : globalThis)
