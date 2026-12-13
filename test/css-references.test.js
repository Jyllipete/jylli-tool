'use strict'
// Guards against rules that go missing without any syntax error:
// 1. a var(--x) with no fallback whose --x is defined nowhere (the declaration silently becomes invalid), and
// 2. a class family built in JS from a prefix ("sd-c" + n) that no stylesheet styles any more
//    (the CSS purge once deleted .sd-c0..5 because the full class name never appears in the sources).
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
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '')
const cssFiles = walk(path.join(root, 'css'), '.css')
const css = cssFiles.map(f => strip(fs.readFileSync(f, 'utf8'))).join('\n')
const srcFiles = [...walk(path.join(root, 'js'), '.js'), ...fs.readdirSync(root).filter(f => f.endsWith('.html') && !/^design-/.test(f)).map(f => path.join(root, f))]
const sources = srcFiles.map(f => [path.relative(root, f), fs.readFileSync(f, 'utf8')])
const everything = css + '\n' + sources.map(([, t]) => t).join('\n')

test('every var(--x) without a fallback is defined somewhere', () => {
  const defined = new Set()
  for (const m of everything.matchAll(/(--[A-Za-z0-9_-]+)\s*:/g)) defined.add(m[1])
  for (const m of everything.matchAll(/setProperty\(\s*["'`](--[\w-]+)/g)) defined.add(m[1])
  const bad = new Map()
  for (const [name, text] of [['css', css], ...sources]) {
    for (const m of text.matchAll(/var\(\s*(--[A-Za-z0-9_-]+)\s*([,)])/g)) {
      if (m[2] === ',' || defined.has(m[1])) continue
      if (!bad.has(m[1])) bad.set(m[1], name)
    }
  }
  assert.deepStrictEqual([...bad], [], 'undefined CSS variables used without a fallback: ' + [...bad.keys()].join(', '))
})

// Coarse on purpose: it only notices a family with no rule at all (any ".<prefix>..." selector satisfies it).
test('every class family built from a prefix in JS still has a rule', () => {
  const families = new Map()
  for (const [name, text] of sources) {
    // class="a b sd-c${n}"  and  'sd-c' + n  /  "sd-c" + n
    for (const m of text.matchAll(/class="[^"]*?(?:^|\s)([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\$\{/g)) families.set(m[1], name)
    for (const m of text.matchAll(/class="[^"]*\$\{[^}]*'([a-z][a-z0-9]*(?:-[a-z0-9]+)*)'\s*\+/g)) families.set(m[1], name)
  }
  const missing = []
  for (const [prefix, name] of families) {
    const re = new RegExp('\\.' + prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    if (!re.test(css)) missing.push(`${prefix}* (built in ${name})`)
  }
  assert.deepStrictEqual(missing, [], 'dynamic class families with no stylesheet rule: ' + missing.join('; '))
})
