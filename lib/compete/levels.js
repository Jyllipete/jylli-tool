'use strict'
// The ONLY list of game settings Competitive Mode may change, and the value each level takes them to (docs/COMPETE_EVIDENCE.md). Pure.
// Three levels on top of "off":
//   look       costs that are hard to see: reflection anti-aliasing, particle and long shadows, the highest MSAA step
//   balanced   middle steps, mostly on the side that limits this PC (processor or graphics card)
//   max        the lowest useful steps
// Rules that hold for every level:
//   - a setting is only ever made cheaper; a value the player already has below the target stays
//   - resolution, render scale, texture quality and texture filtering are never touched
//   - a key that is not already in the game's file is never added
const Gfx = require('../fivem/graphics')

const LEVELS = ['off', 'look', 'balanced', 'max']
// Which curated title (lib/games/known.js) has its settings in which format. A title not listed has no graphics levels.
const KINDS = { fivem: 'gta', gtav: 'gta', cs2: 'cs2', apex: 'apex', fortnite: 'fortnite', minecraft: 'minecraft' }
const supports = kind => Object.prototype.hasOwnProperty.call(KINDS, kind)

const num = v => (/^-?\d+(\.\d+)?$/.test(String(v).trim()) ? Number(v) : null)
const same = (a, b) => (num(a) != null && num(b) != null ? Math.abs(num(a) - num(b)) < 1e-6 : String(a).toLowerCase() === String(b).toLowerCase())

// ── GTA V and FiveM (gta5_settings.xml) ─────────────────────────────────────
const GTA_LOOK = { ReflectionMSAA: '0', MSAA: '4', Shadow_LongShadows: 'false', Shadow_ParticleShadows: 'false', UltraShadows_Enabled: 'false', HdStreamingInFlight: 'false', TXAA_Enabled: 'false' }
const GTA_BALANCED = { MSAA: '2' }                       // the middle step, where the shared preset says "off"
const GTA_NEVER = new Set(['TextureQuality', 'AnisotropicFiltering', 'Windowed', 'PauseOnFocusLoss', 'VSync'])
const GTA_COSTLY = 3                                     // impact from which the side that is not limiting is lowered too

/** Is `to` cheaper than the file's `cur`? Options run cheap -> expensive in lib/fivem/graphics.js. */
function cheaper(def, cur, to) {
  const i = def.opts.findIndex(o => same(o[0], cur)), j = def.opts.findIndex(o => same(o[0], to))
  if (j < 0) return false
  if (i >= 0) return j < i
  return num(cur) != null && num(to) != null && num(to) < num(cur)
}

function gtaTargets(level, side) {
  const out = {}
  const take = (key, to) => { if (!GTA_NEVER.has(key) && Gfx.BY_KEY[key]) out[key] = to }
  if (level === 'look') { for (const [k, v] of Object.entries(GTA_LOOK)) take(k, v); return out }
  if (level === 'balanced') {
    for (const [k, v] of Object.entries(GTA_LOOK)) take(k, v)
    for (const d of Gfx.DEFS) {
      if (d.group === 'display' || GTA_NEVER.has(d.key)) continue
      const limiting = !side || (Gfx.LOAD_KEYS[side] || []).includes(d.key)
      if (limiting || d.impact >= GTA_COSTLY) take(d.key, GTA_BALANCED[d.key] || d.bal)
    }
    return out
  }
  if (level === 'max') for (const d of Gfx.DEFS) if (d.group !== 'display') take(d.key, d.perf)
  return out
}

function gta(level, side, values) {
  const out = []
  const targets = gtaTargets(level, side)
  for (const [key, to] of Object.entries(targets)) {
    const cur = values[key]
    if (cur == null) continue
    // FXAA costs almost nothing and stands in for the MSAA that is taken away; it is never switched off here.
    if (key === 'FXAA_Enabled') continue
    if (cheaper(Gfx.BY_KEY[key], cur, to)) out.push({ key, from: String(cur), to: Gfx.canonValue(key, to) })
  }
  const msaaOff = out.some(c => c.key === 'MSAA' && c.to === '0')
  if (msaaOff && values.FXAA_Enabled != null && /^false$/i.test(values.FXAA_Enabled)) out.push({ key: 'FXAA_Enabled', from: values.FXAA_Enabled, to: 'true' })
  return out
}

