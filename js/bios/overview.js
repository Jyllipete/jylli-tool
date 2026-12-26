'use strict'
// Overview: the board map and firmware facts, then every row of "what your BIOS is set to". Free. The rows come from lib/bios/readings.js.
;(function (root) {
  const P = root.JylliBiosPure

  function rowText(ctx, r) {
    const { T, has } = ctx
    const vk = P.rowKey('v', r, has), sk = P.rowKey('s', r, has)
    const vars = { ...r.vars }
    return { name: T('n_' + r.id), why: T('w_' + r.id), value: vk ? T(vk, vars) : '', how: sk ? T(sk, vars) : '' }
  }

  /** Where and what, from lib/bios/guide.js: menu path only when the maker documents it, otherwise the names to look for. */
  function whereLines(ctx, r) {
    const { T } = ctx
    const s = r.step
    if (!s) return []
    const names = (s.names || []).join(', ')
    const out = []
    if (s.menu) out.push(`${T('whereH')}: ${s.menu}`)
    if (names) out.push(T(s.menu ? 'whereNames' : 'whereUnknown', { names }))
    if (s.set) out.push(T('chooseVal', { value: s.set }))
    return out
  }

  const needsSteps = r => r.state === 'do' || r.state === 'check'

  function rowHtml(ctx, r) {
    const { T, esc, S } = ctx
    const t = rowText(ctx, r)
    const [tone, glyph] = P.LOOK[r.state] || P.LOOK.info
    const open = S.open.has(r.id)
    const inVisit = S.model.visit && S.model.visit.items.some(i => i.id === r.id)
    const lines = needsSteps(r) ? whereLines(ctx, r) : []
    const body = open ? `<div class="bs-row-b" id="bs-b-${esc(r.id)}">
        <p>${esc(t.why)}</p>
        ${t.how ? `<div><span class="bs-k">${esc(T('stepsH'))}</span><p>${esc(t.how)}</p>${lines.map(l => `<p class="bs-where">${esc(l)}</p>`).join('')}</div>` : ''}
        <p class="bs-muted">${esc(T('howRead'))}: ${esc(T('src_' + r.source))}</p>
        ${r.visit && needsSteps(r) ? `<div class="bs-actions">${inVisit ? `<span class="bs-tag">${JylliIcons.svg('check')}${esc(T('a_inVisit'))}</span>` : `<button type="button" class="nt-sec sm" data-act="addvisit" data-id="${esc(r.id)}" ${root.JylliSign.attrs('biosVisit')}>${JylliIcons.svg('plus')}${esc(T('a_addVisit'))}${root.JylliSign.tag('biosVisit', { word: !S.model.premium })}</button>`}</div>` : ''}
      </div>` : ''
    return `<li class="bs-row" data-row="${esc(r.id)}" data-state="${r.state}">
      <button type="button" class="bs-row-h" data-act="row" data-id="${esc(r.id)}" aria-expanded="${open}"${open ? ` aria-controls="bs-b-${esc(r.id)}"` : ''}>
        <span class="bs-glyph" data-tone="${tone}">${JylliIcons.svg(glyph)}</span>
        <span class="bs-row-n">${esc(t.name)}</span>
        <span class="bs-row-v" data-tone="${tone}">${esc(t.value)}</span>
        <span class="bs-caret">${JylliIcons.svg(open ? 'chevron-up' : 'chevron-down')}</span>
      </button>${body}</li>`
  }

  function facts(ctx) {
    const { T, esc, S, fmtDate } = ctx
    const m = S.model, f = m.facts
    const a = P.age(f.biosAgeDays)
    const item = (k, v, sub) => `<div><dt>${esc(T(k))}</dt><dd>${esc(v == null || v === '' ? T('unread') : v)}${sub ? `<small>${esc(sub)}</small>` : ''}</dd></div>`
    const post = P.seconds(f.postMs)
    const bars = P.trend(m.boots)
    const trend = bars.length > 1 ? `<div class="bs-trend"><span class="bs-k">${esc(T('startTrend', { n: bars.length }))}</span><ul>${bars.map(b => `<li style="--h:${b.h}" title="${esc(fmtDate(b.boot) + ' · ' + T('secondsVal', { s: b.s }))}"><span class="bs-sr">${esc(T('secondsVal', { s: b.s }))}</span></li>`).join('')}</ul></div>` : ''
    return `<div class="bs-fw"><h3 class="bs-h">${esc(T('fwH'))}</h3><dl>
      ${item('fwVersion', f.biosVersion, f.biosVendor)}
      ${item('fwDate', f.biosDate, a ? T(a.k, { n: a.n }) : '')}
      ${f.agesa ? item('fwAgesa', f.agesa) : ''}
      ${item('fwStart', post != null ? T('secondsVal', { s: post }) : null)}
      ${item('fwMode', f.uefi === true ? 'UEFI' : f.uefi === false ? T('v_bootmode_legacy') : null)}
    </dl>${trend}</div>`
  }

  function doctor(ctx) {
    const { T, esc, S, has } = ctx
    const list = (S.model.findings || []).filter(f => has('doctor_' + f.id + '_title'))
    if (!list.length) return ''
    return `<details class="bs-block bs-doctor"${S.doctorOpen ? ' open' : ''}><summary data-act="doctor">${esc(T('doctorH'))}</summary><ul>${list.map(f => `<li data-level="${esc(f.level)}">${JylliIcons.svg(f.level === 'ok' ? 'circle-check' : f.level === 'block' ? 'circle-xmark' : 'circle-info')}<div><b>${esc(T('doctor_' + f.id + '_title'))}</b><span>${esc(T('doctor_' + f.id + '_fix'))}</span></div></li>`).join('')}</ul></details>`
  }

  function render(slot, ctx) {
    const { T, esc, S } = ctx
    const m = S.model
    if (!m) { slot.innerHTML = `<div class="bs-sk" role="status" aria-label="${esc(T('eyeScan'))}">${'<i></i>'.repeat(5)}</div>`; return }
    if (!m.ok) { slot.innerHTML = ''; return }
    if (m.isVM) { slot.innerHTML = doctor(ctx); return }
    const map = root.JylliBiosBoard.html(m.board, ctx)
    const groups = P.GROUPS.map(g => {
      const rows = m.rows.filter(r => r.group === g)
      return rows.length ? `<section class="bs-group"><h4>${esc(T('g_' + g))}</h4><ul class="bs-rows">${rows.map(r => rowHtml(ctx, r)).join('')}</ul></section>` : ''
    }).join('')
    slot.innerHTML = `
      <div class="bs-block bs-top">
        ${map ? `<div class="bs-board"><h3 class="bs-h">${esc(T('boardH'))}</h3>${map}<p class="bs-muted">${esc(T('boardNote'))}</p></div>` : ''}
        ${facts(ctx)}
      </div>
      <div class="bs-block"><h3 class="bs-h">${esc(T('setH'))}</h3><p class="bs-muted">${esc(T('setRisk'))}</p>${groups}</div>
      <div class="bs-block bs-myths"><h3 class="bs-h">${esc(T('mythH'))}</h3><ul>${(m.myths || []).map(id => `<li>${JylliIcons.svg('ban')}<span>${esc(T('myth_' + id))}</span></li>`).join('')}</ul></div>
      ${m.premium ? '' : `<div class="bs-block bs-pro" data-sg-home><div><h3 class="bs-h">${root.JylliSign.tag('biosVisit', { press: true })} ${esc(T('proH'))}</h3><p>${esc(T('proL'))}</p></div><button type="button" class="nt-cta" data-sg-open="biosVisit">${root.JylliSign.mark('biosVisit', 'j-ic')}${esc(T('proGo'))}</button></div>`}
      ${doctor(ctx)}`
  }

  root.JylliBiosOverview = { render, rowText, whereLines }
})(typeof window !== 'undefined' ? window : globalThis)
