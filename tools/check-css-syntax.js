'use strict'
// Fails on CSS that a browser would silently drop: a stray comment closer, an unclosed comment, unbalanced braces.
// (A lost comment opener once turned the first rule of css/boot.css into an invalid selector and broke the loading screen.)
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..')

function problems(src) {
  const out = []
  let inComment = false, depth = 0, line = 1, commentLine = 0, quote = null
  for (let i = 0; i < src.length; i++) {
    const c = src[i], n = src[i + 1]
    if (c === '\n') line++
    if (inComment) { if (c === '*' && n === '/') { inComment = false; i++ } continue }
    if (quote) { if (c === '\\') i++; else if (c === quote || c === '\n') quote = null; continue }
    if (c === '/' && n === '*') { inComment = true; commentLine = line; i++; continue }
    if (c === '*' && n === '/') { out.push(`stray "*/" at line ${line}`); i++; continue }
    if (c === '"' || c === "'") { quote = c; continue }
    if (c === '{') depth++
    else if (c === '}') { depth--; if (depth < 0) { out.push(`extra "}" at line ${line}`); depth = 0 } }
  }
  if (inComment) out.push(`comment opened at line ${commentLine} never closed`)
  if (depth > 0) out.push(`${depth} unclosed "{"`)
  return out
}

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, acc)
    else if (e.name.endsWith('.css')) acc.push(p)
  }
  return acc
}

function scan() {
  const bad = []
  const files = walk(path.join(root, 'css')).map(f => ({ f, src: fs.readFileSync(f, 'utf8') }))
  for (const h of fs.readdirSync(root).filter(f => f.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(root, h), 'utf8')
    for (const m of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) files.push({ f: path.join(root, h), src: m[1] })
  }
  for (const { f, src } of files) for (const p of problems(src)) bad.push(`${path.relative(root, f)}: ${p}`)
  return { bad, count: files.length }
}

module.exports = { problems, scan }

if (require.main === module) {
  const { bad, count } = scan()
  if (bad.length) { console.error('CSS syntax problems:\n  ' + bad.join('\n  ')); process.exit(1) }
  console.log(`css syntax ok (${count} stylesheets)`)
}
