'use strict'
// Every role="switch" button written as class="<fam>-sw" must contain a knob the stylesheets actually draw.
// (nt-sw switches once shipped with a bare <i> that no rule styled: a pill with no knob.)
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..')

function walk(dir, ext, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, ext, acc)
    else if (e.name.endsWith(ext)) acc.push(p)
  }
  return acc
}

const css = walk(path.join(root, 'css'), '.css').map(f => fs.readFileSync(f, 'utf8')).join('\n')
const sources = [...walk(path.join(root, 'js'), '.js'), ...fs.readdirSync(root).filter(f => f.endsWith('.html') && !/^design-/.test(f)).map(f => path.join(root, f))]

// the index just past the ">" that closes the tag opened at `from`, skipping ${...} interpolations and quotes
function tagEnd(s, from) {
  let depth = 0
  for (let i = from; i < s.length; i++) {
    const c = s[i]
    if (c === '$' && s[i + 1] === '{') { depth++; i++; continue }
    if (depth) { if (c === '{') depth++; else if (c === '}') depth--; continue }
    if (c === '>') return i + 1
  }
  return -1
}

function switches() {
  const found = []
  for (const file of sources) {
    const src = fs.readFileSync(file, 'utf8')
    for (const m of src.matchAll(/class="([a-z]+)-sw(?:[\s"$])/g)) {
      const open = src.lastIndexOf('<', m.index)
      if (!/^<button\b/.test(src.slice(open, open + 8))) continue
      const end = tagEnd(src, m.index)
      if (end < 0) continue
      const inner = /^\s*(?:<(\w+)([^>]*)>)?/.exec(src.slice(end, end + 200))
      found.push({ file: path.relative(root, file), line: src.slice(0, m.index).split('\n').length, fam: m[1], tag: inner[1] || null, attrs: inner[2] || '' })
    }
  }
  return found
}

function drawn({ fam, tag, attrs }) {
  if (tag === 'span' || tag === 'i') {
    const cls = /class="([^"]+)"/.exec(attrs)
    if (cls) return cls[1].split(/\s+/).some(c => new RegExp('\\.' + c + '(?![\\w-])').test(css))
    if (tag === 'i') return new RegExp('\\.' + fam + '-sw\\s+i\\b').test(css)
    return false
  }
  if (tag === 'svg') return new RegExp('\\.' + fam + '-sw\\s+svg').test(css)
  return new RegExp('\\.' + fam + '-sw::(?:after|before)').test(css)
}

test('there are switches to check', () => { assert.ok(switches().length >= 15) })

test('every switch has a knob the stylesheets draw', () => {
  const bad = switches().filter(s => !drawn(s)).map(s => `${s.file}:${s.line} ${s.fam}-sw knob <${s.tag || 'none'}${s.attrs.trim() ? ' ' + s.attrs.trim() : ''}> has no CSS rule`)
  assert.deepStrictEqual(bad, [])
})
