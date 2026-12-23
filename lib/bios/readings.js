'use strict'
// The only list of rows the BIOS tab may show and the only rules that call one of them a finding. Pure.
// A row exists only for something that applies to this PC. Without a reading its state is 'unknown' ("not measured"), never 'good'.
// states: good (set as it should be) · do (worth changing) · check (look at this) · info (a fact) · unknown (not measured)
// Decisions that already existed (memory profile, Resizable BAR, boost, presets, what may never be suggested) stay in advisor.js; this file
// turns a scan into its input and adds the rows Windows and the firmware tables can answer on any board.
const { classifyCpu } = require('../cpu-arch')
const { classifyGpu } = require('../gpu-arch')
const ramParts = require('../auto-opti/ram-parts')
const advisor = require('./advisor')

const LIMITS = {
  postSlowMs: 30000,        // AM5/DDR5 boards that retrain memory every start commonly sit far above this
  postTrustMaxMs: 600000,   // anything longer is a user sitting in the BIOS, not a start time
  narrowLanes: 4,           // a desktop graphics card on 4 lanes or fewer is in the wrong slot (8 can be normal for a card or an M.2 share)
  ceilingPct: 100,          // Windows' highest "maximum performance percentage" at or under this = no boost above base clock
  cppcImpl: 3,              // event 55 PerformanceImplementation 3 = "ACPI Collaborative Processor Performance Control"
  earlyAm5: '2023-06-01',   // AM5 BIOS releases before this predate the SoC voltage limit fixes
}
const REBAR_ARCH = ['rtx30', 'rtx40', 'rtx50', 'rdna2', 'rdna3', 'rdna4', 'arc-alchemist', 'arc-battlemage']
const MEM_CODE = { 24: 'DDR3', 26: 'DDR4', 30: 'LPDDR4', 34: 'DDR5', 35: 'LPDDR5' }
const GROUPS = ['memory', 'performance', 'security', 'start']

/** Memory modules: the firmware tables first, Windows' list when the table has none. Empty slots stay in the list. */
function modules(scan) {
  const t = scan.tables && scan.tables.memory
  if (t && t.some(m => m.mb > 0)) return t.map(m => ({ ...m }))
  return (scan.ramCim || []).map(m => ({ slot: m.slot || null, bank: m.bank || null, mb: m.mb || 0, type: MEM_CODE[m.typeCode] || null,
    speedMT: m.speedMT || null, configuredMT: m.configuredMT || null, maker: null, part: m.part || null, mV: m.mV || null }))
}

// Channel letter only when the firmware's own slot names carry one; vendors name these very differently.
function channelOf(m) {
  const s = `${m.bank || ''} ${m.slot || ''}`
  const x = /channel\s*-?\s*([A-H]|[0-7])\b/i.exec(s) || /\bDIMM[_ ]?([A-D])\d\b/i.exec(s)
  return x ? x[1].toUpperCase() : null
}

function ramFacts(scan) {
  const all = modules(scan)
  const used = all.filter(m => m.mb > 0)
  const type = (used.find(m => m.type) || {}).type || null
  const sticks = used.map(m => ({ part: m.part, speedMT: m.configuredMT || m.speedMT, ratedMT: m.speedMT }))
  const x = ramParts.xmpState(sticks, type)
  const chans = used.map(channelOf)
  return {
    totalGB: used.length ? Math.round(used.reduce((n, m) => n + m.mb, 0) / 1024) : null,
    type, sticks: used.length, slots: (scan.tables && scan.tables.memorySlots) || null,
    part: (used[0] && used[0].part) || null,
    xmp: x.state, xmpRatedMT: x.ratedMT, xmpConfiguredMT: x.configuredMT, confidence: x.confidence, jedecOnly: !!x.jedecOnly,
    channels: used.length && chans.every(Boolean) ? new Set(chans).size : null,
  }
}

