'use strict'
// FiveM › Repair: what went wrong (from the logs and crash files), the log itself, the cache, CitizenFX.ini and the old changes.
;(function (root) {
  if (typeof document === 'undefined') return
  const NS = root.JylliFivem
  const SIDES = ['yours', 'net', 'server']

  NS.views.repair = function (host, ctx) {
    const { T, esc, el, A, S, ago } = ctx
    const { undoErrorKey } = NS.pure
    const Ini = root.JylliFivemIni
    const healthBox = el('div', 'fv-health'), logBox = el('section', 'fv-block'), fileBox = el('div', 'fv-files')
    host.append(healthBox, fileBox, logBox)
    const st = { pending: {}, health: null, log: null, filter: 'all', q: '', file: null }
    const running = () => !!(S.report && S.report.running)
    const runningBanner = () => `<div class="fv-banner" data-tone="warn" role="status"><span>${esc(T('gameRunningW'))}</span><button type="button" class="fv-sec" data-act="rescan">${esc(T('recheck'))}</button></div>`
    const noop = () => {}

    function finding(f) {
      const names = f.top.length ? `<p class="fv-mono fv-sample">${f.top.map(n => esc(n.name) + ' ×' + n.count).join(' · ')}</p>` : ''
      return `<article class="fv-row" data-tone="${esc(f.sev)}"><div class="fv-find-t"><h4>${esc(T('sig_' + f.id))}</h4><p>${esc(T('sigf_' + f.id))}</p>${names}<details class="fv-more"><summary>${esc(T('sampleT'))}</summary><p class="fv-mono fv-sample">${esc(f.sample)}</p></details></div><span class="fv-pill" data-tone="idle">${esc(T('inRuns', { n: f.runs, of: st.health.read }))}</span></article>`
    }
    function crashRow(c) {
      const g = c.game
      const facts = g ? [g.state, g.memoryLoadPct != null ? T('crMem', { pct: g.memoryLoadPct }) : null, g.streamFreeMB != null ? T('crStream', { mb: g.streamFreeMB }) : null].filter(Boolean).join(' · ') : T('crNoFacts')
      const d = new Date(c.at)
      return `<div class="fv-row"><div class="fv-find-t"><h4>${esc(d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</h4><p>${esc(facts)}</p></div><span class="fv-pill" data-tone="idle">${esc(ago(Date.now() - c.at))}</span></div>`
    }
    function paintHealth() {
      const h = st.health
      if (!h) { healthBox.innerHTML = `<p class="fv-muted" role="status">${esc(T('reading'))}</p>`; return }
      if (!h.ok) { healthBox.innerHTML = h.error === 'not-installed' ? `<div class="fv-empty">${JylliIcons.svg('screwdriver-wrench')}<h3>${esc(T('e_notInstalledT'))}</h3><p>${esc(T('e_notInstalledB'))}</p></div>` : `<div class="fv-banner" data-tone="warn" role="alert"><span>${esc(T('logFail'))}</span><button type="button" class="fv-sec" data-act="reload">${esc(T('retry'))}</button></div>`; return }
      const crashes = `<section class="fv-block"><h3 class="fv-h">${esc(T('crashT'))}</h3>${h.crashes.length ? `<div class="fv-rows">${h.crashes.slice(0, 8).map(crashRow).join('')}</div>` : `<p class="fv-muted">${esc(T('crashNone'))}</p>`}</section>`
      const rejected = h.rejected.length ? `<section class="fv-block"><h3 class="fv-h">${esc(T('refusedT'))}</h3><div class="fv-rows">${h.rejected.map(r => `<div class="fv-row" data-tone="warn"><div class="fv-find-t"><h4>${esc(r.reason)}</h4><p>${esc(ago(Date.now() - r.at))}</p></div></div>`).join('')}</div></section>` : ''
      const groups = SIDES.map(side => {
        const list = h.found.filter(f => f.side === side)
        return list.length ? `<section class="fv-block"><h3 class="fv-h">${esc(T('side_' + side))}</h3><p class="fv-muted">${esc(T('sideB_' + side))}</p><div class="fv-rows">${list.map(finding).join('')}</div></section>` : ''
      }).join('')
      healthBox.innerHTML = `<div class="fv-sh"><p class="fv-muted">${esc(T('healthRead', { n: h.read, of: h.total }))}</p><button type="button" class="fv-sec" data-act="reload">${JylliIcons.svg('rotate')}<span>${esc(T('reload'))}</span></button></div>` +
        (groups || `<p class="fv-muted">${esc(T('noSigs'))}</p>`) + crashes + rejected + `<p class="fv-muted">${esc(T('diagNote'))}</p>`
    }

    function paintLog() {
      const L = st.log
      if (!L) { logBox.innerHTML = ''; return }
      let logHtml = ''
      if (L && L.ok) {
        const q = st.q.toLowerCase()
        const lines = L.lines.filter(l => (st.filter === 'all' || l.sev === st.filter || (st.filter === 'warn' && l.sev === 'error')) && (!q || l.text.toLowerCase().includes(q)))
        logHtml = `<div class="fv-logbar"><div class="fv-fchips" role="group" aria-label="${esc(T('logFilter'))}">${['all', 'error', 'warn'].map(f => `<button type="button" class="fv-chipb" data-f="${f}" aria-pressed="${st.filter === f}">${esc(T('lf_' + f))}</button>`).join('')}</div><input type="search" class="fv-in" id="fv-lq" value="${esc(st.q)}" placeholder="${esc(T('logSearch'))}" aria-label="${esc(T('logSearch'))}">${(L.files || []).length > 1 ? `<select class="fv-in" id="fv-lf" aria-label="${esc(T('logPick'))}">${L.files.map(x => `<option value="${esc(x.f)}"${x.f === L.file ? ' selected' : ''}>${esc(x.f)} · ${esc(ctx.ago(Date.now() - x.t))}</option>`).join('')}</select>` : `<span class="fv-muted">${esc(L.file)} · ${esc(ctx.ago(Date.now() - L.at))}</span>`}</div>` +
          `<div class="fv-log" tabindex="0" aria-label="${esc(T('logAria'))}">${lines.map(l => `<div class="fv-ll" data-sev="${l.sev}"><span class="fv-lx"></span><span class="fv-mono">${esc(l.text)}</span></div>`).join('') || `<p class="fv-muted">${esc(T('noLines'))}</p>`}</div>`
      } else if (L && !L.ok) logHtml = `<p class="fv-muted">${esc(T(L.error === 'no-log' ? 'noLog' : 'logFail'))}</p>`
      else logHtml = `<p class="fv-muted">${esc(T('loading'))}</p>`
      logBox.innerHTML = `<h3 class="fv-h">${esc(T('logT'))}</h3>${logHtml}`
    }

    function paintFiles() {
      const r = S.report
      if (!r) { fileBox.innerHTML = ctx.noReport(); return }
      if (!r.loc.installed) { fileBox.innerHTML = ''; return }
      const lock = running() ? runningBanner() : ''
      const ini = r.ini
      let iniHtml
      if (!r.loc.iniExists || !ini) iniHtml = `<p class="fv-muted">${esc(T('noIni'))}</p>`
      else {
        const rows = ini.known.map(k => {
          const cur = Object.prototype.hasOwnProperty.call(st.pending, k.key) ? st.pending[k.key] : k.value
          const changed = Object.prototype.hasOwnProperty.call(st.pending, k.key)
          let ctl
          if (!k.editable) ctl = `<span class="fv-mono fv-path">${esc(cur == null ? T('notSet') : cur)}</span>`
          else if (k.type === 'bool01') ctl = `<label class="fv-sw2"><input type="checkbox" data-key="${esc(k.key)}"${cur === '1' ? ' checked' : ''}${running() ? ' disabled' : ''}><span>${esc(cur === '1' ? T('on') : T('off'))}</span></label>`
          else if (k.type === 'enum') ctl = `<select class="fv-in" data-key="${esc(k.key)}"${running() ? ' disabled' : ''}>${cur == null ? `<option value="" selected>${esc(T('notSet'))}</option>` : ''}${k.values.map(v => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>`
          else ctl = `<input class="fv-in fv-in-s" type="text" inputmode="numeric" data-key="${esc(k.key)}" value="${esc(cur == null ? '' : cur)}" placeholder="${esc(T('notSet'))}"${running() ? ' disabled' : ''}>`
          return `<div class="fv-grow" data-changed="${changed}"><div class="fv-ik"><span class="fv-gl fv-mono">${esc(k.key)}</span><span class="fv-muted">${esc(T('kd_' + k.key))}${k.key === 'EnableFullMemoryDump' ? ' ' + esc(T('kw_EnableFullMemoryDump')) : ''}</span></div>${ctl}</div>`
        }).join('')
        const other = ini.other.length ? `<details class="fv-hops"><summary>${esc(T('otherKeys', { n: ini.other.length }))}</summary><div class="fv-tw2">${ini.other.map(o => `<div class="fv-mono">${esc(o.section ? '[' + o.section + '] ' : '')}${esc(o.key)} = ${esc(o.value)}</div>`).join('')}</div><p class="fv-muted">${esc(T('otherNote'))}</p></details>` : ''
        const n = Object.keys(st.pending).length
        iniHtml = `<div class="fv-ggrid fv-ggrid1">${rows}</div>${other}<div class="fv-bar2"><span class="fv-muted">${esc(n ? T('pending', { n }) : T('noPending'))}</span><span class="fv-bar2-b"><button type="button" class="fv-sec" data-act="undoini"${(r.undoable || {}).ini && !running() ? '' : ' disabled'}>${esc(T('undoIni'))}</button><button type="button" class="fv-sec" data-act="idiscard"${n ? '' : ' disabled'}>${esc(T('discard'))}</button><button type="button" class="fv-cta" data-act="isave"${n && !running() ? '' : ' disabled'}>${esc(n ? T('applyN', { n }) : T('apply'))}</button></span></div>`
      }
      const c = r.cache
      const cache = `<div class="fv-line"><div class="fv-cache-t"><strong>${esc(c.mb)} MB</strong><span class="fv-muted">${esc(T('cacheNote'))}</span>${c.folders.map(f => `<span class="fv-pill" data-tone="idle">${esc(T('cf_' + f.key))} · ${f.mb} MB</span>`).join('')}</div><button type="button" class="fv-sec" data-act="cache"${running() ? ' disabled' : ''}>${esc(T('clearCache'))}</button></div>`
      const leg = r.legacy && r.legacy.length ? `<section class="fv-block"><h3 class="fv-h">${esc(T('legacyT'))}</h3><p class="fv-muted">${esc(T('legacyB'))}</p>${r.legacy.map(id => `<div class="fv-leg2"><span>${esc(T('ln_' + id))}</span><button type="button" class="fv-sec" data-act="legacy" data-id="${esc(id)}">${esc(T('restore'))}</button></div>`).join('')}</section>` : ''
      fileBox.innerHTML = lock + `<section class="fv-block"><h3 class="fv-h">${esc(T('cacheT'))}</h3>${cache}</section><section class="fv-block"><h3 class="fv-h">${esc(T('iniT'))}</h3><p class="fv-muted">${esc(T('iniB'))}</p>${iniHtml}</section>${leg}`
    }
    const paint = () => paintFiles()

    fileBox.addEventListener('change', e => {
      const t = e.target.closest('[data-key]'); if (!t) return
      const key = t.dataset.key, k = S.report.ini.known.find(x => x.key === key)
      const v = t.type === 'checkbox' ? (t.checked ? '1' : '0') : t.value.trim()
      if (t.type !== 'checkbox' && v === '') { delete st.pending[key]; paint(); return }
      const ok = Ini.validate(key, v)
      if (!ok.ok) { ctx.toast(T('badValue'), '', 'err'); delete st.pending[key]; paint(); return }
      if (k && k.value === ok.value) delete st.pending[key]; else st.pending[key] = ok.value
      paint()
    })
    fileBox.addEventListener('click', async e => {
      const b = e.target.closest('[data-act]'); if (!b || b.disabled) return
      const act = b.dataset.act, id = b.dataset.id
      if (act === 'rescan') { ctx.rescan(); return }
      if (act === 'idiscard') { st.pending = {}; paint(); return }
      if (act === 'isave') {
        const r = await A().fivem2IniWrite({ changes: st.pending }).catch(() => null)
        if (r && r.ok) { st.pending = {}; ctx.toast(T('iniSaved', { n: r.changed.length }), T('iniSavedB'), 'ok'); ctx.rescan() }
        else ctx.toast(T('iniFail'), T('werr_' + ((r && r.error) || 'x')), 'err')
        return
      }
      if (act === 'undoini') {
        const r = await A().fivem2Undo({ id: 'ini' }).catch(() => null)
        ctx.toast(r && r.ok ? T('undoDone') : T('undoFail'), r && r.ok ? '' : T(undoErrorKey(r && r.error)), r && r.ok ? 'ok' : 'err'); st.pending = {}; ctx.rescan(); return
      }
      if (act === 'cache') {
        try { await ctx.confirm({ title: T('cf_cache_t'), body: T('cf_cache_b'), okText: T('cf_cache_ok'), okStyle: 'warning', icon: 'broom' }) } catch { return }
        b.disabled = true
        const r = await A().fivem2CacheClear().catch(() => null)
        if (r && r.ok) ctx.toast(T('cacheDone'), T('cacheDoneB'), 'ok'); else ctx.toast(T('cacheFail'), r && r.error === 'game-running' ? T('werr_game-running') : '', 'err')
        ctx.rescan(); return
      }
      if (act === 'legacy') {
        const r = await A().fivem2LegacyRestore({ id }).catch(() => null)
        ctx.toast(r && r.ok ? T('undoDone') : T('undoFail'), '', r && r.ok ? 'ok' : 'err'); ctx.rescan()
      }
    })
    healthBox.addEventListener('click', e => { if (e.target.closest('[data-act="reload"]')) load() })
    logBox.addEventListener('click', e => { const f = e.target.closest('[data-f]'); if (f) { st.filter = f.dataset.f; paintLog() } })
    logBox.addEventListener('change', async e => { if (e.target.id === 'fv-lf') { st.file = e.target.value; await loadLog() } })
    logBox.addEventListener('input', e => { if (e.target.id === 'fv-lq') { st.q = e.target.value; const pos = e.target.selectionStart; paintLog(); const n = logBox.querySelector('#fv-lq'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos) } catch { noop() } } } })

    async function loadLog() {
      const l = await A().fivem2Logs({ file: st.file }).catch(() => ({ ok: false, error: 'x' }))
      if (S.disposed) return
      st.log = l; paintLog()
      const lg = logBox.querySelector('.fv-log'); if (lg) lg.scrollTop = lg.scrollHeight
    }
    async function load() {
      st.health = null; paintHealth()
      const h = await A().fivem2Health().catch(() => ({ ok: false, error: 'x' }))
      if (S.disposed) return
      st.health = h; paintHealth()
      if (h.ok) loadLog(); else { st.log = null; paintLog() }
    }
    paintFiles(); load()
    return { refresh: paintFiles }
  }
})(typeof window !== 'undefined' ? window : globalThis)
