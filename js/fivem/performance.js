'use strict'
// FiveM › Performance: what limits the frame rate (measured), "Did it help?", the Windows changes for FiveM, recorded sessions
// with their hitches, and the in-game overlay.
;(function (root) {
  if (typeof document === 'undefined') return
  const NS = root.JylliFivem

  NS.views.performance = function (host, ctx) {
    const { T, esc, el, A, S } = ctx
    const { tweakView, applyErrorKey, undoErrorKey, fmt } = NS.pure
    const limitBox = el('div', 'fv-limit')
    const tweakHost = el('section', 'fv-block')
    const tweakBox = el('div', 'fv-twl')
    const hudBox = el('section', 'fv-block')
    tweakHost.append(el('h3', 'fv-h', esc(T('changesT'))), tweakBox)
    const st = { busy: null }
    const TONE = { applied: 'ok', outside: 'idle', partial: 'warn', blocked: 'idle', unknown: 'idle' }
    host.appendChild(limitBox)

    // CPU and GPU time per frame, side by side: the longer bar is what the frame waits for.
    function paintLimit() {
      const L = S.overview && S.overview.limit
      if (!L || L.id === 'unknown' || !(L.cpuMs > 0)) { limitBox.innerHTML = `<h3 class="fv-h">${esc(T('limitT'))}</h3><p class="fv-muted">${esc(T('limitNone'))}</p>`; return }
      const max = Math.max(L.cpuMs, L.gpuMs) || 1
      const bar = (k, ms) => `<div class="fv-bar1" data-on="${L.id === k}"><span>${k.toUpperCase()}</span><progress max="${max}" value="${ms}" aria-label="${k.toUpperCase()}"></progress><strong class="fv-mono">${esc(fmt(ms, 1))} ms</strong></div>`
      limitBox.innerHTML = `<h3 class="fv-h">${esc(T('limitT'))}</h3>${bar('cpu', L.cpuMs)}${bar('gpu', L.gpuMs)}<p class="fv-muted">${esc(T('lim_' + L.id))}</p>`
    }

    function tweakCard(t, r) {
      const v = tweakView(t, { admin: r.admin, undoable: r.undoable })
      const id = esc(t.id), busy = st.busy === t.id, off = st.busy || v.needsAdmin ? ' disabled' : ''
      const label = { applied: 'applied', outside: 'setOutside', partial: 'partial', blocked: 'needsGame', unknown: 'unknownState' }[v.state]
      const pill = label ? `<span class="fv-pill" data-tone="${TONE[v.state]}">${esc(T(label, t.coverage || {}))}</span>` : ''
      const why = v.state === 'blocked' ? T('blockedWhy') : v.state === 'outside' ? T('outsideWhy') : v.needsAdmin && (v.canApply || v.canUndo) ? T('aerr_admin-required') : ''
      const undoBtn = v.canUndo ? `<button type="button" class="fv-sec" data-act="undo" data-id="${id}"${off}>${esc(busy ? T('working') : T('undo'))}</button>` : ''
      const rec = t.rec && v.canApply ? `<span class="fv-pill" data-tone="accent">${esc(T('suggested'))}</span>` : ''
      const applyBtn = v.canApply ? `<button type="button" class="fv-sec" data-act="apply" data-id="${id}" data-risk="${esc(t.risk)}"${off}>${esc(busy ? T('applying') : v.state === 'partial' ? T('applyRest') : T('apply'))}</button>` : ''
      const again = v.state === 'blocked' ? `<button type="button" class="fv-sec" data-act="rescan">${esc(T('recheck'))}</button>` : ''
      return `<article class="fv-twk" data-applied="${t.applied === true}" data-twk="${id}" tabindex="-1"><div class="fv-twk-t"><h4>${esc(T('n_' + t.id))}${t.admin ? `<span class="fv-pill" data-tone="idle">${esc(T('adminTag'))}</span>` : ''}</h4><p>${esc(T('d_' + t.id))}</p>${t.risk === 'confirm' ? `<p class="fv-risk">${esc(T('r_' + t.id))}</p>` : ''}${why ? `<p class="fv-why">${esc(why)}</p>` : ''}</div>` +
        `<div class="fv-twk-b">${rec}${pill}${again}${undoBtn}${applyBtn}</div></article>`
    }
    /** One apply or undo: only that row is re-read (the service verifies it), no full rescan. */
    async function change(act, id) {
      if (st.busy) return
      st.busy = id; paintTweaks()
      const r = await (act === 'apply' ? A().fivem2Apply({ id }) : A().fivem2Undo({ id })).catch(() => null)
      let rows = r && r.tweak ? [r.tweak] : null, undoable = r && r.undoable
      if (!rows) { const all = await A().fivem2Tweaks().catch(() => null); if (all && all.ok) { rows = all.tweaks; undoable = all.undoable; S.report.running = all.running; S.report.admin = all.admin } }
      st.busy = null
      if (rows) S.report.tweaks = S.report.tweaks.map(t => rows.find(n => n.id === t.id) || t)
      if (undoable) S.report.undoable = undoable
      paintTweaks(); ctx.stale()
      const card = tweakBox.querySelector(`[data-twk="${id}"]`)
      if (card) (card.querySelector('button:not(:disabled)') || card).focus()
      const ok = !!(r && r.ok)
      if (act === 'undo') ctx.toast(ok ? T('undoDone') : T('undoFail'), ok ? T('n_' + id) : T(undoErrorKey(r && r.error)), ok ? 'ok' : 'err')
      else if (ok) ctx.toast(T('n_' + id), T(r.verified ? 'appliedToast' : 'appliedUnread'), r.verified ? 'ok' : 'warn')
      else ctx.toast(T('applyFail'), T(applyErrorKey(r && r.error)), 'err')
    }

    function paintTweaks() {
      const r = S.report
      if (!r) { tweakBox.innerHTML = ctx.noReport(); return }
      if (!r.loc.installed) { tweakBox.innerHTML = `<p class="fv-muted">${esc(T('e_notInstalledB'))}</p>`; return }
      // A change that does not concern this setup is left out, unless it is already in place and can be undone.
      tweakBox.innerHTML = r.tweaks.filter(t => t.relevant !== false || (r.undoable || {})[t.id]).map(t => tweakCard(t, r)).join('')
    }
    tweakBox.addEventListener('click', async e => {
      const b = e.target.closest('[data-act]'); if (!b) return
      const act = b.dataset.act, id = b.dataset.id
      if (act === 'rescan') { ctx.rescan(); return }
      if (act === 'apply') {
        if (b.dataset.risk === 'confirm') { try { await ctx.confirm({ title: T('cf_' + id + '_t'), body: T('r_' + id), okText: T('cf_ok'), okStyle: 'warning', icon: 'shield-halved' }) } catch { return } }
        change('apply', id); return
      }
      if (act === 'undo') change('undo', id)
    })

    // In-game overlay
    hudBox.innerHTML = `<h3 class="fv-h">${esc(T('hudT'))}</h3><p class="fv-muted">${esc(T('hudB'))}</p><div class="fv-line"><label class="fv-sw2">${JylliControls.sw({ as: 'input', on: !!(root.settings && root.settings.fivemHudEnabled), attrs: { 'data-hud': 'auto' } })}<span>${esc(T('hudAuto'))}</span></label><span class="fv-btns"><button type="button" class="fv-sec" data-act="hud-show">${esc(T('hudShow'))}</button><button type="button" class="fv-sec" data-act="hud-hide">${esc(T('hudHide'))}</button></span></div>`
    hudBox.addEventListener('change', async e => {
      const h = e.target.closest('[data-hud="auto"]'); if (!h) return
      root.settings.fivemHudEnabled = h.checked
      const ok = await A().saveSettings(root.settings).then(() => true).catch(() => false)
      if (!ok) { root.settings.fivemHudEnabled = !h.checked; h.checked = !h.checked; ctx.toast(T('hudSaveFail'), '', 'err') }
    })
    hudBox.addEventListener('click', e => {
      if (e.target.closest('[data-act="hud-show"]')) A().openFivemHud()
      if (e.target.closest('[data-act="hud-hide"]')) A().closeFivemHud()
    })

  function sessions (host, ctx) {
    const { T, esc, el, A, S } = ctx
    const { pathOf, secs, CAUSE_TONE, causeCounts, signedPct } = NS.pure
    const st = { rows: null, sel: null, data: null, loading: false }
    const impactBox = el('div', 'fv-impact')
    const wrap = el('div', 'fv-split')
    const listBox = el('aside', 'fv-slist')
    const detail = el('div', 'fv-sdetail')
    wrap.append(listBox, detail)
    host.append(impactBox, tweakHost, wrap)

    // "Did it help?": sessions before and after the latest change made in this tab (lib/fivem/impact.js).
    function paintImpact(im) {
      if (!im || im.state === 'none' || !im.change) { impactBox.innerHTML = ''; return }
      const c = im.change
      const what = c.kind === 'gfx' ? T('impGfx') : c.kind === 'ini' ? 'CitizenFX.ini' : T('n_' + c.id)
      const v = { what, ago: ctx.ago(Date.now() - c.ts), before: im.before, after: im.after, min: im.min }
      const num = n => NS.pure.fmt(n, 1)
      let sev = 'info', title = T('impT'), body = T('impNeed', v)
      if (im.state === 'ok') {
        sev = im.verdict === 'better' ? 'ok' : im.verdict === 'worse' ? 'warn' : 'info'
        title = T('imp_' + im.verdict)
        body = im.lowPct != null ? T('impBoth', { ...v, low: signedPct(im.lowPct, num), avg: signedPct(im.avgPct, num) }) : T('impAvg', { ...v, avg: signedPct(im.avgPct, num) })
      }
      const view = c.kind === 'gfx' || c.kind === 'cfg' ? 'graphics' : c.kind === 'ini' ? 'repair' : 'performance'
      impactBox.innerHTML = `<article class="fv-find" data-sev="${sev}"><div class="fv-find-t"><h4>${esc(title)}</h4><p>${esc(body)}</p><p>${esc(T('impNote'))}</p></div><button type="button" class="fv-sec" data-view="${view}">${esc(T('impOpen'))}</button></article>`
    }
    impactBox.addEventListener('click', e => { const b = e.target.closest('[data-view]'); if (b) ctx.show(b.dataset.view) })

    function paintList() {
      if (st.rows == null) { listBox.innerHTML = `<p class="fv-muted">${esc(T('loading'))}</p>`; return }
      if (!st.rows.length) { listBox.innerHTML = `<h3 class="fv-h">${esc(T('sessions'))}</h3><p class="fv-muted">${esc(T('noSessions'))}</p>`; return }
      listBox.innerHTML = `<h3 class="fv-h">${esc(T('sessions'))}</h3>` + st.rows.map(r => {
        const d = new Date(r.startedAt)
        return `<button type="button" class="fv-srow" data-id="${esc(r.id)}" aria-pressed="${r.id === st.sel}"><span class="fv-srow-t">${esc(d.toLocaleDateString())} ${esc(d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</span>` +
          `<span class="fv-srow-s">${esc(secs(r.durationSec))}${r.summary && r.summary.avgFps ? ' · ' + Math.round(r.summary.avgFps) + ' fps' : ''}${r.server ? ' · ' + esc(r.server.name || r.server.host) : ''}</span></button>`
      }).join('')
    }
    listBox.addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) select(b.dataset.id) })
    // Console coach: the player pastes the command into the F8 console; the app never types it for them.
    detail.addEventListener('click', async e => {
      const b = e.target.closest('[data-copy]'); if (!b) return
      let ok = false; try { await navigator.clipboard.writeText(b.dataset.copy); ok = true } catch { ok = false }
      ctx.toast(ok ? T('copied') : T('copyFail'), ok ? b.dataset.copy : '', ok ? 'ok' : 'err')
    })

    detail.addEventListener('click', e => { if (e.target.closest('[data-act="reload"]')) load() })
    async function load() {
      A().fivem2Impact().catch(() => null).then(r => paintImpact(r && r.ok ? r.impact : null))
      const r = await A().fivem2Sessions().catch(() => null)
      // A failed read is not an empty history.
      if (!r || !r.ok) { st.rows = null; st.sel = null; listBox.innerHTML = ''; detail.innerHTML = `<div class="fv-banner" data-tone="warn" role="alert"><span>${esc(T('sessionsFail'))}</span><button type="button" class="fv-sec" data-act="reload">${esc(T('retry'))}</button></div>`; return }
      st.rows = r.sessions
      paintList()
      if (!st.sel && st.rows.length) select(st.rows[0].id)
      else if (!st.rows.length) detail.innerHTML = `<div class="fv-empty">${JylliIcons.svg('chart-line')}<h3>${esc(T('noSessionsT'))}</h3><p>${esc(T('noSessionsB'))}</p></div>`
    }
    async function select(id) {
      st.sel = id; paintList()
      detail.innerHTML = `<p class="fv-muted">${esc(T('loading'))}</p>`
      const r = await A().fivem2Session({ id }).catch(() => null)
      if (st.sel !== id) return
      if (!r || !r.ok) { detail.innerHTML = `<p class="fv-muted">${esc(T('sessionGone'))}</p>`; return }
      st.data = r; paintDetail()
    }

    function chart(d) {
      const { session: s, net, analysis: a } = d
      const n = s.bins.length, W = 960
      const ms = s.bins.map(b => (b && b.fps > 0 ? 1000 / b.fps : null))
      const mx = s.bins.map(b => (b && b.frames ? b.maxMs : null))
      const top = Math.max(50, Math.min(250, Math.max(...mx.filter(v => v != null), 50)))
      const band = h => `<rect class="fv-hb" data-tone="${CAUSE_TONE[h.primary] || 'idle'}" x="${(h.startSec / Math.max(1, n - 1)) * W}" y="0" width="${Math.max(3, ((h.endSec - h.startSec + 1) / Math.max(1, n - 1)) * W)}" height="150"/>`
      const frame = `<svg class="fv-chart" viewBox="0 0 ${W} 150" role="img" aria-label="${esc(T('chFrame'))}" preserveAspectRatio="none">${a.hitches.map(band).join('')}<path class="fv-l-max" d="${pathOf(mx, W, 150, 0, top)}"/><path class="fv-l-ms" d="${pathOf(ms, W, 150, 0, top)}"/></svg>`
      let netSvg = ''
      if (net && net.rtt.length > 1) {
        const off = net.offsetSec, rtt = new Array(n).fill(undefined)
        net.rtt.forEach((v, i) => { const k = i + off; if (k >= 0 && k < n) rtt[k] = v })
        const cover = rtt.map(v => (v === undefined ? null : v))
        const vals = cover.filter(v => v != null)
        const rt = Math.max(60, Math.min(400, vals.length ? Math.max(...vals) : 60))
        const lost = rtt.map((v, i) => (v === null ? `<line class="fv-lost" x1="${(i / Math.max(1, n - 1)) * W}" x2="${(i / Math.max(1, n - 1)) * W}" y1="0" y2="60"/>` : '')).join('')
        netSvg = `<svg class="fv-chart fv-chart-s" viewBox="0 0 ${W} 60" role="img" aria-label="${esc(T('chNet'))}" preserveAspectRatio="none">${lost}<path class="fv-l-net" d="${pathOf(cover, W, 60, 0, rt)}"/></svg>`
      }
      let loadSvg = ''
      if (s.seconds > 0 && s.series && (s.series['gpu0.load'] || s.series['cpu.load'])) {
        loadSvg = `<svg class="fv-chart fv-chart-s" viewBox="0 0 ${W} 60" role="img" aria-label="${esc(T('chLoad'))}" preserveAspectRatio="none"><path class="fv-l-gpu" d="${pathOf(s.series['gpu0.load'] || [], W, 60, 0, 100)}"/><path class="fv-l-cpu" d="${pathOf(s.series['cpu.load'] || [], W, 60, 0, 100)}"/></svg>`
      }
      return `<div class="fv-chartbox"><div class="fv-cl"><span>${esc(T('chFrame'))}</span><span class="fv-leg"><i class="fv-sw fv-sw-ms"></i>${esc(T('lgAvg'))}<i class="fv-sw fv-sw-max"></i>${esc(T('lgWorst'))}</span></div>${frame}` +
        (netSvg ? `<div class="fv-cl"><span>${esc(T('chNet'))}${net.server ? ' · ' + esc(net.server.name || net.server.host) : ''}</span><span class="fv-leg">${esc(T('lgLost'))}</span></div>${netSvg}` : '') +
        (loadSvg ? `<div class="fv-cl"><span>${esc(T('chLoad'))}</span><span class="fv-leg"><i class="fv-sw fv-sw-gpu"></i>GPU<i class="fv-sw fv-sw-cpu"></i>CPU</span></div>${loadSvg}` : '') +
        `<div class="fv-axis"><span>0:00</span><span>${esc(secs(n))}</span></div></div>`
    }

    function paintDetail() {
      const d = st.data; if (!d) return
      const { session: s, analysis: a, net } = d
      const sum = s.summary || {}
      const counts = causeCounts(a.hitches)
      const cell = (k, v) => `<div><dt>${esc(T('ss_' + k))}</dt><dd>${v == null ? '<span class="fv-na">–</span>' : esc(v)}</dd></div>`
      const hit = a.hitches.slice(0, 40).map(h => `<li data-tone="${CAUSE_TONE[h.primary] || 'idle'}"><span class="fv-mono">${esc(secs(h.startSec))}</span><span class="fv-hw">${esc(h.worstMs)} ms</span><span class="fv-pill" data-tone="${CAUSE_TONE[h.primary] || 'idle'}">${esc(T('cause_' + h.primary))}</span><span class="fv-muted">${esc(h.causes.length > 1 ? h.causes.slice(1).map(c => T('cause_' + c)).join(', ') : '')}</span></li>`).join('')
      const ne = a.net.slice(0, 20).map(e => `<li data-tone="${e.type === 'spike' ? 'warn' : 'danger'}"><span class="fv-mono">${esc(secs(e.startSec + (net ? net.offsetSec : 0)))}</span><span class="fv-hw">${e.worst ? esc(e.worst) + ' ms' : esc(secs(e.endSec - e.startSec + 1))}</span><span class="fv-pill" data-tone="${e.type === 'spike' ? 'warn' : 'danger'}">${esc(T('net_' + e.type))}</span></li>`).join('')
      const causeChips = Object.entries(counts).sort((x, y) => y[1] - x[1]).map(([c, n]) => `<span class="fv-pill" data-tone="${CAUSE_TONE[c] || 'idle'}">${esc(T('cause_' + c))} · ${n}</span>`).join('')
      const pc = d.pacing || {}
      const modeRows = (d.modes || []).map(m => `<span class="fv-pill" data-tone="${m.kind === 'composed' ? 'warn' : m.kind === 'direct' ? 'ok' : 'idle'}">${esc(m.mode)} · ${esc(m.pct)}%</span>`).join('')
      const composed = (d.modes || []).filter(m => m.kind === 'composed').reduce((n, m) => n + m.pct, 0)
      const modesHtml = modeRows ? `<section class="fv-sec2"><h3 class="fv-h">${esc(T('modesT'))}</h3><div class="fv-pills">${modeRows}</div>${composed >= 10 ? `<p class="fv-banner" data-tone="warn" role="status">${esc(T('modesComposed', { pct: Math.round(composed) }))}</p>` : ''}<p class="fv-muted">${esc(T('modesNote'))}</p></section>` : ''
      const coachHtml = (d.coach || []).length ? `<section class="fv-sec2"><h3 class="fv-h">${esc(T('coachT'))}</h3><p class="fv-muted">${esc(T('coachNote'))}</p>${d.coach.map(c => `<article class="fv-find" data-sev="info"><div class="fv-find-t"><h4>${esc(T('co_' + c.id))}</h4><p>${esc(T('cw_' + c.id))}</p>${c.cmds.map(k => `<p class="fv-cmd"><code class="fv-mono">${esc(k.cmd)}</code>${k.dev ? `<span class="fv-pill" data-tone="idle">${esc(T('devTag'))}</span>` : ''}<button type="button" class="fv-sec" data-copy="${esc(k.cmd)}">${esc(T('copy'))}</button></p>`).join('')}</div></article>`).join('')}</section>` : ''
      detail.innerHTML = `<dl class="fv-stats">${cell('dur', secs(s.durationSec))}${cell('avg', sum.avgFps ? Math.round(sum.avgFps) + ' fps' : null)}${cell('low1', sum.low1Fps ? Math.round(sum.low1Fps) + ' fps' : null)}${cell('hitches', String(a.hitches.length))}${cell('spikes', pc.smallSpikes == null ? null : String(pc.smallSpikes))}${cell('steady', pc.consistencyPct == null ? null : pc.consistencyPct + '%')}</dl>` +
        chart(d) +
        `<div class="fv-cols"><section><h3 class="fv-h">${esc(T('hitches'))}</h3>${causeChips ? `<div class="fv-pills">${causeChips}</div>` : ''}` +
        (hit ? `<ul class="fv-ev">${hit}</ul>` : `<p class="fv-muted">${esc(T('noHitches'))}</p>`) +
        (!a.hasTelemetry ? `<p class="fv-muted">${esc(T('noTelemetry'))}</p>` : '') + `</section>` +
        `<section><h3 class="fv-h">${esc(T('netEvents'))}</h3>` + (net ? (ne ? `<ul class="fv-ev">${ne}</ul>` : `<p class="fv-muted">${esc(T('noNetEvents'))}</p>`) : `<p class="fv-muted">${esc(T('noNet'))}</p>`) +
        `<p class="fv-muted">${esc(T('netNote'))}</p></section></div>` + modesHtml + coachHtml
    }

    load()
    return load
  }


    const loadSessions = sessions(host, ctx)
    host.appendChild(hudBox)
    paintLimit(); paintTweaks()
    let seenScan = S.report
    return {
      refresh() { paintLimit(); paintTweaks(); if (S.report !== seenScan) { seenScan = S.report; loadSessions() } },
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