function microcodeOf(scan) {
  const b = scan.cpu && scan.cpu.revision
  if (!Array.isArray(b) || b.length < 4) return null
  const at = b.length >= 8 && /intel/i.test(scan.cpu.vendor || '') ? 4 : 0
  const v = (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0
  return v || null
}

/** The discrete card, preferring the one nvidia-smi describes. */
function gpuFacts(scan) {
  const list = (scan.gpus || []).map(g => ({ name: g.name, ...classifyGpu(g.name, /VEN_10DE/.test(g.pnp || '') ? 'nvidia' : /VEN_1002/.test(g.pnp || '') ? 'amd' : /VEN_8086/.test(g.pnp || '') ? 'intel' : undefined) }))
  const main = list.find(g => g.discrete === true && g.vendor === 'nvidia') || list.find(g => g.discrete === true) || null
  const smi = scan.smi || null
  let rebar = null, link = null
  if (main && main.vendor === 'nvidia' && smi) {
    if (smi.bar1MiB != null && smi.fbMiB) rebar = smi.bar1MiB >= smi.fbMiB * 0.9
    const p = String(smi.link || '').split(',').map(s => s.trim())
    const n = i => (/^\d+$/.test(p[i] || '') ? Number(p[i]) : null)
    if (p.length >= 6) link = { genMax: n(1), genCard: n(2), genHost: n(3), width: n(4), widthMax: n(5) }
  }
  const hybrid = !!main && list.some(g => g !== main && g.discrete === false)
  return { main, rebar, link, hybrid, names: list.map(g => g.name) }
}

/** What advisor.js needs, built from one scan. */
function capsOf(scan, id) {
  const c = scan.cpu ? classifyCpu(scan.cpu.name, scan.cpu.vendor) : null
  const g = gpuFacts(scan)
  const svc = scan.services || {}
  const has = n => svc[n] != null && !/disabled/i.test(svc[n])
  const antiCheat = [has('vgc') && 'Vanguard', (has('EasyAntiCheat') || has('EasyAntiCheat_EOS')) && 'Easy Anti-Cheat', has('BEService') && 'BattlEye', has('FACEIT') && 'FACEIT'].filter(Boolean)
  return {
    cpu: c ? { ...c, name: scan.cpu.name, microcode: microcodeOf(scan) } : null,
    gpu: g.main ? { name: g.main.name, discrete: true, arch: g.main.arch } : null,
    rebar: g.rebar,
    hybridGraphics: g.hybrid,
    form: id.system.form,
    bios: { date: id.firmware.date.value },
    os: { win11: scan.build != null ? scan.build >= 22000 : null },
    sec: { secureBoot: id.firmware.secureBoot, hypervisorPresent: scan.hypervisorPresent ?? null,
      wsl: has('WslService') || has('LxssManager'), hyperV: has('vmms'), docker: has('com.docker.service'), vmp: false },
    host: { antiCheat },
  }
}

// processor threads switched off: only for processors known to have them (every Ryzen 5/7/9; Intel Core i5 and up, 10th to 14th gen)
const HAS_SMT = [/\bryzen\s+[579]\b/i, /\bi[579]-1[0-4]\d{2,3}/i]
function smtOff(scan) {
  const c = scan.cpu
  if (!c || !c.threads || !c.cores) return null
  const t = scan.tables && scan.tables.cpu
  if (!HAS_SMT.some(r => r.test(c.name)) && !(t && t.threads && t.cores && t.threads > t.cores)) return null
  const cores = c.coresEnabled || c.cores
  return c.threads <= cores
}

function coresOff(scan) {
  const t = scan.tables && scan.tables.cpu, c = scan.cpu
  const total = t && t.cores, on = (c && Number(c.coresEnabled)) || (t && t.coresEnabled)
  if (!total || !on) return null
  return { off: total - on > 0 ? total - on : 0, total, on }
}

const perfRows = scan => (scan.perf || []).filter(r => Array.isArray(r) && r[0] > 0)

function ageDays(date, now) { return advisor.biosAgeDays(date, now) }

/**
 * @param {object} a  { scan, id (identity.identify), settings (vendor settings or null), writable, now }
 * @returns {{ rows, presets, facts, caps, ram }}
 */
function build({ scan, id, settings = null, writable = false, now = Date.now() }) {
  const caps = capsOf(scan, id)
  const ram = ramFacts(scan)
  const gpu = gpuFacts(scan)
  const form = id.system.form
  const desktop = form === 'desktop'
  const brand = id.system.oem ? null : id.board.brand
  const info = {
    board: [id.board.vendor.value, id.board.product.value].filter(Boolean).join(' '), brand, oem: id.system.oem,
    biosDate: id.firmware.date.value, uefi: id.firmware.uefi, form,
    virtFw: typeof scan.virtFw === 'boolean' ? scan.virtFw : null, tpm: scan.tpm || null,
  }
  const adv = advisor.advise({ caps, ram, info, settings, writable, now })
  const sug = Object.fromEntries(adv.suggestions.map(s => [s.id, s]))
  const rows = []
  const add = (idv, group, state, source, vars = {}, extra = {}) => { rows.push({ id: idv, group, state, source, vars, variant: null, changes: [], visit: false, ...extra }) }
  // a row the advisor already decided keeps its status, reason and ready-made changes
  const fromAdvisor = (rowId, sugId, group, source, vars) => {
    const s = sug[sugId]
    if (!s) return false
    const state = s.status === 'leave' ? 'check' : s.status
    add(rowId, group, state, source, { ...vars, ...s.vars }, { variant: s.reason || (s.status === 'leave' ? 'leave' : null), changes: s.changes || [], visit: state === 'do' || state === 'check', presets: s.presets })
    return true
  }

  // ── memory ──
  if (ram.sticks) {
    const vars = { cur: ram.xmpConfiguredMT, rated: ram.xmpRatedMT, type: ram.type }
    if (!fromAdvisor('memory-profile', 'memory-profile', 'memory', 'part', vars)) {
      add('memory-profile', 'memory', 'unknown', 'smbios', vars, { variant: ram.jedecOnly ? 'jedec' : null })
    }
    if (ram.channels != null && (ram.slots || ram.sticks) > 1 && form !== 'vm') {
      add('channels', 'memory', ram.channels >= 2 ? 'good' : 'check', 'smbios', { n: ram.sticks, channels: ram.channels }, { variant: ram.sticks < 2 ? 'one-stick' : null })
    }
    if (sug['mcr-am5']) add('mcr', 'memory', 'info', 'vendor', {}, { visit: false })
  }

  // ── performance ──
  if (gpu.main && REBAR_ARCH.includes(gpu.main.arch)) {
    if (!fromAdvisor('rebar', 'rebar', 'performance', 'nvidia', { gpu: gpu.main.name })) add('rebar', 'performance', 'unknown', 'none', { gpu: gpu.main.name })
  }

  const perf = perfRows(scan)
  if (!fromAdvisor('boost', 'boost', 'performance', 'vendor', {})) {
    if (!perf.length) add('boost', 'performance', 'unknown', 'event')
    else {
      const top = Math.max(...perf.map(r => r[0]))
      if (top > LIMITS.ceilingPct) add('boost', 'performance', 'good', 'event')
      else add('boost', 'performance', 'check', 'event', {}, { variant: 'ceiling', visit: true })
    }
  }

  const smt = smtOff(scan)
  if (!fromAdvisor('smt', 'smt', 'performance', 'vendor', {}) && smt != null) {
    add('smt', 'performance', smt ? 'do' : 'good', 'windows', { cores: scan.cpu.cores, threads: scan.cpu.threads }, { visit: smt, presets: smt ? [] : undefined })
  }

  const cores = coresOff(scan)
  if (cores) add('cores', 'performance', cores.off ? 'do' : 'good', 'smbios', cores, { visit: cores.off > 0, presets: cores.off ? ['best', 'gaming'] : undefined })

  const zen = caps.cpu && caps.cpu.vendor === 'amd' && ['zen3', 'zen4', 'zen5'].includes(caps.cpu.family)
  if (zen && desktop) {
    const impl = perf.map(r => r[1]).filter(n => n > 0)
    if (!impl.length) add('cppc', 'performance', 'unknown', 'event')
    else {
      const ok = impl.every(n => n === LIMITS.cppcImpl)
      add('cppc', 'performance', ok ? 'good' : 'check', 'event', {}, { visit: !ok })
    }
  }

  if (desktop && gpu.link && gpu.link.width) {
    const l = gpu.link
    const want = Math.min(l.genCard || 0, l.genHost || 0)
    const narrow = l.width <= LIMITS.narrowLanes
    const slow = !!(want && l.genMax && l.genMax < want)
    add('gpu-slot', 'performance', narrow || slow ? 'check' : 'good', 'nvidia', { lanes: l.width, gen: l.genMax, want, gpu: gpu.main.name }, { variant: narrow ? 'narrow' : slow ? 'slow' : null, visit: slow })
  }
  fromAdvisor('gpu-mode', 'gpu-mode', 'performance', 'vendor', {})
  fromAdvisor('cstates', 'cstates', 'performance', 'vendor', {})
  fromAdvisor('aspm', 'aspm', 'performance', 'vendor', {})
  fromAdvisor('fan-always-on', 'fan-always-on', 'performance', 'vendor', {})

  // ── security and features ──
  const sb = id.firmware.secureBoot
  if (sb == null) add('secureboot', 'security', 'unknown', 'none')
  else if (sb) add('secureboot', 'security', 'good', 'windows')
  else add('secureboot', 'security', sug.secureboot ? 'check' : 'info', 'windows', { names: caps.host.antiCheat.join(', ') }, { variant: sug.secureboot ? 'anticheat' : 'off', visit: !!sug.secureboot })

  const acpi = scan.acpi || []
  const tpm = scan.tpm
  if (tpm) add('tpm', 'security', tpm.present && tpm.ready ? 'good' : sug['tpm-anticheat'] ? 'check' : 'info', 'windows', {}, { variant: !tpm.present ? 'none' : tpm.ready ? 'ready' : 'notready', visit: !!sug['tpm-anticheat'] })
  else if (acpi.includes('TPM2')) add('tpm', 'security', 'good', 'acpi', {}, { variant: 'present' })
  else add('tpm', 'security', 'unknown', 'none')

  if (sb === true && scan.sbCert && scan.sbCert.status) {
    const s = String(scan.sbCert.status)
    add('sbcert', 'security', scan.sbCert.error ? 'check' : s === 'Updated' ? 'good' : s === 'InProgress' ? 'info' : 'check', 'windows', {}, { variant: scan.sbCert.error ? 'error' : s.toLowerCase() })
  }

  if (sug['virt-needed']) fromAdvisor('virt', 'virt-needed', 'security', 'windows', {})
  else if (typeof scan.virtFw === 'boolean' || scan.hypervisorPresent === true) {
    // Windows reports the firmware switch as off while its own hypervisor runs, so a running hypervisor proves it is on
    const on = scan.hypervisorPresent === true || scan.virtFw === true
    add('virt', 'security', on ? 'good' : 'info', 'windows', {}, { variant: on ? 'on' : 'off', visit: false })
  } else add('virt', 'security', 'unknown', 'none')

  if (acpi.length) {
    const on = acpi.includes('IVRS') || acpi.includes('DMAR')
    add('iommu', 'security', 'info', 'acpi', {}, { variant: on ? 'on' : 'off' })
  }

  // ── start and firmware ──
  add('bootmode', 'start', id.firmware.uefi === true ? 'good' : id.firmware.uefi === false ? 'check' : 'unknown', 'windows', {}, { variant: id.firmware.uefi === false ? 'legacy' : null })

  const post = Number(scan.postMs)
  if (post > 0 && post < LIMITS.postTrustMaxMs) {
    const slow = post > LIMITS.postSlowMs
    const am5 = caps.cpu && caps.cpu.vendor === 'amd' && ['zen4', 'zen5'].includes(caps.cpu.family) && caps.cpu.mobile === false
    add('posttime', 'start', slow ? 'check' : 'info', 'windows', { s: Math.round(post / 100) / 10 }, { variant: slow ? (am5 ? 'training' : 'slow') : null, visit: slow && !!am5 })
  } else add('posttime', 'start', 'unknown', 'none')

  const date = id.firmware.date.value
  const age = ageDays(date, now)
  if (sug.biosage) fromAdvisor('biosage', 'biosage', 'start', 'smbios', {})
  else if (caps.cpu && caps.cpu.family === 'zen4' && caps.cpu.mobile === false && date && date < LIMITS.earlyAm5) add('biosage', 'start', 'check', 'smbios', { date }, { variant: 'early-am5' })
  else if (age != null) add('biosage', 'start', 'info', 'smbios', { date, years: Math.floor(age / 365) })
  else add('biosage', 'start', 'unknown', 'none')

  fromAdvisor('raptor', 'raptor', 'start', 'windows', {})

  const rank = { do: 0, check: 1, unknown: 3, info: 4, good: 2 }
  rows.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || rank[a.state] - rank[b.state])

  // presets: every row worth changing that belongs to the preset, plus the advisor's ready-made setting changes
  const presets = ['best', 'gaming', 'quiet'].map(pid => ({
    id: pid,
    items: rows.filter(r => r.visit && r.state === 'do' && (r.presets || (sug[r.id] && sug[r.id].presets) || []).includes(pid)).map(r => r.id),
  }))

  const facts = {
    board: info.board || null, boardVersion: id.board.version, system: id.system.oem ? [id.system.vendor.value, id.system.model.value].filter(Boolean).join(' ') : null,
    brand: id.board.brand || id.system.brand, oem: id.system.oem, form,
    biosVendor: id.firmware.vendor.value, biosVersion: id.firmware.version.value, biosDate: date, biosAgeDays: age,
    agesa: (scan.tables && scan.tables.agesa) || null, postMs: post > 0 && post < LIMITS.postTrustMaxMs ? post : null,
    cpu: scan.cpu ? scan.cpu.name : null, gpu: gpu.main ? gpu.main.name : null, ram: { totalGB: ram.totalGB, type: ram.type, mt: ram.xmpConfiguredMT, rated: ram.xmpRatedMT, sticks: ram.sticks, part: ram.part },
    fastStartup: scan.fastStartup === 1, battery: scan.battery === true, isVM: id.isVM, uefi: id.firmware.uefi,
  }
  return { rows, presets, facts, caps, ram, myths: adv.myths }
}

