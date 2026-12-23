'use strict'
// The BIOS tab's service: one scan, one view of it, the visit, the reset watch, the memory check and the history.
// Reading needs no Premium; everything that plans, tests or remembers for the user is checked here, not only on the page.
const identity = require('./identity')
const capability = require('./capability')
const doctor = require('./doctor')
const install = require('./scewin-install')
const probe = require('./probe')
const readings = require('./readings')
const guide = require('./guide')
const visits = require('./visit')
const watch = require('./watch')
const memcheck = require('./memcheck')
const model = require('./model')
const hp = require('./hp-wmi')
const lenovo = require('./lenovo-wmi')
const dell = require('./dell-wmi')
const asusImport = require('./asus-import')
const knowledge = require('./knowledge')
const incidents = require('../diagnostics/incidents')
const speed = require('../cpumem/speedtest')
const os = require('os')

// Engines that read through a Windows WMI interface. `probe` decides 'ok' | 'denied' | 'absent'.
const WMI = {
  'hp-wmi': { brand: 'hp', read: hp.READ_SCRIPT, parse: hp.parseRead, model: model.fromHp },
  'lenovo-wmi': { brand: 'lenovo', read: lenovo.READ_SCRIPT, parse: lenovo.parseRead, model: model.fromLenovo, probeScript: lenovo.PROBE_SCRIPT, probe: lenovo.parseProbe },
  'dell-wmi': { brand: 'dell', read: dell.READ_SCRIPT, parse: dell.parseRead, model: model.fromDell, probeScript: dell.PROBE_SCRIPT, probe: dell.parseProbe },
}

const STATE_EMPTY = { visit: null, visits: [], watch: null, boots: [], versions: [], memchecks: [] }
const MAX = { visits: 20, boots: 30, versions: 20, memchecks: 20 }
const CACHE_MS = 60000
const PROBE_MS = 45000

// crashes and hardware errors since a moment; the same event ids Diagnostics reads
function sinceScript(ts) {
  const iso = new Date(ts).toISOString()
  return `$ErrorActionPreference='SilentlyContinue'
$from=[datetime]::Parse('${iso}',$null,[Globalization.DateTimeStyles]::RoundtripKind).ToLocalTime()
$r=@(Get-WinEvent -FilterHashtable @{LogName='System';Id=41,1001,17,18,19,20,47;StartTime=$from} -MaxEvents 200 | Where-Object { $_.ProviderName -match 'Kernel-Power|SystemErrorReporting|WHEA-Logger' } | ForEach-Object { [ordered]@{ id=$_.Id; p=$_.ProviderName; t=[int64]([DateTimeOffset]$_.TimeCreated).ToUnixTimeMilliseconds() } })
'JJSINCE:' + (ConvertTo-Json -Compress -InputObject $r)
`
}

