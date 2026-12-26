'use strict'
// FiveM › Overview: one sentence about how it is going and why, the last run as a line, the one thing to do next, then the rest.
// Which sentence and which step are decided in lib/fivem/overview.js; this file only words and draws them.
;(function (root) {
  if (typeof document === 'undefined') return
  const NS = root.JylliFivem
  const FINDING_VIEW = { 'open-client': 'repair', 'open-graphics': 'graphics', 'open-crash': 'mods', 'open-uplink': 'connection' }
  const ADD_ERRORS = ['bad-input', 'bad-code', 'unresolved', 'too-many', 'network']

  NS.views.overview = function (host, ctx) {
    const { T, esc, el, A, S, ago, show } = ctx
    const { fmt, secs, dur, CAUSE_TONE } = NS.pure
    const box = el('div', 'fv-ov')
    host.appendChild(box)
    // picked: an older run chosen for the strip; null = the newest.
    const st = { picked: null, view: null, addError: null, adding: false, typed: '' }
    const when = at => ago(Date.now() - at)

    function headline(o) {
      const h = o.headline, v = h.v || {}
      const vars = { cpu: fmt(v.cpu, 1), gpu: fmt(v.gpu, 1), frame: fmt(v.frame, 1), fps: fmt(v.fps, 0), low1: fmt(v.low1, 0) || '–', when: v.at ? when(v.at) : '', reason: v.reason || '' }
      return `<header class="fv-head" data-tone="${esc(h.tone)}" data-sg-home><p class="fv-eyebrow">${root.JylliSign.tag('fivem', { cls: 'sg-lg' })}<span class="fv-dot"></span><span>${esc(o.run && o.run.startedAt ? T('lastPlayed', { when: when(o.run.startedAt) }) : T('eyOverview'))}</span></p>` +
        `<h2 class="fv-title">${esc(T('hl_' + h.id, vars))}</h2><p class="fv-lead">${esc(T('hlb_' + h.id, vars))}</p>${actions(o)}</header>`
    }
    function actions(o) {
      const sv = S.servers.find(s => s.id === S.active) || S.servers[0]
      const connect = sv && o.installed ? `<button type="button" class="fv-cta" data-act="connect" data-id="${esc(sv.id)}" ${root.JylliSign.attrs('fivem')}>${root.JylliSign.mark('fivem', 'j-ic')}<span>${esc(T('connectTo', { name: sv.name || sv.host }))}</span></button>` : ''
      return `<div class="fv-actions">${connect}<button type="button" class="fv-sec" data-act="reload"${S.loading ? ' disabled' : ''}>${JylliIcons.svg('rotate')}<span>${esc(S.loading ? T('checking') : T('recheck'))}</span></button></div>`
    }

    function strip(o) {
      if (!o.run) return o.installed ? `<section class="fv-block"><h3 class="fv-h">${esc(T('runT'))}</h3><p class="fv-muted">${esc(T('noRuns'))}</p></section>` : ''
      const view = st.picked && st.view ? st.view : { run: o.run, strip: o.strip }
      const run = view.run
      const m = NS.strip.model(run, view.strip)
      const opts = o.runs.map(r => {
        const d = new Date(r.startedAt)
        const label = `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${r.rejected ? T('end_rejected') : r.ending === 'crash-end' ? T('end_crashed') : r.joined ? T('joinedIn', { t: dur(r.toPlayMs) }) : T('end_not-joined')}${r.recorded ? ' · ' + T('recordedTag') : ''}`
        return `<option value="${esc(r.file)}"${r.file === run.file ? ' selected' : ''}>${esc(label)}</option>`
      }).join('')
      const facts = []
      if (run.joined && run.toPlayMs != null) facts.push(T('factJoin', { t: dur(run.toPlayMs) }))
      if (run.menuMs) facts.push(T('factMenu', { t: dur(run.menuMs) }))
      if (run.download) facts.push(T('factDownload', { n: run.download.files, mb: run.download.mib }))
      const sum = view.strip && view.strip.summary
      if (sum && sum.avgFps) facts.push(T('factFps', { avg: Math.round(sum.avgFps), low: sum.low1Fps ? Math.round(sum.low1Fps) : '–' }))
      return `<section class="fv-block"><div class="fv-sh"><h3 class="fv-h">${esc(T('runT'))}</h3><select class="fv-in" id="fv-run" aria-label="${esc(T('runPick'))}">${opts}</select></div>` +
        NS.strip.html(m, { T, esc, dur, causeTone: CAUSE_TONE }) +
        (run.rejected ? `<p class="fv-banner" data-tone="warn">${esc(T('rejectedBy', { reason: run.rejected.reason }))}</p>` : '') +
        `<p class="fv-muted">${esc(facts.join(' · '))}${facts.length ? ' · ' : ''}${esc(T('stripScale'))}</p></section>`
    }

    function stepRow(s, main) {
      const v = s.v || {}
      const vars = { n: v.n, file: v.file || '', reason: v.reason || '', when: v.at ? when(v.at) : '', code: v.code || '' }
      const act = s.id === 'addServer'
        ? `<button type="button" class="${main ? 'fv-cta' : 'fv-sec'}" data-act="add-code" data-id="${esc(v.code)}"${st.adding ? ' disabled' : ''}>${esc(st.adding ? T('adding') : T('addThis'))}</button>`
        : `<button type="button" class="${main ? 'fv-cta' : 'fv-sec'}" data-act="go" data-id="${esc(s.go)}">${esc(T('go_' + s.go))}</button>`
      return `<article class="${main ? 'fv-next' : 'fv-row'}" data-tone="${esc(s.tone)}"><div class="fv-find-t"><h4>${esc(T('st_' + s.id + 'T', vars))}</h4><p>${esc(T('st_' + s.id + 'B', vars))}</p></div>${act}</article>`
    }
    function next(o) {
      const [first, ...rest] = o.steps || []
      const found = ((S.report && S.report.findings) || []).filter(f => f.id !== 'route' && !(f.id === 'texture-vram' && (o.steps || []).some(s => s.id === 'vram')))
      const rows = rest.map(s => stepRow(s)).join('') + found.map(f => `<article class="fv-row" data-tone="${f.sev === 'bad' ? 'danger' : f.sev === 'warn' ? 'warn' : 'info'}"><div class="fv-find-t"><h4>${esc(T('t_' + f.id, f.vars))}</h4><p>${esc(T('w_' + f.id, f.vars))}</p></div>${f.action ? `<button type="button" class="fv-sec" data-act="go" data-id="${esc(FINDING_VIEW[f.action] || 'repair')}">${esc(T('go_' + (FINDING_VIEW[f.action] || 'repair')))}</button>` : ''}</article>`).join('')
      const nextT = first ? `<section class="fv-block"><h3 class="fv-h">${esc(T('nextT'))}</h3>${stepRow(first, true)}</section>` : o.installed && o.run ? `<section class="fv-block"><h3 class="fv-h">${esc(T('nextT'))}</h3><p class="fv-muted">${esc(T('nextNone'))}</p></section>` : ''
      return nextT + (rows ? `<section class="fv-block"><h3 class="fv-h">${esc(T('alsoT'))}</h3><div class="fv-rows">${rows}</div></section>` : '')
    }

    function servers(o) {
      const rows = S.servers.map(s => {
        const lv = S.live[s.id] || {}
        return `<div class="fv-row"><div class="fv-find-t"><h4>${esc(s.name || s.host)}</h4><p class="fv-mono">${esc(s.host)}:${s.port}${lv.players != null ? ' · ' + esc(NS.pure.players(lv.players, lv.max)) : ''}</p></div><span class="fv-btns"><button type="button" class="fv-sec" data-act="route" data-id="${esc(s.id)}">${esc(T('go_connection'))}</button><button type="button" class="fv-sec" data-act="connect" data-id="${esc(s.id)}">${esc(T('connect'))}</button></span></div>`
      }).join('')
      const found = (o.codes || []).slice(0, 4).map(c => `<div class="fv-row"><div class="fv-find-t"><h4 class="fv-mono">cfx.re/join/${esc(c.code)}</h4><p>${esc(T('codeFrom', { n: c.count, when: when(c.at) }))}</p></div><button type="button" class="fv-sec" data-act="add-code" data-id="${esc(c.code)}"${st.adding ? ' disabled' : ''}>${esc(T('add'))}</button></div>`).join('')
      return `<section class="fv-block"><h3 class="fv-h">${esc(T('servers'))}</h3><div class="fv-rows">${rows}${found}</div>` +
        `<form class="fv-add"><label class="fv-lbl" for="fv-ov-add">${esc(T('addLabel'))}</label><div class="fv-add-row"><input id="fv-ov-add" class="fv-in" type="text" autocomplete="off" spellcheck="false" maxlength="300" placeholder="${esc(T('addPlaceholder'))}"><button type="submit" class="fv-sec"${st.adding ? ' disabled' : ''}>${esc(st.adding ? T('adding') : T('add'))}</button></div><p class="fv-err" role="status">${st.addError ? esc(T('addErr_' + st.addError)) : ''}</p></form></section>`
    }

    function paint() {
      const o = S.overview
      if (!o) {
        box.innerHTML = S.overviewError
          ? `<div class="fv-banner" data-tone="warn" role="alert"><span>${esc(T('ovFail'))}</span><button type="button" class="fv-sec" data-act="reload">${esc(T('retry'))}</button></div>`
          : `<div role="status" aria-label="${esc(T('checking'))}"><p class="fv-muted">${esc(T('reading'))}</p>${root.JylliTab.skeleton('rows', 4)}</div>`
        return
      }
      const typing = box.contains(document.activeElement) && document.activeElement.id === 'fv-ov-add'
      const enhanced = !o.installed && o.enhanced ? `<p class="fv-banner" data-tone="warn">${esc(T('w_enhanced'))}</p>` : ''
      const stale = S.overviewError ? `<p class="fv-banner" data-tone="warn" role="alert">${esc(T('ovStale'))}</p>` : ''
      box.innerHTML = headline(o) + stale + enhanced + strip(o) + next(o) + servers(o)
      for (const li of box.querySelectorAll('[data-grow]')) li.style.flexGrow = li.dataset.grow
      const inp = box.querySelector('#fv-ov-add')
      inp.value = st.typed; if (typing) inp.focus()
    }

    async function add(input) {
      if (st.adding || !input) return
      st.adding = true; st.addError = null; paint()
      const r = await A().fivem2ServerAdd({ input }).catch(() => ({ ok: false, error: 'network' }))
      st.adding = false
      if (S.disposed) return
      if (!r || !r.ok) { st.addError = ADD_ERRORS.includes(r && r.error) ? r.error : 'network'; paint(); return }
      st.typed = ''
      S.servers = r.servers; S.active = r.active; S.live[r.server.id] = r.live || {}
      ctx.toast(T('serverAdded', { name: r.server.name || r.server.host }), '', 'ok')
      ctx.stale(); paint()
    }

    box.addEventListener('click', async e => {
      const b = e.target.closest('[data-act]'); if (!b || b.disabled) return
      const act = b.dataset.act, id = b.dataset.id
      if (act === 'go') { if (id === 'overview') { const i = box.querySelector('#fv-ov-add'); if (i) i.focus() } else show(id) }
      else if (act === 'reload') { st.picked = null; st.view = null; ctx.rescan() }
      else if (act === 'connect') ctx.connect(id)
      else if (act === 'route') { await ctx.useServer(id); show('connection') }
      else if (act === 'add-code') add('cfx.re/join/' + id)
    })
    box.addEventListener('submit', e => { e.preventDefault(); const i = box.querySelector('#fv-ov-add'); add(i && i.value.trim()) })
    box.addEventListener('input', e => { if (e.target.id === 'fv-ov-add') st.typed = e.target.value })
    box.addEventListener('change', async e => {
      if (e.target.id !== 'fv-run') return
      const file = e.target.value
      if (file === S.overview.run.file) { st.picked = null; st.view = null; paint(); return }
      st.picked = file
      const r = await A().fivem2Run({ file }).catch(() => null)
      if (S.disposed || st.picked !== file) return
      if (r && r.ok) st.view = r; else { st.picked = null; st.view = null; ctx.toast(T('runFail'), '', 'err') }
      paint()
      const sel = box.querySelector('#fv-run'); if (sel) sel.focus()
    })
    paint()
    return { refresh: paint }
  }
})(typeof window !== 'undefined' ? window : globalThis)
