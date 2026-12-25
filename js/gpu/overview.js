'use strict'
// GPU › Overview: one headline, the card live (readings and the last minute), the "what can hold it back" checklist (lib/gpu/limits.js), what Jylli's
// recordings say about the games, and the programs using the card. Everything that changes every second is patched in place; a row's node survives.
;(function (root) {
  const api = { mount() { return null } }
  root.JylliGpuOverview = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const fk = id => String(id).replace(/-/g, '_')

  api.mount = function (slot, ctx) {
    const { T, Tn, esc, el, S, P } = ctx
    slot.innerHTML = `
      <section class="gp-head" data-tone="idle">
        <p class="gp-eyebrow"><span class="gp-dot"></span><span data-eyebrow></span></p>
        <h2 class="gp-title" data-title></h2>
        <p class="gp-lead" data-lead></p>
        <p class="gp-sr" role="status" data-say></p>
        <div class="gp-actions" data-actions></div>
      </section>
      <section class="gp-block" data-tour="gp-live">
        <div class="gp-sh"><h3 class="gp-h" data-card></h3><span class="gp-muted" data-ids></span></div>
        <dl class="gp-readings" data-readings></dl>
        <div data-chart></div>
      </section>
      <section class="gp-block" data-tour="gp-finds">
        <div class="gp-sh"><h3 class="gp-h">${esc(T('checkTitle'))}</h3><span class="gp-muted" data-sum></span></div>
        <div class="gp-groups">${Object.keys(P.CHECK_GROUPS).map(g => `<div class="gp-group"><h4>${esc(T('group_' + g))}</h4><ul class="gp-checks" data-group="${g}"></ul></div>`).join('')}</div>
      </section>
      <section class="gp-block" data-played></section>
      <section class="gp-block gp-programs">
        <div class="gp-sh"><h3 class="gp-h">${esc(T('progTitle'))}</h3><span class="gp-muted">${esc(T('progSub'))}</span></div>
        <div class="gp-use"><ul class="gp-engines" data-engines></ul><div><ul class="gp-progs" data-progs></ul><p class="gp-muted" data-prognote></p></div></div>
      </section>`
    const q = s => slot.querySelector(s)
    const head = q('.gp-head'), say = q('[data-say]'), actionsEl = q('[data-actions]')
    const chart = root.JylliGpuChart.live(q('[data-chart]'), ctx)
    const set = (e, v) => { if (e && e.textContent !== v) e.textContent = v }
    const setHtml = (e, v) => { if (e.__html !== v) { e.__html = v; e.innerHTML = v } }
    let said = ''
    const openRows = new Set(), rowEls = new Map()

    // ── headline ──
    const btn = (cls, act, icon, label, extra = '') => `<button type="button" class="${cls}" data-act="${act}"${extra}>${icon ? JylliIcons.svg(icon) : ''}${esc(label)}</button>`
    function paintHead() {
      const m = ctx.model()
      let tone = 'idle', eyebrow = '', title = '', lead = '', actions = ''
      if (S.phase === 'running') {
        const p = S.progress
        tone = 'accent'; eyebrow = T('eyeRun'); title = T('vRun')
        lead = p && p.id ? T('leadRun', { name: ctx.nameOf(p.id), step: p.step || 1, total: p.total || S.runIds.size }) : T('leadRunRp')
        actions = `<button type="button" class="gp-cta" disabled>${JylliIcons.svg('circle-notch', { cls: 'j-spin' })}${esc(T('working'))}</button>`
      } else if (!m || (!S.read && !S.reading)) {
        const failed = S.failed || (!!m && !S.read)
        eyebrow = failed ? '' : T('eyeScan')
        title = T(failed ? 'vUnread' : 'vScan'); lead = T(failed ? 'vUnreadS' : 'leadScan')
        if (failed) actions = btn('gp-cta', 'rescan', 'arrows-rotate', T('retry'))
      } else {
        const v = P.verdict(m, ctx.finds(), S.live === 'paused')
        tone = v.tone
        const when = S.reading ? T('eyeReading') : S.when ? T('eyeRead', { when: ctx.agoText(S.when) }) : T('eyeNever')
        eyebrow = [S.live === 'on' ? T('eyeLive') : S.live === 'paused' ? T('eyePaused') : '', when].filter(Boolean).join(' · ')
        let used = ''
        if (v.kind === 'finding') {
          title = T('fT_' + fk(v.id), v.vars); lead = T('fS_' + fk(v.id), v.vars)
          const a = P.actionOf(v.finding)
          if (a) { actions += btn('gp-cta', 'find', a.kind === 'switch' ? 'wand-magic-sparkles' : 'arrow-right', T(a.label), ` data-fid="${esc(v.id)}"`); if (a.kind === 'switch') used = a.id }
        } else if (v.kind === 'clean') { title = T('vClean'); lead = T(v.vars.paused ? 'vCleanPaused' : 'vCleanS') }
        else { const k = v.kind === 'drift' ? 'vDrift' : 'vOpen'; title = Tn(k, v.vars.n); lead = T(k + 'S') }
        const rec = m.recommendedIds.filter(id => id !== used), drift = m.drifted.filter(id => id !== used)
        if (drift.length) actions += btn(actions ? 'gp-sec warn' : 'gp-cta', 'putback', 'rotate-left', Tn('ctaPutBack', drift.length))
        if (rec.length) actions += btn(actions ? 'gp-sec' : 'gp-cta', 'recommended', 'wand-magic-sparkles', Tn('ctaApply', rec.length), ' data-tour="gp-recommended"')
        // never invite a load test onto a card with a fault
        if (!actions && tone !== 'danger') actions = btn('gp-cta', 'view', 'stopwatch', T('ctaSpeed'), ' data-view="speed"')
        actions += btn('gp-sec', 'rescan', 'arrows-rotate', T('rescan'), S.reading ? ' disabled' : '')
        if (S.lastBatch) actions += btn('gp-sec', 'undolast', 'rotate-left', T('undoLast'), ' data-tour="gp-undo"')
      }
      head.dataset.tone = tone
      set(q('[data-eyebrow]'), eyebrow); set(q('[data-title]'), title); set(q('[data-lead]'), lead)
      const focusAct = actionsEl.contains(document.activeElement) ? document.activeElement.dataset.act : null
      setHtml(actionsEl, actions)
      if (focusAct) { const f = actionsEl.querySelector(`[data-act="${focusAct}"]`); if (f && f !== document.activeElement) f.focus({ preventScroll: true }) }
      // Only a changed verdict is announced; live numbers never are.
      if (title && title !== said) { said = title; say.textContent = title }
    }

    // ── the card, live ──
    function paintCard() {
      const f = S.facts, gpu = f && f.gpu
      set(q('[data-card]'), gpu ? gpu.name : f ? T('gpuUnknown') : T('gpuReading'))
      set(q('[data-ids]'), P.identity(f).map(c => T('id_' + c.k, c.vars)).join(' · '))
    }
    function paintLive() {
      const paused = S.live === 'paused'
      const list = P.readings(paused ? null : S.frame, (S.facts && S.facts.limits) || {})
      setHtml(q('[data-readings]'), list.map(r => `<div data-tone="${r.tone}"><dt>${esc(T('read_' + r.id))}</dt><dd>${esc(r.value == null ? '–' : r.value)}</dd><dd class="gp-read-sub">${r.ceil ? esc(T(r.id === 'temp' ? 'readHot' : 'readOf', { v: r.ceil })) : ''}</dd></div>`).join(''))
      chart.update(S.frames, (S.facts && S.facts.limits) || {}, paused)
      paintUse()
    }

    // ── what can hold it back ──
    function rowLine(r) {
      const v = r.vars || {}
      if (r.id === 'gamescard' && r.state === 'limit') return Tn('rowGames_limit', v.elsewhere, { total: v.total })
      if (r.id === 'gamescard' && r.state === 'note') return Tn('rowGames_note', v.unset)
      if (r.finds.length) return T('fT_' + fk(r.finds[0].id), r.finds[0].vars)
      if (r.state === 'choice') return T('rowChoice_' + r.id)
      if (r.id === 'hags' && r.state === 'note') return T('rowHags_pending')
      if (r.state === 'unknown') return T('rowUnknown_' + r.id)
      const test = v.fromTest ? ' ' + T('rowFromTest') : ''
      if (r.id === 'hags') return T(v.on ? 'rowClear_hags' : 'rowClear_hagsOff')
      if (r.id === 'vram') return T(v.totalGB ? 'rowClear_vram' : 'rowClear_vramNoTotal', { used: P.fmtMB(v.usedMB), total: v.totalGB })
      if (r.id === 'power') return T(v.w != null && v.limit ? 'rowClear_power' : 'rowClear_powerNone', { w: v.w, limit: v.limit }) + test
      return T('rowClear_' + r.id, v) + test
    }
    function rowBody(r) {
      const parts = [`<p>${esc(T('rowWhy_' + r.id))}</p>`]
      for (const f of r.finds) {
        const a = P.actionOf(f)
        const action = a ? `<button type="button" class="gp-sec sm" data-act="find" data-fid="${esc(f.id)}">${esc(T(a.label))}</button>` : ''
        parts.push(`<div class="gp-find"><p>${r.finds.length > 1 ? `<b>${esc(T('fT_' + fk(f.id), f.vars))}</b> ` : ''}${esc(T('fS_' + fk(f.id), f.vars))}</p>${action}</div>`)
      }
      if (r.id === 'gamescard' && (r.state === 'limit' || r.state === 'note')) parts.push(`<div class="gp-find"><button type="button" class="gp-sec sm" data-act="view" data-view="games">${esc(T('actGames'))}</button></div>`)
      if (r.state === 'unknown' && ['heat', 'power', 'link'].includes(r.id)) parts.push(`<div class="gp-find"><button type="button" class="gp-sec sm" data-act="view" data-view="speed">${esc(T('ctaSpeed'))}</button></div>`)
      return parts.join('')
    }
    function rowEl(id) {
      let li = rowEls.get(id)
      if (li) return li
      li = el('li', 'gp-check')
      li.dataset.id = id
      li.innerHTML = `<button type="button" class="gp-check-h" data-act="row" data-row="${esc(id)}" aria-expanded="false" aria-controls="gpr-${esc(id)}"><span class="gp-glyph"></span><span class="gp-check-t"><span class="gp-check-n">${esc(T('row_' + id))}</span><span class="gp-check-v"></span></span><span class="gp-check-s"></span>${JylliIcons.svg('chevron-down', { cls: 'gp-chev' })}</button><div class="gp-check-b" id="gpr-${esc(id)}" hidden></div>`
      rowEls.set(id, li)
      return li
    }
    function paintChecks() {
      const L = root.JylliGpuLimits
      if (!L || !S.facts) { for (const u of slot.querySelectorAll('.gp-checks')) setHtml(u, '<li class="gp-sk"></li><li class="gp-sk"></li><li class="gp-sk"></li>'); return }
      const rows = L.order(L.build({ facts: S.facts, finds: ctx.finds(), frames: S.frames, test: ctx.lastTest(), games: S.games && S.games.totals }))
      const n = L.summary(rows)
      set(q('[data-sum]'), [n.limit ? Tn('sumLimit', n.limit) : T('sumLimitNone'), n.note ? Tn('sumNote', n.note) : '', n.choice ? Tn('sumChoice', n.choice) : '', n.unknown ? Tn('sumUnknown', n.unknown) : ''].filter(Boolean).join(' · '))
      for (const [g, ids] of Object.entries(P.CHECK_GROUPS)) {
        const list = q(`.gp-checks[data-group="${g}"]`), want = rows.filter(r => ids.includes(r.id))
        for (const sk of list.querySelectorAll('.gp-sk')) sk.remove()
        list.__html = null
        for (const r of want) {
          const li = rowEl(r.id), open = openRows.has(r.id)
          if (li.dataset.state !== r.state) { li.dataset.state = r.state; li.querySelector('.gp-glyph').innerHTML = JylliIcons.svg(P.STATE_GLYPH[r.state]) }
          set(li.querySelector('.gp-check-v'), rowLine(r))
          set(li.querySelector('.gp-check-s'), T('state_' + r.state))
          li.querySelector('.gp-check-h').setAttribute('aria-expanded', String(open))
          const body = li.querySelector('.gp-check-b')
          body.hidden = !open
          if (open) setHtml(body, rowBody(r))
        }
        const next = want.map(r => r.id), now = [...list.children].map(c => c.dataset.id)
        for (const li of [...list.children]) if (!next.includes(li.dataset.id)) li.remove()
        // rows move only when their order changes, so the one being read keeps its focus
        if (now.join() !== next.join()) {
          const focus = list.contains(document.activeElement) ? document.activeElement : null
          for (const id of next) list.appendChild(rowEls.get(id))
          if (focus && focus.isConnected) focus.focus({ preventScroll: true })
        }
      }
    }

    // ── in your games ──
    function paintPlayed() {
      const box = q('[data-played]')
      const head = `<div class="gp-sh"><h3 class="gp-h">${esc(T('playTitle'))}</h3><span class="gp-muted">${esc(T('playSub'))}</span></div>`
      const list = S.played
      if (!list) { setHtml(box, head + '<div class="gp-sk"></div>'); return }
      if (!list.length) { setHtml(box, head + `<div class="gp-empty"><b>${esc(T('playNoneT'))}</b><span>${esc(T('playNoneS'))}</span></div>`); return }
      setHtml(box, head + `<ul class="gp-played">${list.map(g => `<li data-v="${g.verdict}">
        <span class="gp-played-n"><b>${JylliArt.mini({ id: g.id, name: g.name })}${esc(g.name)}</b><span>${esc(Tn('playCount', g.count))}</span></span>
        <span class="gp-played-v"><b>${esc(T('play_' + g.verdict))}</b><span>${esc(T('playS_' + g.verdict))}${g.hot ? ' ' + esc(T('playHot')) : ''}${g.stutter ? ' ' + esc(T('playStutter')) : ''}</span></span>
        <span class="gp-played-f">${g.avgFps ? `<span class="gp-fps"><b>${Math.round(g.avgFps)}</b> FPS</span>` : ''}${g.low1Fps ? `<span>${esc(T('playLow', { n: Math.round(g.low1Fps) }))}</span>` : ''}</span></li>`).join('')}</ul>`)
    }

    // ── using it now ──
    function paintUse() {
      const paused = S.live === 'paused', frame = paused ? null : S.frame
      setHtml(q('[data-engines]'), P.engineRows(frame).map(e => `<li data-busy="${e.v >= 60 ? 1 : 0}"><span>${esc(T('eng_' + e.id))}</span><span class="gp-bar"><i style="width:${Math.max(0, Math.min(100, e.v || 0))}%"></i></span><b>${e.v == null ? '–' : e.v + ' %'}</b></li>`).join(''))
      const rows = paused ? [] : P.procRows(frame)
      setHtml(q('[data-progs]'), rows.map(p => `<li><span class="gp-prog-n">${JylliArt.mini({ name: p.name, exe: p.name })}${esc(p.name)}</span><span class="gp-prog-v">${p.util} %</span><span class="gp-prog-v">${esc(P.fmtMB(p.mb))}</span></li>`).join(''))
      set(q('[data-prognote]'), paused ? T('progPaused') : !frame ? (S.live === 'off' ? T('progOff') : T('progWait')) : rows.length ? '' : T('progNone'))
    }

    slot.addEventListener('click', e => {
      const t = e.target.closest('[data-act="row"]')
      if (!t || !slot.contains(t)) return
      const id = t.dataset.row
      if (openRows.has(id)) openRows.delete(id); else openRows.add(id)
      paintChecks()
    })

    return {
      paint() { paintHead(); paintCard(); paintLive(); paintChecks(); paintPlayed() },
      paintHead, paintLive, paintChecks, paintPlayed,
      onFrame() { paintLive() },
      destroy() {},
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
