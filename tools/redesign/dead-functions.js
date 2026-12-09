'use strict'
// Lists top-level functions of index.html that nothing else names (JS, HTML attributes, lang files, tests). Names built at run time
// ('go' + x) are not seen, so review the list before deleting. Usage: node tools/redesign/dead-functions.js [--write]
const fs = require('fs')
const path = require('path')
const write = process.argv.includes('--write')
const root = path.join(__dirname, '..', '..')
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
function walk(d, out) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (['node_modules', 'dist', 'docs', '.git', '.claude', 'release'].includes(e.name)) continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (/\.(js|html|json)$/.test(e.name)) out.push(p) } return out }
const others = walk(root, []).filter(f => path.basename(f) !== 'index.html' || path.dirname(f) !== root).map(f => fs.readFileSync(f, 'utf8')).join('\n')
const lines = html.split('\n')
const defs = []
lines.forEach((l, i) => { const m = /^(?:async )?function\s+([A-Za-z_$][\w$]*)\s*\(/.exec(l); if (m) defs.push({ name: m[1], at: i }) })
const count = (hay, name) => (hay.match(new RegExp('(?<![\\w$])' + name.replace(/\$/g, '\\$') + '(?![\\w$])', 'g')) || []).length
const dead = defs.filter(d => count(html, d.name) - 1 <= 0 && count(others, d.name) === 0 && !/^(on[A-Z]|window)/.test(d.name))
for (const d of dead) {
  // end = line of the closing brace at column 0
  let end = d.at
  while (end < lines.length && lines[end] !== '}') end++
  d.end = end
  console.log(`${d.name}  lines ${d.at + 1}-${d.end + 1} (${d.end - d.at + 1})`)
}
console.log(dead.length + ' dead of ' + defs.length)
if (write) {
  const drop = new Set()
  for (const d of dead) for (let i = d.at; i <= d.end; i++) drop.add(i)
  fs.writeFileSync(path.join(root, 'index.html'), lines.filter((_, i) => !drop.has(i)).join('\n'))
}