// ── games whose file is kv / ini / options (lib/gameconfig) ─────────────────
// ['max', n] lowers a number to n when it is above. ['set', v] sets a value that is cheaper or removes a delay.
const cap = n => ['max', n]
const set = v => ['set', v]
const U = '/Script/FortniteGame.FortGameUserSettings|'

const RULES = {
  cs2: {
    look: { 'setting.msaa_samples': cap(4), 'setting.videocfg_particle_detail': cap(2), 'setting.videocfg_ao_detail': cap(2) },
    balanced: { 'setting.msaa_samples': cap(2), 'setting.videocfg_shadow_detail': cap(1), 'setting.videocfg_particle_detail': cap(1), 'setting.videocfg_ao_detail': cap(1), 'setting.mat_vsync': set('0') },
    max: { 'setting.msaa_samples': cap(0), 'setting.videocfg_shadow_detail': cap(1), 'setting.videocfg_particle_detail': cap(0), 'setting.videocfg_ao_detail': cap(0), 'setting.mat_vsync': set('0') },
  },
  apex: {
    look: {},
    balanced: { 'setting.mat_vsync_mode': set('0') },
    max: { 'setting.mat_vsync_mode': set('0') },
  },
  fortnite: {
    look: { [U + 'sg.ShadowQuality']: cap(2), [U + 'sg.PostProcessQuality']: cap(2), [U + 'sg.EffectsQuality']: cap(2) },
    balanced: { [U + 'sg.ShadowQuality']: cap(1), [U + 'sg.PostProcessQuality']: cap(1), [U + 'sg.EffectsQuality']: cap(1), [U + 'sg.FoliageQuality']: cap(1), [U + 'bMotionBlur']: set('False'), [U + 'bUseVSync']: set('False') },
    max: { [U + 'sg.ShadowQuality']: cap(0), [U + 'sg.PostProcessQuality']: cap(0), [U + 'sg.EffectsQuality']: cap(0), [U + 'sg.FoliageQuality']: cap(0), [U + 'sg.AntiAliasingQuality']: cap(1), [U + 'bShowGrass']: set('False'), [U + 'bMotionBlur']: set('False'), [U + 'bUseVSync']: set('False') },
  },
  minecraft: {
    look: { simulationDistance: cap(12) },
    balanced: { simulationDistance: cap(8), renderDistance: cap(12), particles: cap(1), entityShadows: set('false'), enableVsync: set('false') },
    max: { simulationDistance: cap(5), renderDistance: cap(8), particles: cap(2), entityShadows: set('false'), enableVsync: set('false') },
  },
}
// "particles" counts the other way round (0 All .. 2 Minimal): a higher number is cheaper.
const REVERSED = new Set(['particles'])

function listed(kind, level, values) {
  const out = []
  const rules = (RULES[kind] && RULES[kind][level]) || {}
  for (const [key, [how, to]] of Object.entries(rules)) {
    const cur = values[key]
    if (cur == null) continue
    if (how === 'set') { if (!same(cur, to)) out.push({ key, from: String(cur), to: String(to) }); continue }
    const n = num(cur)
    if (n == null) continue
    if (REVERSED.has(key) ? n < to : n > to) out.push({ key, from: String(cur), to: String(to) })
  }
  return out
}

/**
 * kind: a curated title id. level: LEVELS. values: the game file's current { key: text }. side: 'cpu' | 'gpu' | null (not known).
 * -> [{ key, from, to }], only for keys the file has and only where the level is cheaper than what is there.
 */
function changes(kind, level, values, side) {
  const fmt = KINDS[kind]
  if (!fmt || !LEVELS.includes(level) || level === 'off' || !values) return []
  return fmt === 'gta' ? gta(level, side === 'cpu' || side === 'gpu' ? side : null, values) : listed(fmt, level, values)
}

/** Which part held the game back in recorded sessions, from the processor and graphics busy time of each frame. null = not clear. */
function limitingSide(sessions) {
  const rows = (sessions || []).map(s => s && s.summary).filter(s => s && s.cpuBusyMs > 0 && s.gpuBusyMs > 0).slice(0, 8)
  if (!rows.length) return null
  const median = a => { const x = [...a].sort((p, q) => p - q); return x[x.length >> 1] }
  const cpu = median(rows.map(r => r.cpuBusyMs)), gpu = median(rows.map(r => r.gpuBusyMs))
  return cpu >= gpu * 1.1 ? 'cpu' : gpu >= cpu * 1.1 ? 'gpu' : null
}

module.exports = { LEVELS, KINDS, supports, changes, limitingSide, same }
