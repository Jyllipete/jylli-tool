'use strict'
// All settings: the firmware's own list, on PCs where Windows can read one (HP, Lenovo, Dell, AMI with the user's SCEWIN).
// Search, groups, staged changes; writing only where lib/bios/policy.js allows it (the service checks again). Premium.
// On ASUS boards the list can also come from the BIOS's own text export (imported.js): dated, read-only, never staged.
;(function (root) {
  const CAT = root.JylliBiosCategory
  const PAGE = 100

  const st = ctx => {
    const s = ctx.S.settings
    if (!s.staged) Object.assign(s, { list: null, engine: null, loading: false, error: null, q: '', cat: 'all', changed: false, open: null, limit: PAGE, staged: new Map(), source: 'engine', file: null, fileAt: null, fileLoading: false, impError: null })
    return s
  }
  const labelOf = (s, v) => ((s.options || []).find(o => o.value === v) || {}).label || v
  const writable = ctx => !!ctx.S.model.writable && st(ctx).engine === ctx.S.model.engine

  function visible(ctx, list, changedOnly) {
    const s = st(ctx), q = s.q.trim().toLowerCase()
    return list.filter(x => (s.cat === 'all' || CAT.categoryOf(x) === s.cat) && (!changedOnly || s.staged.has(x.key)) &&
      (!q || x.name.toLowerCase().includes(q) || (x.path || []).join(' ').toLowerCase().includes(q)))
  }

  /** Search, groups and pages, shared by the firmware's list and an imported file. */
  function listHtml(ctx, list, rowFn, staging) {
    const { T, esc } = ctx
    const s = st(ctx)
    const all = visible(ctx, list, staging && s.changed), shown = all.slice(0, s.limit)
    const counts = new Map()
    for (const x of list) { const c = CAT.categoryOf(x); counts.set(c, (counts.get(c) || 0) + 1) }
    const chip = (id, label, n) => `<button type="button" class="nt-chip" data-act="cat" data-id="${id}" aria-pressed="${s.cat === id}">${esc(label)} <span class="mono">${n}</span></button>`
    return `<div class="bs-tools"><input type="search" class="bs-input bs-search" data-field="q" value="${esc(s.q)}" placeholder="${esc(T('setSearch', { n: list.length }))}" aria-label="${esc(T('setSearch', { n: list.length }))}">
        ${staging ? `<label class="bs-check"><input type="checkbox" class="jy-check" data-field="changed"${s.changed ? ' checked' : ''}> ${esc(T('setChangedOnly'))}</label>` : ''}</div>
      <div class="bs-chips">${chip('all', T('setAll'), list.length)}${CAT.ORDER.filter(c => counts.has(c)).map(c => chip(c, T('cat_' + c), counts.get(c))).join('')}</div>
      ${shown.length ? `<ul class="bs-sets">${shown.map(rowFn).join('')}</ul>` : `<p class="nt-empty">${esc(T('setNoMatch'))}</p>`}
      ${all.length > shown.length ? `<div class="bs-actions"><button type="button" class="nt-sec" data-act="more">${esc(T('setMore', { n: Math.min(PAGE, all.length - shown.length) }))}</button></div>` : ''}`
  }

  const scewinOffered = ctx => (ctx.S.model.findings || []).some(f => /^scewin_/.test(f.id))

  /** The two places a list can come from, when this PC has both. */
  function sourceHtml(ctx) {
    const { T, esc } = ctx
    const s = st(ctx)
    const chip = (id, label) => `<button type="button" class="nt-chip" data-act="source" data-id="${id}" aria-pressed="${s.source === id}">${esc(T(label))}</button>`
    return `<div class="bs-chips">${chip('engine', 'imSourcePc')}${chip('file', 'imSourceFile')}</div>`
  }

  function renderFile(slot, ctx) {
    const { T, esc, S } = ctx
    const s = st(ctx), m = S.model, I = root.JylliBiosImported
    const head = m.engine ? sourceHtml(ctx) : ''
    if (!m.imported) { slot.innerHTML = head + I.emptyHtml(ctx, !m.engine && scewinOffered(ctx)); return }
    const ready = s.file && s.fileAt === m.imported.at
    slot.innerHTML = `<div class="bs-block">${head}${I.stripHtml(ctx)}${ready ? listHtml(ctx, s.file, x => I.rowHtml(ctx, x, s.open === x.key), false) : `<p class="nt-empty" role="status">${esc(T('setLoading'))}</p>`}</div>`
    I.load(ctx)
  }

  async function load(ctx, confirmUnverified) {
    const s = st(ctx), m = ctx.S.model
    if (s.loading || !m.engine) return
    s.loading = true; s.error = null; s.engine = m.engine; ctx.repaint()
    let r = null
    try { r = await ctx.api.bios2Read({ engine: m.engine, confirmUnverified }) } catch (e) { r = null }
    s.loading = false
    if (r && r.ok) {
      s.list = r.settings
      // a staged value that the firmware now already has is not a change any more
      for (const [k, v] of s.staged) { const x = r.settings.find(y => y.key === k); if (!x || x.current === v) s.staged.delete(k) }
    } else { s.list = null; s.error = (r && r.error) || 'read_failed' }
    ctx.repaint()
  }

  function enter(ctx) {
    const m = ctx.S.model
    if (!m || !m.ok || !m.premium || !m.engine) return
    const s = st(ctx)
    // SCEWIN loads a driver: never without its own button
    if (m.engine !== 'scewin') load(ctx)
    else if (m.haveSettings && !s.list) load(ctx, true)
  }

  function none(ctx) {
    const { T, esc, S } = ctx
    const canImport = scewinOffered(ctx)
    const list = (S.model.findings || []).filter(f => ctx.has('doctor_' + f.id + '_title') && f.level !== 'ok')
    return `<div class="bs-block bs-empty">${JylliIcons.svg('sliders')}<h3 class="bs-h">${esc(T('setNoneT'))}</h3><p>${esc(T('setNoneS'))}</p>
      ${list.length ? `<ul class="bs-why">${list.map(f => `<li><b>${esc(T('doctor_' + f.id + '_title'))}</b> ${esc(T('doctor_' + f.id + '_fix'))}</li>`).join('')}</ul>` : ''}
      ${canImport ? `<div class="bs-actions"><button type="button" class="nt-sec" data-act="import">${JylliIcons.svg('folder-open')}${esc(T('setImport'))}</button></div>` : ''}</div>`
  }

  function control(ctx, x) {
    const { T, esc } = ctx
    const s = st(ctx)
    const staged = s.staged.get(x.key)
    const value = staged != null ? staged : x.current
    if (x.tier === 'readonly') return `<span class="mono">${esc(labelOf(x, x.current))}</span>`
    const attrs = `class="bs-input${staged != null ? ' bs-dirty' : ''}" data-field="v:${esc(x.key)}" data-id="${esc(x.key)}" aria-label="${esc(x.name)}"`
    if (x.kind === 'option') return `<select ${attrs}>${x.options.map(o => `<option value="${esc(o.value)}"${o.value === value ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`
    if (x.kind === 'number') return `<input ${attrs} value="${esc(value)}" inputmode="numeric" spellcheck="false">`
    return `<span class="mono" title="${esc(T('tierWhy_readonly'))}">${esc(x.current)}</span>`
  }

  function row(ctx, x) {
    const { T, esc } = ctx
    const s = st(ctx), open = s.open === x.key
    const tier = x.tier === 'normal' ? '' : `<i data-tier="${esc(x.tier)}">${x.tier === 'readonly' ? JylliIcons.svg('lock') : ''}${esc(T('tier_' + x.tier))}</i>`
    return `<li class="bs-set${s.staged.has(x.key) ? ' bs-staged' : ''}">
      <div class="bs-set-h"><button type="button" class="bs-set-n" data-act="open" data-id="${esc(x.key)}" aria-expanded="${open}">${JylliIcons.svg(open ? 'chevron-down' : 'chevron-right')}<span>${esc(x.name)}</span></button>${tier}<span class="bs-set-c">${control(ctx, x)}</span></div>
      ${open ? `<div class="bs-set-b">${x.path && x.path.length ? `<p class="bs-muted">${esc(x.path.join('  ›  '))}</p>` : ''}<p>${esc(x.help || T('setNoHelp'))}</p><p class="bs-muted">${esc(T('tierWhy_' + x.tier))}</p>
        <p class="bs-muted mono">${esc(T('setNow'))}: ${esc(labelOf(x, x.current))}${x.def != null && x.def !== '' ? ` · ${esc(T('setDefault'))}: ${esc(labelOf(x, x.def))}` : ''}</p></div>` : ''}</li>`
  }

  function render(slot, ctx) {
    const { T, Tn, esc, S } = ctx
    const m = S.model
    if (!m || !m.ok || m.isVM) { slot.innerHTML = m && m.isVM ? `<div class="bs-block"><p class="nt-empty">${esc(T('l_vm'))}</p></div>` : ''; return }
    if (!m.premium) { slot.innerHTML = `<div class="bs-block bs-pro" data-sg-home><div><h3 class="bs-h">${root.JylliSign.tag('biosSettings', { press: true })} ${esc(T('proH'))}</h3><p>${esc(T('proL'))}</p></div><button type="button" class="nt-cta" data-sg-open="biosSettings">${root.JylliSign.mark('biosSettings', 'j-ic')}${esc(T('proGo'))}</button></div>`; return }
    const s = st(ctx)
    const hasFile = !!(m.imported || m.canImportAsus)
    if (hasFile && (!m.engine || s.source === 'file')) { renderFile(slot, ctx); return }
    if (!m.engine) { slot.innerHTML = none(ctx); return }
    const head = hasFile ? sourceHtml(ctx) : ''
    if (s.loading) { slot.innerHTML = `<div class="bs-block bs-empty" role="status">${JylliIcons.svg('spinner', { cls: 'j-spin' })}<p>${esc(T('setLoading'))}</p></div>`; return }
    if (!s.list) {
      const scewin = m.engine === 'scewin'
      const err = s.error && s.error !== 'confirm_required' ? `<p class="bs-bad" role="alert">${esc(ctx.errText(s.error))}</p>` : ''
      slot.innerHTML = `${head}<div class="bs-block bs-empty">${JylliIcons.svg(scewin ? 'shield-halved' : 'sliders')}${scewin ? `<h3 class="bs-h">${esc(T('setScewinT'))}</h3><p>${esc(T('setScewinS'))}</p>` : ''}${err}
        <div class="bs-actions"><button type="button" class="nt-cta" data-act="${scewin ? 'readScewin' : 'read'}">${esc(T(s.error && !scewin ? 'a_retry' : 'setRead'))}</button></div></div>`
      return
    }
    slot.innerHTML = `<div class="bs-block">
      ${head}${writable(ctx) ? '' : `<p class="bs-note">${JylliIcons.svg('lock')}<span>${esc(T('setLocked'))}</span></p>`}
      ${listHtml(ctx, s.list, x => row(ctx, x), true)}
    </div>
    ${s.staged.size ? `<div class="bs-dock" role="status"><b>${esc(Tn('setStaged', s.staged.size))}</b><button type="button" class="nt-link" data-act="clear">${esc(T('setClear'))}</button><button type="button" class="nt-cta" data-act="review"${writable(ctx) ? '' : ' disabled'}>${JylliIcons.svg(writable(ctx) ? 'pen-to-square' : 'lock')}${esc(T('setReview'))}</button></div>` : ''}`
  }

  async function review(ctx) {
    const s = st(ctx)
    const picked = [...s.staged].map(([k, v]) => ({ x: s.list.find(y => y.key === k), v })).filter(p => p.x)
    if (!picked.length) return
    const rows = picked.map(p => ({ name: p.x.name, from: labelOf(p.x, p.x.current), to: labelOf(p.x, p.v), tier: p.x.tier }))
    const typed = await ctx.confirmWrite({ title: ctx.Tn('commitT', rows.length), rows, critical: rows.some(r => r.tier === 'critical') })
    if (typed == null) return
    s.loading = true; ctx.repaint()
    let r = null
    try { r = await ctx.api.bios2Commit({ engine: s.engine, changes: picked.map(p => ({ id: p.x.id, value: p.v })), typed }) } catch (e) { r = null }
    s.loading = false
    if (ctx.writeResult(r)) s.staged.clear()
    await ctx.refresh(true)
    await load(ctx)
    ctx.loadTrial()
  }

  async function importScewin(ctx) {
    let r = null
    try { r = await ctx.api.bios2ScewinImport() } catch (e) { r = null }
    if (r && r.ok) { ctx.toast(ctx.T('importedT'), '', 'ok'); await ctx.refresh(true); return }
    if (r && r.error === 'cancelled') return
    ctx.toast(r && r.error === 'files_missing' ? ctx.T('err_files_missing', { files: (r.missing || []).join(', ') }) : ctx.errText(r && r.error), '', 'err', 9000)
  }

  async function act(name, t, ctx) {
    const s = st(ctx)
    switch (name) {
      case 'read': await load(ctx); break
      case 'readScewin': await load(ctx, true); break
      case 'import': await importScewin(ctx); break
      case 'open': s.open = s.open === t.dataset.id ? null : t.dataset.id; ctx.repaint(); break
      case 'cat': s.cat = t.dataset.id; s.limit = PAGE; ctx.repaint(); break
      case 'more': s.limit += PAGE; ctx.repaint(); break
      case 'clear': s.staged.clear(); s.changed = false; ctx.repaint(); break
      case 'review': await review(ctx); break
      case 'source': s.source = t.dataset.id; s.cat = 'all'; s.q = ''; s.open = null; s.limit = PAGE; ctx.repaint(); break
      case 'imOpen': case 'imRemove': case 'imCompare': await root.JylliBiosImported.act(name, ctx); break
      default: break
    }
  }

  function input(t, ctx, type) {
    const s = st(ctx), f = t.dataset.field
    if (f === 'q') { if (type !== 'input' || s.q === t.value) return; s.q = t.value; s.limit = PAGE }
    else if (type !== 'change') return
    else if (f === 'changed') s.changed = t.checked
    else {
      const x = s.list.find(y => y.key === t.dataset.id); if (!x) return
      if (String(t.value) === String(x.current)) s.staged.delete(x.key); else s.staged.set(x.key, String(t.value))
    }
    ctx.repaint()
  }

  root.JylliBiosSettings = { render, enter, act, input }
})(typeof window !== 'undefined' ? window : globalThis)
