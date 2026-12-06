'use strict'
// Census of the visual layers (repeatable: the same numbers are re-taken in Phase 6 to prove the old layers are gone).
//   node tools/redesign/census.js [--json]      prints markdown (or JSON) to stdout; Phase 0 commits the output into docs/redesign/00-census.md
const fs = require('fs')
const path = require('path')
const ROOT = path.join(__dirname, '..', '..')
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8')
const lines = s => s.split('\n').length
const walk = (dir, ok, out = []) => { for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) { const rel = dir + '/' + e.name; if (e.isDirectory()) { if (!/^(vendor|node_modules)$/.test(e.name)) walk(rel, ok, out) } else if (ok(e.name)) out.push(rel) } return out }

const cssFiles = fs.readdirSync(path.join(ROOT, 'css')).filter(f => f.endsWith('.css')).map(f => 'css/' + f)
const jsFiles = walk('js', n => n.endsWith('.js') && !/^(three\.bundle)/.test(n))
const rootHtml = fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && !f.startsWith('design-'))
const code = [...jsFiles, ...rootHtml]

// layers: which design language each stylesheet belongs to
const LAYER = f => {
  const n = path.basename(f)
  if (/^(style|pro|inline-extract)\.css$/.test(n)) return 'legacy (pre-2.0)'
  if (/^(tokens|ui|fonts)\.css$/.test(n)) return '2.0 base (tokens + components)'
  if (/^(glass|liquid-glass)\.css$/.test(n)) return 'glass (4.0) + Liquid Glass'
  if (n === 'tab-kit.css') return 'tab kit'
  return 'feature file'
}
const byLayer = {}
for (const f of cssFiles) { const l = LAYER(f), n = lines(read(f)); byLayer[l] = byLayer[l] || { files: 0, lines: 0 }; byLayer[l].files++; byLayer[l].lines += n }

