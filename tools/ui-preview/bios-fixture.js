'use strict'
// Preview fixtures for the BIOS tab: the REAL lib/bios service (readings, advice, visit, watch, memory check) on a synthetic PC.
// --bs-state (/app?bs=) full (healthy AM5 desktop) | do (memory profile off, ReBAR off) | hp (writable HP laptop) | vm | legacy | noadmin |
//   fail (scan fails) | ready (a visit planned) | back | backpart | backnone (visit checked after a restart) | lost (a BIOS update reset settings)
// asus (empty import) | asusimp (imported) | asusold (file from an older BIOS) | asusboard (file from another board) | asusbad (a refused file).
// The asus* settings are SYNTHETIC and read by a stand-in parser: the real export format is not known yet.
// The memory check is replayed; nothing is allocated. Add &tier=free for the free account.
const path = require('path')
const service = require('../../lib/bios')
const probe = require('../../lib/bios/probe')
const hp = require('../../lib/bios/hp-wmi')
const BASE = require('../../test/fixtures/bios/scan-am5-desktop.json')

const MARK = 'BIOSFIX:'
const realParse = probe.parse
probe.parse = out => (String(out).startsWith(MARK) ? JSON.parse(String(out).slice(MARK.length)) : realParse(out))

const clone = o => JSON.parse(JSON.stringify(o))
const memOff = s => { for (const m of [...s.tables.memory, ...s.ramCim]) if (m.mb) m.configuredMT = 4800 }
const rebarOff = s => { if (s.smi) { s.smi.bar1MiB = 256 } }

function scanFor(state) {
  const s = clone(BASE)
  s.lastBoot = Date.now() - 3 * 3600000
  s.elevated = true
  if (['do', 'ready', 'backnone', 'lost'].includes(state)) { memOff(s); rebarOff(s) }
  if (state === 'backpart') rebarOff(s)
  if (state === 'vm') Object.assign(s.cim, { boardVendor: 'Microsoft Corporation', systemVendor: 'Microsoft Corporation', systemModel: 'Virtual Machine', board: 'Virtual Machine', biosVendor: 'Microsoft Corporation' }, {}), Object.assign(s.reg, { SystemManufacturer: 'Microsoft Corporation', SystemProductName: 'Virtual Machine', BaseBoardProduct: 'Virtual Machine' })
  if (state === 'legacy') { s.uefi = false; s.fwType = 1; s.secureBoot = null; rebarOff(s) }
  if (state === 'noadmin') { s.elevated = false; s.tpm = null }
  if (state === 'hp') {
    const h = { biosVendor: 'HP', biosVersion: 'T70 Ver. 01.25.01', biosDate: '2026-06-17', boardVendor: 'HP', board: '87E0', systemVendor: 'HP', systemModel: 'HP ProBook 440 G8', productVendor: 'HP', productName: 'HP ProBook 440 G8', family: '103C_5336AN HP ProBook', sku: 'X' }
    s.cim = h; s.reg = { BIOSVendor: 'HP', BIOSVersion: h.biosVersion, BIOSReleaseDate: '06/17/2026', BaseBoardManufacturer: 'HP', BaseBoardProduct: '87E0', SystemManufacturer: 'HP', SystemProductName: h.productName }
    s.tables.bios = { vendor: 'HP', version: h.biosVersion, date: '06/17/2026' }; s.tables.board = { maker: 'HP', product: '87E0' }
    s.chassis = 10; s.pcSystemType = 2; s.battery = true
    memOff(s)
  }
  return s
}

const HP_ROWS = (() => {
  const e = (n, cur, opts, p) => ({ cls: 'HP_BIOSEnumeration', Name: n, CurrentValue: cur, PossibleValues: opts, Path: p || 'Advanced/System Options', IsReadOnly: false })
  const rows = [e('XMP Profile', 'Disable', ['Disable', 'Profile 1']), e('Resizable BAR', 'Disable', ['Disable', 'Enable']), e('Fan Always On', 'Enable', ['Enable', 'Disable']), e('Secure Boot', 'Enable', ['Disable', 'Enable'], 'Security'), e('Fast Boot', 'Enable', ['Disable', 'Enable'], 'Boot Options')]
  for (let i = 0; i < 260; i++) rows.push(e('Device option ' + (i + 1), 'Disable', ['Enable', 'Disable'], 'Advanced/Built-In Device Options'))
  return rows
})()

const standIn = { ready: true, parse: b => ({ ok: true, ...JSON.parse(b) }) }
const sample = (biosVersion, board, date, changed) => JSON.stringify({ header: { board, biosVersion, date }, settings: [
  { path: ['Ai Tweaker'], name: 'Ai Overclock Tuner', value: changed ? 'Auto' : 'EXPO I' },
  { path: ['Advanced', 'PCI Subsystem Settings'], name: 'Resize BAR Support', value: changed ? 'Disabled' : 'Auto' },
  { path: ['Advanced', 'CPU Configuration'], name: 'SVM Mode', value: 'Enabled' },
  { path: ['Boot'], name: 'Fast Boot', value: 'Enabled' },
  ...Array.from({ length: 140 }, (_, i) => ({ path: ['Advanced'], name: 'Sample option ' + (i + 1), value: 'Auto' })),
] })

