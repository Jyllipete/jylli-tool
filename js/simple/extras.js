'use strict'
// Simple mode clean-up pages: remove extras (the Debloater's own safe list, nothing more) and clean by itself (the Cleanup autopilot).
;(function (root) {
  if (typeof document === 'undefined') return
  const { T, esc, btn, card, call, ask, askList, choice, working, loading, failed, screen, said, failedToast, premium } = root.JylliSimpleKit
  const GROUPS = [['ads', ['ads', 'features']], ['unused', ['apps']], ['quiet', ['services', 'tasks']]]
  const nameOf = id => root.tG('debloat2', 'n_' + id)

  /** What the Debloater would tick by itself on this PC, with the choices saved in Advanced respected. */
  function ticked(data) {
    const C = root.JylliDebloatClassify, m = data.model, p = data.prefs || {}
    const verdicts = C.classify(m.items, m.facts, p.intents || C.autoIntents(m.facts), { shield: p.shield !== false, now: m.ts, unlocked: new Set() })
    const safe = C.defaultSelection(verdicts)
    return m.items.filter(i => safe.has(i.id))
  }

  // Apps are named, so a person can see that none of them is theirs; settings and services are only counted.
  function lines(items) {
    const of = layers => items.filter(i => layers.includes(i.layer))
    const ads = of(['ads', 'features']).length, quiet = of(['services', 'tasks']).length
    return of(['apps']).map(i => nameOf(i.id)).concat(ads ? [T('extraAdsLine', { n: ads })] : [], quiet ? [T('extraQuietLine', { n: quiet })] : [])
  }
  async function remove(ctx, items, title) {
    const ids = items.map(i => i.id)
    if (!ids.length || !(await askList(title, T('extrasAsk'), lines(items), T('removeGo'), 'eraser'))) return
    ctx.work(T('working'), async () => {
      const out = await call(() => root.api.debloat2Run({ ids, deprovision: (ctx.S.data.prefs || {}).deprovision !== false, restorePoint: 'auto' }))
      if (!out || !out.ok) return failedToast(T(out && out.aborted ? 'boostNoSafety' : 'failedB'))
      const bad = out.receipt.rows.filter(r => !r.ok).length
      said(!bad)
      await read(ctx)
    })
  }
  async function read({ S }) {
    const r = await call(() => root.api.debloat2Scan())
    if (r && r.ok) S.data = r
    S.failed = !S.data
  }

  root.JylliSimple.register('sm-extras', c => screen(c, 'sm-extras', {
    html(S) {
      if (S.failed) return failed(T('v_extras'))
      if (!S.data) return loading(T('extrasLooking'))
      const list = ticked(S.data)
      const main = list.length
        ? card(T('extrasT', { n: list.length }), T('extrasB'), btn('all', T('extrasGo'), { primary: true, big: true, icon: 'eraser' }), { icon: 'eraser', cls: 'sm-hero' })
        : card(T('extrasDoneT'), T('extrasDoneB'), '', { icon: 'circle-check', cls: 'sm-hero sm-ok' })
      const parts = GROUPS.map(([id, layers]) => {
        const n = list.filter(i => layers.includes(i.layer)).length
        return n ? card(T('x_' + id), T('x_' + id + 'B', { n }), btn('part', T('removeGo'), { id }), { icon: 'eraser' }) : ''
      }).join('')
      return working(S) + main + parts
    },
    load: async ctx => { ctx.S.failed = false; await read(ctx); if (!ctx.S.dead) ctx.paint() },
    acts: {
      all: ctx => remove(ctx, ticked(ctx.S.data), T('extrasGo')),
      part: ctx => { const g = GROUPS.find(x => x[0] === ctx.id); if (g) remove(ctx, ticked(ctx.S.data).filter(i => g[1].includes(i.layer)), T('x_' + g[0])) },
    },
  }))

  // ── Clean by itself ──
  root.JylliSimple.register('sm-auto', c => screen(c, 'sm-auto', {
    html(S) {
      if (S.failed) return failed(T('v_auto'))
      if (!S.rule) return loading(T('looking'))
      const mode = S.rule.mode === 'weekly' ? 'weekly' : S.rule.mode === 'off' ? 'off' : 'other'
      const row = k => choice({ id: k, title: T('auto_' + k), text: T('auto_' + k + 'B'), state: mode === k ? 'on' : 'off', locked: k === 'weekly' && !premium(), sig: k === 'weekly' ? 'autopilot' : null, onAct: 'set', onLabel: T('choose'), offAct: 'none', offLabel: T('chosen') })
      return working(S) + (mode === 'other' ? card(T('autoOtherT'), T('autoOtherB'), '', { icon: 'clock' }) : '') + row('off') + row('weekly')
    },
    async load({ S, paint }) {
      const r = await call(() => root.api.cleanup2AutopilotGet())
      if (S.dead) return
      S.rule = r && r.ok ? r.rule : null
      S.failed = !S.rule
      paint()
    },
    acts: {
      none: () => {},
      async set(ctx) {
        if (ctx.id === 'weekly' && !(await ask({ title: T('auto_weekly'), body: esc(T('autoAsk')), okText: T('runGo'), okStyle: 'warning', icon: 'clock' }))) return
        ctx.work(T('working'), async () => {
          const r = await call(() => root.api.cleanup2AutopilotSet(Object.assign({}, ctx.S.rule, { mode: ctx.id })))
          if (!r || r.ok === false) return failedToast()
          const g = await call(() => root.api.cleanup2AutopilotGet())
          if (g && g.ok) ctx.S.rule = g.rule
        })
      },
    },
  }))
})(typeof window !== 'undefined' ? window : globalThis)
