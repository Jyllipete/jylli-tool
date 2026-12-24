'use strict'
// Turns the traced J logo (tools/welcome/jmark.ts, traced from assets/transparent.png) into the flat mesh the welcome film extrudes:
//   node tools/welcome/build-mark.js  ->  js/welcome/mark-data.js   (never edit that file by hand)
// Each shape = contour points (outer first, then holes) and triangle indices into them, centred, y up, height 2.
const fs = require('fs')
const path = require('path')
const src = fs.readFileSync(path.join(__dirname, 'jmark.ts'), 'utf8')

const paths = {}
for (const m of src.matchAll(/export const (J_BACK|J_FRONT)\s*=\s*"([^"]*)"/g)) {
  paths[m[1]] = m[2].split('M').filter(s => s.trim()).map(s => {
    const n = s.replace(/[LZ]/g, ' ').trim().split(/\s+/).map(Number)
    const pts = []
    for (let i = 0; i < n.length; i += 2) pts.push([n[i], n[i + 1]])
    const a = pts[0], b = pts[pts.length - 1]
    if (a[0] === b[0] && a[1] === b[1]) pts.pop()
    return pts
  })
}

const [, , VW, VH] = src.match(/J_VIEWBOX\s*=\s*"([^"]*)"/)[1].split(/\s+/).map(Number)
const norm = p => [(p[0] - VW / 2) * 2 / VH, (VH / 2 - p[1]) * 2 / VH]
const area = c => c.reduce((s, p, i) => { const q = c[(i + 1) % c.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0) / 2
const inside = (p, c) => {
  let r = false
  for (let i = 0, j = c.length - 1; i < c.length; j = i++) {
    const a = c[i], b = c[j]
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) r = !r
  }
  return r
}
const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
const same = (a, b) => a[0] === b[0] && a[1] === b[1]
const segHit = (a, b, c, d) => {
  if (same(a, c) || same(a, d) || same(b, c) || same(b, d)) return false
  return cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0
}

/** Ear clipping with holes joined to the outer contour by a bridge. outer counter-clockwise, holes clockwise. */
function triangulate(pts, contours) {
  let ring = contours[0].slice()
  const holes = contours.slice(1).sort((a, b) => Math.max(...b.map(i => pts[i][0])) - Math.max(...a.map(i => pts[i][0])))
  for (const hole of holes) {
    let hi = 0
    for (let i = 1; i < hole.length; i++) if (pts[hole[i]][0] > pts[hole[hi]][0]) hi = i
    const h = pts[hole[hi]]
    const edges = [ring, ...holes].flatMap(c => c.map((v, i) => [pts[v], pts[c[(i + 1) % c.length]]]))
    const order = ring.map((v, i) => i).sort((a, b) => Math.hypot(pts[ring[a]][0] - h[0], pts[ring[a]][1] - h[1]) - Math.hypot(pts[ring[b]][0] - h[0], pts[ring[b]][1] - h[1]))
    const oi = order.find(i => {
      const o = pts[ring[i]], mid = [(o[0] + h[0]) / 2, (o[1] + h[1]) / 2]
      return !edges.some(([a, b]) => segHit(h, o, a, b)) && inside(mid, ring.map(v => pts[v])) && !holes.some(c => inside(mid, c.map(v => pts[v])))
    })
    if (oi === undefined) throw new Error('no bridge for a hole')
    ring = [...ring.slice(0, oi + 1), ...hole.slice(hi), ...hole.slice(0, hi + 1), ...ring.slice(oi)]
  }
  const tris = []
  let guard = ring.length * ring.length
  while (ring.length > 3 && guard-- > 0) {
    let cut = false
    for (let i = 0; i < ring.length && !cut; i++) {
      const ia = ring[(i + ring.length - 1) % ring.length], ib = ring[i], ic = ring[(i + 1) % ring.length]
      const a = pts[ia], b = pts[ib], c = pts[ic]
      const k = cross(a, b, c)
      if (k < 0) continue
      if (k > 0 && ring.some(v => {
        const p = pts[v]
        return !same(p, a) && !same(p, b) && !same(p, c) && cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0
      })) continue
      if (k > 0) tris.push(ia, ib, ic)
      ring.splice(i, 1); cut = true
    }
    if (!cut) throw new Error('triangulation stuck at ' + ring.length)
  }
  if (cross(pts[ring[0]], pts[ring[1]], pts[ring[2]]) > 0) tris.push(...ring)
  return tris
}

/** Splits a path into shapes: every contour that sits inside another is that one's hole. */
function shapesOf(contours) {
  // points closer than a rounding step would leave an edge with no direction, so no surface normal
  const list = contours.map(c => c.map(norm).filter((p, i, all) => { const q = all[(i + 1) % all.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-3 }))
  const outer = list.filter((c, i) => !list.some((o, j) => i !== j && inside(c[0], o)))
  return outer.map(o => {
    const holes = list.filter(c => c !== o && inside(c[0], o))
    const oriented = [area(o) > 0 ? o : o.slice().reverse(), ...holes.map(h => (area(h) < 0 ? h : h.slice().reverse()))]
    const pts = oriented.flat()
    let n = 0
    const idx = oriented.map(c => c.map(() => n++))
    const tris = triangulate(pts, idx)
    const want = oriented.reduce((s, c) => s + area(c), 0)
    let got = 0
    for (let i = 0; i < tris.length; i += 3) got += cross(pts[tris[i]], pts[tris[i + 1]], pts[tris[i + 2]]) / 2
    if (Math.abs(got - want) > want * 0.001) throw new Error(`area mismatch ${got} vs ${want}`)
    return { p: pts.flat().map(v => Math.round(v * 1e4) / 1e4), c: oriented.map(c => c.length), t: tris }
  })
}

const data = { back: shapesOf(paths.J_BACK), front: shapesOf(paths.J_FRONT) }
const out = `// GENERATED by tools/welcome/build-mark.js. Do not edit.
;(function (root) {
  const D = ${JSON.stringify(data)}
  if (typeof module !== 'undefined' && module.exports) module.exports = D
  else root.JylliMarkData = D
})(typeof window !== 'undefined' ? window : globalThis)
`
fs.writeFileSync(path.join(__dirname, '..', '..', 'js', 'welcome', 'mark-data.js'), out)
for (const [k, v] of Object.entries(data)) console.log(k, v.map(s => `${s.c.join('+')} pts, ${s.t.length / 3} tris`).join(' | '))
