'use strict'
// FiveM service. create(deps) -> the object the main process wires to IPC. Everything with a side effect comes in through deps
// so tests drive it with fakes:
//   runPS(script, ms) -> { ok, out, err }          runRecorded(control, action, meta, fn(ps, cmd, note)) -> fn's result (change journal)
//   undoControl(control) -> result                  state: { read(), write(v) }            now?()
//   fs, path, env                                   isAdmin() -> bool                      isFivemRunning() -> Promise<bool>
//   vramMB() -> number|null                         cleanCache() -> Promise<{ ok, ... }>   recorder: { list(), get(id) }
//   transport: { getJson, tcp, lookup4 }            spawn(cmd, args, opts)                 emit(channel, payload)
//   processes?() -> Promise<[{ name, path }] | null> (running FiveM / GTA processes)   changes?() -> [{ control, ts, undone }] (this tab's journal)
//   backupDir, sessionsDir                          legacyState() -> [ids still marked applied]   legacyRestore(id) -> Promise<{ ok }>
//   logCache?: { read(), write(v) } (parsed log summaries)   osBuild?() -> number   hybridOrLaptop?() -> bool
const T = require('../textfile')
const crypto = require('crypto')
const Ini = require('./ini')
const Gfx = require('./graphics')
const Cat = require('./catalog')
const Srv = require('./server')
const Rt = require('./route')
const Verdict = require('./route-verdict')
const Attr = require('./attribution')
const Sig = require('./signatures')
const Mods = require('./mods')
const Ready = require('./readiness')
const Loc = require('./locate')
const Sess = require('./session')
const Hist = require('./history')
const Fit = require('./fit')
const Pace = require('./pacing')
const Coach = require('./coach')
const Passport = require('./passport')
const Impact = require('./impact')
const Cfg = require('./cfg')
const Scan = require('./logscan')
const O = require('./overview')

const MAX_SERVERS = 12
const MAX_BACKUPS = 40
const MAX_EXES = 12              // game executables remembered from the running process list
const AUTO_ROUNDS = 120          // a trace that starts by itself: about two minutes, the radar's whole sample ring
const MAX_ROUNDS = 1800          // a trace the player started: stops after about half an hour at the latest
const LEARN_DELAYS = [15000, 90000]
const DEFAULT_STATE = { v: 1, last: null, servers: [], active: null, imported: false, exes: [] }
const CACHE_DIRS = [['browser', ['cache', 'browser']], ['subprocess', ['cache', 'subprocess']], ['private', ['server-cache-priv']], ['nui', ['nui-storage']]]

