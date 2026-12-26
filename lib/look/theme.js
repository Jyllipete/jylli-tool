'use strict'
// The theme document: whitelist sanitising, building one from a preset, the versioned theme file, and what a free account may send.
// Everything that reaches the helper goes through clean(); nothing unknown survives.
const path = require('path')
const Cat = require('./catalog')
const { HEX } = require('./color')

const FILE_FORMAT = 'jylli-theme'
const FILE_VERSION = 1
const MAX_FILE = 64 * 1024
const EXE = /^[^\\/:*?"<>|]{1,80}\.exe$/i

const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : null)
const pick = (v, list) => (list.includes(v) ? v : undefined)
const color = v => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : undefined)
const num = (v, min, max) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.max(min, Math.min(max, v))) : undefined)
const bool = v => (typeof v === 'boolean' ? v : undefined)
function set(o, k, v) { if (v !== undefined) o[k] = v; return o }

function wallpaper(v) {
  const w = obj(v)
  if (!w || !Array.isArray(w.items)) return undefined
  const items = w.items.slice(0, 8).map(obj).filter(i => i && typeof i.path === 'string' && i.path.length <= 260 && path.win32.isAbsolute(i.path) && /\.(jpe?g|png|bmp)$/i.test(i.path) && !i.path.startsWith('\\\\'))
    .map(i => ({ monitor: typeof i.monitor === 'string' && i.monitor.length <= 260 ? i.monitor : '*', path: i.path }))
  return items.length ? set({ items }, 'position', pick(w.position, Cat.POSITIONS)) : undefined
}

/** The listed Windows settings: unknown ids and values that do not fit are dropped. */
function settings(v) {
  const s = obj(v), out = {}
  if (!s) return out
  for (const e of Cat.SETTINGS) set(out, e.id, e.range ? num(s[e.id], e.range[0], e.range[1]) : typeof e.def === 'boolean' ? bool(s[e.id]) : pick(s[e.id], Object.keys(e.values)))
  return out
}

function system(v) {
  const s = obj(v), out = {}
  if (!s) return out
  for (const k of ['appsLight', 'systemLight', 'accentOnTaskbar', 'accentOnTitles']) set(out, k, bool(s[k]))
  set(out, 'accent', color(s.accent))
  set(out, 'wallpaper', wallpaper(s.wallpaper))
  const listed = settings(s.settings)
  if (Object.keys(listed).length) out.settings = listed
  return out
}

/** Windhawk effects that are switched on, with their listed values only. */
function effects(v) {
  const x = obj(v), out = {}
  if (!x) return out
  for (const e of Cat.EFFECTS) {
    const want = obj(x[e.id])
    if (!want || want.on !== true) continue
    const one = { on: true }
    for (const c of e.controls) set(one, c.key, c.options ? pick(want[c.key], c.options) : c.on !== undefined ? bool(want[c.key]) : num(want[c.key], c.min, c.max))
    out[e.id] = one
  }
  return out
}

/** A free account switches the free effects only, and keeps what else is on. */
function freeEffects(request, kept) {
  const out = { ...kept }, want = obj(request) || {}
  for (const e of Cat.EFFECTS) {
    if (!e.free || !obj(want[e.id])) continue
    if (want[e.id].on !== true) { delete out[e.id]; continue }
    const one = { ...want[e.id] }
    for (const c of e.controls) if (c.freeOptions && !c.freeOptions.includes(one[c.key])) one[c.key] = c.freeOptions[0]
    out[e.id] = one
  }
  return effects(out)
}

function windowPart(v) {
  const w = obj(v), out = {}
  if (!w) return out
  set(out, 'enabled', bool(w.enabled))
  set(out, 'material', pick(w.material, Cat.MATERIALS))
  set(out, 'opacity', num(w.opacity, 60, 100))
  set(out, 'tint', color(w.tint))
  set(out, 'tintStrength', num(w.tintStrength, 0, 100))
  set(out, 'caption', color(w.caption))
  set(out, 'text', color(w.text))
  set(out, 'border', w.border === 'none' ? 'none' : color(w.border))
  set(out, 'corners', pick(w.corners, Cat.CORNERS))
  set(out, 'darkTitle', bool(w.darkTitle))
  if (obj(w.inactive)) {
    const i = windowPart({ ...w.inactive, inactive: null })
    delete i.enabled
    if (Object.keys(i).length) out.inactive = i
  }
  return out
}

function variant(v) {
  const out = {}
  if (obj(v) && typeof v.theme === 'string' && v.theme.length <= 40) out.theme = v.theme
  const s = system(obj(v) && v.system)
  if (Object.keys(s).length) out.system = s
  const w = windowPart(obj(v) && v.windows)
  if (Object.keys(w).length) out.windows = w
  return out
}

const exeList = v => [...new Set((Array.isArray(v) ? v : []).filter(x => typeof x === 'string' && EXE.test(x)).map(x => x.toLowerCase()))].slice(0, 100)

function rules(v) {
  const seen = new Set(), out = []
  for (const r of Array.isArray(v) ? v.slice(0, 100) : []) {
    if (!obj(r) || typeof r.exe !== 'string' || !EXE.test(r.exe) || !['exclude', 'custom'].includes(r.mode)) continue
    const exe = r.exe.toLowerCase()
    if (seen.has(exe)) continue
    seen.add(exe)
    out.push(r.mode === 'custom' ? { exe, mode: 'custom', windows: windowPart(r.windows) } : { exe, mode: 'exclude' })
  }
  return out
}