// hex colours in declaration values (not #id selectors) outside tokens.css
const hexRe = /:\s*[^;{}]*?#[0-9a-fA-F]{3,8}\b/g
const hexCss = {}; let hexCssTotal = 0
for (const f of cssFiles) { if (f === 'css/tokens.css') continue; const n = (read(f).match(hexRe) || []).length; if (n) { hexCss[f] = n; hexCssTotal += n } }
const hexJs = /#[0-9a-fA-F]{6}\b/g
const hexCode = {}; let hexCodeTotal = 0
for (const f of code) { if (/\/lang\//.test(f)) continue; const n = (read(f).match(hexJs) || []).length; if (n) { hexCode[f] = n; hexCodeTotal += n } }
// inline style attributes
const inlineRe = /style\s*=\s*["']/g
const inline = {}; let inlineTotal = 0
for (const f of ['index.html', ...rootHtml.filter(x => x !== 'index.html'), ...jsFiles]) { const n = (read(f).match(inlineRe) || []).length; if (n) { inline[f] = n; inlineTotal += n } }
// icons
const faRe = /\bfa-[a-z0-9-]+/g
const faAll = new Set(); let faTotal = 0
for (const f of code) for (const m of read(f).matchAll(faRe)) { faTotal++; faAll.add(m[0]) }
const faModifiers = /^fa-(spin|pulse|fw|lg|xs|sm|2x|3x|solid|regular|brands|beat|fade|flip|rotate|stack|inverse|solid)/
const faNames = [...faAll].filter(x => !faModifiers.test(x))
// theme presets, modes
const idx = read('index.html')
const themes = (idx.match(/const THEMES = \{[\s\S]*?\n\}/) || [''])[0].match(/^\s{2}[a-z]+:\s*\{/gm) || []
const tokens = read('css/tokens.css')
const props = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]))
// link order in index.html
const links = [...idx.matchAll(/<link[^>]+href="(css\/[^"]+)"/g)].map(m => m[1])
const linkLayers = links.map(l => LAYER(l))
const firstLegacyAfterUi = links.indexOf('css/style.css') > links.indexOf('css/ui.css')
// three.js dependants
const threeUsers = code.filter(f => /window\.THREE|three\.bundle|THREE\./.test(read(f)))
// legacy classes
const count = (re, files) => files.reduce((s, f) => s + (read(f).match(re) || []).length, 0)
const legacy = { 'tweak-card refs in css': count(/\.tweak-card/g, cssFiles), 'jx-N rules (inline-extract)': count(/\.jx-\d+/g, ['css/inline-extract.css']), 'makeCard( calls': count(/makeCard\(/g, ['index.html', ...jsFiles]) - 1, 'showPage( callers (files)': code.filter(f => /showPage\(/.test(read(f))).length, 'div/span onclick= attributes': count(/<(div|span|li|td)[^>]*\sonclick=/g, ['index.html', ...jsFiles]), 'jk root class users (js)': jsFiles.filter(f => /['"` ]jk[ '"`]/.test(read(f))).length }
// lang
const langFiles = fs.readdirSync(path.join(ROOT, 'js', 'lang')).length

const data = {
  date: new Date().toISOString().slice(0, 10),
  css: { files: cssFiles.length, lines: cssFiles.reduce((s, f) => s + lines(read(f)), 0), byLayer, perFile: Object.fromEntries(cssFiles.map(f => [f, lines(read(f))])) },
  links: { count: links.length, order: links, legacyLoadsAfterUi: firstLegacyAfterUi },
  tokens: { properties: props.size },
  hex: { cssOutsideTokens: hexCssTotal, cssByFile: hexCss, codeJsHtml: hexCodeTotal, codeByFile: hexCode },
  inlineStyle: { total: inlineTotal, byFile: inline },
  icons: { faReferences: faTotal, faDistinctNames: faNames.length },
  themes: { presets: themes.length },
  three: { users: threeUsers },
  legacy, langFiles,
  js: { files: jsFiles.length, lines: jsFiles.reduce((s, f) => s + lines(read(f)), 0), indexHtmlLines: lines(idx) },
}
if (process.argv.includes('--json')) { console.log(JSON.stringify(data, null, 1)); process.exit(0) }
const top = (o, n = 8) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} ${v}`).join(', ')
const out = []
out.push(`# Census of the visual layers (${data.date})`, '', 'Taken by `node tools/redesign/census.js`. The same script is re-run in Phase 6; the legacy rows must reach zero.', '')
out.push('## CSS', '', `${data.css.files} files, ${data.css.lines} lines, ${data.links.count} linked from index.html. Legacy loads after the 2.0 base: ${firstLegacyAfterUi ? '**yes** (style.css and pro.css win the cascade over ui.css)' : 'no'}.`, '', '| Layer | Files | Lines |', '|---|---|---|')
for (const [l, v] of Object.entries(byLayer)) out.push(`| ${l} | ${v.files} | ${v.lines} |`)
out.push('', `Largest: ${top(data.css.perFile, 8)}.`, '', '## Tokens, colours, inline styles, icons', '',
  `- Custom properties in tokens.css: ${data.tokens.properties}.`,
  `- Hex colours in CSS declarations outside tokens.css: **${hexCssTotal}** (${top(hexCss, 6)}).`,
  `- Six-digit hex in JS/HTML outside lang files: **${hexCodeTotal}** (${top(hexCode, 6)}).`,
  `- \`style="\` attributes in JS/HTML: **${inlineTotal}** (${top(inline, 6)}).`,
  `- Font Awesome class references: **${faTotal}**, ${faNames.length} distinct icon names.`,
  `- Theme presets in index.html THEMES: ${themes.length}.`, '', '## Legacy still alive', '')
for (const [k, v] of Object.entries(legacy)) out.push(`- ${k}: ${v}`)
out.push('', '## 3D rig', '', `Files that read \`THREE\`: ${threeUsers.join(', ') || 'none'}.`, '', '## Size of the renderer', '', `- ${data.js.files} JS files, ${data.js.lines} lines, plus index.html (${data.js.indexHtmlLines} lines); ${langFiles} language files.`)
console.log(out.join('\n'))
