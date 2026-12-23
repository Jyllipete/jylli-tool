'use strict'
// Home, top: how the PC is in one sentence, the score with its recorded history (the score line), "why this number", and what happened
// since the last visit. ctx comes from js/home/page.js.
;(function (root) {
  if (typeof document === 'undefined') return
  const H = root.JylliHome = root.JylliHome || {}

  H.status = function (ctx) {
    const { q, S, T, A, V, P, set, on, agoText, store } = ctx
    const { esc, ic } = V
    const si = ctx.sysInfo
    const wn = root._whatsNew && root._whatsNew[0]
    const wnKey = wn ? 'wn_dismissed_' + String(wn.version).replace(/[^\w.-]/g, '') : null
    let line = null, cursor = null

    const fmtDay = ts => new Date(ts).toLocaleDateString(ctx.locale(), { day: 'numeric', month: 'short' })

    // ── identity: the PC in one line ──
    function notesNow() {
      const w = (k, v) => tG('specWarn', k, v), notes = []
      if (si.ramGB > 0 && si.ramGB < 8) notes.push(['danger', w('ramLow', { n: si.ramGB })])
      else if (si.ramGB > 0 && si.ramGB < 16) notes.push(['warn', w('ramMid', { n: si.ramGB })])
      if (si.isWifi) notes.push(['warn', w('wifi')])
      if (si.isLaptop) notes.push(['warn', w('laptop')])
      if (si.nvme === false) notes.push(['info', w('noNvme')])
      return notes
    }
    function paintIdentity() {
      const cpu = (si.cpu || '').replace(/\((R|TM)\)/gi, '').replace(/\s+/g, ' ').trim().split('@')[0].trim().replace(/^(\d+(st|nd|rd|th) Gen )?(Intel|AMD) /i, '').replace(/ \d+-Core Processor$/i, '').replace(/ Processor$/i, '').trim()
      const gpu = (si.gpu || '').replace(/NVIDIA |AMD |GeForce |Radeon /gi, '').trim()
      const parts = [cpu, gpu, si.ramGB ? si.ramGB + ' GB' : ''].filter(Boolean)
      const notes = notesNow()
      const lastOpt = S.snap && S.snap.facts.autoOpti && S.snap.facts.autoOpti.lastAt
      set(q('#db-identity-card'), `${ic(si.isLaptop ? 'laptop' : 'desktop')}<b>${esc(si.computerName || T('myPc'))}</b>${parts.map(p => `<span>${esc(p)}</span>`).join('')}
        <span>${esc(T('uptime'))} <b id="db-identity-uptime">–</b></span>
        ${lastOpt ? `<span>${esc(T('lastOpt'))} <b>${esc(agoText(lastOpt))}</b></span>` : ''}
        ${notes.length ? `<button type="button" class="hm-link" data-act="pop" data-pop="hm-notes" data-key="notes" aria-expanded="false" aria-controls="hm-notes">${esc(T('notesChip', { n: notes.length }))}</button>` : ''}
        ${wn && !store.get(wnKey, '') ? `<button type="button" class="hm-link" id="db-changelog-feed" data-act="pop" data-pop="hm-wn-pop" data-key="wn" aria-expanded="false" aria-controls="hm-wn-pop">${esc(T('whatsNewChip', { v: wn.version }))}</button>` : ''}`)
      set(q('#hm-notes'), `<h3>${esc(T('notesTitle'))}</h3><ul>${notes.map(([t, x]) => `<li data-tone="${t === 'info' ? 'idle' : t}">${ic('circle-info')} <span>${esc(x)}</span></li>`).join('')}</ul>`)
      if (wn) set(q('#hm-wn-pop'), `<h3>${esc(T('whatsNewTitle', { v: wn.version }))}</h3><ul>${wn.items.slice(0, 6).map(i => `<li>${esc(String(i).replace(/^[A-Za-zÄÖäö]+ — /, ''))}</li>`).join('')}</ul>${V.btn('wn-close', T('dismiss'), { cls: 'j-btn-sm' })}`)
    }

    // ── headline, lead, pillars, score ──
    function countText() {
      const p = ctx.planNow()
      if (!p) return ''
      const n = p.steps.filter(s => s.block !== 'game').length + p.needs.length
      return n === 0 ? T('headNothing') : T('headCount', { n })
    }
    function basisText(idx) {
      if (idx.score == null) return T('leadNone')
      if (idx.pillars.health.source === 'quick') return T('leadQuick')
      if (idx.pillars.health.stale) return T('leadStale')
      if (idx.used.length < 3) return idx.missing.length === 1 ? T('leadPartial1', { p: T('p_' + idx.missing[0]) }) : T('leadPartial', { n: idx.used.length })
      return ''
    }

    function paint() {
      paintIdentity()
      const snap = S.snap
      const sec = q('#db-hero')
      if (!snap) return
      const idx = snap.index, f = snap.facts
      sec.dataset.tone = idx.tone
      sec.dataset.verify = S.remembered ? '1' : '0'
      sec.removeAttribute('aria-busy')
      const game = f.game && f.game.running
      q('#hm-headline').textContent = game ? T('headGame', { name: f.game.name || T('aGame') }) : T(idx.verdictKey)
      q('#hm-lead').textContent = game ? T('headGameLead') : [countText(), basisText(idx)].filter(Boolean).join(' ')
      q('#hm-age').textContent = S.remembered ? T('verifying') : f.diag && f.diag.takenAt ? T('fromCheckup', { ago: agoText(f.diag.takenAt) }) : ''
      set(q('#hm-pillars'), V.PILLARS.map(k => V.pillarButton(T, k, idx, S.whyOpen)).join(''))
      q('#hm-score').textContent = idx.score == null ? '–' : String(idx.score)
      const tr = snap.trend
      set(q('#hm-trend'), tr ? `${tr.delta ? ic(tr.delta > 0 ? 'arrow-up' : 'arrow-down') : ic('minus')} ${esc(T(tr.delta > 0 ? 'trendUp' : tr.delta < 0 ? 'trendDown' : 'trendFlat', { n: Math.abs(tr.delta), d: tr.days }))}` : '')
      q('#hm-trend').dataset.tone = tr && tr.delta > 0 ? 'ok' : tr && tr.delta < 0 ? 'warn' : 'idle'
      line = P.scoreLine(snap.history, snap.changedDays, Date.now(), 300, 64)
      set(q('#hm-line'), V.scoreSvg(T, line))
      const host = q('#hm-line')
      host.tabIndex = line ? 0 : -1
      host.setAttribute('aria-label', line ? T('lineAria', { n: line.points.length, from: fmtDay(line.points[0].ts), lo: line.points[0].score, hi: line.points[line.points.length - 1].score }) : T('lineEmpty'))
      cursor = null
      readout(null)
      if (S.whyOpen) paintWhy()
    }

    // ── the score line: hover or arrow keys read one recorded day ──
    function readout(i) {
      const out = q('#hm-readout')
      const svg = q('#hm-line svg')
      if (!line) { out.textContent = ''; return }
      const cur = svg && svg.querySelector('.hm-line-cursor')
      if (i == null) {
        out.textContent = T('lineSince', { date: fmtDay(line.points[0].ts) })
        if (cur) { const last = line.points[line.points.length - 1]; cur.setAttribute('x1', last.x); cur.setAttribute('x2', last.x); svg.removeAttribute('data-hover') }
        return
      }
      const p = line.points[i]
      out.textContent = `${fmtDay(p.ts)} · ${p.score}${p.changes ? ' · ' + T('rwChange', { n: p.changes }) : ''}`
      if (cur) { cur.setAttribute('x1', p.x); cur.setAttribute('x2', p.x); svg.dataset.hover = '1' }
    }
    const nearest = x => line.points.reduce((best, p, i) => (Math.abs(p.x - x) < Math.abs(line.points[best].x - x) ? i : best), 0)
    const host = q('#hm-line')
    on(host, 'pointermove', e => { if (!line) return; const r = host.getBoundingClientRect(); cursor = nearest(((e.clientX - r.left) / Math.max(1, r.width)) * 300); readout(cursor) })
    on(host, 'pointerleave', () => { cursor = null; readout(null) })
    on(host, 'blur', () => { cursor = null; readout(null) })
    on(host, 'keydown', e => {
      if (!line || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
      e.preventDefault()
      const n = line.points.length
      cursor = cursor == null ? n - 1 : Math.max(0, Math.min(n - 1, cursor + (e.key === 'ArrowRight' ? 1 : -1)))
      readout(cursor)
    })

    // ── Why this number (the Vitals grades live in its Health column: they are what Health is made of) ──
    function paintWhy() {
      const snap = S.snap
      if (!snap) return
      const f = snap.facts, idx = snap.index
      const yes = v => (v == null ? T('notMeasured') : T(v ? 'yes' : 'no'))
      const rows = {
        health: {
          items: [
            { label: T('wyVitals'), value: f.diag ? f.diag.score + ' · ' + agoText(f.diag.takenAt) : T('notMeasured'), state: f.diag ? 'ok' : 'idle' },
            { label: T('wyQuick'), value: f.legacy ? String(f.legacy.score) : T('notMeasured'), state: f.legacy ? 'ok' : 'idle' },
            { label: T('wyFindings'), value: f.diag ? String((f.diag.stats && f.diag.stats.findings) || 0) : '–', state: f.diag && f.diag.stats && f.diag.stats.urgent ? 'warn' : 'ok' },
          ],
          extra: f.diag ? V.gradesMini(T, f.diag.grades, T('gradesFrom', { ago: agoText(f.diag.takenAt) })) : '',
          action: { act: 'why-checkup', label: T(f.diag ? 'btn_checkupAgain' : 'btn_checkup') },
        },
        tuned: {
          items: f.tuned ? [
            { label: T('wyApplied'), value: String(f.tuned.applied), state: 'ok' },
            { label: T('wyOpen'), value: String(f.tuned.open), state: f.tuned.open ? 'warn' : 'ok' },
            { label: T('wyDrifted'), value: f.drift ? String(f.drift.count) : f.driftCheckedAt ? String(f.tuned.drifted) : T('wyNotChecked'), state: f.drift && f.drift.count ? 'warn' : 'idle' },
          ] : [{ label: T('wyProfile'), value: T('pdWaitProfile'), state: 'idle' }],
          action: { act: 'why-drift', label: T('btn_checkDrift') },
        },
        protected: {
          items: [
            { label: T('wyRestore'), value: f.restore ? T('rp_' + f.restore.level) + (f.restore.at ? ' · ' + agoText(f.restore.at) : '') : T('notMeasured'), state: f.restore ? (f.restore.level === 'fresh' ? 'ok' : 'warn') : 'idle' },
            { label: T('wyAdmin'), value: yes(f.isAdmin), state: f.isAdmin ? 'ok' : f.isAdmin === false ? 'warn' : 'idle' },
          ],
          action: { act: 'why-rp', label: T('btn_restore') },
        },
      }
      const tr = snap.trend
      set(q('#hm-why'), V.whyDrawer(T, idx, rows, tr ? T('whyTrend', { n: Math.abs(tr.delta), d: tr.days, dir: T(tr.delta >= 0 ? 'up' : 'down') }) : ''))
    }
    function toggleWhy(open, focus) {
      S.whyOpen = open
      const why = q('#hm-why')
      why.hidden = !open
      ctx.el.querySelectorAll('.hm-pillar').forEach(b => b.setAttribute('aria-expanded', String(open)))
      if (open) {
        paintWhy()
        why.scrollIntoView({ block: 'nearest', behavior: ctx.reduced() ? 'auto' : 'smooth' })
        if (focus) { const t = q('#hm-why-' + focus); if (t) t.dataset.focus = '1' }
      }
    }

    // ── since your last visit ──
    function sinceVars(it) {
      const v = { ...it.vars }
      if (v.min != null) { const d = P.duration(v.min); v.time = d.h ? T('durHm', { h: d.h, m: d.m }) : T('durM', { m: d.m }) }
      return v
    }
    function paintSince() {
      const items = (S.visit && S.visit.items) || []
      q('#hm-since').hidden = !items.length
      if (!items.length) return
      set(q('#hm-since-h'), `<h3>${esc(T('sinceTitle'))}</h3><span>${esc(agoText(S.visit.since))}</span>`)
      set(q('#hm-since-l'), items.map(it => `<li data-since="${it.id}">${ic(V.SINCE_ICON[it.id] || 'clock')}<span>${esc(T('sn_' + it.id, sinceVars(it)))}</span>
        ${it.to ? V.btn('goto', T('view'), { cls: 'j-btn-ghost j-btn-sm', data: { to: it.to }, key: 's-' + it.id }) : ''}</li>`).join(''))
    }

    const acts = {
      why: b => toggleWhy(!S.whyOpen, b.dataset.pillar),
      'why-close': () => toggleWhy(false),
      'why-checkup': () => showPage('preflight', 'diagnostics'),
      'why-rp': async () => { await quickCreateRP(); ctx.refresh() },
      'why-drift': async b => { b.disabled = true; b.textContent = T('checking'); try { await A().home2Drift() } catch {} await ctx.refresh(); if (!ctx.disposed()) { b.disabled = false; paintWhy() } },
      pop: b => { const p = q('#' + b.dataset.pop); if (!p) return; const open = p.hidden; closePops(); p.hidden = !open; b.setAttribute('aria-expanded', String(open)) },
      'wn-close': () => { store.set(wnKey, '1'); closePops(); paintIdentity() },
      goto: b => showPage({ replay: 'replay', history: 'changelog', restore: 'restore-points' }[b.dataset.to] || 'dashboard'),
    }
    function closePops() {
      for (const id of ['#hm-notes', '#hm-wn-pop']) { const p = q(id); if (p) p.hidden = true }
      ctx.el.querySelectorAll('[data-act="pop"]').forEach(b => b.setAttribute('aria-expanded', 'false'))
    }
    async function loadVisit() {
      try { const r = await A().home2Visit(); if (ctx.disposed()) return; if (r && r.ok) { S.visit = r; paintSince() } } catch { /* the section stays hidden */ }
    }

    return { paint, paintSince, paintIdentity, loadVisit, acts, closePops, escape: () => { if (S.whyOpen) toggleWhy(false); closePops() } }
  }
})(typeof window !== 'undefined' ? window : globalThis)