function create(deps) {
  const now = () => (deps.now ? deps.now() : Date.now())
  const premium = () => !!deps.isPremium()
  const uptimeMs = deps.uptimeMs || (() => os.uptime() * 1000)
  const load = () => ({ ...STATE_EMPTY, ...(deps.state.read() || {}) })
  const save = s => deps.state.write(s)
  const scewinDir = () => deps.scewinDir()

  const asus = deps.asusParser || require('./asus-export')
  const imports = () => (deps.importStore && deps.importStore.read()) || null
  let cache = null, inflight = null
  let scewinRead = null   // SCEWIN is only ever started by an explicit click, never to give advice
  let test = null         // running memory check

  async function readSettings(engineId) {
    const e = WMI[engineId]
    const r = e.parse((await deps.runPS(e.read, 60000)).out)
    if (!r.ok) throw new Error(r.error)
    return e.model(r.rows)
  }

  async function doScan() {
    const scan = probe.parse((await deps.runPS(probe.buildScript(), PROBE_MS)).out)
    if (!scan) throw new Error('scan_failed')
    const id = identity.identify(scan)
    const probes = { elevated: scan.elevated === true, scewin: install.verify(scewinDir(), { requireSignature: true }) }
    let settings = null, settingsFrom = null
    const brands = [id.system.brand, id.board.brand, id.firmware.vendorClass]
    if (!id.isVM) {
      for (const [eid, e] of Object.entries(WMI)) {
        if (!brands.includes(e.brand)) continue
        if (e.probeScript) probes[eid] = e.probe((await deps.runPS(e.probeScript, 30000)).out)
        else {
          // HP has no cheap probe: the full read is the probe, and it is kept as this scan's settings
          const r = e.parse((await deps.runPS(e.read, 60000)).out)
          probes[eid] = r.ok ? 'ok' : r.error === 'access_denied' ? 'denied' : 'absent'
          if (r.ok) { settings = e.model(r.rows); settingsFrom = eid }
        }
      }
    }
    const caps = capability.engines(id, probes)
    const prim = capability.primary(caps.engines)
    if (prim && WMI[prim.id] && settingsFrom !== prim.id) {
      try { settings = await readSettings(prim.id); settingsFrom = prim.id } catch { settings = null }
    } else if (prim && prim.id === 'scewin' && scewinRead) { settings = scewinRead; settingsFrom = 'scewin' }
    const c = { at: now(), scan, id, probes, caps, engine: prim ? prim.id : null, settings, settingsFrom }
    record(c)
    return c
  }

  /** Single flight; a recent scan is reused unless fresh is asked for. */
  function scan(fresh) {
    if (inflight) return inflight
    if (!fresh && cache && now() - cache.at < CACHE_MS) return Promise.resolve(cache)
    inflight = doScan().then(c => { cache = c; return c }).finally(() => { inflight = null })
    return inflight
  }

  const writableOf = c => !!(c.engine && capability.engineForWrite(c.caps.engines, c.engine) && c.probes.elevated !== false)
  const built = c => readings.build({ scan: c.scan, id: c.id, settings: c.settings, writable: writableOf(c), now: now() })

  // what every scan adds to the history: this boot's start time, BIOS versions seen, and the reset watch
  function record(c) {
    const s = load()
    const out = readings.build({ scan: c.scan, id: c.id, settings: c.settings, now: now() })
    const boot = c.scan.lastBoot, post = out.facts.postMs
    if (boot && post && !s.boots.some(b => Math.abs(b.boot - boot) < visits.BOOT_SLACK_MS)) s.boots = [{ boot, postMs: post }, ...s.boots].slice(0, MAX.boots)
    const version = out.facts.biosVersion
    if (version && !(s.versions[0] && s.versions[0].version === version)) s.versions = [{ version, date: out.facts.biosDate, seen: now() }, ...s.versions].slice(0, MAX.versions)
    if (!c.id.isVM) s.watch = watch.update(s.watch, out.rows, { biosVersion: version, now: now() })
    save(s)
  }

  function visitView(s, c, rows) {
    const v = s.visit
    if (!v) return null
    const stage = visits.stage(v, c.scan.lastBoot)
    const out = { ...v, stage, memory: visits.touchesMemory(v), speed: visits.judged(v, speed.compare(v.speedBefore, v.speedAfter)),
      speedCaveat: visits.speedCaveat(v), speedRelevant: visits.touchesSpeed(v), settling: uptimeMs() < visits.SETTLE_MS }
    if (stage === 'back') out.results = visits.results(v, rows, c.settings)
    return out
  }

  /** The whole model for the page. `fresh` runs a new scan. */
  async function view({ fresh } = {}) {
    let c
    try { c = await scan(!!fresh) } catch (e) { deps.log && deps.log('[bios] scan failed: ' + e.message); return { ok: false, error: 'scan_failed' } }
    const out = built(c)
    const s = load()
    const pro = premium()
    const writable = writableOf(c)
    const brand = c.id.system.oem ? null : c.id.board.brand
    const cpuVendor = out.caps.cpu && out.caps.cpu.vendor
    const rows = out.rows.map(r => ({ ...r, step: guide.stepFor(r.id, { brand, cpuVendor }), changes: pro && writable ? r.changes : [] }))
    const findings = doctor.diagnose({
      vendor: c.id.firmware.vendor.value, brand: c.id.system.brand || c.id.board.brand, vm: c.id.isVM, elevated: c.probes.elevated, uefi: c.id.firmware.uefi,
      hvci: c.scan.hvci, scewin: c.probes.scewin, wmi: { 'hp-wmi': c.probes['hp-wmi'], 'lenovo-wmi': c.probes['lenovo-wmi'], 'dell-wmi': c.probes['dell-wmi'] },
      modelStatus: c.id.model.status,
    })
    const engines = c.caps.engines.map(e => ({ id: e.id, state: e.state, read: e.read, write: e.write, why: e.why, needs: e.needs, detected: e.detected,
      writable: e.write === 'verified' && c.probes.elevated !== false && !c.id.isVM }))
    const lb = c.scan.lastBoot
    const pending = !!lb && deps.audit().list(50).some(e => (e.action === 'commit' || e.action === 'restore') && e.result === 'ok' && e.ts > lb)
    return {
      ok: true, premium: pro, scanAt: c.at, elevated: c.probes.elevated, isVM: c.id.isVM, uefi: c.id.firmware.uefi,
      facts: out.facts, rows, presets: out.presets, myths: out.myths, board: readings.board(c.scan), keys: guide.keys(brand),
      engine: c.engine, writable, haveSettings: !!c.settings, engines, blockers: c.caps.blockers, findings, pending,
      device: c.id.fingerprint.id, boots: s.boots.slice(0, 10),
      visit: pro ? visitView(s, c, out.rows) : null,
      lost: pro && s.watch ? s.watch.lost : [], biosChangedFrom: pro && s.watch ? s.watch.biosChangedFrom : null,
      memRunning: !!test,
      canImportAsus: asus.ready && c.id.board.brand === 'asus' && !c.id.isVM && c.id.system.form !== 'laptop',
      imported: pro ? importInfo(c) : null,
    }
  }

  const locked = () => ({ ok: false, reason: 'premium_required' })

  // ── an imported ASUS export: kept apart from the scan, so it can never pass for a current reading ──
  function importInfo(c) {
    const s = imports()
    if (!s || !s.current) return null
    const r = s.current
    return { at: r.at, date: r.date, dateFrom: r.dateFrom, board: r.board, biosVersion: r.biosVersion, count: r.settings.length,
      hasPrevious: !!s.previous, mismatch: asusImport.mismatch(r, { board: c.id.board.product.value, biosVersion: c.id.firmware.version.value }) }
  }

  /** `bytes` is read by the caller only after precheck passed. A refused file leaves the earlier import alone. */
  function importSave({ name, size, bytes, fileTime } = {}) {
    if (!premium()) return locked()
    if (!asus.ready) return { ok: false, error: 'asus_not_export' }
    const refused = asusImport.precheck({ name, size })
    if (refused) return { ok: false, error: refused }
    let parsed
    try { parsed = asus.parse(bytes) } catch { return { ok: false, error: 'asus_unreadable' } }
    if (!parsed.ok) return { ok: false, error: parsed.error }
    const rec = asusImport.record(parsed, { fileTime, now: now() })
    if (!rec.settings.length) return { ok: false, error: 'asus_empty' }
    const old = imports()
    let current = rec, previous = null
    if (old && old.current && !asusImport.otherBoard(old.current, rec)) previous = old.current
    // an older file imported over a newer one: keep them in date order for the comparison, but show the one just chosen
    deps.importStore.write({ current, previous })
    deps.log && deps.log('[bios] settings file imported, settings=' + rec.settings.length)
    return { ok: true, count: rec.settings.length }
  }

  function importRead() {
    if (!premium()) return locked()
    const s = imports()
    if (!s || !s.current) return { ok: false, error: 'asus_none' }
    const settings = model.fromAsus(s.current).map(x => ({ ...x, card: knowledge.cardFor(x) }))
    return { ok: true, at: s.current.at, settings }
  }

  function importRemove() {
    if (!premium()) return locked()
    if (deps.importStore) deps.importStore.remove()
    return { ok: true }
  }

  function importCompare() {
    if (!premium()) return locked()
    const s = imports()
    if (!s || !s.current || !s.previous) return { ok: false, error: 'asus_none' }
    let [older, newer] = [s.previous, s.current]
    if (older.date && newer.date && older.date > newer.date) [older, newer] = [newer, older]
    const info = r => ({ date: r.date, dateFrom: r.dateFrom, biosVersion: r.biosVersion })
    return { ok: true, older: info(older), newer: info(newer), ...asusImport.diff(older, newer) }
  }

  // ── the visit ──
  async function visitPlan({ items } = {}) {
    if (!premium()) return locked()
    const c = await scan(false)
    const out = built(c)
    const v = visits.plan(out.rows, Array.isArray(items) ? items.filter(x => typeof x === 'string').slice(0, 30) : [], { now: now(), lastBoot: c.scan.lastBoot })
    if (!v) return { ok: false, error: 'nothing_to_do' }
    const s = load()
    s.visit = v
    save(s)
    return { ok: true }
  }

  /** Keeps the latest speed check run as the visit's before or after figure. */
  function visitSpeed({ phase } = {}) {
    if (!premium()) return locked()
    const s = load()
    if (!s.visit || (phase !== 'before' && phase !== 'after')) return { ok: false, error: 'no_visit' }
    const run = deps.latestSpeedRun && deps.latestSpeedRun()
    // only a run made for this visit: an older one says nothing about it
    if (!run || run.at < s.visit.at) return { ok: false, error: 'no_run' }
    // how long Windows had been up when the run was taken
    s.visit[phase === 'before' ? 'speedBefore' : 'speedAfter'] = { ...run, sinceBoot: Math.max(0, uptimeMs() - (now() - run.at)) }
    save(s)
    return { ok: true }
  }

  /** Marks what was already applied from Windows (supported PCs), after a successful write. */
  function visitApplied() {
    const s = load()
    if (!s.visit) return
    s.visit.items = s.visit.items.map(i => (i.changes.length ? { ...i, applied: true } : i))
    save(s)
  }

  function visitRestartAsked() {
    const s = load()
    if (!s.visit) return
    s.visit.restartAsked = now()
    save(s)
  }

  async function visitClose({ discard } = {}) {
    if (!premium()) return locked()
    const c = await scan(false)
    const s = load()
    if (!s.visit) return { ok: true }
    if (!discard && visits.stage(s.visit, c.scan.lastBoot) === 'back') {
      const r = visits.results(s.visit, built(c).rows, c.settings)
      s.visits = [{ id: s.visit.id, at: s.visit.at, closed: now(), verdict: r.verdict, items: r.items, speed: visits.judged(s.visit, speed.compare(s.visit.speedBefore, s.visit.speedAfter)), mem: s.visit.mem }, ...s.visits].slice(0, MAX.visits)
    }
    s.visit = null
    save(s)
    return { ok: true }
  }

  /** Crashes and hardware errors Windows logged since the visit was planned. */
  async function visitSince() {
    if (!premium()) return locked()
    const s = load()
    if (!s.visit) return { ok: false, error: 'no_visit' }
    const r = await deps.runPS(sinceScript(s.visit.at), 30000)
    const line = String(r.out || '').split(/\r?\n/).reverse().find(l => l.startsWith('JJSINCE:'))
    if (!line) return { ok: false, error: 'unread' }
    let list
    try { list = [].concat(JSON.parse(line.slice(8)) || []) } catch { return { ok: false, error: 'unread' } }
    const seen = list.map(incidents.fromEvent).filter(Boolean)
    return { ok: true, count: seen.length, hardware: seen.filter(i => i.kind === 'whea').length, kinds: [...new Set(seen.map(i => i.kind))] }
  }

  function dismissLost({ ids } = {}) {
    if (!premium()) return locked()
    const s = load()
    if (s.watch) { s.watch = watch.dismiss(s.watch, Array.isArray(ids) ? ids.filter(x => typeof x === 'string') : []); save(s) }
    return { ok: true }
  }

  // ── memory check ──
  function memPlan() {
    const free = deps.freeMB()
    return { freeMB: free, sizes: Object.fromEntries(memcheck.SIZES.map(k => [k, memcheck.plan(free, k)])) }
  }

  function memStart({ size, passes } = {}) {
    if (!premium()) return locked()
    if (test) return { ok: false, error: 'busy' }
    if (deps.gameRunning && deps.gameRunning()) return { ok: false, error: 'game' }
    if (!memcheck.SIZES.includes(size) || !memcheck.PASSES.includes(passes)) return { ok: false, error: 'invalid_request' }
    const mb = memcheck.plan(deps.freeMB(), size)
    if (!mb) return { ok: false, error: 'no_room' }
    let buf = '', result = null
    const me = test = { proc: null, size, passes, mb, step: 0 }
    const finish = how => {
      if (test !== me) return
      test = null
      if (how.ok) {
        const s = load()
        const run = { at: now(), mb: how.mb, passes: how.passes, errors: how.errors, seconds: how.seconds }
        s.memchecks = [run, ...s.memchecks].slice(0, MAX.memchecks)
        if (s.visit) s.visit.mem = run
        save(s)
      }
      deps.emit('bios2-mem', { done: true, ...how })
    }
    me.finish = finish
    me.proc = deps.spawnLive({
      script: memcheck.buildScript({ mb, passes, threads: deps.threads() }),
      onLine: chunk => {
        buf += chunk
        let i
        while ((i = buf.indexOf('\n')) >= 0) {
          const o = memcheck.parseLine(buf.slice(0, i).replace(/\r$/, ''))
          buf = buf.slice(i + 1)
          if (!o || test !== me) continue
          if (o.phase === 'done') result = o
          else if (o.phase === 'fail') result = o
          else deps.emit('bios2-mem', o.phase === 'start' ? { phase: 'start', mb: o.mb } : { phase: 'step', i: o.i, n: o.n, errors: o.errors })
        }
      },
      onExit: () => finish(result && result.phase === 'done' ? { ok: true, mb: result.mb, passes: result.passes, errors: result.errors, seconds: result.seconds } : { ok: false, error: (result && result.why) || 'script' }),
    })
    return { ok: true, mb }
  }

  function memCancel() {
    const t = test
    if (!t) return { ok: true }
    test = null
    try { t.proc && t.proc.kill() } catch {}
    deps.emit('bios2-mem', { done: true, ok: false, error: 'cancelled' })
    return { ok: true }
  }

  /** Results of the RAM test the old BIOS tab kept in the page's own storage, moved here once. */
  function memImport({ runs } = {}) {
    if (!premium()) return locked()
    const s = load()
    const old = (Array.isArray(runs) ? runs : []).slice(0, MAX.memchecks)
      .filter(r => r && Number(r.ts) > 0 && Number(r.passes) >= 0)
      .map(r => ({ at: Number(r.ts), mb: 256, passes: Number(r.passes) || 0, errors: Number(r.errors) || 0, seconds: Number(r.secs) || 0, old: true }))
      .filter(r => !s.memchecks.some(m => m.at === r.at))
    s.memchecks = [...s.memchecks, ...old].sort((a, b) => b.at - a.at).slice(0, MAX.memchecks)
    save(s)
    return { ok: true, added: old.length }
  }

  function history() {
    const s = load()
    return {
      ok: true, visits: s.visits, versions: s.versions, boots: s.boots, memchecks: s.memchecks,
      snapshots: deps.snapshots().list(), writes: deps.audit().list(100),
    }
  }

  /** For Home: from stored state only, never a scan. */
  function homeFacts() {
    const s = load()
    if (!premium()) return { visitBack: false, visitWaiting: false, lost: 0 }
    const boot = deps.bootMs ? deps.bootMs() : null
    const stage = s.visit ? visits.stage(s.visit, boot) : null
    return { visitBack: stage === 'back', visitWaiting: stage === 'ready' || stage === 'waiting', lost: (s.watch && s.watch.lost && s.watch.lost.length) || 0 }
  }

  const hasWatch = () => !!(load().watch)

  return {
    scan, view, readSettings, visitPlan, visitSpeed, visitApplied, visitRestartAsked, visitClose, visitSince, dismissLost,
    memPlan, memStart, memCancel, memImport, importSave, importRead, importRemove, importCompare, history, homeFacts, hasWatch,
    setScewinRead: s => { scewinRead = s; cache = null }, invalidate: () => { cache = null }, shutdown: () => memCancel(),
  }
}

module.exports = { create, WMI, sinceScript }
