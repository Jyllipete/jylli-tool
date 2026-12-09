'use strict'
// For every CSS rule that styles an icon through a trailing `i` selector (".x i", ".x > i"), adds the same selector for the inline svg
// icon (".x svg.j-ic", ".x > svg.j-ic"). Skips rules that use `i` as a bar (display:block / height / width set as a bar) and rules that already have a twin.
// Usage: node tools/redesign/icon-twins.js [--write] css/a.css css/b.css ...
const fs = require('fs')
const args = process.argv.slice(2), write = args.includes('--write'), files = args.filter(a => a !== '--write')
let total = 0
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8')
  const out = src.replace(/(?<=^|[}\n])()([^{}@\n][^{}@]*?)\{([^{}]*)\}/gm, (m, pre, sel, body) => {
    if (/svg\.j-ic|\.j-ic/.test(sel)) return m
    if (/display:\s*block/.test(body) && /(height|width)\s*:/.test(body)) return m // a bar drawn with <i>
    if (/font-style:\s*normal/.test(body)) return m // an <i> used as plain text
    const parts = sel.split(',').map(s => s.trim()).filter(Boolean)
    const add = []
    for (const p of parts) if (/(^|[\s>])i$/.test(p) && !/\bli\b$/.test(p)) add.push(p.replace(/(^|[\s>])i$/, '$1svg.j-ic'))
    if (!add.length) return m
    total++
    return pre + sel.replace(/\s+$/, '') + ', ' + add.join(', ') + ' {' + body + '}'
  })
  if (write && out !== src) fs.writeFileSync(f, out)
}
console.log(total + ' rules get an svg twin')
