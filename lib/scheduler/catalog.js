'use strict'
// Scheduler catalog: the ONE list of what a routine may do, when it may run and what a routine spec may contain. A routine is one Windows scheduled
// task that runs one or more steps under conditions. File-cleaning steps are the Cleanup tab's own targets (lib/cleanup/targets.js), so their folders,
// minimum ages and protections are the same in both places. Nothing the page sends is trusted: normalizeSpec() is the only way to build a spec.
const targets = require('../cleanup/targets')

const GROUPS = ['clean', 'speed', 'network']
const LANES = ['safe', 'cost', 'permanent']
const KINDS = ['startup', 'logon', 'hourly', 'daily', 'weekly']
const WEEKS = [1, 2, 4]
const HOURS = [1, 2, 4, 6, 12]
const DELAYS = [0, 2, 5, 10]
const DOWNLOAD_AGE_HOURS = 30 * 24
const LABEL_MAX = 60

// Run order is catalog order: files first, then the drive, then memory, then the network.
//   target: a lib/cleanup target id (folders + rules come from there). lane: 'safe' | 'cost' (rebuilds with a cost) | 'permanent' (cannot be rebuilt).
const STEPS = [
  { id: 'clean-temp', group: 'clean', lane: 'safe', icon: 'trash', target: 'clean-temp' },
  { id: 'clean-errorlogs', group: 'clean', lane: 'safe', icon: 'bug-slash', target: 'clean-errorlogs' },
  { id: 'clean-deliveryopt', group: 'clean', lane: 'safe', icon: 'cloud-arrow-down', target: 'clean-deliveryopt' },
  { id: 'clean-nvidia', group: 'clean', lane: 'cost', icon: 'microchip', target: 'clean-nvidia', requires: 'nvidia' },
  { id: 'clean-amd-shader', group: 'clean', lane: 'cost', icon: 'microchip', target: 'clean-amd-shader', requires: 'amd' },
  // Not a Cleanup target: Cleanup never clears Downloads. Kept from the old tab, narrowed to files untouched for 30 days.
  { id: 'clean-downloads', group: 'clean', lane: 'permanent', icon: 'folder-open', minAgeHours: DOWNLOAD_AGE_HOURS },
  { id: 'optimize-drive', group: 'speed', lane: 'safe', icon: 'hard-drive' },
  { id: 'free-ram', group: 'speed', lane: 'cost', icon: 'memory' },
  { id: 'flush-dns', group: 'network', lane: 'safe', icon: 'network-wired' },
]
const BY_ID = new Map(STEPS.map(s => [s.id, s]))
const get = id => BY_ID.get(id) || null
const isSweep = s => !!(s && (s.target || s.id === 'clean-downloads'))
const targetOf = s => (s && s.target ? targets.get(s.target) : null)

/** The old tab named its tasks after the action (JT_ClearTemp). */
const LEGACY_NAMES = { ClearTemp: 'clean-temp', FlushDNS: 'flush-dns', ClearNvidiaCacheFiles: 'clean-nvidia', DefragC: 'optimize-drive', CleanRAM: 'free-ram', CleanDownloads: 'clean-downloads' }
const legacyStep = taskName => LEGACY_NAMES[String(taskName || '').replace(/^JT_/, '')] || null

const DEFAULT_OPTS = { skipGame: true, acOnly: true, wake: false, catchUp: true }

// Starting points offered by the composer. `vendor` ones are offered only on a PC with that GPU.
const STARTERS = [
  { id: 'tuneup', icon: 'wand-magic-sparkles', steps: ['clean-temp', 'clean-errorlogs', 'clean-deliveryopt', 'flush-dns'], when: { kind: 'weekly', days: [0], time: '03:00', every: 1 } },
  { id: 'signin', icon: 'right-to-bracket', steps: ['clean-temp', 'flush-dns'], when: { kind: 'logon', delay: 2 } },
  { id: 'shaders-nvidia', icon: 'cubes', vendor: 'nvidia', steps: ['clean-nvidia'], when: { kind: 'weekly', days: [0], time: '04:00', every: 4 } },
  { id: 'shaders-amd', icon: 'cubes', vendor: 'amd', steps: ['clean-amd-shader'], when: { kind: 'weekly', days: [0], time: '04:00', every: 4 } },
]

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const pick = (v, list, fallback) => (list.includes(Number(v)) ? Number(v) : fallback)
/** A label is shown in lists and stored in the task: no control characters or line separators, trimmed, bounded. */
const cleanLabel = v => String(typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LABEL_MAX)
function cleanTime(v) {
  const s = String(v || '')
  const padded = /^\d:\d\d$/.test(s) ? '0' + s : s
  return TIME_RE.test(padded) ? padded : null
}

/**
 * Raw input -> { ok, spec, errors: { field: code } }. The spec keeps only what its schedule kind uses, in a fixed key order, so two specs that
 * mean the same thing serialise the same. `requireAck`: a permanent step needs raw.ack === true.
 */
function normalizeSpec(raw, { requireAck = true } = {}) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const errors = {}
  const wanted = new Set(Array.isArray(r.steps) ? r.steps.slice(0, 40).filter(x => typeof x === 'string') : [])
  const steps = STEPS.filter(s => wanted.has(s.id)).map(s => s.id)
  if (!steps.length) errors.steps = 'no_steps'
  if (requireAck && steps.some(id => get(id).lane === 'permanent') && r.ack !== true) errors.ack = 'ack'
  const w = r.when && typeof r.when === 'object' ? r.when : {}
  const kind = KINDS.includes(w.kind) ? w.kind : null
  let when = null
  if (!kind) errors.when = 'no_kind'
  else if (kind === 'startup' || kind === 'logon') when = { kind, delay: pick(w.delay, DELAYS, 0) }
  else if (kind === 'hourly') when = { kind, hours: pick(w.hours, HOURS, 6) }
  else {
    const time = cleanTime(w.time)
    if (!time) errors.time = 'bad_time'
    if (kind === 'daily') when = { kind, time: time || '03:00' }
    else {
      const days = [...new Set((Array.isArray(w.days) ? w.days.slice(0, 14) : []).map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b)
      if (!days.length) errors.days = 'no_days'
      when = { kind, time: time || '03:00', days, every: pick(w.every, WEEKS, 1) }
    }
  }
  const o = r.opts && typeof r.opts === 'object' ? r.opts : {}
  const flag = k => (typeof o[k] === 'boolean' ? o[k] : DEFAULT_OPTS[k])
  const timed = kind === 'hourly' || kind === 'daily' || kind === 'weekly'   // waking and catching up only mean something for a clock time
  const opts = { skipGame: flag('skipGame'), acOnly: flag('acOnly'), wake: timed && flag('wake'), catchUp: timed && flag('catchUp') }
  const spec = { v: 1, steps, when, opts, label: cleanLabel(r.label) }
  return { ok: !Object.keys(errors).length, spec, errors }
}

module.exports = {
  GROUPS, LANES, KINDS, WEEKS, HOURS, DELAYS, DOWNLOAD_AGE_HOURS, LABEL_MAX, STEPS, STARTERS, DEFAULT_OPTS, LEGACY_NAMES,
  get, isSweep, targetOf, legacyStep, cleanLabel, cleanTime, normalizeSpec,
}
