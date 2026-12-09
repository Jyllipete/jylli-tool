'use strict'
// Redesign guardrails (docs/redesign/01-design-spec.md section 14.5), part of `npm run check`.
// Rules: hex colours outside the token files, inline style=, references to legacy CSS files and legacy classes,
// Font Awesome icons, and var(--x) references to tokens that do not exist.
// (AA for every theme x scheme and status hue distance are enforced by tools/redesign/theme-lab.js --verify.)
//
// Modes per file, from tools/design-guard.json:
//   fail: files of the new layer and files of migrated pages: any hit fails the check.
//   warn: everything else: hits are reported, but a count above its baseline fails (the legacy layer may shrink,
//         never grow). `node tools/check-design.js --update` lowers the baseline after a deletion.
// A page is migrated by setting "migrated": true for it in design-guard.json, in the commit that migrates it.
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..')
const CFG = JSON.parse(fs.readFileSync(path.join(__dirname, 'design-guard.json'), 'utf8'))
const BASE_FILE = path.join(__dirname, 'design-baseline.json')
const rel = p => path.relative(root, p).replace(/\\/g, '/')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')

function walk(dir, out = []) {
  for (const f of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const p = dir ? dir + '/' + f.name : f.name
    if (f.isDirectory()) { if (!CFG.skipDirs.includes(p)) walk(p, out) } else out.push(p)
  }
  return out
}
const glob = g => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*$/, '\u0001').replace(/\*\*\/?/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '(?:.*/)?').replace(/\u0001/g, '.*') + '$')
const matchAny = (f, list) => list.some(g => glob(g).test(f))

const files = [
  ...fs.readdirSync(root).filter(f => /\.html$/.test(f) && !/^design-/.test(f)),
  ...walk('css').filter(f => f.endsWith('.css')),
  ...walk('js').filter(f => f.endsWith('.js')),
].filter(f => !matchAny(f, CFG.ignore))

// token names defined anywhere in the token files (for the var() rule)
const defined = new Set()
for (const f of CFG.tokenFiles) for (const m of read(f).matchAll(/(--[\w-]+)\s*:/g)) defined.add(m[1])

const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '')
const RULES = {
  // dataColours: files that hold literal user-pickable colours (the HUD number colour swatches), not interface colours
  hex: (f, s) => (CFG.tokenFiles.includes(f) || (CFG.dataColours || []).includes(f) ? 0 : f.endsWith('.css') ? (strip(s).match(/:[^;{}]*?#[0-9a-fA-F]{3,8}\b/g) || []).length : (s.match(/['"`(:,\s]#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?\b/g) || []).length),
  // a style attribute that carries a computed value (style="left:${x}%") is fine, and so is a bare display:none (hidden until a script
  // shows it; the script's empty display value then hands control back to the stylesheet); any other fixed style is not
  inlineStyle: (f, s) => [...s.matchAll(/\sstyle\s*=\s*["'`$\\]/g)].filter(m => { const t = s.slice(m.index, m.index + 600), q = t.search(/["'`]/), rest = t.slice(q + 1), end = rest.search(/["'`]/); return !(end >= 0 && (/\$\{/.test(rest.slice(0, end)) || /^\s*display\s*:\s*none\s*;?\s*$/.test(rest.slice(0, end)))) }).length,
  legacyCss: (f, s) => (s.match(new RegExp(`\\b(?:${CFG.legacyCss.map(x => x.replace('.', '\\.')).join('|')})\\b`, 'g')) || []).length,
  legacyClass: (f, s) => (s.match(new RegExp(CFG.legacyClass, 'g')) || []).length,
  fontAwesome: (f, s) => (s.match(/\bfa-(?!discord\b|windows\b)[a-z0-9]+(?:-[a-z0-9]+)*/g) || []).length + (s.match(/assets\/fa\//g) || []).length,
  unknownToken: (f, s) => (f.endsWith('.css') ? [...strip(s).matchAll(/var\((--(?:j|jy)-[\w-]+)/g)].filter(m => !defined.has(m[1])).length : 0),
}

const pageOf = f => Object.entries(CFG.pages).find(([, p]) => matchAny(f, p.files))
const isFail = f => matchAny(f, CFG.fail) || (() => { const p = pageOf(f); return !!(p && p[1].migrated) })()

const counts = {}
for (const f of files) {
  const s = read(f), c = {}
  for (const [k, fn] of Object.entries(RULES)) { const n = fn(f, s); if (n) c[k] = n }
  if (Object.keys(c).length) counts[f] = c
}

if (process.argv.includes('--update')) {
  const base = {}
  for (const [f, c] of Object.entries(counts)) if (!isFail(f)) base[f] = c
  fs.writeFileSync(BASE_FILE, JSON.stringify(base, null, 1) + '\n')
  console.log(`design baseline written: ${Object.keys(base).length} files`)
  process.exit(0)
}

const base = fs.existsSync(BASE_FILE) ? JSON.parse(fs.readFileSync(BASE_FILE, 'utf8')) : {}
const errors = [], lower = [], totals = {}
for (const f of files) {
  const c = counts[f] || {}, b = base[f] || {}
  for (const k of Object.keys(RULES)) {
    const n = c[k] || 0
    if (isFail(f)) { if (n) errors.push(`${f}: ${k} ${n} (migrated: must be 0)`); continue }
    totals[k] = (totals[k] || 0) + n
    if (n > (b[k] || 0)) errors.push(`${f}: ${k} ${n} > baseline ${b[k] || 0} (the legacy layer may not grow)`)
    else if (n < (b[k] || 0)) lower.push(f)
  }
}
const migrated = Object.entries(CFG.pages).filter(([, p]) => p.migrated).map(([k]) => k)
console.log(`design guard: warn ${Object.entries(totals).map(([k, v]) => `${k} ${v}`).join(', ')}; pages migrated ${migrated.length}/${Object.keys(CFG.pages).length}`)
if (lower.length) console.log(`  baseline can be lowered for ${new Set(lower).size} file(s): node tools/check-design.js --update`)
if (errors.length) { console.error('✖ design guard:\n  ' + errors.join('\n  ')); process.exit(1) }
console.log('✔ design guard ok')