const insts = new Map()
function get(sender, ctx) {
  const state = ctx.bs || 'full'
  const key = sender.id + ':' + state + ':' + ctx.premium
  let o = insts.get(key)
  if (o) return o
  const send = (ev, data) => { try { sender.send('mock-event', ev, data) } catch (e) { /* window closed */ } }
  let store = null
  let scanState = state === 'ready' || /^back/.test(state) ? 'do' : state === 'lost' ? 'full' : state
  let boot = Date.now() - 3 * 3600000
  let imported = null
  const svc = service.create({
    ...(state.startsWith('asus') ? { asusParser: standIn } : {}),
    importStore: { read: () => imported, write: v => { imported = clone(v) }, remove: () => { imported = null } },
    runPS: async script => {
      if (script === hp.READ_SCRIPT) return { out: JSON.stringify({ ok: true, rows: HP_ROWS }) }
      if (/JJSINCE/.test(script)) return { out: 'JJSINCE:[]' }
      if (scanState === 'fail') return { out: '' }
      const s = scanFor(scanState); s.lastBoot = boot
      return { out: MARK + JSON.stringify(s) }
    },
    log: () => {},
    spawnLive: h => {
      let i = 0
      const n = 12, t = setInterval(() => {
        i++
        h.onLine(`JJMEM|step|${i}|${n}|0\n`)
        if (i >= n) { clearInterval(t); h.onLine('JJMEM|done|3|0|8192|41\n'); h.onExit() }
      }, 250)
      h.onLine('JJMEM|start|8192\n')
      return { kill: () => clearInterval(t) }
    },
    latestSpeedRun: () => null, gameRunning: () => false, emit: (channel, data) => send(channel === 'bios2-mem' ? 'onBios2Mem' : channel, data),
    audit: () => ({ list: () => [] }), snapshots: () => ({ list: () => (state === 'hp' ? [{ id: 1, ts: Date.now() - 86400000, engine: 'hp-wmi', reason: 'commit', intact: true, changes: [{ id: 'Fast Boot', name: 'Fast Boot', from: 'Disable', to: 'Enable' }] }] : []) }),
    scewinDir: () => path.join(__dirname, 'no-scewin'), isPremium: () => ctx.premium,
    state: { read: () => store, write: v => { store = clone(v) } },
    freeMB: () => 18000, threads: () => 16, bootMs: () => boot,
  })
  o = { svc, engineScan: () => scanState, ready: null }
  insts.set(key, o)
  // the states that start with history: a list made before the restart, or settings that were on before
  o.ready = (async () => {
    if (/^asus(imp|old|board)$/.test(state)) {
      const board = state === 'asusboard' ? 'PRIME X670-P' : BASE.cim.board
      const save = (version, date, changed) => { const bytes = sample(version, board, date, changed); return svc.importSave({ name: 'sample.txt', size: bytes.length, bytes, fileTime: Date.parse(date) }) }
      const wasPremium = ctx.premium
      ctx.premium = true
      save(state === 'asusold' ? '3602' : BASE.cim.biosVersion, '2026-12-01T18:00:00Z', true)
      save(state === 'asusold' ? '3602' : BASE.cim.biosVersion, '2026-12-22T18:00:00Z', false)
      ctx.premium = wasPremium
    }
    if (state === 'lost') { await svc.scan(true); scanState = 'do'; svc.invalidate(); await svc.scan(true) }
    if (state === 'ready' || /^back/.test(state)) {
      await svc.visitPlan({ items: ['memory-profile', 'rebar'] })
      if (state !== 'ready') { boot = Date.now() - 60000; store.visit.boot = boot - 3600000; scanState = state === 'back' ? 'full' : state === 'backpart' ? 'backpart' : 'do' }
      svc.invalidate()
    }
  })()
  return o
}

async function handle(name, args, sender, ctx) {
  const o = get(sender, ctx)
  await o.ready
  const svc = o.svc, a = args[0] || {}
  const gated = r => (ctx.premium ? r : { ok: false, reason: 'premium_required' })
  switch (name) {
    case 'bios2View': return svc.view(a)
    case 'bios2History': return svc.history()
    case 'bios2Visit': return a.action === 'plan' ? svc.visitPlan(a) : a.action === 'speed' ? svc.visitSpeed(a) : a.action === 'close' ? svc.visitClose(a) : svc.visitSince()
    case 'bios2WatchDismiss': return svc.dismissLost(a)
    case 'bios2Mem': return a.action === 'plan' ? gated({ ok: true, ...svc.memPlan() }) : a.action === 'start' ? svc.memStart(a) : a.action === 'cancel' ? svc.memCancel() : svc.memImport(a)
    case 'bios2SaveList': return { ok: true, path: 'Desktop\\Jylli BIOS list.txt' }
    case 'bios2Trial': return gated({ ok: true, trial: null })
    case 'bios2TrialDisarm': return { ok: true }
    case 'bios2Restart': svc.visitRestartAsked(); return { ok: true }
    case 'bios2Commit': return gated({ ok: true, applied: (a.changes || []).length, restartNeeded: true })
    case 'bios2Restore': return gated({ ok: true, applied: 1 })
    case 'bios2Read': return gated(await svc.readSettings('hp-wmi').then(settings => ({ ok: true, engine: 'hp-wmi', settings }), e => ({ ok: false, error: e.message })))
    case 'bios2Import': {
      if (a.action === 'read') return svc.importRead()
      if (a.action === 'remove') return svc.importRemove()
      if (a.action === 'compare') return svc.importCompare()
      if (!ctx.premium) return { ok: false, reason: 'premium_required' }
      if (ctx.bs === 'asusbad') return { ok: false, error: 'asus_not_export' }
      const bytes = sample(BASE.cim.biosVersion, BASE.cim.board, new Date().toISOString(), false)
      return svc.importSave({ name: 'sample.txt', size: bytes.length, bytes, fileTime: Date.now() })
    }
    case 'bios2ScewinImport': return { ok: false, error: 'cancelled' }
    default: return undefined
  }
}

module.exports = { handle }
