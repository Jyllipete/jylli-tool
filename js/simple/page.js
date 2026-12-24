'use strict'
// Simple mode screens: Home, Games, Clean up, Fix a problem. A second face on the same engines the Advanced tabs use (lib/** decides what may
// change; nothing new is decided here). Every change is listed and confirmed first. Root carries `jk jsm`. Strings: LANG group `simple`.
;(function (root) {
  if (typeof document === 'undefined') return

  // A symptom the user can recognise -> the repair from lib/fixes/catalog.js that addresses it.
  const SYMPTOMS = [
    { key: 'sound', fix: 'fix-audio', icon: 'volume-high' },
    { key: 'internet', fix: 'fix-winsock', icon: 'network-wired' },
    { key: 'wifi', fix: 'fix-wifi', icon: 'wifi' },
    { key: 'bluetooth', fix: 'fix-bluetooth', icon: 'tower-broadcast' },
    { key: 'printer', fix: 'fix-print-spooler', icon: 'print' },
    { key: 'search', fix: 'fix-search', icon: 'magnifying-glass' },
    { key: 'store', fix: 'fix-ms-store', icon: 'shop' },
    { key: 'virus', fix: 'fix-windows-defender', icon: 'shield' },
    { key: 'install', fix: 'fix-2502', icon: 'triangle-exclamation' },
    { key: 'input', fix: 'fix-usb-ghosting', icon: 'computer-mouse' },
  ]
  const UNDO_LIMIT = 8

  const T = (k, v) => root.tG('simple', k, v)
  const esc = s => root.escHtml(String(s == null ? '' : s))
  const ic = name => root.JylliIcons.svg(name)
  const btn = (act, label, o = {}) => `<button type="button" class="j-btn ${o.primary ? 'j-btn-primary' : ''} ${o.big ? 'sm-big' : ''}" data-act="${act}"${o.id != null ? ` data-id="${esc(o.id)}"` : ''}${o.off ? ' disabled' : ''}>${o.icon ? ic(o.icon) : ''}<span>${esc(label)}</span></button>`
  const card = (title, text, actions, o = {}) => `<section class="sm-card ${o.cls || ''}"${o.tour ? ` data-tour="${o.tour}"` : ''}>${o.icon ? `<span class="sm-ic">${ic(o.icon)}</span>` : ''}<div class="sm-t"><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${o.extra || ''}</div>${actions ? `<div class="sm-a">${actions}</div>` : ''}</section>`
  const size = bytes => (bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(1) + ' GB' : Math.max(1, Math.round(bytes / 1024 ** 2)) + ' MB')
  const call = async fn => { try { return await fn() } catch (e) { return null } }
  const ask = async o => { try { await root.showConfirm(o); return true } catch (e) { return false } }
  /** Says what will happen before it happens. lines: plain strings. */
  const askList = (title, lead, lines, okText, icon) => ask({ title, body: `<p>${esc(lead)}</p>${lines.length ? `<ul class="sm-list">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}`, okText, okStyle: 'warning', icon })

  /** The frame every screen shares: state, one delegated click handler, repaint, clean-up. */
  function screen(c, page, view) {
    const el = document.createElement('div')
    el.className = 'jk jsm'
    c.appendChild(el)
    const S = { busy: null, dead: false, offs: [] }
    const paint = () => { if (!S.dead) el.innerHTML = view.html(S) }
    // one change at a time; the pressed screen says it is working
    const work = async (label, fn) => {
      if (S.busy) return
      S.busy = label; paint()
      try { await fn() } finally { S.busy = null; paint() }
    }
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-act]')
      if (!b || b.disabled || S.busy) return
      const fn = view.acts[b.dataset.act]
      if (fn) fn({ S, paint, work, id: b.dataset.id, el })
    })
    root.registerPageCleanup(page, () => { S.dead = true; S.offs.forEach(f => call(f)) })
    paint()
    if (view.load) view.load({ S, paint, work, el })
    return S
  }

  const working = S => (S.busy ? `<div class="sm-working" role="status">${ic('arrows-rotate')}<span>${esc(S.busy)}</span></div>` : '')
  const loading = text => `<div class="sm-working" role="status">${ic('arrows-rotate')}<span>${esc(text)}</span></div>`

  // ── Home ──
  function home(c) {
    const load = async ({ S, paint }) => {
      const [snap, entries, diag] = await Promise.all([call(() => root.api.home2Snapshot()), call(() => root.api.journalList({ limit: 200 })), call(() => root.api.diag2Cached())])
      if (S.dead) return
      // from the last check: real-time protection off and no other antivirus
      S.virusOff = !!(diag && diag.report && (diag.report.findings || []).some(f => f.id === 'shield-defender'))
      S.snap = snap && snap.ok ? snap : null
      S.failed = !S.snap
      S.entries = Array.isArray(entries) ? entries : []
      paint()
    }
    const steps = S => {
      const f = S.snap.facts, now = Date.now()
      return root.JylliHomeQueue.plan({ moves: root.JylliHomeMoves.rank({ ...f, now }).all, facts: f }).steps
    }
    const stepText = s => (s.id === 'drift' ? T('step_drift', { n: s.vars.n }) : s.id === 'cleanup' ? T('step_cleanup', { size: size(s.vars.bytes || 0) }) : T('step_' + s.id))
    const batches = S => {
      const P = root.JylliHistoryPure
      const out = []
      for (const session of P.group(S.entries || [])) for (const b of session.batches) if (b.entries.every(e => P.statusOf(e) === 'active')) out.push(b)
      return out
    }
    const view = {
      html(S) {
        if (S.failed) return card(T('homeFailT'), T('homeFailB'), btn('reload', T('retry'), { primary: true }), { icon: 'triangle-exclamation' })
        if (!S.snap) return loading(T('looking'))
        const all = steps(S), can = all.filter(s => !s.block), admin = all.some(s => s.block === 'admin'), game = all.some(s => s.block === 'game')
        const checked = !!S.snap.facts.diag
        let main
        if (game) main = card(T('gameT'), T('gameB'), '', { icon: 'gamepad', cls: 'sm-hero' })
        else if (can.length) main = card(T('todoT', { n: can.length }), T('todoB'), btn('run', T('todoGo'), { primary: true, big: true, icon: 'play' }), { icon: 'stethoscope', cls: 'sm-hero', tour: 'sm-main', extra: `<ul class="sm-list">${can.map(s => `<li>${esc(stepText(s))}</li>`).join('')}</ul>` })
        else if (!checked) main = card(T('newT'), T('newB'), btn('check', T('checkGo'), { primary: true, big: true, icon: 'stethoscope' }), { icon: 'stethoscope', cls: 'sm-hero', tour: 'sm-main' })
        else main = card(T('okT'), T('okB'), btn('check', T('checkAgain'), { icon: 'stethoscope' }), { icon: 'circle-check', cls: 'sm-hero sm-ok', tour: 'sm-main' })
        const serious = S.check && S.check.serious
        const checkCard = S.check ? card(serious ? T('foundT', { n: serious }) : T('cleanT'), serious ? T('foundB') : T('cleanB'), serious ? btn('details', T('showMe')) : '', { icon: serious ? 'triangle-exclamation' : 'circle-check' }) : ''
        const adminCard = admin ? card(T('adminT'), T('adminB'), btn('admin', T('adminGo'), { icon: 'lock' }), { icon: 'lock' }) : ''
        const list = batches(S), active = list.reduce((n, b) => n + b.entries.length, 0)
        const helpers = root.JylliHistoryPure.pageHelpers(root)
        const names = b => b.entries.slice(0, 3).map(e => root.JylliHistoryPure.nameOf(e, helpers)).join(', ') + (b.entries.length > 3 ? ' +' + (b.entries.length - 3) : '')
        const undoList = S.showUndo ? (list.length ? `<ul class="sm-rows">${list.slice(0, UNDO_LIMIT).map(b => `<li><div><b>${esc(names(b))}</b><span>${esc(new Date(b.ts).toLocaleString(root.currentLang === 'fi' ? 'fi-FI' : 'en-GB'))}</span></div>${btn('undo', T('undo'), { id: b.key, icon: 'rotate-left' })}</li>`).join('')}</ul>` : `<p>${esc(T('undoNone'))}</p>`) : ''
        const undoCard = card(T('undoT'), active ? T('undoOn', { n: active }) : T('undoNone'), active ? btn('toggle-undo', S.showUndo ? T('close') : T('undoShow'), { icon: 'rotate-left' }) : '', { icon: 'rotate-left', tour: 'sm-undo', extra: active ? undoList : '' })
        const safety = card(T('safeT'), T('safeB'), btn('safe', T('safeGo'), { icon: 'shield-halved' }), { icon: 'shield-halved', tour: 'sm-safety' })
        const virusCard = S.virusOff ? card(T('virusT'), T('virusB'), btn('virus', T('virusGo'), { primary: true, icon: 'shield-halved' }), { icon: 'triangle-exclamation' }) : ''
        return working(S) + virusCard + main + checkCard + adminCard + safety + undoCard
      },
      load,
      acts: {
        reload: ctx => { ctx.S.failed = false; ctx.paint(); load(ctx) },
        async run(ctx) {
          const can = steps(ctx.S).filter(s => !s.block)
          if (!can.length) return
          const permanent = can.some(s => s.id === 'cleanup')
          if (!(await askList(T('runT'), permanent ? T('runPermanent') : T('runUndoable'), can.map(stepText), T('runGo'), 'play'))) return
          ctx.work(T('working'), async () => {
            const r = await call(() => root.api.home2Run({ ids: can.map(s => s.id) }))
            if (!r || !r.ok) root.toast(T('failedT'), T('failedB'), 'err')
            else {
              const bad = r.run.steps.filter(s => s.status === 'failed' || s.status === 'skipped')
              root.toast(bad.length ? T('partT') : T('doneT'), bad.length ? T('partB', { n: bad.length }) : T('doneB'), bad.length ? 'warn' : 'ok')
            }
            await load(ctx)
          })
        },
        check: ctx => ctx.work(T('checking'), async () => {
          const r = await call(() => root.api.diag2Scan({}))
          if (!r || r.ok === false) { root.toast(T('failedT'), T(r && r.error === 'game-running' ? 'gameB' : 'failedB'), 'err'); return }
          await load(ctx)
          const d = ctx.S.snap && ctx.S.snap.facts.diag
          ctx.S.check = { serious: (d && d.serious) || 0 }
        }),
        details: () => root.showPage('preflight'),
        virus: () => root.api.openExternal('windowsdefender:'),
        async admin() {
          if (await ask({ title: T('adminT'), body: esc(T('adminAsk')), okText: T('adminGo'), okStyle: 'warning', icon: 'lock' })) root.api.relaunchAdmin()
        },
        async safe(ctx) {
          if (!(await ask({ title: T('safeGo'), body: esc(T('safeAsk')), okText: T('safeGo'), okStyle: 'warning', icon: 'shield-halved' }))) return
          ctx.work(T('safeWorking'), async () => { await root.quickCreateRP(); await load(ctx) })
        },
        'toggle-undo': ({ S, paint }) => { S.showUndo = !S.showUndo; paint() },
        async undo(ctx) {
          const b = batches(ctx.S).find(x => x.key === ctx.id)
          if (!b || !(await ask({ title: T('undo'), body: esc(T('undoAsk')), okText: T('undo'), okStyle: 'warning', icon: 'rotate-left' }))) return
          ctx.work(T('working'), async () => {
            const r = await call(() => root.api.journalUndo({ target: b.batchId ? { batchId: b.batchId } : { entryId: b.entries[0].id } }))
            root.toast(r && r.ok ? T('undoneT') : T('failedT'), r && r.ok ? '' : T('undoFailB'), r && r.ok ? 'ok' : 'err')
            await load(ctx)
          })
        },
      },
    }
    screen(c, 'dashboard', view)
  }

  // ── Games ──
  function games(c) {
    const load = async ({ S, paint, el }) => {
      const r = await call(() => root.api.games2Scan({}))
      if (S.dead) return
      S.games = r && r.games ? r.games.filter(g => !g.hidden) : null
      S.failed = !S.games
      paint()
      covers(S, el)
    }
    const covers = (S, el) => {
      S.covers = S.covers || new Map()
      for (const node of el.querySelectorAll('[data-cover]')) {
        const id = node.dataset.cover
        const put = url => { const now = el.querySelector(`[data-cover="${CSS.escape(id)}"]`); if (now && url) { now.style.backgroundImage = `url("${url}")`; now.dataset.has = '1' } }
        if (S.covers.has(id)) put(S.covers.get(id))
        else root.api.getGameCover(id).then(url => { S.covers.set(id, url); put(url) }).catch(() => {})
      }
    }
    const view = {
      html(S) {
        if (S.failed) return card(T('gamesFailT'), T('failedB'), btn('reload', T('retry'), { primary: true }), { icon: 'triangle-exclamation' })
        if (!S.games) return loading(T('gamesLooking'))
        if (!S.games.length) return card(T('gamesNoneT'), T('gamesNoneB'), btn('reload', T('retry')), { icon: 'gamepad' })
        const premium = !!root.settings.isPremium
        return working(S) + `<p class="sm-lead">${esc(T('gamesLead'))}</p><div class="sm-grid" data-tour="sm-games">${S.games.map(g => {
          const todo = premium && g.model.recIds.length, last = S.last && S.last.gameId === g.id ? S.last : null
          return `<article class="sm-game"><div class="sm-cover" data-cover="${esc(g.id)}">${ic('gamepad')}</div><h3>${esc(g.name)}</h3><div class="sm-a">${btn('play', T('play'), { id: g.id, icon: 'play', primary: true })}${todo ? btn('better', T('better'), { id: g.id, icon: 'rocket' }) : ''}${last ? btn('undo', T('undo'), { id: g.id, icon: 'rotate-left' }) : ''}</div></article>`
        }).join('')}</div>`
      },
      load,
      acts: {
        reload: ctx => { ctx.S.failed = false; ctx.S.games = null; ctx.paint(); load(ctx) },
        async play({ S, id }) {
          const g = S.games.find(x => x.id === id)
          const r = await call(() => root.api.games2Launch({ gameId: id }))
          root.toast(r && r.ok ? T('starting', { name: g.name }) : T('startFail', { name: g.name }), r && r.ok ? '' : T('startFailB'), r && r.ok ? 'info' : 'err')
        },
        async better(ctx) {
          const g = ctx.S.games.find(x => x.id === ctx.id)
          if (!g || !(await askList(T('betterT', { name: g.name }), T('betterB'), g.model.recIds.map(row => root.tG('games2', 'row_' + row)), T('betterGo'), 'rocket'))) return
          ctx.work(T('working'), async () => {
            const r = await call(() => root.api.games2Run({ items: g.model.recIds.map(row => ({ gameId: g.id, row, action: 'apply' })) }))
            if (!r || !r.run) { root.toast(T('failedT'), T('failedB'), 'err'); return }
            ctx.S.last = { gameId: g.id, runId: r.run.id }
            root.toast(r.ok ? T('doneT') : T('partT'), r.ok ? T('doneB') : T('failedB'), r.ok ? 'ok' : 'warn')
            await load(ctx)
          })
        },
        undo: ctx => ctx.work(T('working'), async () => {
          const r = await call(() => root.api.games2UndoRun({ runId: ctx.S.last.runId }))
          if (r && r.ok) ctx.S.last = null
          root.toast(r && r.ok ? T('undoneT') : T('failedT'), r && r.ok ? '' : T('undoFailB'), r && r.ok ? 'ok' : 'err')
          await load(ctx)
        }),
        covers: ({ S, el }) => covers(S, el),
      },
    }
    screen(c, 'game-opti', view)
  }

  // ── Clean up ──
  function clean(c) {
    const load = async ({ S, paint }) => {
      S.files = undefined; S.startup = undefined; paint()
      call(() => root.api.cleanup2Scan({})).then(r => { if (!S.dead) { S.files = r && r.ok ? r.model : null; paint() } })
      call(() => root.api.startup2Scan({})).then(r => { if (!S.dead) { S.startup = r && r.entries ? r.entries : null; paint() } })
    }
    const safeItems = S => (S.files ? S.files.items.filter(i => i.lane === 'safe' && i.bytes > 0) : [])
    const worth = S => (S.startup || []).filter(e => e.lane === 'worth' && e.enabled && e.canToggle)
    const view = {
      html(S) {
        let files
        if (S.files === undefined) files = card(T('filesT'), T('filesLooking'), '', { icon: 'broom' })
        else if (!S.files) files = card(T('filesT'), T('failedB'), btn('reload', T('retry')), { icon: 'broom' })
        else {
          const items = safeItems(S), total = items.reduce((n, i) => n + i.bytes, 0)
          files = total > 1024 ** 2
            ? card(T('filesFreeT', { size: size(total) }), T('filesFreeB'), btn('free', T('filesGo', { size: size(total) }), { primary: true, big: true, icon: 'broom' }), { icon: 'broom', cls: 'sm-hero', tour: 'sm-files' })
            : card(T('filesNoneT'), S.freed ? T('filesFreed', { size: size(S.freed) }) : T('filesNoneB'), '', { icon: 'circle-check', cls: 'sm-hero sm-ok', tour: 'sm-files' })
        }
        let start
        if (S.startup === undefined) start = card(T('startT'), T('startLooking'), '', { icon: 'power-off' })
        else if (!S.startup) start = card(T('startT'), T('failedB'), btn('reload', T('retry')), { icon: 'power-off' })
        else {
          const list = worth(S)
          const undo = S.stopped ? btn('unstop', T('undo'), { icon: 'rotate-left' }) : ''
          start = list.length
            ? card(T('startSomeT', { n: list.length }), T('startSomeB'), btn('stop', T('startGo'), { icon: 'power-off' }) + undo, { icon: 'power-off', tour: 'sm-startup', extra: `<ul class="sm-list">${list.map(e => `<li>${esc(e.name)}</li>`).join('')}</ul>` })
            : card(T('startNoneT'), T('startNoneB'), undo, { icon: 'circle-check', tour: 'sm-startup' })
        }
        return working(S) + files + start
      },
      load,
      acts: {
        reload: ctx => load(ctx),
        async free(ctx) {
          const items = safeItems(ctx.S)
          if (!items.length || !(await askList(T('freeT'), T('freeB'), items.map(i => root.tG('cleanup2', 'n_' + i.id)), T('freeGo'), 'broom'))) return
          ctx.work(T('cleaning'), async () => {
            const r = await call(() => root.api.cleanup2Run({ ids: items.map(i => i.id), confirmed: [] }))
            if (!r || !r.ok) { root.toast(T('failedT'), T('failedB'), 'err'); return }
            ctx.S.freed = r.receipt.total
            root.toast(T('doneT'), T('filesFreed', { size: size(r.receipt.total) }), 'ok')
            await load(ctx)
          })
        },
        async stop(ctx) {
          const list = worth(ctx.S)
          if (!list.length || !(await askList(T('stopT'), T('stopB'), list.map(e => e.name), T('startGo'), 'power-off'))) return
          ctx.work(T('working'), async () => {
            const r = await call(() => root.api.startup2Run({ items: list.map(e => ({ id: e.id, action: 'off' })) }))
            if (!r || !r.run) { root.toast(T('failedT'), T('failedB'), 'err'); return }
            ctx.S.stopped = r.run.id
            root.toast(r.ok ? T('doneT') : T('partT'), r.ok ? T('stopDone') : T('failedB'), r.ok ? 'ok' : 'warn')
            await load(ctx)
          })
        },
        unstop: ctx => ctx.work(T('working'), async () => {
          const r = await call(() => root.api.startup2UndoRun({ runId: ctx.S.stopped }))
          if (r && r.ok) ctx.S.stopped = null
          root.toast(r && r.ok ? T('undoneT') : T('failedT'), r && r.ok ? '' : T('undoFailB'), r && r.ok ? 'ok' : 'err')
          await load(ctx)
        }),
      },
    }
    screen(c, 'cleanup', view)
  }

  // ── Fix a problem ──
  function fix(c) {
    const view = {
      html(S) {
        S.done = S.done || {}
        return working(S) + `<p class="sm-lead">${esc(T('fixLead'))}</p><div class="sm-grid sm-symptoms" data-tour="sm-symptoms">${SYMPTOMS.map(s => {
          const state = S.done[s.key]
          return `<button type="button" class="sm-symptom" data-act="fix" data-id="${s.key}">${ic(s.icon)}<b>${esc(T('sy_' + s.key))}</b>${state ? `<span class="sm-state">${esc(T(state))}</span>` : ''}</button>`
        }).join('')}</div>` + card(T('otherT'), T('otherB'), btn('check', T('checkGo'), { icon: 'stethoscope' }), { icon: 'circle-question' })
      },
      acts: {
        async fix(ctx) {
          const s = SYMPTOMS.find(x => x.key === ctx.id)
          const f = s && root.JylliFixes.BY_ID[s.fix]
          if (!f) return
          const body = `<p>${esc(root.tG('fixes2', 'confirm_' + f.id))}</p>${f.reboot ? `<p><b>${esc(T('fixReboot'))}</b></p>` : ''}`
          if (!(await ask({ title: T('sy_' + s.key), body, okText: T('fixGo'), okStyle: 'warning', icon: 'screwdriver-wrench' }))) return
          ctx.work(T('fixing'), async () => {
            const r = await call(() => root.api.runFix(f.id))
            const state = r && r.ok ? (f.reboot ? 'st_reboot' : 'st_done') : r && r.restorePointRequired ? 'st_nosafety' : 'st_failed'
            ctx.S.done = ctx.S.done || {}
            ctx.S.done[s.key] = state
            root.toast(T(state), T(state + 'B'), state === 'st_failed' || state === 'st_nosafety' ? 'err' : 'ok')
          })
        },
        check: () => root.showPage('dashboard'),
      },
    }
    screen(c, 'fixes', view)
  }

  const BUILDERS = { dashboard: home, 'game-opti': games, cleanup: clean, fixes: fix }
  // The Simple builder for a page, or null when the normal one applies (Advanced mode, or a page Simple mode shows as it is).
  const builder = (settings, page) => (root.JylliMode.isSimple(settings) && BUILDERS[page]) || null

  root.JylliSimple = { builder, SYMPTOMS }
})(typeof window !== 'undefined' ? window : globalThis)
