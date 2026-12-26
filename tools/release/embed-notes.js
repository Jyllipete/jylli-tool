'use strict'
// Puts the release notes into dist/latest.yml (one extra line, `jylliNotes`), so an installed app can show what a version it does
// not have yet changes. electron-updater passes unknown keys through; the app reads them with update-state.notes(). The file is
// already uploaded with every release. Usage: node tools/release/embed-notes.js [latest.yml]
const fs = require('fs')
const path = require('path')
const { releases } = require('../installer/gen-data')
const U = require('../../lib/settings/update-state')

const COUNT = 6

function embed(yml, mainSource, version) {
  const all = releases(mainSource)
  if (all[0]?.version !== version) throw new Error(`WHATS_NEW starts at ${all[0]?.version}, not at ${version}`)
  // the newest releases that fit: the app refuses a longer line
  let list = all.slice(0, COUNT)
  while (list.length > 1 && JSON.stringify(list).length > U.NOTE_LIMIT.json) list = list.slice(0, -1)
  const line = 'jylliNotes: ' + JSON.stringify(list)   // JSON is valid YAML flow syntax
  const kept = yml.split(/\r?\n/).filter(l => l && !l.startsWith('jylliNotes:'))
  return kept.concat(line).join('\n') + '\n'
}

module.exports = { embed, COUNT }

if (require.main === module) {
  const root = path.join(__dirname, '..', '..')
  const file = process.argv[2] || path.join(root, 'dist', 'latest.yml')
  const read = f => fs.readFileSync(f, 'utf8')
  const version = /^version:\s*['"]?([\d.]+)/m.exec(read(file))?.[1]
  fs.writeFileSync(file, embed(read(file), read(path.join(root, 'main.js')), version), 'utf8')
  console.log(`release notes added to ${file}`)
}
