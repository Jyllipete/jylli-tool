'use strict'
// The one switch, checkbox and slider (css/jy-inputs.css). sw(), check() and range() return escaped HTML; the native
// <button>, <input type=checkbox> and <input type=range> stay in it with the caller's own data-* attributes, so click,
// input and change handlers keep working. Two elements start themselves after any innerHTML rebuild: the switch
// animates from the state it last showed, and the slider draws its fill and marks and takes a typed value.
;(function (root) {
  const STR = {
    en: { exact: 'Exact value', def: 'Default', applied: 'In use now' },
    fi: { exact: 'Tarkka arvo', def: 'Oletus', applied: 'Käytössä nyt' },
  }
  const lang = () => ((root.settings && root.settings.language) || root.currentLang || 'en').slice(0, 2)
  const S = k => (STR[lang()] || STR.en)[k]
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const attrs = a => Object.entries(a || {}).filter(([, v]) => v !== false && v != null)
    .map(([k, v]) => (v === true ? ' ' + k : ` ${k}="${esc(v)}"`)).join('')
  const num = v => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v))

  // ── pure maths ───────────────────────────────────────────────────────────
  /** Position of v on min..max as 0..1. */
  const pct = (v, min, max) => (max > min ? Math.max(0, Math.min(1, (v - min) / (max - min))) : 0)
  /** The filled part of a rail: from the origin to the value, in either direction. */
  function fill(origin, v, min, max) {
    const a = pct(origin, min, max), b = pct(v, min, max)
    return { from: Math.min(a, b), to: Math.max(a, b) }
  }
  /** A typed value: "12", "+8", "−5", "1,5", "200 W". null when it is not a number. */
  function parseTyped(text) {
    const s = String(text == null ? '' : text).trim().replace(/[−–]/g, '-').replace(',', '.').replace(/\s+/g, '')
    const m = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))[^\d.+-]*(?:\/s)?$/i.exec(s)
    return m ? Number(m[1]) : null
  }
  const clampStep = (v, min, max, step) => {
    const s = step > 0 ? step : 1
    const n = min + Math.round((v - min) / s) * s
    return Math.max(min, Math.min(max, Number(n.toFixed(6))))
  }
  /** The value n steps from v. */
  const step = (v, n, o) => clampStep(Number(v) + n * (o.step || 1), o.min, o.max, o.step)
  /** The slider value whose shown number is closest to what was typed (identity unless a scale maps it). */
  function nearest(shown, o, scale) {
    if (!scale) return clampStep(shown, o.min, o.max, o.step)
    let best = o.min, gap = Infinity
    for (let v = o.min; v <= o.max; v += o.step || 1) {
      const d = Math.abs(scale(v) - shown)
      if (d < gap) { gap = d; best = v }
    }
    return best
  }

  // Named conversions, because markup cannot carry functions. scale: slider value -> shown number. text: -> spoken text.
  const scales = Object.create(null), texts = Object.create(null)
  const scale = (name, fn) => { scales[name] = fn }
  const textFormat = (name, fn) => { texts[name] = fn }
  function shown(v, o) {
    const n = o.scale && scales[o.scale] ? scales[o.scale](v) : v
    return (o.signed && n > 0 ? '+' : '') + n
  }
  function spoken(v, o) {
    if (o.text && texts[o.text]) return texts[o.text](v)
    return shown(v, o) + (o.unit ? ' ' + o.unit : '')
  }

  // ── markup ───────────────────────────────────────────────────────────────
  /** A switch. as:'input' gives a checkbox (change event); the default is a button (click).
   *  o: { on, mixed, busy, locked, disabled, as, key, label, labelledby, id, title, cls, attrs } */
  function sw(o) {
    o = o || {}
    const cls = 'jy-sw' + (o.cls ? ' ' + o.cls : '')
    const off = !!(o.disabled || o.busy || o.locked)
    const common = Object.assign({
      id: o.id, title: o.title, 'data-k': o.key, 'aria-label': o.label, 'aria-labelledby': o.labelledby,
      'aria-busy': o.busy ? 'true' : null, 'data-state': o.locked ? 'locked' : null, disabled: off,
    }, o.attrs)
    if (o.as === 'input') return `<input is="jy-check-switch" type="checkbox" role="switch" class="${cls}"${attrs(common)}${o.on ? ' checked' : ''}>`
    return `<button is="jy-switch" type="button" role="switch" aria-checked="${o.mixed ? 'mixed' : o.on ? 'true' : 'false'}" class="${cls}"${attrs(common)}></button>`
  }

  /** A checkbox for picking from a list or acknowledging. o: { on, mixed, disabled, label, id, cls, attrs } */
  function check(o) {
    o = o || {}
    return `<input type="checkbox" class="jy-check${o.cls ? ' ' + o.cls : ''}"${attrs(Object.assign({ id: o.id, 'aria-label': o.label, 'data-mixed': o.mixed ? '1' : null, disabled: !!o.disabled }, o.attrs))}${o.on ? ' checked' : ''}>`
  }

  /** A slider. o: { min, max, step, value, origin, def, applied, floor, ceil, unit, signed, scale, text, field,
   *  label, id, disabled, attrs, cls }. field:false leaves out the typed value. */
  function range(o) {
    const min = Number(o.min), max = Number(o.max), stp = Number(o.step) || 1
    const value = num(o.value) ? Number(o.value) : min
    const origin = num(o.origin) ? Number(o.origin) : min
    const f = fill(origin, value, min, max)
    const has = k => num(o[k])
    const vars = [`--p:${pct(value, min, max)}`, `--a:${f.from}`, `--b:${f.to}`]
    if (has('def')) vars.push(`--def:${pct(Number(o.def), min, max)}`)
    if (has('applied')) vars.push(`--cur:${pct(Number(o.applied), min, max)}`)
    const view = { unit: o.unit, signed: o.signed, scale: o.scale, text: o.text }
    const data = attrs({
      'data-origin': origin, 'data-def': has('def') ? o.def : null, 'data-applied': has('applied') ? o.applied : null,
      'data-floor': has('floor') ? o.floor : null, 'data-ceil': has('ceil') ? o.ceil : null,
      'data-unit': o.unit, 'data-signed': o.signed ? '1' : null, 'data-scale': o.scale, 'data-text': o.text,
    })
    const input = `<input type="range" class="jy-range-in"${attrs(Object.assign({ id: o.id, 'aria-label': o.label, disabled: !!o.disabled }, o.attrs))} min="${min}" max="${max}" step="${stp}" value="${value}" aria-valuetext="${esc(spoken(value, view))}">`
    const marks = (has('def') ? `<i class="jy-mark is-def" title="${esc(S('def') + ': ' + spoken(Number(o.def), view))}"></i>` : '') +
      (has('applied') ? `<i class="jy-mark is-cur" title="${esc(S('applied') + ': ' + spoken(Number(o.applied), view))}"></i>` : '')
    const field = o.field === false ? '' : `<span class="jy-num"><input type="text" class="jy-val" inputmode="decimal" autocomplete="off" spellcheck="false" value="${esc(shown(value, view))}" aria-label="${esc((o.label ? o.label + ', ' : '') + S('exact'))}"${o.disabled ? ' disabled' : ''}>${o.unit ? `<span class="jy-unit">${esc(o.unit)}</span>` : ''}</span>`
    return `<jy-range class="jy-range${o.cls ? ' ' + o.cls : ''}" style="${vars.join(';')}"${data}><span class="jy-track"><span class="jy-rail" aria-hidden="true"><i class="jy-fill"></i><i class="jy-live"></i>${marks}</span>${input}</span>${field}</jy-range>`
  }

  // ── saving while dragging ────────────────────────────────────────────────
  /** At most one save at a time, only the newest value waits, and a failure puts back the last saved value.
   *  send(value) -> promise of a result; ok(result) says whether it was stored. */
  function saver(o) {
    const wait = o.wait == null ? 120 : o.wait
    const later = o.later || ((fn, ms) => setTimeout(fn, ms))
    let saved = o.initial, next, has = false, busy = false, timer = null
    async function run() {
      timer = null
      if (busy || !has) return
      const value = next; has = false; busy = true
      let r = null, good = false
      try { r = await o.send(value); good = o.ok ? !!o.ok(r) : !!(r && r.ok) } catch (e) { good = false }
      busy = false
      if (good) saved = value
      if (has) return run()          // a newer value is waiting: this reply is already old
      if (good) { if (o.done) o.done(r, value) } else if (o.fail) o.fail(saved, r)
    }
    return {
      /** now:true (the slider was let go) skips the wait. */
      push(value, now) {
        next = value; has = true
        if (now) { if (timer) clearTimeout(timer); return run() }
        if (!timer && !busy) timer = later(run, wait)
      },
      pending: () => has || busy,
      saved: () => saved,
    }
  }

  const api = { label: S, sw, check, range, saver, pct, fill, parseTyped, step, nearest, scale, textFormat, shown, spoken, sync: () => {}, STR }

  // ── behaviour (browser only) ─────────────────────────────────────────────
  if (root.customElements && root.document) {
    const last = new Map()
    const keyOf = el => el.dataset.k || [el.dataset.act, el.dataset.id, el.dataset.key, el.dataset.row, el.dataset.f, el.getAttribute('data-opt'), el.id].join('|') +
      (el.dataset.act || el.id || el.dataset.key ? '' : el.getAttribute('aria-label'))
    const stateOf = el => (el.getAttribute('aria-busy') === 'true' ? 'busy' : el.tagName === 'INPUT' ? String(el.checked) : el.getAttribute('aria-checked'))
    function remember(el) { const k = keyOf(el); last.delete(k); last.set(k, stateOf(el)); if (last.size > 600) last.delete(last.keys().next().value) }
    // A rebuilt switch starts where the old one was and moves to where it is now.
    function arrive(el) {
      const prev = last.get(keyOf(el))
      if (prev !== undefined && prev !== stateOf(el)) {
        el.dataset.from = prev
        void el.offsetWidth
        root.requestAnimationFrame(() => root.requestAnimationFrame(() => el.removeAttribute('data-from')))
      }
      remember(el)
    }
    class Switch extends root.HTMLButtonElement {
      static get observedAttributes() { return ['aria-checked', 'aria-busy'] }
      connectedCallback() { arrive(this) }
      attributeChangedCallback() { if (this.isConnected) remember(this) }
    }
    class CheckSwitch extends root.HTMLInputElement {
      connectedCallback() {
        arrive(this)
        if (!this.__jy) { this.__jy = true; this.addEventListener('change', () => remember(this)) }
      }
    }
    root.customElements.define('jy-switch', Switch, { extends: 'button' })
    root.customElements.define('jy-check-switch', CheckSwitch, { extends: 'input' })

    class Range extends root.HTMLElement {
      connectedCallback() {
        if (this.__jy) return
        this.__jy = true
        const input = this.input = this.querySelector('input[type="range"]'), field = this.field = this.querySelector('.jy-val')
        if (!input) return
        const emit = () => { input.dispatchEvent(new root.Event('input', { bubbles: true })); input.dispatchEvent(new root.Event('change', { bubbles: true })) }
        const set = v => { if (input.disabled || Number(v) === Number(input.value)) return this.sync(); input.value = v; emit() }
        const opts = () => ({ min: Number(input.min), max: Number(input.max), step: Number(input.step) || 1 })
        input.addEventListener('input', () => this.sync())
        input.addEventListener('keydown', e => {
          const o = opts()
          let v = null
          if (e.key === 'PageUp' || (e.shiftKey && (e.key === 'ArrowRight' || e.key === 'ArrowUp'))) v = step(input.value, 10, o)
          else if (e.key === 'PageDown' || (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowDown'))) v = step(input.value, -10, o)
          else if (e.key === 'Delete' && this.dataset.def != null) v = Number(this.dataset.def)
          if (v == null) return
          e.preventDefault(); set(v)
        })
        input.addEventListener('dblclick', () => { if (this.dataset.def != null) set(Number(this.dataset.def)) })
        if (field) {
          const commit = () => {
            const typed = parseTyped(field.value)
            this.editing = false
            if (typed == null) return this.sync()
            set(nearest(typed, opts(), this.dataset.scale ? scales[this.dataset.scale] : null))
            this.sync()
          }
          field.addEventListener('focus', () => field.select())
          field.addEventListener('input', e => { e.stopPropagation(); this.editing = true })
          field.addEventListener('change', e => { e.stopPropagation(); commit() })
          field.addEventListener('blur', () => { if (this.editing) commit() })
          field.addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); commit(); field.select() }
            else if (e.key === 'Escape') { e.stopPropagation(); this.editing = false; this.sync(); field.select() }
            else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault(); this.editing = false
              set(step(input.value, (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1), opts())); field.select()
            }
          })
        }
        this.sync()
      }
      /** Redraws from the input's value: after a user move, a clamp, or a value set by script. */
      sync() {
        const input = this.input
        if (!input) return
        const min = Number(input.min), max = Number(input.max), d = this.dataset
        const lo = d.floor != null ? Number(d.floor) : min, hi = d.ceil != null ? Number(d.ceil) : max
        const v = Math.max(lo, Math.min(hi, Number(input.value)))
        if (v !== Number(input.value)) input.value = v
        const f = fill(Number(d.origin), v, min, max)
        this.style.setProperty('--p', pct(v, min, max)); this.style.setProperty('--a', f.from); this.style.setProperty('--b', f.to)
        const view = { unit: d.unit, signed: d.signed === '1', scale: d.scale, text: d.text }
        input.setAttribute('aria-valuetext', spoken(v, view))
        if (this.field && !this.editing) this.field.value = shown(v, view)
      }
      /** The live reading drawn under the fill (0..max), or nothing. */
      live(v) {
        if (v == null) return this.style.removeProperty('--live')
        this.style.setProperty('--live', pct(v, Number(this.input.min), Number(this.input.max)))
      }
    }
    root.customElements.define('jy-range', Range)
    /** For a value set by script. Takes the range input. */
    api.sync = input => { const r = input && input.closest('jy-range'); if (r && r.sync) r.sync() }
  }

  if (typeof module === 'object' && module.exports) module.exports = api
  else root.JylliControls = api
})(typeof window !== 'undefined' ? window : globalThis)
