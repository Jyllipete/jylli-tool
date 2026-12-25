// The ONLY way a page draws a game or program picture (docs/ART_EVIDENCE.md). Shipped art (lib/art/catalog.js) is in the markup at once;
// anything else starts as a monogram tile and is filled from this PC (the icon in the program's own file) when it arrives.
//   JylliArt.icon(ref, { cls })             a small square tile
//   JylliArt.cover(ref, { wide, cls })      a cover; the caller's CSS gives the box its size
//   ref = { id, name, exe, path, app, game }   any subset: a library or preset id, a shown name, a file name, a full path
;(function (root) {
  'use strict'
  const node = typeof require === 'function' && typeof module !== 'undefined'
  const Catalog = root.JylliArtCatalog || (node ? require('../../lib/art/catalog') : null)
  const Games = () => root.JylliGamesKnown || (node ? require('../../lib/games/known') : null)
  const Apps = () => root.JylliAppsKnown || (node ? require('../../lib/apps/known') : null)
  const AppNames = () => (root.JylliAppsPure || (node ? require('../apps/pure') : null) || {}).NAMES || {}

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const stem = s => String(s || '').split(/[\\/]/).pop().replace(/#\d+$/, '').replace(/\.exe$/i, '').trim().toLowerCase()

  let byExe = null
  function gameIdOfExe(exe) {
    const G = Games()
    if (!byExe) { byExe = new Map(); for (const k of G.KNOWN) for (const e of k.exes) byExe.set(stem(e), k.id) }
    return byExe.get(stem(exe)) || (/^fivem_(b\d+_)?gtaprocess$/.test(stem(exe)) ? 'fivem' : null)
  }
  /** Curated game id for any way a page names a game: library or preset id, shown name ("CS2 / CS:GO"), game file. */
  function gameId(ref) {
    const G = Games()
    for (const v of [ref.game, ref.id, ref.name]) {
      if (!v) continue
      for (const part of [v, ...String(v).split(' / ')]) {
        const hit = G.knownIdOf(part) || G.knownIdOf(String(part).toLowerCase()) || (G.matchName(part) || {}).id
        if (hit) return hit
      }
    }
    for (const v of [ref.exe, ref.path, /\.exe$/i.test(ref.name || '') ? ref.name : null]) if (v) { const hit = gameIdOfExe(v); if (hit) return hit }
    return null
  }
  /** Curated program id for an id, a shown name or a file name. */
  function appId(ref) {
    const A = Apps()
    if (ref.app && Catalog.app(ref.app)) return ref.app
    for (const v of [ref.exe, ref.path]) if (v) { const hit = A.appOfStem(stem(v)); if (hit) return hit }
    if (!ref.name) return null
    const n = String(ref.name).trim().toLowerCase(), names = AppNames()
    return Object.keys(names).find(id => names[id].toLowerCase() === n) || (Catalog.app(n) ? n : A.appOfStem(stem(n)))
  }
  /** { kind: 'game'|'app'|'other', id, art } for a ref. A program is checked first when the ref says it is one. */
  function resolve(ref) {
    const r = typeof ref === 'string' ? { name: ref } : ref || {}
    const a = r.app ? appId(r) : null
    if (a) return { kind: 'app', id: a, art: Catalog.app(a) }
    const g = gameId(r)
    if (g && Catalog.game(g)) return { kind: 'game', id: g, art: Catalog.game(g) }
    const p = appId(r)
    if (p && Catalog.app(p)) return { kind: 'app', id: p, art: Catalog.app(p) }
    return { kind: 'other', id: null, art: null }
  }
  /** What to ask this PC for when nothing is shipped. */
  function source(ref) {
    const r = typeof ref === 'string' ? { name: ref } : ref || {}
    // `file` is only where to look; unlike `path` it never decides which shipped art is used
    for (const p of [r.path, r.file]) if (p && /^[A-Za-z]:\\[^\\]/.test(p)) return p
    if (r.id && String(r.id).startsWith('custom:')) return String(r.id).slice(7)
    if (r.exe) return 'proc:' + stem(r.exe)
    if (r.game || r.id) return 'game:' + (r.game || r.id)
    return r.name ? 'proc:' + stem(r.name) : ''
  }
  const hue = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h }
  const letter = s => (String(s || '').replace(/[^\p{L}\p{N}]/gu, '')[0] || '?').toUpperCase()
  const label = r => r.name || (r.exe && stem(r.exe)) || (r.path && stem(r.path)) || r.id || r.app || ''

  const img = (src, cls) => `<img class="${cls}" src="${esc(src)}" alt="" draggable="false" decoding="async">`
  const monogram = r => `<b>${esc(letter(label(r)))}</b>`
  const tint = r => ` style="--art-h:${hue(label(r))}"`

  function icon(ref, o = {}) {
    const r = typeof ref === 'string' ? { name: ref } : ref || {}
    const hit = resolve(r), cls = 'art art-ic' + (o.cls ? ' ' + esc(o.cls) : '')
    if (!hit.art) {
      const src = source(r), got = found.get(src)
      // already read once: straight into the markup, so a list that redraws every second does not blink
      if (got) return `<span class="${cls} has-art" aria-hidden="true"${got.own ? ` style="--art-own:${got.own}"` : ''}><img class="art-img" src="${esc(got.url)}" alt="" draggable="false"${got.size ? ` style="max-width:${got.size | 0}px;max-height:${got.size | 0}px"` : ''}></span>`
      return `<span class="${cls} is-mono" aria-hidden="true"${src ? ` data-art-src="${esc(src)}"` : ''}${tint(r)}>${monogram(r)}</span>`
    }
    const plate = hit.art.plate ? ` style="--art-plate:${esc(hit.art.plate)}"` : ''
    return `<span class="${cls}${hit.art.bleed ? ' is-bleed' : ''}" aria-hidden="true" data-art-id="${esc(hit.id)}"${plate}>${img(hit.art.icon, 'art-img')}</span>`
  }

  function cover(ref, o = {}) {
    const r = typeof ref === 'string' ? { name: ref } : ref || {}
    const hit = resolve(r), cls = 'art art-cv' + (o.wide ? ' is-wide' : '') + (o.cls ? ' ' + esc(o.cls) : '')
    if (hit.kind === 'game') return `<span class="${cls} has-art" aria-hidden="true" data-art-id="${esc(hit.id)}">${img(o.wide ? hit.art.wide : hit.art.tall, 'art-full')}</span>`
    const src = source(r), id = r.id || r.game
    return `<span class="${cls} is-mono" aria-hidden="true"${id ? ` data-art-cover="${esc(id)}"${o.wide ? ' data-art-wide="1"' : ''}` : ''}${src ? ` data-art-src="${esc(src)}"` : ''}${tint(r)}>${monogram(r)}</span>`
  }

  // ── filling tiles from this PC ───────────────────────────────────────────
  const found = new Map(), missed = new Map()
  const RETRY = 60000
  let queue = new Map(), timer = null

  /** The average colour of an icon's solid, non-grey pixels, for the tile behind it. */
  function colourOf(image) {
    try {
      const c = root.document.createElement('canvas'); c.width = c.height = 16
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(image, 0, 0, 16, 16)
      const d = x.getImageData(0, 0, 16, 16).data
      let r = 0, g = 0, b = 0, n = 0
      for (let i = 0; i < d.length; i += 4) {
        const w = d[i + 3] / 255 * (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2])) / 255
        r += d[i] * w; g += d[i + 1] * w; b += d[i + 2] * w; n += w
      }
      return n > 2 ? `rgb(${Math.round(r / n)} ${Math.round(g / n)} ${Math.round(b / n)})` : null
    } catch { return null }
  }

  function put(el, hit, full) {
    if (!hit || !el.isConnected) return
    const i = root.document.createElement('img')
    i.alt = ''; i.draggable = false
    i.className = full ? 'art-full art-late' : 'art-img art-late'
    // never larger than the file's own pixels
    if (!full && hit.size) { i.style.maxWidth = hit.size + 'px'; i.style.maxHeight = hit.size + 'px' }
    i.onload = () => {
      el.textContent = ''; el.appendChild(i); el.classList.remove('is-mono'); el.classList.add('has-art')
      const c = !full && colourOf(i)
      if (c) { el.style.setProperty('--art-own', c); hit.own = c }
    }
    i.src = full ? hit : hit.url
  }

  async function flush() {
    timer = null
    const batch = queue; queue = new Map()
    const api = root.api
    if (!api || !api.artIcons) return
    const refs = [...batch.keys()]
    let got = null
    try { got = await api.artIcons(refs) } catch { got = null }
    for (const ref of refs) {
      const hit = (got && got[ref]) || null
      if (hit) found.set(ref, hit); else missed.set(ref, Date.now())
      for (const el of batch.get(ref)) put(el, hit, false)
    }
  }
  function askIcon(el) {
    const ref = el.dataset.artSrc
    if (!ref) return
    if (found.has(ref)) { put(el, found.get(ref), false); return }
    if (Date.now() - (missed.get(ref) || 0) < RETRY) return
    if (!queue.has(ref)) queue.set(ref, [])
    queue.get(ref).push(el)
    if (!timer) timer = setTimeout(flush, 30)
  }
  const covers = new Map()
  async function askCover(el) {
    const id = el.dataset.artCover, wide = el.dataset.artWide === '1', key = (wide ? 'w:' : 't:') + id
    if (!covers.has(key)) covers.set(key, Promise.resolve().then(() => root.api.getGameCover(id, wide)).catch(() => null))
    const url = await covers.get(key)
    if (url) put(el, url, true); else { covers.delete(key); askIcon(el) }
  }
  function fill(scope) {
    if (!scope.querySelectorAll) return
    const list = [...scope.querySelectorAll('.art[data-art-src], .art[data-art-cover]')]
    if (scope.matches && scope.matches('.art[data-art-src], .art[data-art-cover]')) list.push(scope)
    for (const el of list) {
      if (el.dataset.artAsked) continue
      el.dataset.artAsked = '1'
      if (el.dataset.artCover && root.api && root.api.getGameCover) askCover(el)
      else askIcon(el)
    }
  }
  function watch() {
    if (!root.document || !root.MutationObserver) return
    fill(root.document.body)
    new root.MutationObserver(list => { for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) fill(n) })
      .observe(root.document.body, { childList: true, subtree: true })
  }
  if (root.document) {
    if (root.document.body) watch(); else root.document.addEventListener('DOMContentLoaded', watch)
  }

  /** The small icon that goes right before a name. */
  const mini = ref => icon(ref, { cls: 'art-sm' })

  const api = { icon, mini, cover, resolve, source, fill }
  root.JylliArt = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
