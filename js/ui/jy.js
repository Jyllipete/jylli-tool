// Design 5 component layer (spec section 6). Render functions return HTML strings built only from escaped
// text and the generated icon sprite (js/icons.js); behaviours bind to the rendered markup. Colours come from
// the --j-* tokens (css/theme.css), so nothing here knows a theme. No inline style attributes.
// Safety friction (typed confirm, hold, Premium lock) keeps the strictness of the code it replaces: the
// word, the hold time and the lock are passed in by the caller, never defaulted to something weaker.
;(function (root) {
  'use strict'
  const C = root.JylliControls || (typeof require === 'function' ? require('./controls.js') : null)
  const I = root.JylliIcons || (typeof require === 'function' ? require('../icons.js') : null)

  // component-owned strings, Finnish first
  const STR = {
    fi: { exact: 'Tarkka muutos', hide: 'Piilota', undoable: 'Peruttavissa', readBack: 'Luettu takaisin', verified: 'Varmistettu', restart: 'Vaatii uudelleenkäynnistyksen', premium: 'Premium', example: 'Esimerkki', notMeasured: 'Ei mitattu', stale: 'Vanhentunut', drifted: 'Windows palautti tämän', locked: 'Premium-ominaisuus', unavailable: 'Ei käytettävissä', staged: 'Odottaa tarkistusta', applying: 'Otetaan käyttöön…', failed: 'Epäonnistui', needsRestart: 'Käynnistä uudelleen, niin muutos tulee voimaan', riskLow: 'Turvallinen', riskMedium: 'Kohtalainen', riskExpert: 'Asiantuntija', typeToConfirm: 'Vahvista kirjoittamalla {w}', mismatch: 'Teksti ei täsmää', matched: 'Valmis', hold: 'Pidä painettuna', undo: 'Kumoa', close: 'Sulje', cancel: 'Peruuta', loading: 'Ladataan…', retry: 'Yritä uudelleen', before: 'Ennen', after: 'Jälkeen', key: 'Avain', value: 'Arvo', evidence: 'Peruste' },
    en: { exact: 'Exact change', hide: 'Hide', undoable: 'Undoable', readBack: 'Read back', verified: 'Verified', restart: 'Needs a restart', premium: 'Premium', example: 'Example', notMeasured: 'Not measured', stale: 'Stale', drifted: 'Windows changed this back', locked: 'Premium feature', unavailable: 'Not available', staged: 'Waiting for review', applying: 'Applying…', failed: 'Failed', needsRestart: 'Restart to finish this change', riskLow: 'Safe', riskMedium: 'Medium', riskExpert: 'Expert', typeToConfirm: 'Type {w} to confirm', mismatch: 'The text does not match', matched: 'Ready', hold: 'Hold to apply', undo: 'Undo', close: 'Close', cancel: 'Cancel', loading: 'Loading…', retry: 'Try again', before: 'Before', after: 'After', key: 'Key', value: 'Value', evidence: 'Evidence' },
  }
  function lang() { const l = (root.currentLang || (root.document && root.document.documentElement.lang) || 'fi').slice(0, 2); return l === 'en' ? 'en' : 'fi' }
  const S = (k, v) => String(STR[lang()][k] || STR.en[k] || k).replace(/\{(\w+)\}/g, (_, n) => (v && v[n] != null ? v[n] : ''))

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const attrs = a => Object.entries(a || {}).filter(([, v]) => v !== false && v != null).map(([k, v]) => {
    if (!/^(data-[a-z0-9-]+|aria-[a-z]+|id|name|type|title|role|tabindex|value|href|for|placeholder|autocomplete|spellcheck|disabled|hidden|max)$/.test(k)) throw new Error('jy: attribute not allowed: ' + k)
    return v === true ? ' ' + k : ` ${k}="${esc(v)}"`
  }).join('')
  const icon = (n, o) => (I ? I.svg(n, o) : '')
  const TONES = ['ok', 'warn', 'danger', 'info', 'accent', 'neutral']
  const tone = t => (TONES.includes(t) ? t : null)
  const STATE_ICON = { ok: 'checkmark_circle', warn: 'warning', danger: 'error_circle', info: 'info' }

  // ── controls
  function button(o) {
    o = o || {}
    const v = ['primary', 'subtle', 'danger', 'ink'].includes(o.variant) ? o.variant : null
    const cls = 'jy-btn' + (o.size === 'lg' ? ' lg' : '') + (o.iconOnly ? ' icon-only' : '') + (o.force ? ' is-' + o.force : '')
    const inner = (o.busy ? '<span class="jy-spin" aria-hidden="true"></span>' : o.icon ? icon(o.icon, { cls: 'sm' }) : '') + (o.iconOnly ? '' : `<span>${esc(o.label)}</span>`)
    return `<button${attrs({ type: 'button', 'data-variant': v, 'data-act': o.act, 'aria-label': o.iconOnly ? o.label : null, title: o.iconOnly ? o.label : o.title, disabled: !!o.disabled, 'aria-busy': o.busy ? 'true' : null })} class="${cls}">${inner}</button>`
  }

  // state: on | off | mixed | locked | drifted | unavailable | busy
  function toggle(o) {
    o = o || {}
    const st = o.state || (o.on ? 'on' : 'off')
    const checked = st === 'mixed' ? 'mixed' : st === 'on' || (st === 'busy' && o.on) || (st === 'locked' && o.on) ? 'true' : 'false'
    const dis = st === 'locked' || st === 'unavailable'
    const sw = C.sw({ on: checked === 'true', mixed: checked === 'mixed', locked: st === 'locked', disabled: dis, busy: st === 'busy', label: o.label, cls: o.force ? 'is-' + o.force : '', attrs: { 'data-act': o.act, 'data-state': st } })
    const note = st === 'drifted' ? `<span class="jy-switch-note" data-tone="warn">${icon('warning', { cls: 'sm' })}${esc(o.reason || S('drifted'))}</span>`
      : st === 'unavailable' ? `<span class="jy-switch-note">${esc(o.reason || S('unavailable'))}</span>`
      : st === 'locked' ? `<span class="jy-switch-note">${icon('lock_closed', { cls: 'sm' })}${esc(S('locked'))}</span>` : ''
    return `<span class="jy-switch">${note}${sw}</span>`
  }

  function checkbox(o) {
    o = o || {}
    return `<label class="jy-cb">${C.check({ on: o.checked, mixed: o.mixed, disabled: o.disabled, attrs: { name: o.name, 'data-act': o.act } })}<span>${esc(o.label)}</span></label>`
  }

  function segmented(items, active, o) {
    return `<div class="jy-seg" role="group"${attrs({ 'aria-label': o && o.label, 'data-act': o && o.act })}>` + items.map(i => `<button${attrs({ type: 'button', 'data-id': i.id, 'aria-pressed': i.id === active ? 'true' : 'false' })}>${esc(i.label)}</button>`).join('') + '</div>'
  }

  function tabs(items, active, o) {
    return `<div class="jy-tabs" role="tablist"${attrs({ 'aria-label': o && o.label })}>` + items.map(i => `<button${attrs({ type: 'button', role: 'tab', 'data-id': i.id, 'aria-selected': i.id === active ? 'true' : 'false' })} class="jy-tab">${i.icon ? icon(i.icon, { cls: 'sm' }) : ''}<span>${esc(i.label)}</span>${i.count != null ? `<span class="jy-count">${esc(i.count)}</span>` : ''}${i.premium ? chip({ kind: 'premium' }) : ''}</button>`).join('') + '</div>'
  }

  function index(items, active) {
    return '<nav class="jy-index">' + items.map(i => `<a${attrs({ href: '#' + i.id, 'aria-current': i.id === active ? 'true' : null })}>${esc(i.label)}${i.count != null ? `<span class="jy-count">${esc(i.count)}</span>` : ''}</a>`).join('') + '</nav>'
  }

  // state: default | error | disabled
  function field(o) {
    o = o || {}
    const st = o.error ? 'error' : o.disabled ? 'disabled' : null
    return `<label class="jy-field"${attrs({ 'data-state': st })}>${o.label ? `<span class="jy-label">${esc(o.label)}</span>` : ''}<span class="jy-input${o.force ? ' is-' + o.force : ''}">${o.icon ? icon(o.icon, { cls: 'sm' }) : ''}<input${attrs({ type: o.type || 'text', name: o.name, value: o.value, placeholder: o.placeholder, autocomplete: 'off', spellcheck: 'false', disabled: !!o.disabled, 'aria-invalid': o.error ? 'true' : null, 'data-act': o.act })}>${o.kbd ? `<kbd>${esc(o.kbd)}</kbd>` : ''}</span>${o.error || o.hint ? `<span class="jy-field-msg">${esc(o.error || o.hint)}</span>` : ''}</label>`
  }
  const search = o => field(Object.assign({ icon: 'search', type: 'search' }, o))

  // kind: risk-low | risk-medium | risk-expert | restart | premium | example, else tone + icon + text
  function chip(o) {
    o = o || {}
    const K = { 'risk-low': ['ok', 'shield_checkmark', S('riskLow')], 'risk-medium': ['warn', 'warning', S('riskMedium')], 'risk-expert': ['danger', 'error_circle', S('riskExpert')], restart: ['info', 'arrow_sync', S('restart')], premium: ['accent', 'premium', S('premium')], example: [null, 'info', S('example')] }
    const k = K[o.kind]
    const t = k ? k[0] : tone(o.tone), ic = k ? k[1] : o.icon || STATE_ICON[o.tone], txt = o.text || (k && k[2]) || ''
    return `<span class="jy-chip"${attrs({ 'data-tone': t, 'data-kind': o.kind === 'example' ? 'example' : null, title: o.title })}>${ic ? icon(ic, { cls: 'sm' }) : ''}${esc(txt)}</span>`
  }

  function navItem(o) {
    o = o || {}
    return `<button${attrs({ type: 'button', 'data-page': o.id, 'aria-current': o.current ? 'page' : null, title: o.collapsed ? o.label : null })} class="jy-nav${o.child ? ' child' : ''}${o.collapsed ? ' collapsed' : ''}${o.force ? ' is-' + o.force : ''}">${o.child ? '' : icon(o.icon, { filled: !!o.current })}<span>${esc(o.label)}</span>${o.count ? `<span class="jy-count">${esc(o.count)}</span>` : ''}</button>`
  }

  // ── tweak row (spec 6.1)
  // state: off | on | drifted | locked | unavailable | staged | applying | failed | restart
  function tweakRow(o) {
    o = o || {}
    const st = o.state || 'off'
    const ctl = o.control != null ? o.control : toggle({
      label: o.title, act: o.act,
      state: st === 'on' || st === 'restart' ? 'on' : st === 'applying' ? 'busy' : st === 'locked' ? 'locked' : st === 'unavailable' ? 'unavailable' : st === 'drifted' ? 'drifted' : 'off',
      on: st === 'applying' ? !!o.on : undefined, reason: st === 'unavailable' ? o.reason : st === 'drifted' ? o.reason : null,
    })
    const meta = [o.risk ? chip({ kind: 'risk-' + o.risk }) : '', o.restart ? chip({ kind: 'restart' }) : '', o.premium ? chip({ kind: 'premium' }) : '', o.example ? chip({ kind: 'example' }) : '', st === 'staged' ? chip({ tone: 'accent', icon: 'clock', text: S('staged') }) : ''].join('')
    const ex = o.exact && o.exact.length
    const id = 'jyx-' + String(o.id || o.title || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 40)
    const exact = ex ? `<button type="button" class="jy-more"${attrs({ 'aria-expanded': o.open ? 'true' : 'false', 'aria-controls': id, 'data-act': 'jy-exact' })}>${icon('chevron_right')}<span>${esc(S('exact'))}</span></button>` : ''
    const table = ex ? `<div class="jy-exact"${attrs({ id, hidden: !o.open })}><table>${o.exact.map(r => `<tr><td>${esc(r.label)}</td><td><span class="jy-mono">${esc(r.path)}</span>${r.before != null || r.after != null ? `<br><span class="jy-mono">${esc(r.before)}</span><span class="arrow">→</span><span class="jy-mono after">${esc(r.after)}</span>` : ''}</td></tr>`).join('')}</table></div>` : ''
    const foot = []
    if (st === 'failed') foot.push(`<span data-tone="danger">${icon('error_circle')}${esc(o.reason || S('failed'))}</span>`)
    if (st === 'restart') foot.push(`<span data-tone="warn">${icon('arrow_sync')}${esc(S('needsRestart'))}</span>`)
    if (st === 'applying') foot.push(`<span>${esc(S('applying'))}</span>`)
    if (o.undoable) foot.push(`<span data-tone="ok">${icon('arrow_undo')}${esc(S('undoable'))}</span>`)
    if (o.verified) foot.push(`<span data-tone="ok">${icon('checkmark_circle')}${esc(S('verified'))}</span>`)
    if (o.evidence) foot.push(`<span>${esc(S('evidence'))}: ${esc(o.evidence)}</span>`)
    if (o.when) foot.push(`<span>${esc(o.when)}</span>`)
    return `<div class="jy-tw"${attrs({ 'data-state': st, 'data-id': o.id })}>
      <span class="jy-icon-tile"${attrs({ 'data-tone': st === 'locked' || st === 'unavailable' ? 'neutral' : st === 'drifted' ? 'warn' : st === 'failed' ? 'danger' : null })}>${icon(o.icon || 'options')}</span>
      <div class="jy-tw-title">${esc(o.title)}</div>
      <div class="jy-tw-ctl">${ctl}</div>
      <div class="jy-tw-desc">${esc(o.desc)}</div>
      ${meta || exact ? `<div class="jy-tw-meta">${meta}${exact}</div>` : ''}
      ${table}
      ${foot.length ? `<div class="jy-tw-foot">${foot.join('')}</div>` : ''}
    </div>`
  }

  // ── feedback
  function banner(o) {
    o = o || {}
    const t = tone(o.tone) || 'info'
    return `<div class="jy-banner"${attrs({ 'data-tone': t, role: t === 'danger' || t === 'warn' ? 'alert' : 'status' })}>${icon(o.icon || STATE_ICON[t] || 'info')}<div class="jy-grow">${o.title ? `<b>${esc(o.title)}</b> ` : ''}<span class="jy-t2">${esc(o.text)}</span></div>${o.action ? button(o.action) : ''}</div>`
  }

  function card(o) {
    o = o || {}
    return `<section class="jy-card"${attrs({ 'data-id': o.id })}>${o.title ? `<div class="jy-section-h"><h3 class="jy-h3 jy-grow">${esc(o.title)}</h3>${o.action ? button(Object.assign({ variant: 'subtle' }, o.action)) : ''}</div>` : ''}${o.body || ''}</section>`
  }

  // tone: warn | danger. body is pre-rendered HTML from these helpers or esc()'d text.
  function dialog(o) {
    o = o || {}
    const t = o.tone === 'danger' ? 'danger' : o.tone === 'warn' ? 'warn' : null
    const items = o.items && o.items.length ? `<ul>${o.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''
    return `<div class="jy-dialog${o.inline ? ' inline' : ''}" role="${t ? 'alertdialog' : 'dialog'}" aria-modal="true"${attrs({ 'data-tone': t, 'aria-labelledby': o.id ? o.id + '-t' : null })}>
      <div class="jy-dialog-bd"><h3 class="jy-h3"${attrs({ id: o.id ? o.id + '-t' : null })}>${t ? icon(t === 'danger' ? 'error_circle' : 'warning') : ''}${esc(o.title)}</h3><div class="jy-t2">${esc(o.text)}</div>${items}${o.body || ''}</div>
      <div class="jy-dialog-ft">${button({ label: o.cancel || S('cancel'), act: 'jy-cancel' })}${o.confirmHtml || button({ label: o.confirm, variant: t === 'danger' ? 'danger' : 'primary', act: 'jy-confirm', disabled: !!o.confirmDisabled })}</div>
    </div>`
  }

  // The caller passes the exact word (tier3ConfirmWord: CONFIRM / VAHVISTA); matching is exact, as today.
  function typedConfirm(o) {
    o = o || {}
    if (!o.word) throw new Error('jy: typedConfirm needs the exact word')
    const v = o.value || ''
    const st = !v ? null : v === o.word ? 'ok' : 'error'
    return `<div class="jy-typed" data-word="${esc(o.word)}">${field({ label: S('typeToConfirm', { w: o.word }), value: v, name: 'jy-typed', error: st === 'error' ? S('mismatch') : null, hint: st === 'ok' ? S('matched') : null, act: 'jy-typed' })}</div>`
  }
  const typedMatches = (word, value) => typeof word === 'string' && word.length > 0 && value === word

  // state: idle | holding | done | cancelled. ms is required: 1200 destructive, 650 reversible (spec 14.4).
  function hold(o) {
    o = o || {}
    if (!(o.ms >= 650)) throw new Error('jy: hold needs ms >= 650')
    return `<button${attrs({ type: 'button', 'data-act': o.act, 'data-ms': o.ms, 'data-state': o.state || 'idle', 'data-variant': o.variant === 'danger' ? 'danger' : 'primary', disabled: !!o.disabled })} class="jy-btn lg jy-hold"><span class="jy-hold-fill" aria-hidden="true"></span>${o.icon ? icon(o.icon, { cls: 'sm' }) : ''}<span>${esc(o.label || S('hold'))}</span></button>`
  }

  function toast(o) {
    o = o || {}
    const t = tone(o.tone) || 'info'
    return `<div class="jy-toast"${attrs({ 'data-tone': t, role: 'status' })}>${icon(STATE_ICON[t] || 'info')}<span class="jy-grow">${esc(o.text)}</span>${o.undo ? button({ label: S('undo'), variant: 'subtle', act: o.undo }) : ''}${button({ label: S('close'), iconOnly: true, icon: 'dismiss', variant: 'subtle', act: 'jy-dismiss' })}</div>`
  }

  function sheet(o) {
    o = o || {}
    return `<aside class="jy-sheet${o.inline ? ' inline' : ''}" role="dialog"${attrs({ 'aria-label': o.title })}><div class="jy-sheet-h"><h3 class="jy-h3 jy-grow">${esc(o.title)}</h3>${button({ label: S('close'), iconOnly: true, icon: 'dismiss', variant: 'subtle', act: 'jy-dismiss' })}</div><div class="jy-sheet-bd">${o.body || ''}</div>${o.footer ? `<div class="jy-sheet-ft">${o.footer}</div>` : ''}</aside>`
  }

  function menu(items) {
    return '<div class="jy-menu" role="menu">' + items.map(i => i === '-' ? '<hr>' : `<button${attrs({ type: 'button', role: 'menuitem', 'data-act': i.act, 'data-tone': i.tone === 'danger' ? 'danger' : null, disabled: !!i.disabled })}${i.force ? ' class="is-' + i.force + '"' : ''}>${i.icon ? icon(i.icon, { cls: 'sm' }) : ''}<span>${esc(i.label)}</span>${i.kbd ? `<kbd>${esc(i.kbd)}</kbd>` : ''}</button>`).join('') + '</div>'
  }
  const tooltip = text => `<span class="jy-tip" role="tooltip">${esc(text)}</span>`

  // ── data. state: live | stale | unread. Unread shows "Not measured", never 0.
  function stat(o) {
    o = o || {}
    const st = o.state || (o.value == null ? 'unread' : 'live')
    const v = st === 'unread' ? `<span class="jy-stat-nm">${esc(S('notMeasured'))}</span>` : `${esc(o.value)}${o.unit ? `<small>${esc(o.unit)}</small>` : ''}`
    const m = st !== 'unread' && o.meter != null ? `<progress class="jy-meter"${attrs({ max: 100, value: Math.max(0, Math.min(100, Math.round(o.meter))), 'data-tone': tone(o.tone), 'aria-label': o.label })}></progress>` : ''
    return `<div class="jy-stat"${attrs({ 'data-state': st })}><div class="jy-stat-k">${o.icon ? icon(o.icon, { cls: 'sm' }) : ''}<span>${esc(o.label)}</span>${st === 'stale' ? chip({ text: S('stale') }) : ''}${o.example ? chip({ kind: 'example' }) : ''}</div><div class="jy-stat-v">${v}</div>${m}</div>`
  }

  function sparkline(values, o) {
    const v = (values || []).filter(n => typeof n === 'number' && isFinite(n))
    if (v.length < 2) return `<span class="jy-stat-nm">${esc(S('notMeasured'))}</span>`
    const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1
    const pts = v.map((n, i) => `${(i / (v.length - 1) * 100).toFixed(2)},${(30 - (n - lo) / span * 28).toFixed(2)}`).join(' ')
    return `<svg class="jy-spark" viewBox="0 0 100 32" preserveAspectRatio="none"${attrs({ role: 'img', 'aria-label': o && o.label })}><polyline points="${pts}"/></svg>`
  }

  function empty(o) {
    o = o || {}
    return `<div class="jy-empty"${attrs({ role: o.tone === 'danger' ? 'alert' : null })}><span class="jy-icon-tile"${attrs({ 'data-tone': o.tone === 'danger' ? 'danger' : 'neutral' })}>${icon(o.icon || (o.tone === 'danger' ? 'error_circle' : 'info'))}</span><h3 class="jy-h3">${esc(o.title)}</h3><span>${esc(o.text)}</span>${o.action ? button(o.action) : ''}</div>`
  }
  const error = o => empty(Object.assign({ tone: 'danger', action: o && o.retry ? { label: S('retry'), act: o.retry } : null }, o))
  const skeleton = (lines = 3) => `<div class="jy-stack" aria-busy="true" aria-label="${esc(S('loading'))}">${Array.from({ length: lines }, (_, i) => `<div class="jy-skel ${['w80', 'w60', 'w40'][i % 3]}"></div>`).join('')}</div>`

  // ── behaviours
  // Hold: the action runs only after the full hold; release early cancels. Same contract as JylliHold.
  function bindHold(el, onDone) {
    const ms = Number(el.dataset.ms)
    if (!(ms >= 650)) throw new Error('jy: hold needs ms >= 650')
    el.style.setProperty('--jy-hold-ms', ms + 'ms')
    let timer = null
    const set = s => { el.dataset.state = s }
    const start = e => { if (el.disabled || el.dataset.state === 'done' || (e.type === 'pointerdown' && e.button > 0) || (e.type === 'keydown' && e.key !== ' ' && e.key !== 'Enter') || (e.type === 'keydown' && e.repeat)) return; e.preventDefault(); set('holding'); timer = setTimeout(() => { timer = null; set('done'); onDone && onDone() }, ms) }
    const stop = () => { if (timer) { clearTimeout(timer); timer = null; set('cancelled') } }
    el.addEventListener('pointerdown', start); el.addEventListener('keydown', start)
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'keyup', 'blur']) el.addEventListener(ev, stop)
    el.addEventListener('click', e => e.preventDefault())
    return { reset: () => { stop(); set('idle') } }
  }

  // Typed confirm: enables the confirm button only on an exact match.
  function bindTyped(box, confirmBtn) {
    const word = box.dataset.word, input = box.querySelector('input'), f = box.querySelector('.jy-field')
    const upd = () => {
      const v = input.value, ok = typedMatches(word, v)
      confirmBtn.disabled = !ok
      f.dataset.state = v && !ok ? 'error' : ''
      input.setAttribute('aria-invalid', v && !ok ? 'true' : 'false')
      let msg = f.querySelector('.jy-field-msg'); if (!msg) { msg = box.ownerDocument.createElement('span'); msg.className = 'jy-field-msg'; f.appendChild(msg) }
      msg.textContent = !v ? '' : ok ? S('matched') : S('mismatch')
    }
    input.addEventListener('input', upd); upd()
  }

  // Disclosures (exact change) and segmented buttons inside a root.
  // Sets what markup cannot express: indeterminate checkboxes.
  function hydrate(rootEl) { for (const i of rootEl.querySelectorAll('input[data-mixed="1"]')) i.indeterminate = true }
  function bind(rootEl) {
    hydrate(rootEl)
    rootEl.addEventListener('click', e => {
      const more = e.target.closest('.jy-more')
      if (more) { const box = rootEl.querySelector('#' + more.getAttribute('aria-controls')); const open = more.getAttribute('aria-expanded') !== 'true'; more.setAttribute('aria-expanded', open ? 'true' : 'false'); if (box) box.hidden = !open; return }
      const seg = e.target.closest('.jy-seg button')
      if (seg) { for (const b of seg.parentElement.children) b.setAttribute('aria-pressed', b === seg ? 'true' : 'false') }
    })
  }

  const api = { esc, icon, S, STR, button, toggle, checkbox, segmented, tabs, index, field, search, chip, navItem, tweakRow, banner, card, dialog, typedConfirm, typedMatches, hold, toast, sheet, menu, tooltip, stat, sparkline, empty, error, skeleton, bindHold, bindTyped, bind, hydrate }
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.JylliUI = api
})(typeof window !== 'undefined' ? window : globalThis)
