'use strict'
// The Scheduler service. One read of Windows' tasks + the receipts file is the whole truth; every change is READ BACK before it reports success.
// deps: { runPS(script, ms) -> { ok, out }, isPremium() -> bool, state: { read(), write(obj) }, env, fs?, receipts: { read() -> text, write(text) },
//         gameExes() -> [exe], gpuVendors() -> ['nvidia'|'amd'] | null, restoreSchedule() -> { days, nextAt } | null, emit?(channel, payload),
//         now?(), later?(fn, ms) }
const nodeFs = require('fs')
const catalog = require('./catalog')
const scripts = require('./scripts')
const R = require('./receipts')
const M = require('./model')
const F = require('./findings')
const O = require('./occurrences')
const { isJylliTaskName } = require('../validate')

const FRESH_MS = 15000
const RUN_POLL_MS = 2000
const RUN_SETTLE_MS = 20000      // a task that shows no new run after this long is read once more and reported as it is
const RUN_CAP_MS = 11 * 60000    // we stop watching; Windows ends the task itself after RUN_LIMIT_HOURS
const MAX_IDS = 50
const DENIED = /access is denied|0x80070005|PermissionDenied/i
const COLOURS = 6
const DEFAULT_STATE = { lastSeenAt: null, dismissed: [], colours: {} }

/** A colour slot per routine, kept once given: a new routine takes the least used one, so nothing changes colour when the list does. */
function assignColours(names, saved) {
  const out = {}, used = new Array(COLOURS).fill(0)
  for (const n of names) if (Number.isInteger(saved[n]) && saved[n] >= 0 && saved[n] < COLOURS) { out[n] = saved[n]; used[saved[n]]++ }
  for (const n of [...names].sort()) if (!(n in out)) { const c = used.indexOf(Math.min(...used)); out[n] = c; used[c]++ }
  return out
}

