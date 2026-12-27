'use strict'
// The smart finds: asks every finder, then carries out what the user ticked. All side effects come in through `deps`.
const realFs = require('fs')
const path = require('path')
const targets = require('./targets')
const walkLib = require('./walk')
const exclude = require('./exclude')
const { j } = require('./finders/common')
const appcaches = require('./finders/appcaches')
const temp = require('./finders/temp')
const drivers = require('./finders/drivers')
const installers = require('./finders/installers')
const versions = require('./finders/versions')
const leftovers = require('./finders/leftovers')
const games = require('./finders/games')

const PREMIUM = new Set(['leftovers', 'games'])
const none = () => ({ inUse: 0, access: 0, tooNew: 0, personal: 0 })

/**
 * deps: { env, fs?, disk (disk.js), hold (hold.js), exclude (exclude.js create), runPS(script, ms), elevate(script, ms)->{ok},
 *         programs()->[{name,location}], libraries()->[steam library], running()->[full exe paths], memory: { read(), write(v) },
 *         temp (folder for the elevated result file), now? }
 */
function create(deps) {
  const fs = deps.fs || realFs, now = deps.now || Date.now, env = deps.env

  const covered = () => targets.TARGETS.filter(t => t.roots).flatMap(t => { try { return targets.resolveRoots(t, env, fs) } catch { return [] } })
  const driveRoot = () => (env.SystemDrive || 'C:') + '\\'

  /** NVIDIA's installed version, read from the driver that runs the card. */
  function facts(xml) {
    const active = drivers.parse(xml).filter(d => /nvidia/i.test(d.provider) && /display/i.test(d.className) && d.devices > 0).sort((a, b) => drivers.cmpVersion(b.version, a.version))[0]
    const v = active ? installers.nvidiaVersion(active.version) : null
    return { driversXml: xml, nvidiaDriver: active ? active.version : null, nvidiaVersionText: v ? v.toFixed(2) : null }
  }

  async function find(o = {}) {
    const tick = p => o.onProgress && o.onProgress(p)
    const [libs, running] = await Promise.all([Promise.resolve(deps.libraries ? deps.libraries() : []).catch(() => []), Promise.resolve(deps.running ? deps.running() : []).catch(() => [])])
    const drives = [...new Map([driveRoot(), ...libs.map(l => path.win32.parse(l).root)].filter(Boolean).map(r => [r.toLowerCase(), r])).values()]
    await deps.disk.ensure(drives, p => tick({ phase: 'drive', files: p.files, bytes: p.bytes, dir: p.dir }))
    const xml = await deps.runPS('pnputil /enum-drivers /devices /format xml', 30000).then(r => String((r && r.out) || ''), () => '')
    const ctx = { disk: deps.disk, env, fs, now: now(), covered: covered(), facts: facts(xml), running, libraries: libs }
    const lists = [], failed = []
    const ask = async (name, fn) => { try { lists.push(...await fn()) } catch (e) { failed.push(name) } tick({ phase: 'finder', name }) }
    await ask('drivers', () => drivers.run(ctx))
    await ask('installers', () => installers.run(ctx))
    await ask('temp', () => temp.run(ctx))
    await ask('versions', () => versions.run(ctx))
    await ask('appcaches', () => appcaches.run(ctx))
    // the program memory is kept up to date for everyone, so the finds are there the day someone turns Premium on
    await ask('leftovers', async () => {
      const programs = deps.programs ? await deps.programs() : []
      const r = await leftovers.run({ ...ctx, programs, memory: deps.memory.read() })
      deps.memory.write(r.memory)
      return r.finds
    })
    await ask('games', () => games.run(ctx))
    const excluded = deps.exclude.list()
    return lists
      .filter(f => o.premium || !PREMIUM.has(f.finder))
      .filter(f => !f.paths.some(p => exclude.touches(excluded, p)) || (f.paths = f.paths.filter(p => !exclude.touches(excluded, p))).length)
      .sort((a, b) => b.bytes - a.bytes)
  }

  const sizesOf = async paths => { const got = await deps.disk.size(paths).catch(() => []); return Object.fromEntries(paths.map((p, i) => [p, got[i]]).filter(x => x[1])) }

  async function removeFiles(f, ctl, excluded) {
    const t = { id: f.id, roots: () => f.paths, minAgeHours: 0 }
    const r = await walkLib.cleanTarget(t, { ...env, JYLLI_CLEAN_EXCLUDE: excluded.join('\n') }, { fs, ctl, now: now() })
    return { freed: r.freed, files: r.files, skipped: r.skipped, skippedBytes: r.skippedBytes }
  }

  async function moveAside(f) {
    const r = await deps.hold.move(f.paths, { label: f.name || f.finder, kind: f.finder }, await sizesOf(f.paths))
    return { freed: 0, heldBytes: r.bytes, files: r.files, skipped: r.skipped, batch: r.batch, moved: r.moved }
  }

  /** Old driver packages: copy each aside, and only when the copy is there ask Windows to remove the package. One administrator prompt. */
  async function removeDrivers(list) {
    const res = deps.hold.reserve({ label: 'drivers', kind: 'driver' })
    const report = j(deps.temp, 'jt-drivers-' + res.id + '.txt')
    const q = s => "'" + String(s).replace(/'/g, "''") + "'"
    const good = list.filter(f => /^oem\d+\.inf$/.test(f.detail.inf))
    const script = ["$ErrorActionPreference='Continue'", ...good.map(f => {
      const inf = f.detail.inf, dir = j(res.dir, inf.replace('.inf', ''))
      return `New-Item -ItemType Directory -Force -Path ${q(dir)} | Out-Null; pnputil /export-driver ${inf} ${q(dir)} | Out-Null; if ($LASTEXITCODE -eq 0 -and (Get-ChildItem -LiteralPath ${q(dir)} -Filter *.inf)) { pnputil /delete-driver ${inf} | Out-Null; Add-Content -LiteralPath ${q(report)} -Value "${inf} $LASTEXITCODE" } else { Add-Content -LiteralPath ${q(report)} -Value "${inf} nocopy" }`
    })].join('\n')
    const run = await deps.elevate(script, 600000)
    let lines = ''
    try { lines = fs.readFileSync(report, 'utf8'); fs.unlinkSync(report) } catch { /* nothing ran */ }
    const codes = new Map([...lines.matchAll(/(oem\d+\.inf) (\S+)/g)].map(m => [m[1], m[2]]))
    const kept = [], out = []
    for (const f of list) {
      const code = codes.get(f.detail.inf)
      const ok = code === '0' || code === '3010'
      const dir = j(res.dir, f.detail.inf.replace('.inf', ''))
      if (ok) kept.push({ from: f.paths[0], to: dir, bytes: f.bytes, files: f.files, inf: f.detail.inf })
      else await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {})
      // the package is gone, but its copy now takes the same room until the 14 days are over
      out.push(row(f, ok ? { freed: 0, heldBytes: f.bytes, files: f.files, batch: res.id } : { error: !run.ok && !code ? 'admin-declined' : code === 'nocopy' ? 'copy-failed' : 'windows-refused' }))
    }
    if (kept.length) deps.hold.commit(res, kept)
    return out
  }

  const row = (f, r) => ({ id: f.id, finder: f.finder, key: f.key, name: f.name, freed: 0, heldBytes: 0, files: 0, skipped: none(), skippedBytes: 0, ...r })

  /** finds: the ticked ones. -> result rows. onProgress({ id, key, phase:'start'|'done', freed }). */
  async function perform(finds, ctl, onProgress) {
    const say = (f, phase, freed = 0) => onProgress && onProgress({ id: f.id, key: f.key, phase, freed })
    const excluded = deps.exclude.list(), results = [], driverList = []
    for (const f of finds) {
      if (ctl && ctl.aborted) break
      const paths = f.paths.filter(p => !exclude.touches(excluded, p))
      if (!paths.length) continue
      const item = { ...f, paths }
      if (item.handling === 'driver') { driverList.push(item); continue }
      say(item, 'start')
      let r
      try { r = item.handling === 'hold' ? await moveAside(item) : item.handling === 'delete' ? await removeFiles(item, ctl, excluded) : null } catch (e) { r = { error: String((e && e.message) || e).slice(0, 160) } }
      if (!r) continue
      if (r.moved) await deps.disk.refresh(r.moved).catch(() => {})
      else await deps.disk.refresh(paths).catch(() => {})
      results.push(row(item, r)); say(item, 'done', r.freed || 0)
    }
    if (driverList.length && !(ctl && ctl.aborted)) {
      driverList.forEach(f => say(f, 'start'))
      const out = await removeDrivers(driverList)
      out.forEach((r, i) => { results.push(r); say(driverList[i], 'done') })
    }
    return results
  }

  /** Put a held batch back; driver copies go back into Windows' driver store. */
  async function restore(id) {
    const entry = deps.hold.list().find(e => e.id === id)
    if (!entry) return { ok: false, error: 'gone' }
    if (entry.kind !== 'driver') return deps.hold.restore(id)
    const root = deps.hold.folder(id)
    if (!root) return { ok: false, error: 'gone' }
    const script = `pnputil /add-driver '${root.replace(/'/g, "''")}\\*.inf' /subdirs`
    const run = await deps.elevate(script, 600000)
    if (run.ok) await deps.hold.purge(id)
    return { ok: run.ok, error: run.ok ? null : 'admin-declined', drivers: true }
  }

  return { find, perform, restore }
}

module.exports = { create, PREMIUM }
