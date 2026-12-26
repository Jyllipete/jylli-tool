'use strict'
// Personalize page: state, events and the "Keep changes?" bar. Markup is in panels.js, the desktop model in stage.js.
// Every change goes to the helper as a 15 second trial; the countdown that reverts it lives in the helper, not here.
;(function (root) {
  const api = { mount() {} }
  root.JylliLookPage = api
  if (typeof document === 'undefined') return

  const P = () => root.JylliLookPanels
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e }
  const clone = o => JSON.parse(JSON.stringify(o || {}))
  const T = (k, v) => root.tG('look', k, v)
  const toast = (...a) => { try { root.toast(...a) } catch (e) { /* toast is optional */ } }
  let current = null

  function mount(c) {
    if (current) current.destroy()
    const host = el('div', 'jk lk')
    c.appendChild(host)
    const lsGet = k => { try { return localStorage.getItem(k) } catch (e) { return null } }
    const lsSet = (k, v) => { try { localStorage.setItem(k, v) } catch (e) { /* storage may be unavailable */ } }
    const S = { view: null, doc: {}, picked: null, pickedWarnings: [], area: lsGet('lk_area') || 'taskbar', query: '', onlyChanged: false, inactive: false, programs: null, busy: false, error: null, conflicts: null, resetWhat: null, confirmDelete: null, left: 0, disposed: false }
    const ctx = { T, S, simple: () => !!(root.JylliMode && root.JylliMode.isSimple(root.settings)) }
    let timer = null, poll = null, debounce = null, stage = null, sending = false, queued = null

    const notes = el('div', 'lk-notes'), stageHost = el('div', 'lk-stage'), presetRow = el('div', 'lk-presets'), acts = el('div', 'lk-acts'), ram = el('div'), find = el('div', 'lk-find'), deskRow = el('div', 'lk-desktops'), navRow = el('div'), body = el('div')
    const bar = el('div', 'lk-keep'); bar.hidden = true; bar.setAttribute('role', 'alertdialog'); bar.setAttribute('aria-live', 'assertive')
    const setHtml = (n, h) => { if (n.__h === h) return; const a = document.activeElement, key = a && n.contains(a) && [a.dataset.act, a.dataset.ch, a.dataset.v, a.dataset.id, a.dataset.i, a.dataset.exe]; n.__h = h; n.innerHTML = h
      if (key) { const next = [...n.querySelectorAll('[data-act],[data-ch]')].find(x => [x.dataset.act, x.dataset.ch, x.dataset.v, x.dataset.id, x.dataset.i, x.dataset.exe].every((v, i) => v === key[i])); if (next) next.focus({ preventScroll: true }) } }

    const docOf = id => { const p = S.view.presets.find(x => x.id === id); if (p) return p; const t = S.view.themes.find(x => x.id === id); return t ? { id: t.id, doc: t.doc, warnings: [] } : null }
    const preview = doc => { if (stage) stage.update(doc, S.view.status, ctx.simple() && !['colours', 'taskbar', 'start', 'pointer', 'desktop'].includes(S.area) ? 'taskbar' : S.area) }
    const sysOf = d => d.system || (d.system = {})
    const setListed = (id, v, wait) => change(d => { const s = sysOf(d); s.settings = { ...s.settings, [id]: v } }, wait)
    const goArea = k => { S.area = k; S.query = ''; S.onlyChanged = false; findInput.value = ''; findChanged.setAttribute('aria-pressed', 'false'); lsSet('lk_area', k); render(); if (k === 'programs' && S.view.premium && !S.programs) loadPrograms() }

    function render() {
      if (S.disposed) return
      if (!S.view) {
        setHtml(notes, S.error ? `<div class="lk-note" data-tone="warn" role="alert">${root.JylliIcons.svg('triangle-exclamation')}<div><b>${esc(T('failT'))}</b><span>${esc(T('err_' + S.error) === 'err_' + S.error ? T('failS') : T('err_' + S.error))}</span></div>${P().btn('reload', T('retry'))}</div>` : `<div class="j-skeleton lk-sk lk-sk-big" role="status" aria-label="${esc(T('loading'))}"></div>`)
        return
      }
      setHtml(notes, P().banners(ctx))
      find.hidden = false
      preview((S.picked && docOf(S.picked) && !S.view.status.pending) ? docOf(S.picked).doc : S.doc)
      setHtml(ram, P().memory(ctx))
      setHtml(deskRow, P().desktops(ctx))
      setHtml(presetRow, P().presets(ctx))
      setHtml(acts, P().actions(ctx))
      setHtml(navRow, P().nav(ctx))
      setHtml(body, P().panel(ctx))
      renderBar()
      // While the engine is being prepared, ask how far it is.
      clearTimeout(poll)
      if (S.view.engine && S.view.engine.state === 'installing') poll = setTimeout(() => load(true), 1200)
    }

    function renderBar() {
      const pending = S.view && S.view.status.pending
      bar.hidden = !pending
      if (!pending) return
      setHtml(bar, `<div><b>${esc(T('keepT'))}</b><span data-left></span></div>${P().btn('revert', T('putBack'))}${P().btn('keep', T('keep'), 'j-btn-primary')}`)
      bar.querySelector('[data-left]').textContent = T('keepS', { n: S.left })
    }

    function countdown() {
      clearInterval(timer); timer = null
      const p = S.view && S.view.status.pending
      if (!p) return
      S.left = Math.max(0, Math.ceil(p.secondsLeft))
      timer = setInterval(async () => {
        S.left--
        const n = bar.querySelector('[data-left]')
        if (n) n.textContent = T('keepS', { n: Math.max(0, S.left) })
        if (S.left > 0) return
        clearInterval(timer); timer = null
        setTimeout(() => { if (!S.disposed) load(true) }, 900)   // the helper has reverted by now: ask what is true
      }, 1000)
    }

    function take(r, quiet) {
      if (S.disposed || !r) return false
      if (r.status) {
        const hadFocusBar = bar.contains(document.activeElement)
        S.view = r; S.doc = clone(r.shown)
        if (r.status.pending && !hadFocusBar) S.left = r.status.pending.secondsLeft
      }
      S.error = r.ok || ['conflicts', 'premium', 'ram', 'engine'].includes(r.error) ? null : (r.error || 'unknown')
      if (r.error === 'ram') toast(T('errT'), T('err_ram'), 'warn', 8000)
      if (r.error === 'engine') toast(T('errT'), T('err_engine_needed'), 'warn')
      S.conflicts = r.error === 'conflicts' ? r.conflicts : null
      const failed = r.result && r.result.failed
      if (failed && failed.length && !quiet) toast(T('partT'), T('partS', { list: failed.map(k => { const key = k.startsWith('set:') ? 's_' + k.slice(4) : k.startsWith('fx:') ? 'e_' + k.slice(3) : 'c_' + k; return T(key) === key ? k : T(key) }).join(', ') }), 'warn', 8000)
      if (r.error === 'premium') root.JylliSign.show('themes')
      render(); countdown()
      return !!r.ok
    }

    async function call(fn, quiet) {
      S.busy = true
      let r = null
      try { r = await fn() } catch (e) { r = { ok: false, error: 'no-helper' } }
      S.busy = false
      return take(r, quiet)
    }

    const load = quiet => call(() => root.api.lookView(), quiet)

    // One request at a time; while one is out, only the newest waits. Sliders therefore move real windows without a queue building up.
    async function send(request) {
      if (sending) { queued = request; return }
      sending = true
      await call(() => root.api.lookApply(request))
      sending = false
      if (queued) { const q = queued; queued = null; send(q) }
    }
    function change(mutate, wait) {
      mutate(S.doc)
      S.picked = null; S.pickedWarnings = []
      preview(S.doc)
      clearTimeout(debounce)
      // A free account sends what it may change; a switched-off effect is named so it is removed.
      const free = () => ({ system: clone(S.doc.system), effects: Object.fromEntries((S.view.effects || []).filter(e => e.free).map(e => [e.id, (S.doc.effects || {})[e.id] || { on: false }])) })
      const go = () => send(S.view.premium ? { doc: clone(S.doc) } : free())
      if (wait) debounce = setTimeout(go, wait); else { render(); go() }
    }
    const setWindow = (k, v, wait) => change(d => {
      const w = d.windows || (d.windows = { enabled: true })
      const target = S.inactive ? (w.inactive || (w.inactive = {})) : w
      if (v === undefined) delete target[k]; else target[k] = v
    }, wait)
    const setRule = (exe, fn, wait) => change(d => {
      d.excluded = (d.excluded || []).filter(x => x !== exe)
      const rules = (d.rules || []).filter(r => r.exe !== exe), old = (d.rules || []).find(r => r.exe === exe)
      const next = fn(old)
      if (next) rules.push(next)
      d.rules = rules
    }, wait)
    const fxSet = (id, patch, wait) => change(d => {
      const all = { ...d.effects }
      if (patch === null) delete all[id]; else all[id] = { ...all[id], on: true, ...patch }
      d.effects = all
    }, wait)
    const variantOf = id => { const p = docOf(id); if (!p) return {}; const d = p.doc; return { theme: id, windows: clone(d.windows), system: clone(d.system) } }

    async function loadPrograms() {
      S.programs = null; render()
      const r = await root.api.lookPrograms().catch(() => null)
      S.programs = (r && r.list) || []
      render()
    }
    async function themeCall(fn) {
      const r = await fn().catch(() => null)
      if (!r || r.canceled) return
      if (!r.ok) return toast(T('errT'), T('err_' + r.error) === 'err_' + r.error ? T('errGeneric') : T('err_' + r.error), 'warn')
      await load(true)
    }
    async function reset(what, force) {
      S.resetWhat = what
      S.picked = null
      const ok = await call(() => root.api.lookReset(what, force))
      if (ok) toast(T('resetDone'), '', 'success')
    }

    const ACT = {
      reload: () => { S.error = null; render(); load() },
      pick: b => { S.picked = b.dataset.id; const p = docOf(S.picked); S.pickedWarnings = (p && p.warnings) || []; render() },
      try: () => { const id = S.picked; if (!id) return; S.picked = null; const own = S.view.themes.find(t => t.id === id); send(own ? { doc: clone(own.doc) } : { preset: id }) },
      keep: async () => { clearInterval(timer); if (await call(() => root.api.lookKeep())) toast(T('kept'), '', 'success') },
      revert: () => { clearInterval(timer); call(() => root.api.lookRevert()) },
      'reset-all': () => reset(['all']),
      'reset-force': () => reset(S.resetWhat || ['all'], true),
      reset: b => reset([b.dataset.what]),
      premium: () => root.JylliSign.show('themes'),
      area: b => goArea(b.dataset.v),
      'set-toggle': b => setListed(b.dataset.id, b.getAttribute('aria-checked') !== 'true'),
      'set-choice': b => setListed(b.dataset.id, b.dataset.v),
      'only-changed': b => { S.onlyChanged = !S.onlyChanged; b.setAttribute('aria-pressed', String(S.onlyChanged)); render() },
      'fx-toggle': b => fxSet(b.dataset.id, b.getAttribute('aria-checked') === 'true' ? null : {}),
      'fx-flag': b => fxSet(b.dataset.id, { [b.dataset.k]: b.getAttribute('aria-checked') !== 'true' }),
      'fx-choice': b => fxSet(b.dataset.id, { [b.dataset.k]: b.dataset.v }),
      'engine-setup': () => call(() => root.api.lookEngine('setup')),
      'engine-remove': () => { if (!S.confirmRemove) { S.confirmRemove = true; return render() } S.confirmRemove = false; call(() => root.api.lookEngine('remove')) },
      desktop: b => {
        const d = S.view.desktops.find(x => x.id === b.dataset.id)
        // Effects need the engine first: take the user to the card that asks.
        if (Object.keys(d.effects).length && (S.view.engine || {}).state !== 'ready') { toast(T('errT'), T('err_engine_needed'), 'warn'); return goArea('taskbar') }
        change(doc => { const s = sysOf(doc); s.settings = { ...s.settings, ...d.settings }; doc.effects = clone(d.effects) })
      },
      'all-programs': b => change(d => { if (b.getAttribute('aria-checked') === 'true') delete d.programs; else d.programs = true }),
      state: b => { S.inactive = b.dataset.v === 'inactive'; render() },
      'mode-appsLight': b => change(d => { (d.system || (d.system = {})).appsLight = b.dataset.v === 'light' }),
      'mode-systemLight': b => change(d => { (d.system || (d.system = {})).systemLight = b.dataset.v === 'light' }),
      accent: b => change(d => { (d.system || (d.system = {})).accent = b.dataset.v }),
      'sys-toggle': b => change(d => { (d.system || (d.system = {}))[b.dataset.id] = b.getAttribute('aria-checked') !== 'true' }),
      wall: async b => {
        const mon = b.dataset.mon
        const r = await root.api.lookPickWallpaper().catch(() => null)
        if (!r || !r.ok) { if (r && r.error) toast(T('errT'), T('err_unreadable'), 'warn'); return }
        change(d => {
          const sys = d.system || (d.system = {})
          const mons = (S.view.status.current && S.view.status.current.monitors) || []
          const old = (sys.wallpaper && sys.wallpaper.items) || mons.filter(m => m.path).map(m => ({ monitor: m.id, path: m.path }))
          const items = mon === '*' ? [{ monitor: '*', path: r.path, thumb: r.thumb }] : [...old.filter(i => i.monitor !== mon && i.monitor !== '*'), { monitor: mon, path: r.path, thumb: r.thumb }]
          sys.wallpaper = { position: (sys.wallpaper && sys.wallpaper.position) || (S.view.status.current && S.view.status.current.position) || 'fill', items }
        })
      },
      'win-enabled': b => { S.inactive = false; change(d => { d.windows = { ...(d.windows || { corners: 'round' }), enabled: b.getAttribute('aria-checked') !== 'true' } }) },
      'win-toggle': b => setWindow(b.dataset.id, b.getAttribute('aria-checked') !== 'true'),
      'border-none': () => setWindow('border', (S.doc.windows || {}).border === 'none' ? undefined : 'none'),
      unset: b => setWindow(b.dataset.id, undefined),
      'transparency-on': () => call(() => root.api.lookTransparencyOn()),
      programs: () => loadPrograms(),
      exp: b => change(d => { d.experimental = b.getAttribute('aria-checked') !== 'true'; if (!d.experimental) delete d.taskbar }),
      seethrough: b => change(d => { if (b.getAttribute('aria-checked') === 'true') delete d.taskbar; else d.taskbar = { seethrough: 90 } }),
      'sched-mode': b => change(d => {
        const m = b.dataset.v, first = S.view.presets[0].id, dark = 'dark-glass'
        if (m === 'off') delete d.schedule
        else if (m === 'time') d.schedule = { mode: m, entries: [{ from: '07:00', ...variantOf(first) }, { from: '20:00', ...variantOf(dark) }] }
        else d.schedule = { mode: m, light: variantOf(first), dark: variantOf(dark) }
      }),
      'sched-add': () => change(d => { d.schedule.entries.push({ from: '12:00', ...variantOf(S.view.presets[0].id) }) }),
      'sched-del': b => change(d => { d.schedule.entries.splice(Number(b.dataset.i), 1); if (!d.schedule.entries.length) delete d.schedule }),
      'theme-save': () => themeCall(() => root.api.lookTheme('save', { name: body.querySelector('.lk-name').value || T('newTheme'), doc: clone(S.doc) })),
      'theme-import': () => themeCall(() => root.api.lookImport()),
      'theme-export': b => themeCall(() => root.api.lookExport(b.dataset.id)),
      'theme-duplicate': b => themeCall(() => root.api.lookTheme('duplicate', { id: b.dataset.id, name: T('copyOf', { name: S.view.themes.find(t => t.id === b.dataset.id).name }) })),
      'theme-delete': b => { if (S.confirmDelete !== b.dataset.id) { S.confirmDelete = b.dataset.id; return render() } S.confirmDelete = null; themeCall(() => root.api.lookTheme('delete', { id: b.dataset.id })) },
    }

    const CH = {
      accent: n => change(d => { (d.system || (d.system = {})).accent = n.value }),
      position: n => change(d => { d.system.wallpaper.position = n.value }),
      battery: n => change(d => { d.battery = n.value }),
      rule: n => setRule(n.dataset.exe, old => (n.value === 'exclude' ? { exe: n.dataset.exe, mode: 'exclude' } : n.value === 'custom' ? { exe: n.dataset.exe, mode: 'custom', windows: (old && old.windows) || { material: 'clear', opacity: 90 } } : null)),
      'rule-material': n => setRule(n.dataset.exe, old => ({ exe: n.dataset.exe, mode: 'custom', windows: { ...(old && old.windows), material: n.value } })),
      'rule-opacity': n => setRule(n.dataset.exe, old => ({ exe: n.dataset.exe, mode: 'custom', windows: { ...(old && old.windows), opacity: Number(n.value) } }), 300),
      'sched-time': n => change(d => { if (/^\d\d:\d\d$/.test(n.value)) d.schedule.entries[Number(n.dataset.i)].from = n.value }),
      'sched-theme': n => change(d => { if (n.value) { const e = d.schedule.entries[Number(n.dataset.i)]; d.schedule.entries[Number(n.dataset.i)] = { from: e.from, ...variantOf(n.value) } } }),
      'sched-variant': n => change(d => { if (n.value) d.schedule[n.dataset.i] = variantOf(n.value) }),
      seethrough: n => change(d => { d.taskbar = { seethrough: Number(n.value) } }, 300),
      'theme-rename': n => themeCall(() => root.api.lookTheme('rename', { id: n.dataset.id, name: n.value })),
    }

    host.addEventListener('click', e => {
      const b = e.target.closest('[data-act]')
      if (b && host.contains(b) && !b.disabled && ACT[b.dataset.act]) ACT[b.dataset.act](b)
    })
    // `input` moves sliders and colour pickers live; `change` covers selects and the final value.
    const onEdit = e => {
      const n = e.target, ch = n.dataset && n.dataset.ch
      if (!ch) return
      const live = n.type === 'range' || n.type === 'color'
      if (e.type === 'input' && !live) return
      if (ch === 'fx') return fxSet(n.dataset.id, { [n.dataset.k]: n.type === 'range' ? Number(n.value) : n.value }, n.type === 'range' ? 350 : 0)
      if (ch.startsWith('set-')) return setListed(ch.slice(4), Number(n.value), 350)
      if (ch.startsWith('win-')) {
        const k = ch.slice(4)
        return setWindow(k, n.type === 'range' ? Number(n.value) : n.value, live ? 350 : 0)
      }
      if (ch === 'accent' && e.type === 'input') { (S.doc.system || (S.doc.system = {})).accent = n.value; return preview(S.doc) }
      if (CH[ch]) CH[ch](n)
    }
    host.addEventListener('input', onEdit)
    host.addEventListener('change', e => { if (e.target.type !== 'range') onEdit(e) })
    // Pointing at a preset shows it on the model; leaving goes back. Nothing in Windows changes.
    const hover = e => { const b = e.target.closest('.lk-preset'); if (b && S.view && !S.view.status.pending) { const p = docOf(b.dataset.id); if (p) preview(p.doc) } }
    presetRow.addEventListener('pointerover', hover)
    presetRow.addEventListener('focusin', hover)
    const unhover = () => { if (S.view) preview(S.picked && docOf(S.picked) ? docOf(S.picked).doc : S.doc) }
    presetRow.addEventListener('pointerleave', unhover)
    presetRow.addEventListener('focusout', unhover)

    stageHost.dataset.tour = 'lk-stage'
    acts.dataset.tour = 'lk-acts'
    deskRow.dataset.tour = 'lk-desktops'
    navRow.dataset.tour = 'lk-areas'
    // The search box lives outside the re-rendered parts, so typing never loses focus.
    find.hidden = true
    find.innerHTML = `<input type="search" class="lk-name lk-search" placeholder="${esc(T('searchPh'))}" aria-label="${esc(T('searchPh'))}"><button type="button" class="lk-area" data-act="only-changed" aria-pressed="false">${esc(T('onlyChanged'))}</button>`
    const findInput = find.querySelector('input'), findChanged = find.querySelector('button')
    findInput.addEventListener('input', () => { S.query = findInput.value; render() })
    host.append(notes, stageHost, ram, deskRow, presetRow, acts, find, navRow, body, bar)
    stage = root.JylliLookStage.mount(stageHost, T)

    current = { destroy() { S.disposed = true; clearInterval(timer); clearTimeout(poll); clearTimeout(debounce); host.remove(); current = null } }
    render()
    load(true).then(() => { if (S.area === 'programs' && S.view && S.view.premium) loadPrograms() })
  }

  api.mount = mount
})(typeof window !== 'undefined' ? window : globalThis)
