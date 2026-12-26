'use strict'
// CPU & Memory › Per game (Premium): one row per program with its core plan and CPU priority, showing what Windows really has; below it the CPU-or-GPU
// check for a running game. Everything here acts on one named program.
;(function (root) {
  const api = { mount() { return null } }
  root.JylliCpuMemGames = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const LEVELS = ['above', 'high']

  api.mount = function (slot, ctx) {
    const { T, esc, S, P } = ctx
    const st = { added: [], prio: {}, unread: false, finding: false, running: [], busy: '', notes: new Map(), bn: { on: false, tick: null } }
    let disposed = false, bnUnsub = null

    const plans = () => (S.facts && S.facts.plans) || []
    const logical = () => (S.facts && S.facts.topo && S.facts.topo.logical) || 0
    const withExe = v => { const n = String(v || '').trim().toLowerCase(); return n && !/\.exe$/.test(n) ? n + '.exe' : n }
    const look = (map, exe) => { for (const [k, v] of Object.entries(map || {})) if (k.toLowerCase() === exe) return v; return undefined }

    function premiumPitch() {
      return `<section class="cm-head" data-tone="idle"><h2 class="cm-title">${root.JylliSign.tag('gameCores', { press: true })} ${esc(T('gmPitchT'))}</h2><p class="cm-lead">${esc(T('gmPitchS'))}</p><ul class="cm-ticks">${[1, 2, 3].map(n => `<li>${JylliIcons.svg('check')}${esc(T('gmPitch' + n))}</li>`).join('')}</ul><div class="cm-actions"><button type="button" class="cm-cta" data-sg-open="gameCores">${root.JylliSign.mark('gameCores', 'j-ic')}${esc(T('gmUnlock'))}</button></div></section>`
    }

    /** One dot per logical processor, lit when the plan keeps it. */
    function threadStrip(plan) {
      const n = logical()
      if (!plan || !n || n > 64 || !plan.cpus) return ''
      const keep = new Set(plan.cpus)
      return `<span class="cm-threads" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i data-on="${keep.has(i) ? 1 : 0}"></i>`).join('')}</span>`
    }

    function rowHtml(exe) {
      const rules = S.rules.rules || {}, pinned = S.rules.pinned || {}
      const kind = look(rules, exe) || (look(pinned, exe) || {}).kind || ''
      const remember = !!look(rules, exe)
      const level = look(st.prio, exe) || ''
      const plan = plans().find(p => p.kind === kind)
      const note = st.notes.get(exe)
      const busy = st.busy === exe
      const opt = (v, label, cur) => `<option value="${v}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`
      const status = [look(pinned, exe) ? T('pinnedNow') : '', kind && plan ? T('planKeeps', { n: plan.count, t: plan.total }) : '', level ? T('prioNow', { level: T('prio_' + level) }) : ''].filter(Boolean).join(' · ')
      const coreSel = plans().length ? `<label>${esc(T('planLabel'))}<select data-f="plan"${busy ? ' aria-busy="true"' : ''}>${opt('', T('planAll'), kind)}${plans().map(p => opt(p.kind, T('plan_' + p.kind), kind)).join('')}</select></label>
        <label class="cm-check-l">${JylliControls.sw({ as: 'input', on: remember, disabled: !kind, attrs: { 'data-f': 'remember' } })}<span>${esc(T('planRemember'))}</span></label>` : ''
      const levels = LEVELS.includes(level) || !level ? LEVELS : [...LEVELS, level]
      return `<li class="cm-game" data-exe="${esc(exe)}">
        <div class="cm-game-h"><span class="cm-line-t"><b>${esc(P.progName(exe))}</b><span>${esc(status || T('gmDefault'))}</span></span>${threadStrip(plan)}<button type="button" class="cm-sec sm" data-act="remove" aria-label="${esc(T('gmRemove', { name: P.progName(exe) }))}"${busy ? ' aria-busy="true"' : ''}>${esc(T('forget'))}</button></div>
        <div class="cm-game-c">${coreSel}<label>${esc(T('prioLabel'))}<select data-f="prio"${busy ? ' aria-busy="true"' : ''}>${opt('', T('prio_normal'), level)}${levels.map(l => opt(l, T('prio_' + l), level)).join('')}</select></label></div>
        <p class="cm-note" data-tone="${note ? note.tone : ''}" role="status">${note ? esc(note.text) : ''}</p></li>`
    }

    function bnHtml() {
      const t = st.bn.tick
      let body = ''
      if (st.bn.on) {
        const label = t && t.bottleneck === 'cpu' ? T('bnCpu') : t && t.bottleneck === 'gpu' ? T('bnGpu') : T('bnCapturing')
        const ms = v => (v != null ? v.toFixed(1) + ' ms' : '–')
        body = `<p class="cm-bn" data-b="${t && t.bottleneck ? esc(t.bottleneck) : ''}">${esc(label)}</p>
          ${t && t.cpuMs != null ? `<dl class="cm-facts"><div><dt>CPU</dt><dd>${ms(t.cpuMs)}</dd></div><div><dt>GPU</dt><dd>${ms(t.gpuMs)}</dd></div><div><dt>${esc(T('bnFrame'))}</dt><dd>${esc(t.frameMs != null ? t.frameMs + ' ms' : '–')}</dd></div><div><dt>${esc(T('bnP99'))}</dt><dd>${esc(t.frameP99 != null ? t.frameP99 + ' ms' : '–')}</dd></div></dl>` : ''}
          <p class="cm-muted">${esc(T('bnRunning'))}</p>`
      }
      return `<div class="cm-sh"><h3 class="cm-h">${esc(T('bnTitle'))}</h3><button type="button" class="cm-sec sm" data-act="${st.bn.on ? 'bnStop' : 'bnStart'}">${JylliIcons.svg(st.bn.on ? 'stop' : 'play')}${esc(T(st.bn.on ? 'stop' : 'start'))}</button></div><p class="cm-muted">${esc(T('bnHint'))}</p>${body}`
    }

    function paint() {
      if (disposed) return
      if (!S.premium) { slot.innerHTML = premiumPitch(); return }
      const a = slot.contains(document.activeElement) ? document.activeElement : null
      const row = a && a.closest('.cm-game')
      const key = a ? { exe: row ? row.dataset.exe : null, f: a.dataset.f || '', act: a.dataset.act || '', value: a.matches('[data-add]') ? a.value : null } : null
      const typed = (slot.querySelector('[data-add]') || {}).value || ''
      const list = P.gameRows(S.rules, st.prio, st.added)
      const known = [...new Set([...st.running, ...((S.facts && S.facts.games) || [])].map(withExe).filter(x => x && !list.includes(x)))]
      slot.innerHTML = `<section class="cm-head" data-tone="idle"><h2 class="cm-title">${root.JylliSign.tag('gameCores')} ${esc(T('gmTitle'))}</h2><p class="cm-lead">${esc(T('gmLead'))}</p></section>
        <section class="cm-block">
          <form class="cm-add" novalidate><label><span class="cm-sr">${esc(T('exeLabel'))}</span><input type="text" data-add list="cm-games-list" placeholder="game.exe" spellcheck="false" autocomplete="off" value="${esc(typed)}"></label><datalist id="cm-games-list">${known.map(g => `<option value="${esc(g)}"></option>`).join('')}</datalist>
            <button type="submit" class="cm-sec sm">${esc(T('gmAdd'))}</button><button type="button" class="cm-sec sm" data-act="find"${st.finding ? ' disabled' : ''}>${JylliIcons.svg(st.finding ? 'circle-notch' : 'magnifying-glass', st.finding ? { cls: 'j-spin' } : undefined)}${esc(T('findGames'))}</button></form>
          ${list.length ? `<ul class="cm-games">${list.map(rowHtml).join('')}</ul>` : `<div class="cm-empty">${JylliIcons.svg('gamepad')}<b>${esc(T('gmEmptyT'))}</b><span>${esc(T('gmEmptyS'))}</span></div>`}
          ${plans().length ? '' : `<p class="cm-muted">${esc(T('planNone'))}</p>`}
          ${st.unread ? `<p class="cm-note" data-tone="warn">${esc(T('prioUnread'))}</p>` : ''}
          <p class="cm-muted">${esc(T('planFine'))}</p>
        </section>
        <section class="cm-block" data-bn>${bnHtml()}</section>`
      if (key) {
        const scope = key.exe ? slot.querySelector(`.cm-game[data-exe="${CSS.escape(key.exe)}"]`) : slot
        const f = scope && (key.value != null ? scope.querySelector('[data-add]') : key.f ? scope.querySelector(`[data-f="${key.f}"]`) : key.act ? scope.querySelector(`[data-act="${key.act}"]`) : null)
        if (f) f.focus({ preventScroll: true })
      }
    }

    async function loadPrio() {
      if (!S.premium) return
      let r = null
      try { r = await ctx.api.cpumem2Priorities() } catch (e) { r = null }
      if (!disposed && r && r.ok) { st.prio = r.priorities || {}; st.unread = !!r.unread }
    }

    const errText = r => { const k = 'pinErr_' + ((r && r.error) || 'x'); return T(ctx.has(k) ? k : 'pinErr_x') }
    function note(exe, text, tone) { st.notes.set(exe, { text, tone: tone || '' }) }

    // controls stay enabled while a change runs, so the keyboard keeps its place; a second change is simply ignored
    async function run(exe, fn) {
      st.busy = exe; st.notes.delete(exe); paint()
      let r = null
      try { r = await fn() } catch (e) { r = null }
      st.busy = ''
      if (disposed) return null
      return r
    }

    async function setPlan(exe, kind, remember) {
      const r = await run(exe, () => (kind ? ctx.api.cpumem2Pin({ exe, kind, remember }) : ctx.api.cpumem2Unpin({ exe, forget: true })))
      if (disposed) return
      if (r && r.rules) ctx.applyRules(r)
      if (!r || !r.ok) note(exe, errText(r), 'bad')
      else {
        if (!st.added.includes(exe)) st.added.push(exe)
        if (!kind) note(exe, T('released'), 'ok')
        else if (r.processes) note(exe, T('pinned', { c: r.count, t: r.total }), 'ok')
        else note(exe, T(remember ? 'pinnedLater' : 'pinnedNotRunning'), 'warn')
      }
      paint()
    }

    async function setPrio(exe, level) {
      const r = await run(exe, () => (level ? ctx.api.cpumem2Priority({ exe, level }) : ctx.api.cpumem2PriorityClear({ exe })))
      if (disposed) return
      if (r && r.priorities) { st.prio = r.priorities; st.unread = !!r.unread }
      if (!r || !r.ok) note(exe, errText(r), 'bad')
      else { if (!st.added.includes(exe)) st.added.push(exe); note(exe, T(level ? 'prioDone' : 'prioCleared'), 'ok'); ctx.loadHistory() }
      paint()
    }

    async function remove(exe) {
      const rules = S.rules.rules || {}, pinned = S.rules.pinned || {}
      if (look(rules, exe) || look(pinned, exe)) {
        const r = await run(exe, () => ctx.api.cpumem2Unpin({ exe, forget: true }))
        if (disposed) return
        if (r && r.rules) ctx.applyRules(r)
        if (!r || !r.ok) { note(exe, errText(r), 'bad'); paint(); return }
      }
      if (look(st.prio, exe)) {
        const r = await run(exe, () => ctx.api.cpumem2PriorityClear({ exe }))
        if (disposed) return
        if (!r || !r.ok) { note(exe, errText(r), 'bad'); paint(); return }
        st.prio = r.priorities || {}; ctx.loadHistory()
      }
      st.added = st.added.filter(x => x !== exe); st.notes.delete(exe)
      paint()
      const add = slot.querySelector('[data-add]'); if (add) add.focus({ preventScroll: true })
    }

    function add(exe) {
      exe = withExe(exe)
      if (!/^[^\\/:*?"<>|]{1,120}\.exe$/.test(exe)) { ctx.toast(T('gmAdd'), T('pinErr_bad-exe'), 'warn'); return }
      if (!st.added.includes(exe)) st.added.push(exe)
      const input = slot.querySelector('[data-add]'); if (input) input.value = ''
      paint()
      const row = slot.querySelector(`.cm-game[data-exe="${CSS.escape(exe)}"] select`); if (row) row.focus()
    }

    async function find() {
      st.finding = true; paint()
      try {
        const procs = await ctx.api.getProcesses()
        const found = [...new Set((procs || []).filter(p => p.game).map(p => withExe(p.name || p.Name || p.exe)))].filter(Boolean)
        st.running = found
        for (const g of found) if (!st.added.includes(g)) st.added.push(g)
        if (!found.length) ctx.toast(T('findGames'), T('noGamesRunning'), 'info')
      } catch (e) { ctx.toast(T('findGames'), T('runFailS'), 'err') }
      st.finding = false; paint()
    }

    function paintBn() { const b = slot.querySelector('[data-bn]'); if (!b) return; const had = b.contains(document.activeElement); b.innerHTML = bnHtml(); if (had) b.querySelector('button').focus({ preventScroll: true }) }
    async function bnStart() {
      let r = null
      try { r = await ctx.api.latencyBudgetStart() } catch (e) { r = null }
      if (!r || !r.ok) { ctx.toast(T('bnTitle'), T('bnNoTool'), 'warn'); return }
      st.bn = { on: true, tick: null }
      if (!bnUnsub && ctx.api.onLatencyBudgetTick) bnUnsub = ctx.api.onLatencyBudgetTick(tick => { if (!disposed && st.bn.on) { st.bn.tick = tick; paintBn() } })
      paintBn()
    }
    async function bnStop() { try { await ctx.api.latencyBudgetStop() } catch (e) { /* already stopped */ } st.bn.on = false; paintBn() }

    slot.addEventListener('click', e => {
      const t = e.target.closest('[data-act]'); if (!t || !slot.contains(t)) return
      const row = t.closest('.cm-game')
      if (row) root.JylliSign.markUsed('gameCores')
      if (t.dataset.act === 'find') find()
      else if (t.dataset.act === 'remove' && row && !st.busy) remove(row.dataset.exe)
      else if (t.dataset.act === 'bnStart') bnStart()
      else if (t.dataset.act === 'bnStop') bnStop()
    })
    slot.addEventListener('change', e => {
      if (st.busy) { paint(); return }                              // put the control back to what Windows has
      if (e.target.closest('.cm-game')) root.JylliSign.markUsed('gameCores')
      const row = e.target.closest('.cm-game'); if (!row || st.busy) return
      const exe = row.dataset.exe, f = e.target.dataset.f
      const kind = (row.querySelector('[data-f="plan"]') || {}).value || '', remember = !!(row.querySelector('[data-f="remember"]') || {}).checked
      if (f === 'plan') setPlan(exe, kind, remember)
      else if (f === 'remember' && kind) setPlan(exe, kind, remember)
      else if (f === 'prio') setPrio(exe, e.target.value)
    })
    slot.addEventListener('submit', e => { e.preventDefault(); const i = slot.querySelector('[data-add]'); if (i && i.value.trim()) add(i.value) })

    return {
      paint,
      load() { paint(); return loadPrio().then(paint) },
      destroy() {
        disposed = true
        if (st.bn.on) { try { ctx.api.latencyBudgetStop() } catch (e) { /* already stopped */ } }
        if (typeof bnUnsub === 'function') { try { bnUnsub() } catch (e) { /* gone */ } }
      },
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
