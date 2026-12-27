'use strict'
// Large games that have not been played for a long time, from what Steam itself records. Jylli never deletes a game: the store's own
// uninstall is opened, so saves in the cloud, shared files and the library stay correct.
const path = require('path')
const realFs = require('fs')
const { DAY, j, find } = require('./common')
const { parseVdf } = require('../../games-registry')

const MIN_BYTES = 5 * 1073741824
const IDLE_DAYS = 90
const TOOLS = new Set(['228980'])   // Steamworks Common Redistributables

async function run({ disk, libraries = [], fs = realFs, now }) {
  const out = []
  for (const lib of libraries) {
    const apps = j(lib, 'steamapps')
    let names = []
    try { names = fs.readdirSync(apps).filter(n => /^appmanifest_\d+\.acf$/i.test(n)) } catch { continue }
    for (const n of names) {
      let s
      try { s = parseVdf(fs.readFileSync(j(apps, n), 'utf8')).AppState } catch { continue }
      if (!s || !s.appid || !s.installdir || TOOLS.has(String(s.appid))) continue
      const played = Number(s.LastPlayed || 0) * 1000, updated = Number(s.LastUpdated || 0) * 1000
      const since = played || updated
      if (!since || now - since < IDLE_DAYS * DAY) continue
      const dir = j(apps, 'common', path.win32.basename(s.installdir))
      const size = (await disk.size([dir]))[0]
      if (!size || size.bytes < MIN_BYTES) continue
      out.push(find('games', 'steam:' + s.appid, { name: s.name, detail: { appid: String(s.appid), played: played || null, idleDays: Math.floor((now - since) / DAY) }, bytes: size.bytes, files: size.files, paths: [dir], handling: 'external', lane: 'review' }))
    }
  }
  return out.sort((a, b) => b.bytes - a.bytes)
}

module.exports = { run, IDLE_DAYS, MIN_BYTES }
