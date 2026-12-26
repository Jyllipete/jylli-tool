'use strict'
// Processes tab: HTML builders (rows, rail cards, detail and confirm sheets). Nothing here reads the PC or decides anything; page.js owns state and passes `ctx`.
;(function (root) {
  const V = {}
  root.JylliProcessesViews = V
  if (typeof module !== 'undefined' && module.exports) module.exports = V
  if (typeof document === 'undefined') return

  const act = (ctx, name, r, cls, icon, label, aria, extra, lead) =>
    `<button type="button" class="${cls}" data-act="${name}" data-id="${ctx.esc(r.id)}" aria-label="${ctx.esc(aria)}"${extra || ''}>${lead || (icon ? JylliIcons.svg(icon) : '')}${label ? `<span>${ctx.esc(label)}</span>` : ''}</button>`

  /** Freeze / Resume / End for one row. A protected row offers none of them and says so. */
  V.actions = function (ctx, r, compact) {
    const { T, esc, S } = ctx
    const name = ctx.label(r), busy = S.busy.has(r.id)
    const dis = busy ? ' aria-disabled="true"' : ''       // not `disabled`: the button keeps keyboard focus while Windows works
    if (r.frozen === 'jylli') {
      return act(ctx, 'thaw', r, 'nt-cta sm', busy ? 'circle-notch spin' : 'play', T('resume'), T('resumeA', { name }), dis) +
        (compact ? '' : act(ctx, 'kill', r, 'nt-sec sm warn', 'xmark', T('end'), T('endA', { name }), dis))
    }
    if (r.prot) return `<span class="px-lock" title="${esc(T('prot_' + r.prot))}">${JylliIcons.svg('shield-halved')}${esc(T('protected'))}</span>`
    let h = ''
    if (r.frozen !== 'other') {
      const locked = !(S.snap && S.snap.premium)
      // Premium: the button carries the mark as its icon; a locked one also says Premium beside it
      h += act(ctx, locked ? 'premium' : 'freeze', r, 'nt-sec sm', busy ? 'circle-notch spin' : 'snowflake', T('freeze'), T(locked ? 'freezeLockedA' : 'freezeA', { name }), dis + (locked ? ' data-sg-open="freeze"' : ' ' + root.JylliSign.attrs('freeze')), busy ? '' : root.JylliSign.mark('freeze', 'j-ic')) + (locked ? root.JylliSign.tag('freeze', { word: true }) : '')
    }
    if (!compact) h += act(ctx, 'kill', r, 'nt-sec sm warn', 'xmark', T('end'), T('endA', { name }), dis)
    return h
  }

  V.tags = function (ctx, r) {
    const { T, esc } = ctx
    const tags = []
    if (r.frozen === 'jylli') tags.push(`<span class="nt-chip-s px-frozen">${JylliIcons.svg('snowflake')}${esc(T('tagFrozen'))}</span>`)
    else if (r.frozen === 'other') tags.push(`<span class="nt-chip-s" title="${esc(T('tagSuspendedTip'))}">${JylliIcons.svg('pause')}${esc(T('tagSuspended'))}</span>`)
    if (r.count > 1) tags.push(`<span class="nt-chip-s">${esc(T('nProcesses', { n: r.count }))}</span>`)
    return tags.join('')
  }

  const meter = (pct, tone) => `<span class="px-meter" data-tone="${tone || ''}" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, Math.round(pct)))}%"></i></span>`

  const procArt = (r, name) => (root.JylliArt || require('../ui/art')).mini(r.appId ? { app: r.appId, name } : { name: r.name, exe: r.name })

  /** The cells of one table row. `max` = { cpu, ram } of the shown rows, so the bars compare programs with each other. */
  V.cells = function (ctx, r, max) {
    const { T, esc, P } = ctx
    const name = ctx.label(r)
    const sub = r.count > 1 || name === r.name ? (name === r.name ? '' : r.name) : r.name
    const idText = r.count > 1 ? sub : [sub, 'PID ' + r.pid].filter(Boolean).join(' · ')
    const cpu = r.cpu == null ? '–' : ctx.fmtPct(r.cpu)
    const ramShare = r.ram / Math.max(1, max.ram) * 100
    return `<th scope="row"><div class="px-name"><button type="button" class="px-title" data-act="details" data-id="${esc(r.id)}" aria-label="${esc(T('detailsA', { name }))}">${procArt(r, name)}${esc(name)}</button><span class="px-sub">${esc(idText)}</span></div><div class="px-tags">${V.tags(ctx, r)}</div></th>
      <td class="px-num">${meter(r.cpu == null ? 0 : r.cpu / Math.max(1, max.cpu) * 100, r.cpu >= 50 ? 'warn' : '')}<span>${esc(cpu)}</span></td>
      <td class="px-num">${meter(ramShare, '')}<span>${esc(ctx.fmtMem(r.ram))}</span></td>
      <td class="px-acts"><div>${V.actions(ctx, r)}</div></td>`
  }

  V.hogCard = function (ctx, r) {
    const { T, esc } = ctx
    const name = ctx.label(r)
    const state = r.frozen === 'jylli'
      ? `<span class="px-hog-state">${JylliIcons.svg('snowflake')}${esc(T('tagFrozen'))}</span>`
      : `<span class="px-hog-cpu">${esc(ctx.fmtPct(r.cpu))} CPU</span>`
    return `<button type="button" class="px-title" data-act="details" data-id="${esc(r.id)}" aria-label="${esc(T('detailsA', { name }))}">${procArt(r, name)}${esc(name)}</button>
      <div class="px-hog-sub">${state}<span>${esc(ctx.fmtMem(r.ram))}</span></div><div class="px-hog-act">${V.actions(ctx, r, true)}</div>`
  }

  V.detail = function (ctx, r) {
    const { T, esc } = ctx
    const name = ctx.label(r)
    const rows = [...r.members].sort((a, b) => b.ws - a.ws).slice(0, 40).map(p => `<tr><td>${esc(p.name)}</td><td>${p.pid}</td><td>${p.cpu == null ? '–' : esc(ctx.fmtPct(p.cpu))}</td><td>${esc(ctx.fmtMem(p.ws))}</td><td>${esc(p.frozen === 'jylli' ? T('tagFrozen') : p.frozen === 'other' ? T('tagSuspended') : p.prot ? T('protected') : T('running'))}</td></tr>`).join('')
    const more = r.members.length > 40 ? `<p class="px-foot">${esc(T('moreProcesses', { n: r.members.length - 40 }))}</p>` : ''
    return `<header class="nt-sheet-h"><h3>${esc(name)}</h3><p>${esc(ctx.about(r))}</p></header>
      <div class="px-sheet-b">${r.prot ? `<p class="px-warn">${JylliIcons.svg('shield-halved')}${esc(T('prot_' + r.prot))}</p>` : ''}
        <div class="px-sheet-t" tabindex="0" role="region" aria-label="${esc(T('processList'))}"><table><thead><tr><th scope="col">${esc(T('colProcess'))}</th><th scope="col">PID</th><th scope="col">CPU</th><th scope="col">${esc(T('colRam'))}</th><th scope="col">${esc(T('colState'))}</th></tr></thead><tbody>${rows}</tbody></table></div>${more}</div>
      <footer class="nt-sheet-f"><button type="button" class="nt-sec" data-close>${esc(T('close'))}</button>${V.actions(ctx, r)}</footer>`
  }

  V.killConfirm = function (ctx, r) {
    const { T, esc } = ctx
    const name = ctx.label(r), n = r.targets.length
    const kept = r.members.length - n
    return `<header class="nt-sheet-h"><h3>${esc(T('killT', { name }))}</h3><p>${esc(T(n === 1 ? 'killS_1' : 'killS', { n }))}</p></header>
      <div class="px-sheet-b">${kept > 0 ? `<p class="px-foot">${esc(T('killKept', { n: kept }))}</p>` : ''}${r.homeId || r.appId ? '' : `<p class="px-warn">${JylliIcons.svg('circle-question')}${esc(T('killUnknown'))}</p>`}</div>
      <footer class="nt-sheet-f"><button type="button" class="nt-sec" data-close>${esc(T('cancel'))}</button><button type="button" class="nt-cta px-danger" data-go>${JylliIcons.svg('xmark')}${esc(T('killGo'))}</button></footer>`
  }
})(typeof window !== 'undefined' ? window : globalThis)
