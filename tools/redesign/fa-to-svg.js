'use strict'
// Codemod: <i class="fa fa-name"></i> inside JS strings and templates -> JylliIcons.svg('name').
// Usage: node tools/redesign/fa-to-svg.js [--write] file...
// A small lexer decides where each match sits (template text, single or double quoted string) so the replacement fits that spot;
// in a template tagged html`...` the call is wrapped in raw(). Elements with other attributes, or with a computed class, are
// left alone and listed. Check every changed file with node --check, then run the tests.
const fs = require('fs')
const write = process.argv.includes('--write')
const files = process.argv.slice(2).filter(a => !a.startsWith('--'))

// ctx[i]: 'c' code/comment, 's' single quote, 'd' double quote, 't' template text; tag[i]: true when inside an html`` template
function lex(src) {
  const ctx = new Array(src.length).fill('c'), tag = new Array(src.length).fill(false)
  const stack = []   // 'tpl' (with html flag) or 'brace' for ${ } nesting
  let i = 0, mode = 'c', cur = null
  const isHtmlTag = at => /\bhtml\s*$/.test(src.slice(Math.max(0, at - 12), at))
  while (i < src.length) {
    const ch = src[i], nx = src[i + 1]
    if (mode === 'c') {
      if (ch === '/' && nx === '/') { while (i < src.length && src[i] !== '\n') i++; continue }
      if (ch === '/' && nx === '*') { const j = src.indexOf('*/', i + 2); i = j < 0 ? src.length : j + 2; continue }
      if (ch === "'") { mode = 's'; ctx[i] = 'c'; i++; continue }
      if (ch === '"') { mode = 'd'; i++; continue }
      if (ch === '`') { stack.push({ k: 'tpl', html: isHtmlTag(i) }); mode = 't'; i++; continue }
      if (ch === '{') { stack.push({ k: 'brace' }); i++; continue }
      if (ch === '}') {
        const top = stack[stack.length - 1]
        if (top && top.k === 'brace') { stack.pop(); i++; continue }
        if (top && top.k === 'expr') { stack.pop(); mode = 't'; i++; continue }
        i++; continue
      }
      if (ch === '/' && /[=(,:;!&|?{}\[]\s*$/.test(src.slice(Math.max(0, i - 6), i))) {   // regex literal
        let j = i + 1, cls = false
        while (j < src.length && src[j] !== '\n') { if (src[j] === '\\') { j += 2; continue } if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; else if (src[j] === '/' && !cls) break; j++ }
        i = j + 1; continue
      }
      i++; continue
    }
    if (mode === 's' || mode === 'd') {
      const q = mode === 's' ? "'" : '"'
      ctx[i] = mode
      if (ch === '\\') { ctx[i + 1] = mode; i += 2; continue }
      if (ch === q) { mode = 'c'; ctx[i] = 'c'; i++; continue }
      i++; continue
    }
    if (mode === 't') {
      const top = [...stack].reverse().find(s => s.k === 'tpl')
      ctx[i] = 't'; tag[i] = !!(top && top.html)
      if (ch === '\\') { ctx[i + 1] = 't'; tag[i + 1] = tag[i]; i += 2; continue }
      if (ch === '`') { stack.splice(stack.lastIndexOf(top), stack.length); mode = 'c'; ctx[i] = 'c'; i++; continue }
      if (ch === '$' && nx === '{') { stack.push({ k: 'expr' }); mode = 'c'; i += 2; continue }
      i++; continue
    }
  }
  return { ctx, tag }
}

const ICON_WORD = /^(fa|fas|far|fa-solid|fa-regular|fa-fw)$/
const RE_STATIC = /<i class="([^"$<>]*)"(?: aria-hidden="true")?><\/i>/g
const RE_DYN = /<i class="(?:fa|fas) fa-\$\{((?:[^`{}]|\{[^`{}]*\})*)\}"(?: aria-hidden="true")?><\/i>/g

function convert(src) {
  const { ctx, tag } = lex(src)
  const edits = []
  let m
  RE_STATIC.lastIndex = 0
  while ((m = RE_STATIC.exec(src))) {
    const toks = m[1].split(/\s+/).filter(Boolean)
    if (!toks.some(t => ICON_WORD.test(t))) continue
    const named = toks.filter(t => /^fa-[a-z0-9-]+$/.test(t) && !ICON_WORD.test(t) && t !== 'fa-spin' && !/^fa-(lg|sm|xs|2x|3x|1x|xl)$/.test(t))
    if (named.length !== 1) continue
    const extra = toks.filter(t => !ICON_WORD.test(t) && t !== named[0] && !/^fa-(lg|sm|xs|2x|3x|1x|xl)$/.test(t)).map(t => (t === 'fa-spin' ? 'j-spin' : t))
    const name = named[0].slice(3)
    const opt = extra.length ? `, { cls: '${extra.join(' ')}' }` : ''
    edits.push({ at: m.index, end: m.index + m[0].length, name: `'${name}'`, opt })
  }
  RE_DYN.lastIndex = 0
  while ((m = RE_DYN.exec(src))) edits.push({ at: m.index, end: m.index + m[0].length, name: m[1], opt: '', dyn: true })
  let out = src, n = 0
  const left = []
  edits.sort((a, b) => b.at - a.at)
  for (const e of edits) {
    const c = ctx[e.at], call = `JylliIcons.svg(${e.name}${e.opt})`
    let rep
    if (c === 't') rep = tag[e.at] ? '${raw(' + call + ')}' : '${' + call + '}'
    else if (c === 's' && !e.dyn) rep = "' + " + call + " + '"
    else if (c === 's' && e.dyn) rep = "' + " + call + " + '"
    else if (c === 'd') rep = '" + ' + call.replace(/'/g, "'") + ' + "'
    else { left.push(src.slice(e.at, e.end)); continue }
    out = out.slice(0, e.at) + rep + out.slice(e.end); n++
  }
  return { out, n, left }
}

let total = 0
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8')
  const { out, n, left } = convert(src)
  const remain = (out.match(/\bfa-[a-z0-9]+(?:-[a-z0-9]+)*/g) || []).length
  if (n || remain) console.log(`${f}: ${n} converted, ${remain} fa- tokens left${left.length ? ', unplaceable ' + left.length : ''}`)
  total += n
  if (write && n) fs.writeFileSync(f, out)
}
console.log('total converted ' + total)