function create(deps) {
  const now = deps.now || Date.now
  const fs = deps.fs || nodeFs
  const later = deps.later || ((fn, ms) => { const t = setTimeout(fn, ms); if (t.unref) t.unref() })
  const emit = (ch, p) => { try { deps.emit && deps.emit(ch, p) } catch { /* the window may be gone */ } }
  const load = () => ({ ...DEFAULT_STATE, ...(deps.state.read() || {}) })
  const save = s => { try { deps.state.write(s) } catch { /* the next save retries */ } }
  const premium = () => { try { return deps.isPremium ? deps.isPremium() === true : false } catch { return false } }
  const runPS = async (script, ms) => { try { return (await deps.runPS(script, ms)) || { ok: false, out: '' } } catch { return { ok: false, out: '' } } }
  const ask = (fn, fallback) => { try { const v = fn && fn(); return v == null ? fallback : v } catch { return fallback } }
  const gate = () => (premium() ? null : { ok: false, error: 'premium_required' })

  let probe = null, snap = null, snapAt = 0, inflight = null, busy = false
  const running = new Map()   // task name -> startedAt, for "Run now"

  const readText = () => String(ask(() => deps.receipts.read(), '') || '')
  const records = () => R.parse(readText())
  const vendors = () => ask(() => deps.gpuVendors(), null)

  function trimReceipts() {
    if (running.size || (probe && probe.tasks.some(t => t.state === 'Running'))) return   // never rewrite under a task that is about to append
    try { const t = R.trimmed(readText()); if (t != null) deps.receipts.write(t) } catch { /* reading still works */ }
  }

  function stepList() {
    const gpu = vendors()
    return catalog.STEPS.map(s => {
      const missing = !!(s.requires && Array.isArray(gpu) && gpu.length && !gpu.includes(s.requires))
      const noHome = s.id === 'clean-downloads' && !(deps.env && deps.env.USERPROFILE)
      return { id: s.id, group: s.group, lane: s.lane, icon: s.icon, requires: s.requires || null, available: !missing && !noHome, why: missing ? 'gpu' : noHome ? 'profile' : null }
    })
  }
  function starterList() {
    const gpu = vendors()
    return catalog.STARTERS.filter(s => !s.vendor || (Array.isArray(gpu) && gpu.includes(s.vendor))).map(s => ({ id: s.id, icon: s.icon, steps: [...s.steps], when: { ...s.when } }))
  }

  function compose() {
    if (!probe) return null
    const t = now()
    const recs = records()
    const state = load()
    const colours = assignColours(probe.tasks.map(x => x.name), state.colours || {})
    const firstVisit = !state.lastSeenAt
    if (firstVisit) state.lastSeenAt = t   // the first visit has nothing "since last time"
    if (firstVisit || JSON.stringify(colours) !== JSON.stringify(state.colours)) save({ ...state, colours })
    const routines = probe.tasks
      .map(task => ({ ...M.routine(task, recs, { now: t, legacyStep: task.spec ? null : catalog.legacyStep(task.name) }), colour: colours[task.name] }))
      .sort((a, b) => (b.enabled - a.enabled) || ((a.nextAt || Infinity) - (b.nextAt || Infinity)) || a.id.localeCompare(b.id))
    const found = F.build({ routines, defragOn: probe.defragOn, dismissed: state.dismissed })
    const away = M.away(recs, state.lastSeenAt)
    if (away) away.items = recs.filter(r => r.at > state.lastSeenAt).slice(-4).reverse().map(r => ({ task: r.task, at: r.at, status: r.status, reason: r.reason, freed: r.freed }))
    return {
      ok: true, at: t, premium: true, admin: probe.admin, routines, summary: M.summary(routines, recs, t), findings: found, verdict: F.verdict(routines, found), away,
      restore: ask(() => deps.restoreSchedule(), null), steps: stepList(), starters: starterList(), systemDrive: scripts.sysDrive(deps.env), watching: [...running.keys()],
    }
  }

  async function scan({ force = false } = {}) {
    const no = gate(); if (no) return no
    if (!force && snap && now() - snapAt < FRESH_MS) return (snap = compose())
    while (inflight) { if (!force) return inflight; await inflight }
    inflight = (async () => {
      const r = await runPS(scripts.probeScript(), 40000)
      const p = scripts.parseProbe(r.out)
      if (!p) return { ok: false, error: 'unread', reason: String(r.err || '').slice(0, 200) }
      probe = p
      trimReceipts()
      snap = compose(); snapAt = now()
      return snap
    })().catch(e => ({ ok: false, error: 'unread', reason: String((e && e.message) || e).slice(0, 200) })).finally(() => { inflight = null })
    return inflight
  }

  const taskOf = id => (probe ? probe.tasks.find(t => t.name === id) || null : null)
  async function routineOf(id) {
    if (!isJylliTaskName(id)) return null
    if (!taskOf(id)) await scan({ force: true })
    return (snap && snap.routines.find(r => r.id === id)) || null
  }
  const refOf = id => { const t = taskOf(id); return t ? { name: t.name, path: t.path } : null }

  /** What saving this spec would do: errors, the next run times, and exactly which folders it touches on this PC. */
  async function preview(raw) {
    const no = gate(); if (no) return no
    const { spec, errors } = catalog.normalizeSpec(raw)
    let runs = []
    if (spec.when && O.isTimed(spec.when) && !errors.time && !errors.days) {
      const t = now() + 60000
      const [first] = O.after({ ...spec.when, every: 1 }, t, 1)
      if (first != null) runs = [first, ...O.after(spec.when, first, 2, first)]
    }
    const touches = spec.steps.map(id => {
      const s = catalog.get(id)
      if (!catalog.isSweep(s)) return { id, lane: s.lane }
      const p = scripts.sweepPlan(s, deps.env, fs)
      const all = [...p.roots, ...p.files]
      return { id, lane: s.lane, hours: p.hours, protect: p.protect, paths: all.slice(0, 12).map(x => ({ path: x, exists: !!ask(() => fs.existsSync(x), false) })), more: Math.max(0, all.length - 12) }
    })
    const games = spec.opts.skipGame ? scripts.processNames(ask(() => deps.gameExes(), [])).length : 0
    return { ok: true, valid: !Object.keys(errors).length, errors, spec, runs, touches, games, systemDrive: scripts.sysDrive(deps.env) }
  }

  /** Register `spec` as task `name`, then read it back. */
  async function write(name, spec, paused) {
    const { encoded, fits } = scripts.encodeTask({ name, spec, env: deps.env, games: ask(() => deps.gameExes(), []), fs })
    if (!fits) return { ok: false, error: 'too_long' }
    const r = await runPS(scripts.registerScript({ name, spec, encoded, env: deps.env, now: now(), paused }), 60000)
    const reg = scripts.parseRegister(r.out)
    const after = await scan({ force: true })
    emit('sched2-changed', { id: name })
    if (!reg.ok) {
      const why = reg.reason || String(r.err || '')
      return { ok: false, error: DENIED.test(why) ? 'not_admin' : /unsafe_folder/.test(why) ? 'unsafe_folder' : 'register_failed', reason: why.slice(0, 200), snapshot: after.ok ? after : undefined }
    }
    if (!after.ok) return { ok: false, error: 'not_confirmed' }
    const task = taskOf(name)
    const same = !!task && task.path === scripts.TASK_PATH && !!task.spec && JSON.stringify(task.spec) === JSON.stringify(spec)
      && scripts.triggerMatches(spec.when, task.triggers) && (String(task.state) === 'Disabled') === !!paused
    return same ? { ok: true, id: name, snapshot: after } : { ok: false, error: 'not_confirmed', snapshot: after }
  }

  async function locked(fn) {
    const no = gate(); if (no) return no
    if (busy) return { ok: false, error: 'busy' }
    busy = true
    try { return await fn() } finally { busy = false }
  }

  const createRoutine = raw => locked(async () => {
    const { ok, spec, errors } = catalog.normalizeSpec(raw)
    if (!ok) return { ok: false, error: 'invalid', errors }
    return write(scripts.newName(spec.steps), spec, false)
  })

  const update = (id, raw) => locked(async () => {
    const r = await routineOf(id)
    if (!r) return { ok: false, error: 'not_found' }
    if (r.origin !== 'jylli') return { ok: false, error: 'legacy' }
    if (r.running) return { ok: false, error: 'running' }
    const { ok, spec, errors } = catalog.normalizeSpec(raw)
    if (!ok) return { ok: false, error: 'invalid', errors }
    return write(r.id, spec, !r.enabled)
  })

  const cleanIds = ids => [...new Set((Array.isArray(ids) ? ids : []).filter(isJylliTaskName))].slice(0, MAX_IDS)

  /** remove / pause / resume several routines; `done(task)` says from the new read whether one really changed. */
  async function bulk(ids, build, done) {
    const want = cleanIds(ids)
    if (!want.length) return { ok: false, error: 'invalid' }
    if (!probe) await scan({ force: true })
    const refs = want.map(refOf).filter(Boolean)
    if (!refs.length) return { ok: false, error: 'not_found' }
    const results = scripts.parseItems((await runPS(build(refs), 60000)).out)
    const after = await scan({ force: true })
    emit('sched2-changed', { ids: want })
    if (!after.ok) return { ok: false, error: 'not_confirmed' }
    const changed = [], failed = []
    for (const ref of refs) {
      if (done(taskOf(ref.name))) changed.push(ref.name)
      else { const why = results.get(ref.name); failed.push({ id: ref.name, reason: why && why !== 'ok' ? why.slice(0, 200) : '' }) }
    }
    const denied = failed.some(x => DENIED.test(x.reason))
    return { ok: !failed.length, error: !failed.length ? undefined : denied ? 'not_admin' : 'not_confirmed', changed, failed, snapshot: after }
  }

  const remove = ids => locked(() => bulk(ids, scripts.removeScript, t => !t))
  const toggle = (ids, on) => locked(() => bulk(ids, refs => scripts.toggleScript(refs, !!on), t => !!t && (String(t.state) !== 'Disabled') === !!on))

  /** Turn an old tab's task into a routine. The old task is removed only after the new one is confirmed. */
  const upgrade = id => locked(async () => {
    const r = await routineOf(id)
    if (!r) return { ok: false, error: 'not_found' }
    if (!r.upgradable) return { ok: false, error: 'not_upgradable' }
    const { ok, spec, errors } = catalog.normalizeSpec({ steps: r.steps, when: r.when, label: r.label, ack: true })
    if (!ok) return { ok: false, error: 'invalid', errors }
    const old = refOf(id)
    const made = await write(scripts.newName(spec.steps), spec, !r.enabled)
    if (!made.ok) return made
    await runPS(scripts.removeScript([old]), 60000)
    const after = await scan({ force: true })
    emit('sched2-changed', { id: made.id })
    if (!after.ok || taskOf(id)) return { ok: false, error: 'old_remains', id: made.id, snapshot: after.ok ? after : made.snapshot }
    return { ok: true, id: made.id, snapshot: after }
  })

  async function watch(id) {
    const startedAt = running.get(id)
    if (startedAt == null) return
    const ref = refOf(id)
    const live = ref ? scripts.parseLive((await runPS(scripts.liveScript(ref), 20000)).out) : { state: 'Missing' }
    const elapsed = now() - startedAt
    const receipt = R.forTask(records(), id).filter(x => x.at >= startedAt - 5000).pop() || null
    const still = !live || live.state === 'Running' || live.state === 'Queued'
    const ran = !!(live && live.last && Date.parse(live.last) >= startedAt - 5000)
    const finished = (!still && (receipt || (ran && elapsed > 6000) || elapsed > RUN_SETTLE_MS)) || (live && live.state === 'Missing')
    if (!finished && elapsed < RUN_CAP_MS) { later(() => watch(id), RUN_POLL_MS); return }
    running.delete(id)
    await scan({ force: true })
    emit('sched2-run', { id, phase: finished ? 'done' : 'timeout', receipt, ran: ran || !!receipt, result: live && live.result != null ? Number(live.result) : null })
    emit('sched2-changed', { id })
  }

  async function runNow(id) {
    const no = gate(); if (no) return no
    const r = await routineOf(id)
    if (!r) return { ok: false, error: 'not_found' }
    if (running.has(id) || r.running) return { ok: false, error: 'running' }
    const startedAt = now()
    running.set(id, startedAt)
    const res = scripts.parseItems((await runPS(scripts.runScript(refOf(id)), 30000)).out).get(id)
    if (res !== 'ok') { running.delete(id); return { ok: false, error: 'start_failed', reason: String(res || '').slice(0, 200) } }
    emit('sched2-run', { id, phase: 'running' })
    later(() => watch(id), RUN_POLL_MS)
    return { ok: true, started: true }
  }

  function history(id) {
    const no = gate(); if (no) return no
    if (!isJylliTaskName(id)) return { ok: false, error: 'invalid' }
    const list = R.forTask(records(), id)
    return { ok: true, id, runs: list.slice(-60).reverse(), totals: R.totals(list) }
  }

  function ack() {
    const no = gate(); if (no) return no
    save({ ...load(), lastSeenAt: now() })
    snap = compose()
    return { ok: true, snapshot: snap }
  }

  function dismiss(findingId) {
    const no = gate(); if (no) return no
    const f = snap && snap.findings.find(x => x.id === findingId)
    if (!f || !f.dismissible) return { ok: false, error: 'invalid' }
    const s = load()
    save({ ...s, dismissed: [...s.dismissed.filter(x => x !== findingId), findingId].slice(-100) })
    snap = compose()
    return { ok: true, snapshot: snap }
  }

  return { scan, preview, create: createRoutine, update, remove, toggle, upgrade, runNow, history, ack, dismiss, busy: () => busy }
}

module.exports = { create, assignColours, FRESH_MS, RUN_POLL_MS, RUN_SETTLE_MS, RUN_CAP_MS, catalog, scripts }
