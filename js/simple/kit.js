'use strict'
// What every Simple mode screen is made of: the frame (state, one click handler, clean-up), cards, choices, links to sub-pages, the
// "what will happen" question and the registry of screens. Nothing here decides what may change. Strings: LANG group `simple`.
;(function (root) {
  if (typeof document === 'undefined') return

  const T = (k, v) => root.tG('simple', k, v)
  const esc = s => root.escHtml(String(s == null ? '' : s))
  const ic = name => root.JylliIcons.svg(name)
  const btn = (act, label, o = {}) => `<button type="button" class="j-btn ${o.primary ? 'j-btn-primary' : ''} ${o.big ? 'sm-big' : ''}" data-act="${act}"${o.id != null ? ` data-id="${esc(o.id)}"` : ''}${o.off ? ' disabled' : ''}>${o.icon ? ic(o.icon) : ''}${esc(label)}</button>`
  const card = (title, text, actions, o = {}) => `<section class="sm-card ${o.cls || ''}"${o.tour ? ` data-tour="${o.tour}"` : ''}${o.sig ? ` ${root.JylliSign.attrs(o.sig)} data-sg-home` : ''}>${o.icon ? `<span class="sm-ic">${ic(o.icon)}</span>` : ''}<div class="sm-t"><h3>${esc(title)}${o.sig ? ` ${root.JylliSign.tag(o.sig)}` : ''}</h3>${text ? `<p>${esc(text)}</p>` : ''}${o.extra || ''}</div>${actions ? `<div class="sm-a">${actions}</div>` : ''}</section>`
  const size = bytes => (bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(1) + ' GB' : Math.max(1, Math.round(bytes / 1024 ** 2)) + ' MB')
  /** The plain words for a key, or null when there are none and the engine's own name has to do. */
  const plain = (key, vars) => { const L = typeof LANG !== 'undefined' ? LANG : root.LANG; return L.en.simple && key in L.en.simple ? T(key, vars) : null }
  const call = async fn => { try { return await fn() } catch (e) { return null } }
  const ask = async o => { try { await root.showConfirm(o); return true } catch (e) { return false } }
  /** Says what will happen before it happens. lines: plain strings. */
  const askList = (title, lead, lines, okText, icon) => ask({ title, body: `<p>${esc(lead)}</p>${lines.length ? `<ul class="sm-list">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}`, okText, okStyle: 'warning', icon })
  const list = lines => (lines.length ? `<ul class="sm-list">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : '')

  const premium = () => !!(root.settings && root.settings.isPremium)
  /** The one quiet label on a locked choice. Pressing it says what it means. */
  const premiumTag = id => (id ? root.JylliSign.tag(id, { word: true, press: true }) : `<button type="button" class="j-btn j-btn-sm j-btn-secondary" data-act="premium">${root.JylliSign.mark('premium', 'j-ic')}${esc(T('premium'))}</button>`)

  /**
   * One thing that can be on or off. o: { id, title, text, state: 'on'|'part'|'off'|'unknown', locked, note, on, off (button labels), tour }
   * A locked choice shows the Premium label instead of a button.
   */
  const choice = o => {
    // one-of-several rows say which is chosen on the button, so they carry no on/off label
    const state = o.state && o.offAct !== 'none' ? `<span class="sm-pill" data-s="${o.state}">${esc(T('is_' + o.state))}</span>` : ''
    const action = o.fixed ? '' : o.locked ? premiumTag(o.sig)
      : o.state === 'on' ? btn(o.offAct || 'off', o.offLabel || T('turnOff'), { id: o.id })
        : o.state === 'unknown' ? '' : btn(o.onAct || 'on', o.onLabel || T('turnOn'), { id: o.id })
    return `<section class="sm-card sm-choice"${o.tour ? ` data-tour="${o.tour}"` : ''}${o.sig ? ` data-sg-home${o.locked ? '' : ' ' + root.JylliSign.attrs(o.sig)}` : ''}><div class="sm-t"><h3>${esc(o.title)} ${o.sig && !o.locked ? root.JylliSign.tag(o.sig) + ' ' : ''}${state}</h3>${o.text ? `<p>${esc(o.text)}</p>` : ''}${o.note ? `<p class="sm-note">${esc(o.note)}</p>` : ''}</div><div class="sm-a">${action}</div></section>`
  }

  /** A link to a sub-page. */
  const tile = (page, title, text, icon) => `<button type="button" class="sm-tile" data-act="open" data-id="${page}">${ic(icon)}<span><b>${esc(title)}</b><span>${esc(text)}</span></span>${ic('chevron-right')}</button>`
  const tiles = (pages, tour) => `<div class="sm-tiles"${tour ? ` data-tour="${tour}"` : ''}>${pages.map(p => tile(p, T('v_' + p.slice(3)), T('s_' + p.slice(3)), root.JylliMode.view(p).icon)).join('')}</div>`

  const working = S => (S.busy ? `<div class="sm-working" role="status">${ic('arrows-rotate')}<span>${esc(S.busy)}</span></div>` : '')
  const loading = text => `<div class="sm-working" role="status">${ic('arrows-rotate')}<span>${esc(text)}</span></div>`
  const failed = (text, icon) => card(text, T('failedB'), btn('reload', T('retry'), { primary: true }), { icon: icon || 'triangle-exclamation' })

  /** The frame every screen shares: state, one delegated click handler, repaint, clean-up. view: { html(S), load?, acts } */
  function screen(c, page, view) {
    const el = document.createElement('div')
    el.className = 'jk jsm'
    c.appendChild(el)
    const S = { busy: null, dead: false, offs: [] }
    const sub = root.JylliMode.view(page)
    const footer = () => (sub && !sub.hub ? `<div class="sm-more"><button type="button" class="nt-link" data-act="advanced">${esc(T('moreAdvanced'))}</button></div>` : '')
    const paint = () => { if (!S.dead) el.innerHTML = view.html(S) + footer() }
    // one change at a time; the pressed screen says it is working
    const work = async (label, fn) => {
      if (S.busy) return
      S.busy = label; paint()
      try { await fn() } finally { S.busy = null; paint() }
    }
    const common = {
      open: ({ id }) => root.showPage(id),
      premium: () => root.showPage('premium'),
      reload: ctx => { if (view.load) view.load(ctx) },
      advanced: () => {
        if (page === 'sm-boost') return root.askAdvanced('dashboard')
        const tab = sub.tabs[0]
        const t = root.JylliRoutes.SECTIONS.flatMap(s => s.tabs).find(x => x.id === tab)
        return root.askAdvanced(t.page, tab)
      },
    }
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-act]')
      if (!b || b.disabled || S.busy) return
      const fn = view.acts[b.dataset.act] || common[b.dataset.act]
      if (fn) fn({ S, paint, work, id: b.dataset.id, el })
    })
    root.registerPageCleanup(page, () => { S.dead = true; S.offs.forEach(f => call(f)) })
    paint()
    if (view.load) view.load({ S, paint, work, el })
    return S
  }

  /** Result of a run, said the same way everywhere. */
  const said = (ok, extra) => root.toast(ok ? T('doneT') : T('partT'), ok ? (extra || T('doneB')) : T('failedB'), ok ? 'ok' : 'warn')
  const failedToast = why => root.toast(T('failedT'), why || T('failedB'), 'err')

  const builders = {}
  const register = (page, fn) => { builders[page] = fn }
  // The Simple builder for a page, or null when the normal one applies (Advanced mode, or a page Simple mode shows as it is).
  const builder = (settings, page) => (root.JylliMode.isSimple(settings) && builders[page]) || null

  root.JylliSimple = { register, builder }
  root.JylliSimpleKit = { T, plain, esc, ic, btn, card, size, call, ask, askList, list, choice, tile, tiles, working, loading, failed, screen, said, failedToast, premium, premiumTag }
})(typeof window !== 'undefined' ? window : globalThis)
