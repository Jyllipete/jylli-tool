'use strict'
// What each Premium feature is doing on this PC right now, for the Premium page. Pure: main hands it the saved settings, the state files the
// features already wrote and what is already known about the hardware. It starts no scan and no PowerShell, so what cannot be known from
// those is not claimed: a tool with no on/off reads 'ready', and a hardware need nobody has read yet does not count against the PC.
//   state: 'on' | 'off' | 'ready' | 'nofit' (with why) | 'unknown' (its file could not be read)
const Catalog = require('./catalog')

// The state files, by the name build() reads them under. main reads each with its own safe JSON reader.
const FILES = {
  autopilot: 'jt_cleanup_autopilot.json', debloat: 'jt_debloat.json', startup: 'jt_startup.json', apps: 'jt_apps.json',
  cpumem: 'jt_cpumem.json', look: 'jt_look.json', bios: 'jt_bios.json',
}

const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})
const count = v => Object.keys(obj(v)).length
const onOff = v => ({ state: v ? 'on' : 'off' })
const READY = { state: 'ready' }

// Remembered state of an engine page's switch: settings.tweak_<id>.
const applied = (s, ids) => ids.some(id => s['tweak_' + id] === 'applied')
const switchIds = featureId => Catalog.get(featureId).gates.filter(g => /^(cpumem|gpu|power):/.test(g)).map(g => g.split(':')[1])

const READERS = {
  // the three automations only act on a game the Game Watcher noticed
  autoPulse: ({ s }) => (s.gameWatcherEnabled ? onOff(s.autoPulseEnabled) : onOff(false)),
  gameShield: ({ s }) => (s.gameWatcherEnabled ? onOff(s.gameShieldEnabled) : onOff(false)),
  updateGuard: ({ s }) => (s.gameWatcherEnabled ? onOff(s.updateGuardEnabled) : onOff(false)),
  fpsHud: ({ s }) => onOff(s.ariaFpsHudEnabled),
  aria: ({ s }) => onOff(s.ariaEnabled),
  maxMode: ({ s }) => onOff(s.aom_intensity === 'max'),
  liveTuner: ({ s }) => onOff(s.aom_tuner === 'on'),
  corePower: ({ s }) => onOff(applied(s, switchIds('corePower'))),
  gpuSched: ({ s }) => onOff(applied(s, switchIds('gpuSched'))),
  powerPlans: ({ s }) => onOff(applied(s, switchIds('powerPlans'))),
  tradeoffs: ({ s }) => onOff(applied(s, switchIds('tradeoffs'))),
  quietApps: ({ f }) => { const r = obj(f.apps.rules); return onOff(r.enabled === true && Object.values(obj(r.picks)).includes('quiet')) },
  gameCores: ({ f }) => onOff(count(f.cpumem.pinned) + count(f.cpumem.priority) > 0),
  autopilot: ({ f }) => onOff(f.autopilot.mode === 'weekly' || f.autopilot.mode === 'threshold'),
  debloatGuard: ({ f }) => onOff(!!obj(f.debloat.guard).mode && f.debloat.guard.mode !== 'off'),
  startupGuard: ({ f }) => onOff(count(f.startup.pinned) > 0),
  themes: ({ f }) => (Array.isArray(f.look.themes) && f.look.themes.length ? { state: 'on' } : READY),
  biosVisit: ({ f }) => (f.bios.visit ? { state: 'on' } : READY),
}

// Which state file a reader depends on: a file that exists but cannot be read gives 'unknown' instead of a guess.
const NEEDS = {
  quietApps: 'apps', gameCores: 'cpumem', autopilot: 'autopilot', debloatGuard: 'debloat', startupGuard: 'startup', themes: 'look', biosVisit: 'bios',
}

function fitOf(feature, hw) {
  if (feature.fit === 'nvidia' && hw.gpu && !/nvidia|geforce|quadro|\brtx\b|\bgtx\b/i.test(hw.gpu)) return 'noNvidia'
  if (feature.fit === 'fivem' && hw.fivem === false) return 'noFivem'
  return null
}

/**
 * input: { settings, files: { <FILES key>: object | null }, broken: [FILES key], gpu: name | '', fivem: true | false | null }
 * -> { <feature id>: { state, why? } } for every feature of the catalog
 */
function build(input) {
  const i = input || {}
  const s = obj(i.settings), broken = new Set(i.broken || [])
  const f = Object.fromEntries(Object.keys(FILES).map(k => [k, obj((i.files || {})[k])]))
  const hw = { gpu: String(i.gpu || ''), fivem: i.fivem }
  return Object.fromEntries(Catalog.FEATURES.map(feature => {
    const why = fitOf(feature, hw)
    if (why) return [feature.id, { state: 'nofit', why }]
    if (NEEDS[feature.id] && broken.has(NEEDS[feature.id])) return [feature.id, { state: 'unknown' }]
    const read = READERS[feature.id]
    return [feature.id, Object.assign({}, read ? read({ s, f }) : READY)]
  }))
}

module.exports = { build, FILES, READERS }
