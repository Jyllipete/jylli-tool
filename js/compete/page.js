'use strict'
// Competitive Mode, its own page under Gaming: pick one game, see exactly what will change, press Start, watch it, read the result.
// The engine is lib/compete (main.js `// ─── Competitive Mode`); the pure parts are js/compete/pure.js, the markup js/compete/views.js.
// Premium rows lock inline; main enforces the tier. Nothing here animates while a game runs: the live view draws once a second, and
// main sends nothing while the window is hidden.
;(function (root) {
  const U = root.JylliCompetePure
  const V = root.JylliCompeteViews
  const T = (k, v) => tG('compete', k, v)

  function mount(host) {
    const st = { games: [], selected: null, opts: U.normalize(), session: { state: 'idle' }, ended: null, premium: false, cores: { kinds: [], logical: 0, cpus: [] },
      query: '', open: false, hi: 0, saved: {}, results: {}, preview: null, live: null, loaded: false, error: null }
    const offs = []
    let river = null, previewRun = 0, dead = false
    host.innerHTML = ''
    const sec = document.createElement('section')
    sec.className = 'cp'; sec.id = 'cp-root'
    host.appendChild(sec)

    const busy = () => st.session.state !== 'idle'
    const live = () => st.session.state === 'running' && st.session.armed !== false
    const gameById = id => st.games.find(g => g.id === id) || null
    const optsFor = id => U.normalize(Object.assign({}, st.saved[id] || {}))
    const $ = s => sec.querySelector(s)

    /** Everything is redrawn on a change of state; the live numbers are patched in place (paintLive). */
    function render() {
      if (dead) return
      const open = new Set([...sec.querySelectorAll('details[open]')].map(d => d.closest('[data-row]').dataset.row))
      const focus = focusKey()
      if (river) { river.destroy(); river = null }
      sec.innerHTML = V.stage(st) + (live() ? V.liveBody(st) : '') + V.result(st) + V.plan(st)
      for (const id of open) { const d = sec.querySelector(`[data-row="${id}"] details`); if (d) d.open = true }
      if (live() && root.JylliPulseRiverView) river = root.JylliPulseRiverView.mount($('#cp-river'), { mode: 'live' })
      wire()
      paintLive()
      if (root.JylliArt) root.JylliArt.fill(sec)
      if (focus) { const el = sec.querySelector(focus); if (el && !el.disabled) el.focus({ preventScroll: true }) }
    }
    /** A selector for the focused control, so a redraw does not throw the keyboard back to the top of the page. */
    function focusKey() {
      const el = document.activeElement
      if (!el || !sec.contains(el)) return null
      if (el.id) return '#' + el.id
      for (const k of ['level', 'preset', 'cpu', 'row']) if (el.dataset[k] != null) return `[data-${k}="${el.dataset[k]}"]`
      return null
    }

    function paintLive() {
      const l = st.live
      if (!live() || !l) return
      const set = (id, v) => { const el = $(id); if (el) el.textContent = v }
      const f = l.fps
      set('#cp-m-fps', f ? Math.round(f.avg) : '–')
      set('#cp-m-low1', f ? Math.round(f.low1) : '–')
      set('#cp-m-delay', l.delayMs > 0 ? l.delayMs.toFixed(1) : '–')
      if (l.limiter && st.session.recording !== false) set('#cp-limiter', T(l.fresh ? 'lim_' + l.limiter.id : 'waitFrames'))
      if (river && root.JylliPulseRiverView) river.update(root.JylliPulseRiverView.fromLive(l))
      const g = $('#cp-guard'); if (g) g.innerHTML = V.guardBody(st)
      const p = $('#cp-proof'); if (p) p.innerHTML = V.proofBody(st)
    }

    async function loadPreview() {
      const id = st.selected, run = ++previewRun
      if (!id || busy()) return
      const r = await api.competePreview({ gameId: id, opts: U.requestOpts(st.opts) }).catch(() => null)
      if (dead || run !== previewRun || !r || !r.ok || st.selected !== id) return
      st.preview = Object.assign({ id }, r)
      if (!busy()) render()
    }

    function choose(id) {
      st.selected = id; st.open = false; st.query = ''; st.error = null; st.ended = null
      st.opts = optsFor(id)
      render()
      loadPreview()
    }

    function changed() {
      if (st.selected) st.saved[st.selected] = Object.assign({}, st.opts)
      render()
      loadPreview()
    }

    function wire() {
      const input = $('#cp-input')
      if (input) {
        input.onfocus = () => { if (!busy() && !st.open) { st.open = true; st.query = ''; st.hi = 0; showList() } }
        input.oninput = () => { st.query = input.value; st.hi = 0; st.open = true; showList() }
        input.onkeydown = e => {
          const found = U.filterGames(st.games, st.query)
          if (e.key === 'ArrowDown') { e.preventDefault(); st.open = true; st.hi = Math.min(found.length - 1, st.hi + 1); showList() }
          else if (e.key === 'ArrowUp') { e.preventDefault(); st.hi = Math.max(0, st.hi - 1); showList() }
          else if (e.key === 'Enter' && st.open) { const g = found[st.hi]; if (g) { e.preventDefault(); choose(g.id) } }
          else if (e.key === 'Escape' && st.open) { e.stopPropagation(); closeList() }
        }
        input.onblur = () => setTimeout(() => { if (st.open && !(document.activeElement && document.activeElement.id === 'cp-input')) closeList() }, 120)
      }
      const caret = $('#cp-caret'); if (caret) caret.onmousedown = e => { e.preventDefault(); if (busy()) return; if (st.open) closeList(); else if (input) input.focus() }
      const go = $('#cp-go'); if (go) go.onclick = () => (busy() ? stop() : start())
      const br = $('#cp-browse'); if (br) br.onclick = async () => {
        const r = await api.competeBrowse().catch(() => null)
        if (!r || !r.ok) return
        if (!gameById(r.id)) st.games.unshift({ id: r.id, name: r.name, source: 'custom' })
        choose(r.id)
      }
      const rs = $('#cp-rescan'); if (rs) rs.onclick = () => load(true)
      const reset = $('#cp-reset'); if (reset) reset.onclick = () => { st.opts = U.normalize(); changed() }
      const sc = $('#cp-shortcut'); if (sc) sc.onclick = async () => {
        if (!st.premium) { root.JylliSign.show('compete'); return }
        const r = await api.competeShortcut(st.selected).catch(() => null)
        toast(T('title'), r && r.ok ? T('shortcutDone') : T('shortcutFail'), r && r.ok ? 'ok' : 'warn')
      }
      const hist = $('#cp-hist'); if (hist) hist.onclick = e => { e.preventDefault(); showPage('changelog') }
      sec.querySelectorAll('[data-row].cp-locked').forEach(r => { r.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); root.JylliSign.show('compete') } } })
      sec.querySelectorAll('input[data-opt]').forEach(i => { i.onchange = () => { st.opts[i.dataset.opt] = i.checked; changed() } })
      sec.querySelectorAll('select[data-opt]').forEach(s => { s.onchange = () => { st.opts[s.dataset.opt] = s.value; changed() } })
      sec.querySelectorAll('[data-level]').forEach(b => {
        b.onclick = () => { st.opts.graphics = b.dataset.level; changed() }
        b.onkeydown = e => {
          const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
          if (!step) return
          e.preventDefault()
          const n = U.LEVELS.length
          st.opts.graphics = U.LEVELS[(U.LEVELS.indexOf(st.opts.graphics) + step + n) % n]
          changed()
          const next = $(`[data-level="${st.opts.graphics}"]`); if (next) next.focus({ preventScroll: true })
        }
      })
      sec.querySelectorAll('input[data-cpu]').forEach(i => { i.onchange = () => {
        const set = new Set(st.opts.customCpus); i.checked ? set.add(Number(i.dataset.cpu)) : set.delete(Number(i.dataset.cpu))
        st.opts.customCpus = [...set].sort((a, b) => a - b); changed() } })
      sec.querySelectorAll('[data-preset]').forEach(b => { b.onclick = () => { st.opts.customCpus = U.presetCpus(b.dataset.preset, st.cores.cpus); changed() } })
    }

    function showList() {
      const l = $('#cp-list'), input = $('#cp-input')
      if (!l) return
      l.hidden = false; l.innerHTML = V.list(st)
      if (input) input.setAttribute('aria-expanded', 'true')
      l.querySelectorAll('.cp-opt').forEach(el => { el.onmousedown = e => { e.preventDefault(); choose(el.dataset.id) } })
      const h = l.querySelector('.cp-hi'); if (h && h.scrollIntoView) h.scrollIntoView({ block: 'nearest' })
      if (root.JylliArt) root.JylliArt.fill(l)
    }
    function closeList() {
      st.open = false; st.query = ''
      const l = $('#cp-list'), input = $('#cp-input')
      if (l) l.hidden = true
      if (input) { input.setAttribute('aria-expanded', 'false'); const sel = gameById(st.selected); input.value = sel ? sel.name : '' }
    }

    async function start() {
      if (!st.selected || busy()) return
      st.error = null; st.ended = null; st.live = null
      st.session = { state: 'waiting', gameId: st.selected, name: (gameById(st.selected) || {}).name, steps: V.stepsOf(st).map(s => Object.assign({}, s)) }
      render()
      const r = await api.competeStart({ gameId: st.selected, opts: U.requestOpts(st.opts) }).catch(() => ({ ok: false, error: 'launch-failed' }))
      if (!r || !r.ok) {
        st.session = { state: 'idle' }
        st.error = r && r.error === 'stopped' ? null : { busy: 'e_busy', 'unknown-game': 'e_unknown', 'cannot-launch': 'e_cannot' }[r && r.error] || 'e_launch'
        render()
      }
    }
    async function stop() { st.session = Object.assign({}, st.session, { state: 'ending' }); render(); await api.competeStop().catch(() => {}) }

    async function load(refresh) {
      const [g, s] = await Promise.all([api.competeGames({ refresh: !!refresh }).catch(() => null), api.competeState().catch(() => null)])
      if (dead) return
      if (g && g.ok) { const keep = st.games.filter(x => x.source === 'custom' && !g.games.some(y => y.id === x.id)); st.games = g.games.concat(keep) }
      st.loaded = true
      if (s) {
        st.premium = !!s.premium; st.cores = s.cores || st.cores; st.saved = s.opts || {}; st.results = s.results || {}
        st.session = s.state && s.state !== 'idle' ? s : { state: 'idle' }
        if (!st.selected) { const pick = s.last && st.games.some(x => x.id === s.last) ? s.last : st.games.length ? st.games[0].id : null; st.selected = pick }
      }
      if (st.session.state !== 'idle' && st.session.gameId) st.selected = st.session.gameId
      if (st.selected) st.opts = optsFor(st.selected)
      render()
      loadPreview()
    }

    offs.push(api.onCompeteState(s => {
      const was = st.session.state
      st.session = s && s.state ? s : { state: 'idle' }
      if (st.session.state !== 'idle') { st.ended = null; if (st.session.gameId) st.selected = st.session.gameId; if (was === 'idle') st.opts = optsFor(st.selected) }
      render()
    }))
    offs.push(api.onCompeteEnded(r => {
      st.ended = r; st.live = null; st.preview = null
      if (r && r.played) st.results[r.gameId] = r
      render(); loadPreview()
    }))
    if (api.onCompeteLive) offs.push(api.onCompeteLive(l => { st.live = l; paintLive() }))
    if (api.onCompeteGfx) offs.push(api.onCompeteGfx(g => {
      for (const r of [st.ended, ...Object.values(st.results)]) if (r && r.graphics && r.graphics.state === 'pending') r.graphics = g
      render(); loadPreview()
    }))
    render(); load(false)

    /** Another page hands a game over: select it here. */
    function select(id) {
      if (busy() || !id) return
      if (!gameById(id) && String(id).startsWith('custom:')) st.games.unshift({ id, name: String(id).slice(7).split(/[\\/]/).pop().replace(/\.exe$/i, ''), source: 'custom' })
      if (!gameById(id)) return
      choose(id)
    }
    const panel = { destroy() { dead = true; if (river) river.destroy(); offs.forEach(f => { try { typeof f === 'function' && f() } catch {} }); if (mounted === panel) mounted = null }, select }
    mounted = panel
    return panel
  }

  // Home and Games ask for a game before the page exists or before its game list has loaded: remember it until both are there.
  let mounted = null, wanted = null
  function request(id) {
    wanted = id
    const tryNow = left => {
      if (wanted !== id) return
      if (mounted) mounted.select(id)
      if (left) setTimeout(() => tryNow(left - 1), 500)
      else wanted = null
    }
    setTimeout(() => tryNow(3), 250)
  }
  /** Opens the page (its Simple-mode twin there) with a game selected. */
  function open(id) {
    showPage(root.JylliMode && root.JylliMode.isSimple(settings) ? 'sm-compete' : 'compete')
    if (id) request(id)
  }

  const api2 = { mount, request, open }
  root.JylliCompetePage = api2
  if (typeof module !== 'undefined' && module.exports) module.exports = api2
})(typeof window !== 'undefined' ? window : globalThis)
