'use strict'
// Rewrites uses of pure alias variables (--pink: var(--c-accent); --c-success: var(--j-ok) ...) to the final --j-* token they resolve to,
// in css/js/html outside the files that define them. Then deletes the alias definitions from css/jy-core.css that nothing uses any more.
// Usage: node tools/redesign/resolve-aliases.js [--write]
const fs = require('fs')
const path = require('path')
const write = process.argv.includes('--write')
const DEF_FILES = ['css/jy-core.css', 'css/tokens.css', 'css/theme.css']
const alias = {}
for (const f of DEF_FILES) {
  const src = fs.readFileSync(f, 'utf8')
  // first definition wins per file order below; only single-token var() aliases that never carry a fallback
  for (const m of src.matchAll(/^\s*(--[a-z0-9-]+):\s*var\((--[a-z0-9-]+)\)\s*;/gm)) if (!(m[1] in alias) || f === 'css/theme.css') alias[m[1]] = m[2]
}
// definitions that are not pure aliases anywhere (set to a literal somewhere) must stay
const literal = new Set()
// tokens.css holds the literal defaults that theme.css (loaded after it) overrides, so it does not count
for (const f of fs.readdirSync('css').map(x => 'css/' + x).filter(x => x !== 'css/tokens.css')) for (const m of fs.readFileSync(f, 'utf8').matchAll(/^[ \t]*(--[a-z0-9-]+):[ \t]*(?!var\()[^;\s][^;]*;/gm)) literal.add(m[1])
for (const k of Object.keys(alias)) if (literal.has(k)) delete alias[k]
const resolve = k => { const seen = new Set(); while (alias[k] && !seen.has(k)) { seen.add(k); k = alias[k] } return k }
const final = {}
for (const k of Object.keys(alias)) { const r = resolve(k); if (r !== k && /^--j-/.test(r)) final[k] = r }
function walk(d, out) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (['node_modules', 'dist', 'docs', '.git', '.claude', 'vendor', 'release', 'tools', 'test', 'lib'].includes(e.name)) continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (/\.(css|js|html)$/.test(e.name)) out.push(p) } return out }
const files = walk('.', []).filter(f => !DEF_FILES.includes(f.replace(/\\/g, '/').replace(/^\.\//, '')) && !/fluent-bridge|jy-tokens|theme-data/.test(f))
let n = 0
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8')
  const o = s.replace(/var\((--[a-z0-9-]+)(\s*[,)])/g, (m, k, tail) => final[k] ? (n++, 'var(' + final[k] + tail) : m)
  if (write && o !== s) fs.writeFileSync(f, o)
}
console.log(Object.keys(final).length + ' aliases resolvable, ' + n + ' uses rewritten')
if (write) {
  // drop jy-core alias definitions nothing refers to any more
  let core = fs.readFileSync('css/jy-core.css', 'utf8')
  const all = walk('.', []).map(f => fs.readFileSync(f, 'utf8')).concat(DEF_FILES.map(f => fs.readFileSync(f, 'utf8'))).join('\n')
  let dropped = 0
  core = core.replace(/^(\s*)(--[a-z0-9-]+):\s*var\((--[a-z0-9-]+)\)\s*;[^\n]*\n/gm, (m, ws, k) => {
    if (!final[k]) return m
    const uses = (all.match(new RegExp('var\\(' + k + '(?![a-z0-9-])', 'g')) || []).length
    if (uses) return m
    dropped++; return ''
  })
  fs.writeFileSync('css/jy-core.css', core)
  console.log(dropped + ' unused definitions removed from jy-core.css')
}
