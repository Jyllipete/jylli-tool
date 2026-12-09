'use strict'
// Replaces the numbered jx-N classes (css/inline-extract.css) with self-describing utility classes defined in css/jy-shell-utils.css:
//   .jx-26 { display:flex; align-items:center; gap:12px }  ->  .u-flex-ai-center-gap12
// Only classes that are actually used are kept. Usage: node tools/redesign/jx-to-utils.js [--write]
const fs = require('fs')
const write = process.argv.includes('--write')
const css = fs.readFileSync('css/inline-extract.css', 'utf8')
const hexToRgba = b => b.replace(/#([0-9a-f]{6})([0-9a-f]{2})?/gi, (m, h, a) => 'rgba(' + parseInt(h.slice(0, 2), 16) + ',' + parseInt(h.slice(2, 4), 16) + ',' + parseInt(h.slice(4), 16) + ',' + (a ? (parseInt(a, 16) / 255).toFixed(2) : 1) + ')').replace(/#([0-9a-f])([0-9a-f])([0-9a-f])/gi, (m, r, g, b2) => 'rgb(' + parseInt(r + r, 16) + ',' + parseInt(g + g, 16) + ',' + parseInt(b2 + b2, 16) + ')')
const rules = {}
for (const m of css.matchAll(/html body \.jx-(\d+)\s*\{([^}]*)\}/g)) rules[m[1]] = m[2].trim().replace(/;\s*$/, '')
const targets = ['index.html', 'js/stage.js']
const srcs = targets.map(f => fs.readFileSync(f, 'utf8'))
const used = new Set()
for (const s of srcs) for (const m of s.matchAll(/\bjx-(\d+)\b/g)) used.add(m[1])

const ABBR = { 'font-size': 'fs', 'font-weight': 'fw', color: 'c', 'margin-top': 'mt', 'margin-bottom': 'mb', 'margin-left': 'ml', 'margin-right': 'mr', margin: 'm', padding: 'p', 'padding-top': 'pt', 'padding-bottom': 'pb', 'padding-left': 'pl', 'padding-right': 'pr', display: 'd', 'align-items': 'ai', 'justify-content': 'jc', 'flex-direction': 'fd', 'flex-shrink': 'shrink', gap: 'gap', background: 'bg', border: 'b', 'border-color': 'bc', 'border-radius': 'br', 'text-align': 'ta', 'min-width': 'minw', 'max-width': 'maxw', width: 'w', height: 'h', 'line-height': 'lh', 'letter-spacing': 'ls', 'text-transform': 'tt', 'white-space': 'ws', 'flex-wrap': 'wrap', position: 'pos', overflow: 'ov', opacity: 'op', cursor: 'cur', 'overflow-wrap': 'ow', 'flex': 'flex' }
const slug = v => v.replace(/var\(--(?:c-)?([a-z-]+)\)/g, '$1').replace(/rgba?\([^)]*\)/g, 'rgba').replace(/[^a-z0-9.%-]+/gi, '').replace(/\./g, 'p').replace(/%/g, 'pct').replace(/^-/, 'n').toLowerCase()
const names = {}, byName = {}
for (const n of used) {
  const body = rules[n]
  if (body == null) { console.error('no rule for jx-' + n); continue }
  const decls = body.split(';').map(d => d.trim()).filter(Boolean).map(d => { const i = d.indexOf(':'); return [d.slice(0, i).trim(), d.slice(i + 1).trim()] })
  let name = 'u-' + decls.map(([p, v]) => (ABBR[p] || p.replace(/[^a-z]/g, '')) + slug(v)).join('-')
  if (name.length > 44) name = name.slice(0, 36) + '-' + Buffer.from(body).toString('base64').replace(/[^a-z0-9]/gi, '').slice(0, 6).toLowerCase()
  if (byName[name] && byName[name] !== body) name += '-' + n
  names[n] = name; byName[name] = body
}
let out = '/* Utility classes for shell markup. Generated from the old numbered jx-N classes by tools/redesign/jx-to-utils.js; the name says what the rule does.\n   "html body" keeps them above the legacy base rules, as the inline styles they replace were. */\n'
for (const [name, body] of Object.entries(byName)) out += 'html body .' + name + ' { ' + body + '; }\n'
console.log(used.size + ' classes used, ' + Object.keys(byName).length + ' utilities')
if (write) {
  fs.writeFileSync('css/jy-shell-utils.css', out)
  targets.forEach((f, i) => fs.writeFileSync(f, srcs[i].replace(/\bjx-(\d+)\b/g, (m, n) => names[n] || m)))
}
else console.log(out.split('\n').slice(0, 14).join('\n'))
