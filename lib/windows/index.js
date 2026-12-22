'use strict'
// Windows service: scan (one read-only probe -> live state of every switch), run (journaled batch, then READ AGAIN to verify), history, undo.
// Every side effect comes in through `deps`, so tests drive it with fakes.
//   deps: { runPS(script, ms)->{ok,out,err}, applyBatch(req)->batch result (lib/journal-service), journalList(opts)->entries, undo(target, {force})->result,
//           tweakMeta(ids)->[{id, safetyTier, gamerImpact, retired, risk, fidelity}], applicability()->{id:{show,state,why}}, settings()->object (tweak_<id>),
//           state: { read()->obj, write(obj) }, bootMs?()->ms of the last boot, now?(), ownPids?()->[pid], gameRunning?()->bool, appVersion? }
// Also: "this Windows" facts (facts.js), what changed outside Jylli (changes.js), the background check (quiet.js), the setup file (setup-file.js).
const catalog = require('./catalog')
const applicability = require('../tweak-applicability')
const detect = require('./detect')
const { buildModel } = require('./model')
const factsLib = require('./facts')
const changesLib = require('./changes')
const quietLib = require('./quiet')
const setupFile = require('./setup-file')

const DEFAULT_STATE = { last: null, applied: {}, runs: [], snap: null, changes: [], seen: 0, quiet: [] }
const MAX_RUNS = 30
const MAX_IDS = 120
const MAX_QUIET = 6

