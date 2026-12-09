'use strict'
// Splits css/style.css and css/pro.css into concern files, keeping source order inside each file, so the two legacy sheets can be deleted.
// Usage: node tools/redesign/split-legacy.js [--write]   (prints the split; --write emits css/jy-core.css, jy-dialogs.css, jy-forms.css)
const fs = require('fs')
const write = process.argv.includes('--write')

function blocks(src) {
  const out = []
  let i = 0, depth = 0, start = 0, inStr = null
  while (i < src.length) {
    const c = src[i]
    if (inStr) { if (c === '\\') i++; else if (c === inStr) inStr = null }
    else if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); const j = e < 0 ? src.length : e + 2; if (depth === 0 && !src.slice(start, i).trim()) { start = j } ; i = j; continue }
    else if (c === '"' || c === "'") inStr = c
    else if (c === '{') depth++
    else if (c === '}') { depth--; if (depth === 0) { out.push(src.slice(start, i + 1).trim()); start = i + 1 } }
    else if (c === ';' && depth === 0) { out.push(src.slice(start, i + 1).trim()); start = i + 1 }
    i++
  }
  return out.filter(Boolean)
}
const DIALOGS = /toast|modal|overlay|banner|update-|cmd-|palette|debug-console|log-line|log-dot|db-panel|tip-|confirm|bpm-|wn-|lang-picker|session-coach|av-tip|arrival|dialog|popover|tooltip|menu|drawer|sheet|shortcut/i
const FORMS = /\.btn|toggle|slider|pill-|input|select|textarea|checkbox|switch|badge|chip|tag\b|tc-|tweak-|form-|field|search|kbd|progress-bar|\.seg/i
function target(b) {
  const sel = b.startsWith('@') ? b.slice(0, 400) : b.slice(0, b.indexOf('{'))
  if (/^@(keyframes|font-face|import|charset)/.test(b)) return 'core'
  if (b.startsWith('@media')) { const first = (b.match(/\{\s*([^{}]+)\{/) || [])[1] || ''; return DIALOGS.test(first) ? 'dialogs' : FORMS.test(first) ? 'forms' : 'core' }
  const first = sel.split(',')[0]
  if (/^\s*(\*|:root|html|body)\b/.test(first)) return 'core'
  if (DIALOGS.test(first)) return 'dialogs'
  if (FORMS.test(first)) return 'forms'
  return 'core'
}
const files = ['css/style.css', 'css/pro.css']
const parts = { core: [], dialogs: [], forms: [] }
for (const f of files) for (const b of blocks(fs.readFileSync(f, 'utf8'))) parts[target(b)].push(b)
const HEAD = {
  core: '/* Base: reset, bridge variables, document layout, shell panes, cards and page scaffolding. Split out of the retired legacy sheets by tools/redesign/split-legacy.js. */',
  dialogs: '/* Dialogs and floating layers: modals, overlays, banners, toasts, command palette, debug console, tips. Split out of the retired legacy sheets. */',
  forms: '/* Controls: buttons, toggles, sliders, inputs, badges, pills, tweak rows. Split out of the retired legacy sheets. */'
}
for (const k of Object.keys(parts)) console.log(k, parts[k].length, 'blocks', parts[k].join('\n').length, 'bytes')
if (write) for (const k of Object.keys(parts)) fs.writeFileSync('css/jy-' + k + '.css', HEAD[k] + '\n' + parts[k].join('\n') + '\n')
