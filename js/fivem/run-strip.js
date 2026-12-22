'use strict'
// The last-run strip: one line from starting FiveM to how the run ended. Built only from the log (phases) and the recorded
// session of that run (frame rate, hitches); a part that was not recorded is drawn as such. Pure model + markup, node tests require it.
;(function (root) {
  const W = 600, H = 56

  /** run: a summary from lib/fivem/launches.js with .ending; strip: the recording placed on the run's clock, or null. */
  function model(run, strip) {
    if (!run) return null
    const phases = run.phases || []
    const getting = phases.filter(p => p.id !== 'play').map(p => ({ id: p.id, ms: p.to - p.from, grow: Math.max(1, Math.round(Math.sqrt((p.to - p.from) / 1000))) }))
    const play = phases.find(p => p.id === 'play') || null
    let trace = null
    if (play && strip && strip.bins && strip.bins.length) {
      const span = play.to - play.from
      const x = ms => (ms - play.from) / span
      const points = []
      strip.bins.forEach((fps, i) => {
        const at = x(strip.offsetMs + i * 1000)
        if (at >= 0 && at <= 1) points.push({ x: at, fps })
      })
      if (points.some(p => p.fps != null)) {
        const hitches = (strip.hitches || []).map(h => ({ x: x(strip.offsetMs + h.startSec * 1000), w: (h.endSec - h.startSec + 1) * 1000 / span, cause: h.primary, at: h.startSec, ms: h.worstMs }))
          .filter(h => h.x >= 0 && h.x <= 1)
        trace = { points, hitches, top: Math.max(30, ...points.map(p => p.fps || 0)) }
      }
    }
    const ending = (run.ending && run.ending.kind) || 'unknown'
    const end = run.rejected ? 'rejected' : ending === 'crash-end' ? 'crashed' : !run.joined ? 'not-joined' : ending === 'crash-during' ? 'crash-during' : ending === 'no-crash' ? 'no-crash' : 'unknown'
    return { getting, play: play ? { ms: play.to - play.from } : null, trace, end }
  }

  /** The frame rate as an SVG path; a second without frames breaks the line. */
  function tracePath(trace) {
    let d = '', pen = false
    for (const p of trace.points) {
      if (p.fps == null) { pen = false; continue }
      d += (pen ? 'L' : 'M') + (p.x * W).toFixed(1) + ' ' + (H - (p.fps / trace.top) * (H - 4)).toFixed(1)
      pen = true
    }
    return d
  }

  const END_TONE = { rejected: 'warn', crashed: 'danger', 'crash-during': 'warn', 'not-joined': 'idle', 'no-crash': 'ok', unknown: 'idle' }

  /** o: { T, esc, dur, causeTone } */
  function html(m, o) {
    const { T, esc, dur, causeTone } = o
    const seg = p => `<li class="fv-ph" data-p="${p.id}" data-grow="${p.grow}"><span class="fv-ph-n">${esc(T('ph_' + p.id))}</span><i></i><span class="fv-mono">${esc(dur(p.ms))}</span></li>`
    let play = ''
    if (m.play) {
      const body = m.trace
        ? `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(T('traceAria', { n: m.trace.hitches.length }))}">${m.trace.hitches.map(h => `<rect class="fv-hb" data-tone="${causeTone[h.cause] || 'idle'}" x="${(h.x * W).toFixed(1)}" y="0" width="${Math.max(3, h.w * W).toFixed(1)}" height="${H}"><title>${esc(T('cause_' + h.cause))} · ${h.ms} ms</title></rect>`).join('')}<path class="fv-l-ms" d="${tracePath(m.trace)}"/></svg>`
        : `<p class="fv-ph-none">${esc(T('notRecorded'))}</p>`
      play = `<li class="fv-ph fv-ph-play" data-p="play"><span class="fv-ph-n">${esc(T('ph_play'))}${m.trace ? ' · FPS' : ''}</span>${body}<span class="fv-mono">${esc(dur(m.play.ms))}</span></li>`
    }
    const end = `<li class="fv-ph-end" data-tone="${END_TONE[m.end]}"><span class="fv-dot"></span><span>${esc(T('end_' + m.end))}</span></li>`
    return `<ol class="fv-strip" aria-label="${esc(T('stripAria'))}">${m.getting.map(seg).join('')}${play}${end}</ol>`
  }

  const api = { model, tracePath, html, END_TONE }
  const ns = root.JylliFivem = root.JylliFivem || { views: {} }
  ns.strip = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
