'use strict'
// profile -> findings. Pure. Every rule reads only detected fields; an unknown (null/undefined) field never produces a finding.
const display = require('./display')
const gameFit = require('../gameconfig/fit')
const { deriveCaps } = require('../capabilities')
const { evaluate } = require('../tweak-applicability')
const { CATALOG, IMPACT_RANK, POWER_DESKTOP_TWEAK, evidenceOf } = require('./catalog')

const GB = 1024 ** 3
const MB = 1024 ** 2
const VENDOR_LINK = { nvidia: 'https://www.nvidia.com/Download/index.aspx', amd: 'https://www.amd.com/en/support/download/drivers.html', intel: 'https://www.intel.com/content/www/us/en/download-center/home.html' }
const CHIPSET_LINK = 'https://www.amd.com/en/support/download/drivers.html'

/** Does this CPU lack hardware support that makes Memory Integrity cheap (mode-based execution control)? Intel before 7th gen, Ryzen 1000/2000. */
function hvciCostly(cpuName) {
  const n = String(cpuName || '')
  const i = /i[3579]-(\d{4,5})/i.exec(n)
  if (i) { const v = i[1]; const gen = v.length === 5 ? +v.slice(0, 2) : +v.slice(0, 1); return gen <= 6 }
  const r = /ryzen\s+\d\s+(\d)\d{3}/i.exec(n)
  if (r) return +r[1] <= 2
  return false
}

function junkBytes(st) { return (st.tempBytes || 0) + (st.wuRebootPending ? 0 : (st.wuBytes || 0)) }

/**
 * ctx: { useCase, answers, premium, applied: Set<tweakId>, intensity: 'safe'|'max' }. Returns Finding[] sorted by impact (desc), then kind, then id.
 * Safe output is the same whatever the intensity code below does: Maximum rows are only ever added when ctx.intensity === 'max'.
 */
