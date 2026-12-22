'use strict'
// GPU › Speed & power: the speed check with an honest before / after (lib/gpu/speedtest.js), the power limit (js/gpu/power.js) and the power finder
// (lib/gpu/sweep.js). The page draws the load (js/gpu/loadtest.js); the service reads the card while it runs and decides when to stop.
;(function (root) {
  const api = { mount() { return null } }
  root.JylliGpuSpeed = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const REASONS = ['hot-core', 'hot-spot', 'game', 'timeout', 'hidden', 'stopped', 'webgl', 'too-few-frames', 'too-short', 'busy', 'unavailable', 'wrong-gpu', 'needs-admin', 'unsupported', 'no-range', 'restore-failed', 'write-failed', 'premium_required']
  const why = r => (REASONS.includes(r) ? r : 'stopped').replace(/-/g, '_')

  api.mount = function (slot, ctx) {
    const { T, Tn, esc, S, P } = ctx
    // job: the run in progress { kind: 'check'|'finder', load, reason, t0, dur, index, total, watts, points }
    const st = { job: null, error: '', finderError: '', baseline: null, delta: null }
    let disposed = false, tick = null

    slot.innerHTML = `<section class="gp-head" data-tone="idle"><h2 class="gp-title" data-title></h2><p class="gp-lead" data-lead></p><div class="gp-actions" data-actions data-tour="gp-test"></div></section>
      <section class="gp-block" data-run hidden><div class="gp-run"><canvas width="640" height="360" aria-hidden="true"></canvas><div class="gp-run-t"><b data-runT></b><div class="gp-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" data-track><i></i></div><p class="gp-muted" role="status" data-runS></p></div></div></section>
      <section class="gp-block" data-result></section><section class="gp-block" data-finder data-tour="gp-finder"></section><section class="gp-block" data-power data-tour="gp-power"></section><section class="gp-block" data-runs></section>`
    const q = s => slot.querySelector(s)
    const setHtml = (e, v) => { if (e.__html !== v) { e.__html = v; e.innerHTML = v } }
    const date = at => { try { return new Date(at).toLocaleString(currentLang === 'fi' ? 'fi-FI' : undefined, { dateStyle: 'medium', timeStyle: 'short' }) } catch (e) { return '' } }
    const power = root.JylliGpuPower.mount(q('[data-power]'), ctx, () => paintFinder())

    const gpuName = () => (S.facts && S.facts.gpu && S.facts.gpu.name) || null
    const mine = () => (S.tests || []).filter(t => t.ok && (!gpuName() || t.gpu === gpuName()))
    const blocked = () => (S.live === 'paused' ? 'game' : S.phase !== 'ready' || !S.facts ? 'busy' : null)

    // ── head ──
    function paintHead() {
      const runs = mine(), last = runs[0], job = st.job
      let tone = 'idle', title = T('spTitle'), lead = T('spLead')
      const rows = st.delta && st.delta.rows
      if (job && job.kind === 'check') { tone = 'accent'; title = T('spRunning'); lead = T('spRunningS') }
      else if (st.error) { tone = 'warn'; title = T('spStopT'); lead = T('stop_' + why(st.error)) }
      else if (last) {
        const o = P.speedOutcome(rows)
        if (o !== 'none') { title = T('spOut_' + o); lead = T('spOutS_' + o); tone = o === 'better' ? 'ok' : o === 'same' ? 'idle' : 'warn' }
        else { title = T('spOne'); lead = T('spOneS') }
      }
      q('.gp-head').dataset.tone = tone
      q('[data-title]').textContent = title; q('[data-lead]').textContent = lead
      const actions = q('[data-actions]'), b = blocked()
      const html = job ? `<button type="button" class="gp-sec" data-act="cancel">${esc(T('cancel'))}</button>`
        : `<button type="button" class="gp-cta" data-act="start"${b ? ' disabled' : ''}>${JylliIcons.svg('play')}${esc(T(last ? 'spAgain' : 'spStart'))}</button><span class="gp-muted">${esc(b === 'game' ? T('stop_game') : T('spTime'))}</span>`
      const focused = actions.contains(document.activeElement)
      setHtml(actions, html)
      if (focused) { const f = actions.querySelector('button:not([disabled])'); if (f && f !== document.activeElement) f.focus({ preventScroll: true }) }
    }

    // ── the run ──
    function paintRun() {
      const box = q('[data-run]'), job = st.job
      box.hidden = !job
      if (!job) return
      const el = job.t0 ? performance.now() - job.t0 : 0
      const frac = job.dur ? Math.min(1, el / job.dur) : 0
      const all = job.kind === 'finder' ? (job.index + frac) / job.total : frac
      q('[data-runT]').textContent = job.kind === 'finder' ? T('fiStep', { i: job.index + 1, n: job.total, w: job.watts }) : T('spRunning')
      q('[data-track] i').style.width = Math.round(Math.max(2, all * 100)) + '%'
      q('[data-track]').setAttribute('aria-valuenow', String(Math.round(all * 100)))
      const left = job.dur ? Math.max(0, Math.ceil((job.dur - el) / 1000)) : 0
      const s = job.kind === 'finder' ? T('fiLeft', { s: left + Math.round(job.dur / 1000) * Math.max(0, job.total - job.index - 1) }) : T('spLeft', { s: left })
      q('[data-runS]').textContent = s
    }

    // ── the latest result ──
    function paintResult() {
      const box = q('[data-result]'), runs = mine(), last = runs[0]
      box.hidden = !last
      if (!last) return
      const rows = new Map(((st.delta && st.delta.rows) || []).map(r => [r.key, r]))
      const others = runs.slice(1).filter(r => r.v === last.v)
      const select = others.length ? `<label class="gp-inline">${esc(T('spAgainst'))}<select data-baseline>${others.map(r => `<option value="${r.at}"${r.at === st.baseline ? ' selected' : ''}>${esc(date(r.at))}</option>`).join('')}</select></label>` : ''
      const score = (key, value, unit) => {
        const c = rows.get(key)
        const diff = c ? `<span class="gp-diff" data-v="${c.verdict}">${esc(c.verdict === 'same' ? T('spSame', { n: c.noise }) : T(c.verdict === 'better' ? 'spBetter' : 'spWorse', { n: Math.abs(c.change), u: c.unit === 'pct' ? ' %' : ' ' + T('spPoints') }))}</span>` : ''
        return `<li><span class="gp-score-n">${esc(T('sp_' + key))}<small>${esc(T('spS_' + key))}</small></span><b>${esc(value == null ? '–' : value + unit)}</b><span class="gp-score-d">${diff}</span></li>`
      }
      const d = st.delta
      const fact = (k, v, diff) => `<div><dt>${esc(T(k))}</dt><dd>${esc(v)}${diff ? ` <small>${esc(diff)}</small>` : ''}</dd></div>`
      const facts = fact('read_clock', last.clockAvg == null ? '–' : P.fmtGHz(last.clockAvg) + ' GHz', d && d.clock != null ? P.signed(d.clock) + ' MHz' : '')
        + fact('read_power', last.powerAvg == null ? '–' : Math.round(last.powerAvg) + ' W', d && d.power != null ? P.signed(d.power) + ' W' : '')
        + fact('spPeakTemp', last.tempPeak == null ? '–' : Math.round(last.tempPeak) + ' °C', d && d.temp != null ? P.signed(d.temp) + ' °C' : '')
      const notes = []
      if (last.limiter) notes.push(T('spLimit_' + last.limiter.id, { pct: last.limiter.pct }))
      if (last.wrongGpu) notes.push(T('spWrongGpu', { r: last.renderer || '?' }))
      setHtml(box, `<div class="gp-sh"><h3 class="gp-h">${esc(T('spResult', { when: date(last.at) }))}</h3>${select}</div>
        <ul class="gp-scores">${score('speed', last.speed, ' G/s')}${score('hold', last.hold, ' %')}</ul>
        <dl class="gp-facts">${facts}</dl>
        ${notes.map(n => `<p class="gp-note">${JylliIcons.svg('circle-info')}${esc(n)}</p>`).join('')}
        <p class="gp-muted">${esc(T('spFine'))}</p>`)
    }

    function paintRuns() {
      const box = q('[data-runs]'), runs = mine()
      box.hidden = runs.length < 2
      if (box.hidden) return
      const cell = v => (v == null ? '–' : v)
      setHtml(box, `<div class="gp-sh"><h3 class="gp-h">${esc(T('spRuns'))}</h3></div>
        <div class="gp-table"><table><thead><tr><th scope="col">${esc(T('spWhen'))}</th><th scope="col">${esc(T('sp_speed'))} (G/s)</th><th scope="col">${esc(T('sp_hold'))} (%)</th><th scope="col">${esc(T('read_clock'))} (GHz)</th><th scope="col">${esc(T('read_power'))} (W)</th><th scope="col">${esc(T('spPeakTemp'))} (°C)</th></tr></thead>
        <tbody>${runs.slice(0, 8).map(r => `<tr><th scope="row">${esc(date(r.at))}</th><td>${cell(r.speed)}</td><td>${cell(r.hold)}</td><td>${r.clockAvg == null ? '–' : P.fmtGHz(r.clockAvg)}</td><td>${r.powerAvg == null ? '–' : Math.round(r.powerAvg)}</td><td>${cell(r.tempPeak == null ? null : Math.round(r.tempPeak))}</td></tr>`).join('')}</tbody></table></div>`)
    }

    // ── power finder ──
    function paintFinder() {
      if (disposed) return
      const box = q('[data-finder]'), lim = power.state()
      const head = `<div class="gp-sh"><h3 class="gp-h">${esc(T('fiTitle'))}</h3><span class="gp-muted">${esc(T('fiSub'))}</span></div>`
      const line = (t, s, btn) => `<div class="gp-line"><span class="gp-line-t"><b>${esc(t)}</b><span>${esc(s)}</span></span>${btn || ''}</div>`
      const note = (t, tone) => `<p class="gp-note" data-tone="${tone || ''}">${JylliIcons.svg('circle-info')}${esc(t)}</p>`
      if (!lim) { setHtml(box, head + '<div class="gp-sk"></div>'); return }
      if (!lim.supported) { setHtml(box, head + note(T(lim.reason === 'laptop' ? 'fiNoLaptop' : lim.reason === 'no-nvidia-gpu' ? 'fiNoNvidia' : 'fiNoLimits'))); return }
      let body = ''
      const job = st.job && st.job.kind === 'finder' ? st.job : null
      const result = S.sweep && (!gpuName() || S.sweep.gpu === gpuName()) ? S.sweep : null
      if (job) body = job.points.length ? `<ul class="gp-ticks">${job.points.map(p => `<li>${JylliIcons.svg('check')}${esc(T('fiDone', { w: p.watts, v: p.speed }))}</li>`).join('')}</ul>` : note(T('fiRunning'))
      else {
        const b = blocked()
        const go = `<button type="button" class="${result ? 'gp-sec sm' : 'gp-cta'}" data-act="finder"${b ? ' disabled' : ''}>${esc(T(result ? 'fiAgain' : 'fiStart'))}</button>`
        if (!S.premium) body += line(T('fiLockedT'), T('fiLockedS'), `<button type="button" class="gp-sec sm" data-act="premium">${JylliIcons.svg('crown')}${esc(T('unlock'))}</button>`)
        else if (lim.needsAdmin) body += note(T('stop_needs_admin'), 'warn')
        else body += line(T('fiIntroT'), T('fiIntroS', { d: lim.default }), go)
        if (st.finderError) body += note(T('stop_' + why(st.finderError)), 'warn')
        if (result) {
          const use = result.verdict === 'save' && result.watts !== lim.current
          const title = T('fiV_' + result.verdict, { w: result.watts, saved: result.savedW })
          const sub = result.verdict === 'save' ? T('fiS_save', { p: Math.abs(result.speedPct), saved: result.savedW == null ? '?' : result.savedW, temp: result.tempDiff == null ? '?' : Math.max(0, result.tempDiff) }) : T('fiS_' + result.verdict, { d: result.default, n: result.noise })
          body += `<div class="gp-verdict" data-tone="${result.verdict === 'save' ? 'ok' : 'idle'}"><div class="gp-line-t"><b>${esc(title)}</b><span>${esc(sub)}</span></div>${use && S.premium ? `<button type="button" class="gp-cta" data-act="use" data-w="${result.watts}">${esc(T('fiUse', { w: result.watts }))}</button>` : ''}</div>`
            + root.JylliGpuChart.finder(result, ctx) + `<p class="gp-muted">${esc(T('fiWhen', { when: date(result.at) }))}</p>`
        }
      }
      const focused = box.contains(document.activeElement) ? document.activeElement.dataset.act : null
      setHtml(box, head + body)
      if (focused) { const f = box.querySelector(`[data-act="${focused}"]`); if (f && f !== document.activeElement) f.focus({ preventScroll: true }) }
    }

    function paint() { if (disposed) return; paintHead(); paintRun(); paintResult(); paintRuns(); paintFinder() }

    async function compare() {
      const runs = mine(), last = runs[0]
      const others = runs.slice(1).filter(r => last && r.v === last.v)
      if (!others.length) { st.delta = null; st.baseline = null; return }
      if (!others.some(r => r.at === st.baseline)) st.baseline = others[0].at
      let r = null
      try { r = await ctx.api.gpu2TestCompare({ at: last.at, with: st.baseline }) } catch (e) { r = null }
      st.delta = r && r.ok ? r.delta : null
    }

    /** One run of the load on the card. -> { slices, renderer } or { error } */
    async function runOnce(job, sweep) {
      let r = null
      try { r = await ctx.api.gpu2TestStart(sweep ? { sweep: true } : undefined) } catch (e) { r = null }
      if (!r || !r.ok) return { error: (r && r.error) || 'unavailable' }
      if (job.reason) return { error: job.reason }
      job.t0 = performance.now(); job.dur = r.durationMs
      paintRun()
      job.load = root.JylliGpuTest.runLoad(slot.querySelector('canvas'), { durationMs: r.durationMs })
      const res = await job.load.done
      job.load = null
      if (job.reason) return { error: job.reason }
      return res && !res.error ? res : { error: (res && res.error) || 'webgl' }
    }

    function begin(job) {
      st.job = job
      clearInterval(tick); tick = setInterval(paintRun, 250)
      paint()
    }
    function end() {
      st.job = null
      clearInterval(tick); tick = null
    }

    async function startCheck() {
      if (st.job || blocked()) return
      st.error = ''
      const job = { kind: 'check', load: null, reason: null, t0: 0, dur: 0 }
      begin(job)
      const res = await runOnce(job, false)
      if (disposed) return
      if (res.error) {
        try { await ctx.api.gpu2TestStop() } catch (e) { /* already stopped */ }
        st.error = res.error
      } else {
        let f = null
        try { f = await ctx.api.gpu2TestFinish({ slices: res.slices, renderer: res.renderer }) } catch (e) { f = null }
        if (disposed) return
        if (f && f.ok) { S.tests = f.tests; st.delta = f.delta; st.baseline = f.delta ? f.delta.before : null; try { root.JylliSound.play('apply') } catch (e) { /* no sound */ } }
        else st.error = (f && f.error) || 'too-few-frames'
      }
      end()
      await compare()
      paint()
      if (ctx.onTested) ctx.onTested()
    }

    async function startFinder() {
      if (st.job || blocked() || !S.premium) return
      st.finderError = ''
      let s = null
      try { s = await ctx.api.gpu2SweepStart() } catch (e) { s = null }
      if (disposed) return
      if (!s || !s.ok) { st.finderError = (s && s.error) || 'unavailable'; paintFinder(); return }
      const job = { kind: 'finder', load: null, reason: null, t0: 0, dur: 0, index: 0, total: s.total, watts: s.watts, points: [] }
      begin(job)
      let result = null
      while (!disposed) {
        const res = await runOnce(job, true)
        if (res.error) { st.finderError = res.error; break }
        let r = null
        try { r = await ctx.api.gpu2SweepStep({ slices: res.slices, renderer: res.renderer }) } catch (e) { r = null }
        if (!r || !r.ok) { st.finderError = job.reason || (r && r.error) || 'unavailable'; break }
        if (r.done) { result = r.result; if (!r.restored) st.finderError = 'restore-failed'; break }
        job.index = r.index; job.watts = r.watts; job.points = r.points; job.t0 = 0; job.dur = 0
        paintFinder()
      }
      if (disposed) return
      if (!result) { try { await ctx.api.gpu2SweepStop() } catch (e) { /* already stopped */ } }
      end()
      if (result) { await ctx.loadTests(); try { root.JylliSound.play('apply') } catch (e) { /* no sound */ } }
      power.refresh()
      paint()
    }

    /** The service or the page ended the run (heat, a game, hidden tab, timeout, Cancel). */
    function aborted(reason) {
      const job = st.job
      if (!job || job.reason) return
      job.reason = reason
      if (job.load) job.load.stop()
    }

    async function use(watts) {
      if (!S.premium) return
      let r = null
      try { r = await ctx.api.gpuPowerLimitSet({ watts }) } catch (e) { r = null }
      if (disposed) return
      if (r && r.ok) { ctx.toast(T('fiUsedT', { w: r.after }), T('fiUsedS'), 'ok'); ctx.loadHistory(); ctx.rescan() }
      else ctx.toast(T('fiUseFail'), '', 'err')
      power.refresh()
    }

    slot.addEventListener('click', e => {
      const b = e.target.closest('[data-act]')
      if (!b || b.disabled || q('[data-power]').contains(b)) return
      switch (b.dataset.act) {
        case 'start': startCheck(); break
        case 'finder': startFinder(); break
        case 'cancel': aborted('stopped'); break
        case 'use': use(Number(b.dataset.w)); break
        case 'premium': if (root.JylliPremium) root.JylliPremium.open(); break
        default: break
      }
    })
    slot.addEventListener('change', async e => {
      if (!e.target.matches('[data-baseline]')) return
      st.baseline = Number(e.target.value)
      await compare(); paint()
    })

    return {
      paint, aborted,
      async load() { paint(); await ctx.loadTests(); await compare(); paint(); power.refresh() },
      onFrame(f) { power.update(f) },
      destroy() {
        disposed = true; clearInterval(tick)
        if (st.job) { const k = st.job.kind; aborted('stopped'); try { if (k === 'finder') ctx.api.gpu2SweepStop(); else ctx.api.gpu2TestStop() } catch (e) { /* main gone */ } }
        power.destroy()
      },
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