function schedule(v) {
  const s = obj(v), mode = s && pick(s.mode, ['off', 'time', 'theme'])
  if (!mode || mode === 'off') return undefined
  if (mode === 'theme') return { mode, light: variant(s.light), dark: variant(s.dark) }
  const entries = (Array.isArray(s.entries) ? s.entries : []).filter(e => obj(e) && /^([01]\d|2[0-3]):[0-5]\d$/.test(e.from)).slice(0, 6)
    .map(e => ({ from: e.from, ...variant(e) }))
  return entries.length ? { mode, entries } : undefined
}

/** Whitelisted copy of a theme document. */
function clean(doc) {
  const d = obj(doc) || {}, out = { v: 1 }
  const s = system(d.system)
  if (Object.keys(s).length) out.system = s
  const w = windowPart(d.windows)
  if (Object.keys(w).length) out.windows = w
  const fx = effects(d.effects)
  if (Object.keys(fx).length) out.effects = fx
  const r = rules(d.rules)
  if (r.length) out.rules = r
  // Real programs are styled only when the user says so; without this only Windows' own windows are.
  if (d.programs === true) out.programs = true
  out.excluded = Array.isArray(d.excluded) ? exeList(d.excluded) : Cat.DEFAULT_EXCLUDED.slice()
  out.battery = pick(d.battery, Cat.BATTERY) || 'reduce'
  set(out, 'schedule', schedule(d.schedule))
  out.experimental = d.experimental === true
  const see = out.experimental && obj(d.taskbar) ? num(d.taskbar.seethrough, 60, 99) : undefined
  if (see !== undefined) out.taskbar = { seethrough: see }
  set(out, 'preset', typeof d.preset === 'string' && d.preset.length <= 40 ? d.preset : undefined)
  return out
}

/** The preset laid over the kept theme: its windows and mode replace; wallpaper, accent, rules and schedule stay. */
function fromPreset(id, kept, context = {}) {
  const p = Cat.presetById(id)
  if (!p) return null
  const base = clean(kept), pal = context.palette
  const lightNow = p.system && typeof p.system.appsLight === 'boolean' ? p.system.appsLight : context.appsLight !== false
  const windows = { ...p.windows }
  if (windows.tint === 'auto') windows.tint = Cat.AUTO_TINT[lightNow ? 'light' : 'dark']
  if (windows.tint === 'wallpaper') windows.tint = pal ? (lightNow ? pal.tintLight : pal.tintDark) : Cat.AUTO_TINT[lightNow ? 'light' : 'dark']
  const sys = { ...(base.system || {}), ...(p.system || {}) }
  if (sys.accent === 'wallpaper') { if (pal) sys.accent = pal.accent; else delete sys.accent }
  return clean({ ...base, system: sys, windows, preset: id })
}

/** What a free account may change: a built-in preset, light/dark, accent and wallpaper. Everything else stays as kept. */
function freeDoc(request, kept, context) {
  let doc = clean(kept)
  if (request && typeof request.preset === 'string') doc = fromPreset(request.preset, kept, context) || doc
  const want = system(request && request.system), sys = { ...(doc.system || {}) }
  for (const k of Cat.FREE_SYSTEM_KEYS) if (want[k] !== undefined) sys[k] = want[k]
  if (want.settings) sys.settings = { ...sys.settings, ...want.settings }
  return clean({ ...doc, system: sys, effects: freeEffects(request && request.effects, doc.effects || {}) })
}

function exportFile(name, doc) {
  const d = clean(doc)
  if (d.system) delete d.system.wallpaper                  // a picture path means nothing on another PC, and can name the user
  if (d.schedule) for (const x of [...(d.schedule.entries || []), d.schedule.light, d.schedule.dark]) if (x && x.system) delete x.system.wallpaper
  return JSON.stringify({ format: FILE_FORMAT, version: FILE_VERSION, name: cleanName(name), theme: d }, null, 2)
}

const cleanName = n => String(n == null ? '' : n).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40)

/** -> { ok, name, doc } | { ok:false, reason: 'too-large'|'unreadable'|'not-a-theme'|'newer' } */
function importFile(text) {
  if (typeof text !== 'string' || text.length > MAX_FILE) return { ok: false, reason: 'too-large' }
  let j
  try { j = JSON.parse(text.replace(/^\uFEFF/, '')) } catch { return { ok: false, reason: 'unreadable' } }
  if (!obj(j) || j.format !== FILE_FORMAT || !obj(j.theme)) return { ok: false, reason: 'not-a-theme' }
  if (typeof j.version !== 'number' || j.version > FILE_VERSION) return { ok: false, reason: 'newer' }
  const doc = clean(j.theme)
  if (doc.system) delete doc.system.wallpaper
  delete doc.programs                                      // someone else's file never reaches into the user's programs
  return { ok: true, name: cleanName(j.name) || 'Theme', doc }
}

module.exports = { FILE_FORMAT, FILE_VERSION, MAX_FILE, clean, fromPreset, freeDoc, exportFile, importFile, cleanName }