function findings(profile, ctx = {}) {
  const p = profile || {}
  const useCase = ctx.useCase || 'mix'
  const answers = ctx.answers || {}
  const applied = ctx.applied || new Set()
  const out = []
  const caps = deriveCaps(p)
  const laptop = caps.form === 'laptop'
  const desktop = caps.form === 'desktop'

  function add(id, extra = {}) {
    const c = CATALOG[id]
    let steps = extra.steps || c.steps
    // A tweak the applicability engine hides on this PC (laptop-only, vendor-only, X3D parking ...) is not offered, whatever the rule above decided.
    if (c.kind === 'fix' && steps.length) {
      const ok = steps.filter(st => st.type !== 'tweak' || evaluate(st.id, caps).show)
      if (!ok.length) return
      steps = ok
    }
    out.push({
      id, module: c.module, kind: c.kind, impact: extra.impact || c.impact, confidence: extra.confidence || 'measured',
      evidence: extra.confidence === 'likely' && evidenceOf(id) === 'measured' ? 'known' : evidenceOf(id),
      steps, titleKey: extra.titleKey || `fT_${id}`, whyKey: extra.whyKey || `fW_${id}`, vars: extra.vars || {},
      before: extra.before || null, expectedAfter: extra.expectedAfter || null, detail: extra.detail || null,
      reboot: !!c.reboot, premium: !!c.premium, intensity: c.intensity || 'safe', risk: c.risk || 0, undoable: c.undoable !== false, optIn: c.optIn || null,
      interactive: c.interactive || null, riskOf: c.riskOf || null, link: extra.link || null, estMs: c.estMs || 0,
      defaultOn: c.kind === 'fix' && (extra.defaultOn != null ? extra.defaultOn : c.defaultOn.includes(useCase)),
    })
  }
  const done = ids => ids.every(i => applied.has(i))

  // ── display ──
  if (Array.isArray(p.displays) && p.displays.length && !p.remoteSession && !(laptop && p.power && p.power.onAC === false)) {
    const targets = p.displays.map(d => ({ d, m: display.pickMode(d) })).filter(x => x.m)
    if (targets.length) {
      const first = targets[0]
      add('display-refresh', {
        vars: { monitor: first.d.monitor, cur: first.d.cur.hz, max: first.m.hz, count: targets.length },
        before: { v: first.d.cur.hz, unit: 'Hz' }, expectedAfter: { v: first.m.hz, unit: 'Hz' },
        detail: { targets: targets.map(x => ({ device: x.d.device, monitor: x.d.monitor, w: x.m.w, h: x.m.h, hz: x.m.hz, from: x.d.cur.hz })) },
        // A laptop panel may be held at 60 Hz on purpose (battery, dynamic refresh): offered, never default.
        defaultOn: laptop ? false : undefined,
      })
    }
    if (p.displays.length === 1) {
      const d = p.displays[0]
      if (d.edidMaxHz && d.edidMaxHz - d.maxHzAtCur >= 20 && !display.pickMode(d)) add('display-link-limited', { vars: { cur: d.maxHzAtCur, max: d.edidMaxHz, monitor: d.monitor }, before: { v: d.maxHzAtCur, unit: 'Hz' }, expectedAfter: { v: d.edidMaxHz, unit: 'Hz' } })
    }
  }

  // Every screen hangs off the processor's graphics while a graphics card is in the machine: the card renders and then copies, or idles.
  if (desktop && Array.isArray(p.displays) && p.displays.length && !p.remoteSession) {
    const card = (p.gpus || []).find(x => x.discrete)
    const builtIn = new Set((p.gpus || []).filter(x => !x.discrete).map(x => x.name))
    if (card && p.displays.every(d => d.adapter && builtIn.has(d.adapter))) add('display-wrong-gpu', { vars: { gpu: card.name } })
  }

  // ── memory ──
  const ram = p.ram
  if (ram && !laptop) {
    if (ram.xmp === 'off') add('ram-xmp-off', { confidence: ram.xmpConfidence || 'likely', vars: { cur: ram.xmpConfiguredMT, rated: ram.xmpRatedMT, type: ram.type }, before: { v: ram.xmpConfiguredMT, unit: 'MT/s' }, expectedAfter: { v: ram.xmpRatedMT, unit: 'MT/s' } })
    else if (ram.xmpJedecOnly && desktop) add('ram-xmp-off', { confidence: 'likely', impact: 'medium', whyKey: 'fW_ram-xmp-jedec', vars: { cur: ram.xmpConfiguredMT, type: ram.type } })
    if (desktop && ram.dimms === 1 && ram.slotsTotal >= 2 && !/^LP/.test(ram.type || '')) add('ram-single-channel', { vars: { type: ram.type } })
  }

  // ── power ──
  const pw = p.power
  const x3d = p.cpu && p.cpu.x3d
  if (pw && pw.kind) {
    if (pw.kind === 'saver') add('power-saver', { before: { v: pw.name, unit: '' }, expectedAfter: { v: 'Balanced', unit: '' } })
    else if (laptop && pw.onAC === true && p.os && p.os.win11 && (pw.overlayKind === 'efficiency' || pw.overlayKind === 'balanced') && !done(['laptop-power-mode'])) add('power-laptop-ac')
    else if (desktop && x3d !== 'dual' && pw.kind === 'balanced' && p.cpu && POWER_DESKTOP_TWEAK[p.cpu.vendor]) {
      const id = POWER_DESKTOP_TWEAK[p.cpu.vendor]
      if (!done([id])) add('power-desktop', { steps: [{ type: 'tweak', id }], vars: { vendor: { intel: 'Intel', amd: 'AMD' }[p.cpu.vendor] || p.cpu.vendor } })
    }
    if (desktop && x3d === 'dual' && pw.kind !== 'balanced' && !done(['x3d-balanced'])) add('x3d-setup', { vars: { cpu: p.cpu.name } })
  }
  if (desktop && x3d === 'dual' && caps.tools.amd3dSvc !== true) add('x3d-driver', { vars: { cpu: p.cpu.name }, link: CHIPSET_LINK })

  // ── gpu / game settings ──
  const g = p.gaming
  if (g && g.gameMode === false) add('game-mode')
  if (g && g.bgCapture === true) add('bg-capture')
  const capable = (p.gpus || []).filter(x => x.hagsCapable)
  if (capable.length && p.os && p.os.build >= 19041 && p.hags === 1) add('hags', { vars: { gpu: capable[0].name } })
  if (p.os && p.os.build >= 19041 && p.dxGlobal != null && !(/VRROptimizeEnable=1/.test(p.dxGlobal) && /SwapEffectUpgradeEnable=1/.test(p.dxGlobal))) add('vrr-borderless')
  for (const gpu of (p.gpus || [])) {
    if (gpu.discrete && gpu.driverAgeDays != null && gpu.driverAgeDays > 180) { add('gpu-driver-old', { vars: { gpu: gpu.name, days: gpu.driverAgeDays, version: gpu.driverVersion }, link: VENDOR_LINK[gpu.vendor] || null }); break }
  }
  if (p.security && p.security.hvci === 'on' && p.cpu && hvciCostly(p.cpu.name)) add('hvci-cost', { vars: { cpu: p.cpu.name } })

  // ── platform health: facts a tweak cannot fix, but that cost more than any tweak gains ──
  const cpu = caps.cpu
  if (cpu && cpu.raptorLakeDesktop && cpu.microcode != null && cpu.microcode < 0x12F) {
    add('cpu-microcode', { impact: cpu.microcode < 0x12B ? 'high' : 'medium', vars: { cpu: cpu.name, rev: '0x' + cpu.microcode.toString(16).toUpperCase(), need: '0x12F' } })
  }
  if (cpu && cpu.vendor === 'intel' && caps.os.win11 && caps.tools.intelDtt === false && (cpu.family === 'arrow-lake' || (cpu.gen === 14 && cpu.mobile === false && /i[79]-14/i.test(cpu.name)))) add('intel-apo', { vars: { cpu: cpu.name } })
  if (cpu && cpu.vendor === 'intel' && cpu.hybrid === true && caps.os.win10Eol === true) add('hybrid-win10', { vars: { cpu: cpu.name } })
  if (caps.gpu && caps.rebar === false && ['rtx30', 'rtx40', 'rtx50'].includes(caps.gpu.arch)) add('rebar-off', { vars: { gpu: caps.gpu.name } })
  if (caps.storage.libraries.some(l => l.kind === 'hdd') && (p.storageX.drives || []).some(d => (d.kind === 'ssd' || d.kind === 'nvme') && d.freeGB >= 100)) add('game-on-hdd')
  if (caps.os.win10Eol === true) add('win10-eol')
  if (caps.hybridGraphics === true && p.context && p.context.apps && p.context.apps.games > 0) add('gpu-per-app', { vars: { gpu: caps.gpu.name } })

  // ── input ──
  if (p.input && p.input.mouseAccel === true) add('mouse-accel')
  if (p.input && p.input.pointerSpeed != null && p.input.pointerSpeed !== 10 && !done(['mouse-pointer-1to1'])) add('pointer-1to1', { vars: { speed: p.input.pointerSpeed } })
  if (p.input && p.input.stickyHotkey === true) add('sticky-keys')
  if (desktop && !done(['usb-suspend'])) add('usb-suspend')
  if (useCase === 'stream' && !done(['power-throttling'])) add('power-throttling-stream')

  // ── windows / background ──
  const bg = p.background
  if (bg) {
    if (bg.diagTrackOn === true) add('telemetry')
    if (bg.telemetryTasksOn >= 1) add('telemetry-tasks', { vars: { count: bg.telemetryTasksOn } })
    if (bg.doPeerOn === true) add('delivery-opt')
    if (bg.nudgesOn === true) add('nudges')
    if (bg.bingSearchOn === true) add('search-web')
  }
  if (p.net && p.net.primary === 'ethernet' && p.net.eee === 'on') add('nic-eee', { vars: { adapter: p.net.name } })

  // ── startup ──
  const su = p.startup
  if (su && su.candidates.length) {
    const on = su.candidates.filter(i => i.defaultOn)
    add('startup-apps', {
      impact: on.length >= 5 ? 'high' : on.length >= 2 ? 'medium' : 'low', vars: { count: su.candidates.length, total: su.enabledCount },
      before: { v: su.enabledCount, unit: '' }, expectedAfter: { v: su.enabledCount - on.length, unit: '' },
      detail: { items: su.candidates.map(i => ({ name: i.name, category: i.category, defaultOn: !!i.defaultOn })) },
      defaultOn: on.length > 0,
    })
  }

  // ── storage ──
  const st = p.storage
  if (st) {
    if (st.pagefileDisabled === true) add('pagefile-off')
    if (st.ssd === true && st.trimOn === false) add('trim-off')
    if (st.pctFree != null && st.pctFree < 10) add('disk-low', { vars: { free: st.freeGB, pct: st.pctFree } })
    if (desktop && st.hiberBytes > 0 && answers.useHibernate !== true) add('hibernate', { vars: { gb: Math.round(st.hiberBytes / GB * 10) / 10 }, expectedAfter: { v: st.hiberBytes, unit: 'bytes' } })
    const junk = junkBytes(st)
    if (junk >= 500 * MB) add('junk', { titleKey: st.sizesPartial ? 'fT_junk_min' : null, impact: junk >= 2 * GB ? 'medium' : 'low', vars: { gb: Math.round(junk / GB * 10) / 10 }, expectedAfter: { v: junk, unit: 'bytes' } })
  }

  // ── security shield (information only; Auto-Optimize never changes these) ──
  const sec = p.security
  if (sec) {
    if (sec.firewallOn === false) add('shield-firewall')
    if (sec.defenderRtp === false && !(sec.thirdPartyAv || []).length) add('shield-defender')
    if (sec.uac === 'off') add('shield-uac')
    if (sec.windowsUpdate === 'disabled') add('shield-update')
  }

  // ── Maximum mode: tweaks with a trade-off, each offered only where the applicability rules say it helps. Unknown facts offer nothing. ──
  if (ctx.intensity === 'max') {
    const R = tw => evaluate(tw, caps)
    // mode 'rec': offered when recommended (on) or, with caution, off by default. mode 'known': offered when every fact is known, off unless defaultOn.
    const offer = (fid, tw, mode, extra = {}) => {
      if (applied.has(tw) || out.some(f => f.steps.some(st => st.id === tw))) return   // already offered by a Safe finding
      const r = R(tw)
      if (!r.show || r.unknown) return
      if (extra.needDesktop && !desktop) return
      if (mode === 'rec') {
        if (r.state === 'recommended') return add(fid, { defaultOn: true, vars: extra.vars })
        if (r.state === 'caution' && extra.caution) return add(fid, { defaultOn: false, vars: extra.vars })
        return
      }
      add(fid, { defaultOn: extra.defaultOn === true && r.state !== 'caution', vars: extra.vars })
    }
    const nic = caps.net && caps.net.vendor ? { adapter: p.net.name || '' } : {}
    offer('max-msi', 'msi-mode', 'rec')
    offer('max-mpo', 'disable-mpo', 'rec')
    offer('max-nic-irq', 'nic-interrupt-mod', 'rec', { vars: nic })
    offer('max-wifi', 'wifi-gaming-tune', 'rec', { caution: true, vars: nic })
    offer('max-fth', 'fth-reset', 'rec', { vars: { n: caps.host.fthCount || 0 } })
    offer('max-pcie', 'pcie-power', 'known', { defaultOn: true, needDesktop: true })
    offer('max-throttling', 'power-throttling', 'known', { defaultOn: true, needDesktop: true })
    offer('max-bg-apps', 'disable-background-apps', 'rec')
    offer('max-timer', 'global-timer-resolution', 'known', { needDesktop: true })
    offer('max-fso', 'disable-fso', 'known')
    offer('max-offloads', 'nic-offloads', 'known')
    offer('max-sysmain', 'sysmain', 'known')
    offer('max-memcomp', 'memory-compression', 'known')

    // NVIDIA desktop cards only, and only when the card allows more than it is set to now (lib/gpu-power-limit.js decides).
    const gp = p.gpuPower
    if (gp && gp.supported && !gp.active && gp.max > gp.current) add('gpu-power', { vars: { cur: gp.current, max: gp.max }, before: { v: gp.current, unit: 'W' }, expectedAfter: { v: gp.max, unit: 'W' }, detail: { watts: gp.max } })

    // Expert (tier 3). Each needs its own typed confirmation in the UI; here only whether it is worth offering at all.
    const cpu2 = caps.cpu
    const benefit = (desktop && caps.anyDiscrete === true) || (cpu2 && cpu2.hvciCostly === true)
    const clean = caps.host.domain === false && Array.isArray(caps.host.antiCheat) && caps.host.antiCheat.length === 0
    const noVirt = caps.sec.wsl === false && caps.sec.docker === false && caps.sec.hyperV === false && caps.sec.vmp === false
    let hypervisorOffered = false
    if (!applied.has('hypervisor-off') && benefit && clean && noVirt && caps.sec.hypervisorPresent === true && caps.os.win11 === true) { add('expert-hypervisor', { defaultOn: false }); hypervisorOffered = true }
    // Turning the hypervisor off already ends Memory Integrity, so offering both would be redundant.
    if (!hypervisorOffered && !applied.has('hvci-offload') && benefit && clean && caps.sec.hvciRunning === true && caps.os.win11 === true) add('expert-hvci', { defaultOn: false })
    if (!applied.has('spectre-meltdown') && cpu2 && cpu2.mitigationCost === 'high' && caps.host.domain === false) add('expert-spectre', { defaultOn: false, vars: { cpu: cpu2.name } })
  }

  // ── games: their own settings, fitted to this screen and card ──
  const screen = (p.displays || []).find(d => d.primary) || (p.displays || [])[0]
  if (screen) {
    const card = (p.gpus || []).find(x => x.discrete)
    const pc = { width: screen.cur.w, height: screen.cur.h, hz: (display.pickMode(screen) || screen.cur).hz, vramMB: caps.gpu && caps.gpu.vramGB ? caps.gpu.vramGB * 1024 : 0, integrated: !card && (p.gpus || []).length > 0 }
    const fps = p.gameFps || {}
    const games = (p.gameConfigs || []).filter(x => !x.running).map(x => ({ id: x.id, name: x.name, ...gameFit.fit(x.rows, pc, fps[x.id]) })).filter(x => x.items.length)
    if (games.length) add('game-settings', { vars: { count: games.length, names: games.map(x => x.name).join(', ') }, detail: { games } })
    // FiveM: the invisible fixes are part of the free run; lowering graphics follows the same headroom rule.
    if (p.context && p.context.apps && p.context.apps.fivem) add('fivem', { detail: { quality: gameFit.needsQuality(gameFit.basisOf(pc, fps.fivem)) } })
  } else if (p.context && p.context.apps && p.context.apps.fivem) add('fivem', { detail: { quality: false } })

  return out.sort((a, b) => ((a.evidence === 'tidy') - (b.evidence === 'tidy')) || (IMPACT_RANK[b.impact] - IMPACT_RANK[a.impact]) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id))
}

/** Groups for the diagnosis scene. */
function group(list) {
  return { weFix: list.filter(f => f.kind === 'fix'), needsYou: list.filter(f => f.kind === 'manual'), info: list.filter(f => f.kind === 'info') }
}

module.exports = { findings, group, hvciCostly, junkBytes }
