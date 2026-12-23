'use strict'
// IPC for the BIOS tab: thin handlers over lib/bios/index.js plus the only write paths. Reading is free; planning, testing, writing and
// restarting are Premium and refused here, whatever the page shows. The renderer sends ids and confirmation flags only; paths and
// commands never come from it, and an engine id is checked against what detection found on THIS PC (lib/bios/capability.js).
const fs = require('fs')
const os = require('os')
const path = require('path')
const model = require('./model')
const doctor = require('./doctor')
const hp = require('./hp-wmi')
const install = require('./scewin-install')
const fmt = require('./scewin-format')
const policy = require('./policy')
const tx = require('./transaction')
const snaps = require('./snapshots')
const trial = require('./boot-trial')
const capability = require('./capability')
const auditLog = require('./audit')
const asusImport = require('./asus-import')
const service = require('./index')

const { WMI } = service
const TYPED = 'WRITE'
const LIST_MAX = 20000

function register({ ipcMain, requiresPremium, isPremium, runPS, runFile, app, dialog, getWindow, log, spawnLive, latestSpeedRun, gameRunning, emit }) {
  const dir = () => path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'JylliTool', 'bios', 'scewin')
  const gate = name => requiresPremium(name)
  const locked = { ok: false, reason: 'premium_required' }
  const audit = () => auditLog.create(path.join(app.getPath('userData'), 'bios', 'audit.jsonl'))
  const store = () => snaps.create(path.join(app.getPath('userData'), 'bios', 'snapshots'))
  const stateFile = () => path.join(app.getPath('userData'), 'jt_bios.json')

  const importFile = () => path.join(app.getPath('userData'), 'jt_bios_import.json')
  const importStore = {
    read: () => { try { return JSON.parse(fs.readFileSync(importFile(), 'utf8')) } catch { return null } },
    write: v => { fs.writeFileSync(importFile() + '.tmp', JSON.stringify(v)); fs.renameSync(importFile() + '.tmp', importFile()) },
    remove: () => { try { fs.unlinkSync(importFile()) } catch (e) { if (e.code !== 'ENOENT') throw e } },
  }

  const svc = service.create({
    importStore,
    runPS, log, spawnLive, latestSpeedRun, gameRunning, emit, audit, snapshots: store, scewinDir: dir,
    isPremium,
    state: {
      read: () => { try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')) } catch { return null } },
      write: v => { try { fs.writeFileSync(stateFile() + '.tmp', JSON.stringify(v)); fs.renameSync(stateFile() + '.tmp', stateFile()) } catch (e) { log && log('[bios] state not saved: ' + e.message) } },
    },
    freeMB: () => Math.round(os.freemem() / 1048576),
    threads: () => os.cpus().length,
    bootMs: () => Date.now() - os.uptime() * 1000,
  })

  const deviceOf = id => ({ id: id.fingerprint.id, biosVersion: id.fingerprint.biosVersion })

  // ── reading: free ──
  ipcMain.handle('bios2-view', async (_, req) => {
    try { return await svc.view({ fresh: !!(req && req.fresh) }) }
    catch (e) { log && log('[bios] view failed: ' + e.message); return { ok: false, error: 'scan_failed' } }
  })
  ipcMain.handle('bios2-history', async () => { try { return svc.history() } catch { return { ok: false, error: 'read_failed' } } })

  // ── the visit, the reset watch, the memory check: Premium (checked again inside the service) ──
  const VISIT = { plan: r => svc.visitPlan(r), speed: r => svc.visitSpeed(r), close: r => svc.visitClose(r), since: () => svc.visitSince() }
  ipcMain.handle('bios2-visit', async (_, req) => {
    if (!gate('bios2-visit')) return locked
    const f = req && Object.prototype.hasOwnProperty.call(VISIT, req.action) ? VISIT[req.action] : null
    if (!f) return { ok: false, error: 'invalid_request' }
    try { return await f(req) } catch (e) { log && log('[bios] visit failed: ' + e.message); return { ok: false, error: 'failed' } }
  })

  ipcMain.handle('bios2-watch-dismiss', async (_, req) => (gate('bios2-watch-dismiss') ? svc.dismissLost(req || {}) : locked))

  ipcMain.handle('bios2-mem', async (_, req) => {
    if (!gate('bios2-mem')) return locked
    const a = req && req.action
    try {
      if (a === 'plan') return { ok: true, ...svc.memPlan() }
      if (a === 'start') return svc.memStart(req)
      if (a === 'cancel') return svc.memCancel()
      if (a === 'import') return svc.memImport(req)
    } catch (e) { log && log('[bios] memory check failed: ' + e.message); return { ok: false, error: 'failed' } }
    return { ok: false, error: 'invalid_request' }
  })

  // an ASUS BIOS settings export: the path comes only from the dialog here, and nothing from the file is ever logged
  async function openImport() {
    const res = await dialog.showOpenDialog(getWindow && getWindow(), { title: 'Select the settings file saved by your ASUS BIOS', properties: ['openFile'], filters: [{ name: 'Text', extensions: ['txt'] }, { name: 'All files', extensions: ['*'] }] })
    if (res.canceled || !res.filePaths?.[0]) return { ok: false, error: 'cancelled' }
    const file = res.filePaths[0]
    let stat, bytes
    try {
      stat = fs.statSync(file)
      const refused = asusImport.precheck({ name: file, size: stat.size })
      if (refused) return { ok: false, error: refused }
      bytes = fs.readFileSync(file)
    } catch { return { ok: false, error: 'asus_unreadable' } }
    return svc.importSave({ name: file, size: stat.size, bytes, fileTime: stat.mtimeMs })
  }
  const IMPORT = { open: openImport, read: () => svc.importRead(), remove: () => svc.importRemove(), compare: () => svc.importCompare() }
  ipcMain.handle('bios2-import', async (_, req) => {
    if (!gate('bios2-import')) return locked
    const f = req && Object.prototype.hasOwnProperty.call(IMPORT, req.action) ? IMPORT[req.action] : null
    if (!f) return { ok: false, error: 'invalid_request' }
    try {
      const r = await f()
      if (req.action === 'open' && !r.ok && r.error !== 'cancelled') log && log('[bios] settings file refused: ' + r.error)
      return r
    } catch { log && log('[bios] settings import failed'); return { ok: false, error: 'failed' } }
  })

  // the checklist as a text file, where the user chooses
  ipcMain.handle('bios2-save-list', async (_, req) => {
    if (!gate('bios2-save-list')) return locked
    const text = req && typeof req.text === 'string' ? req.text : ''
    if (!text || text.length > LIST_MAX) return { ok: false, error: 'invalid_request' }
    const r = await dialog.showSaveDialog(getWindow && getWindow(), { defaultPath: path.join(app.getPath('desktop'), 'Jylli BIOS list.txt'), filters: [{ name: 'Text', extensions: ['txt'] }] })
    if (r.canceled || !r.filePath) return { ok: false, error: 'cancelled' }
    try { fs.writeFileSync(r.filePath, '﻿' + text.replace(/\r?\n/g, '\r\n'), 'utf8'); return { ok: true, path: r.filePath } }
    catch { return { ok: false, error: 'write_failed' } }
  })

  // ── writes: HP's official interface only for now (SCEWIN/native/Lenovo/Dell writes are locked and not implemented) ──
  const trialDir = () => path.join(process.env.PROGRAMDATA || 'C:\\ProgramData', 'JylliTool', 'bios', 'trial')
  const lockDir = d => runFile('icacls', [d, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F'], { timeout: 15000 })
  /** Arms the startup watcher after a risky change. Never fails the commit: the result only says whether it armed. */
  async function armTrial(r) {
    try {
      const d = trialDir()
      fs.mkdirSync(d, { recursive: true })
      await lockDir(d)
      const a = trial.arm(d, { engine: 'hp-wmi', snapshotId: r.snapshotId, restore: r.restore })
      if (!a.ok) return 'failed'
      const t = await runFile('schtasks.exe', trial.createArgs(d), { timeout: 20000 })
      log && log('[bios] boot trial ' + (t.ok ? 'armed' : 'could not be registered: ' + t.err))
      return t.ok ? 'armed' : 'failed'
    } catch (e) { log && log('[bios] boot trial error: ' + e.message); return 'failed' }
  }
  const hpEngine = {
    id: 'hp-wmi',
    async read() { return svc.readSettings('hp-wmi') },
    async write(changes) { return hp.parseWrite((await runPS(hp.writeScript(changes), 60000)).out, changes.length) },
  }
  const onBattery = async () => /true/i.test((await runPS('[bool](Get-CimInstance Win32_Battery -EA SilentlyContinue | Where-Object { $_.BatteryStatus -eq 1 })', 15000)).out)
  let busy = false
  async function commit(engineId, changes, typed, reason) {
    if (busy) return { ok: false, error: 'busy' }
    busy = true
    try {
      if (!policy.writesAllowed(engineId)) return { ok: false, error: 'engine_locked' }
      // the engine must be detected for THIS device and must be allowed to write (never a VM, never an engine the matrix locks)
      const c = await svc.scan(true)
      if (!capability.engineForWrite(c.caps.engines, engineId)) return { ok: false, error: c.id.isVM ? 'vm' : 'engine_not_detected' }
      if (engineId !== 'hp-wmi') return { ok: false, error: 'engine_locked' }
      const device = deviceOf(c.id)
      const r = await tx.run(hpEngine, changes, { typed: typed === TYPED, onBattery: await onBattery(), store: store(), device, allowed: e => policy.writesAllowed(e), reason })
      if (r.ok && r.maxTier !== 'normal') r.trial = await armTrial(r)
      // plan-level refusals (typed_required, on_battery, ...) wrote nothing and are not audited as attempts
      if (r.ok || r.snapshotId) audit().append(auditLog.fromResult(reason, engineId, device, r.changes, r))
      if (r.ok && reason === 'commit') svc.visitApplied()
      return r
    } catch (e) { log && log('[bios] commit failed: ' + e.message); return { ok: false, error: 'write_failed' } }
    finally { busy = false; svc.invalidate() }
  }
  const cleanChanges = c => Array.isArray(c) && c.length <= 200 && c.every(x => x && typeof x.id === 'string' && x.id.length < 200 && typeof x.value === 'string' && x.value.length < 200)

  ipcMain.handle('bios2-commit', async (_, req) => {
    if (!gate('bios2-commit')) return locked
    if (!req || !WMI[req.engine] || !cleanChanges(req.changes)) return { ok: false, error: 'invalid_request' }
    const r = await commit(req.engine, req.changes, req.typed, 'commit')
    log && log('[bios] commit ' + (r.ok ? 'ok' : r.error))
    return r
  })

  ipcMain.handle('bios2-trial', async () => {
    if (!gate('bios2-trial')) return locked
    const t = trial.read(trialDir())
    return { ok: true, trial: t ? { status: t.status, armedAt: t.armedAt, finishedAt: t.finishedAt, names: (t.restore || []).map(x => x.name) } : null }
  })

  ipcMain.handle('bios2-trial-disarm', async () => {
    if (!gate('bios2-trial-disarm')) return locked
    await runFile('schtasks.exe', trial.deleteArgs(), { timeout: 15000 })
    trial.disarm(trialDir())
    audit().append({ action: 'trial-disarm', engine: 'hp-wmi', result: 'ok' })
    return { ok: true }
  })

  ipcMain.handle('bios2-restore', async (_, req) => {
    if (!gate('bios2-restore')) return locked
    const snap = req && store().get(req.id)
    if (!snap) return { ok: false, error: req && store().list().some(s => String(s.id) === String(req.id)) ? 'snapshot_corrupt' : 'snapshot_not_found' }
    if (!WMI[snap.engine]) return { ok: false, error: 'snapshot_not_found' }
    // a backup from another PC, or from before a BIOS update (setting ids and values can differ), is never written back
    let c, current
    try { c = await svc.scan(true) } catch { return { ok: false, error: 'read_failed' } }
    const refuse = snaps.checkRestore(snap, deviceOf(c.id))
    if (refuse) return { ok: false, error: refuse }
    try { current = await svc.readSettings(snap.engine) } catch { return { ok: false, error: 'read_failed' } }
    const changes = snaps.restoreChanges(snap, current)
    if (!changes.length) return { ok: false, error: 'nothing_to_restore' }
    return commit(snap.engine, changes, req.typed, 'restore')
  })

  // restart (optionally straight into the BIOS setup screen); only ever from a confirmed button press
  ipcMain.handle('bios2-restart', async (_, req) => {
    if (!gate('bios2-restart')) return locked
    if (!req || req.confirm !== true) return { ok: false, error: 'not_confirmed' }
    const args = ['/r', '/t', '15', '/c', 'Jylli Tool: restarting' + (req.toBios ? ' into the BIOS setup' : '')]
    if (req.toBios) {
      let c
      try { c = await svc.scan(false) } catch { return { ok: false, error: 'restart_failed' } }
      if (c.id.firmware.uefi === false) return { ok: false, error: 'legacy_bios' }
      args.splice(1, 0, '/fw')
    }
    // the first /fw request is sometimes refused (the firmware has not been told yet); a second one then works
    let r = await runFile('shutdown.exe', args, { timeout: 15000 })
    if (!r.ok && req.toBios) r = await runFile('shutdown.exe', args, { timeout: 15000 })
    log && log('[bios] restart requested, toBios=' + !!req.toBios + ', ok=' + r.ok)
    if (r.ok) svc.visitRestartAsked()
    return { ok: r.ok, error: r.ok ? null : 'restart_failed' }
  })

  ipcMain.handle('bios2-scewin-import', async () => {
    if (!gate('bios2-scewin-import')) return locked
    const res = await dialog.showOpenDialog(getWindow && getWindow(), { title: 'Select the folder that holds SCEWIN_64.exe', properties: ['openDirectory'] })
    if (res.canceled || !res.filePaths?.[0]) return { ok: false, error: 'cancelled' }
    const found = install.inspect(res.filePaths[0])
    if (!found.ok) return { ok: false, error: 'files_missing', missing: found.missing }
    // every file must carry a valid Authenticode signature, and the tool itself must be signed by American Megatrends. Nothing is copied otherwise.
    const q = p => `'${p.replace(/'/g, "''")}'`
    const sigScript = `$r=@{}; foreach ($p in @(${install.REQUIRED.map(n => q(found.files[n])).join(',')})) { $s = Get-AuthenticodeSignature -LiteralPath $p; $r[[IO.Path]::GetFileName($p)] = @{ status = [string]$s.Status; subject = [string]$s.SignerCertificate.Subject } }; $r | ConvertTo-Json -Compress`
    let signature = null
    try { signature = JSON.parse(String((await runPS(sigScript, 30000)).out).trim().split(/\r?\n/).pop()) } catch {}
    const byLower = {}
    if (signature) for (const k of Object.keys(signature)) byLower[k.toLowerCase()] = signature[k]
    const sig = {}
    for (const n of install.REQUIRED) sig[n] = byLower[n.toLowerCase()] || null
    const signer = sig['SCEWIN_64.exe'] && sig['SCEWIN_64.exe'].subject || null
    if (!install.signatureOk(sig)) {
      const anyInvalid = install.REQUIRED.some(n => !sig[n] || sig[n].status !== 'Valid')
      log && log(`[bios] SCEWIN import refused (${anyInvalid ? 'unsigned or invalid signature' : 'signer is not American Megatrends'})`)
      return { ok: false, error: anyInvalid ? 'unsigned' : 'bad_signature', signer }
    }
    const r = await install.install(res.filePaths[0], dir(), { lock: d => lockDir(d), signer, signature: sig })
    if (!r.ok) return r
    log && log(`[bios] SCEWIN imported, signer=${signer}`)
    svc.invalidate()
    return { ok: true, signer, signedByAmi: true }
  })

  ipcMain.handle('bios2-read', async (_, req) => {
    if (!gate('bios2-read')) return locked
    const engineId = req && req.engine
    if (typeof engineId !== 'string') return { ok: false, error: 'unknown_engine' }
    if (!WMI[engineId] && engineId !== 'scewin') return { ok: false, error: 'unknown_engine' }
    // the engine id is only a request: it must be detected on this PC (vendor, not a VM) before anything runs
    let c
    try { c = await svc.scan(!!req.fresh) } catch { return { ok: false, error: 'read_failed' } }
    if (c.id.isVM) return { ok: false, error: 'vm' }
    if (WMI[engineId]) {
      if (!capability.engineForRead(c.caps.engines, engineId)) return { ok: false, error: 'engine_not_detected' }
      let settings = c.settingsFrom === engineId ? c.settings : null
      if (!settings) { try { settings = await svc.readSettings(engineId) } catch (e) { return { ok: false, error: e.message || 'wmi_error' } } }
      return { ok: true, engine: engineId, settings }
    }
    // SCEWIN: AMI firmware only, UEFI only, own signed copy, and an explicit click (it loads a kernel driver and is not yet proven on real boards)
    if (c.id.firmware.vendorClass !== 'ami') return { ok: false, error: 'engine_not_detected' }
    if (c.id.firmware.uefi === false) return { ok: false, error: 'legacy_bios' }
    if (!req.confirmUnverified) return { ok: false, error: 'confirm_required' }
    const v = install.verify(dir(), { requireSignature: true })
    if (v.state !== 'ok') return { ok: false, error: v.state === 'missing' ? 'scewin_missing' : v.state === 'unsigned' ? 'scewin_unsigned' : 'scewin_tampered' }
    const out = path.join(app.getPath('userData'), 'bios', 'nvram-read.txt')
    fs.mkdirSync(path.dirname(out), { recursive: true })
    try { fs.unlinkSync(out) } catch {}
    const r = await runFile(v.exe, ['/o', '/s', out], { timeout: 120000, cwd: path.dirname(v.exe) })
    const finding = doctor.matchScewinError(`${r.err}\n${r.out}`)
    if (!fs.existsSync(out)) return { ok: false, error: finding || 'read_failed', findings: doctor.diagnose({ vendor: 'American Megatrends', elevated: true, scewin: v, lastRun: r }) }
    const parsed = fmt.parse(fs.readFileSync(out, 'utf8'))
    const settings = model.fromScewin(parsed)
    svc.setScewinRead(settings)
    return { ok: true, engine: 'scewin', settings, crc: parsed.header.crc, tool: parsed.header.version }
  })

  return svc
}

module.exports = { register, WMI }
