'use strict'
// The memory bar under the core map: installed RAM split into in use, waiting to be written, cached and free. The rest (commit charge, kernel numbers,
// modules, Free cached memory) folds under "Details". Built once; a live frame only patches widths and text.
;(function (root) {
  const api = { mount() { return null } }
  root.JylliCpuMemMem = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  /** ctx: { T, esc, P, onFree() -> Promise<result> }. Returns { update(strata), setModules(mods), destroy }. */
  api.mount = function (host, { T, esc, P, onFree }) {
    const ids = ['active', 'modified', 'standby', 'free']
    host.innerHTML = `<div class="cm-sh"><h3 class="cm-h">${esc(T('memTitle'))}</h3><span class="cm-muted" data-sub>${esc(T('memWaiting'))}</span></div>
      <div class="cm-strata" role="img" data-bar aria-label="${esc(T('memTitle'))}">${ids.map(id => `<i data-p="${id}"></i>`).join('')}</div>
      <ul class="cm-legend">${ids.map(id => `<li data-l="${id}"><i class="cm-key" data-p="${id}"></i><span>${esc(T(P.PART_KEYS[id]))}</span><b data-v>–</b></li>`).join('')}</ul>
      <details class="cm-more"><summary>${esc(T('memDetails'))}</summary>
        <div class="cm-mods" data-mods></div>
        <dl class="cm-facts">${[['commit', 'memCommit'], ['compressed', 'memCompressed'], ['faults', 'memFaults'], ['pools', 'memPools']].map(([k, key]) => `<div><dt>${esc(T(key))}</dt><dd data-f="${k}">–</dd></div>`).join('')}</dl>
        <div class="cm-row-act"><button type="button" class="cm-sec sm" data-free>${JylliIcons.svg('wind')}${esc(T('freeStandby'))}</button><span class="cm-muted" data-note aria-live="polite">${esc(T('freeStandbyHint'))}</span></div>
      </details>`
    const q = s => host.querySelector(s)
    const segs = Object.fromEntries(ids.map(id => [id, q(`.cm-strata i[data-p="${id}"]`)]))
    const legend = Object.fromEntries(ids.map(id => [id, q(`[data-l="${id}"] [data-v]`)]))
    const fact = k => q(`[data-f="${k}"]`)
    const freeBtn = q('[data-free]'), note = q('[data-note]')
    let busy = false
    const set = (e, v) => { if (e.textContent !== v) e.textContent = v }

    freeBtn.addEventListener('click', async () => {
      if (busy) return
      busy = true; freeBtn.disabled = true
      note.textContent = T('freeing'); note.dataset.tone = ''
      let r = null
      try { r = await onFree() } catch (e) { r = null }
      busy = false; freeBtn.disabled = false
      if (!r || r.error) note.textContent = T('freeFailed')
      else if (!r.accepted) note.textContent = T('freeDenied')
      else if (r.freedMB < 8) note.textContent = T('freeNothing', { had: P.fmtMB(r.beforeMB) })
      else note.textContent = T('freeDone', { freed: P.fmtMB(r.freedMB), before: P.fmtMB(r.beforeMB), after: P.fmtMB(r.afterMB) })
      note.dataset.tone = r && r.accepted && r.freedMB >= 8 ? 'ok' : 'warn'
    })

    return {
      update(s) {
        if (!s) return
        set(q('[data-sub]'), T('memSub', { used: P.fmtMB(s.activeMB + s.modifiedMB), total: P.fmtMB(s.totalMB), pct: s.loadPct }))
        for (const part of s.parts) { segs[part.id].style.width = part.pct.toFixed(1) + '%'; set(legend[part.id], P.fmtMB(part.mb)) }
        set(fact('commit'), s.commitLimitMB ? `${P.fmtMB(s.committedMB)} / ${P.fmtMB(s.commitLimitMB)}` : '–')
        set(fact('compressed'), P.fmtMB(s.compressedMB))
        set(fact('faults'), Math.round(s.pageReads) + '/s')
        set(fact('pools'), `${P.fmtMB(s.pagedPoolMB)} · ${P.fmtMB(s.nonPagedPoolMB)}`)
      },
      setModules(m) {
        const box = q('[data-mods]')
        if (!m || !m.list.length) { box.innerHTML = ''; return }
        box.innerHTML = m.list.map(x => `<div class="cm-mod" data-below="${x.below ? '1' : '0'}"><b>${x.capGB} GB</b><span>${esc([x.type, x.ratedMT ? (x.runMT && x.runMT !== x.ratedMT ? x.runMT + ' / ' + x.ratedMT : x.ratedMT) + ' MT/s' : ''].filter(Boolean).join(' · '))}</span><small>${esc(x.channel ? T('modChannel', { c: x.channel }) : x.slot)}</small></div>`).join('')
          + Array.from({ length: m.empty }, () => `<div class="cm-mod cm-mod-empty"><b>–</b><span>${esc(T('modEmpty'))}</span></div>`).join('')
      },
      destroy() { host.innerHTML = '' },
    }
  }
})(typeof window !== 'undefined' ? window : globalThis)