/** The board as the firmware tables describe it. A schematic: the tables say which slots exist and are used, not where they sit. */
function board(scan) {
  const t = scan.tables || {}
  const gpu = gpuFacts(scan).main
  const mem = modules(scan).map((m, i) => ({
    name: m.slot || `#${i + 1}`, channel: channelOf(m), mb: m.mb || 0, type: m.type, mt: m.configuredMT || m.speedMT || null, maker: m.maker, part: m.part,
  }))
  const slots = (t.slots || []).map(s => ({ name: s.name, bus: s.bus, wifi: s.wifi, gen: s.gen, lanes: s.lanes, used: s.usage === 'used' ? true : s.usage === 'free' ? false : null, holds: null }))
  // the graphics card is named in a slot only when exactly one long slot is in use, so there is nothing to guess
  const long = slots.filter(s => s.bus === 'pcie' && s.used && s.lanes >= 8)
  if (gpu && long.length === 1) long[0].holds = gpu.name
  return {
    cpu: scan.cpu ? { name: scan.cpu.name, socket: (t.cpu && t.cpu.socket) || null, cores: scan.cpu.cores, threads: scan.cpu.threads } : null,
    memory: mem, maxMemoryGB: t.maxMemoryGB || null,
    pcie: slots.filter(s => s.bus === 'pcie'), m2: slots.filter(s => s.bus === 'm2'),
  }
}

module.exports = { build, board, ramFacts,gpuFacts, capsOf, modules, channelOf, smtOff, coresOff, microcodeOf, LIMITS, GROUPS }
