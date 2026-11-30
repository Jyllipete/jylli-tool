'use strict'
// Optimize > Fixes: one-off repairs. Each run says how it ended, in place; nothing is ever shown as "applied".
// List and suggestions: lib/fixes/catalog.js. Runs and their history are main's (`run-fix`, `fixes2-state`). Root carries `jk nt fx`.
;(function (root) {
  const api = { mount() {}, ago: () => null, lastLine: () => '' }
  root.JylliFixesPage = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api

  /** -> { key, n } for a past time. */
  const ago = (ts, now) => { const m = Math.floor(Math.max(0, now - ts) / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24); return d ? { key: d === 1 ? 'ago_d_1' : 'ago_d', n: d } : h ? { key: 'ago_h', n: h } : m ? { key: 'ago_m', n: m } : { key: 'ago_now', n: 0 } }
  /** The "Last run ..." line, or ''. T(key, vars) is the page's translator. */
  const lastLine = (run, now, T) => { if (!run) return ''; const how = T('st_' + run.status); if (run.ts == null) return T('ranOld', { how }); const a = ago(run.ts, now); return T('ran', { ago: T(a.key, { n: a.n }), how }) }
  api.ago = ago; api.lastLine = lastLine
  if (typeof document === 'undefined') return

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e }
  const T = (k, v) => root.tG('fixes2', k, v)
  const within = (promise, ms, fallback) => Promise.race([Promise.resolve(promise).catch(() => fallback), new Promise(r => setTimeout(() => r(fallback), ms))])
  const CAT_KEY = { gaming: 'fixCatGaming', hardware: 'fixCatHardware', system: 'fixCatSystem' }
  let current = null
  // A run that is still going keeps its state when the tab is left and opened again.
  const running = { id: null }, results = new Map()

  function mount(c) {
    if (current) current.destroy()
    const F = root.JylliFixes
    const host = el('div', 'jk nt fx')
    c.appendChild(host)
    const S = { ready: false, runs: {}, rec: [], tiers: {}, lghub: false, q: '', disposed: false, hints: {}, verdicts: null, checking: true, checkFailed: false }
    const name = id => (LANG[currentLang] && LANG[currentLang].fixNames && LANG[currentLang].fixNames[id]) || LANG.en.fixNames[id] || id
    const desc = id => root.tFixDesc(id) || ''

    const stage = el('section', 'nt-stage fx-stage')
    const banner = el('div', 'nt-banner-slot')
    const tools = el('div', 'nt-tools')
    tools.innerHTML = `<label class="nt-search" data-tour="fixes-search"><i class="fa fa-magnifying-glass" aria-hidden="true"></i><input type="search" id="fix-search-input" autocomplete="off" placeholder="${esc(root.tUI('fixSearchPlaceholder'))}" aria-label="${esc(root.tUI('fixSearchPlaceholder'))}"></label>`
    const list = el('div', 'fx-list')
    host.append(stage, banner, tools, list)
    const input = tools.querySelector('input')
    input.addEventListener('input', () => { S.q = input.value; paintList() })

    async function load() {
      // The history is quick; the PC facts come from the boot scan and the game detection, which may still be running.
      const state = await within(root.api.fixes2State(), 4000, null)
      if (S.disposed) return
      S.runs = (state && state.runs) || {}
      paint()
      // The Windows check takes a few seconds: the list waits for it briefly, and it fills in whenever it arrives.
      const checking = check()
      const [, games, settings, meta, lghub] = await Promise.all([
        within(root._bootFinished, 6000, null),
        within(root.api.detectGames(), 6000, []),
        within(root.api.loadSettings(), 4000, {}),
        within(root.api.getTweakMeta(F.FIXES.map(f => f.id)), 4000, []),
        within(root.api.checkLghub(), 6000, null),
      ])
      if (S.disposed) return
      const info = typeof sysInfo !== 'undefined' && sysInfo ? sysInfo : {}
      S.hints = { gpu: info.gpu, isWifi: !!info.isWifi, usbTweakApplied: !!settings && settings['tweak_usb-suspend'] === 'applied', games: (Array.isArray(games) ? games : []).filter(g => g.installed).map(g => g.id) }
      for (const m of Array.isArray(meta) ? meta : []) S.tiers[m.id] = m.safetyTier
      S.lghub = !!(lghub && lghub.present)
      await within(checking, 6000, null)
      if (S.disposed) return
      S.ready = true
      suggest(); paint()
    }

    const suggest = () => { S.rec = F.recommend(S.hints, S.verdicts) }
    async function check(force) {
      S.checking = true
      let r = null
      try { r = await root.api.fixes2Check({ force: !!force }) } catch (e) { r = null }
      if (S.disposed) return
      S.checking = false
      S.checkFailed = !(r && r.ok)
      S.verdicts = r && r.ok ? r.verdicts : null
      if (S.ready) { suggest(); paint() }
    }

    function paint() { if (S.disposed) return; paintStage(); paintBanner(); paintList() }

    function paintStage() {
      const n = S.rec.length, ran = F.FIXES.filter(f => S.runs[f.id]).length
      const count = state => (S.verdicts ? F.FIXES.filter(f => S.verdicts[f.id] && S.verdicts[f.id].state === state).length : 0)
      const need = count('needed'), fineN = count('fine')
      const busy = !S.ready || (S.checking && !S.verdicts)
      const title = !S.ready ? T('vLoad') : need ? T(need === 1 ? 'vNeed_1' : 'vNeed', { n: need }) : n ? T(n === 1 ? 'vRec_1' : 'vRec', { n }) : T('vNone')
      const fact = (icon, text) => `<span class="nt-fact"><i class="fa fa-${icon}" aria-hidden="true"></i>${esc(text)}</span>`
      stage.dataset.state = busy ? 'scan' : 'ready'
      stage.innerHTML = `<div class="nt-verdict" data-tone="${S.ready && need ? 'warn' : S.ready && n ? '' : 'idle'}"><div class="nt-eyebrow"><span class="nt-dot"></span>${esc(T(!S.ready ? 'eyeLoad' : S.checking ? 'eyeCheck' : S.checkFailed ? 'checkFail' : 'eyeReady'))}</div>
        <h2 class="nt-title">${esc(title)}</h2><p class="nt-lead">${esc(T('lead'))}</p>
        <div class="nt-facts-row">${fact('screwdriver-wrench', T('factTotal', { n: F.FIXES.length }))}${fineN ? fact('circle-check', T('factFine', { n: fineN })) : ''}${ran ? fact('clock-rotate-left', T('factRan', { n: ran })) : ''}</div></div>`
    }

    function paintBanner() {
      banner.innerHTML = S.lghub ? `<div class="nt-banner" data-tone="info"><span class="nt-banner-ico"><i class="fa fa-circle-info" aria-hidden="true"></i></span><span class="nt-banner-t"><b>${esc(T('lghubT'))}</b><span>${esc(T('lghubS'))}</span></span></div>` : ''
    }

    function resultHtml(id) {
      const r = results.get(id)
      if (!r) return ''
      const btn = (act, text, icon) => `<button type="button" class="nt-sec sm" data-act="${act}" data-id="${esc(id)}"><i class="fa fa-${icon}" aria-hidden="true"></i>${esc(text)}</button>`
      let tone, title, body = '', actions = ''
      if (r.restorePointRequired) { tone = 'warn'; title = T('rpT'); body = `<p>${esc(T('rpS'))}${r.guidance ? ' ' + esc(r.guidance) : ''}</p>`; actions = btn('restore', T('openRestore'), 'clock-rotate-left') }
      else if (r.ok) { tone = 'ok'; title = T('ok'); body = `<p>${esc(T('okS'))}${F.BY_ID[id].reboot ? ' <b>' + esc(T('okReboot')) + '</b>' : ''}</p>`; if (F.BY_ID[id].reboot) actions = btn('restart', T('restartNow'), 'rotate-right') }
      else if (r.partial) {
        tone = 'warn'; title = T('partial')
        const errs = (r.failures || []).map(f => f.err).filter(Boolean).slice(0, 3)
        body = `<p>${esc(T('partialS'))}</p><ul>${(errs.length ? errs : [r.error || T('unknownErr')]).map(x => `<li>${esc(String(x).slice(0, 240))}</li>`).join('')}</ul>`
        actions = btn('log', T('openLog'), 'terminal') + (F.BY_ID[id].reboot ? btn('restart', T('restartNow'), 'rotate-right') : '')
      } else { tone = 'bad'; title = T('failed'); body = `<p>${esc(r.error ? String(r.error).slice(0, 300) : T('unknownErr'))}</p>`; actions = btn('log', T('openLog'), 'terminal') }
      return `<div class="fx-result" data-tone="${tone}" role="${tone === 'bad' ? 'alert' : 'status'}"><b>${esc(title)}</b>${body}${actions ? `<div class="fx-result-a">${actions}</div>` : ''}</div>`
    }

    /** What the read-only check saw for this fix, in one line. */
    function checkLine(id) {
      const x = S.verdicts && S.verdicts[id]
      if (!x) return ''
      if (x.why === 'unread') return `<span class="fx-chk" data-st="unknown"><i class="fa fa-circle-question" aria-hidden="true"></i>${esc(T('chkNone'))}</span>`
      const key = x.state === 'needed' ? 'chkNeeded' : x.state === 'fine' ? 'chkFine' : 'chkInfo'
      const icon = x.state === 'needed' ? 'triangle-exclamation' : x.state === 'fine' ? 'circle-check' : 'circle-question'
      return `<span class="fx-chk" data-st="${esc(x.state)}"><i class="fa fa-${icon}" aria-hidden="true"></i>${esc(T(key, { why: T('chk_' + x.why, x.vars) }))}</span>`
    }

    function rowHtml(f, why) {
      const n = name(f.id), busy = running.id === f.id, locked = !!running.id
      const tags = []
      if (why) tags.push(`<span class="nt-chip-s rec"><i class="fa fa-star" aria-hidden="true"></i>${esc(T('why_' + why))}</span>`)
      if (f.reboot) tags.push(`<span class="nt-chip-s"><i class="fa fa-rotate-right" aria-hidden="true"></i>${esc(T('tagReboot'))}</span>`)
      if (S.tiers[f.id] >= 2) tags.push(`<span class="nt-chip-s"><i class="fa fa-shield-halved" aria-hidden="true"></i>${esc(T('tagRp'))}</span>`)
      const last = lastLine(S.runs[f.id], Date.now(), T)
      return `<li class="fx-row fix-card" id="fix-card-${esc(f.id)}">
        <span class="fx-ico" aria-hidden="true"><i class="fa fa-${f.icon}"></i></span>
        <div class="fx-main"><h4>${esc(n)}</h4><p>${esc(desc(f.id))}</p>${checkLine(f.id)}<div class="fx-tags">${tags.join('')}</div>${last ? `<span class="fx-last" data-st="${esc(S.runs[f.id].status)}">${esc(last)}</span>` : ''}</div>
        <button type="button" class="nt-sec sm fx-run" id="fix-btn-${esc(f.id)}" data-act="run" data-id="${esc(f.id)}" aria-label="${esc(T('runA', { name: n }))}"${locked ? ' aria-disabled="true"' : ''}><i class="fa fa-${busy ? 'circle-notch fa-spin' : 'play'}" aria-hidden="true"></i><span>${esc(T(busy ? 'running' : S.runs[f.id] ? 'again' : 'run'))}</span></button>
        ${resultHtml(f.id)}</li>`
    }

    function paintList() {
      if (S.disposed) return
      if (!S.ready) { list.innerHTML = root.JylliTab.skeleton('row', 6); return }
      const focus = list.contains(document.activeElement) ? { act: document.activeElement.dataset.act, id: document.activeElement.dataset.id } : null
      const words = S.q.toLowerCase().split(/\s+/).filter(Boolean)
      const hit = f => { const hay = (name(f.id) + ' ' + desc(f.id) + ' ' + f.id).toLowerCase(); return words.every(w => hay.includes(w)) }
      const recIds = new Map(S.rec.map(r => [r.id, r.why]))
      const section = (key, title, sub, icon, fixes) => (fixes.length ? `<section class="fx-cat fix-cat-${key}"><header><h3><i class="fa fa-${icon}" aria-hidden="true"></i>${esc(title)}</h3>${sub ? `<p>${esc(sub)}</p>` : ''}</header><ul class="fx-rows">${fixes.map(f => rowHtml(f, recIds.get(f.id))).join('')}</ul></section>` : '')
      const html = section('rec', T('recT'), T('recS'), 'star', S.rec.map(r => F.BY_ID[r.id]).filter(hit)) +
        F.CATS.map(cat => section(cat.id, root.tUI(CAT_KEY[cat.id]), '', cat.icon, F.FIXES.filter(f => f.cat === cat.id && !recIds.has(f.id) && hit(f)))).join('')
      list.innerHTML = html
      if (!html) list.appendChild(root.JylliTab.noMatch(S.q, () => { S.q = ''; input.value = ''; paintList(); input.focus() }))
      if (focus && focus.id) {
        const n = list.querySelector(`[data-act="${focus.act}"][data-id="${focus.id}"]`) || list.querySelector(`#fix-btn-${focus.id}`)
        if (n) n.focus({ preventScroll: true })
      }
    }

    const ask = async (o) => { try { await root.showConfirm(o); return true } catch (e) { return false } }

    async function run(id) {
      const f = F.BY_ID[id]
      if (!f || running.id) return
      if (f.lghub && S.lghub && !(await ask({ title: T('lghubT'), body: esc(T('lghubS')), okText: T('lghubGo'), okStyle: 'warning', icon: 'fa-triangle-exclamation' }))) return
      if (f.confirm && !(await ask({ title: T('confirmT', { name: name(id) }), body: esc(T('confirm_' + id)), okText: T('run'), okStyle: 'warning', icon: 'fa-screwdriver-wrench' }))) return
      if (running.id) return
      running.id = id; results.delete(id)
      paintList()
      let r = null
      try { r = await root.api.runFix(id) } catch (e) { r = { ok: false, error: String((e && e.message) || e) } }
      running.id = null
      results.set(id, r || { ok: false })
      const tone = r && r.ok ? 'ok' : r && (r.partial || r.restorePointRequired) ? 'warn' : 'err'
      root.toast(T(r && r.ok ? 'ok' : r && r.restorePointRequired ? 'rpT' : r && r.partial ? 'partial' : 'failed'), name(id), tone)
      // the tab may have been left and reopened while Windows worked: the visible page repaints
      if (current) current.refresh()
    }

    async function restart() {
      if (!(await ask({ title: T('restartT'), body: esc(T('restartB')), okText: T('restartNow'), okStyle: 'warning', icon: 'fa-rotate-right' }))) return
      let r = null
      try { r = await root.api.runFix('reboot-now') } catch (e) { r = null }
      root.toast(T(r && r.ok ? 'restarting' : 'restartFail'), '', r && r.ok ? 'info' : 'err')
    }

    host.addEventListener('click', e => {
      const b = e.target.closest('[data-act]')
      if (!b || b.getAttribute('aria-disabled') === 'true') return
      if (b.dataset.act === 'run') run(b.dataset.id)
      else if (b.dataset.act === 'restart') restart()
      else if (b.dataset.act === 'restore') root.showPage('restore-points')
      else if (b.dataset.act === 'log') root.toggleLogPane()
    })

    async function refresh() {
      const state = await within(root.api.fixes2State(), 4000, null)
      if (S.disposed) return
      if (state && state.runs) S.runs = state.runs
      paintStage(); paintList()
      check(true)
    }

    function destroy() {
      if (S.disposed) return
      S.disposed = true
      host.remove()
      if (current && current.destroy === destroy) current = null
    }
    paint()
    load()
    current = { destroy, refresh }
    return current
  }

  api.mount = mount
})(typeof window !== 'undefined' ? window : globalThis)
