'use strict'
// Legacy stylesheets sized and placed icons through an <i> element (".nt-search i", ".x > i.fa"). Icons are now <svg class="j-ic">,
// so every rule whose selector ends in an <i> gets an svg twin: ".nt-search i" -> ".nt-search i, .nt-search svg.j-ic".
// The svg twin gets width/height 1.2em (the old glyph box) unless the rule already sets a width. Run once per file.
// Usage: node tools/redesign/alias-icon-rules.js [--write] css/a.css ...
const fs = require('fs')
const write = process.argv.includes('--write')
const files = process.argv.slice(2).filter(a => !a.startsWith('--'))
let total = 0
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8')
  let n = 0
  // simple top-level and @media-nested rules: selector list { body }
  const out = src.replace(/(^|[}\n;{])([ \t]*)([^{}@\n/][^{}]*?)\{([^{}]*)\}/g, (m, pre, ws, sel, body) => {
    if (/^\s*[0-9.]+%|^\s*(from|to)\s*$/.test(sel)) return m   // keyframe steps
    const parts = sel.split(',').map(s => s.trim()).filter(Boolean)
    const add = []
    for (const p of parts) {
      const mm = /^(.*?[\s>+~])i(?:\.fa[a-z-]*|\.spin)?((?::[a-z-]+(?:\([^)]*\))?)*)$/.exec(p)
      if (!mm || /\bsvg\b/.test(p)) continue
      add.push(mm[1] + 'svg.j-ic' + mm[2])
    }
    if (!add.length) return m
    n++
    const sized = /(^|[;\s])(width|inline-size)\s*:/.test(body)
    const twin = add.join(', ')
    const rule = pre + ws + parts.join(', ') + ', ' + twin + ' {' + body + '}'
    return sized ? rule : rule + '\n' + ws + twin + ' { width: 1.2em; height: 1.2em; }'
  })
  total += n
  if (n) console.log(f + ': ' + n)
  if (write && n) fs.writeFileSync(f, out)
}
console.log('rules aliased ' + total)
