'use strict'
// GPU tab charts. live(): the last minute of clock (or load) against its ceiling, with a ribbon underneath that says what limited each second.
// finder(): speed against watts from the power finder. Both draw what js/gpu/pure.js computed; nothing is smoothed or invented.
;(function (root) {
  const api = { live() { return null }, finder() { return '' } }
  root.JylliGpuChart = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const W = 600, H = 120

  api.live = function (slot, ctx) {
    const { T, esc, P } = ctx
    slot.innerHTML = `<div class="gp-chart">
      <div class="gp-chart-h"><span data-name></span><span data-ceil></span></div>
      <div class="gp-chart-box"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" data-svg><line class="gp-ceil" x1="0" x2="${W}" data-cl></line><g data-lines></g></svg><p class="gp-chart-empty" data-empty></p></div>
      <svg class="gp-ribbon" viewBox="0 0 ${W} 10" preserveAspectRatio="none" aria-hidden="true" data-ribbon></svg>
      <div class="gp-chart-f"><span>${esc(T('chartAgo'))}</span><span>${esc(T('chartNow'))}</span></div>
      <ul class="gp-legend" data-legend></ul></div>`
    const q = s => slot.querySelector(s)
    const set = (e, v) => { if (e.textContent !== v) e.textContent = v }
    const setHtml = (e, v) => { if (e.__html !== v) { e.__html = v; e.innerHTML = v } }

    function update(frames, facts, paused) {
      const m = P.chartModel(paused ? [] : frames, facts, W, H)
      const empty = paused ? T('chartPaused') : m.mode === 'none' || !m.line.length ? T('chartWait') : ''
      set(q('[data-empty]'), empty)
      q('[data-empty]').hidden = !empty
      set(q('[data-name]'), m.mode === 'load' ? T('chartLoad') : T('chartClock'))
      set(q('[data-ceil]'), m.mode === 'clock' ? T('chartCeil', { v: P.fmtGHz(m.ceil) + ' GHz' }) : m.mode === 'load' ? T('chartCeilLoad') : '')
      const cl = q('[data-cl]')
      cl.setAttribute('y1', m.ceilY); cl.setAttribute('y2', m.ceilY)
      cl.style.display = empty ? 'none' : ''
      setHtml(q('[data-lines]'), empty ? '' : m.line.map(p => `<polyline points="${p}"></polyline>`).join(''))
      setHtml(q('[data-ribbon]'), empty ? '' : m.ribbon.map(r => `<rect x="${r.x}" width="${r.w}" y="0" height="10" data-lim="${r.id}"></rect>`).join(''))
      const ids = empty ? [] : [...new Set(m.ribbon.map(r => r.id))]
      setHtml(q('[data-legend]'), ids.map(id => `<li data-lim="${id}"><i></i>${esc(T('lim_' + id))}</li>`).join(''))
      const share = m.share ? T('chartShare', { lim: T('lim_' + m.share.id), pct: m.share.pct }) : ''
      q('[data-svg]').setAttribute('aria-label', [q('[data-name]').textContent, share].filter(Boolean).join('. '))
      return m
    }
    return { update }
  }

  /** The finder's scatter as HTML: one dot per limit that was tried, the default and the suggested one marked. */
  api.finder = function (result, ctx) {
    const { T, esc, P } = ctx
    const m = P.finderChart(result, 1000, 160)
    if (!m) return ''
    const dot = d => `<i class="gp-dotp${d.isPick ? ' pick' : d.isDefault ? ' def' : ''}" style="left:${d.x / 10}%;top:${d.y / 1.6}%" title="${esc(T('fiPoint', { w: d.watts, p: d.speed }))}"></i>`
    const table = m.xTicks.map(t => { const d = m.dots.filter(x => x.watts === t.watts); return T('fiPoint', { w: t.watts, p: d.map(x => x.speed).join(' / ') }) }).join('. ')
    return `<figure class="gp-scatter"><div class="gp-scatter-box" role="img" aria-label="${esc(T('fiChart') + '. ' + table)}"><u style="top:${m.y100 / 1.6}%"></u>${m.dots.map(dot).join('')}</div>
      <div class="gp-scatter-x" aria-hidden="true">${m.xTicks.map(t => { const d = m.dots.filter(x => x.watts === t.watts); return `<span style="left:${t.x / 10}%">${t.watts} W<b>${Math.round(d.reduce((n, x) => n + x.speed, 0) / d.length)} %</b></span>` }).join('')}</div>
      <figcaption class="gp-muted">${esc(T('fiCaption'))}</figcaption></figure>`
  }
})(typeof window !== 'undefined' ? window : globalThis)
