'use strict'
// Lists each guarded page with its remaining legacy hits (from the design baseline), least first, and the files that still hit.
// Usage: node tools/redesign/page-debt.js [page]
const path = require('path')
const root = path.join(__dirname, '..', '..')
const B = require(path.join(root, 'tools/design-baseline.json'))
const G = require(path.join(root, 'tools/design-guard.json'))
const F = B.files || B
const glob = g => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*$/, '\u0001').replace(/\*\*\/?/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '(?:.*/)?').replace(/\u0001/g, '.*') + '$')
const only = process.argv[2]
const rows = Object.entries(G.pages).map(([name, p]) => {
  const hit = Object.keys(F).filter(f => p.files.some(g => glob(g).test(f)))
  const total = hit.reduce((a, f) => a + Object.values(F[f]).reduce((x, y) => x + y, 0), 0)
  return { name, migrated: !!p.migrated, total, hit }
}).sort((a, b) => a.total - b.total)
for (const r of rows) {
  if (only && r.name !== only) continue
  console.log(`${String(r.total).padStart(4)} ${r.migrated ? 'DONE' : '    '} ${r.name}`)
  if (only) for (const f of r.hit) console.log('      ' + f + ' ' + JSON.stringify(F[f]))
}
