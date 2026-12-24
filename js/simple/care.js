'use strict'
// Simple mode "Fix a problem" pages: something is stuck (Processes), my devices, the computer's own settings (BIOS, explain only) and
// go back in time (safety copies and the change journal). Protected programs are not listed, so they cannot be closed from here.
;(function (root) {
  if (typeof document === 'undefined') return
  const { T, plain, esc, btn, card, call, ask, list, working, loading, failed, screen, said, failedToast } = root.JylliSimpleKit
  const rows = items => `<ul class="sm-rows">${items.join('')}</ul>`
  const row = (title, sub, action) => `<li><div><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>${action || ''}</li>`
  const when = ts => new Date(ts).toLocaleString(root.currentLang === 'fi' ? 'fi-FI' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })

  // ── Something is stuck ──
  const appName = r => (r.appId && r.appId && root.JylliAppsPure ? root.JylliAppsPure.nameOf(r.appId) : r.name.replace(/\.exe$/i, ''))
  const busiest = procs => root.JylliProcModel.group(procs).filter(r => !r.prot).sort((a, b) => (b.cpu || 0) - (a.cpu || 0) || b.ram - a.ram).slice(0, 8)
  root.JylliSimple.register('sm-stuck', c => screen(c, 'sm-stuck', {
    html(S) {
      if (S.failed) return failed(T('v_stuck'))
      if (!S.list) return loading(T('looking'))
      const items = S.list.map(r => row(appName(r), T('uses', { cpu: Math.round(r.cpu || 0), ram: Math.round(r.ram) }), btn('end', T('closeApp'), { id: r.id })))
      return working(S) + card(T('stuckT'), T('stuckB'), btn('reload', T('checkAgain'), { icon: 'rotate-right' }), { icon: 'list-check', cls: 'sm-hero', extra: rows(items) })
    },
    async load({ S, paint }) {
      S.failed = false; S.list = null; paint()
      let r = await call(() => root.api.proc2Scan({ force: true }))
      // processor use is measured between two looks, so the first one has none yet
      if (r && r.ok && !r.procs.some(p => p.cpu)) { await new Promise(done => setTimeout(done, 2000)); r = await call(() => root.api.proc2Scan({ force: true })) }
      if (S.dead) return
      S.list = r && r.ok ? busiest(r.procs) : null
      S.failed = !S.list
      paint()
    },
    acts: {
      async end(ctx) {
        const r = ctx.S.list.find(x => x.id === ctx.id)
        if (!r || !(await ask({ title: T('closeAsk', { name: appName(r) }), body: esc(T('closeWarn')), okText: T('closeApp'), okStyle: 'danger', icon: 'circle-xmark' }))) return
        ctx.work(T('working'), async () => {
          const k = await call(() => root.api.proc2Kill(r.targets))
          k && k.ok ? said(true, T('closedB')) : failedToast()
          const again = await call(() => root.api.proc2Scan({ force: true }))
          if (again && again.ok) ctx.S.list = busiest(again.procs)
        })
      },
    },
  }))

  // ── My devices ──
  const deviceName = d => d.title || d.name || T('unknownDevice')
  root.JylliSimple.register('sm-devices', c => screen(c, 'sm-devices', {
    html(S) {
      if (S.failed) return failed(T('v_devices'))
      if (!S.snap) return loading(T('looking'))
      const all = S.snap.devices || [], bad = all.filter(d => d.problem && !d.problem.off)
      const top = bad.length
        ? card(T('devBadT', { n: bad.length }), T('devBadB'), '', { icon: 'triangle-exclamation', cls: 'sm-hero', extra: list(bad.map(deviceName)) })
        : card(T('devOkT'), T('devOkB'), '', { icon: 'circle-check', cls: 'sm-hero sm-ok' })
      return top + card(T('devAllT'), '', '', { icon: 'computer-mouse', extra: rows(all.map(d => row(deviceName(d), d.category ? root.tG('devices2', 'cat_' + d.category) : ''))) })
    },
    async load({ S, paint }) {
      const r = await call(() => root.api.devices2Scan({}))
      if (S.dead) return
      S.snap = r && r.ok ? r.snap : null
      S.failed = !S.snap
      paint()
    },
    acts: {},
  }))

  // ── The computer's own settings: says what is worth changing, and leaves the visit to Advanced ──
  root.JylliSimple.register('sm-bios', c => screen(c, 'sm-bios', {
    html(S) {
      if (S.failed) return failed(T('v_bios'))
      if (!S.rows) return loading(T('looking'))
      const todo = S.rows.filter(r => r.state === 'do' || r.state === 'check')
      if (!todo.length) return card(T('biosOkT'), T('biosOkB'), '', { icon: 'circle-check', cls: 'sm-hero sm-ok' })
      return card(T('biosT', { n: todo.length }), T('biosB'), btn('visit', T('biosGo'), { icon: 'server' }), { icon: 'server', cls: 'sm-hero' })
        + todo.map(r => card(root.tG('bios', 'n_' + r.id, r.vars || {}), root.tG('bios', 'w_' + r.id, r.vars || {}), '', { icon: 'microchip' })).join('')
    },
    async load({ S, paint }) {
      const r = await call(() => root.api.bios2View({}))
      if (S.dead) return
      S.rows = r && r.ok ? r.rows : null
      S.failed = !S.rows
      paint()
    },
    acts: { visit: () => root.askAdvanced('bios-tuner') },
  }))

  // ── Go back in time ──
  // A Windows switch is named by what it is for, as on the Windows page.
  function plainName(e) {
    const id = e.tweakId || e.control   // a change that is no single switch carries only its control
    if (!id) return null
    const goal = ((root.JylliWindowsGoals || {}).GOALS || []).find(g => g.members.flat().includes(id))
    return goal ? T('c_' + goal.id) : plain('n_' + id)
  }
  function changes(entries) {
    const H = root.JylliHistoryPure, helpers = H.pageHelpers(root)
    const out = []
    for (const session of H.group(entries)) for (const batch of session.batches) {
      const open = batch.entries.filter(e => H.canUndo(e))
      if (!open.length) continue
      out.push({ id: batch.batchId || open[0].id, target: batch.batchId ? { batchId: batch.batchId } : { entryId: open[0].id }, ts: batch.ts, names: [...new Set(open.map(e => plainName(e) || H.nameOf(e, helpers)))] })
    }
    return out.sort((a, b) => b.ts - a.ts).slice(0, 15)
  }
  const summary = names => (names.length > 2 ? T('andMore', { a: names[0], b: names[1], n: names.length - 2 }) : names.join(', '))
  root.JylliSimple.register('sm-back', c => screen(c, 'sm-back', {
    html(S) {
      if (S.failed) return failed(T('v_back'))
      if (!S.changes) return loading(T('looking'))
      const done = S.changes.length
        ? card(T('changedT'), T('changedB'), '', { icon: 'rotate-left', cls: 'sm-hero', extra: rows(S.changes.map(ch => row(summary(ch.names), when(ch.ts), btn('undo', T('undo'), { id: ch.id })))) })
        : card(T('changedNoneT'), T('changedNoneB'), '', { icon: 'circle-check', cls: 'sm-hero sm-ok' })
      const copies = card(T('copiesT'), T('copiesB'), btn('copy', T('copyGo'), { icon: 'shield-halved' }), {
        icon: 'shield-halved', extra: rows(S.points.slice(0, 5).map(p => row(p.at ? when(p.at) : T('copyUndated'), T(p.group === 'jylli' ? 'copyByJylli' : 'copyByWindows'), btn('restore', T('restoreGo'), { id: String(p.seq) })))),
      })
      return working(S) + done + copies
    },
    async load({ S, paint }) {
      S.failed = false
      const [j, r] = await Promise.all([call(() => root.api.journalList({ limit: 500 })), call(() => root.api.restore2Scan())])
      if (S.dead) return
      S.changes = Array.isArray(j) ? changes(j) : null
      S.points = ((r && r.points) || []).slice().sort((a, b) => (b.at || 0) - (a.at || 0))
      S.failed = !S.changes
      paint()
    },
    acts: {
      async undo(ctx) {
        const ch = ctx.S.changes.find(x => x.id === ctx.id)
        if (!ch || !(await ask({ title: T('undo'), body: esc(T('undoOneAsk', { what: summary(ch.names) })), okText: T('undo'), okStyle: 'warning', icon: 'rotate-left' }))) return
        ctx.work(T('working'), async () => {
          const r = await call(() => root.api.journalUndo({ target: ch.target }))
          r && r.ok ? said(true, T('undoneT')) : failedToast(T('undoFailB'))
          const j = await call(() => root.api.journalList({ limit: 500 }))
          if (Array.isArray(j)) ctx.S.changes = changes(j)
        })
      },
      copy: ctx => ctx.work(T('safeWorking'), async () => {
        const r = await call(() => root.api.restore2Create({ label: '' }))
        r && r.ok ? said(true, T('copyDoneB')) : failedToast(T('boostNoSafety'))
        if (r && r.snapshot && r.snapshot.points) ctx.S.points = r.snapshot.points.slice().sort((a, b) => (b.at || 0) - (a.at || 0))
      }),
      async restore(ctx) {
        const p = ctx.S.points.find(x => String(x.seq) === ctx.id)
        if (!p) return
        const v = await call(() => root.api.restore2Preview({ seq: p.seq }))
        if (!v || !v.ok) return failedToast()
        if (!v.ready.admin) return failedToast(T('adminB'))
        const body = esc(T('restoreWarn', { when: p.at ? when(p.at) : p.desc, n: v.changeCount, programs: v.programsLaterCount }))
        if (!(await ask({ title: T('restoreGo'), body, okText: T('restoreNow'), okStyle: 'danger', icon: 'rotate-left' }))) return
        ctx.work(T('restoring'), async () => { const r = await call(() => root.api.restore2Restore({ seq: p.seq })); if (!r || !r.ok) failedToast() })
      },
    },
  }))
})(typeof window !== 'undefined' ? window : globalThis)
