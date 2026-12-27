'use strict'
// Cleanup, History (what was reclaimed, what refills), and the two pure helpers the Drive view (drive.js) draws its map with:
// `squarify` is the treemap layout, `crumbs` the path trail (unit-tested).
;(function (root) {
  /** values (descending) laid out in a w x h box -> [{ i, x, y, w, h }]; the areas add up to w*h and stay as square as possible. */
  function squarify(values, w, h) {
    const total = values.reduce((a, b) => a + b, 0)
    if (!(total > 0) || w <= 0 || h <= 0) return []
    const scale = (w * h) / total, areas = values.map(v => v * scale), out = []
    let x = 0, y = 0, rw = w, rh = h, i = 0
    const worst = (row, side) => { const s = row.reduce((a, b) => a + b, 0), mx = Math.max(...row), mn = Math.min(...row); return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn)) }
    while (i < areas.length) {
      const side = Math.min(rw, rh)
      let row = [areas[i]], j = i + 1
      while (j < areas.length) { const next = row.concat(areas[j]); if (worst(next, side) <= worst(row, side)) { row = next; j++ } else break }
      const s = row.reduce((a, b) => a + b, 0)
      if (rw >= rh) { const cw = s / rh; let cy = y; row.forEach((a, k) => { const ch = a / cw; out.push({ i: i + k, x, y: cy, w: cw, h: ch }); cy += ch }); x += cw; rw -= cw }
      else { const ch = s / rw; let cx = x; row.forEach((a, k) => { const cw = a / ch; out.push({ i: i + k, x: cx, y, w: cw, h: ch }); cx += cw }); y += ch; rh -= ch }
      i += row.length
    }
    return out
  }
  /** "C:\\Users\\a" -> [{ name, path }] breadcrumb trail. */
  function crumbs(p) {
    const bs = String.fromCharCode(92), segs = String(p || '').split(bs).filter(Boolean), out = []
    segs.forEach((s, k) => out.push({ name: k === 0 ? s + bs : s, path: segs.slice(0, k + 1).join(bs) + (k === 0 ? bs : '') }))
    return out
  }
  const api = { squarify, crumbs }
  root.JylliCleanupExtras = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  // ───────── History ─────────
  api.history = async function (host, ctx) {
    const { T, esc, fmt } = ctx
    host.innerHTML = `<div class="cu-skel"><i></i><i></i></div>`
    let d = null
    try { d = await root.api.cleanup2History() } catch (e) { d = null }
    if (!d || !d.ok) { host.innerHTML = `<p class="cu-empty">${esc(T('histFail'))}</p>`; return }
    const list = d.history || []
    const loc = root.settings && root.settings.language === 'fi' ? 'fi-FI' : 'en-GB'
    const day = ts => new Date(ts).toLocaleDateString(loc, { day: 'numeric', month: 'short' })
    const recent = list.slice(0, 12).reverse(), max = Math.max(1, ...recent.map(h => h.freedBytes || 0))
    const bars = recent.length ? `<div class="cu-hist-bars" role="img" aria-label="${esc(T('histBars'))}">${recent.map(h => `<div class="cu-hb" title="${esc(fmt(h.freedBytes || 0))} · ${esc(day(h.ts))}${h.auto ? ' · ' + esc(T('histAuto')) : ''}"><i style="height:${Math.max(3, Math.round(((h.freedBytes || 0) / max) * 100))}%"${h.auto ? ' class="auto"' : ''}></i><span>${esc(day(h.ts))}</span></div>`).join('')}</div>` : `<p class="cu-empty">${esc(T('histNone'))}</p>`
    const last = list[0]
    let reg = ''
    if (d.premium && d.regrowth) {
      const rows = Object.entries(d.regrowth).filter(([, v]) => v.perDay > 0).sort((a, b) => b[1].perDay - a[1].perDay).slice(0, 6)
      reg = rows.length ? `<ul class="cu-reg">${rows.map(([id, v]) => `<li><span>${esc(T('n_' + id))}</span><b>${esc(T('refill', { size: fmt(v.perDay * 7) }))}</b></li>`).join('')}</ul>` : `<p class="cu-empty sm">${esc(T('regNeed'))}</p>`
    } else reg = `<div class="cu-reg-lock"><ul class="cu-reg blur" aria-hidden="true"><li><span>Discord</span><b>~140 MB / week</b></li><li><span>Edge, Chrome</span><b>~600 MB / week</b></li><li><span>Steam</span><b>~90 MB / week</b></li></ul><button type="button" class="cu-sec" data-sg-open="spaceMap">${JylliIcons.svg('unlock')}<span>${esc(T('unlock'))}</span></button></div>`
    const proj = d.projection ? `<div class="cu-proj">${JylliIcons.svg('hourglass-half')}<span>${esc(T('projFull', { days: d.projection.days, date: new Date(d.projection.date).toLocaleDateString(loc, { day: 'numeric', month: 'short', year: 'numeric' }), rate: fmt(d.projection.perDay) }))}</span></div>` : ''
    const runs = list.length ? `<ul class="cu-reg">${list.slice(0, 10).map(h => `<li><span>${esc(day(h.ts))}${h.auto ? ' · ' + esc(T('histAuto')) : ''}<em>${esc(T('histItems', { n: h.itemCount || 0 }))}${h.heldBytes ? ' · ' + esc(T('rKept', { size: fmt(h.heldBytes) })) : ''}</em></span><b>${esc(fmt(h.freedBytes || 0))}</b></li>`).join('')}</ul>` : ''
    host.innerHTML = `<div class="cu-hist">
      <div class="cu-tiles"><div><span>${esc(T('histTotal'))}</span><b>${esc(fmt(d.total || 0))}</b></div><div><span>${esc(T('histCleans'))}</span><b>${list.length}</b></div><div><span>${esc(T('histLast'))}</span><b>${last ? esc(day(last.ts)) : '–'}</b></div></div>
      <section class="cu-panel"><header><h3>${esc(T('histTitle'))}</h3></header>${bars}${proj}</section>
      ${runs ? `<section class="cu-panel"><header><h3>${esc(T('histRecent'))}</h3></header>${runs}</section>` : ''}
      <section class="cu-panel"><header><h3>${esc(T('regTitle'))} ${root.JylliSign.tag('spaceMap', { word: !d.premium, press: true })}</h3><p>${esc(T('regSub'))}</p></header>${reg}</section></div>`
  }
})(typeof window !== 'undefined' ? window : globalThis)
