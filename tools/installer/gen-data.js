'use strict'
// Writes the data the installer embeds, read from the app's own sources so the two cannot drift:
//   A <name> <#hex>            theme accents (js/theme-sync.js)
//   V <version> <date>         a release, newest first (WHATS_NEW in main.js)
//   I <lang> <kind> <text>     one release item of the release above
// Tab separated. Usage: node gen-data.js <repo root> <output file>
const fs = require('fs')
const path = require('path')
const vm = require('vm')

const KINDS = { New: 'new', Uusi: 'new', Improved: 'improved', Parannus: 'improved', Fix: 'fix', Korjaus: 'fix', Security: 'security', Tietoturva: 'security' }
const clean = s => String(s).replace(/[\t\r\n]+/g, ' ').trim()

function releases(mainSource) {
  const src = mainSource.replace(/\r\n/g, '\n')
  const start = src.indexOf('const WHATS_NEW = [')
  const end = start < 0 ? -1 : src.indexOf('\n]\n', start)
  if (end < 0) throw new Error('WHATS_NEW not found in main.js')
  return vm.runInNewContext(src.slice(start, end + 2) + '\n;WHATS_NEW')
}

function accents(themeSource) {
  const m = /const ACCENTS = \{([^}]*)\}/.exec(themeSource)
  if (!m) throw new Error('ACCENTS not found in js/theme-sync.js')
  return [...m[1].matchAll(/(\w+):\s*'(#[0-9a-fA-F]{6})'/g)].map(x => [x[1], x[2]])
}

function item(lang, raw) {
  const text = clean(raw)
  const m = /^(\S+)\s+[—–-]\s+(.*)$/.exec(text)
  const kind = m && KINDS[m[1]]
  return ['I', lang, kind || '', kind ? m[2] : text].join('\t')
}

function build(mainSource, themeSource) {
  const out = accents(themeSource).map(([n, hex]) => ['A', n, hex].join('\t'))
  for (const r of releases(mainSource)) {
    out.push(['V', clean(r.version), clean(r.date || '')].join('\t'))
    for (const t of r.items || []) out.push(item('en', t))
    for (const t of r.items_fi || []) out.push(item('fi', t))
  }
  return out.join('\n') + '\n'
}

module.exports = { build }

if (require.main === module) {
  const [root, outFile] = process.argv.slice(2)
  if (!root || !outFile) throw new Error('usage: node gen-data.js <repo root> <output file>')
  const read = f => fs.readFileSync(path.join(root, f), 'utf8')
  const text = build(read('main.js'), read('js/theme-sync.js'))
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, text, 'utf8')
  const version = JSON.parse(read('package.json')).version
  if (!text.includes('\nV\t' + version + '\t')) console.warn(`warning: no WHATS_NEW entry for ${version}; the update page will not list changes`)
}
