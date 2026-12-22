'use strict'
// FiveM › Mods: every pack and plugin in FiveM's folders, whether the last log shows it loaded, a switch that moves it aside
// (never deletes), and the files that are known to cause trouble.
;(function (root) {
  if (typeof document === 'undefined') return
  const NS = root.JylliFivem
  const ERRORS = ['game-running', 'exists', 'no-file', 'locked', 'move-failed', 'bad-name', 'not-installed']

  NS.views.mods = function (host, ctx) {
    const { T, esc, el, A, S } = ctx
    const box = el('div', 'fv-mods')
    host.appendChild(box)
    const st = { data: null, loading: false, busy: null }

    function row(m) {
      const key = m.area + '/' + m.name
      const state = !m.on ? `<span class="fv-pill" data-tone="idle">${esc(T('modOff'))}</span>`
        : m.loaded === true ? `<span class="fv-pill" data-tone="ok">${esc(T('modLoaded'))}</span>`
          : m.loaded === false ? `<span class="fv-pill" data-tone="warn">${esc(T('modNotLoaded'))}</span>` : ''
      const mb = m.mb >= 1024 ? NS.pure.fmt(m.mb / 1024, 1) + ' GB' : NS.pure.fmt(m.mb, m.mb < 10 ? 1 : 0) + ' MB'
      return `<div class="fv-row" data-off="${!m.on}"><div class="fv-find-t"><h4>${esc(m.name)}</h4><p>${esc(T('kind_' + m.kind))} · ${esc(mb)}</p></div><span class="fv-btns">${state}<button type="button" class="fv-sec" data-act="mod" data-area="${esc(m.area)}" data-id="${esc(m.name)}" data-on="${m.on}" aria-label="${esc(T(m.on ? 'turnOffName' : 'turnOnName', { name: m.name }))}"${st.busy || st.data.running ? ' disabled' : ''}>${esc(st.busy === key ? T('working') : T(m.on ? 'turnOff' : 'turnOn'))}</button></span></div>`
    }

    function paint() {
      if (S.report && !S.report.loc.installed) { box.innerHTML = `<div class="fv-empty">${JylliIcons.svg('puzzle-piece')}<h3>${esc(T('e_notInstalledT'))}</h3><p>${esc(T('e_notInstalledB'))}</p></div>`; return }
      const d = st.data
      if (!d) { box.innerHTML = `<p class="fv-muted" role="status">${esc(T('loading'))}</p>`; return }
      if (!d.ok) { box.innerHTML = `<div class="fv-banner" data-tone="warn" role="alert"><span>${esc(T('modsFail'))}</span><button type="button" class="fv-sec" data-act="reload">${esc(T('retry'))}</button></div>`; return }
      const lock = d.running ? `<div class="fv-banner" data-tone="warn" role="status"><span>${esc(T('gameRunningW'))}</span><button type="button" class="fv-sec" data-act="reload">${esc(T('recheck'))}</button></div>` : ''
      const areas = ['mods', 'plugins'].map(area => {
        const items = d.items.filter(m => m.area === area)
        return `<section class="fv-block"><h3 class="fv-h">${esc(T('area_' + area))}</h3><p class="fv-muted">${esc(T('areaB_' + area))}</p>${items.length ? `<div class="fv-rows">${items.map(row).join('')}</div>` : `<p class="fv-muted">${esc(T('areaNone'))}</p>`}</section>`
      }).join('')
      const ignored = (d.ignored || []).length ? `<p class="fv-banner" data-tone="warn">${esc(T('ignoredB', { files: d.ignored.join(', ') }))}</p>` : ''
      const known = d.found.length ? d.found.map(m => `<article class="fv-row" data-tone="${m.sev === 'high' ? 'danger' : m.sev === 'medium' ? 'warn' : 'info'}"><div class="fv-find-t"><h4>${esc(m.file)}</h4><p>${esc(T('mod_' + m.id))}</p><p class="fv-mono fv-sample">${esc(m.dir)}</p></div></article>`).join('') : `<p class="fv-muted">${esc(T('noMods'))}</p>`
      box.innerHTML = lock + ignored + `<p class="fv-muted">${esc(T('modsHow'))}</p>` + areas +
        `<section class="fv-block"><h3 class="fv-h">${esc(T('modsT'))}</h3><p class="fv-muted">${esc(T('modsB'))}</p><div class="fv-rows">${known}</div></section>`
    }

    async function load() {
      if (st.loading) return
      st.loading = true
      const r = await A().fivem2Mods().catch(() => null)
      st.loading = false
      if (S.disposed) return
      st.data = r || { ok: false }
      paint()
    }
    box.addEventListener('click', async e => {
      const b = e.target.closest('[data-act]'); if (!b || b.disabled) return
      if (b.dataset.act === 'reload') { load(); return }
      const area = b.dataset.area, name = b.dataset.id, on = b.dataset.on !== 'true'
      st.busy = area + '/' + name; paint()
      const r = await A().fivem2ModSet({ area, name, on }).catch(() => null)
      st.busy = null
      if (S.disposed) return
      if (r && r.ok) { st.data = { ...st.data, ...r }; ctx.toast(T(on ? 'modOnDone' : 'modOffDone', { name }), T('modDoneB'), 'ok'); ctx.stale() }
      else ctx.toast(T('modFail'), T('merr_' + (ERRORS.includes(r && r.error) ? r.error : 'move-failed')), 'err')
      paint()
      if (!r || !r.ok) load()
      const again = box.querySelector(`[data-act="mod"][data-id="${CSS.escape(name)}"]`); if (again) again.focus()
    })
    paint(); load()
    return { refresh: load }
  }
})(typeof window !== 'undefined' ? window : globalThis)
