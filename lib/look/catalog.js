'use strict'
// Personalize (Windows customization): the only list of controls, their limits, how each one is done, and the built-in presets.
// method: 'doc' = a documented Windows call, 'win' = the value Windows' own Settings page writes, 'exp' = experimental (off by default).
// need: a capability key the helper reports (tools/JylliLook); a control without it is shown disabled with reason `why`.

const MATERIALS = ['none', 'clear', 'glass', 'mica', 'micaalt', 'acrylic']
const CORNERS = ['default', 'round', 'small', 'square']
const POSITIONS = ['center', 'tile', 'stretch', 'fit', 'fill', 'span']
const BATTERY = ['reduce', 'off', 'keep']
const SYSTEM_KEYS = ['appsLight', 'systemLight', 'accent', 'accentOnTaskbar', 'accentOnTitles', 'wallpaper']
const FREE_SYSTEM_KEYS = ['appsLight', 'systemLight', 'accent', 'wallpaper']
// Programs where seeing through, or a recoloured title, gets in the way of the work. Editable by the user.
const DEFAULT_EXCLUDED = ['photoshop.exe', 'lightroom.exe', 'afterfx.exe', 'adobe premiere pro.exe', 'illustrator.exe', 'resolve.exe', 'obs64.exe']

const c = (id, section, type, method, more) => ({ id, section, type, method, ...more })
const CONTROLS = [
  c('material', 'glass', 'choice', 'doc', { options: MATERIALS, need: 'material', why: 'needs22621' }),
  c('opacity', 'glass', 'range', 'doc', { min: 60, max: 100, def: 100 }),
  c('tint', 'glass', 'color', 'doc', { need: 'glass', why: 'needs22621' }),
  c('tintStrength', 'glass', 'range', 'doc', { min: 0, max: 100, def: 0, need: 'glass', why: 'needs22621' }),
  c('blurStrength', 'glass', 'range', 'doc', { min: 0, max: 100, def: 50, need: 'blurStrength', why: 'noBlurStrength' }),
  c('corners', 'frame', 'choice', 'doc', { options: CORNERS, need: 'corners', why: 'needs22000' }),
  c('darkTitle', 'frame', 'toggle', 'doc', { need: 'colors', why: 'needs22000' }),
  c('caption', 'frame', 'color', 'doc', { need: 'colors', why: 'needs22000' }),
  c('text', 'frame', 'color', 'doc', { need: 'colors', why: 'needs22000' }),
  c('border', 'frame', 'color', 'doc', { need: 'colors', why: 'needs22000' }),
  c('appsLight', 'desktop', 'mode', 'win'),
  c('systemLight', 'desktop', 'mode', 'win'),
  c('accent', 'desktop', 'color', 'win'),
  c('accentOnTitles', 'desktop', 'toggle', 'win'),
  c('accentOnTaskbar', 'desktop', 'toggle', 'win'),
  c('wallpaper', 'desktop', 'picture', 'doc'),
  c('seethrough', 'experimental', 'range', 'exp', { min: 60, max: 99, def: 90, need: 'taskbarSeethrough', why: 'needs22621' }),
]

// Presets keep the user's wallpaper. tint 'auto' follows light or dark mode; 'wallpaper' comes from the picture.
const win = more => ({ enabled: true, material: 'none', opacity: 100, tintStrength: 0, corners: 'round', ...more })
const PRESETS = [
  { id: 'clear-glass', windows: win({ material: 'clear', opacity: 90 }) },
  { id: 'frosted', windows: win({ material: 'glass', opacity: 89, tint: 'auto', tintStrength: 38 }) },
  { id: 'dark-glass', windows: win({ material: 'glass', opacity: 91, tint: '#0b0e14', tintStrength: 48, darkTitle: true }), system: { appsLight: false, systemLight: false } },
  { id: 'quiet-mica', windows: win({ material: 'mica' }) },
  { id: 'from-wallpaper', windows: win({ material: 'glass', opacity: 90, tint: 'wallpaper', tintStrength: 34 }), system: { accent: 'wallpaper' } },
]
const AUTO_TINT = { light: '#eef1f6', dark: '#10131a' }

// The Windows settings the helper can set by id (the same file is built into JylliLook.exe).
const SETTINGS = require('./settings.json').settings
// Windhawk effects and the engine that runs them. The helper compiles the same file in, so only what is listed can ever run.
// Whole setups: listed settings and effects together. Applied through the same trial as everything else.
const DESKTOPS = require('./desktops.json').desktops
const { effects: EFFECTS, engine: ENGINE, limitMb: LIMIT_MB } = require('./effects.json')

const byId = Object.fromEntries(CONTROLS.map(x => [x.id, x]))
const presetById = id => PRESETS.find(p => p.id === id) || null

module.exports = { MATERIALS, CORNERS, POSITIONS, BATTERY, SYSTEM_KEYS, FREE_SYSTEM_KEYS, DEFAULT_EXCLUDED, CONTROLS, SETTINGS, EFFECTS, DESKTOPS, ENGINE, LIMIT_MB, PRESETS, AUTO_TINT, byId, presetById }
