// Everything the Settings tab decides about values: reading, validating, what differs from the defaults, and what a backup, an import or a reset
// would do. Pure and UMD (main.js and the page both use it). Nothing here writes anything.
;(function (root) {
  'use strict'
  const SC = typeof module !== 'undefined' && module.exports ? require('./schema') : root.JylliSettingsSchema

  const FORMAT = 'jylli-settings'
  const VERSION = 1
  const MAX_IMPORT_BYTES = 256 * 1024
  const HEX = /^#[0-9a-f]{6}$/i

  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)

  /** { ok, value }: the value as the app stores it, or ok:false when it is not one this setting accepts. */
  function coerce(entry, v) {
    if (entry.type === 'bool') return typeof v === 'boolean' ? { ok: true, value: v } : { ok: false }
    if (entry.type === 'enum') {
      if (entry.values.includes(v)) return { ok: true, value: v }
      // settings migration (redesign, approved exception): an old id with a listed successor reads as that successor, and is saved as it
      if (entry.aliases && typeof v === 'string' && Object.prototype.hasOwnProperty.call(entry.aliases, v)) return { ok: true, value: entry.aliases[v] }
      return { ok: false }
    }
    if (entry.type === 'color') {
      if (v === null || v === undefined || v === '') return { ok: true, value: null }
      return typeof v === 'string' && HEX.test(v) ? { ok: true, value: v.toLowerCase() } : { ok: false }
    }
    return { ok: false }
  }

  /** The value in effect: what is stored when it is valid, otherwise the default. */
  function read(settings, entry) {
    const s = settings || {}
    const raw = entry.presence ? (isObj(s.discordPresence) ? s.discordPresence[entry.presence] : undefined) : s[entry.key]
    if (raw === undefined) return entry.def
    const c = coerce(entry, raw)
    return c.ok ? c.value : entry.def
  }

  const same = (a, b) => (typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : a === b)
  const isDefault = (settings, entry) => same(read(settings, entry), entry.def)

  /** A copy of a settings object with every listed value that is not valid removed (the default then applies). Unlisted keys are untouched. */
  function sanitize(obj) {
    if (!isObj(obj)) return {}
    const out = Object.assign({}, obj)
    for (const e of SC.LIST) {
      if (e.presence || !(e.key in out) || out[e.key] === undefined) continue
      const c = coerce(e, out[e.key])
      if (!c.ok || (e.type === 'color' && c.value === null)) delete out[e.key]
      else out[e.key] = c.value
    }
    return out
  }

  /** Keys that differ from their default and are worth marking. */
  const changed = settings => SC.LIST.filter(e => e.track && !isDefault(settings, e)).map(e => e.key)

  function changedBySection(settings) {
    const out = {}
    for (const k of changed(settings)) { const sec = SC.BY_KEY[k].section; out[sec] = (out[sec] || 0) + 1 }
    return out
  }

  /** The backup document. Only listed, exportable settings: never account data, never tweak state. */
  function exportDoc(settings, meta) {
    const values = {}
    for (const e of SC.LIST) if (e.export) values[e.key] = read(settings, e)
    return { format: FORMAT, v: VERSION, app: String((meta && meta.app) || ''), exportedAt: new Date((meta && meta.now) || Date.now()).toISOString(), values }
  }

  function parseImport(text) {
    if (typeof text !== 'string') return { ok: false, reason: 'unreadable' }
    if (text.length > MAX_IMPORT_BYTES) return { ok: false, reason: 'too_large' }
    let doc
    try { doc = JSON.parse(text.replace(/^﻿/, '')) } catch (e) { return { ok: false, reason: 'parse' } }
    if (!isObj(doc) || doc.format !== FORMAT || !isObj(doc.values)) return { ok: false, reason: 'format' }
    if (doc.v !== VERSION) return { ok: false, reason: 'version' }
    return { ok: true, doc }
  }

  const byOrder = (a, b) => SC.BY_KEY[a.key].order - SC.BY_KEY[b.key].order

  /**
   * What importing a document would change.
   * changes: [{ key, from, to }] in apply order; rejected: [{ key, reason: unknown|invalid|not_imported|premium }]; same: how many already match.
   */
  function importPlan(settings, doc, opts) {
    const premium = !!(opts && opts.premium)
    const changes = [], rejected = []
    let unchanged = 0
    const values = isObj(doc && doc.values) ? doc.values : {}
    for (const key of Object.keys(values).slice(0, 200)) {
      const e = Object.prototype.hasOwnProperty.call(SC.BY_KEY, key) ? SC.BY_KEY[key] : null
      if (!e) { rejected.push({ key: String(key).slice(0, 60), reason: 'unknown' }); continue }
      if (!e.export) { rejected.push({ key, reason: 'not_imported' }); continue }
      const c = coerce(e, values[key])
      if (!c.ok) { rejected.push({ key, reason: 'invalid' }); continue }
      const from = read(settings, e)
      if (same(from, c.value)) { unchanged++; continue }
      if (e.premium && !premium && c.value !== e.def) { rejected.push({ key, reason: 'premium' }); continue }
      changes.push({ key, from, to: c.value })
    }
    changes.sort(byOrder)
    return { changes, rejected, same: unchanged }
  }

  /** What a reset of one section (or 'all') would change, in apply order. */
  function resetPlan(settings, scope) {
    return SC.LIST
      .filter(e => e.reset && (scope === 'all' || e.section === scope) && !isDefault(settings, e))
      .map(e => ({ key: e.key, from: read(settings, e), to: e.def }))
      .sort(byOrder)
  }

  /** The same changes backwards, for Undo. */
  const invert = changes => changes.map(c => ({ key: c.key, from: c.to, to: c.from })).sort(byOrder)

  const api = { FORMAT, VERSION, MAX_IMPORT_BYTES, coerce, read, same, isDefault, sanitize, changed, changedBySection, exportDoc, parseImport, importPlan, resetPlan, invert }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.JylliSettingsModel = api
})(typeof window !== 'undefined' ? window : globalThis)
