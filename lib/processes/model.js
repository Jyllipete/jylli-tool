'use strict'
// Processes tab: pure rules over a probe snapshot (program grouping, filter, sort, the "busy right now" rail). UMD: the page loads it too.
// Programs are named from the two lists that already exist (lib/apps/known.js, lib/home/processes.js); anything else keeps its process name.
;(function (root) {
  const node = typeof module !== 'undefined' && module.exports
  const apps = node ? require('../apps/known') : root.JylliAppsKnown
  const home = node ? require('../home/processes') : root.JylliHomeProcesses
  const protect = node ? require('./protect') : root.JylliProcProtect

  // A program is on the rail when it uses at least `cpu` percent of the whole CPU; programs Jylli froze are always listed and do not count to `max`.
  const HOG = { cpu: 3, max: 6 }
  const SORTS = ['name', 'cpu', 'ram']

  function identify(name) {
    const stem = protect.stem(name)
    const appId = apps.appOfStem(stem)
    return { stem, appId, homeId: home.describe(stem), key: appId ? 'app:' + appId : stem }
  }

  const target = p => ({ pid: p.pid, name: p.name, st: p.st })
  /** One row per process, in the same shape as a program row so one table can show both. `procs` carry prot / frozen from the service. */
  function rowOf(p) {
    const id = identify(p.name)
    return {
      id: 'p:' + p.pid, key: id.key, name: p.name, appId: id.appId, homeId: id.homeId, pid: p.pid, count: 1, cpu: p.cpu, ram: p.ws, priv: p.priv,
      prot: p.prot || null, frozen: p.frozen || null, savedAt: p.frozenAt || null,
      targets: p.prot ? [] : [target(p)], frozenTargets: p.frozen === 'jylli' ? [target(p)] : [], members: [p],
    }
  }

  /** Instances of one program (and the helpers of a known app) added up. */
  function group(procs) {
    const by = new Map()
    for (const p of procs || []) {
      const r = rowOf(p)
      const g = by.get(r.key)
      if (!g) { by.set(r.key, { ...r, id: 'g:' + r.key, biggest: p.ws }); continue }
      g.count++; g.members.push(p)
      g.cpu = g.cpu == null && p.cpu == null ? null : (g.cpu || 0) + (p.cpu || 0)
      g.ram += p.ws; g.priv += p.priv
      if (p.ws > g.biggest) { g.biggest = p.ws; g.name = p.name; g.pid = p.pid }
      g.targets.push(...r.targets); g.frozenTargets.push(...r.frozenTargets)
    }
    return [...by.values()].map(g => {
      const list = g.members
      g.cpu = g.cpu == null ? null : Math.round(Math.min(100, g.cpu) * 10) / 10
      g.ram = Math.round(g.ram * 10) / 10; g.priv = Math.round(g.priv * 10) / 10
      g.prot = list.every(p => p.prot) ? list[0].prot : null
      g.frozen = list.some(p => p.frozen === 'jylli') ? 'jylli' : list.every(p => p.frozen === 'other') ? 'other' : null
      const at = list.map(p => p.frozenAt).filter(Boolean)
      g.savedAt = at.length ? Math.min(...at) : null
      delete g.biggest
      return g
    })
  }

  const rows = (procs, view) => (view === 'all' ? (procs || []).map(rowOf) : group(procs))

  /** key: name | cpu | ram; dir: 1 ascending, -1 descending. Ties (and unread CPU values) fall back to memory, then name. */
  function sort(list, key, dir, labelOf) {
    const label = labelOf || (r => r.name)
    const byName = (a, b) => String(label(a)).localeCompare(String(label(b)), undefined, { sensitivity: 'base' }) || (a.pid - b.pid)
    return [...(list || [])].sort((a, b) => {
      if (key === 'name') return byName(a, b) * dir
      const va = key === 'cpu' ? (a.cpu == null ? -1 : a.cpu) : a.ram, vb = key === 'cpu' ? (b.cpu == null ? -1 : b.cpu) : b.ram
      return (va - vb) * dir || (b.ram - a.ram) || byName(a, b)
    })
  }

  /** Every word must appear in the process name, the program label or a pid. */
  function filter(list, q, labelOf) {
    const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return list || []
    const label = labelOf || (r => r.name)
    return (list || []).filter(r => {
      const hay = [r.name, label(r), ...r.members.map(p => p.name + ' ' + p.pid)].join(' ').toLowerCase()
      return words.every(w => hay.includes(w))
    })
  }

  /** The rail: everything Jylli froze (so Resume is always reachable), then the busiest programs it may freeze. */
  function hogs(groups) {
    const frozen = (groups || []).filter(g => g.frozen === 'jylli').sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0))
    const busy = (groups || []).filter(g => g.frozen == null && !g.prot && g.targets.length && g.cpu != null && g.cpu >= HOG.cpu)
      .sort((a, b) => b.cpu - a.cpu || b.ram - a.ram).slice(0, HOG.max)
    return [...frozen, ...busy]
  }

  /** The shape the older callers of get-processes use (Pulse Cockpit, CPU & Memory lab): top `limit` by memory plus the busiest by CPU. */
  function legacy(procs, limit = 80) {
    const all = procs || []
    const top = new Map()
    for (const p of [...all].sort((a, b) => b.ws - a.ws).slice(0, limit)) top.set(p.pid, p)
    for (const p of [...all].sort((a, b) => (b.cpu || 0) - (a.cpu || 0)).slice(0, 20)) if (p.cpu > 0) top.set(p.pid, p)
    return [...top.values()].sort((a, b) => b.ws - a.ws).map(p => ({ Name: p.name, Id: p.pid, CPU: p.cpu == null ? 0 : p.cpu, RAM: p.ws, Path: '', St: p.st }))
  }

  const api = { HOG, SORTS, identify, rowOf, group, rows, sort, filter, hogs, legacy }
  root.JylliProcModel = api
  if (node) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
