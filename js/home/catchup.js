'use strict'
// Home "Catch up": the list of what Jylli can do right now (lib/home/queue.js), the run while it happens, its receipt, and below it the
// moves that need the user's own choice. Nothing is applied before the list has been shown. The run itself happens in main (lib/home/run.js).
;(function (root) {
  if (typeof document === 'undefined') return
  const H = root.JylliHome = root.JylliHome || {}
  const DAY = 86400000

  H.catchup = function (ctx) {
    const { q, S, T, A, V, P, set, agoText, store } = ctx
    const { esc, ic } = V
    const C = { unticked: new Set(), run: null, receipt: null, choosing: null, showHidden: false, undone: new Set(), starting: false }

    const nameOf = id => (root._tweakMeta && root._tweakMeta[id] && root._tweakMeta[id].name) || id
    const sizeText = bytes => { const b = P.bytes(bytes); return b ? b.n + ' ' + b.u : '' }

    function stepWords(s) {
      if (s.id === 'restore') return { title: T('cu_restore'), why: T(s.vars.level === 'never' ? 'cu_restoreNever' : 'cu_restoreStale') }
      if (s.id === 'checkup') return { title: T('cu_checkup'), why: s.vars.days ? T('cu_checkupOld', { n: s.vars.days }) : T('cu_checkupNew') }
      if (s.id === 'drift') return { title: T('cu_drift', { n: s.vars.n }), why: T('cu_driftWhy') }
      const when = s.vars.scanTs ? agoText(s.vars.scanTs) : ''
      return { title: T('cu_cleanup', { size: sizeText(s.vars.bytes) }), why: T('cu_cleanupWhy', { ago: when }) }
    }

    function reasonText(code) {
      const known = { not_admin: 1, protection_off: 1, 'no-restore-point': 1, game: 1, 'not-applied': 1, busy: 1 }
      return T('rsn_' + (known[code] ? String(code).replace(/-/g, '_') : 'other'))
    }

    /** One line per step of a run: what is happening, or what really happened. */
    function runWords(r) {
      const d = r.detail || {}
      const title = T('cu_name_' + r.id)
      let text = T('rs_' + r.status)
      if (r.status === 'running' && r.progress) text = r.progress.total ? T('rs_progress', { done: r.progress.done, total: r.progress.total }) : text
      else if (r.status === 'ok' || r.status === 'partial' || (r.status === 'stopped' && d.bytes != null)) {
        if (r.id === 'restore') text = T('rr_restore')
        else if (r.id === 'checkup') text = d.serious ? T('rr_checkupSerious', { score: d.score, n: d.serious }) : T('rr_checkup', { score: d.score })
        else if (r.id === 'drift') text = !d.of ? T('rr_driftNone') : d.n === d.of ? T('rr_drift', { n: d.n }) : T('rr_driftPartial', { n: d.n, of: d.of })
        else text = [T('rr_cleanup', { size: sizeText(d.bytes) }), d.skipped ? T('rr_cleanupLeft', { n: d.skipped }) : '', d.errors ? T('rr_cleanupErrors', { n: d.errors }) : ''].filter(Boolean).join(' ')
        if (d.reboot) text += ' ' + T('rr_reboot')
      } else if (r.status === 'failed' || r.status === 'skipped') text = T('rs_' + r.status) + ': ' + reasonText(r.reason)
      const pr = r.status === 'running' && r.progress && r.progress.total ? Math.round((r.progress.done / r.progress.total) * 100) : null
      const undo = r.undo && !C.run && !C.undone.has(r.undo.batchId) ? V.btn('undo-step', T('undo'), { cls: 'j-btn-sm', icon: 'rotate-left', data: { batch: r.undo.batchId }, key: 'u-' + r.id }) : ''
      if (r.undo && C.undone.has(r.undo.batchId)) text += ' ' + T('rr_undone')
      return { id: r.id, status: r.status, title, text, pct: pr, action: undo }
    }

    function receiptNow() {
      const r = C.receipt
      if (!r || store.get('hm_receipt', '') === r.id) return null
      return Date.now() - (r.endedAt || r.startedAt) < DAY ? r : null
    }

    function hiddenNow() {
      const f = S.snap && S.snap.facts
      if (!f) return []
      const snooze = (ctx.settings().homeSnooze) || {}, now = Date.now()
      const ids = new Set(Object.keys(snooze).filter(id => snooze[id] > now))
      return ids.size ? JylliHomeMoves.rank({ ...f, now }).all.filter(m => ids.has(m.id)) : []
    }

    function head(title, sub, action) {
      return `<div><h3 id="hm-catch-t">${esc(title)}</h3>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${action || ''}`
    }

    /** The reviewable steps and the button that runs exactly the ticked ones among them. -> { rows, action } */
    function reviewList(plan, steps) {
      const chosen = steps.filter(s => !s.block && !C.unticked.has(s.id))
      C.listed = steps.map(s => s.id)
      const admin = steps.some(s => s.block === 'admin') && !plan.needs.some(m => m.id === 'admin')
      return {
        action: `<div class="hm-cu-f">${admin ? V.btn('admin', T('btn_admin'), { icon: 'lock', key: 'cu-admin' }) : ''}
          ${V.btn('cu-run', chosen.length ? T('cuRun', { n: chosen.length }) : T('cuRunNone'), { cls: 'j-btn-primary', icon: 'play', key: 'cu-run', disabled: !chosen.length || S.remembered || C.starting })}</div>`,
        rows: `<ul class="hm-rows">${steps.map(s => V.stepRow(T, { ...s, ...stepWords(s), checked: !C.unticked.has(s.id), names: s.ids ? s.ids.map(nameOf) : null })).join('')}</ul>`,
      }
    }

    function paint() {
      const host = q('#hm-catch-b'), hd = q('#hm-catch-h'), needs = q('#hm-needs')
      const snap = S.snap
      if (!snap && !C.run) return
      q('#hm-catch').removeAttribute('aria-busy')
      const plan = ctx.planNow() || { steps: [], needs: [], blocked: null }
      const receipt = receiptNow()

      if (C.run) {
        set(hd, head(T('cuRunning'), T('cuRunningSub'), V.btn('cu-stop', T('cuStop'), { icon: 'stop', key: 'cu-stop' })))
        set(host, `<ul class="hm-rows">${C.run.steps.map(r => V.runRow(T, runWords(r))).join('')}</ul>`)
      } else if (receipt) {
        const state = receipt.state === 'done' ? (receipt.steps.every(s => s.status === 'ok') ? 'cuDone' : 'cuDoneParts') : receipt.state === 'stopped' ? 'cuStopped' : 'cuInterrupted'
        set(hd, head(T(state), agoText(receipt.endedAt || receipt.startedAt), V.btn('cu-dismiss', T('cuClose'), { cls: 'j-btn-ghost j-btn-sm', key: 'cu-dismiss' })))
        // something that came up after that run is offered under the receipt, not hidden behind it
        const fresh = plan.blocked ? [] : plan.steps.filter(x => !receipt.steps.some(r => r.id === x.id))
        const more = fresh.length ? reviewList(plan, fresh) : null
        set(host, `<ul class="hm-rows">${receipt.steps.map(r => V.runRow(T, runWords(r))).join('')}</ul>${more ? `<div class="hm-cu-more">${more.rows}${more.action}</div>` : ''}`)
      } else if (plan.blocked === 'game') {
        set(hd, head(T('cuTitle'), '', ''))
        set(host, V.empty('gamepad', T('cuPausedT'), T('cuPausedB', { name: snap.facts.game.name || T('aGame') })) + `<div class="hm-cu-f">${V.btn('watch', T('m_gameLiveTitle'), { icon: 'chart-line', key: 'watch' })}</div>`)
      } else if (plan.steps.length) {
        const list = reviewList(plan, plan.steps)
        set(hd, head(T('cuTitle'), T('cuSub'), list.action))
        set(host, list.rows)
      } else if (!plan.needs.length) {
        const at = snap.facts.diag && snap.facts.diag.takenAt
        set(hd, head(T('cuTitle'), '', ''))
        set(host, `<div class="hm-clear">${ic('circle-check')}<div><b>${esc(T('clearTitle'))}</b><p>${esc(at ? T('clearChecked', { ago: agoText(at) }) : T('clearWhy'))}</p></div>
          ${V.btn('checkup', T('btn_checkup'), { cls: 'j-btn-sm', icon: 'stethoscope', key: 'checkup' })}${V.btn('optimize', T('btn_autoOpti'), { cls: 'j-btn-sm', icon: 'rocket', key: 'optimize' })}</div>`)
      } else {
        set(hd, head(T('cuTitle'), T('cuNothing'), ''))
        set(host, '')
      }

      // while a game runs nothing is offered; during a run the list above is the only thing to look at
      const quiet = !!C.run || plan.blocked === 'game'
      const hidden = quiet ? [] : hiddenNow()
      const needRows = quiet ? [] : plan.needs.map(m => {
        const c = ctx.copyOf(m)
        return V.needRow(T, { id: m.id, title: c.title, why: c.why, label: T('btn_' + m.action.type), icon: m.action.type, blocking: m.blocking, choosing: C.choosing === m.id })
      })
      set(needs, needRows.length || hidden.length
        ? `${needRows.length ? `<h4>${esc(T('needsTitle'))}</h4><ul class="hm-rows">${needRows.join('')}</ul>` : ''}
          ${hidden.length ? `${V.btn('show-hidden', T('hiddenCount', { n: hidden.length }), { cls: 'j-btn-ghost j-btn-sm', key: 'hidden' })}${C.showHidden ? `<ul class="hm-rows">${hidden.map(m => `<li class="hm-row hm-need"><span class="hm-row-i">${ic('clock')}</span><div class="hm-row-t"><b>${esc(ctx.copyOf(m).title)}</b></div><div class="hm-row-a">${V.btn('unhide', T('showAgain'), { cls: 'j-btn-sm', data: { move: m.id }, key: 'un-' + m.id })}</div></li>`).join('')}</ul>` : ''}` : ''}`
        : '')
    }

    let lastSaid = ''
    function say(text) { if (text !== lastSaid) { lastSaid = text; q('#hm-live').textContent = text } }
    function announce() {
      if (!C.run) return
      const i = C.run.steps.findIndex(s => s.status === 'running')
      if (i >= 0) say(T('cuStepOf', { i: i + 1, n: C.run.steps.length, name: T('cu_name_' + C.run.steps[i].id) }))
    }

    function onProgress(run) {
      if (ctx.disposed() || !run) return
      if (run.state === 'running' && C.receipt && C.receipt.id === run.id) return   // a late message about a run that has ended
      if (run.state === 'running') { C.run = run; announce() } else { C.run = null; C.receipt = run; say(T(run.state === 'done' ? 'cuDone' : 'cuStopped')) }
      paint()
    }

    async function start() {
      const plan = ctx.planNow()
      if (!plan || C.run || C.starting) return
      const ids = plan.steps.filter(s => !s.block && !C.unticked.has(s.id) && (C.listed || []).includes(s.id)).map(s => s.id)
      if (!ids.length) return
      C.starting = true
      C.run = { state: 'running', steps: ids.map(id => ({ id, status: 'waiting' })) }
      C.receipt = null
      paint()
      let r = null
      try { r = await A().home2Run({ ids }) } catch { r = null }
      C.starting = false
      if (ctx.disposed()) return
      C.run = null
      if (r && r.ok) { C.receipt = r.run; C.unticked.clear(); say(T(r.run.state === 'done' ? 'cuDone' : 'cuStopped')) }
      else root.toast(T('cuTitle'), T('err_' + ((r && r.error) === 'game-running' ? 'game' : (r && r.error) === 'busy' ? 'busy' : (r && r.error) === 'nothing-to-run' ? 'nothing' : 'run')), 'warn')
      paint()
      await ctx.refresh()
      if (!ctx.disposed()) ctx.changed()
    }

    async function undoStep(batchId) {
      const ok = await ctx.confirm({ title: T('undoTitle'), body: T('undoRunBody'), okText: T('undo'), okStyle: 'warning', icon: 'rotate-left' })
      if (!ok) return
      let r = null
      try { r = await A().journalUndo({ target: { batchId } }) } catch { r = null }
      if (!r || !r.ok) { root.toast(T('undo'), T(r && r.conflict ? 'undoConflict' : 'undoFailed'), 'err'); return }
      C.undone.add(batchId)
      paint()
      try { await A().home2Drift() } catch {}
      await ctx.refresh()
      if (!ctx.disposed()) ctx.changed()
    }

    /** A move the user chose to do: the same flows as everywhere else in the app. */
    async function runMove(id) {
      const m = (ctx.movesNow() || { all: [] }).all.find(x => x.id === id)
      if (!m) return
      const a = m.action
      if (a.type === 'autoOpti') { if (a.useCase) ctx.settings().aom_use_case = a.useCase; runAutoOpti(); return }
      if (a.type === 'tab') { showPage(a.page, a.tab); return }
      if (a.type === 'admin') { A().relaunchAdmin(); return }
      if (a.type === 'restore') await quickCreateRP()
      else if (a.type === 'batch') {
        const ok = await ctx.confirm({ title: ctx.copyOf(m).title, body: tG('concierge', 'confirmBatch', { n: a.ids.length }), okText: T('btn_batch'), okStyle: 'primary', icon: 'circle-check' })
        if (!ok) return
        await applyTweakBatch(a.ids, 'apply')
        if (m.kind === 'concierge') conciergeMark(m.id, 'done')
      }
      await ctx.refresh()
      if (!ctx.disposed()) ctx.changed()
    }

    const focusKey = k => { const el = document.querySelector('#hm-needs [data-key="' + k + '"]'); if (el) el.focus() }

    function snooze(id, days) {
      const settings = ctx.settings()
      settings.homeSnooze = settings.homeSnooze || {}
      if (days) settings.homeSnooze[id] = Date.now() + days * DAY
      else delete settings.homeSnooze[id]
      for (const k of Object.keys(settings.homeSnooze)) if (settings.homeSnooze[k] < Date.now()) delete settings.homeSnooze[k]
      A().saveSettings(settings)
      C.choosing = null
      paint()
      focusKey(days ? 'hidden' : 'la-' + id)   // the pressed button is gone: keep the keyboard where it was
      ctx.repaintStatus()
    }

    const acts = {
      tick: b => { if (b.checked) C.unticked.delete(b.dataset.step); else C.unticked.add(b.dataset.step); paint() },
      'cu-run': start,
      'cu-stop': b => { b.disabled = true; A().home2Stop() },
      'cu-dismiss': () => { if (C.receipt) store.set('hm_receipt', C.receipt.id); paint() },
      'undo-step': b => undoStep(b.dataset.batch),
      'run-move': b => runMove(b.dataset.move),
      'later-ask': b => { C.choosing = b.dataset.move; paint(); focusKey('l3-' + b.dataset.move) },
      'later-cancel': () => { const id = C.choosing; C.choosing = null; paint(); focusKey('la-' + id) },
      later: b => snooze(b.dataset.move, Number(b.dataset.days)),
      unhide: b => snooze(b.dataset.move, 0),
      'show-hidden': () => { C.showHidden = !C.showHidden; paint() },
      checkup: () => showPage('preflight', 'diagnostics'),
      watch: () => showPage('pulse', 'pulse'),
      optimize: () => runAutoOpti(),
      admin: () => A().relaunchAdmin(),
    }

    async function load() {
      try {
        const r = await A().home2RunStatus()
        if (ctx.disposed() || !r || !r.ok) return
        if (r.current) C.run = r.current
        else if (r.last) C.receipt = r.last
        paint()
      } catch { /* the list still works */ }
    }

    return { paint, acts, load, onProgress }
  }
})(typeof window !== 'undefined' ? window : globalThis)