function create(deps) {
  const now = deps.now || Date.now
  const { fs, path } = deps
  const send = (ch, p) => { try { deps.emit && deps.emit(ch, p) } catch { /* window closed */ } }
  const sessions = Sess.create({ fs, path, dir: deps.sessionsDir, now, tcp: deps.transport.tcp })
  let routeState = null, routeMeta = null, lastTcp, tcpTimer = null, lastTrace = null, startSeq = 0
  let scanNow = null, scanNext = null, learnTimer = null, learnSeq = 0
  const scanner = Scan.create({ fs, path, cache: deps.logCache, now })
  const poller = Rt.create({ spawn: deps.spawn, onRound: onRound, onExit: () => finish('helper-stopped') })

  // A fresh copy every time: the default's arrays must never be shared with (or mutated through) a caller.
  const copies = v => (Array.isArray(v) ? v.map(x => ({ ...x })) : [])
  const read = () => { let s = null; try { s = deps.state.read() } catch { s = null } const o = { ...DEFAULT_STATE, ...(s || {}) }; o.servers = copies(o.servers); o.exes = copies(o.exes); return o }
  const write = s => { try { deps.state.write(s) } catch { /* disk full or locked */ } }
  const rootDir = () => (deps.root && deps.root()) || Loc.defaultRoot(path, deps.env)
  const locate = () => Loc.locate({ fs, path, env: deps.env, runPS: deps.runPS, readIni: Ini.read, root: rootDir })
  const isAdmin = () => !!(deps.isAdmin && deps.isAdmin())

  // ── processes and executables ───────────────────────────────────────────────────
  /** Remembers the game executables seen running: FiveM can create them after the tab looked, and a cache clear removes them. */
  function learn(list) {
    const home = (rootDir() + path.sep).toLowerCase()
    const seen = list.filter(p => p && Loc.isGameExe(p.name)).map(p => {
      const own = typeof p.path === 'string' && p.path.toLowerCase().startsWith(home) && path.basename(p.path).toLowerCase() === p.name.toLowerCase()
      return { name: p.name, path: own ? p.path : null }
    })
    if (!seen.length) return
    const st = read()
    const same = (a, b) => String(a.name).toLowerCase() === String(b.name).toLowerCase()
    const merged = seen.map(s => ({ name: s.name, path: s.path || (st.exes.find(e => same(e, s)) || {}).path || null }))
    const next = [...merged, ...st.exes.filter(e => !seen.some(s => same(e, s)))].slice(0, MAX_EXES)
    if (JSON.stringify(next) !== JSON.stringify(st.exes)) { st.exes = next; write(st) }
  }
  /** The running FiveM / GTA processes, or null when they cannot be listed. */
  async function look() {
    if (!deps.processes) return null
    try { const list = await deps.processes(); if (!Array.isArray(list)) return null; learn(list); return list } catch { return null }
  }
  async function running() { const list = await look(); return list ? list.length > 0 : deps.isFivemRunning().catch(() => false) }
  function stopLearning() { learnSeq++; clearTimeout(learnTimer); learnTimer = null }
  /** After the game starts: one or two looks at the process list, until the game executable has been seen. */
  function learnLater() {
    stopLearning()
    const mine = learnSeq, delays = deps.learnDelaysMs || LEARN_DELAYS
    const step = i => {
      if (!deps.processes || i >= delays.length) return
      learnTimer = setTimeout(async () => {
        const list = await look()
        if (mine === learnSeq && !(list && list.some(p => Loc.isGameExe(p.name)))) step(i + 1)
      }, delays[i])
      if (learnTimer.unref) learnTimer.unref()
    }
    step(0)
  }
  /** What the per-program changes work on: the executables on disk plus the ones seen running. */
  function exeCtx(loc) {
    const exes = [...loc.exes], names = []
    const have = new Set(exes.map(p => path.basename(p).toLowerCase()))
    if (loc.installed) for (const e of read().exes) {
      if (!Loc.isGameExe(e.name) || have.has(e.name.toLowerCase())) continue
      if (e.path) exes.push(e.path); else names.push(e.name)
    }
    return { exes, names, appDir: loc.appDir }
  }

  // ── servers ─────────────────────────────────────────────────────────────────────
  const sid = (host, port) => crypto.createHash('sha1').update(host + ':' + port).digest('hex').slice(0, 8)
  const publicServer = s => ({ id: s.id, host: s.host, port: s.port, name: s.name || null, code: s.code || null })

  function servers() { const st = read(); return { ok: true, servers: st.servers.map(publicServer), active: st.active } }

  async function serverAdd(input) {
    const d = await Srv.describe(deps.transport, input)
    if (!d.ok) return d
    const st = read()
    const id = sid(d.host, d.port)
    const row = { id, host: d.host, port: d.port, name: d.name, code: d.code || null, added: now() }
    const i = st.servers.findIndex(s => s.id === id)
    if (i >= 0) st.servers[i] = { ...st.servers[i], ...row, added: st.servers[i].added }
    else { if (st.servers.length >= MAX_SERVERS) return { ok: false, error: 'too-many' }; st.servers.push(row) }
    if (!st.active) st.active = id
    write(st)
    return { ok: true, server: publicServer(row), live: { players: d.players, max: d.max, mapName: d.mapName, reachable: d.reachable, hidden: d.hidden === true, httpMs: d.httpMs }, ...servers() }
  }
  function serverRemove(id) {
    const st = read()
    st.servers = st.servers.filter(s => s.id !== id)
    if (st.active === id) st.active = st.servers[0] ? st.servers[0].id : null
    write(st)
    if (routeMeta && routeMeta.id === id) routeStop()
    if (lastTrace && lastTrace.meta.id === id) lastTrace = null
    return servers()
  }
  function serverUse(id) { const st = read(); if (st.servers.some(s => s.id === id)) { st.active = id; write(st) } return servers() }
  async function serverLive(id) {
    const s = read().servers.find(x => x.id === id)
    if (!s) return { ok: false, error: 'unknown' }
    const live = await Srv.readServer(deps.transport, s.host, s.port)
    return live.ok ? { ok: true, name: live.name, players: live.players, max: live.max, mapName: live.mapName, httpMs: live.httpMs, hidden: live.hidden === true } : { ok: false, error: 'no-answer' }
  }
  /** One-time move of the old tab's bookmarks (browser storage) into the saved servers: no network, validated like any input. */
  function importBookmarks(list) {
    const st = read()
    if (st.imported) return servers()
    for (const b of (Array.isArray(list) ? list : []).slice(0, MAX_SERVERS)) {
      const t = Srv.parseTarget(`${b && b.host}:${b && b.port}`)
      if (!t || t.kind !== 'host' || st.servers.length >= MAX_SERVERS) continue
      const id = sid(t.host, t.port)
      if (!st.servers.some(s => s.id === id)) st.servers.push({ id, host: t.host, port: t.port, name: Srv.clean(b.name), code: /^[a-z0-9]{3,12}$/i.test(String(b.cfxCode || '')) ? String(b.cfxCode).toLowerCase() : null, added: now() })
    }
    if (!st.active && st.servers[0]) st.active = st.servers[0].id
    st.imported = true
    write(st)
    return servers()
  }

  // ── route radar ─────────────────────────────────────────────────────────────────
  function onRound(round) {
    if (!routeState) return
    const r = { ...round, tcp: lastTcp }
    Verdict.ingest(routeState, r)
    send('fivem2-route', { id: routeMeta && routeMeta.id, round: r })
    if (routeState.rounds >= routeMeta.max) finish('limit')
  }
  /** A trace the service ends by itself (round limit, the game started, the helper died): the page is told. */
  function finish(reason) {
    if (!routeState || !routeMeta) return
    const done = { id: routeMeta.id, rounds: routeState.rounds, reason, at: now() }
    routeStop()
    send('fivem2-route-done', done)
  }
  /** A finished trace of enough rounds is remembered per server (route memory); never throws. */
  function remember() {
    try {
      if (!routeState || !routeMeta) return
      const t = new Date(now())
      const e = Hist.entryFrom(Verdict.analyze(routeState), t.getTime(), t.getHours())
      if (!e) return
      const st = read()
      st.routeHistory = { ...(st.routeHistory || {}) }
      st.routeHistory[routeMeta.id] = Hist.add(st.routeHistory[routeMeta.id], e)
      write(st)
    } catch { /* history is a bonus */ }
  }
  function routeStop() {
    startSeq++                                // a start still waiting for DNS must not come back to life
    remember()
    if (routeState && routeMeta && routeState.rounds >= Verdict.MIN_ROUNDS) lastTrace = { meta: { ...routeMeta }, state: routeState, at: now() }
    poller.stop()
    if (tcpTimer) { clearInterval(tcpTimer); tcpTimer = null }
    routeState = null; routeMeta = null; lastTcp = undefined
    return { ok: true }
  }
  /** opts.force: the player pressed Start. Without it nothing probes while the game runs (it would compete with the game for CPU and
   *  the server's rate limits) and the trace ends by itself after AUTO_ROUNDS; a started one ends after MAX_ROUNDS at the latest. */
  async function routeStart(id, opts = {}) {
    const s = read().servers.find(x => x.id === id)
    if (!s) return { ok: false, error: 'unknown' }
    const force = !!(opts && opts.force)
    if (!force && await running()) return { ok: false, error: 'game-running' }
    routeStop()
    const seq = startSeq
    const ip = await deps.transport.lookup4(s.host)
    if (seq !== startSeq) return { ok: false, error: 'superseded' }
    if (!ip) return { ok: false, error: 'dns' }
    const max = force ? (deps.maxRounds || MAX_ROUNDS) : (deps.autoRounds || AUTO_ROUNDS)
    routeState = Verdict.create(); routeMeta = { id, host: s.host, port: s.port, ip, max }
    const st = poller.start(ip)
    if (!st.ok) { routeState = null; routeMeta = null; return st }
    const probe = async () => { const v = await deps.transport.tcp(s.host, s.port, 1500); lastTcp = typeof v === 'number' ? v : null }
    probe(); tcpTimer = setInterval(probe, 1000)
    return { ok: true, id, ip, port: s.port, max }
  }
  /** The running trace, plus the last finished one (kept in memory) so coming back to the tab does not have to measure again. */
  function routeSnapshot() { return { ok: true, running: poller.running, meta: routeMeta, state: routeState, last: lastTrace } }
  function routeHistory(id) {
    const st = read(), list = (st.routeHistory && st.routeHistory[id]) || []
    return { ok: true, entries: list, pattern: Hist.pattern(list) }
  }
  /** Fit Check: one read-only look at a saved server and this PC (about 2 s). The route trace is not needed. */
  async function fitCheck(id) {
    const s = read().servers.find(x => x.id === id)
    if (!s) return { ok: false, error: 'unknown' }
    const loc = await locate()
    const live = await Srv.readServer(deps.transport, s.host, s.port).catch(() => ({ ok: false }))
    const samples = []
    for (let i = 0; i < 6; i++) { let v = null; try { v = await deps.transport.tcp(s.host, s.port, 1200) } catch { v = null } samples.push(typeof v === 'number' ? v : null); if (i < 5) await new Promise(r => setTimeout(r, deps.fitGapMs != null ? deps.fitGapMs : 250)) }
    const tcp = Fit.tcpStats(samples)
    const mods = loc.installed ? Mods.scan({ fs, path }, { plugins: [path.join(loc.appDir, 'plugins'), path.join(loc.appDir, 'addons')], gta: loc.gtaOk ? loc.gtaPath : null }).found : []
    const ctx = exeCtx(loc)
    const builds = [...new Set([...ctx.exes.map(p => path.basename(p)), ...ctx.names].map(Loc.buildOf).filter(Boolean))]
    const reachable = live.ok || tcp.got > 0
    const server = { reachable, hidden: live.ok && live.hidden === true, build: live.ok ? live.build : null, pure: live.ok ? live.pure : null, resources: live.ok ? live.resources : null }
    const r = Fit.evaluate({ installed: loc.installed, enhanced: loc.enhanced && loc.enhanced.found, builds, server, mods, tcp })
    return { ok: true, at: now(), server: { name: s.name || s.host, host: s.host, port: s.port, players: live.ok ? live.players : null, max: live.ok ? live.max : null, build: server.build, pure: server.pure, resources: server.resources }, tcp, items: r.items, fit: r.ok }
  }
  async function mtu(id) {
    const s = read().servers.find(x => x.id === id)
    if (!s) return { ok: false, error: 'unknown' }
    const ip = await deps.transport.lookup4(s.host)
    if (!ip) return { ok: false, error: 'dns' }
    const r = await deps.runPS(Rt.mtuScript(ip), 45000)
    const v = Rt.parseMtu(r && r.out)
    return v ? { ok: true, mtu: v } : { ok: false, error: 'no-answer' }
  }

  // ── the two client files the tab reads besides CitizenFX.ini ────────────────────
  function gfxText(loc) { try { return loc.settingsExists ? T.read(fs, loc.settingsPath).text : null } catch { return null } }
  function gfxValues(loc) { const t = gfxText(loc); if (t == null) return null; const g = Gfx.read(t); return g.structure ? g.values : null }
  const cfgPath = () => path.join(deps.env.APPDATA || '', 'CitizenFX', 'fivem.cfg')
  /** Only the settings lib/fivem/cfg.js names; the rest of the file never leaves this function. */
  function cfgValues() { try { return Cfg.read(T.read(fs, cfgPath()).text) } catch { return null } }
  const crashDir = loc => path.join(loc.appDir, 'crashes')

  // ── scan ────────────────────────────────────────────────────────────────────────
  function dirSize(dir, budgetMs = 1500) {
    const t0 = Date.now(); let bytes = 0, n = 0
    const stack = [dir]
    while (stack.length) {
      const d = stack.pop()
      let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }) } catch { continue }
      for (const e of ents) {
        const p = path.join(d, e.name)
        if (e.isDirectory()) stack.push(p)
        else { try { bytes += fs.statSync(p).size } catch { /* gone */ } n++ }
        if ((n & 255) === 0 && Date.now() - t0 > budgetMs) return bytes
      }
    }
    return bytes
  }

  /** One scan at a time; callers that arrive while one runs share the next one, which starts after it (so it sees their change). */
  function scan() {
    if (!scanNow) { scanNow = doScan().finally(() => { scanNow = null }); return scanNow }
    if (!scanNext) scanNext = scanNow.then(() => { scanNext = null; return scan() })
    return scanNext
  }
  async function doScan() {
    try {
      send('fivem2-progress', { kind: 'scan', step: 'locate' })
      const loc = await locate()
      const gameOn = await running()
      const ini = loc.iniText ? Ini.read(loc.iniText) : null
      let gfx = null
      const xml = gfxText(loc)
      if (xml != null) { const g = Gfx.read(xml); gfx = { structure: g.structure, values: g.values, load: Gfx.load(g.values), screen: Gfx.screen(xml) } }
      send('fivem2-progress', { kind: 'scan', step: 'state' })
      const rows = await tweakRows(loc, Cat.IDS, gfx && gfx.values)
      send('fivem2-progress', { kind: 'scan', step: 'files' })
      const folders = loc.installed ? CACHE_DIRS.map(([key, parts]) => ({ key, mb: Math.round(dirSize(path.join(loc.dataDir, ...parts)) / 1048576) })) : []
      const cacheMB = folders.reduce((n, f) => n + f.mb, 0)
      const mods = loc.installed ? Mods.scan({ fs, path }, { plugins: [path.join(loc.appDir, 'plugins'), path.join(loc.appDir, 'addons')], gta: loc.gtaOk ? loc.gtaPath : null }).found : []
      const vramMB = deps.vramMB ? deps.vramMB() : null
      const iniv = ini ? Object.fromEntries(ini.known.map(k => [k.key, k.value])) : {}
      const route = routeState ? Verdict.analyze(routeState).verdict : null
      const readiness = Ready.evaluate({
        enhanced: !!(loc.enhanced && loc.enhanced.found),
        installed: loc.installed, gtaOk: loc.gtaOk, gtaPath: loc.gtaPath, running: gameOn, settingsExists: loc.settingsExists,
        channel: iniv.UpdateChannel || null, fullDump: iniv.EnableFullMemoryDump === '1',
        textureQuality: gfx && gfx.values.TextureQuality, textureLimit: vramMB ? Gfx.textureLimit(vramMB) : null, vramMB,
        mods, cacheMB: loc.installed ? cacheMB : null, route,
      })
      const st = read()
      const report = {
        v: 1, at: now(), admin: isAdmin(), running: gameOn,
        loc: { enhanced: !!(loc.enhanced && loc.enhanced.found), installed: loc.installed, gtaOk: loc.gtaOk, gtaPath: loc.gtaPath, gtaSource: loc.gtaSource, iniExists: loc.iniExists, settingsExists: loc.settingsExists, exes: loc.exes.map(p => path.basename(p)) },
        ini, gfx: gfx && { ...gfx, vramMB, textureLimit: vramMB ? Gfx.textureLimit(vramMB) : null }, tweaks: rows, undoable: undoable(), cache: { mb: cacheMB, folders }, mods,
        findings: readiness.findings, passed: readiness.passed, legacy: legacy().legacy, cfg: cfgValues(),
      }
      st.last = { at: report.at, installed: loc.installed }
      write(st)
      send('fivem2-progress', { kind: 'scan', step: 'done' })
      return { ok: true, report, ...servers() }
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 160) } }
  }

  // ── changes (every one journaled) ───────────────────────────────────────────────
  const batch = () => crypto.randomBytes(6).toString('hex')

  /** This tab's journaled changes that are still in place. */
  function activeChanges() {
    try { return ((deps.changes && deps.changes()) || []).filter(c => c && !c.undone && typeof c.control === 'string' && c.control.startsWith('fivem2:')) } catch { return [] }
  }
  /** { <change id | 'ini' | 'gfx' | 'cfg' | 'mod'>: true } for everything Undo can really restore. */
  const undoable = () => Object.fromEntries(activeChanges().map(c => [c.control.slice(7), true]))

  /** Row per change from one read-only probe: { id, admin, restart, risk, applied, coverage: { set, of } | null, blocked: 'no-exe' | null }. */
  async function tweakRows(loc, ids, values) {
    const ctx = exeCtx(loc), have = Cat.targets(ctx)
    const win = values || gfxValues(loc) || {}
    // The windowed-game path only matters to a game that does not run fullscreen, on Windows 11.
    const relevant = id => id !== 'windowed' || ((deps.osBuild ? deps.osBuild() : 0) >= 22000 && win.Windowed != null && win.Windowed !== '0')
    // Power throttling is a hybrid-processor and laptop matter; elsewhere it is offered but not suggested.
    const rec = id => (id === 'throttle' ? !!(deps.hybridOrLaptop && deps.hybridOrLaptop()) : id !== 'defender')
    let probe = null
    if (loc.installed) { try { const r = await deps.runPS(Cat.probeScript(ctx, ids), 20000); probe = Cat.parseProbe(r && r.out) } catch { probe = null } }
    return ids.map(id => {
      const blocked = loc.installed && Cat.PER_EXE.includes(id) && !(Cat.NEEDS_PATH.includes(id) ? have.paths : have.names).length ? 'no-exe' : null
      const coverage = probe && !blocked ? probe[id] : null
      return { ...Cat.meta(id), applied: Cat.appliedOf(coverage), coverage, blocked, relevant: relevant(id), rec: rec(id) }
    })
  }
  const readBack = async (loc, id) => (await tweakRows(loc, [id]))[0]

  /** The change rows alone: cheaper than a scan (one probe, no file walks). */
  async function tweaks() {
    const loc = await locate()
    const gameOn = await running()
    return { ok: true, tweaks: await tweakRows(loc, Cat.IDS), undoable: undoable(), running: gameOn, admin: isAdmin() }
  }

  /** Run, then read back: "applied" is only reported when the setting is really there. */
  async function apply(id) {
    const t = Cat.get(id)
    if (!t) return { ok: false, error: 'unknown' }
    if (t.admin && !isAdmin()) return { ok: false, id, error: 'admin-required' }
    const loc = await locate()
    if (!loc.installed) return { ok: false, id, error: 'not-installed' }
    const ctx = exeCtx(loc), have = Cat.targets(ctx)
    if (Cat.PER_EXE.includes(id) && !(Cat.NEEDS_PATH.includes(id) ? have.paths : have.names).length) return { ok: false, id, error: 'no-exe' }
    const batchId = batch()
    try {
      const res = await deps.runRecorded('fivem2:' + id, 'apply', { via: 'manual', batchId }, (ps, cmd, note) => t.apply(ctx, { ps, cmd, note }, deps))
      const tweak = await readBack(loc, id)
      const out = { id, tweak, undoable: undoable(), batchId }
      if (!(res && res.ok)) return { ok: false, error: (res && res.error) || 'failed', ...out }
      if (tweak.applied === false) return { ok: false, error: 'not-verified', ...out }
      return { ok: true, error: null, verified: tweak.applied === true, ...out }
    } catch (e) { return { ok: false, id, error: String((e && e.message) || e).slice(0, 160) } }
  }
  async function undo(id) {
    const t = Cat.get(id)
    if (!(t || id === 'ini' || id === 'gfx' || id === 'cfg')) return { ok: false, error: 'unknown' }
    if (t && t.admin && !isAdmin()) return { ok: false, id, error: 'admin-required' }
    // FiveM rewrites its two files when it exits, so a restore under a running game would not stick.
    if (!t && await running()) return { ok: false, id, error: 'game-running' }
    try {
      const r = await deps.undoControl('fivem2:' + id)
      if (r && r.found === 0) return { ok: false, id, error: 'nothing', undoable: undoable() }
      const ok = !r || r.ok !== false
      const tweak = t ? await readBack(await locate(), id) : null
      return { ok, id, error: ok ? null : 'failed', tweak, undoable: undoable() }
    } catch (e) { return { ok: false, id, error: String((e && e.message) || e).slice(0, 160) } }
  }

  function backup(file) {
    fs.mkdirSync(deps.backupDir, { recursive: true })
    const dest = path.join(deps.backupDir, new Date(now()).toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomBytes(2).toString('hex') + '-' + path.basename(file))
    fs.copyFileSync(file, dest)
    try { const all = fs.readdirSync(deps.backupDir).map(f => ({ f, t: fs.statSync(path.join(deps.backupDir, f)).mtimeMs })).sort((a, b) => b.t - a.t); for (const o of all.slice(MAX_BACKUPS)) fs.unlinkSync(path.join(deps.backupDir, o.f)) } catch { /* keep going */ }
    return dest
  }

  /** read -> patch -> back up -> temp file + rename -> verify -> journal. Nothing is written when nothing changes. */
  async function writeFile({ control, file, patchFn, verify }) {
    if (await running()) return { ok: false, error: 'game-running' }
    let text
    let encoding
    try { ({ text, encoding } = T.read(fs, file)) } catch { return { ok: false, error: 'no-file' } }
    const p = patchFn(text)
    if (!p.ok) return p
    if (!p.changed.length || p.text === text) return { ok: true, changed: [], rejected: p.rejected || [] }
    const batchId = batch()
    let failure = null
    await deps.runRecorded(control, 'apply', { via: 'manual', batchId }, async (ps, cmd, note) => {
      const bak = backup(file)
      const tmp = file + '.jt-tmp'
      try {
        fs.writeFileSync(tmp, p.text, encoding)
        fs.renameSync(tmp, file)
        if (!verify(T.read(fs, file).text)) { fs.copyFileSync(bak, file); failure = 'verify-failed'; return }
      } catch (e) { try { fs.unlinkSync(tmp) } catch { /* none */ } try { fs.copyFileSync(bak, file) } catch { /* keep */ } failure = 'write-failed'; return }
      const sha = f => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex')
      note({ kind: 'fivem-file', file, backup: bak, before: { exists: true, value: sha(bak) }, after: { exists: true, value: sha(file) } })
    })
    return failure ? { ok: false, error: failure } : { ok: true, changed: p.changed, rejected: p.rejected || p.skipped || [], batchId }
  }

  async function iniWrite(changes) {
    const loc = await locate()
    if (!loc.iniExists) return { ok: false, error: 'no-file' }
    return writeFile({ control: 'fivem2:ini', file: loc.iniPath, patchFn: t => Ini.patch(t, changes), verify: t => Ini.parse(t).sections.length > 0 })
  }
  async function gfxWrite(changes) {
    const loc = await locate()
    if (!loc.settingsExists) return { ok: false, error: 'no-file' }
    return writeFile({
      control: 'fivem2:gfx', file: loc.settingsPath,
      patchFn: t => { if (!Gfx.read(t).structure) return { ok: false, error: 'corrupt' }; const p = Gfx.patch(t, changes); return { ok: true, ...p } },
      verify: t => Gfx.read(t).structure,
    })
  }
  /** fivem.cfg, key by key: each changed setting is journaled with its own before value, so Undo never rolls the file back. */
  async function cfgWrite(changes) {
    if (await running()) return { ok: false, error: 'game-running' }
    const file = cfgPath()
    let text, encoding
    try { ({ text, encoding } = T.read(fs, file)) } catch { return { ok: false, error: 'no-file' } }
    const before = Cfg.read(text)
    const p = Cfg.patch(text, changes)
    if (!p.changed.length) return { ok: true, changed: [], rejected: p.rejected, values: before }
    const batchId = batch()
    let failure = null
    await deps.runRecorded('fivem2:cfg', 'apply', { via: 'manual', batchId }, async (ps, cmd, note) => {
      const bak = backup(file)
      const tmp = file + '.jt-tmp'
      try {
        fs.writeFileSync(tmp, p.text, encoding)
        fs.renameSync(tmp, file)
      } catch { try { fs.unlinkSync(tmp) } catch { /* none */ } try { fs.copyFileSync(bak, file) } catch { /* keep */ } failure = 'write-failed'; return }
      const after = Cfg.read(T.read(fs, file).text)
      if (p.changed.some(k => after[k] !== Number(changes[k]))) { fs.copyFileSync(bak, file); failure = 'verify-failed'; return }
      for (const key of p.changed) note({ kind: 'fivem-cfg', file, key, before: before[key] == null ? { exists: false } : { exists: true, value: before[key] }, after: { exists: true, value: after[key] } })
    })
    return failure ? { ok: false, error: failure } : { ok: true, changed: p.changed, rejected: p.rejected, values: cfgValues(), batchId, undoable: undoable() }
  }
  /** Switch one mod off (move it out of FiveM's folder) or on again. Nothing is ever deleted or overwritten. */
  async function modSet(area, name, on) {
    if (await running()) return { ok: false, error: 'game-running' }
    const loc = await locate()
    if (!loc.installed) return { ok: false, error: 'not-installed' }
    const p = Mods.places(path, loc.appDir, area, name)
    if (!p) return { ok: false, error: 'bad-name' }
    const [from, to] = on ? [p.off, p.on] : [p.on, p.off]
    if (!fs.existsSync(from)) return { ok: false, error: 'no-file' }
    if (fs.existsSync(to)) return { ok: false, error: 'exists' }
    const batchId = batch()
    let failure = null
    await deps.runRecorded('fivem2:mod', 'apply', { via: 'manual', batchId }, async (ps, cmd, note) => {
      try { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(from, to) } catch (e) { failure = e && (e.code === 'EPERM' || e.code === 'EBUSY' || e.code === 'EACCES') ? 'locked' : 'move-failed'; return }
      note({ kind: 'fivem-mod', area, name, before: { exists: true, value: on ? 'off' : 'on' }, after: { exists: true, value: on ? 'on' : 'off' } })
    })
    if (failure) return { ok: false, error: failure }
    return { ok: true, name, area, on: !!on, ...(await mods()) }
  }

  /** Preview only: the values a preset would write for keys this file has. The page shows the diff, then calls gfxWrite. */
  async function gfxPreset(name) {
    if (!Gfx.PRESETS.includes(name)) return { ok: false, error: 'unknown' }
    const loc = await locate()
    if (!loc.settingsExists) return { ok: false, error: 'no-file' }
    const g = Gfx.read(T.read(fs, loc.settingsPath).text)
    if (!g.structure) return { ok: false, error: 'corrupt' }
    return { ok: true, changes: Gfx.preset(name, g.values, deps.vramMB ? deps.vramMB() : null), current: g.values }
  }

  // ── cache, mods, logs, legacy ───────────────────────────────────────────────────
  async function cacheClear() {
    if (await running()) return { ok: false, error: 'game-running' }
    return deps.cleanCache()
  }
  /** The shelf (mods and plugins, on and off) plus the conflict scan and what the last run's log says about graphics mods. */
  async function mods() {
    const loc = await locate()
    if (!loc.installed) return { ok: false, error: 'not-installed' }
    const conflicts = Mods.scan({ fs, path }, { plugins: [path.join(loc.appDir, 'plugins'), path.join(loc.appDir, 'addons')], gta: loc.gtaOk ? loc.gtaPath : null })
    const last = (await scanner.runs(loc.logsDir)).runs[0] || null
    const items = Mods.shelf({ fs, path }, { appDir: loc.appDir, loaded: last ? last.gfx.loaded : null })
    return { ok: true, items, ...conflicts, ignored: last ? last.gfx.ignored : [], running: await running() }
  }
  /** file: optional name from the listing (anything else falls back to the newest): its last lines and what the whole log says. */
  async function logs(want) { const loc = await locate(); return scanner.lines(loc.logsDir, want) }
  /** What the logs and crash files say across the recent runs. */
  async function health() {
    const loc = await locate()
    if (!loc.installed) return { ok: false, error: 'not-installed' }
    const { runs, total } = await scanner.runs(loc.logsDir)
    const found = new Map()
    for (const r of runs) for (const f of r.found) {
      let h = found.get(f.id)
      if (!h) found.set(f.id, h = { id: f.id, sev: f.sev, side: f.side, count: 0, runs: 0, last: r.startedAt, sample: f.sample, names: new Map() })
      h.count += f.count; h.runs++
      for (const n of f.top) h.names.set(n.name, (h.names.get(n.name) || 0) + n.count)
    }
    const rank = { danger: 0, warn: 1, info: 2 }, side = { yours: 0, net: 1, server: 2 }
    return {
      ok: true, total, read: runs.length,
      found: [...found.values()].map(({ names, ...h }) => ({ ...h, top: [...names].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name, count })) }))
        .sort((a, b) => side[a.side] - side[b.side] || rank[a.sev] - rank[b.sev] || b.runs - a.runs),
      crashes: scanner.crashes(crashDir(loc)),
      rejected: runs.filter(r => r.rejected).slice(0, 5).map(r => ({ at: r.startedAt, reason: r.rejected.reason })),
    }
  }

  /** The recorded session of a run, placed on the run's own clock; null when that run was not recorded. */
  function stripFor(run, rows) {
    const match = O.sessionFor(run, rows)
    if (!match) return null
    const d = session(match.id)
    if (!d.ok) return null
    return { id: match.id, offsetMs: match.startedAt - run.startedAt, durationSec: match.durationSec, summary: match.summary, bins: d.session.bins.map(b => (b && b.fps > 0 ? b.fps : null)), hitches: d.analysis.hitches }
  }
  /** Any recent run, by the file name the Overview listed. */
  async function runView(file) {
    const loc = await locate()
    if (!loc.installed) return { ok: false, error: 'not-installed' }
    const run = (await scanner.runs(loc.logsDir)).runs.find(r => r.file === file)
    if (!run) return { ok: false, error: 'unknown' }
    return { ok: true, run: { ...run, ending: O.ending(run, scanner.crashes(crashDir(loc))) }, strip: stripFor(run, sessionList().sessions) }
  }

  /** What the Overview shows: the newest run, what limits the frame rate, and the one thing to do next (lib/fivem/overview.js). */
  async function overview() {
    try {
      const loc = await locate()
      const gameOn = await running()
      const st = read()
      const base = { ok: true, at: now(), installed: loc.installed, running: gameOn, admin: isAdmin(), ...servers() }
      if (!loc.installed) return { ...base, ...O.build({ installed: false }), run: null, runs: [], codes: [], strip: null, enhanced: !!(loc.enhanced && loc.enhanced.found) }
      send('fivem2-progress', { kind: 'overview', step: 'logs' })
      const { runs, total } = await scanner.runs(loc.logsDir)
      const crashes = scanner.crashes(crashDir(loc))
      const run = runs[0] || null
      const rows = sessionList().sessions.sort((a, b) => b.startedAt - a.startedAt)
      const timed = rows.find(r => r.durationSec >= O.MIN_SECONDS)
      if (timed) { const got = deps.recorder.get(timed.id), rec = got && got.session ? got.session : got; timed.env = (rec && rec.env) || null }
      const xml = gfxText(loc), g = xml != null ? Gfx.read(xml) : null
      const vramMB = deps.vramMB ? deps.vramMB() : null
      const gfx = g && g.structure ? { values: g.values, textureLimit: vramMB ? Gfx.textureLimit(vramMB) : null } : null
      const lower = gfx ? { cpu: Gfx.preset('cpu', gfx.values, vramMB), gpu: Gfx.preset('gpu', gfx.values, vramMB) } : null
      send('fivem2-progress', { kind: 'overview', step: 'state' })
      const tweaks = await tweakRows(loc, ['priority'], gfx && gfx.values)
      const codes = []
      for (const r of runs) {
        if (!r.code || st.servers.some(s => s.code === r.code)) continue
        const c = codes.find(x => x.code === r.code)
        if (c) c.count++; else codes.push({ code: r.code, at: r.startedAt, count: 1 })
      }
      const end = O.ending(run, crashes)
      const built = O.build({ installed: true, running: gameOn, sessions: rows, run, ending: end, gfx, lower, tweaks, servers: st.servers, codes, crashes })
      const strip = stripFor(run, rows)
      send('fivem2-progress', { kind: 'overview', step: 'done' })
      const brief = r => ({ file: r.file, startedAt: r.startedAt, endMs: r.endMs, toPlayMs: r.toPlayMs, menuMs: r.menuMs, joined: r.joined, rejected: !!r.rejected, ending: O.ending(r, crashes).kind, recorded: !!O.sessionFor(r, rows) })
      return { ...base, ...built, run: run && { ...run, ending: end }, runs: runs.slice(0, 14).map(brief), total, codes, strip }
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 160) } }
  }

  function legacy() { let ids = []; try { ids = deps.legacyState() } catch { ids = [] } return { ok: true, legacy: ids.filter(i => Cat.LEGACY.includes(i)) } }
  async function legacyRestore(id) {
    if (!Cat.LEGACY.includes(id)) return { ok: false, error: 'unknown' }
    try { const r = await deps.legacyRestore(id); return { ok: !r || r.ok !== false, id } } catch (e) { return { ok: false, id, error: String((e && e.message) || e).slice(0, 160) } }
  }

  // ── sessions ────────────────────────────────────────────────────────────────────
  // FiveM only: single-player GTA V sessions say nothing about a server or about the changes made here.
  const isFiveM = g => !!g && /fivem/i.test(String(g.id || '') + ' ' + String(g.name || ''))
  function gameStarted() {
    finish('game')                           // the trace never runs beside the game unless the player starts it again
    learnLater()
    const st = read(), s = st.servers.find(x => x.id === st.active)
    return s ? sessions.begin(s) : { ok: false, error: 'no-server' }
  }
  function gameEnded() { stopLearning(); return sessions.end() }
  function sessionList() {
    const net = sessions.list()
    const rows = (deps.recorder.list() || []).filter(r => isFiveM(r.game)).map(r => {
      const n = net.find(x => Sess.join(x, [r]))
      return { id: r.id, startedAt: r.startedAt, durationSec: r.durationSec, summary: r.summary, hasTelemetry: !!r.hasTelemetry, server: n ? n.server : null, hasNet: !!n }
    })
    return { ok: true, sessions: rows }
  }
  /** Recorded sessions before and after the latest change made here (lib/fivem/impact.js). */
  function impact() { return { ok: true, impact: Impact.evaluate(activeChanges(), sessionList().sessions) } }
  /** Server Passport: this server's recorded sessions against the rest. null passport = no tagged session for it yet. */
  function passport(id) {
    const s = read().servers.find(x => x.id === id)
    if (!s) return { ok: false, error: 'unknown' }
    return { ok: true, passport: Passport.build(sessionList().sessions, { host: s.host, port: s.port }) }
  }
  function session(id) {
    const got = deps.recorder.get(id)
    const rec = got && got.session ? got.session : got
    if (!rec || !Array.isArray(rec.bins)) return { ok: false, error: 'unknown' }
    const netRow = sessions.list().find(x => Sess.join(x, [{ startedAt: rec.startedAt, durationSec: rec.durationSec }]))
    const netFull = netRow ? sessions.get(netRow.id) : null
    const analysis = Attr.analyze({ ...rec, net: netFull ? netFull.net : null })
    return {
      ok: true,
      session: { id: rec.id, startedAt: rec.startedAt, durationSec: rec.durationSec, bins: rec.bins, series: rec.series, seconds: rec.seconds, summary: rec.summary, hist: rec.hist, edges: rec.edges, presentModes: rec.presentModes || null },
      pacing: Pace.analyze(rec.bins), modes: Pace.modes(rec.presentModes), coach: Coach.advise(analysis),
      net: netFull ? { server: netFull.server, rtt: netFull.net.rtt, offsetSec: Math.round((netFull.startedAt - rec.startedAt) / 1000) } : null,
      analysis,
    }
  }

  function cached() { const st = read(); return { ok: true, last: st.last, ...servers() } }
  function shutdown() { stopLearning(); routeStop(); sessions.end() }

  return {
    scan, cached, servers, serverAdd, serverRemove, serverUse, serverLive, importBookmarks,
    routeStart, routeStop, routeSnapshot, routeHistory, fitCheck, passport, mtu,
    tweaks, apply, undo, iniWrite, gfxWrite, gfxPreset, cfgWrite, cacheClear, mods, modSet, logs, health, overview, runView, legacy, legacyRestore,
    gameStarted, gameEnded, sessionList, session, impact, shutdown,
    handlers: () => Cat.handlers(deps),
    get trackingSession() { return sessions.active },
  }
}

module.exports = { create, DEFAULT_STATE, AUTO_ROUNDS, MAX_ROUNDS, ini: Ini, LEGACY: Cat.LEGACY, PROC_SCRIPT: Loc.PROC_SCRIPT, parseProcesses: Loc.parseProcesses }
