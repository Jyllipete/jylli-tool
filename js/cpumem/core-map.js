'use strict'
// The core map: one flat cell per physical core, grouped by die or core type. Each cell shows the load now, the clock and the last minute as a
// small area trace. Built once from the topology; a live frame only patches text and the trace, so nothing is re-created while you look at it.
;(function (root) {
  const api = { mount() { return null } }
  root.JylliCpuMemMap = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const W = 120, H = 34, POINTS = 60
  const NS = 'http://www.w3.org/2000/svg'

  /** Load history (newest last, up to POINTS) -> an SVG path for the area under it. Right aligned: the newest reading is at the right edge. */
  function areaPath(values) {
    if (!values.length) return ''
    const step = W / (POINTS - 1), from = POINTS - values.length
    let d = ''
    values.forEach((v, i) => { const x = (from + i) * step, y = H - 1 - Math.max(0, Math.min(100, v)) / 100 * (H - 2); d += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1) })
    return d + `L${W} ${H}L${(from * step).toFixed(1)} ${H}Z`
  }

  api.mount = function (host, { T, P }) {
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e }
    let cells = [], topo = null

    const groupName = g => (g.kind === 'p' ? T('grp_p') : g.kind === 'e' ? T(g.label === 'LP-E' ? 'grp_lpe' : 'grp_e') : g.kind === 'ccd' ? T('grp_ccd', { n: g.label.replace(/\D/g, '') }) : T('grp_all'))

    function setTopo(t) {
      topo = t
      cells = []
      host.textContent = ''
      if (!t || !t.ok) { host.appendChild(el('p', 'cm-muted', T('dieNone'))); return }
      for (const g of t.groups) {
        const sec = el('div', 'cm-grp'), head = el('div', 'cm-grp-h'), grid = el('div', 'cm-cores')
        head.appendChild(el('h4', null, groupName(g)))
        const meta = [g.l3MB ? T('l3', { mb: g.l3MB }) : null, g.vcache ? T('vcache') : null].filter(Boolean).join(' · ')
        if (meta) head.appendChild(el('span', null, meta))
        if (g.vcache) sec.dataset.vcache = '1'
        for (const ci of g.cores) {
          const core = t.cores[ci]
          const cell = el('div', 'cm-core'); cell.setAttribute('role', 'img')
          const top = el('div', 'cm-core-t'), name = el('span', 'cm-core-n', T('coreShort', { n: ci })), ghz = el('span', 'cm-core-g', '–')
          top.append(name, ghz)
          const svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path')
          svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true')
          svg.appendChild(path)
          const load = el('b', 'cm-core-l', '–')
          cell.append(top, svg, load)
          grid.appendChild(cell)
          cells.push({ index: ci, threads: core.threads, cell, ghz, load, path, hist: [] })
        }
        sec.append(head, grid)
        host.appendChild(sec)
      }
    }

    /** One live frame. */
    function update(frame) {
      if (!topo || !topo.ok || !frame) return
      const model = P.dieModel(topo, frame, null)
      const byIndex = new Map(model.groups.flatMap(g => g.cores).map(c => [c.index, c]))
      for (const c of cells) {
        const v = byIndex.get(c.index)
        if (!v || v.util == null) continue
        c.hist.push(v.util); if (c.hist.length > POINTS) c.hist.shift()
        c.path.setAttribute('d', areaPath(c.hist))
        const ghz = v.parked ? T('parked') : v.mhz ? P.fmtGHz(v.mhz) + ' GHz' : '–'
        const load = Math.round(v.util) + '%'
        if (c.ghz.textContent !== ghz) c.ghz.textContent = ghz
        if (c.load.textContent !== load) c.load.textContent = load
        c.cell.dataset.tone = v.parked ? 'parked' : P.loadTone(v.util)
        c.cell.setAttribute('aria-label', T('coreLabel', { n: c.index, load: Math.round(v.util), ghz: v.mhz ? P.fmtGHz(v.mhz) : '–' }))
      }
    }

    return { setTopo, update, destroy() { cells = []; host.textContent = '' } }
  }
  api.areaPath = areaPath
})(typeof window !== 'undefined' ? window : globalThis)
