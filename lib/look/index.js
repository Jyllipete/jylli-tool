'use strict'
// Personalize service: what the page sees and may do. The helper (client) changes Windows; this decides what a theme contains,
// enforces the account tier, keeps the user's own themes and records kept changes for History.
//   deps: { client: { call }, isPremium(), state: { read(), write(o) }, pixels(path)->Buffer|null, record?(before, after), id?() }
const crypto = require('crypto')
const Cat = require('./catalog')
const Color = require('./color')
const Theme = require('./theme')

const MAX_THEMES = 40
const PREMIUM = { ok: false, error: 'premium' }

function create(deps) {
  const newId = deps.id || (() => crypto.randomBytes(5).toString('hex'))
  let palette = null, paletteFor = null

  const load = () => { const s = deps.state.read() || {}; return { themes: Array.isArray(s.themes) ? s.themes : [], needed: s.needed === true } }
  const save = s => deps.state.write(s)

  // Remembered so the app knows, at its next start, whether the helper has a theme to keep on screen (after an update, say).
  function remember(kept) {
    const s = load(), needed = !!((kept.windows && kept.windows.enabled) || kept.schedule || kept.taskbar || kept.effects)
    if (s.needed !== needed) save({ ...s, needed })
  }

  async function call(cmd, args, opts) {
    try {
      const r = await deps.client.call(cmd, args, opts)
      return r && typeof r === 'object' ? r : { ok: false, error: 'bad-reply' }
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 80) } }
  }

  function paletteOf(status) {
    const first = ((status.current && status.current.monitors) || []).find(m => m && m.path)
    if (!first) return null
    if (paletteFor !== first.path) {
      let px = null
      try { px = deps.pixels(first.path) } catch { px = null }
      palette = px && px.length ? Color.palette(px, true) : null
      paletteFor = first.path
    }
    return palette
  }

  const context = status => ({ appsLight: !status.current || status.current.appsLight !== false, palette: paletteOf(status) })

  /** Plain-language problems with a theme, for the page to show before and after applying. */
  function warnings(doc, status) {
    const out = [], sys = doc.system || {}, w = doc.windows || {}
    const dark = typeof sys.appsLight === 'boolean' ? !sys.appsLight : !(status.current && status.current.appsLight)
    if (w.enabled) {
      const body = Color.worstWindowContrast(w, dark)
      if (body < 4.5) out.push({ k: 'contrastWindow', ratio: Math.floor(body * 10) / 10 })
      const title = Color.titleContrast(w)
      if (title !== null && title < 4.5) out.push({ k: 'contrastTitle', ratio: Math.floor(title * 10) / 10 })
      if (status.highContrast) out.push({ k: 'highContrast' })
      if (status.current && status.current.transparency === false && w.material !== 'none') out.push({ k: 'transparencyOff' })
      if (status.onBattery && doc.battery !== 'keep') out.push({ k: 'battery' })
    }
    return out
  }

  function describe(reply) {
    const status = reply.status
    const s = load()
    const kept = Theme.clean(status.kept || {})
    remember(kept)
    const shown = Theme.clean((status.pending && status.pending.doc) || status.kept || {})
    const ctx = context(status)
    return {
      ok: true,
      premium: !!deps.isPremium(),
      controls: Cat.CONTROLS,
      settings: Cat.SETTINGS.map(e => ({ id: e.id, area: e.area, def: e.def, range: e.range, options: e.values && typeof e.def !== 'boolean' ? Object.keys(e.values) : undefined })),
      effects: Cat.EFFECTS.map(e => ({ id: e.id, area: e.area, free: e.free, ram: e.ram, controls: e.controls })),
      engine: { ...(status.engine || { state: 'none' }), version: Cat.ENGINE.version, bytes: Cat.ENGINE.bytes, diskMb: Cat.ENGINE.diskMb, ram: Cat.ENGINE.ram, crashedOut: status.crashedOut === true },
      limitMb: Cat.LIMIT_MB,
      desktops: Cat.DESKTOPS.map(d => { const fx = Cat.EFFECTS.filter(e => d.effects[e.id]); return { ...d, ramMb: fx.length ? Cat.ENGINE.ram + fx.reduce((n, e) => n + e.ram, 0) : 0 } }),
      // Background memory: the helper while something keeps it running, plus the effects engine. Windows' own settings cost nothing.
      ramMb: (status.needed ? status.ramMb || 0 : 0) + (kept.effects ? ((status.engine && status.engine.ramMb) || 0) + Cat.EFFECTS.reduce((n, e) => n + (kept.effects[e.id] ? e.ram : 0), 0) : 0),
      status,
      kept,
      shown,
      themes: s.themes,
      presets: Cat.PRESETS.map(p => { const doc = Theme.fromPreset(p.id, kept, ctx); return { id: p.id, doc, warnings: warnings(doc, status) } }),
      palette: ctx.palette,
      warnings: warnings(shown, status),
      result: reply.result || null,
    }
  }

  async function view() {
    const r = await call('status')
    return r.ok && r.status ? describe(r) : { ok: false, error: r.error || 'no-helper' }
  }

  /** What a theme is expected to add in the background, in MB, from the catalog's own figures. */
  function expectedMb(doc, status) {
    const on = Cat.EFFECTS.filter(e => doc.effects && doc.effects[e.id])
    const helper = (doc.windows && doc.windows.enabled) || doc.schedule || doc.taskbar ? status.ramMb || 0 : 0
    return helper + (on.length ? Cat.ENGINE.ram + on.reduce((n, e) => n + e.ram, 0) : 0)
  }

  /** request: { preset?, system?, effects?, doc? }. A free account's `doc` is ignored. Always a 15 second trial. */
  async function apply(request) {
    const st = await call('status')
    if (!st.ok || !st.status) return { ok: false, error: st.error || 'no-helper' }
    const status = st.status, ctx = context(status)
    const base = (status.pending && status.pending.doc) || status.kept || {}
    const q = request && typeof request === 'object' ? request : {}
    let doc
    if (!deps.isPremium()) {
      if (q.doc && !q.preset && !q.system && !q.effects) return PREMIUM
      doc = Theme.freeDoc(q, base, ctx)
    } else if (q.doc) doc = Theme.clean(q.doc)
    else doc = Theme.freeDoc(q, base, ctx)
    // Switching effects on needs the engine, and nothing that would pass the memory limit is tried.
    const before = Theme.clean(base), added = Object.keys(doc.effects || {}).filter(id => !(before.effects || {})[id])
    if (added.length) {
      if (!status.engine || status.engine.state !== 'ready') return { ok: false, error: 'engine' }
      if (expectedMb(doc, status) > Cat.LIMIT_MB) return { ok: false, error: 'ram' }
    }
    const r = await call('apply', { doc, trial: true, seconds: 15 })
    return r.ok && r.status ? describe(r) : { ok: false, error: r.error || 'apply-failed' }
  }

  async function keep() {
    const before = await call('status')
    if (!before.ok || !before.status) return { ok: false, error: before.error || 'no-helper' }
    if (!before.status.pending) return { ok: false, error: 'expired' }
    const r = await call('keep')
    if (!r.ok || !r.status) return { ok: false, error: r.error || 'keep-failed' }
    try { deps.record && await deps.record(Theme.clean(before.status.kept || {}), Theme.clean(r.status.kept || {})) } catch { /* History is best effort */ }
    return describe(r)
  }

  const revert = async () => { const r = await call('revert'); return r.ok && r.status ? describe(r) : { ok: false, error: r.error || 'revert-failed' } }

  /** what: setting names, 'windows', 'taskbar', 'schedule' or 'all'. Resetting is never Premium. */
  async function reset(what, force) {
    const allowed = [...Cat.SYSTEM_KEYS, 'windows', 'taskbar', 'schedule', 'effects', 'all']
    const list = (Array.isArray(what) ? what : []).filter(x => allowed.includes(x) || Cat.SETTINGS.some(e => x === 'set:' + e.id))
    if (!list.length) return { ok: false, error: 'nothing' }
    const r = await call('reset', { what: list, force: force === true })
    if (!r.ok || !r.status) return { ok: false, error: r.error || 'reset-failed' }
    if (r.result && r.result.conflicts) return { ...describe(r), ok: false, error: 'conflicts', conflicts: r.result.conflicts }
    return describe(r)
  }

  /** The effects engine: 'setup' downloads and prepares it (after the user agreed), 'remove' takes it off the PC. */
  async function engine(action) {
    if (action !== 'setup' && action !== 'remove') return { ok: false, error: 'unknown' }
    const r = await call('engine', { action })
    return r.ok && r.status ? describe(r) : { ok: false, error: r.error || 'engine-unavailable' }
  }

  /** Puts a theme back without a countdown (History undo). */
  async function restore(doc) {
    const r = await call('apply', { doc: Theme.clean(doc), trial: false })
    return !!r.ok
  }

  async function programs() {
    const r = await call('windows')
    return r.ok && Array.isArray(r.list) ? { ok: true, list: r.list.slice(0, 100) } : { ok: false, error: r.error || 'no-helper' }
  }

  // Told when a game starts or ends. Never starts the helper for this.
  const context_ = gameRunning => call('context', { gameRunning: !!gameRunning }, { start: false })

  /** At app start: brings the helper back when a kept theme needs it. */
  const resume = () => (load().needed ? view() : Promise.resolve(null))
  const kept = async () => { const r = await call('status'); return r.ok && r.status ? Theme.clean(r.status.kept || {}) : null }

  // ── the user's own themes (Premium) ───────────────────────────────────
  function addTheme(name, doc) {
    const s = load()
    if (s.themes.length >= MAX_THEMES) return { ok: false, error: 'full' }
    const theme = { id: newId(), name: Theme.cleanName(name) || 'Theme', doc: Theme.clean(doc) }
    s.themes.push(theme); save(s)
    return { ok: true, themes: s.themes, id: theme.id }
  }

  function themes(action, q = {}) {
    if (!deps.isPremium()) return PREMIUM
    const s = load(), i = s.themes.findIndex(t => t.id === q.id), t = s.themes[i]
    if (action === 'save') return addTheme(q.name, q.doc)
    if (!t) return { ok: false, error: 'missing' }
    if (action === 'duplicate') return addTheme(q.name || t.name, t.doc)
    if (action === 'rename') { const n = Theme.cleanName(q.name); if (!n) return { ok: false, error: 'name' }; t.name = n; save(s); return { ok: true, themes: s.themes, id: t.id } }
    if (action === 'delete') { s.themes.splice(i, 1); save(s); return { ok: true, themes: s.themes } }
    if (action === 'export') return { ok: true, name: t.name, text: Theme.exportFile(t.name, t.doc) }
    return { ok: false, error: 'unknown' }
  }

  function importTheme(text) {
    if (!deps.isPremium()) return PREMIUM
    const p = Theme.importFile(text)
    return p.ok ? addTheme(p.name, p.doc) : { ok: false, error: p.reason }
  }

  return { view, apply, keep, revert, reset, engine, restore, resume, kept, programs, gameRunning: context_, themes, importTheme, warnings }
}

module.exports = { create }