function create(deps) {
  const now = deps.now || Date.now
  let cache = null, active = null, checking = false

  const load = () => ({ ...DEFAULT_STATE, ...(deps.state.read() || {}) })
  const save = s => { try { deps.state.write(s) } catch { /* state is best effort */ } }

  async function read() {
    let r = null
    try { r = await deps.runPS(detect.buildScript() + factsLib.script(), 60000) } catch { r = null }
    const readings = r && r.out ? detect.parse(r.out) : null
    if (readings) {
      const s = load(), when = now()
      const facts = factsLib.parse(r.out) || (s.last && s.last.facts) || null
      noteChanges(s, readings, facts, when)
      s.last = { when, readings, facts }; save(s)
      return { readings, facts, when, stale: false }
    }
    const s = load()
    return s.last ? { readings: s.last.readings, facts: s.last.facts || null, when: s.last.when, stale: true } : { readings: null, facts: null, when: null, stale: false }
  }

  // Compare with the reading before. What Jylli itself changed since then (the journal knows) is not "Windows changed".
  function noteChanges(s, readings, facts, when) {
    const next = { when, build: facts && facts.build ? facts.build + (facts.ubr ? '.' + facts.ubr : '') : (s.snap && s.snap.build) || null, states: changesLib.snapshot(detect.evaluate(readings)) }
    const since = (s.snap && s.snap.when) || 0
    const ours = new Set((safe(() => deps.journalList({ limit: 600 }), []) || []).filter(e => e && e.tweakId && e.ts > since).map(e => e.tweakId))
    s.changes = changesLib.update(s.changes, s.snap, next, ours)
    s.snap = next
  }

  // The hardware scan may not be ready yet. What depends only on the Windows version and edition is decided from this reading,
  // so a switch that does not exist on this edition is never offered.
  function withOsRules(map, raw) {
    if (!raw) return map
    const build = Number(raw.build) || null
    const caps = { os: { build, win11: build ? build >= 22000 : null, edition: raw.edition || null } }
    const out = { ...map }
    for (const id of catalog.ids()) if (!out[id] && applicability.RULES[id]) { const r = applicability.evaluate(id, caps); if (!r.show) out[id] = r }
    return out
  }

  const bootAt = () => safe(() => deps.bootMs(), 0) || 0

  /** What the page needs around the switches. Changes: only those not dismissed yet and still on screen. */
  function extras(c) {
    const s = load()
    const known = new Set(catalog.ids())
    return {
      facts: factsLib.describe(c.facts, { bootAt: bootAt() || null, now: now() }),
      changes: (s.changes || []).filter(x => x.at > (s.seen || 0) && known.has(x.id)),
      quiet: s.quiet || [],
      quietResult: quietLib.compare((s.quiet || [])[(s.quiet || []).length - 2], (s.quiet || [])[(s.quiet || []).length - 1]),
    }
  }

  function modelFrom(c) {
    const ids = catalog.ids()
    const metaList = safe(() => deps.tweakMeta(ids), [])
    const meta = Object.fromEntries(metaList.map(m => [m.id, m]))
    const applic = withOsRules(safe(() => deps.applicability(), {}) || {}, c.facts)
    const settings = safe(() => deps.settings(), {}) || {}
    const remembered = {}
    for (const id of ids) remembered[id] = settings['tweak_' + id] || 'default'
    const s = load(), boot = safe(() => deps.bootMs(), 0) || 0
    const restart = Object.keys(s.applied || {}).filter(id => s.applied[id] > boot && remembered[id] === 'applied' && ((meta[id] && meta[id].risk && meta[id].risk.reboot) || (catalog.byId[id] && catalog.byId[id].reboot)))
    const live = c.readings ? detect.evaluate(c.readings) : null
    return buildModel({ live, remembered, meta, applic, restart, when: c.when })
  }

  async function scan() {
    const c = await read()
    cache = c
    return { ok: true, model: modelFrom(c), ...extras(c), stale: !!c.stale, when: c.when, read: !!c.readings }
  }

  /** ids: catalog ids. action 'apply' | 'restore'. A retired switch can only be restored. */
  async function run({ ids, action = 'apply', label = 'windows', onProgress } = {}) {
    if (active) return { ok: false, error: 'busy' }
    const act = action === 'restore' ? 'restore' : 'apply'
    const metaList = safe(() => deps.tweakMeta((ids || []).filter(catalog.isKnown)), [])
    const meta = Object.fromEntries(metaList.map(m => [m.id, m]))
    const want = [...new Set(ids || [])].filter(id => typeof id === 'string' && catalog.isKnown(id)).slice(0, MAX_IDS)
      .filter(id => act === 'restore' || !(catalog.byId[id].lane === 'retired' || (meta[id] && meta[id].retired)))
    if (!want.length) return { ok: false, error: 'nothing-to-do' }
    active = { ids: want, act }
    const emit = p => { try { onProgress && onProgress(p) } catch { /* progress is best effort */ } }
    try {
      emit({ kind: 'run', phase: 'start', total: want.length, action: act })
      const b = await deps.applyBatch({ items: want.map(id => ({ tweakId: id, action: act })), via: 'manual', restorePoint: 'auto', label })
      if (b && b.aborted) { emit({ kind: 'run', phase: 'done', aborted: true }); return { ok: false, aborted: true, reason: b.reason || 'restore-point-failed', guidance: b.guidance || null, restorePoint: b.restorePoint || null } }
      const okIds = (b.items || []).filter(i => i.status === 'ok').map(i => i.id)
      if (act === 'apply') { const s = load(); for (const id of okIds) s.applied[id] = now(); save(s) }
      emit({ kind: 'run', phase: 'verify' })
      const c = await read()
      cache = c
      const model = modelFrom(c)
      const items = (b.items || []).map(i => {
        const row = model.items.find(x => x.id === i.id)
        return { id: i.id, status: i.status, error: i.error || null, journalId: i.journalId || null, fidelity: i.fidelity || null, verified: i.status === 'ok' ? verify(act, row) : null, live: row ? row.status : null }
      })
      const counts = { ok: items.filter(i => i.status === 'ok').length, failed: items.filter(i => i.status === 'failed' || i.status === 'partial' || i.status === 'blocked' || i.status === 'unknown' || i.status === 'skipped').length,
        verified: items.filter(i => i.verified === true).length, mismatch: items.filter(i => i.verified === false).length, restart: items.filter(i => i.live === 'restart').length }
      const receipt = { ok: !!b.ok, batchId: b.batchId || null, action: act, at: now(), items, counts, restorePoint: b.restorePoint || null, restartNeeded: items.filter(i => i.live === 'restart').map(i => i.id) }
      const s = load(); s.runs = [{ batchId: receipt.batchId, at: receipt.at, action: act, counts }, ...(s.runs || [])].slice(0, MAX_RUNS); save(s)
      emit({ kind: 'run', phase: 'done' })
      return { ok: true, receipt, model, ...extras(c), when: c.when, stale: !!c.stale }
    } catch (e) {
      emit({ kind: 'run', phase: 'done', failed: true })
      return { ok: false, error: String((e && e.message) || e).slice(0, 200) }
    } finally { active = null }
  }

  // The same change, read back: did Windows end up where we asked? null = cannot be read (no probe) or waits for a restart.
  function verify(act, row) {
    if (!row || row.status === 'unknown' || row.status === 'restart') return null
    if (act === 'apply') return row.status === 'on'
    return row.status === 'off'
  }

  /** Journal entries of the Windows switches, newest first, grouped by batch. */
  function history() {
    const ids = new Set(catalog.ids())
    const entries = safe(() => deps.journalList({ limit: 600 }), []) || []
    const rows = entries.filter(e => e && e.tweakId && ids.has(e.tweakId)).map(e => ({
      id: e.id, batchId: e.batchId || e.id, tweakId: e.tweakId, action: e.action, via: e.via, ts: e.ts, result: e.result, fidelity: e.fidelity, undone: !!e.undoneBy, undoes: e.undoes || null,
    }))
    const batches = []
    for (const r of rows) {
      let b = batches.find(x => x.batchId === r.batchId)
      if (!b) { b = { batchId: r.batchId, ts: r.ts, via: r.via, entries: [] }; batches.push(b) }
      b.entries.push(r)
      if (r.ts > b.ts) b.ts = r.ts
    }
    batches.sort((a, b) => b.ts - a.ts)
    return { ok: true, batches: batches.slice(0, 60), runs: load().runs }
  }

  async function undo(target, { force = false } = {}) {
    if (active) return { ok: false, error: 'busy' }
    const r = await deps.undo(target, { force })
    const c = await read(); cache = c
    return { ...r, model: modelFrom(c), ...extras(c), when: c.when }
  }

  function summary() {
    if (!cache) { const s = load(); if (!s.last) return null; cache = { readings: s.last.readings, facts: s.last.facts || null, when: s.last.when, stale: true } }
    const v = modelFrom(cache).verdict
    return { set: v.set, total: v.total, drifted: v.drifted, rec: v.rec, restart: v.restart, when: cache.when }
  }

  const cached = () => (cache ? { ok: true, model: modelFrom(cache), ...extras(cache), when: cache.when, stale: !!cache.stale, read: !!cache.readings } : null)

  /** The person has read the "what changed" list. */
  function dismissChanges() { const s = load(); s.seen = now(); save(s); return { ok: true } }

  /** About half a minute of sampling while the PC is left alone. Never under a game or during a change. */
  async function quiet() {
    if (safe(() => deps.gameRunning(), false)) return { ok: false, error: 'game-running' }
    if (active || checking) return { ok: false, error: 'busy' }
    checking = true
    try {
      const r = await deps.runPS(quietLib.script(safe(() => deps.ownPids(), []) || []), 90000)
      const res = r && r.out ? quietLib.parse(r.out) : null
      if (!res) return { ok: false, error: 'unread' }
      const s = load()
      const set = cache && cache.readings ? modelFrom(cache).verdict.set : null
      s.quiet = [...(s.quiet || []), { ...res, at: now(), set }].slice(-MAX_QUIET); save(s)
      return { ok: true, quiet: s.quiet, result: quietLib.compare(s.quiet[s.quiet.length - 2], res) }
    } catch { return { ok: false, error: 'unread' } } finally { checking = false }
  }

  function exportSetup() {
    if (!cache || !cache.readings) return { ok: false, error: 'not-read' }
    return { ok: true, doc: setupFile.build(modelFrom(cache), { app: deps.appVersion || null, now: now() }) }
  }

  /** Reads a setup file's text and says what it would change here. Nothing is applied. */
  function importSetup(text) {
    const p = setupFile.parse(text)
    if (!p.ok) return { ok: false, error: p.reason }
    if (!cache || !cache.readings) return { ok: false, error: 'not-read' }
    return { ok: true, exportedAt: p.exportedAt, ...setupFile.plan(modelFrom(cache), p.ids) }
  }

  return { scan, run, history, undo, summary, cached, dismissChanges, quiet, exportSetup, importSetup, busy: () => !!active }
}

function safe(fn, fallback) { try { const v = fn(); return v === undefined ? fallback : v } catch { return fallback } }

module.exports = { create }
