'use strict'
// Competitive Mode planner: from the user's options, facts about this PC and the tier, decide which session steps run.
// Pure, UMD. This is the only list of what Competitive Mode may change (docs/COMPETE_EVIDENCE.md); the values the graphics step
// may write are listed in lib/compete/levels.js. Every step is
//   apply    runs at Start, is undone when the game closes
//   testing  the measured test switches it on and off while you play and keeps it only if it helps
//   skipped  does not fit this PC (carries a reason)
//   locked   Premium step on a free account (carries nothing to run)
// Left out on purpose: GPU priority, I/O priority on the game, timer tricks, registry "FPS tweaks", closing steamwebhelper.
;(function (root) {
  const HIGH_PERF = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c'
  const BALANCED = '381b4222-f694-41f0-9685-ff5bb260df2e'
  const PRIORITIES = ['normal', 'above', 'high']          // never Realtime
  const LEVEL = { normal: 'Normal', above: 'AboveNormal', high: 'High' }
  const GRAPHICS = ['off', 'look', 'balanced', 'max']
  const CORE_KINDS = ['all', 'pcores', 'vcache', 'skip0', 'custom']
  const MIN_CUSTOM = 4                                     // same floor as lib/cpumem/affinity.js MIN_LOGICAL
  const RAM_FULL = 85                                      // % of memory in use above which clearing cached files is worth anything
  // Order is the order steps run in (reverse on undo). `launch`: written before the game starts, because a game reads it once.
  const STEPS = [
    { id: 'graphics', premium: true, launch: true },
    { id: 'priority', premium: false },
    { id: 'eco', premium: false },
    { id: 'power', premium: false, proof: true },
    { id: 'standby', premium: false },
    { id: 'cores', premium: true },
    { id: 'shield', premium: true },
    { id: 'services', premium: true, proof: true },
    { id: 'guard', premium: true, proof: true },
    { id: 'tray', premium: false },
  ]
  const DEFAULTS = { graphics: 'look', priority: 'above', eco: true, power: true, standby: false, cores: 'all', customCpus: [], shield: false, services: false, guard: true, proof: true, tray: false }
  // Steps that change nothing about the game or Windows, so they are not counted as "changes in place"
  const QUIET = new Set(['tray', 'guard'])

  function normalize(o) {
    o = o || {}
    const out = Object.assign({}, DEFAULTS)
    if (GRAPHICS.includes(o.graphics)) out.graphics = o.graphics
    if (PRIORITIES.includes(o.priority)) out.priority = o.priority
    for (const k of ['eco', 'power', 'standby', 'shield', 'services', 'guard', 'proof', 'tray']) if (typeof o[k] === 'boolean') out[k] = o[k]
    if (CORE_KINDS.includes(o.cores)) out.cores = o.cores
    out.customCpus = Array.isArray(o.customCpus) ? [...new Set(o.customCpus.filter(n => Number.isInteger(n) && n >= 0 && n < 64))].sort((a, b) => a - b) : []
    return out
  }

  const wanted = (o, id) => (id === 'priority' ? o.priority !== 'normal' : id === 'cores' ? o.cores !== 'all' : id === 'graphics' ? o.graphics !== 'off' : !!o[id])

  /**
   * The graphics step, decided before the game starts. gfx: lib/compete/graphics.js preview() result. attached: the game already runs.
   * -> step | null (not wanted)
   */
  function graphicsStep({ opts, premium, gfx, attached }) {
    const o = normalize(opts)
    if (o.graphics === 'off') return null
    if (!premium) return { id: 'graphics', state: 'locked' }
    const skip = reason => ({ id: 'graphics', state: 'skipped', reason })
    if (!gfx || gfx.reason === 'unsupported') return skip('gfx-unsupported')
    if (!gfx.ok) return skip(gfx.reason === 'no-file' ? 'gfx-no-file' : 'gfx-unreadable')
    if (!gfx.changes.length) return skip('gfx-already')
    if (attached) return skip('gfx-running')
    return { id: 'graphics', state: 'apply', level: o.graphics, changes: gfx.changes }
  }

  /**
   * f: { form, dualCcdX3d, activePlan:{guid,name}|null, highPerfAvailable, coreKinds:[kinds valid on this PC], logical, gameCls,
   *      ramPct, coreRule, guard: helper available, proof: { verdict }|null, frames: frame recording available }
   * -> { opts, steps:[{ id, state, reason?, ...detail }], applied:n }   The graphics step is planned by graphicsStep().
   */
  function plan(req) {
    const { opts, facts, premium } = req || {}
    const o = normalize(opts), f = facts || {}
    const steps = []
    const guid = f.activePlan && f.activePlan.guid ? String(f.activePlan.guid).toLowerCase() : null
    const testing = !!(premium && o.proof && f.frames)
    const measured = (f.proof && f.proof.levers) || {}
    for (const s of STEPS) {
      if (s.launch || !wanted(o, s.id)) continue
      if (s.premium && !premium) { steps.push({ id: s.id, state: 'locked' }); continue }
      const skip = reason => steps.push({ id: s.id, state: 'skipped', reason })
      const go = extra => {
        // A step the test can switch: measured before for this game -> keep or leave it out; not measured yet -> the test decides.
        if (s.proof && testing && s.id !== 'guard') {
          if (measured[s.id] === 'drop') return skip('no-gain')
          if (measured[s.id] !== 'keep') return steps.push(Object.assign({ id: s.id, state: 'testing' }, extra))
          return steps.push(Object.assign({ id: s.id, state: 'apply', measured: true }, extra))
        }
        steps.push(Object.assign({ id: s.id, state: 'apply' }, extra))
      }
      if (s.id === 'priority') {
        if (f.gameCls && f.gameCls !== 'Normal' && f.gameCls !== 'BelowNormal') skip('already-set')
        else go({ level: LEVEL[o.priority] })
      } else if (s.id === 'power') {
        if (f.form === 'laptop') skip('laptop')
        else if (f.dualCcdX3d === true) skip('x3d')
        else if (!guid) skip('unknown')
        else if (guid === HIGH_PERF) skip('already-high')
        else if (guid !== BALANCED) skip('not-balanced')
        else if (f.highPerfAvailable !== true) skip('no-high')
        else go({ from: guid, to: HIGH_PERF })
      } else if (s.id === 'standby') {
        if (!(f.ramPct >= 0)) skip('unknown-ram')
        else if (f.ramPct < RAM_FULL) skip('ram-free')
        else go()
      } else if (s.id === 'cores') {
        if (f.coreRule) skip('own-rule')       // the player's own rule from CPU & Memory stays
        else if (o.cores === 'custom') {
          if (o.customCpus.length < MIN_CUSTOM) skip('custom-too-few')
          else if (f.logical && o.customCpus.some(n => n >= f.logical)) skip('custom-invalid')
          else if (f.logical && o.customCpus.length >= f.logical) skip('custom-all')
          else go({ kind: 'custom', cpus: o.customCpus })
        } else if (!Array.isArray(f.coreKinds) || !f.coreKinds.includes(o.cores)) skip('not-on-this-pc')
        else go({ kind: o.cores })
      } else if (s.id === 'guard') {
        if (f.guard === false) skip('no-helper')
        else go()
      } else go()
    }
    return { opts: o, steps, applied: steps.filter(x => x.state === 'apply' && !QUIET.has(x.id)).length }
  }

  const api = { plan, graphicsStep, normalize, STEPS, DEFAULTS, PRIORITIES, LEVEL, GRAPHICS, CORE_KINDS, MIN_CUSTOM, RAM_FULL, HIGH_PERF, BALANCED, QUIET }
  root.JylliCompetePlan = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
