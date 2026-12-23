'use strict'
// Home "Right now": a slim strip of live readings, and behind it the full Timeline (10 minutes and 7 days, spikes and what caused them,
// every change Jylli made). The chart is only built when it is opened; a reading that does not exist says so and is never drawn as 0.
;(function (root) {
  if (typeof document === 'undefined') return
  const H = root.JylliHome = root.JylliHome || {}
  const RING_MS = 610000
  // legend labels per telemetry key (the unit comes from js/telemetry.js)
  const LABEL = { 'cpu.load': 'trLoad', 'cpu.temp.package': 'trTemp', 'cpu.power': 'trPower', 'gpu0.load': 'trLoad', 'gpu0.temp.core': 'trTemp', 'gpu0.vram.pct': 'trVram', 'gpu0.power': 'trPower',
    'gpu0.clock.core': 'trClock', 'ram.load': 'trLoad', 'ram.used': 'trUsed', 'ram.total': 'trTotal', 'disk.load': 'trActive', 'disk0.temp': 'trDriveTemp', 'disk.read': 'trRead', 'disk.write': 'trWrite', 'net.rx': 'trRx', 'net.tx': 'trTx' }
  const VITALS = [{ id: 'cpu', key: 'cpu.load' }, { id: 'gpu', key: 'gpu0.load' }, { id: 'ram', key: 'ram.load' }]

  H.now = function (ctx) {
    const { el, q, S, T, A, V, P, store, on } = ctx
    const { esc, ic } = V
    const TR = root.JylliHomeTrace, PR = root.JylliHomeProcesses
    const N = { tab: store.get('hm_tl_tab', 'cpu'), win: store.get('hm_tl_win', '10m'), open: store.get('hm_now_open', '0') === '1', rings: {}, events: [], lastSpike: {}, base: {}, hover: null, view: null, strip: null, samples: [], narr: { at: 0, key: '' }, fps: null }
    if (!TR.TABS[N.tab]) N.tab = 'cpu'
    if (!TR.WINDOWS[N.win]) N.win = '10m'
    if (N.win === '7d' && !TR.TABS[N.tab].history) N.tab = 'cpu'
    for (const k of TR.allKeys()) N.rings[k] = []
    const gameOn = () => !!(S.snap && S.snap.facts.game && S.snap.facts.game.running)
    const text = (node, v) => { if (node && node.textContent !== v) node.textContent = v }

    const tab = () => TR.TABS[N.tab]
    const caps = key => (root.JylliTelemetry && JylliTelemetry.state.caps && JylliTelemetry.state.caps[key]) || null
    /** Text for a telemetry value in the formatter's own units, or null when there is no reading. */
    function fmtKey(key, v) {
      if (v == null || !root.JylliTelemetry) return null
      const r = JylliTelemetry.fmt(key, [v, 0, 'os'], caps(key), tUI)
      return r.ok ? r.text + (r.unit ? (r.unit === '%' || r.unit === '°C' ? '' : ' ') + r.unit : '') : null
    }
    const liveV = key => (root.JylliTelemetry ? JylliTelemetry.value(key) : null)
    const whyNA = key => { const c = caps(key); return T('nar_why_' + String((c && c.reason) || 'no-sensor').replace(/-/g, '_')) }
    const agoWords = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s < 90 ? T('trAgo', { n: s }) : s < 5400 ? T('trAgoMin', { n: Math.round(s / 60) }) : s < 129600 ? T('trAgoHour', { n: Math.round(s / 3600) }) : T('trAgoDay', { n: Math.round(s / 86400) }) }
    const amountText = (metric, v) => {
      if (metric === 'cpu') return T('amountCpu', { n: Math.round(v) })
      if (metric === 'ram') return T('amountRam', { n: v >= 1024 ? (v / 1024).toFixed(1) + ' GB' : Math.round(v) + ' MB' })
      const b = P.bytes(v); return T('amountDisk', { n: b ? b.n + ' ' + b.u + '/s' : '–' })
    }

    // ── the strip ──
    function vital(id, value, key, ring, label) {
      const li = el.querySelector(`.hm-vital[data-vital="${id}"]`)
      if (!li) return
      li.dataset.idle = value == null ? '1' : '0'
      text(li.querySelector('[data-v]'), value == null ? T('noReading') : value)
      text(li.querySelector('.hm-vital-l'), label || T('v_' + id))
      li.title = value == null && key ? whyNA(key) : ''
      const since = Date.now() - 60000
      const pts = (ring || []).filter(p => p.t >= since).map(p => Math.max(0, Math.min(100, p.v)))
      const d = value != null && pts.length > 1 ? P.spark(pts, 60, 20) : ''
      const path = li.querySelector('[data-spark]')
      if (path.getAttribute('d') !== d) path.setAttribute('d', d)
    }
    function paintStrip() {
      for (const v of VITALS) vital(v.id, fmtKey(v.key, liveV(v.key)), v.key, N.rings[v.key])
      // the hotter of the two chips, and which one it is
      const temps = [['CPU', 'cpu.temp.package'], ['GPU', 'gpu0.temp.core']].map(([n, k]) => ({ n, k, v: liveV(k) })).filter(t => t.v != null).sort((a, b) => b.v - a.v)
      const hot = temps[0]
      vital('temp', hot ? fmtKey(hot.k, hot.v) : null, 'cpu.temp.package', hot ? N.rings[hot.k] : null, hot ? T('v_temp') + ' · ' + hot.n : T('v_temp'))
      const fps = N.fps && Date.now() - N.fps.at < 6000 ? N.fps : null
      vital('fps', fps ? String(Math.round(fps.avg)) : null, null, null, fps && fps.low ? T('v_fpsLow', { n: Math.round(fps.low) }) : T('v_fps'))
      const li = el.querySelector('.hm-vital[data-vital="fps"]')
      if (li) li.title = fps ? '' : T('v_fpsWhy')
    }

    // ── the Timeline ──
    function bandFor(t) { const b = t.baseline && N.base[t.history]; return b ? { p25: b.p25, p75: b.p75 } : null }
    function applyTab() {
      const t = tab()
      el.querySelectorAll('.hm-tab').forEach(b => {
        const id = b.dataset.tab, off = N.win === '7d' && !TR.TABS[id].history
        b.setAttribute('aria-selected', String(id === N.tab)); b.tabIndex = id === N.tab ? 0 : -1
        b.disabled = off; b.title = off ? T('trWinOnly7d') : ''
      })
      el.querySelectorAll('.hm-seg-b').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.win === N.win)))
      if (N.view) { N.view.setTab(t); N.view.setWindow(N.win); N.view.setBand(N.win === '7d' ? null : bandFor(t)); refreshPins() }
      paintTabs(); paintLegend(); paintNarr(true); paintDetail(null)
    }
    function setTab(id) { if (!TR.TABS[id] || (N.win === '7d' && !TR.TABS[id].history)) return; N.tab = id; store.set('hm_tl_tab', id); applyTab() }
    function setWin(w) {
      if (!TR.WINDOWS[w]) return
      N.win = w; store.set('hm_tl_win', w)
      if (w === '7d' && !tab().history) { N.tab = 'cpu'; store.set('hm_tl_tab', 'cpu') }
      applyTab()
    }
    function paintTabs() {
      if (!N.open) return
      for (const id of TR.TAB_IDS) {
        const t = TR.TABS[id], v = liveV(t.lines[0].key), b = q(`.hm-tab[data-tab="${id}"]`)
        if (!b) continue
        text(b.querySelector('[data-tab-v]'), fmtKey(t.lines[0].key, v) || '–')
        const sk = t.lines.find(l => l.role === 'secondary'), sv = sk ? fmtKey(sk.key, liveV(sk.key)) : (id === 'ram' ? fmtKey('ram.used', liveV('ram.used')) : '')
        text(b.querySelector('[data-tab-s]'), sv ? (id === 'net' ? '↑ ' : '') + sv : '')
        b.dataset.tone = v == null || t.lines[0].unit === 'bps' ? (v == null ? 'idle' : 'ok') : v >= 90 ? 'danger' : v >= 70 ? 'warn' : 'ok'
      }
    }

    // legend: what each line is, with its value now (or at the hovered moment)
    function paintLegend(values) {
      if (!N.open) return
      const t = tab(), host = q('#hm-tl-lg')
      if (N.win === '7d') { ctx.set(host, `<span class="hm-lg" data-role="primary"><i></i>${esc(T('trLoad'))}</span><span class="hm-lg" data-role="mark"><i></i>${esc(T('trLegendChange'))}</span>`); return }
      const val = key => (values ? values[key] : liveV(key))
      const items = []
      for (const l of t.lines) {
        const txt = fmtKey(l.key, val(l.key))
        items.push(`<span class="hm-lg" data-role="${l.role === 'primary' ? 'primary' : (l.axis === 'right' ? 'secondary' : 'tertiary')}"><i></i>${esc(T(LABEL[l.key]))} ${txt ? `<b class="hm-num">${esc(txt)}</b>` : `<em title="${esc(whyNA(l.key))}">${esc(T('trNA'))}</em>`}</span>`)
      }
      for (const e of t.extras) {
        const txt = fmtKey(e.key, val(e.key))
        if (txt) items.push(`<span class="hm-lg" data-role="extra">${esc(T(LABEL[e.key]))} <b class="hm-num">${esc(txt)}</b></span>`)
      }
      const band = bandFor(t)
      if (band) items.push(`<span class="hm-lg" data-role="band" title="${esc(T('trNormalTip'))}"><i></i>${esc(T('trNormal'))} <b class="hm-num">${band.p25}–${band.p75} %</b></span>`)
      const lim = t.lines.find(l => l.ceiling)
      if (lim && root.JylliPulseAttribution) items.push(`<span class="hm-lg" data-role="limit"><i></i>${esc(T('trLimit'))} <b class="hm-num">${JylliPulseAttribution.THERMAL_LIMIT[lim.ceiling]}°C</b></span>`)
      ctx.set(host, items.join(''))
    }

    // the sentence under the chart: what the last seconds mean. Spikes are shown at once, anything else at most every 5 s.
    function narrState() {
      const t = tab(), pk = t.lines[0].key, sk = (t.lines.find(l => l.role === 'secondary') || {}).key
      const v = liveV(pk)
      const st = { tab: N.tab, now: { primary: v, secondary: sk ? liveV(sk) : null }, unavailable: null, spike: null, cmp: null, ceiling: null }
      const sec = t.lines.find(l => l.ceiling)
      if (sec && root.JylliPulseAttribution) st.ceiling = JylliPulseAttribution.THERMAL_LIMIT[sec.ceiling]
      if (v == null && root.JylliTelemetry && JylliTelemetry.state.snap) st.unavailable = { reason: String((caps(pk) && caps(pk).reason) || 'no-sensor') }
      const pin = N.events.filter(e => e.kind === 'spike' && e.tab === N.tab && Date.now() - e.t <= 30000 && !e.unrecorded).pop()
      if (pin) st.spike = { ageS: Math.max(5, Math.round((Date.now() - pin.t) / 5000) * 5), v: pin.v, flag: pin.flag }   // 5 s steps: the sentence stays true without being rewritten every second
      const b = t.baseline && N.base[t.history]
      if (b && v != null) st.cmp = TR.compare(v, b)
      return st
    }
    function narrText() {
      if (N.win === '7d') return { key: 'nar_week', text: T('nar_week') }
      const n = TR.narrate(narrState()), v = { ...n.vars }
      if (n.key === 'nar_na') v.why = T('nar_why_' + String(v.reason).replace(/-/g, '_'))
      if (n.key === 'nar_spikeBy') { v.who = v.id ? T('pn_' + v.id) : v.who; v.amount = amountText(tab().culprit, v.share); v.what = v.id ? T('pr_' + v.id) : '' }
      const out = T(n.key, v).trim()
      return { key: n.key + '|' + out, text: out }
    }
    function paintNarr(force) {
      if (!N.open || N.hover) return
      const n = narrText(), now = Date.now()
      if (!force && n.key !== N.narr.key && !/spike/.test(n.key) && now - N.narr.at < 5000) return
      if (n.key !== N.narr.key || force) { q('#hm-tl-n').textContent = n.text; N.narr = { at: now, key: n.key } }
    }

    // pins: Jylli changes, game start and end, restore points, spikes
    function pinText(p) {
      if (p.kind === 'change') return T('rwChange', { n: p.n }) + ' · ' + (T('via_' + (p.via || 'manual')) || p.via)
      if (p.kind === 'game') return T(p.started ? 'pinGameStart' : 'pinGameEnd', { name: p.name || '' })
      if (p.kind === 'restore') return T('pinRestore')
      const f = p.flag || { type: 'pending' }
      const head = T('pinSpike', { v: Math.round(p.v) })
      if (p.unrecorded) return head + ' — ' + T('pinSpikeUnrecorded')
      if (f.type === 'process') return head + ' — ' + T('pinSpikeBy', { who: f.id ? T('pn_' + f.id) : f.name, amount: amountText(p.metric, f.value) })
      if (f.type === 'spread') return head + ' — ' + T('pinSpikeSpread')
      if (f.type === 'game') return head + ' — ' + T('pinSpikeGame')
      if (f.type === 'none') return head + ' — ' + T('pinSpikeNone')
      return head + ' — ' + T('pinSpikePending')
    }
    function refreshPins() { if (N.view) N.view.setPins(N.events.filter(e => e.kind !== 'spike' || e.tab === N.tab)) }
    function syncEvents() {   // journal batches and the newest restore point become pins
      N.events = N.events.filter(e => e.kind !== 'change' && !(e.kind === 'restore' && e.fromSnap))
      for (const m of JylliChronoPure.marks(S.entries)) if (m.via !== 'undo') N.events.push({ kind: 'change', t: m.ts, n: m.n, via: m.via, key: m.key })
      const at = S.snap && S.snap.facts.restore && S.snap.facts.restore.at
      if (at) N.events.push({ kind: 'restore', t: at, fromSnap: true })
      refreshPins()
    }
    function pin(ev) { N.events.push(ev); refreshPins() }

    // spikes: found in the live rings once a second, then explained by a single per-process read
    async function readCulprit(p, metric, attempt) {
      let res
      try { res = await A().home2Culprit({ metric }) } catch { res = { ok: false } }
      if (ctx.disposed()) return
      if (res && res.reason === 'throttled' && attempt < 1) { ctx.later(() => readCulprit(p, metric, 1), 6500); return }
      if (res && res.ok && !res.game && res.at && res.at - p.t > 12000) res = { ok: false }   // too late to say what caused it
      p.flag = PR.flagFor(metric, res)
      refreshPins(); paintNarr(true)
    }
    function handleSpike(id, sp) {
      const t = TR.TABS[id]
      const p = { kind: 'spike', t: sp.t, v: sp.v, tab: id, metric: t.culprit, flag: { type: 'pending' } }
      pin(p)
      // two seconds in: the per-process counters need a full interval, and a read at the very first sample would see a ramp, not the cause
      if (t.culprit) ctx.later(() => readCulprit(p, t.culprit, 0), 2000)
    }
    function checkSpikes() {
      if (gameOn()) return          // nothing is queried while a game runs
      const now = Date.now()
      for (const id of TR.TAB_IDS) {
        const t = TR.TABS[id]
        if (!t.spike) continue
        const recent = N.rings[t.lines[0].key].filter(p => p.t >= now - 25000)
        for (const sp of TR.spikes(recent, t.spike)) {
          const last = N.lastSpike[id] || 0
          if (sp.t > last + 20000 || (!last && sp.t > last)) { N.lastSpike[id] = sp.t; handleSpike(id, sp) }
        }
      }
    }

    // backfill the last 10 minutes at once, then follow the push
    async function backfill() {
      try {
        const r = await A().telemetrySeries({ keys: TR.allKeys(), seconds: 600 })
        if (ctx.disposed() || !r || !r.ok) return
        for (const k of Object.keys(r.series || {})) {
          const live = N.rings[k] || []
          N.rings[k] = r.series[k].map(([t, v]) => ({ t, v })).filter(p => !live.length || p.t < live[0].t).concat(live)
        }
        if (N.view) N.view.setRings(N.rings)
        for (const id of TR.TAB_IDS) {       // spikes from before Home was opened: pinned, but their cause was not recorded
          const t = TR.TABS[id]; if (!t.spike) continue
          for (const sp of TR.spikes(N.rings[t.lines[0].key], t.spike)) { N.events.push({ kind: 'spike', t: sp.t, v: sp.v, tab: id, metric: t.culprit, unrecorded: true, flag: { type: 'none' } }); N.lastSpike[id] = sp.t }
        }
        refreshPins()
        paintStrip()
      } catch { /* the chart fills live instead */ }
    }
    function ingest(snap) {
      if (!snap || !snap.s) return
      for (const k of Object.keys(N.rings)) {
        const e = snap.s[k]
        if (!e || typeof e[0] !== 'number') continue
        const ring = N.rings[k], last = ring[ring.length - 1]
        if (!last || snap.t - last.t >= 450) TR.pushRing(ring, { t: snap.t, v: e[0] }, RING_MS)
      }
      if (N.open && N.view && N.win !== '7d') N.view.setRings(N.rings)
    }
    function fpsTick(d) { N.fps = d && d.avgFps != null ? { avg: d.avgFps, low: d.low1Fps, at: Date.now() } : null }

    // 7 days: the recorded history (CPU and RAM) with every change marked
    async function loadHistory() {
      let samples = [], entries = []
      try { samples = await A().getMetricsHistory({ hours: 168 }) } catch {}
      try { entries = await A().journalList({ limit: 600 }) } catch {}
      if (ctx.disposed()) return
      N.samples = Array.isArray(samples) ? samples : []
      S.entries = Array.isArray(entries) ? entries : []
      N.strip = JylliHomeRewind.strip({ samples: N.samples, entries: S.entries, now: Date.now(), hours: 168 })
      N.base = { cpu: TR.baseline(N.samples, 'cpu', Date.now()), ram: TR.baseline(N.samples, 'ram', Date.now()) }
      if (N.view) { N.view.setStrip(N.strip); N.view.setBand(N.win === '7d' ? null : bandFor(tab())) }
      syncEvents(); ctx.paintLedger(); paintLegend(); paintNarr(true)
    }

    // hover / pinned crosshair
    const fmtTime = ts => new Date(ts).toLocaleString(ctx.locale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    function onHover(info) {
      N.hover = info
      const n = q('#hm-tl-n')
      if (!info) { paintLegend(); paintNarr(true); paintDetail(null); return }
      if (info.mode === '7d') { paintLegend(); n.textContent = ''; paintDetail(info.x); return }
      paintLegend(info.values)
      const pins = (info.pins || []).filter(p => p.kind !== 'spike' || p.tab === N.tab).map(pinText)
      n.textContent = agoWords(Date.now() - info.t) + (pins.length ? ' · ' + pins.join(' · ') : '')
    }
    function markNames(m) {
      const names = S.entries.filter(e => (e.batchId || 'single:' + e.id) === m.key).map(e => (root._tweakMeta && root._tweakMeta[e.tweakId] && root._tweakMeta[e.tweakId].name) || e.tweakId || String(e.control || '').replace(/^[a-z-]+:/, '')).filter(Boolean)
      return [...new Set(names)]
    }
    function paintDetail(x) {
      const d = q('#hm-tl-d')
      if (N.win !== '7d' || !N.strip || x == null) { ctx.set(d, N.win === '7d' ? `<p class="hm-rw-h">${esc(N.strip && N.strip.marks.length ? T('rwHint') : T('rwEmpty'))}</p>` : ''); return }
      const hit = JylliHomeRewind.at(N.strip, x)
      if (!hit) return
      const b = hit.bucket, f = tab().history
      const val = b && b[f] != null ? `${esc(T('trTab_' + N.tab))} <b class="hm-num">${b[f]}%</b>` : esc(T('rwNoData'))
      ctx.set(d, `<div class="hm-rw-t"><b>${esc(fmtTime(hit.ts))}</b><span>${val}</span></div>` + (hit.marks.length ? hit.marks.map(m => {
        const names = markNames(m)
        const via = T('via_' + (m.via || 'manual')) || m.via
        return `<div class="hm-rw-m" data-undone="${m.undone ? 1 : 0}"><div><b>${esc(T('rwChange', { n: m.n }))}</b> <span class="hm-tag">${esc(via)}</span>${m.undone ? ` <span class="hm-tag">${esc(T('rwUndone'))}</span>` : ''}
          <p>${esc(names.slice(0, 4).join(', '))}${names.length > 4 ? esc(' +' + (names.length - 4)) : ''}</p></div>
          ${!m.undone ? `<button type="button" class="j-btn j-btn-sm" data-act="rw-undo" data-key="${esc(m.key)}">${ic('rotate-left')}<span>${esc(T('undo'))}</span></button>` : ''}</div>`
      }).join('') : `<p class="hm-rw-h">${esc(T('rwNoChange'))}</p>`))
    }

    async function undoMark(key) {
      const m = N.strip && N.strip.marks.find(x => x.key === key)
      if (!m) return
      const ok = await ctx.confirm({ title: T('undoTitle'), body: T('undoBody', { n: m.n }), okText: T('undo'), okStyle: 'warning', icon: 'rotate-left' })
      if (!ok) return
      let r = null
      try { r = m.batchId ? (m.via === 'auto-opti' ? await A().aoUndo({ batchId: m.batchId }) : await A().journalUndo({ target: { batchId: m.batchId } })) : await A().journalUndo({ target: { entryId: m.entryId } }) } catch {}
      if (!r || !r.ok) { root.toast(T('undo'), T(r && r.conflict ? 'undoConflict' : 'undoFailed'), 'err'); return }
      await ctx.refresh(); await loadHistory()
    }

    function setOpen(open) {
      N.open = open
      store.set('hm_now_open', open ? '1' : '0')
      q('#hm-tl-wrap').hidden = !open
      const b = q('[data-act="now-toggle"]')
      b.setAttribute('aria-expanded', String(open))
      text(b.querySelector('span'), T(open ? 'nowLess' : 'nowMore'))
      if (open && !N.view) {
        N.view = JylliHomeTraceView.mount(q('#hm-tl'), { label: T('trAria'), nowLabel: T('trNow'), onHover })
        N.view.setRings(N.rings)
        if (N.strip) N.view.setStrip(N.strip)
      }
      if (open) applyTab()
    }

    function tick() { paintStrip(); paintTabs(); checkSpikes(); if (!N.hover) { paintLegend(); paintNarr(false) } }

    on(el, 'keydown', e => {
      const tb = e.target.closest && e.target.closest('.hm-tab')   // roving tabs: arrows move between the enabled ones
      if (!tb || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return
      const list = [...el.querySelectorAll('.hm-tab:not(:disabled)')], i = list.indexOf(tb)
      const n = list[(i + (e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length]
      if (n) { e.preventDefault(); n.focus(); setTab(n.dataset.tab) }
    })

    const acts = {
      'now-toggle': () => setOpen(!N.open),
      'tl-tab': b => setTab(b.dataset.tab),
      'tl-win': b => setWin(b.dataset.win),
      'rw-undo': b => undoMark(b.dataset.key),
    }
    const start = () => { setOpen(N.open); paintStrip(); backfill() }
    const destroy = () => { try { N.view && N.view.destroy() } catch {} }
    return { start, tick, ingest, fpsTick, loadHistory, syncEvents, pin, acts, destroy }
  }
})(typeof window !== 'undefined' ? window : globalThis)
