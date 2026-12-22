'use strict'
// Windows › Overview: one sentence and one action, what this Windows is, six goals, what changed, the background check and the setup file.
// This file only words and draws; page.js owns the state and handles every data-act.
;(function (root) {
  if (typeof document === 'undefined') return
  const api = { paint() {} }
  root.JylliWindowsOverview = api

  const day = (s, opts) => { const d = new Date(typeof s === 'string' && s.length === 10 ? s + 'T12:00:00' : s); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(root.currentLang === 'fi' ? 'fi-FI' : undefined, opts || { day: 'numeric', month: 'short', year: 'numeric' }) }

  api.paint = function (slot, ctx) {
    const { S, T, esc, P, nameOf, model } = ctx
    const m = model()
    if (!m) {
      slot.innerHTML = `<div role="status" class="wn-ov-wait"><h2 class="wn-title">${esc(T('vScan'))}</h2><p class="wn-lead">${esc(T('leadScan'))}</p>${root.JylliTab.skeleton('rows', 5)}</div>`
      return
    }
    slot.innerHTML = head(m) + facts() + goals(m) + changed(m) + quiet() + setup()

    function head(m) {
      const running = S.phase === 'running'
      const h = running ? { key: 'Run', tone: 'accent', n: S.runIds.size, action: null } : P.headline(m, S.stale)
      const when = !m.live ? T('eyeNever') : S.stale ? T('eyeStale', { when: ctx.agoText(S.when) }) : T('eyeLive', { when: ctx.agoText(S.when) })
      const p = S.progress
      const lead = running ? (p && p.id ? T('leadRun', { name: nameOf(p.id), step: p.step || 1, total: p.total || S.runIds.size }) : T('leadRunRp')) : T('hlS_' + h.key, { n: h.n, jylli: m.verdict.jylli })
      const label = { rescan: T('retry'), putback: T('ctaPutBack', { n: h.n }), reboot: T('restartNow'), recommended: T('ctaReview', { n: h.n }) }[h.action]
      const main = running ? `<button type="button" class="wn-cta" disabled>${JylliIcons.svg('spinner', { cls: 'j-spin' })}${esc(T('working'))}</button>`
        : h.action ? `<button type="button" class="wn-cta" data-act="${h.action}">${esc(label)}</button>` : ''
      const also = !running && m.live && h.action !== 'recommended' && m.recommendedIds.length ? `<button type="button" class="wn-sec" data-act="recommended">${esc(T('ctaReview', { n: m.recommendedIds.length }))}</button>` : ''
      const rescan = h.action === 'rescan' ? '' : `<button type="button" class="wn-sec" data-act="rescan"${S.reading || running ? ' disabled' : ''}>${JylliIcons.svg(S.reading ? 'arrows-rotate spin' : 'arrows-rotate')}${esc(T('recheck'))}</button>`
      const undo = S.lastBatch && !running ? `<button type="button" class="wn-sec" data-act="undolast" data-tour="windows-undo">${JylliIcons.svg('rotate-left')}${esc(T('undoLast'))}</button>` : ''
      return `<header class="wn-head-block" data-tone="${h.tone}" aria-live="polite"><p class="wn-eyebrow"><span class="wn-dot"></span>${esc(when)}</p><h2 class="wn-title">${esc(T('hl_' + h.key, { n: h.n }))}</h2><p class="wn-lead">${esc(lead)}</p><div class="wn-actions">${main}${also}${rescan}${undo}</div></header>`
    }

    function facts() {
      const f = S.facts
      if (!f) return ''
      const list = []
      if (f.name) list.push([T('factWindows'), [f.name, f.version].filter(Boolean).join(' '), f.build ? T('factBuild', { n: f.build }) : ''])
      if (f.supportEnd) list.push([T('factSupport'), day(f.supportEnd, { month: 'long', year: 'numeric' }), f.supportOver ? T('factSupportOver') : '', f.supportOver ? 'warn' : ''])
      if (f.bootAt) list.push([T('factBoot'), day(f.bootAt), ''])
      if (f.updateAt) list.push([T('factUpdate'), day(f.updateAt), ''])
      list.push([T('factRestart'), T(f.restartPending ? 'factRestartYes' : 'factRestartNo'), '', f.restartPending ? 'warn' : ''])
      return `<dl class="wn-facts" aria-label="${esc(T('factsT'))}">${list.map(x => `<div${x[3] ? ` data-tone="${x[3]}"` : ''}><dt>${esc(x[0])}</dt><dd>${esc(x[1])}</dd>${x[2] ? `<dd class="wn-fact-s">${esc(x[2])}</dd>` : ''}</div>`).join('')}</dl>`
    }

    function goals(m) {
      const byId = Object.fromEntries(m.items.map(i => [i.id, i]))
      const rows = m.goals.map(g => {
        const members = g.ids.map(id => {
          const it = byId[id], look = P.statusLook(it.status)
          return `<button type="button" class="wn-mem" data-act="jump" data-id="${esc(id)}" data-tone="${look.tone}" title="${esc(ctx.statusText(it))}">${JylliIcons.svg(look.glyph)}<span>${esc(nameOf(id))}</span><span class="wn-sr">${esc(ctx.statusText(it))}</span></button>`
        }).join('')
        const review = g.todo.length
          ? `<button type="button" class="wn-sec sm" data-act="goal" data-goal="${g.id}"${S.phase === 'running' ? ' disabled' : ''}>${esc(T('review'))}<span class="wn-sr"> ${esc(T('goal_' + g.id))}</span></button>`
          : ''
        return `<article class="wn-goal" data-state="${g.state}" data-goal-row="${g.id}"><span class="wn-goal-ico">${JylliIcons.svg(g.state === 'done' ? 'check' : g.icon)}</span>
          <div class="wn-goal-t"><h4>${esc(T('goal_' + g.id))}</h4><p>${esc(T('goalW_' + g.id))} <span class="wn-give">${esc(T('give_' + g.id))}</span></p><div class="wn-mems">${members}</div></div>
          <div class="wn-goal-end"><span class="wn-goal-n">${esc(g.state === 'done' ? T('goalDone') : T('goalCount', { n: g.done, total: g.total }))}</span>${review}</div></article>`
      }).join('')
      return `<section class="wn-block" data-tour="windows-goals"><h3 class="wn-h">${esc(T('goalsT'))}</h3><div class="wn-goals">${rows}</div></section>`
    }

    function changed(m) {
      const list = S.changes || []
      if (!list.length) return ''
      const byId = Object.fromEntries(m.items.map(i => [i.id, i]))
      const rows = list.filter(c => byId[c.id]).slice(0, 8).map(c => {
        const since = c.buildFrom && c.buildTo && c.buildFrom !== c.buildTo ? T('chSinceBuild', { build: c.buildTo }) : T('chSince', { when: day(c.at) })
        const back = c.to === 'unset' && (byId[c.id].status === 'off' || byId[c.id].status === 'partial' || byId[c.id].status === 'drifted') && byId[c.id].tier < 3
        return `<div class="wn-line"><div class="wn-line-t"><b>${esc(nameOf(c.id))}</b><span>${esc(T(c.to === 'unset' ? 'chUnset' : 'chSet'))} ${esc(since)}</span></div>
          <div class="wn-line-a"><button type="button" class="wn-sec sm" data-act="jump" data-id="${esc(c.id)}">${esc(T('show'))}</button>${back ? `<button type="button" class="wn-sec sm" data-act="flip" data-id="${esc(c.id)}">${esc(T('putBack'))}</button>` : ''}</div></div>`
      }).join('')
      if (!rows) return ''
      return `<section class="wn-block"><div class="wn-sh"><h3 class="wn-h">${esc(T('chT'))}</h3><button type="button" class="wn-sec sm" data-act="seen">${esc(T('chSeen'))}</button></div><p class="wn-muted">${esc(T('chS'))}</p><div class="wn-lines">${rows}</div></section>`
    }

    function quiet() {
      const runs = S.quiet || [], last = runs[runs.length - 1], prev = runs[runs.length - 2]
      let body = ''
      if (S.quietBusy) body = `<p class="wn-busy" role="status">${JylliIcons.svg('spinner', { cls: 'j-spin' })}${esc(T('qBusy'))}</p>`
      else if (last) {
        const cmp = S.quietCompare
        const diff = prev ? `<p class="wn-q-diff" data-cmp="${cmp || 'same'}">${esc(T('qCmp_' + (cmp || 'same'), { before: prev.median, after: last.median, when: ctx.agoText(prev.at) }))}</p>` : `<p class="wn-muted">${esc(T('qFirst'))}</p>`
        const top = last.top.length ? `<ul class="wn-q-top">${last.top.map(t => `<li><span>${esc(t.name)}</span><b>${t.cpu}%</b></li>`).join('')}</ul>` : ''
        body = `<div class="wn-q"><div class="wn-q-num"><b>${last.median}%</b><span>${esc(T('qMedian', { lo: last.lo, hi: last.hi, n: last.processes }))}</span></div>${top}</div>${diff}`
      }
      return `<section class="wn-block"><div class="wn-sh"><h3 class="wn-h">${esc(T('qT'))}</h3><button type="button" class="wn-sec sm" data-act="quiet"${S.quietBusy || S.phase === 'running' ? ' disabled' : ''}>${esc(T(last ? 'qAgain' : 'qRun'))}</button></div><p class="wn-muted">${esc(T('qS'))}</p>${body}</section>`
    }

    function setup() {
      return `<section class="wn-block"><div class="wn-sh"><h3 class="wn-h">${esc(T('suT'))}</h3><div class="wn-line-a"><button type="button" class="wn-sec sm" data-act="save"${m.live ? '' : ' disabled'}>${JylliIcons.svg('floppy-disk')}${esc(T('suSave'))}</button><button type="button" class="wn-sec sm" data-act="load"${m.live && S.phase !== 'running' ? '' : ' disabled'}>${JylliIcons.svg('folder-open')}${esc(T('suLoad'))}</button></div></div><p class="wn-muted">${esc(T('suS'))}</p></section>`
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
