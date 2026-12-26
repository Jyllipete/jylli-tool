'use strict'
// Simple mode game pages: game boost, FiveM, programs while you play, and how the last game ran. They call the same engines as Pulse,
// Competitive Mode, FiveM, Apps, Replay and Latency. FiveM's antivirus exclusion is never offered here (test/simple.test.js).
;(function (root) {
  // What "Make FiveM run better" may run. 'defender' lowers protection and stays in Advanced.
  const FIVEM_IDS = ['priority', 'io-priority', 'fso', 'throttle', 'windowed', 'gamebar']
  const LOOKS = [['fast', 'performance'], ['balanced', 'balanced'], ['pretty', 'quality']]
  if (typeof document === 'undefined') { module.exports = { FIVEM_IDS, LOOKS }; return }

  const { T, plain, esc, btn, card, call, ask, askList, list, choice, working, loading, failed, screen, said, failedToast, premium, premiumTag } = root.JylliSimpleKit
  const locked = (title, text, id) => card(title, text, premiumTag(id), { icon: 'lock' })

  // ── Competitive Mode: the same page as in Advanced ──
  root.JylliSimple.register('sm-compete', c => root.buildCompete(c))

  // ── Game boost: on by itself, or for one game now ──
  root.JylliSimple.register('sm-gameboost', c => screen(c, 'sm-gameboost', {
    html(S) {
      if (S.failed) return failed(T('v_gameboost'))
      if (!S.state) return loading(T('looking'))
      const s = S.state.settings, on = s.watcher && s.autoPulse
      const auto = choice({ id: 'auto', title: T('autoBoost'), text: T('autoBoostB'), state: on ? 'on' : 'off', locked: !premium(), sig: 'autoPulse' })
      const games = (S.games || []).map(g => `<li><div><b>${JylliArt.mini({ id: g.id, game: g.knownId, name: g.name })}${esc(g.name)}</b></div>${btn('boost', T('boostPlay'), { id: g.id, icon: 'play' })}</li>`).join('')
      const running = S.compete && S.compete.state && S.compete.state !== 'idle' ? card(T('boostOnT'), T('boostOnB'), btn('stop', T('boostStop')), { icon: 'rocket', cls: 'sm-hero sm-ok' }) : ''
      const one = games ? card(T('oneGameT'), T('oneGameB'), '', { icon: 'gamepad', extra: `<ul class="sm-rows">${games}</ul>` }) : card(T('gamesNoneT'), T('gamesNoneB'), '', { icon: 'gamepad' })
      return working(S) + running + auto + one
    },
    async load({ S, paint }) {
      S.failed = false
      const [a, g, cs] = await Promise.all([call(() => root.api.gameautoState()), call(() => root.api.competeGames({})), call(() => root.api.competeState())])
      if (S.dead) return
      S.state = a && a.ok ? a.state : null
      S.failed = !S.state
      S.games = (g && g.games) || []
      S.compete = cs
      paint()
    },
    acts: {
      on: ctx => set(ctx, true),
      off: ctx => set(ctx, false),
      async boost(ctx) {
        const game = ctx.S.games.find(x => x.id === ctx.id)
        if (!game || !(await ask({ title: T('boostPlay'), body: esc(T('boostPlayAsk', { name: game.name })), okText: T('boostPlay'), okStyle: 'warning', icon: 'rocket' }))) return
        ctx.work(T('starting', { name: game.name }), async () => {
          const r = await call(() => root.api.competeStart({ gameId: game.id }))   // no opts: what was last chosen for this game applies
          if (!r || !r.ok) failedToast(T('startFailB'))
          ctx.S.compete = await call(() => root.api.competeState())
        })
      },
      stop: ctx => ctx.work(T('working'), async () => { await call(() => root.api.competeStop()); ctx.S.compete = await call(() => root.api.competeState()) }),
    },
  }))
  function set(ctx, on) {
    ctx.work(T('working'), async () => {
      const r = await call(() => root.api.gameautoSet(on ? { watcher: true, autoPulse: true } : { autoPulse: false }))
      if (!r || !r.ok) return failedToast()
      const a = await call(() => root.api.gameautoState())
      if (a && a.ok) ctx.S.state = a.state
    })
  }

  // ── FiveM ──
  root.JylliSimple.register('sm-fivem', c => screen(c, 'sm-fivem', {
    html(S) {
      if (!premium()) return locked(T('v_fivem'), T('fivemLocked'), 'fivem')
      if (S.failed) return failed(T('v_fivem'))
      if (!S.rows) return loading(T('looking'))
      const todo = better(S), done = S.rows.filter(t => FIVEM_IDS.includes(t.id) && t.applied === true)
      const main = todo.length
        ? card(T('fivemT'), T('fivemB'), btn('better', T('fivemGo'), { primary: true, big: true, icon: 'rocket' }) + (done.length ? btn('unbetter', T('undo'), { icon: 'rotate-left' }) : ''), { icon: 'gamepad', cls: 'sm-hero', sig: 'fivem' })
        : card(T('fivemDoneT'), T('fivemDoneB'), done.length ? btn('unbetter', T('undo'), { icon: 'rotate-left' }) : '', { icon: 'circle-check', cls: 'sm-hero sm-ok', sig: 'fivem' })
      const looks = card(T('lookT'), T('lookB'), LOOKS.map(([k]) => btn('look', T('look_' + k), { id: k })).join(''), { icon: 'display' })
      const fix = card(T('fivemFixT'), T('fivemFixB'), btn('cache', T('fivemFixGo'), { icon: 'broom' }), { icon: 'screwdriver-wrench' })
      return working(S) + main + looks + fix
    },
    async load({ S, paint }) {
      if (!premium()) return paint()
      S.failed = false
      const r = await call(() => root.api.fivem2Tweaks())
      if (S.dead) return
      S.rows = r && r.ok ? r.tweaks : null
      S.failed = !S.rows
      paint()
    },
    acts: {
      async better(ctx) {
        const todo = better(ctx.S)
        if (!todo.length || !(await askList(T('fivemGo'), T('recAsk'), todo.map(t => plain('n_' + t.id) || root.tG('fivem2', 'n_' + t.id)), T('runGo'), 'rocket'))) return
        ctx.work(T('working'), async () => {
          let ok = true, playing = false
          for (const t of todo) { const r = await call(() => root.api.fivem2Apply({ id: t.id })); if (!r || !r.ok) ok = false; if (r && r.error === 'game-running') playing = true }
          playing ? failedToast(T('gameB')) : said(ok)
          await reread(ctx)
        })
      },
      async unbetter(ctx) {
        const done = ctx.S.rows.filter(t => FIVEM_IDS.includes(t.id) && t.applied === true)
        if (!(await ask({ title: T('undo'), body: esc(T('offAsk')), okText: T('undo'), okStyle: 'warning', icon: 'rotate-left' }))) return
        ctx.work(T('working'), async () => {
          let ok = true, playing = false
          for (const t of done) { const r = await call(() => root.api.fivem2Undo({ id: t.id })); if (!r || (!r.ok && r.error !== 'nothing')) ok = false; if (r && r.error === 'game-running') playing = true }
          playing ? failedToast(T('gameB')) : said(ok, T('undoneT'))
          await reread(ctx)
        })
      },
      async look(ctx) {
        const preset = (LOOKS.find(l => l[0] === ctx.id) || [])[1]
        if (!preset || !(await ask({ title: T('look_' + ctx.id), body: esc(T('lookAsk')), okText: T('runGo'), okStyle: 'warning', icon: 'display' }))) return
        ctx.work(T('working'), async () => {
          const p = await call(() => root.api.fivem2GfxPreset({ name: preset }))
          if (!p || !p.ok) return failedToast(T(p && p.error === 'no-file' ? 'fivemPlayOnce' : 'failedB'))
          if (!Object.keys(p.changes || {}).length) return said(true, T('lookSame'))
          const w = await call(() => root.api.fivem2GfxWrite({ changes: p.changes }))
          if (!w || !w.ok) return failedToast(T(w && w.error === 'game-running' ? 'gameB' : 'failedB'))
          said(true)
        })
      },
      cache: async ctx => {
        if (!(await ask({ title: T('fivemFixGo'), body: esc(T('fivemFixAsk')), okText: T('fivemFixGo'), okStyle: 'warning', icon: 'broom' }))) return
        ctx.work(T('cleaning'), async () => {
          const r = await call(() => root.api.fivem2CacheClear())
          if (!r || r.ok === false) return failedToast(T(r && r.error === 'game-running' ? 'gameB' : 'failedB'))
          said(true, T('fivemFixDone'))
        })
      },
    },
  }))
  const better = S => (S.rows || []).filter(t => FIVEM_IDS.includes(t.id) && t.rec && t.applied !== true && !t.blocked)
  async function reread(ctx) { const r = await call(() => root.api.fivem2Tweaks()); if (r && r.ok) ctx.S.rows = r.tweaks }

  // ── Programs while you play ──
  root.JylliSimple.register('sm-programs', c => screen(c, 'sm-programs', {
    html(S) {
      if (S.failed) return failed(T('v_programs'))
      if (!S.data) return loading(T('looking'))
      const steps = S.data.apps.filter(a => a.canStep)
      // not every program can be Quiet, so the choice is read from what was picked, not from every program's level
      const now = !S.data.gametime.enabled ? 'off' : steps.some(a => a.level === 'quiet') ? 'quiet' : 'calm'
      const row = k => choice({ id: k, title: T('lv_' + k), text: T('lv_' + k + 'B'), state: now === k ? 'on' : 'off', locked: k === 'quiet' && !premium(), sig: k === 'quiet' ? 'quietApps' : null, onAct: 'level', onLabel: T('choose'), offAct: 'none', offLabel: T('chosen') })
      const names = steps.filter(a => a.running).map(a => root.JylliAppsPure ? root.JylliAppsPure.nameOf(a.id) : a.id)
      return working(S) + `<p class="sm-lead">${esc(T('programsLead'))}</p>` + ['off', 'calm', 'quiet'].map(row).join('') + (names.length ? card(T('programsNowT'), '', '', { icon: 'window-restore', extra: list(names) }) : '')
    },
    async load({ S, paint }) {
      S.failed = false
      const r = await call(() => root.api.apps2Scan())
      if (S.dead) return
      S.data = r && r.apps ? r : null
      S.failed = !S.data
      paint()
    },
    acts: {
      none: () => {},
      level: ctx => ctx.work(T('working'), async () => {
        const picks = {}
        for (const a of ctx.S.data.apps) if (a.canStep) picks[a.id] = ctx.id === 'quiet' ? 'quiet' : null
        const r = await call(() => root.api.apps2RulesSet(ctx.id === 'off' ? { enabled: false } : { enabled: true, picks }))
        if (!r || r.ok === false) return failedToast()
        const s = await call(() => root.api.apps2Scan())
        if (s && s.apps) ctx.S.data = s
      }),
    },
  }))

  // ── How did my game run? ──
  const verdictOf = s => {
    const a = s.summary && s.summary.avgFps, low = s.summary && s.summary.low1Fps
    if (!a) return ['runUnknownT', 'runUnknownB']
    return low && low < a * 0.6 ? ['runStutterT', 'runStutterB'] : ['runSmoothT', 'runSmoothB']
  }
  // The one likely cause, in plain words. Advice without plain words stays on the Advanced page.
  const CAUSES = ['gpu-hot', 'cpu-bound', 'frame-cpu', 'gpu-bound', 'frame-gpu', 'composed', 'fps-held']
  const causeOf = advice => CAUSES.find(id => (advice || []).some(a => a.id === id))
  root.JylliSimple.register('sm-results', c => screen(c, 'sm-results', {
    html(S) {
      if (S.failed) return failed(T('v_results'))
      if (S.sessions === undefined) return loading(T('looking'))
      let last
      if (!S.sessions || !S.sessions.length) last = card(T('runNoneT'), T('runNoneB'), '', { icon: 'chart-line', cls: 'sm-hero' })
      else {
        const s = S.sessions[0], [t, b] = verdictOf(s)
        const id = causeOf(S.advice), why = id ? [T('adv_' + id.replace('-', '_'))] : []
        last = card(T(t, { name: s.game.name || s.game.id }), T(b, { fps: Math.round((s.summary && s.summary.avgFps) || 0) }), '', { icon: t === 'runSmoothT' ? 'circle-check' : 'chart-line', cls: 'sm-hero', extra: list(why) })
      }
      const check = !premium() ? locked(T('stutterT'), T('stutterB'), 'latency')
        : S.capture ? card(T('recordingT'), T('recordingB'), btn('stop', T('recordStop')), { icon: 'chart-line', sig: 'latency' })
          : card(T('stutterT'), T('stutterB'), btn('record', T('stutterGo'), { icon: 'chart-line' }), { icon: 'magnifying-glass', sig: 'latency', extra: list(S.found && S.found.length ? [T(S.found.some(f => f.driver != null) ? 'stutterDriver' : 'stutterOther')] : []) })
      return working(S) + last + check
    },
    async load({ S, paint }) {
      S.failed = false
      const [sessions, lat] = await Promise.all([call(() => root.api.listSessions()), premium() ? call(() => root.api.latency2Sessions()) : null])
      if (S.dead) return
      if (!Array.isArray(sessions)) { S.failed = true; paint(); return }
      S.sessions = sessions
      S.capture = !!(lat && lat.capture)
      if (S.sessions.length) { const r = await call(() => root.api.getSession(S.sessions[0].id)); S.advice = r && r.ok ? r.advice : [] }
      if (lat && lat.sessions && lat.sessions.length) { const r = await call(() => root.api.latency2Session({ id: lat.sessions[0].id })); S.found = r && r.ok && r.session.report ? (r.session.report.findings || []).filter(f => f.tone === 'bad' || f.tone === 'warn') : [] }
      if (!S.dead) paint()
    },
    acts: {
      record: ctx => ctx.work(T('working'), async () => {
        const r = await call(() => root.api.latency2CaptureStart({ minutes: 10 }))
        if (!r || !r.ok) return failedToast()
        ctx.S.capture = true
      }),
      stop: ctx => ctx.work(T('working'), async () => { await call(() => root.api.latency2CaptureStop()); ctx.S.capture = false; const v = { S: ctx.S, paint: ctx.paint }; const lat = await call(() => root.api.latency2Sessions()); if (lat && lat.sessions && lat.sessions.length) { const r = await call(() => root.api.latency2Session({ id: lat.sessions[0].id })); v.S.found = r && r.ok && r.session.report ? (r.session.report.findings || []).filter(f => f.tone === 'bad' || f.tone === 'warn') : [] } }),
    },
  }))
})(typeof window !== 'undefined' ? window : globalThis)
