'use strict'
// Boot scan, pure part: what each row says, how far along the scan is, what kind of rig this is, and the one true line
// the screen ends on. No DOM, no IPC — unit-tested (test/boot-pure.test.js). `t(key, vars)` is the `boot` LANG group.
;(function (root) {
  // Order = the order rows appear. w = share of the progress bar (storage/OS info are the slow reads), core = needed before "Continue now".
  const STEPS = [
    { id: 'cpu', w: 1, core: true }, { id: 'ram', w: 1, core: true }, { id: 'gpu', w: 1, core: true },
    { id: 'vram', w: 0.5 }, { id: 'storage', w: 1.6 }, { id: 'display', w: 0.5 }, { id: 'board', w: 0.7 }, { id: 'os', w: 0.7 },
  ]
  const TOTAL_W = STEPS.reduce((a, s) => a + s.w, 0)

  /** 0..1: finished steps count fully, the step being read counts a third, so the bar moves the moment a step starts. */
  function progress(done, active) {
    const d = new Set(done || [])
    let sum = 0
    for (const s of STEPS) sum += d.has(s.id) ? s.w : (s.id === active ? s.w / 3 : 0)
    return Math.min(1, sum / TOTAL_W)
  }
  const coreDone = done => { const d = done instanceof Set ? done : new Set(done || []); return STEPS.filter(s => s.core).every(s => d.has(s.id)) }

  const ok = v => v != null && v !== '' && v !== 'Detecting…' && v !== 'Unknown' && v !== 0
  const gb = mb => (mb >= 1024 ? Math.round(mb / 1024) + ' GB' : mb + ' MB')

  /** The part of a name people say: "AMD Ryzen 7 9700X 8-Core Processor" is a "Ryzen 7 9700X". Never empties a name. */
  function tidyName(kind, name) {
    let s = String(name || '').replace(/\((r|tm|c)\)/gi, '').replace(/\s+/g, ' ').trim()
    const full = s
    if (kind === 'cpu') s = s.replace(/\s*@.*$/, '').replace(/\s+with .*Graphics$/i, '').replace(/\s+(\d+|[A-Za-z]+)-Core Processor.*$/i, '').replace(/\s+\d+-Cores?$/i, '').replace(/\s+(CPU|Processor)\b/gi, '').replace(/^(\d+(st|nd|rd|th) Gen )?(AMD|Intel)\s+/i, '')
    else if (kind === 'gpu') s = s.replace(/^NVIDIA\s+(GeForce\s+)?/i, '').replace(/^AMD\s+Radeon\s+(?=(RX|PRO)\b)/i, '').replace(/^AMD\s+/i, '')
    else if (kind === 'board') s = s.replace(/^ASUSTeK( COMPUTER INC\.)?/i, 'ASUS').replace(/^Micro-Star International( Co\.?,? Ltd\.?)?/i, 'MSI').replace(/^Gigabyte Technology( Co\.?,? Ltd\.?)?/i, 'Gigabyte')
    return s.replace(/\s+/g, ' ').trim() || full
  }

  /** What the instrument builds for a row, from the same facts the row shows. null = nothing to build. */
  function partSpec(id, i) {
    i = i || {}
    switch (id) {
      case 'cpu': return ok(i.cpu) ? { threads: i.cpuThreads || i.cpuCores || 0, cores: i.cpuPhysical || i.cpuCores || 0 } : null
      case 'ram': {
        if (!ok(i.ramGB)) return null
        const sticks = Array.isArray(i.sticks) && i.sticks.length ? i.sticks.slice() : [i.ramGB]
        return { sticks }
      }
      case 'gpu': return ok(i.gpu) ? { vram: i.vramMB >= 512 ? Math.round(i.vramMB / 1024) || 1 : 0 } : null
      case 'storage': return rowText('storage', i) ? { used: i.diskTotalGB ? Math.round(i.diskUsedGB / i.diskTotalGB * 1000) / 1000 : null } : null
      case 'display': return ok(i.displayRes) ? { hz: i.displayRefresh || 0 } : null
      case 'board': return ok(i.board) ? {} : null
      case 'os': return ok(i.osCaption || i.os) || typeof i.isAdmin === 'boolean' ? { admin: typeof i.isAdmin === 'boolean' ? i.isAdmin : null } : null
      default: return null
    }
  }

  // Read correctly since spec version 2 (lib/sysinfo/fingerprint.js): a remembered value from before it may differ without the PC changing.
  const CORRECTED = ['ram', 'vram', 'storage', 'display']
  /** Whether a live read really differs from what was remembered. */
  function isChange(id, cached, before, after) {
    if (!before || !after || before === after || id === 'os') return false
    return !(((cached && cached.specV) || 1) < 2 && CORRECTED.includes(id))
  }

  /**
   * Lets parts in one at a time: the reads answer almost together, and the eye needs them apart. push(order, fn) queues,
   * tick(now) runs the lowest queued order when `gap` ms have passed since the last one.
   */
  function pacer(gap, start = 0) {
    let queue = [], next = start
    return {
      push(order, fn) { queue.push({ order, fn }) },
      tick(now) {
        if (!queue.length || now < next) return false
        queue.sort((a, b) => a.order - b.order)
        next = now + gap
        queue.shift().fn()
        return true
      },
      flush() { queue.sort((a, b) => a.order - b.order); queue.splice(0).forEach(q => q.fn()) },
      get idle() { return !queue.length },
      set gap(v) { gap = v },
    }
  }

  const WARM_MIN_MS = 1100, ADMIN_CAP_MS = 6000, CAP_MS = 35000
  /** May the app open? s: { skipped, forced, elapsed, warm, settled: Set, verified: Set, adminKnown, answered, idle } */
  function canOpen(s) {
    if (s.skipped || s.forced || s.elapsed >= CAP_MS) return true
    if (!s.idle) return false
    if (s.warm) return s.elapsed >= WARM_MIN_MS && (s.answered || (['cpu', 'ram', 'gpu'].every(i => s.verified.has(i) || s.settled.has('!' + i)) && (s.adminKnown || s.elapsed >= ADMIN_CAP_MS)))
    return s.answered || STEPS.every(x => s.settled.has(x.id))
  }

  /** {main, sub} for a row from a sysInfo-shaped object, or null when that read is missing (shown as "unavailable", never faked). */
  function rowText(id, i, t) {
    i = i || {}; t = t || ((k) => k)
    const join = (...a) => a.filter(Boolean).join(' · ')
    switch (id) {
      case 'cpu': {
        const th = i.cpuThreads || i.cpuCores
        return ok(i.cpu) ? { main: tidyName('cpu', i.cpu), sub: join(th ? t('threads', { n: th }) : '', i.cpuSpeed ? (i.cpuSpeed / 1000).toFixed(1) + ' GHz' : '') } : null
      }
      case 'ram': return ok(i.ramGB) ? { main: i.ramGB + ' GB', sub: join(i.ramSpec || i.ramType, !i.ramSpec && i.ramSpeed ? i.ramSpeed + ' MHz' : '') } : null
      case 'gpu': return ok(i.gpu) ? { main: tidyName('gpu', i.gpu), sub: i.gpuDriver ? t('driver', { v: i.gpuDriver }) : '' } : null
      case 'vram': return i.vramMB >= 512 ? { main: gb(i.vramMB) + ' VRAM', sub: '' } : null
      case 'storage': {
        const known = (ok(i.diskType) && i.diskType !== 'SSD/HDD') || ok(i.diskModel)
        return known ? { main: i.diskModel || i.diskType, sub: join(i.diskModel ? i.diskType : '', i.diskTotalGB ? i.diskUsedGB + '/' + i.diskTotalGB + ' GB' : '') } : null
      }
      case 'display': return ok(i.displayRes) ? { main: i.displayRes.replace('x', ' × '), sub: i.displayRefresh ? i.displayRefresh + ' Hz' : '' } : null
      case 'board': return ok(i.board) ? { main: tidyName('board', i.board), sub: i.biosVersion ? 'BIOS ' + i.biosVersion : '' } : null
      case 'os': return ok(i.osCaption || i.os) ? { main: i.osCaption || i.os, sub: join(i.osBuild ? t('build', { n: i.osBuild }) : '', i.isAdmin === true ? t('admin') : i.isAdmin === false ? t('standard') : '') } : null
      default: return null
    }
  }

  /** Honest class of the machine from what was read; null when too little is known to say anything. */
  function rigClass(i) {
    i = i || {}
    if (!ok(i.cpu) && !ok(i.gpu)) return null
    const threads = i.cpuThreads || i.cpuCores || 0
    const tier = threads >= 16 && i.ramGB >= 32 && i.vramMB >= 8192 ? 'high' : threads >= 8 && i.ramGB >= 16 ? 'mid' : 'entry'
    return { tier, form: i.isLaptop ? 'laptop' : 'desktop' }
  }

  const ARROW = ' → '
  /** One human line per real change ("RAM 16 → 32 GB"). */
  function formatChange(c) {
    const unit = { ramGB: ' GB', ramSpeed: ' MHz' }[c.key] || ''
    if (c.key === 'vramMB') return `${c.label} ${gb(+c.before)}${ARROW}${gb(+c.after)}`
    return `${c.label} ${c.before}${ARROW}${c.after}${unit}`
  }

  const DAY = 86400000
  /** The closing promise: only facts we hold. Returns [{key, vars}] — empty means "say nothing" (the card then shows its first-launch line). */
  function promiseParts({ changes, applied, lastRunAt, now } = {}) {
    const out = []
    if (changes && changes.length) out.push({ key: 'pChanged', vars: { list: changes.slice(0, 2).map(formatChange).join(', ') + (changes.length > 2 ? ' +' + (changes.length - 2) : '') } })
    if (applied > 0) out.push({ key: 'pApplied', vars: { n: applied } })
    if (lastRunAt && now >= lastRunAt) {
      const d = Math.floor((now - lastRunAt) / DAY)
      out.push({ key: d === 0 ? 'pOptToday' : 'pOptDays', vars: { n: d } })
    }
    return out
  }

  /** The 8 spoke ends of the rig mark in its 40x40 box: lengths come from the signature's hex digits. Same PC, same mark. */
  function glyphPoints(sig) {
    const hex = String(sig || '').replace(/^JT-/, '').replace(/[^0-9A-F]/gi, '').padEnd(8, '0').slice(0, 8)
    return [...hex].map((ch, k) => {
      const a = (k * 45 - 90) * Math.PI / 180, r = 8 + parseInt(ch, 16) * 0.75
      return [20 + Math.cos(a) * r, 20 + Math.sin(a) * r].map(v => Math.round(v * 10) / 10)
    })
  }
  /** The mark as SVG paths: spokes joined by a ring. */
  function glyph(sig) {
    const pts = glyphPoints(sig)
    return { ring: 'M' + pts.map(p => p.join(' ')).join('L') + 'Z', spokes: pts.map(p => 'M20 20L' + p.join(' ')).join('') }
  }

  const api = { STEPS, progress, coreDone, rowText, rigClass, formatChange, promiseParts, glyph, glyphPoints, tidyName, partSpec, isChange, pacer, canOpen }
  root.JylliBootPure = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
