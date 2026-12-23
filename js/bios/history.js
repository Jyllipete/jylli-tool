'use strict'
// History: finished visits, BIOS versions seen, start time per boot, backups, writes and memory checks. Free to read;
// putting a backup back is a write and is Premium (checked again by the service).
;(function (root) {
  const P = root.JylliBiosPure
  const st = ctx => ctx.S.history

  async function enter(ctx) {
    const s = st(ctx)
    let r = null
    try { r = await ctx.api.bios2History() } catch (e) { r = null }
    s.data = r && r.ok ? r : null
    s.failed = !s.data
    ctx.repaint()
  }

  const block = (ctx, title, items, empty) => `<div class="bs-block"><h3 class="bs-h">${ctx.esc(title)}</h3>${items.length ? `<ul class="bs-log">${items.join('')}</ul>` : `<p class="nt-empty">${ctx.esc(empty || '—')}</p>`}</div>`

  function visit(ctx, v) {
    const { T, esc, fmtDate } = ctx
    const items = v.items.map(i => `<small>${esc(T('n_' + i.id))}: ${esc(T('res_' + i.result))}</small>`).join('')
    const speed = P.speedRows(v.speed).filter(r => r.dir === 'better' || r.dir === 'worse').map(r => `<small>${esc(T('sp_' + r.id))}: ${esc(T(r.dir === 'better' ? 'speedBetter' : 'speedWorse', { p: r.pct }))}</small>`).join('')
    const mem = v.mem ? `<small>${esc(T('memResult', { errors: v.mem.errors, mb: v.mem.mb }))}</small>` : ''
    return `<li><span>${esc(fmtDate(v.closed))}</span><span data-tone="${v.verdict === 'all' ? 'ok' : 'warn'}">${esc(T('verdict_' + v.verdict))}</span><div class="bs-sub">${items}${speed}${mem}</div></li>`
  }

  function render(slot, ctx) {
    const { T, esc, S, fmtDate, has } = ctx
    const s = st(ctx)
    if (s.failed) { slot.innerHTML = `<div class="bs-block bs-empty"><p>${esc(T('err_read_failed'))}</p><button type="button" class="nt-sec" data-act="reload">${esc(T('a_retry'))}</button></div>`; return }
    const d = s.data
    if (!d) { slot.innerHTML = '<div class="bs-sk"><i></i><i></i><i></i></div>'; return }
    const writable = !!(S.model && S.model.ok && S.model.writable && S.model.premium)
    const snaps = d.snapshots.map(n => `<li><span>${esc(fmtDate(n.ts))}</span><span>${esc(T(n.reason === 'restore' ? 'reason_restore' : 'reason_commit'))} · ${esc(T('changesN', { n: (n.changes || []).length }))}</span>${writable && n.intact ? `<button type="button" class="nt-sec sm" data-act="restore" data-id="${esc(n.id)}">${esc(T('restore'))}</button>` : n.intact ? '' : `<span class="bs-bad">${esc(T('err_snapshot_corrupt'))}</span>`}</li>`)
    const writes = d.writes.slice(0, 30).map(e => `<li><span>${esc(fmtDate(e.ts))}</span><span data-tone="${e.result === 'ok' ? 'ok' : 'warn'}">${esc(has('w_' + e.action) ? T('w_' + e.action) : e.action)} · ${esc(T('wres_' + (e.result === 'ok' || e.result === 'partial' ? e.result : 'failed')))}</span><div class="bs-sub">${(e.changes || []).map(c => `<small class="mono">${esc(c.name)}: ${esc(c.from)} → ${esc(c.to)}</small>`).join('')}</div></li>`)
    const boots = d.boots.map(b => `<li><span>${esc(fmtDate(b.boot))}</span><span class="mono">${esc(T('secondsVal', { s: P.seconds(b.postMs) }))}</span></li>`)
    const versions = d.versions.map(v => `<li><span class="mono">${esc(v.version)}</span><span>${esc(v.date || '')}</span><span class="bs-muted">${esc(fmtDate(v.seen))}</span></li>`)
    const mems = d.memchecks.map(r => `<li><span>${esc(fmtDate(r.at))}${r.old ? ` · ${esc(T('memOld'))}` : ''}</span><span class="mono" data-tone="${r.errors ? 'warn' : 'ok'}">${esc(T('memLine', { gb: P.gb(r.mb), passes: r.passes, errors: r.errors }))}</span></li>`)
    slot.innerHTML = [
      block(ctx, T('histVisits'), d.visits.map(v => visit(ctx, v)), T('histVisitsNone')),
      block(ctx, T('histStarts'), boots, T('histStartsNone')),
      block(ctx, T('histVersions'), versions),
      snaps.length || writable ? block(ctx, T('histSnaps'), snaps, T('histSnapsNone')) : '',
      writes.length ? block(ctx, T('histWrites'), writes) : '',
      mems.length ? block(ctx, T('histMem'), mems) : '',
    ].join('')
  }

  async function restore(ctx, id) {
    const n = st(ctx).data.snapshots.find(x => String(x.id) === String(id)); if (!n) return
    const rows = (n.changes || []).map(c => ({ name: c.name, from: c.to, to: c.from }))
    const typed = await ctx.confirmWrite({ title: ctx.T('restoreT', { when: ctx.fmtDate(n.ts) }), rows, typed: true })
    if (typed == null) return
    let r = null
    try { r = await ctx.api.bios2Restore({ id: n.id, typed }) } catch (e) { r = null }
    ctx.writeResult(r)
    await ctx.refresh(true)
    await enter(ctx)
  }

  async function act(name, t, ctx) {
    if (name === 'restore') await restore(ctx, t.dataset.id)
    else if (name === 'reload') await enter(ctx)
  }

  root.JylliBiosHistory = { render, enter, act }
})(typeof window !== 'undefined' ? window : globalThis)
