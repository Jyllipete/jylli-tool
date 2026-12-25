'use strict'
// CPU & Memory › Overview: one headline, the core map with the memory bar, the "what can hold it back" checklist (lib/cpumem/limits.js) and the programs
// using the PC right now. Everything that changes every second is patched in place; a row's node survives, so focus and open rows stay.
;(function (root) {
  const api = { mount() { return null } }
  root.JylliCpuMemOverview = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const SHOWN = 6
  const fk = id => String(id).replace(/-/g, '_')

  api.mount = function (slot, ctx) {
    const { T, Tn, esc, el, S, P } = ctx
    slot.innerHTML = `
      <section class="cm-head" data-tone="idle">
        <p class="cm-eyebrow"><span class="cm-dot"></span><span data-eyebrow></span></p>
        <h2 class="cm-title" data-title></h2>
        <p class="cm-lead" data-lead></p>
        <p class="cm-sr" role="status" data-say></p>
        <div class="cm-actions" data-actions></div>
      </section>
      <section class="cm-block" data-tour="cm-die">
        <div class="cm-sh"><h3 class="cm-h" data-cpu></h3><span class="cm-muted" data-cpufacts></span></div>
        <dl class="cm-facts cm-pkg" data-pkg></dl>
        <div class="cm-map" data-map></div>
      </section>
      <section class="cm-block" data-tour="cm-mem" data-mem></section>
      <section class="cm-block" data-tour="cm-finds">
        <div class="cm-sh"><h3 class="cm-h">${esc(T('checkTitle'))}</h3><span class="cm-muted" data-sum></span></div>
        <div class="cm-groups">
          ${['cpu', 'mem'].map(g => `<div class="cm-group"><h4>${esc(T('group_' + g))}</h4><ul class="cm-checks" data-group="${g}"></ul></div>`).join('')}
        </div>
      </section>
      <section class="cm-block cm-programs">
        <div class="cm-sh"><h3 class="cm-h">${esc(T('progTitle'))}</h3>
          <div class="cm-toggle" role="group" aria-label="${esc(T('progSort'))}">${['cpu', 'mb'].map(k => `<button type="button" data-act="sort" data-sort="${k}" aria-pressed="${k === 'cpu'}">${esc(T('sort_' + k))}</button>`).join('')}</div>
        </div>
        <ul class="cm-progs" data-progs></ul>
        <p class="cm-muted" data-prognote></p>
        <div class="cm-row-act"><button type="button" class="cm-sec sm" data-act="processes">${JylliIcons.svg('list-check')}${esc(T('openProcesses'))}</button></div>
      </section>`
    const q = s => slot.querySelector(s)
    const head = q('.cm-head'), say = q('[data-say]'), actionsEl = q('[data-actions]'), pkg = q('[data-pkg]')
    const map = root.JylliCpuMemMap.mount(q('[data-map]'), ctx)
    const mem = root.JylliCpuMemMem.mount(q('[data-mem]'), { T, esc, P, onFree: () => ctx.api.cpumem2FreeStandby() })
    const set = (e, v) => { if (e && e.textContent !== v) e.textContent = v }
    const setHtml = (e, v) => { if (e.__html !== v) { e.__html = v; e.innerHTML = v } }
    let topoKey = '', sort = 'cpu', said = ''
    const openRows = new Set(), rowEls = new Map(), progEls = new Map(), progNote = new Map()

    // ── headline ──
    const btn = (cls, act, icon, label, extra = '') => `<button type="button" class="${cls}" data-act="${act}"${extra}>${icon ? JylliIcons.svg(icon) : ''}${esc(label)}</button>`
    function paintHead() {
      const m = ctx.model()
      let tone = 'idle', eyebrow = '', title = '', lead = '', actions = ''
      if (S.phase === 'running') {
        const p = S.progress
        tone = 'accent'; eyebrow = T('eyeRun'); title = T('vRun')
        lead = p && p.id ? T('leadRun', { name: ctx.nameOf(p.id), step: p.step || 1, total: p.total || S.runIds.size }) : T('leadRunRp')
        actions = `<button type="button" class="cm-cta" disabled>${JylliIcons.svg('circle-notch', { cls: 'j-spin' })}${esc(T('working'))}</button>`
      } else if (!m) {
        eyebrow = T('eyeScan')
        title = T(S.failed ? 'vUnread' : 'vScan'); lead = T(S.failed ? 'vUnreadS' : 'leadScan')
        if (S.failed) actions = btn('cm-cta', 'rescan', 'arrows-rotate', T('retry'))
      } else {
        const v = P.verdict(m, ctx.finds(), S.live === 'paused')
        tone = v.tone
        const when = S.reading ? T('eyeReading') : S.when ? T('eyeRead', { when: ctx.agoText(S.when) }) : T('eyeNever')
        eyebrow = [S.live === 'on' ? T('eyeLive') : S.live === 'paused' ? T('eyePaused') : '', when].filter(Boolean).join(' · ')
        let used = ''
        if (v.kind === 'finding') {
          title = T('fT_' + fk(v.id), v.vars); lead = T('fS_' + fk(v.id), v.vars)
          const a = P.actionOf(v.finding)
          if (a) { actions += btn('cm-cta', 'find', a.kind === 'switch' ? 'wand-magic-sparkles' : 'arrow-right', T(a.label), ` data-fid="${esc(v.id)}"`); if (a.kind === 'switch') used = a.id }
        } else if (v.kind === 'clean') { title = T('vClean'); lead = T(v.vars.paused ? 'vCleanPaused' : 'vCleanS') }
        else if (v.kind === 'unread') { title = T('vUnread'); lead = T('vUnreadS') }
        else { const k = v.kind === 'drift' ? 'vDrift' : 'vOpen'; title = Tn(k, v.vars.n); lead = T(k + 'S') }
        const rec = m.recommendedIds.filter(id => id !== used), drift = m.drifted.filter(id => id !== used)
        if (drift.length) actions += btn(actions ? 'cm-sec warn' : 'cm-cta', 'putback', 'rotate-left', Tn('ctaPutBack', drift.length))
        if (rec.length) actions += btn(actions ? 'cm-sec' : 'cm-cta', 'recommended', 'wand-magic-sparkles', Tn('ctaApply', rec.length), ' data-tour="cm-recommended"')
        actions += btn('cm-sec', 'rescan', 'arrows-rotate', T('rescan'), S.reading ? ' disabled' : '')
        if (S.lastBatch) actions += btn('cm-sec', 'undolast', 'rotate-left', T('undoLast'), ' data-tour="cm-undo"')
      }
      head.dataset.tone = tone
      set(q('[data-eyebrow]'), eyebrow); set(q('[data-title]'), title); set(q('[data-lead]'), lead)
      const focusAct = actionsEl.contains(document.activeElement) ? document.activeElement.dataset.act : null
      setHtml(actionsEl, actions)
      if (focusAct) { const f = actionsEl.querySelector(`[data-act="${focusAct}"]`); if (f && f !== document.activeElement) f.focus({ preventScroll: true }) }
      // Only a changed verdict is announced; live numbers never are.
      if (title && title !== said) { said = title; say.textContent = title }
    }

    // ── processor, core map, memory modules ──
    function paintCpu() {
      const f = S.facts
      const cpu = f && f.cpu
      set(q('[data-cpu]'), cpu ? cpu.name.replace(/\(R\)|\(TM\)|CPU /g, '').replace(/\s+\d+-Core Processor/i, '').replace(/\s+/g, ' ').trim() : T('cpuUnknown'))
      const facts = []
      if (cpu) facts.push(T('factCores', { c: cpu.cores || '?', t: cpu.threads || '?' }))
      if (f && f.scheme) facts.push(T('plan_' + f.scheme))
      set(q('[data-cpufacts]'), facts.join(' · '))
      if (f && f.topo) { const key = f.topo.ok ? JSON.stringify(f.topo.groups.map(g => [g.id, g.l3MB, g.vcache, g.cores])) : 'none'; if (key !== topoKey) { topoKey = key; map.setTopo(f.topo); if (S.frame) map.update(S.frame) } }
      if (f && f.mods) mem.setModules(f.mods)
    }
    function paintPackage() {
      const r = P.packageRead(S.frame, ctx.base())
      const tel = k => (root.JylliTelemetry && root.JylliTelemetry.value ? root.JylliTelemetry.value(k) : null)
      const t = tel('cpu.temp.package'), w = tel('cpu.power')
      const cell = (k, v, tone) => `<div data-tone="${tone || ''}"><dt>${esc(T(k))}</dt><dd>${v}</dd></div>`
      const paused = S.live === 'paused'
      setHtml(pkg, cell('pkgLoad', paused || r.util == null ? '–' : r.util + '%')
        + cell('pkgClock', !paused && r.mhz ? P.fmtGHz(r.mhz) + ' GHz' : '–')
        + cell('pkgParked', !paused && S.frame ? String(r.parked) : '–')
        + (t != null ? cell('pkgTemp', Math.round(t) + ' °C', t >= 95 ? 'bad' : t >= 85 ? 'warn' : '') : '')
        + (w != null ? cell('pkgPower', Math.round(w) + ' W') : ''))
    }

    // ── what can hold it back ──
    function rowLine(r) {
      const v = r.vars || {}
      if (r.state === 'limit' || r.state === 'note') return T('fT_' + fk(r.finds[0].id), r.finds[0].vars)
      if (r.state === 'choice') return T(v.hvci ? 'rowChoice_hvci' : 'rowChoice_vbs')
      if (r.state === 'unknown') return T('rowUnknown_' + r.id)
      const vars = { ...v, ghz: v.mhz ? P.fmtGHz(v.mhz) : '–', total: v.totalMB ? P.fmtMB(v.totalMB) : '', size: v.mb ? P.fmtMB(v.mb) : '' }
      if (r.id === 'channels' && v.channels) return Tn('rowClear_channels', v.channels)
      return T('rowClear_' + r.id, vars)
    }
    function rowBody(r) {
      const parts = [`<p>${esc(T('rowWhy_' + r.id))}</p>`]
      for (const f of r.finds) {
        const a = P.actionOf(f)
        const action = a && a.kind !== 'consumers' ? `<button type="button" class="cm-sec sm" data-act="find" data-fid="${esc(f.id)}">${esc(T(a.label))}</button>` : a ? `<button type="button" class="cm-sec sm" data-act="programs">${esc(T(a.label))}</button>` : ''
        parts.push(`<div class="cm-find"><p>${r.finds.length > 1 ? `<b>${esc(T('fT_' + fk(f.id), f.vars))}</b> ` : ''}${esc(T('fS_' + fk(f.id), f.vars))}</p>${action}</div>`)
      }
      if (r.state === 'choice' && !r.finds.length) parts.push(`<div class="cm-find"><button type="button" class="cm-sec sm" data-act="reveal" data-id="${r.vars.hvci ? 'hvci-offload' : 'vbs-disable'}">${esc(T('actReveal'))}</button></div>`)
      return parts.join('')
    }
    function rowEl(id) {
      let li = rowEls.get(id)
      if (li) return li
      li = el('li', 'cm-check')
      li.innerHTML = `<button type="button" class="cm-check-h" data-act="row" data-row="${esc(id)}" aria-expanded="false" aria-controls="cmr-${esc(id)}"><span class="cm-glyph"></span><span class="cm-check-t"><span class="cm-check-n">${esc(T('row_' + id))}</span><span class="cm-check-v"></span></span><span class="cm-check-s"></span>${JylliIcons.svg('chevron-down', { cls: 'cm-chev' })}</button><div class="cm-check-b" id="cmr-${esc(id)}" hidden></div>`
      rowEls.set(id, li)
      return li
    }
    function paintChecks() {
      const L = root.JylliCpuMemLimits
      if (!L || !S.facts) { for (const u of slot.querySelectorAll('.cm-checks')) setHtml(u, '<li class="cm-sk"></li><li class="cm-sk"></li><li class="cm-sk"></li>'); return }
      const temp = root.JylliTelemetry && root.JylliTelemetry.value ? root.JylliTelemetry.value('cpu.temp.package') : null
      const rows = L.order(L.build({ facts: S.facts, finds: ctx.finds(), frames: S.frames, temp }))
      const n = L.summary(rows)
      set(q('[data-sum]'), [n.limit ? Tn('sumLimit', n.limit) : T('sumLimitNone'), n.note ? Tn('sumNote', n.note) : '', n.choice ? Tn('sumChoice', n.choice) : '', n.unknown ? Tn('sumUnknown', n.unknown) : ''].filter(Boolean).join(' · '))
      for (const g of ['cpu', 'mem']) {
        const list = q(`.cm-checks[data-group="${g}"]`), want = rows.filter(r => r.group === g)
        for (const sk of list.querySelectorAll('.cm-sk')) sk.remove()
        list.__html = null
        for (const r of want) {
          const li = rowEl(r.id), open = openRows.has(r.id)
          if (li.dataset.state !== r.state) { li.dataset.state = r.state; li.querySelector('.cm-glyph').innerHTML = JylliIcons.svg(P.STATE_GLYPH[r.state]) }
          set(li.querySelector('.cm-check-v'), rowLine(r))
          set(li.querySelector('.cm-check-s'), T('state_' + r.state))
          li.querySelector('.cm-check-h').setAttribute('aria-expanded', String(open))
          const body = li.querySelector('.cm-check-b')
          body.hidden = !open
          if (open) setHtml(body, rowBody(r))
        }
        const now = [...list.children].map(c => c.dataset.id).join()
        const next = want.map(r => r.id)
        for (const li of [...list.children]) if (!next.includes(li.dataset.id)) li.remove()
        for (const id of next) rowEls.get(id).dataset.id = id
        if (now !== next.join()) {
          const focus = list.contains(document.activeElement) ? document.activeElement : null
          for (const id of next) list.appendChild(rowEls.get(id))
          if (focus && focus.isConnected) focus.focus({ preventScroll: true })
        }
      }
    }

    // ── using it now ──
    function progEl(name) {
      let li = progEls.get(name)
      if (li) return li
      li = el('li', 'cm-prog')
      li.dataset.name = name
      li.innerHTML = `${JylliArt.icon({ name, exe: name }, { cls: 'cm-prog-art' })}<span class="cm-prog-n"><b></b><span></span></span><svg class="cm-trend" viewBox="0 0 80 22" preserveAspectRatio="none" aria-hidden="true"><polyline fill="none"/></svg><span class="cm-prog-v" data-cpu></span><span class="cm-prog-v" data-mb></span><span class="cm-prog-a"></span>`
      progEls.set(name, li)
      return li
    }
    const quietOf = name => (S.rules.quiet || {})[String(name).toLowerCase()]
    function paintPrograms() {
      const list = q('[data-progs]'), noteEl = q('[data-prognote]')
      const F = root.JylliCpuMemFindings
      const all = F ? F.topPrograms(S.frames, (S.facts && S.facts.games) || []) : []
      let msg = ''
      if (S.live === 'paused') msg = T('progPaused')
      else if (!all.length) msg = S.live === 'off' ? T('progOff') : T('progWait')
      const rows = S.live === 'paused' ? [] : all.slice().sort((a, b) => (sort === 'cpu' ? b.cpu - a.cpu || b.mb - a.mb : b.mb - a.mb)).slice(0, SHOWN)
      // a program that was quieted stays listed so it can be put back, even when it is no longer busy
      for (const [stem, rec] of Object.entries(S.rules.quiet || {})) if (!rows.some(r => r.name.toLowerCase() === stem)) rows.push(all.find(r => r.name.toLowerCase() === stem) || { name: rec.name, cpu: null, mb: null, trend: [] })
      set(noteEl, msg || T('progNote'))
      const names = rows.map(r => r.name)
      for (const li of [...list.children]) if (!names.includes(li.dataset.name)) li.remove()
      const focus = list.contains(document.activeElement) ? document.activeElement : null
      // order follows the sort, but never moves under a pointer or keyboard that is on the list
      const hold = !!focus || list.matches(':hover')
      rows.forEach((r, i) => {
        const li = progEl(r.name)
        if (li.parentNode !== list) list.insertBefore(li, hold ? null : list.children[i] || null)
        else if (!hold && list.children[i] !== li) list.insertBefore(li, list.children[i] || null)
        const quiet = quietOf(r.name)
        set(li.querySelector('.cm-prog-n b'), P.progName(r.name))
        set(li.querySelector('.cm-prog-n span'), [r.n > 1 ? T('progProcs', { n: r.n }) : '', r.game ? T('progGame') : '', quiet ? T('progQuiet') : '', progNote.get(r.name) || ''].filter(Boolean).join(' · '))
        li.querySelector('polyline').setAttribute('points', P.trendPoints(r.trend, 80, 22, 25))
        set(li.querySelector('[data-cpu]'), r.cpu == null ? '–' : r.cpu + '%')
        set(li.querySelector('[data-mb]'), r.mb == null ? '–' : P.fmtMB(r.mb))
        const action = quiet ? `<button type="button" class="cm-sec sm" data-act="unquiet" data-name="${esc(r.name)}">${esc(T('putBackNormal'))}</button>`
          : r.game || (window.JylliProcProtect && window.JylliProcProtect.isProtected(r.name)) ? '' : `<button type="button" class="cm-sec sm" data-act="quiet" data-name="${esc(r.name)}" title="${esc(T('quietHint'))}" aria-label="${esc(T('quietFor', { name: P.progName(r.name) }))}">${esc(T('quiet'))}</button>`
        const cell = li.querySelector('.cm-prog-a'), had = cell.contains(document.activeElement)
        setHtml(cell, action)
        // quiet <-> back to normal swaps the button: the keyboard stays where it was
        if (had && !cell.contains(document.activeElement)) { const b = cell.querySelector('button'); if (b) b.focus({ preventScroll: true }) }
      })
    }

    async function quiet(name, undo) {
      progNote.set(name, T('working')); paintPrograms()
      let r = null
      try { r = await (undo ? ctx.api.cpumem2Unquiet({ name }) : ctx.api.cpumem2Quiet({ name })) } catch (e) { r = null }
      if (ctx.S.disposed) return
      if (r && r.rules) ctx.applyRules(r)
      if (r && r.ok) progNote.set(name, undo ? T('unquietDone') : T(r.eco ? 'quietDoneEco' : 'quietDone'))
      else { const k = 'quietErr_' + ((r && r.error) || 'x'); progNote.set(name, T(ctx.has(k) ? k : 'quietErr_x')) }
      paintPrograms()
    }

    slot.addEventListener('click', e => {
      const t = e.target.closest('[data-act]'); if (!t || !slot.contains(t)) return
      if (t.dataset.act === 'row') { const id = t.dataset.row; if (openRows.has(id)) openRows.delete(id); else openRows.add(id); paintChecks() }
      else if (t.dataset.act === 'sort') { sort = t.dataset.sort; for (const b of slot.querySelectorAll('[data-sort]')) b.setAttribute('aria-pressed', String(b.dataset.sort === sort)); t.blur(); paintPrograms(); t.focus({ preventScroll: true }) }
      else if (t.dataset.act === 'quiet') quiet(t.dataset.name, false)
      else if (t.dataset.act === 'unquiet') quiet(t.dataset.name, true)
      else if (t.dataset.act === 'processes') { if (root.showPage) root.showPage('process-manager') }
      else if (t.dataset.act === 'programs') q('.cm-programs').scrollIntoView({ behavior: ctx.still() ? 'auto' : 'smooth', block: 'center' })
    })

    return {
      paint() { paintHead(); paintCpu(); paintPackage(); paintChecks(); paintPrograms() },
      paintHead,
      paintLive() { paintHead(); paintPackage(); paintChecks(); paintPrograms() },
      onFrame(f) {
        map.update(f)
        mem.update(root.JylliCpuMemMemory.strata(f.mem))
        paintPackage()
        if (Array.isArray(f.procs)) paintPrograms()
      },
      destroy() { map.destroy(); mem.destroy() },
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
