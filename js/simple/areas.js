'use strict'
// Simple mode pages for Windows, processor and memory, graphics, power and internet. One generic page over the five engines: what is
// recommended comes from model.recommendedIds, a plain choice is a short list of switch ids, and turning it off uses the engine's own
// restore. No expert, retired or protection-lowering switch may be listed here (test/simple.test.js).
;(function (root) {
  if (typeof document === 'undefined') return module.exports = data()
  const { T, plain, esc, btn, card, call, ask, askList, list, choice, working, loading, failed, screen, said, failedToast } = root.JylliSimpleKit
  const { AREAS, stateOf, DONE } = data()

  const nameOf = id => plain('n_' + id) || (root.tName && root.tName(id)) || (root._tweakMeta && root._tweakMeta[id] && root._tweakMeta[id].name) || id
  // Windows calls a screen it has no name for "Generic PnP Monitor"
  const screenName = r => (r.monitor && !/generic/i.test(r.monitor) ? r.monitor : T('yourScreen'))
  const byId = (model, id) => model.items.find(i => i.id === id)

  /** The Premium feature behind a choice's switches, if one of them is Premium. */
  const sigOf = (area, ids) => {
    const C = root.JylliPremiumCatalog, catalog = String(area.api || '').replace(/2$/, '')
    return C ? ids.map(id => C.ofSwitch(catalog, id)).find(Boolean) || null : null
  }

  /** The choices of one page: [{ id, ids }]. Windows uses the engine's own goals. */
  function choicesOf(area, model) {
    // Windows' own goals. With nothing left to do a goal counts as on, even if a part of it could not be read on this PC.
    if (area.goals) return (model.goals || []).map(g => ({ id: g.id, ids: g.ids, apply: g.todo, state: g.state === 'unknown' || g.state === 'na' ? 'unknown' : !g.todo.length ? 'on' : g.state === 'none' ? 'off' : 'part', fixed: !g.todo.length && !g.ids.some(id => (byId(model, id) || {}).status === 'on') }))
    return area.choices.filter(c => c.ids.some(id => byId(model, id))).map(c => {
      const state = stateOf(model, c.ids)
      return { id: c.id, ids: c.ids, apply: c.ids.filter(id => { const i = byId(model, id); return i && !DONE.has(i.status) && !i.locked }), state, locked: c.ids.every(id => { const i = byId(model, id); return !i || i.locked }) }
    })
  }

  function mount(page, area) {
    return c => {
      let timer = null
      const load = async ({ S, paint }) => {
        S.failed = false; paint()
        const [r, admin] = await Promise.all([call(() => root.api[area.api + 'Scan']()), call(() => root.api.isAdmin()), root._tweakMetaReady])
        if (S.dead) return
        S.data = r && r.model ? r : null
        S.failed = !S.data
        S.admin = admin !== false
        paint()
      }
      // Windows has dozens of small switches: they are named by what they are for, not one by one.
      function goalLines(model, ids) {
        const lines = [], seen = new Set()
        for (const g of model.goals || []) {
          const n = g.ids.filter(id => ids.includes(id) && !seen.has(id))
          n.forEach(id => seen.add(id))
          if (n.length) lines.push(T('goalLine', { name: T('c_' + g.id), n: n.length }))
        }
        const other = ids.filter(id => !seen.has(id)).length
        if (other) lines.push(T('otherLine', { n: other }))
        return lines
      }
      /** Applies or restores, after saying what will happen. */
      async function change(ctx, ids, action, title, lead) {
        if (!ids.length) return
        const lines = area.goals ? goalLines(ctx.S.data.model, ids) : ids.map(nameOf)
        if (!(await askList(title, lead, lines, T(action === 'apply' ? 'runGo' : 'undo'), action === 'apply' ? 'rocket' : 'rotate-left'))) return
        ctx.work(T('working'), async () => {
          const r = await call(() => root.api[area.api + 'Run']({ ids, action }))
          if (!r || !r.ok && !r.receipt) return failedToast(r && r.error === 'game-running' ? T('gameB') : r && r.aborted ? T('boostNoSafety') : null)
          const rec = r.receipt
          said(!!r.ok && !(rec && rec.counts.failed), rec && rec.restartNeeded && rec.restartNeeded.length ? T('st_rebootB') : null)
          if (r.model) ctx.S.data = Object.assign({}, ctx.S.data, r)
          else await load(ctx)
        })
      }

      const extras = {
        screen(S) {
          const rows = root.JylliGpuPure.displayRows((S.data.facts && S.data.facts.displays) || [])
          const q = S.ask ? card(T('seeT'), T('seeB', { to: S.ask.to, s: Math.max(0, Math.ceil((S.ask.deadline - Date.now()) / 1000)) }), btn('keep', T('seeKeep'), { primary: true, big: true }) + btn('revert', T('seeBack')), { icon: 'display', cls: 'sm-hero sm-ask' }) : ''
          return q + rows.filter(r => r.hzs.length > 1).map(r => r.below
            ? card(T('screenSlowT', { name: screenName(r), hz: r.hz }), T('screenSlowB', { best: r.best }), btn('hz', T('screenGo', { best: r.best }), { id: r.device, primary: true, icon: 'display' }), { icon: 'display' })
            : card(T('screenOkT', { name: screenName(r), hz: r.hz }), T('screenOkB'), '', { icon: 'circle-check' })).join('')
        },
        power(S) {
          const f = S.data.facts, P = root.JylliPowerPlans
          if (!f || !f.overlayAc) return ''
          const opts = [['efficiency', P.OVERLAY.efficiency], ['balanced', P.OVERLAY.balanced], ['performance', P.OVERLAY.performance]]
          return opts.map(([k, guid]) => choice({ id: guid, title: T('pw_' + k), text: T('pw_' + k + 'B'), state: f.overlayAc === guid ? 'on' : 'off', onAct: 'mode', onLabel: T('choose'), offAct: 'none', offLabel: T('chosen') })).join('')
        },
        internet(S) {
          const dns = (S.data.model.resolver || {}).current === 'cloudflare'
          const r = S.check
          const result = !r ? '' : r.healthy ? card(T('netOkT'), T('netOkB'), '', { icon: 'circle-check' })
            : card(T('netFoundT'), '', '', { icon: 'triangle-exclamation', extra: list((r.findings || []).filter(x => x.tone === 'bad' || x.tone === 'warn').map(x => root.tG('net2', 'fT_' + x.id, x.v || x.ev))) })
          return card(T('netTestT'), T('netTestB'), btn('test', T('netTestGo'), { icon: 'stethoscope' }), { icon: 'network-wired' }) + result
            + choice({ id: 'dns', title: T('c_lookup'), text: T('c_lookupB'), state: dns ? 'on' : 'off', onAct: 'dns', offAct: 'dns-off' })
        },
      }

      const view = {
        html(S) {
          if (S.failed) return failed(T('v_' + page.slice(3)))
          if (!S.data) return loading(T('looking'))
          const m = S.data.model, rec = m.recommendedIds
          const main = rec.length
            ? card(T('recT', { n: rec.length }), T('recB'), btn('recommended', T('recGo'), { primary: true, big: true, icon: 'rocket' }), { icon: area.icon, cls: 'sm-hero' })
            : card(T('recDoneT'), T('recDoneB'), '', { icon: 'circle-check', cls: 'sm-hero sm-ok' })
          const admin = S.admin ? '' : card(T('adminT'), T('adminB'), btn('admin', T('adminGo'), { icon: 'lock' }), { icon: 'lock' })
          // a switch this PC cannot be read for has nothing to press, so it is not shown
          const choices = choicesOf(area, m).filter(ch => ch.state !== 'unknown').map(ch => choice({ id: ch.id, title: T('c_' + ch.id), text: T('c_' + ch.id + 'B'), state: ch.state, locked: ch.locked, sig: sigOf(area, ch.ids), fixed: ch.fixed || (ch.state === 'on' && !ch.ids.some(id => (byId(m, id) || {}).status === 'on')) })).join('')
          return working(S) + admin + main + (area.extra ? extras[area.extra](S) : '') + choices
        },
        load,
        acts: {
          recommended: ctx => change(ctx, ctx.S.data.model.recommendedIds, 'apply', T('recGo'), T('recAsk')),
          on: ctx => { const ch = choicesOf(area, ctx.S.data.model).find(x => x.id === ctx.id); if (ch) change(ctx, ch.apply, 'apply', T('c_' + ch.id), T('recAsk')) },
          off: ctx => { const ch = choicesOf(area, ctx.S.data.model).find(x => x.id === ctx.id); if (ch) change(ctx, ch.ids.filter(id => { const i = byId(ctx.S.data.model, id); return i && i.status === 'on' }), 'restore', T('c_' + ch.id), T('offAsk')) },
          none: () => {},
          async mode(ctx) {
            ctx.work(T('working'), async () => {
              const r = await call(() => root.api.power2ModeSet({ overlay: ctx.id }))
              if (!r || !r.ok) return failedToast()
              ctx.S.data = Object.assign({}, ctx.S.data, r)
              said(r.verified !== false)
            })
          },
          async hz(ctx) {
            const r0 = root.JylliGpuPure.displayRows(ctx.S.data.facts.displays).find(x => x.device === ctx.id)
            if (!r0 || !(await ask({ title: T('screenGo', { best: r0.best }), body: esc(T('screenAsk')), okText: T('runGo'), okStyle: 'warning', icon: 'display' }))) return
            const off = root.api.onGpu2Display(ev => {
              if (ev.phase === 'confirm') { ctx.S.ask = ev; timer = setInterval(ctx.paint, 500) }
              else if (ev.phase === 'done') { ctx.S.ask = null; clearInterval(timer) }
              ctx.paint()
            })
            const r = await call(() => root.api.gpu2DisplaySet({ device: r0.device, w: r0.w, h: r0.h, hz: r0.best }))
            if (typeof off === 'function') off()
            ctx.S.ask = null; clearInterval(timer)
            if (!r || !r.ok) failedToast()
            else root.toast(r.kept ? T('doneT') : T('undoneT'), '', r.kept ? 'ok' : 'info')
            await load(ctx)
          },
          keep: ({ S, paint }) => { root.api.gpu2DisplayAnswer({ keep: true }); S.ask = null; clearInterval(timer); paint() },
          revert: ({ S, paint }) => { root.api.gpu2DisplayAnswer({ keep: false }); S.ask = null; clearInterval(timer); paint() },
          test: ctx => ctx.work(T('netTesting'), async () => {
            const r = await call(() => root.api.net2Checkup())
            if (!r || r.ok === false) return failedToast()
            ctx.S.check = r
          }),
          async dns(ctx) {
            if (!(await ask({ title: T('c_lookup'), body: esc(T('dnsAsk')), okText: T('runGo'), okStyle: 'warning', icon: 'network-wired' }))) return
            ctx.work(T('working'), async () => { const r = await call(() => root.api.net2DnsSet({ preset: 'cloudflare' })); r && r.ok ? said(true) : failedToast(); await load(ctx) })
          },
          'dns-off': ctx => ctx.work(T('working'), async () => { const r = await call(() => root.api.net2DnsSet({ preset: 'auto' })); r && r.ok ? said(true) : failedToast(); await load(ctx) }),
          async admin() {
            if (await ask({ title: T('adminT'), body: esc(T('adminAsk')), okText: T('adminGo'), okStyle: 'warning', icon: 'lock' })) root.api.relaunchAdmin()
          },
        },
      }
      screen(c, page, view)
      root.registerPageCleanup(page, () => clearInterval(timer))
    }
  }

  for (const [page, area] of Object.entries(AREAS)) root.JylliSimple.register(page, mount(page, area))

  // The choices themselves, readable by the tests without a screen.
  function data() {
    const DONE = new Set(['on', 'native', 'restart'])
    const AREAS = {
      'sm-windows': { api: 'win2', icon: 'desktop', goals: true },
      'sm-cpu': { api: 'cpumem2', icon: 'microchip', choices: [
        { id: 'limits', ids: ['cpu-cap-clear', 'boot-limits-clear', 'boot-timers-default'] },
        { id: 'memory', ids: ['pagefile-auto'] },
      ] },
      'sm-gpu': { api: 'gpu2', icon: 'display', extra: 'screen', choices: [
        { id: 'window', ids: ['vrr-borderless'] },
        { id: 'fastgpu', ids: ['gpu-per-app-preference'] },
      ] },
      'sm-power': { api: 'power2', icon: 'bolt', extra: 'power', choices: [] },
      'sm-net': { api: 'net2', icon: 'network-wired', extra: 'internet', choices: [{ id: 'sleep', ids: ['nic-energy-efficient'] }] },
    }
    /** 'on' when every switch that exists here is on, 'off' when none, 'part' between, 'unknown' when nothing could be read. */
    function stateOf(model, ids) {
      const items = ids.map(id => model.items.find(i => i.id === id)).filter(i => i && i.status !== 'absent')
      if (!items.length || items.every(i => i.status === 'unknown')) return 'unknown'
      const n = items.filter(i => DONE.has(i.status)).length
      return n === items.length ? 'on' : n ? 'part' : 'off'
    }
    return { AREAS, stateOf, DONE }
  }
})(typeof window !== 'undefined' ? window : globalThis)
