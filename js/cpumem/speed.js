'use strict'
// CPU & Memory › Speed check: a fixed 30-second workload (lib/cpumem/speedtest.js), stored runs and an honest before / after. A change is only called
// one when it is larger than the noise of both runs. Below it, two Premium memory checks that change nothing: a quick RAM test and the timings.
;(function (root) {
  const api = { mount() { return null } }
  root.JylliCpuMemSpeed = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const KEYS = ['single', 'multi', 'hold', 'copy', 'latency']
  const PHASES = ['cores', 'hold', 'copy', 'latency']
  const BUSY_PCT = 20

  api.mount = function (slot, ctx) {
    const { T, Tn, esc, S, P } = ctx
    const st = { results: null, run: null, error: '', baseline: null, ram: null, ramBusy: false, timings: null, timingsBusy: false, confirmClear: false }
    let disposed = false, unsub = null

    slot.innerHTML = `<section class="cm-head" data-tone="idle"><h2 class="cm-title" data-title></h2><p class="cm-lead" data-lead></p><div class="cm-actions" data-actions></div><div class="cm-progress" data-progress hidden><div class="cm-track"><i></i></div><p class="cm-muted" role="status" data-phase></p></div></section>
      <section class="cm-block" data-result></section><section class="cm-block" data-cores></section><section class="cm-block" data-runs></section><section class="cm-block" data-checks></section>`
    const q = s => slot.querySelector(s)
    const date = at => { try { return new Date(at).toLocaleString(currentLang === 'fi' ? 'fi-FI' : undefined, { dateStyle: 'medium', timeStyle: 'short' }) } catch (e) { return '' } }
    const unit = k => P.SPEED_UNIT[k] || ''
    const value = (run, k) => { const m = run && run.m && run.m[k]; return m ? P.fmtSpeed(m.value) + (unit(k) ? ' ' + unit(k) : '') : '–' }
    const latest = () => (st.results && st.results.runs[0]) || null

    function paintHead() {
      const last = latest(), head = q('.cm-head'), actions = q('[data-actions]'), prog = q('[data-progress]')
      let tone = 'idle', title = T('spTitle'), lead = T('spLead'), outcome = 'none'
      if (st.run) { tone = 'accent'; title = T('spRunning'); lead = T('spRunningS') }
      else if (st.error) { tone = 'warn'; title = T('spFailT'); lead = T(ctx.has('spErr_' + st.error) ? 'spErr_' + st.error : 'spErr_x') }
      else if (last) {
        outcome = P.speedOutcome(st.results.compare)
        if (outcome !== 'none') { title = T('spOut_' + outcome); lead = T('spOutS_' + outcome); tone = outcome === 'better' ? 'ok' : outcome === 'same' ? 'idle' : 'warn' }
        else { title = T('spOne'); lead = T('spOneS') }
      }
      head.dataset.tone = tone
      q('[data-title]').textContent = title; q('[data-lead]').textContent = lead
      const focused = actions.contains(document.activeElement)
      actions.innerHTML = st.run ? `<button type="button" class="cm-sec" data-act="cancel">${esc(T('cancel'))}</button>`
        : `<button type="button" class="cm-cta" data-act="start" data-tour="cm-speed">${JylliIcons.svg('play')}${esc(T(last ? 'spAgain' : 'spStart'))}</button><span class="cm-muted">${esc(T('spTime'))}</span>`
      if (focused) actions.querySelector('button').focus({ preventScroll: true })
      prog.hidden = !st.run
      if (st.run) paintProgress()
    }
    function paintProgress() {
      const r = st.run; if (!r) return
      const at = Math.max(0, PHASES.indexOf(r.phase))
      const done = r.phase ? (at + (r.n ? (r.i - 1) / r.n : 0)) / PHASES.length : 0
      q('[data-progress] i').style.width = Math.round(Math.max(3, done * 100)) + '%'
      q('[data-phase]').textContent = r.phase ? T('spPhase_' + r.phase, { i: r.i, n: r.n }) : T('spPreparing')
    }

    function paintResult() {
      const box = q('[data-result]'), last = latest()
      box.hidden = !last
      if (!last) return
      const rows = new Map((st.results.compare || []).map(r => [r.key, r]))
      const base = st.results.runs.find(r => r.at === st.results.baseline)
      const others = st.results.runs.slice(1).filter(r => r.pc === last.pc)
      const notes = []
      if (last.busy != null && last.busy > BUSY_PCT) notes.push(T('spBusy', { n: last.busy }))
      if (last.battery) notes.push(T('spBattery'))
      if (base && base.scheme !== last.scheme && base.scheme && last.scheme) notes.push(T('spPlanChanged', { a: T('plan_' + base.scheme), b: T('plan_' + last.scheme) }))
      const select = others.length ? `<label class="cm-inline">${esc(T('spAgainst'))}<select data-baseline>${others.map(r => `<option value="${r.at}"${r.at === st.results.baseline ? ' selected' : ''}>${esc(date(r.at))}</option>`).join('')}</select></label>` : ''
      box.innerHTML = `<div class="cm-sh"><h3 class="cm-h">${esc(T('spResult', { when: date(last.at) }))}</h3>${select}</div>
        <ul class="cm-scores">${KEYS.map(k => {
          const c = rows.get(k)
          const diff = c ? `<span class="cm-diff" data-v="${c.verdict}">${esc(c.verdict === 'same' ? T('spSame', { n: c.noise }) : T(c.verdict === 'better' ? 'spBetter' : 'spWorse', { n: Math.abs(c.change), u: c.unit === 'pct' ? '%' : ' ' + T('spPoints') }))}</span>` : ''
          const was = c ? `<span class="cm-muted">${esc(T('spWas', { v: P.fmtSpeed(c.before) + (unit(k) ? ' ' + unit(k) : '') }))}</span>` : ''
          return `<li><span class="cm-score-n">${esc(T('sp_' + k))}<small>${esc(T('spS_' + k))}</small></span><b>${esc(value(last, k))}</b><span class="cm-score-d">${diff}${was}</span></li>`
        }).join('')}</ul>
        ${notes.map(n => `<p class="cm-note">${JylliIcons.svg('circle-exclamation')}${esc(n)}</p>`).join('')}
        <p class="cm-muted">${esc(T('spFine'))}</p>`
    }

    function paintCores() {
      const box = q('[data-cores]'), last = latest()
      box.hidden = !(last && last.cores && last.cores.length)
      if (box.hidden) return
      const top = Math.max(...last.cores.map(c => c.score || 0)) || 1
      const topo = S.facts && S.facts.topo
      const coreNo = (c, i) => { if (topo && topo.ok) { const at = topo.cores.findIndex(x => x.threads.includes(c.n)); if (at >= 0) return at } return i }
      box.innerHTML = `<div class="cm-sh"><h3 class="cm-h">${esc(T('spCores'))}</h3><span class="cm-muted">${esc(T('spCoresS'))}</span></div>
        <ul class="cm-bars">${last.cores.map((c, i) => `<li><span>${esc(T('coreShort', { n: coreNo(c, i) }))}</span><span class="cm-bar"><i style="width:${Math.max(2, Math.round(c.score / top * 100))}%"></i></span><b>${Math.round(c.score / top * 100)}%</b></li>`).join('')}</ul>`
    }

    function paintRuns() {
      const box = q('[data-runs]'), runs = (st.results && st.results.runs) || []
      box.hidden = runs.length < 2
      if (box.hidden) return
      box.innerHTML = `<div class="cm-sh"><h3 class="cm-h">${esc(T('spRuns'))}</h3><button type="button" class="cm-sec sm" data-act="clearRuns">${esc(T(st.confirmClear ? 'spClearSure' : 'spClear'))}</button></div>
        <div class="cm-table"><table><thead><tr><th scope="col">${esc(T('spWhen'))}</th>${KEYS.map(k => `<th scope="col">${esc(T('sp_' + k))}</th>`).join('')}</tr></thead>
        <tbody>${runs.slice(0, 8).map(r => `<tr><th scope="row">${esc(date(r.at))}</th>${KEYS.map(k => `<td>${esc(value(r, k))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    }

    function paintChecks() {
      const box = q('[data-checks]')
      const head = `<div class="cm-sh"><h3 class="cm-h">${root.JylliSign.tag('memCheck', { press: true })} ${esc(T('checksTitle'))}</h3><span class="cm-muted">${esc(T('checksSub'))}</span></div>`
      if (!S.premium) { box.innerHTML = `${head}<div class="cm-line"><span class="cm-line-t"><b>${esc(T('checksLockedT'))}</b><span>${esc(T('checksLockedS'))}</span></span><button type="button" class="cm-sec sm" data-sg-open="memCheck">${esc(T('unlock'))}</button></div>`; return }
      const busy = text => `<p class="cm-muted">${JylliIcons.svg('circle-notch', { cls: 'j-spin' })} ${esc(text)}</p>`
      const r = st.ram, tm = st.timings
      const ram = st.ramBusy ? busy(T('ramRunning')) : r ? `<p class="cm-note" data-tone="${r.ok && r.passed ? 'ok' : 'bad'}">${esc(!r.ok ? T('ramFail') : r.passed ? Tn('ramPass', r.passes || 0) : Tn('ramErrors', r.errors || 0))}</p>` : ''
      const tim = st.timingsBusy ? busy(T('timingsRunning')) : tm ? (tm.ok ? `<dl class="cm-facts">${[['CL', tm.cl], ['tRCD', tm.trcd], ['tRP', tm.trp], ['tRAS', tm.tras], ['CR', tm.cr]].map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : `<p class="cm-note" data-tone="warn">${esc(T(tm.error === 'not_found' ? 'timingsMissing' : 'timingsFail'))}</p>`) : ''
      box.innerHTML = `${head}
        <div class="cm-line"><span class="cm-line-t"><b>${esc(T('ramTitle'))}</b><span>${esc(T('ramSub'))}</span></span><button type="button" class="cm-sec sm" data-act="ram" ${root.JylliSign.attrs('memCheck')}${st.ramBusy || st.run ? ' disabled' : ''}>${esc(T('ramRun'))}</button></div>${ram}
        <div class="cm-line"><span class="cm-line-t"><b>${esc(T('timingsTitle'))}</b><span>${esc(T('timingsSub'))}</span></span><button type="button" class="cm-sec sm" data-act="timings" ${root.JylliSign.attrs('memCheck')}${st.timingsBusy ? ' disabled' : ''}>${esc(T('timingsRead'))}</button></div>${tim}`
    }

    function paint() { if (disposed) return; paintHead(); paintResult(); paintCores(); paintRuns(); paintChecks() }

    async function load() {
      let r = null
      try { r = await ctx.api.cpumem2SpeedResults(st.baseline ? { baseline: st.baseline } : {}) } catch (e) { r = null }
      if (disposed || !r) return
      st.results = r
      if (r.running && !st.run) st.run = { phase: null }
      paint()
    }

    function onSpeed(m) {
      if (disposed || !m) return
      if (!m.done) { if (!st.run) { st.run = {}; paintHead(); paintChecks() } st.run = m; paintProgress(); return }
      st.run = null
      st.error = m.ok ? '' : m.error === 'cancelled' ? '' : (m.error || 'x')
      st.baseline = null
      st.results = { runs: m.runs || [], baseline: m.baseline, compare: m.compare || [] }
      paint()
    }

    async function start() {
      st.error = ''; st.run = { phase: null }; st.confirmClear = false
      paintHead(); paintChecks()
      let r = null
      try { r = await ctx.api.cpumem2SpeedStart() } catch (e) { r = null }
      if (disposed) return
      if (!r || !r.ok) { st.run = null; st.error = (r && r.error) || 'x'; paint() }
    }

    slot.addEventListener('click', async e => {
      const t = e.target.closest('[data-act]'); if (!t || !slot.contains(t)) return
      switch (t.dataset.act) {
        case 'start': start(); break
        case 'cancel': try { await ctx.api.cpumem2SpeedCancel() } catch (x) { /* already over */ } break
        case 'clearRuns': {
          if (!st.confirmClear) { st.confirmClear = true; paintRuns(); q('[data-act="clearRuns"]').focus(); break }
          st.confirmClear = false
          let r = null
          try { r = await ctx.api.cpumem2SpeedClear() } catch (x) { r = null }
          if (r && r.ok) { st.results = r; paint() }
          break
        }
        case 'ram': {
          st.ramBusy = true; st.ram = null; paintChecks()
          let r = null
          try { r = await ctx.api.biosRamStress(30) } catch (x) { r = null }
          st.ramBusy = false; st.ram = r || { ok: false }; if (!disposed) paintChecks()
          break
        }
        case 'timings': {
          st.timingsBusy = true; paintChecks()
          let r = null
          try { r = await ctx.api.cpuzReadTimings() } catch (x) { r = null }
          st.timingsBusy = false; st.timings = r || { ok: false }; if (!disposed) paintChecks()
          break
        }
        default: break
      }
    })
    slot.addEventListener('change', e => { if (e.target.matches('[data-baseline]')) { st.baseline = Number(e.target.value); load().then(() => { const s = q('[data-baseline]'); if (s) s.focus() }) } })

    if (ctx.api.onCpumem2Speed) unsub = ctx.api.onCpumem2Speed(onSpeed)
    paint()

    return {
      paint,
      load,
      destroy() {
        disposed = true
        if (st.run) { try { ctx.api.cpumem2SpeedCancel() } catch (e) { /* already over */ } }
        if (typeof unsub === 'function') { try { unsub() } catch (e) { /* gone */ } }
      },
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
