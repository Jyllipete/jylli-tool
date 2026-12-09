'use strict'
// Removes rules from the legacy stylesheets whose class or id appears nowhere in the app's HTML or JS (static dead code).
// A name built at run time ('pre-' + x, `pre-${x}`) counts as used when its prefix up to the last dash is followed by a quote or ${.
// Selectors in a list are judged one by one; a rule with no live selector goes. @keyframes go when nothing names them.
// Usage: node tools/redesign/purge-css.js [--write] css/style.css css/pro.css ...
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..', '..')
const write = process.argv.includes('--write')
const files = process.argv.slice(2).filter(a => !a.startsWith('--'))

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', 'docs', 'preview-out', 'release', '.git', '.claude', 'tools'].includes(e.name)) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(js|html)$/.test(e.name)) out.push(p)
  }
  return out
}
const srcFiles = walk(root, []).concat(walk(path.join(root, 'tools', 'ui-preview'), []).filter(f => false))
let SRC = srcFiles.map(f => fs.readFileSync(f, 'utf8')).join('\n')
// css files contribute names too when a name is written in another stylesheet's :is()/:has() of a live rule: not needed, JS decides

const cache = new Map()
function alive(tok) {
  if (cache.has(tok)) return cache.get(tok)
  let ok = SRC.includes(tok)
  if (!ok) {
    const i = tok.lastIndexOf('-')
    if (i > 0) {
      const pre = tok.slice(0, i + 1)
      let at = SRC.indexOf(pre)
      while (at >= 0 && !ok) {
        const nx = SRC.slice(at + pre.length, at + pre.length + 2)
        if (/^['"`]/.test(nx) || nx === '${') ok = true
        at = SRC.indexOf(pre, at + 1)
      }
    }
  }
  cache.set(tok, ok)
  return ok
}

// split a stylesheet into top-level chunks: comments, rules, at-rules (with nested content)
function chunks(css) {
  const out = []
  let i = 0
  while (i < css.length) {
    if (css.startsWith('/*', i)) { const j = css.indexOf('*/', i) + 2; out.push({ t: 'c', s: css.slice(i, j) }); i = j; continue }
    if (/\s/.test(css[i])) { let j = i; while (j < css.length && /\s/.test(css[j])) j++; out.push({ t: 'w', s: css.slice(i, j) }); i = j; continue }
    let j = i, depth = 0, inStr = null
    for (; j < css.length; j++) {
      const ch = css[j]
      if (inStr) { if (ch === inStr && css[j - 1] !== '\\') inStr = null; continue }
      if (ch === '"' || ch === "'") { inStr = ch; continue }
      if (css.startsWith('/*', j)) { j = css.indexOf('*/', j) + 1; continue }
      if (ch === '{') depth++
      else if (ch === '}') { depth--; if (depth === 0) { j++; break } }
      else if (ch === ';' && depth === 0) { j++; break }
    }
    out.push({ t: 'r', s: css.slice(i, j) })
    i = j
  }
  return out
}
function splitSel(sel) {
  const parts = []; let d = 0, cur = ''
  for (const ch of sel) { if (ch === '(' || ch === '[') d++; else if (ch === ')' || ch === ']') d--; if (ch === ',' && d === 0) { parts.push(cur); cur = '' } else cur += ch }
  parts.push(cur); return parts
}
function names(sel) {
  const s = sel.replace(/\[[^\]]*\]/g, '').replace(/::?[a-z-]+\([^)]*\)/gi, m => (/^:(is|not|where|has)/i.test(m) ? m : ''))
  return [...s.matchAll(/[.#]([A-Za-z_][\w-]*)/g)].map(m => m[1])
}
const stat = { rules: 0, dropped: 0, bytesBefore: 0, bytesAfter: 0 }
function purge(css, keyframesUsed) {
  return chunks(css).map(c => {
    if (c.t !== 'r') return c.s
    const brace = c.s.indexOf('{')
    if (brace < 0) return c.s
    const head = c.s.slice(0, brace).trim(), body = c.s.slice(brace + 1, c.s.lastIndexOf('}'))
    if (head.startsWith('@')) {
      if (/^@keyframes|^@-webkit-keyframes/.test(head)) { const n = head.split(/\s+/)[1]; return keyframesUsed.has(n) ? c.s : (stat.dropped++, '') }
      if (/^@(media|supports|container|layer)/.test(head)) { const inner = purge(body, keyframesUsed); return inner.trim() ? head + ' {' + inner + '}' : (stat.dropped++, '') }
      return c.s
    }
    stat.rules++
    const keep = splitSel(head).filter(sel => names(sel).every(alive))
    if (!keep.length) { stat.dropped++; return '' }
    if (keep.length === splitSel(head).length) return c.s
    stat.dropped++
    return keep.map(s => s.trim()).join(', ') + ' {' + body + '}'
  }).join('')
}

for (const f of files) {
  const file = path.join(root, f)
  let css = fs.readFileSync(file, 'utf8')
  stat.bytesBefore += css.length
  // animation names still referenced after the purge
  const allCss = fs.readdirSync(path.join(root, 'css')).map(n => fs.readFileSync(path.join(root, 'css', n), 'utf8')).join('\n')
  const used = new Set([...(allCss + SRC).matchAll(/animation(?:-name)?\s*:\s*([^;}]*)/g)].flatMap(m => m[1].split(/[\s,]+/)).filter(Boolean))
  const out = purge(css, used).replace(/\n{3,}/g, '\n\n')
  stat.bytesAfter += out.length
  console.log(f + ': ' + css.length + ' -> ' + out.length + ' bytes')
  if (write) fs.writeFileSync(file, out)
}
console.log('rules seen ' + stat.rules + ', removed (rules, selectors, keyframes) ' + stat.dropped)
