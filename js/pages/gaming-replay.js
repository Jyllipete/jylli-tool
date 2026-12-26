'use strict'
// Gaming > Replay: recorded game sessions (frame bins from PresentMon + 1 Hz telemetry) with a timeline you can move along, the twin
// replaying heat and fan data from the recording, a comparison with the previous session of the same game, and rule-based advice that always
// shows its evidence. Series that were not recorded are not offered; nothing is interpolated or filled in. Rules: js/replay/pure.js.
;(function (root) {
  const node = typeof module !== 'undefined' && module.exports
  const P = node ? require('../replay/pure') : root.JylliReplayPure
  if (node) { module.exports = { replaySummary: P.summary }; return }

  const T = (k, v) => root.tG('replay2', k, v)
  const nameOf = s => P.gameOf(s) || T('unknownGame')
  const when = ts => new Date(ts).toLocaleString(currentLang === 'fi' ? 'fi-FI' : undefined, { dateStyle: 'medium', timeStyle: 'short' })
  const length = sec => { const d = P.duration((sec || 0) / 60); return T(d.unit === 'h' ? 'hours' : 'minutes', { n: d.n }) }
  const fpsText = v => (v == null ? '—' : v + ' FPS')
  const reduced = () => document.documentElement.classList.contains('motion-reduced') || (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches)

  root.buildReplay = function buildReplay(c) {
    const { html, raw } = ui
    JylliControls.textFormat('replay-clock', t => P.clock(t))
    const S = { list: null, open: null, session: null, advice: [], t: 0, series: new Set(), chart: null, disposed: false, opening: 0 }
    c.innerHTML = String(html`
      <div class="tk-hero" id="rep-hero-host"></div>
      <div id="rep-slower"></div>
      <div class="tk-md-host"><div class="tk-md">
        <div class="tk-md-list" id="replay-list-wrap">${ui.card({ title: tUI('replayTitle'), sub: tUI('replaySub'), actions: ui.button({ label: T('openFolder'), icon: 'folder-open', size: 'sm', id: 'replay-folder' }), body: html`<div id="replay-list">${ui.empty({ icon: 'film', title: tUI('replayLoading') })}</div>` })}</div>
        <div class="tk-md-detail" id="replay-detail"></div>
      </div></div>`)
    const box = c.querySelector('#replay-list'), detail = c.querySelector('#replay-detail')
    const H = (k, v) => tG('repHero', k, v)
    const hero = JylliHero.mount(c.querySelector('#rep-hero-host'), {
      id: 'replay-hero', eyebrow: '', title: tUI('replayTitle'), lead: tUI('replaySub'), dial: { label: H('dial'), unit: '' },
      stats: [{ k: 'games', label: H('statGames') }, { k: 'time', label: H('statTime') }, { k: 'best', label: H('statBest') }],
    })

    function closeDetail() {
      if (S.chart) { S.chart.destroy(); S.chart = null }
      S.open = null; S.session = null; detail.innerHTML = ''
      try { JylliTelemetry.setOverride(null) } catch (e) { /* the twin is optional */ }
    }

    async function load() {
      hero.scanning(true); hero.update({ value: '–', tone: 'idle', eyebrow: tUI('replayLoading') })
      let list = null
      try { list = await api.listSessions() } catch (e) { list = null }
      if (S.disposed) return
      paintSlower()
      hero.scanning(false)
      // a failed read is an error with Retry, never "no recordings"
      if (!Array.isArray(list)) {
        hero.update({ value: '–', tone: 'idle', eyebrow: H('failed'), lead: H('failedLead') })
        box.innerHTML = String(ui.error({ title: H('failed'), sub: H('failedLead'), action: ui.button({ label: tG('tab', 'retry'), variant: 'secondary', id: 'replay-retry' }) }))
        return
      }
      S.list = list.filter(s => s && s.summary && s.game)
      paintList()
    }

    // A game that got clearly slower after something changed (lib/games/regress.js). It only says so; nothing is changed back.
    async function paintSlower() {
      let r = null
      try { r = await api.gameRegressions() } catch (e) { r = null }
      const host = c.querySelector('#rep-slower')
      if (S.disposed || !host) return
      host.innerHTML = String(html`${((r && r.findings) || []).slice(0, 3).map(slowerHtml)}`)
    }
    function changeNames(keys) {
      const P2 = root.JylliHistoryPure, h = P2.pageHelpers(root)
      const names = keys.slice(0, 4).map(k => P2.nameOfKey(k, h))
      return names.join(', ') + (keys.length > 4 ? ' +' + (keys.length - 4) : '')
    }
    function slowerHtml(f) {
      const what = f.changed.map(k => (k === 'changes' ? [f.added.length ? T('chAdded', { list: changeNames(f.added) }) : '', f.removed.length ? T('chRemoved', { list: changeNames(f.removed) }) : ''].filter(Boolean).join(', ') : T('k_' + k) + (k === 'tweaks' ? '' : ` (${f.from[k]} → ${f.to[k]})`))).join(', ')
      const cause = f.changed.length === 1 ? T('slowOne', { what }) : f.changed.length ? T('slowMany', { what }) : T('slowUnknown')
      if (f.kind === 'faster') return ui.callout(html`<b>${T('fastT', { name: f.name })}</b><br>
        ${f.gains.map(d => T('fast_' + d.metric, { before: d.before, after: d.after, pct: Math.abs(d.pct) })).join(' · ')}<br>
        ${T('slowSince', { b: f.sessions.before, a: f.sessions.after, date: new Date(f.since).toLocaleDateString(currentLang === 'fi' ? 'fi-FI' : undefined) })} ${cause} ${T('fastNote')}`, 'ok', 'circle-check')
      return ui.callout(html`<b>${T('slowT', { name: f.name })}</b><br>
        ${f.drops.map(d => T('slow_' + d.metric, { before: d.before, after: d.after, pct: Math.abs(d.pct) })).join(' · ')}<br>
        ${T('slowSince', { b: f.sessions.before, a: f.sessions.after, date: new Date(f.since).toLocaleDateString(currentLang === 'fi' ? 'fi-FI' : undefined) })} ${cause} ${T('slowAdvise')}`, 'warn', 'triangle-exclamation')
    }

    function paintList() {
      const list = S.list
      if (!list.length) {
        hero.update({ value: '0', tone: 'idle', eyebrow: H('none'), lead: tUI('replayEmpty'), stats: { games: '–', time: '–', best: '–' } })
        box.innerHTML = String(ui.empty({ icon: 'film', title: tUI('replayEmpty'), action: ui.button({ label: T('openGames'), variant: 'secondary', id: 'replay-games' }) }))
        return
      }
      const sum = P.summary(list), total = P.duration(sum.minutes)
      const lbl = c.querySelector('#replay-hero .jh-lbl'); if (lbl) lbl.textContent = H(sum.n === 1 ? 'dial_1' : 'dial')
      hero.update({
        value: String(sum.n), tone: 'accent', lead: tUI('replaySub'), eyebrow: H('latest', { game: nameOf(list[0]), when: new Date(list[0].startedAt).toLocaleDateString() }),
        stats: { games: sum.games, time: T(total.unit === 'h' ? 'hours' : 'minutes', { n: total.n }), best: sum.bestAvg ? sum.bestAvg + ' FPS' : '–' },
      })
      box.innerHTML = `<ul class="rp-list">${list.map(s => `<li><button type="button" class="rp-item" data-open="${escAttr(s.id)}" aria-pressed="${s.id === S.open}">
        <span class="rp-item-t"><b>${JylliArt.mini({ id: s.game && s.game.id, name: nameOf(s) })}${escHtml(nameOf(s))}</b><i>${escHtml(length(s.durationSec))}</i></span>
        <span class="rp-item-s">${escHtml(when(s.startedAt))}</span>
        <span class="rp-item-f"><b>${escHtml(fpsText(s.summary.avgFps))}</b> ${escHtml(tUI('replayLow1'))} ${escHtml(String(s.summary.low1Fps ?? '—'))}${s.summary.displayMs != null ? ' · ' + escHtml(T('delayBadge', { ms: Math.round(s.summary.displayMs * 10) / 10 })) : ''}</span></button></li>`).join('')}</ul>`
    }

    function compareHtml(s) {
      const cmp = P.compare(s, S.list)
      if (!cmp) return html`<p class="rp-note">${T('cmpNone')}</p>`
      const chip = (label, d) => {
        if (!d) return ''
        const dir = P.direction(d)
        const text = dir === 'same' ? T('cmpSame', { before: d.before }) : T(dir === 'up' ? 'cmpUp' : 'cmpDown', { diff: Math.abs(d.diff), pct: Math.abs(d.pct), before: d.before })
        return html`<div class="rp-cmp-i" data-dir="${dir}"><span>${label}</span><b>${raw(JylliIcons.svg(dir === 'up' ? 'arrow-up' : dir === 'down' ? 'arrow-down' : 'equals'))} ${text}</b></div>`
      }
      const delayChip = d => {
        if (!d) return ''
        const dir = P.direction(d)   // lower delay is the good direction, so the colour is the opposite of the arrow
        const text = dir === 'same' ? T('delaySame', { before: Math.round(d.before * 10) / 10 }) : T(dir === 'up' ? 'delayUp' : 'delayDown', { diff: Math.abs(d.diff), pct: Math.abs(d.pct), before: Math.round(d.before * 10) / 10 })
        return html`<div class="rp-cmp-i" data-dir="${dir === 'up' ? 'down' : dir === 'down' ? 'up' : 'same'}"><span>${T('delayLabel')}</span><b>${raw(JylliIcons.svg(dir === 'up' ? 'arrow-up' : dir === 'down' ? 'arrow-down' : 'equals'))} ${text}</b></div>`
      }
      // the tweaks value is a fingerprint, so only that it changed is worth saying
      const changes = !cmp.changes ? '' : cmp.changes.length
        ? T('cmpChanged', { what: cmp.changes.map(c => T('k_' + c.key) + (c.key === 'tweaks' ? '' : ` (${c.from} → ${c.to})`)).join(', ') })
        : T('cmpUnchanged')
      return html`<section class="rp-cmp" aria-label="${T('cmpTitle', { game: nameOf(s) })}">
        <h4>${T('cmpTitle', { game: nameOf(s) })}</h4><p class="rp-note">${T('cmpWhen', { when: when(cmp.prev.startedAt) })}</p>
        <div class="rp-cmp-row">${chip(tUI('replayAvg'), cmp.avg)}${chip(tUI('replayLow1'), cmp.low1)}${delayChip(cmp.delay)}</div>
        ${changes ? html`<p class="rp-note">${changes}</p>` : ''}
        <p class="rp-note">${T('cmpCaveat')}</p></section>`
    }

    async function open(id) {
      const token = ++S.opening
      let r = null
      try { r = await api.getSession(id) } catch (e) { r = null }
      if (S.disposed || token !== S.opening) return
      if (!r || !r.ok) { toast(H('failed'), H('openFailed'), 'err'); return }
      closeDetail()
      const s = r.session, sm = s.summary
      S.open = id; S.session = s; S.advice = r.advice || []; S.t = 0
      const have = P.SERIES.filter(d => P.recorded(s, d.key))
      S.series = new Set(have.slice(0, 1).map(d => d.key))
      box.querySelectorAll('[data-open]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.open === id)))
      const recap = root.JylliShareCard && JylliShareCard.recap(s)
      detail.innerHTML = String(ui.card({
        title: html`${nameOf(s)} <span class="j-muted j-num">${when(s.startedAt)}</span>`,
        actions: html`${ui.button({ label: tUI('shareCard'), icon: 'image', size: 'sm', id: 'replay-share' })}${ui.button({ label: T('export'), icon: 'file-export', size: 'sm', id: 'replay-export' })}${ui.button({ label: T('delete'), icon: 'trash', size: 'sm', variant: 'danger', id: 'replay-delete' })}`,
        body: html`
          <div class="j-home-chips">
            ${ui.badge(tUI('replayAvg') + ' ' + fpsText(sm.avgFps))}
            <span class="j-badge" title="${tUI('fpsLowTip')}">${tUI('replayLow1')} ${fpsText(sm.low1Fps)}</span>
            <span class="j-badge" title="${tUI('fpsLowTip')}">${tUI('replayLow01')} ${fpsText(sm.low01Fps)}</span>
            ${sm.displayMs != null ? html`<span class="j-badge" title="${T('delayLabel')}">${T('delayBadge', { ms: Math.round(sm.displayMs * 10) / 10 })}</span>` : ''}
            ${ui.badge(length(s.durationSec))}
          </div>
          ${recap ? html`<p class="j-muted" id="replay-recap">${tUIf('replayRecapDip', { fps: recap.dip.fps, t: P.clock(recap.dip.at) })} · ${tUIf('replayRecapSteady', { pct: recap.steadyPct })}</p>` : ''}
          ${compareHtml(s)}
          <ul class="rp-legend" aria-label="${T('legend')}"><li><span class="rp-key" data-line="fps" aria-hidden="true"></span>FPS (${T('leftAxis')})</li>${have.map(d => html`<li><label class="rp-check"><input type="checkbox" class="jy-check" data-rs="${d.key}"${S.series.has(d.key) ? ' checked' : ''}> <span class="rp-key" data-line="${d.key.replace(/\W/g, '-')}" aria-hidden="true"></span>${tUI(d.label)} (${d.unit === 'W' ? '0–' + Math.round(P.topOf(s, d)) + ' W' : '0–100 ' + d.unit})</label></li>`)}</ul>
          ${have.length ? '' : html`<p class="rp-note">${tUI('replayNoSensors')}</p>`}
          <canvas id="replay-canvas" class="rp-canvas" role="img" aria-label="${tUI('replayChartAria')}"></canvas>
          ${raw(JylliControls.range({ id: 'replay-scrub', cls: 'rp-scrub', min: 0, max: Math.max(0, s.bins.length - 1), value: 0, field: false, text: 'replay-clock', label: tUI('replayScrub') }))}
          <div id="replay-readout" class="j-muted j-num" role="status" aria-live="polite"></div>
          <div class="j-stat-label j-home-label">${tUI('replayAdvice')}</div>
          <div id="replay-advice">${S.advice.length ? S.advice.map(a => ui.callout(tUI('replayAdvice_' + a.id).replace(/\{(\w+)\}/g, (m, k) => a.evidence[k] ?? m), a.severity === 'warn' ? 'warn' : 'info')) : html`<span class="j-muted">${tUI('replayAdviceNone')}</span>`}</div>`,
      }))
      const canvas = detail.querySelector('#replay-canvas')
      S.chart = JylliReplayChart.create(canvas)
      S.chart.set(s, S.series)
      const point = e => { const t = S.chart.secondAt(e.clientX); const scrub = detail.querySelector('#replay-scrub'); scrub.value = t; JylliControls.sync(scrub); seek(t) }
      canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); point(e) })
      canvas.addEventListener('pointermove', e => { if (e.buttons) point(e) })
      seek(0)
      if (detail.getBoundingClientRect().top > root.innerHeight * 0.6) detail.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' })   // stacked layout only
    }

    function seek(t) {
      const s = S.session
      if (!s) return
      S.t = t
      S.chart.seek(t)
      const b = s.bins[t] || {}
      const parts = [P.clock(t), b.fps != null ? `${b.fps} FPS` : `FPS ${tUI('metricNA')}`]
      for (const d of P.SERIES) { if (!S.series.has(d.key)) continue; const v = P.valueAt(s, d.key, t); parts.push(`${tUI(d.label)} ${v == null ? tUI('metricNA') : v + ' ' + d.unit}`) }
      const ro = detail.querySelector('#replay-readout'); if (ro) ro.textContent = parts.join(' · ')
      // The twin replays the recording: same visual rules as live, fed from the recorded values (null stays null).
      if (root.JylliTelemetry) {
        const snap = { v: 1, seq: 1000000 + t, t: Date.now(), s: {} }
        for (const key of Object.keys(s.series)) snap.s[key] = [P.valueAt(s, key, t), 0, 'replay']
        JylliTelemetry.setOverride(snap)
      }
    }

    async function remove() {
      const s = S.session
      if (!s) return
      try { await showConfirm({ title: T('deleteT'), body: escHtml(T('deleteB', { game: nameOf(s), when: when(s.startedAt) })), okText: T('delete'), okStyle: 'danger', icon: 'trash' }) } catch (e) { return }
      let r = null
      try { r = await api.replayDelete(s.id) } catch (e) { r = null }
      if (S.disposed) return
      if (!r || !r.ok) { toast(T('deleteFail'), '', 'err'); return }
      const at = S.list.findIndex(x => x.id === s.id)
      S.list = S.list.filter(x => x.id !== s.id)
      closeDetail(); paintList(); paintSlower()
      toast(T('deleted'), '', 'ok')
      const next = box.querySelectorAll('[data-open]')[Math.min(Math.max(at, 0), S.list.length - 1)]
      if (next) next.focus()
    }

    c.addEventListener('click', onClick)
    c.addEventListener('change', onChange)
    c.addEventListener('input', onInput)
    async function onClick(e) {
      const item = e.target.closest('[data-open]')
      if (item) return open(item.dataset.open)
      const b = e.target.closest('button[id]')
      if (!b) return
      if (b.id === 'replay-retry') return load()
      if (b.id === 'replay-games') return showPage('game-opti')
      if (b.id === 'replay-folder') { const r = await api.replayOpenFolder().catch(() => null); if (!r || !r.ok) toast(T('folderFail'), '', 'err'); return }
      if (b.id === 'replay-delete') return remove()
      if (b.id === 'replay-share') { if (S.session && root.JylliShareCard) JylliShareCard.save(S.session, null); return }
      if (b.id === 'replay-export' && S.session) {
        const r = await api.replayExport(S.session.id).catch(() => null)
        if (r && r.ok) toast(T('exported'), r.file, 'ok'); else if (!r || r.reason !== 'cancelled') toast(T('exportFail'), '', 'err')
      }
    }
    function onChange(e) {
      const cb = e.target.closest('[data-rs]')
      if (!cb || !S.chart) return
      if (cb.checked) S.series.add(cb.dataset.rs); else S.series.delete(cb.dataset.rs)
      S.chart.series(S.series); seek(S.t)
    }
    function onInput(e) { if (e.target.id === 'replay-scrub') seek(Number(e.target.value)) }

    // a session that ends while the tab is open appears without a reload
    const off = api.onSessionSaved ? api.onSessionSaved(() => load()) : null
    registerPageCleanup('replay', () => {
      S.disposed = true
      closeDetail(); hero.destroy()
      c.removeEventListener('click', onClick); c.removeEventListener('change', onChange); c.removeEventListener('input', onInput)
      if (typeof off === 'function') off()
    })
    load()
  }
})(typeof window !== 'undefined' ? window : globalThis)
