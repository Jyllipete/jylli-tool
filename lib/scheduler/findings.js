'use strict'
// The ONE list of what the Scheduler tab may tell the user, with every threshold named. Each finding comes from a measured fact and offers a real
// action (UMD, pure). A dismissible finding can be hidden; a failing routine cannot.
;(function (root) {
  const O = root.JylliSchedOccur || (typeof require === 'function' ? require('./occurrences') : null)
  const SHADER_MIN_DAYS = 7        // clearing shader caches more often than this means the games rebuild them (stutter) again and again
  const RAM_MIN_HOURS = 6          // the standby list refills by itself; emptying it more often only throws away useful cache
  const SHADER_STEPS = ['clean-nvidia', 'clean-amd-shader']
  const ORDER = { bad: 0, warn: 1, info: 2 }

  /**
   * routines: lib/scheduler/model.js routines. defragOn: Windows' own scheduled drive optimisation is enabled (true | false | null).
   * -> [{ id, kind, tone, routines: [ids], vars, fix: { act, id? } | null, dismissible }]
   */
  function build({ routines, defragOn = null, dismissed = [] }) {
    const list = Array.isArray(routines) ? routines : []
    const on = list.filter(r => r.enabled)
    const out = []
    const add = (kind, tone, ids, vars, fix, dismissible = true, key = ids[0]) => out.push({ id: kind + ':' + key, kind, tone, routines: ids, vars, fix, dismissible })
    for (const r of on) {
      if (r.failing) add('failing', 'bad', [r.id], { code: r.codeHex }, { act: 'history', id: r.id }, false)
      else if (r.missed > 0 && !r.opts.wake && O.isTimed(r.when)) add('missed', 'warn', [r.id], { n: r.missed }, r.origin === 'jylli' ? { act: 'wake', id: r.id } : r.upgradable ? { act: 'upgrade', id: r.id } : null)
      const hours = O.intervalHours(r.when)
      if (hours != null && hours < SHADER_MIN_DAYS * 24 && r.steps.some(s => SHADER_STEPS.includes(s))) add('shaderOften', 'warn', [r.id], { days: SHADER_MIN_DAYS }, r.origin === 'jylli' ? { act: 'weekly', id: r.id } : null)
      if (hours != null && hours < RAM_MIN_HOURS && r.steps.includes('free-ram')) add('ramOften', 'warn', [r.id], { hours: RAM_MIN_HOURS }, r.origin === 'jylli' ? { act: 'daily', id: r.id } : null)
    }
    const old = list.filter(r => r.origin === 'legacy')
    if (old.length) {
      const can = old.filter(r => r.upgradable)
      add('legacy', 'warn', old.map(r => r.id), { n: old.length }, can.length ? { act: 'upgrade', id: can[0].id } : null, true, old.map(r => r.id).join(','))
    }
    const byStep = new Map()
    // Only the same kind of schedule counts: a weekly tune-up and a sign-in tidy that both clear temp files are a normal pair.
    for (const r of on) for (const s of r.steps) { const k = s + ':' + r.when.kind; if (!byStep.has(k)) byStep.set(k, { step: s, ids: [] }); byStep.get(k).ids.push(r.id) }
    const seen = new Set()   // two routines that share several steps are reported once
    for (const { step: stepId, ids } of byStep.values()) if (ids.length > 1 && !seen.has(ids.join(','))) { seen.add(ids.join(',')); add('duplicate', 'info', ids, { step: stepId, n: ids.length }, { act: 'show', id: ids[1] }, true, stepId + ':' + ids.join(',')) }
    if (defragOn === true) {
      const r = on.find(x => x.steps.includes('optimize-drive'))
      if (r) add('windowsDefrag', 'info', [r.id], {}, { act: 'pause', id: r.id })
    }
    const hidden = new Set(dismissed || [])
    return out.filter(f => !(f.dismissible && hidden.has(f.id))).sort((a, b) => ORDER[a.tone] - ORDER[b.tone])
  }

  /** The one word of the stage. */
  function verdict(routines, findings) {
    const list = Array.isArray(routines) ? routines : []
    if (!list.length) return { kind: 'none', tone: 'idle', n: 0 }
    const needs = new Set((findings || []).filter(f => f.tone !== 'info').flatMap(f => f.routines))
    if (needs.size) return { kind: 'attention', tone: (findings || []).some(f => f.tone === 'bad') ? 'danger' : 'warn', n: needs.size }
    if (!list.some(r => r.enabled)) return { kind: 'paused', tone: 'idle', n: list.length }
    return { kind: 'healthy', tone: 'ok', n: list.filter(r => r.enabled).length }
  }

  const api = { SHADER_MIN_DAYS, RAM_MIN_HOURS, SHADER_STEPS, build, verdict }
  root.JylliSchedFindings = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
