'use strict'
// All settings from an ASUS BIOS export: how to make the file, what it is a picture of, and what changed between two of them.
// Read-only and dated everywhere: these are never this PC's current readings. The list itself is drawn by settings.js.
;(function (root) {
  const STEPS = ['imStep1', 'imStep2', 'imStep3', 'imStep4']
  // card ids (lib/bios/knowledge.js) whose explanation is filed under another row id
  const WHY = { memprofile: 'memory-profile', turbo: 'boost' }

  const st = ctx => ctx.S.settings
  const button = (ctx, cls, act, icon, label) => `<button type="button" class="${cls}" data-act="${act}">${JylliIcons.svg(icon)}${ctx.esc(ctx.T(label))}</button>`
  const errorLine = ctx => (st(ctx).impError ? `<p class="bs-bad" role="alert">${ctx.esc(ctx.errText(st(ctx).impError))}</p>` : '')
  const when = (ctx, d) => (d.date ? ctx.T(d.dateFrom === 'export' ? 'imDateExport' : 'imDateFile', { date: ctx.fmtDate(d.date) }) : ctx.T('imDateNone'))

  /** Before anything is imported. `extra` = the other way in (SCEWIN), when this PC offers it. */
  function emptyHtml(ctx, extra) {
    const { T, esc } = ctx
    return `<div class="bs-block bs-empty">${JylliIcons.svg('folder-open')}<h3 class="bs-h">${esc(T('imT'))}</h3><p>${esc(T('imS'))}</p>
      <ol class="bs-list bs-steplist">${STEPS.map(k => `<li><p>${esc(T(k))}</p></li>`).join('')}</ol>${errorLine(ctx)}
      <div class="bs-actions">${button(ctx, 'nt-cta', 'imOpen', 'folder-open', 'imButton')}${extra ? button(ctx, 'nt-sec', 'import', 'folder-open', 'setImport') : ''}</div></div>`
  }

  function stripHtml(ctx) {
    const { T, esc, S } = ctx
    const d = S.model.imported, mm = d.mismatch
    const warns = []
    if (mm.board === 'different') warns.push(T('imOtherBoard', { file: d.board, pc: mm.pcBoard }))
    else if (mm.board === 'unknown') warns.push(T('imBoardUnknown'))
    if (mm.bios === 'different') warns.push(T('imOtherBios', { file: d.biosVersion, pc: mm.pcBiosVersion }))
    else if (mm.bios === 'unknown') warns.push(T('imBiosUnknown'))
    const facts = [when(ctx, d), d.biosVersion && T('imBios', { v: d.biosVersion }), d.board].filter(Boolean)
    return `<div class="bs-import">
      <p><b>${esc(T('imFromFile'))}</b> ${esc(T('imAsOf'))}</p><p class="bs-muted">${esc(facts.join(' · '))}</p>
      ${warns.map(w => `<p class="bs-note bs-warnline">${JylliIcons.svg('triangle-exclamation')}<span>${esc(w)}</span></p>`).join('')}${errorLine(ctx)}
      <div class="bs-actions">${S.model.canImportAsus ? button(ctx, 'nt-sec', 'imOpen', 'folder-open', 'imAgain') : ''}${d.hasPrevious ? button(ctx, 'nt-sec', 'imCompare', 'rotate-left', 'imCompare') : ''}<button type="button" class="nt-link" data-act="imRemove">${esc(T('imRemove'))}</button></div></div>`
  }

  function rowHtml(ctx, x, open) {
    const { T, esc, has } = ctx
    const why = x.card && `w_${WHY[x.card] || x.card}`
    return `<li class="bs-set">
      <div class="bs-set-h"><button type="button" class="bs-set-n" data-act="open" data-id="${esc(x.key)}" aria-expanded="${open}">${JylliIcons.svg(open ? 'chevron-down' : 'chevron-right')}<span>${esc(x.name)}</span></button><span class="bs-set-c mono">${esc(x.current === '' ? T('imNoValue') : x.current)}</span></div>
      ${open ? `<div class="bs-set-b">${x.path && x.path.length ? `<p class="bs-muted">${esc(x.path.join('  ›  '))}</p>` : ''}<p>${esc(why && has(why) ? T(why) : T('imNoWhy'))}</p></div>` : ''}</li>`
  }

  /** Reads the stored import when the page does not have this one yet. */
  async function load(ctx) {
    const s = st(ctx), d = ctx.S.model.imported
    if (!d || s.fileLoading || s.fileAt === d.at) return
    s.fileLoading = true
    let r = null
    try { r = await ctx.api.bios2Import({ action: 'read' }) } catch (e) { r = null }
    s.fileLoading = false
    s.fileAt = d.at
    s.file = r && r.ok ? r.settings : null
    if (!s.file) s.impError = 'asus_unreadable'
    ctx.repaint()
  }

  function compareHtml(ctx, r) {
    const { T, Tn, esc } = ctx
    const li = (x, text) => `<li><span>${esc(x.name)}${x.path.length ? `<small class="bs-muted"> ${esc(x.path.join(' › '))}</small>` : ''}</span><span class="mono">${esc(text)}</span><i></i></li>`
    const part = (key, list, text) => (list.length ? `<h4>${esc(T(key))} (${list.length})</h4><ul class="bs-changes">${list.map(x => li(x, text(x))).join('')}</ul>` : '')
    const total = r.changed.length + r.added.length + r.removed.length
    return `<header class="nt-sheet-h"><h3>${esc(T('imCompareT'))}</h3><p>${esc(when(ctx, r.older))} → ${esc(when(ctx, r.newer))}</p></header>
      <p>${esc(total ? Tn('imChangedN', total) : T('imSame'))}</p>
      ${part('imChanged', r.changed, x => `${x.from} → ${x.to}`)}${part('imAdded', r.added, x => x.to)}${part('imRemoved', r.removed, x => x.from)}
      ${r.unclear.length ? `<p class="bs-muted">${esc(T('imUnclear', { list: r.unclear.map(x => x.name).join(', ') }))}</p>` : ''}
      <footer class="nt-sheet-f"><button type="button" class="nt-sec" data-close>${esc(T('a_close'))}</button></footer>`
  }

  async function call(ctx, action) {
    try { return await ctx.api.bios2Import({ action }) } catch (e) { return null }
  }

  async function act(name, ctx) {
    const s = st(ctx)
    if (name === 'imOpen') {
      const r = await call(ctx, 'open')
      if (r && r.error === 'cancelled') return
      s.impError = r && r.ok ? null : (r && r.error) || 'failed'
      if (r && r.ok) { s.source = 'file'; s.fileAt = null; s.cat = 'all'; s.q = ''; s.open = null; await ctx.refresh(false) } else ctx.repaint()
    } else if (name === 'imRemove') {
      const r = await call(ctx, 'remove')
      if (!r || !r.ok) { s.impError = 'failed'; return ctx.repaint() }
      s.file = null; s.fileAt = null; s.impError = null; s.source = 'engine'
      await ctx.refresh(false)
    } else if (name === 'imCompare') {
      const r = await call(ctx, 'compare')
      if (!r || !r.ok) { s.impError = (r && r.error) || 'failed'; return ctx.repaint() }
      ctx.sheet(compareHtml(ctx, r), ctx.T('imCompareT'))
    }
  }

  root.JylliBiosImported = { emptyHtml, stripHtml, rowHtml, load, act }
})(typeof window !== 'undefined' ? window : globalThis)
