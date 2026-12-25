'use strict'
// Pictures found on this PC for games and programs that have no shipped art (lib/art/catalog.js): the icon inside the program's own file,
// an Xbox game's own logo files, and the file behind a running process name. Nothing is downloaded. While a game runs only what is already
// cached is answered. Everything is injected, so tests run on a fake PC.
const nodeFs = require('fs')
const path = require('path')
const { readIcon, localFile } = require('./exe-icon')

const CACHE = 400, AT_ONCE = 4, PATHS_TTL = 60000
const XBOX_LOGOS = ['Square480x480Logo', 'Square310x310Logo', 'Square150x150Logo', 'StoreLogo', 'Square44x44Logo']

const stem = n => String(n || '').replace(/#\d+$/, '').replace(/\.exe$/i, '').trim().toLowerCase()

/** A DisplayIcon value from the uninstall list ('"C:\x\app.exe",0') -> the file, or null. */
function iconPath(value) {
  const s = String(value || '').trim().replace(/,\s*-?\d+$/, '').replace(/^"|"$/g, '').trim()
  return localFile(s) ? s : null
}

/**
 * fs: node fs. gameRunning(): true pauses new reads. listProcesses(): Promise<[{ Name, Path }]> of the running programs.
 */
function createArt({ fs = nodeFs, gameRunning = () => false, listProcesses = async () => [], now = Date.now } = {}) {
  const cache = new Map()   // key -> { stamp, value }
  let active = 0
  const waiting = []
  const slot = async fn => {
    if (active >= AT_ONCE) await new Promise(resolve => waiting.push(resolve))
    active++
    try { return await fn() } finally { active--; const next = waiting.shift(); if (next) next() }
  }
  const keep = (key, stamp, value) => {
    cache.delete(key); cache.set(key, { stamp, value })
    if (cache.size > CACHE) cache.delete(cache.keys().next().value)
    return value
  }

  /** The icon of a program file, re-read only when the file changed. */
  async function icon(file) {
    if (!localFile(file)) return null
    const key = file.toLowerCase(), hit = cache.get(key)
    if (gameRunning()) return hit ? hit.value : null
    let stamp
    try { const s = await fs.promises.stat(file); stamp = s.mtimeMs + ':' + s.size } catch { return null }
    if (hit && hit.stamp === stamp) return hit.value
    return slot(async () => keep(key, stamp, await readIcon(file, fs)))
  }

  /** An Xbox / Store game's own logo (MicrosoftGame.config ShellVisuals), largest first. */
  async function xboxLogo(install) {
    if (typeof install !== 'string' || !/^[A-Za-z]:\\/.test(install)) return null
    const key = 'xbox:' + install.toLowerCase(), hit = cache.get(key)
    if (hit || gameRunning()) return hit ? hit.value : null
    let value = null
    try {
      const config = await fs.promises.readFile(path.win32.join(install, 'MicrosoftGame.config'), 'utf8')
      for (const name of XBOX_LOGOS) {
        const m = new RegExp('\\b' + name + '="([^"]+\\.png)"', 'i').exec(config)
        if (!m) continue
        const file = path.win32.join(install, m[1])
        if (!file.toLowerCase().startsWith(path.win32.normalize(install).toLowerCase().replace(/\\?$/, '\\'))) continue
        try {
          const b = await fs.promises.readFile(file)
          if (b.length > 24 && b.length <= 1024 * 1024) { value = { url: 'data:image/png;base64,' + b.toString('base64'), size: b.readUInt32BE(16) }; break }
        } catch { /* named in the config, not on disk */ }
      }
    } catch { /* no config: not an Xbox game folder */ }
    return keep(key, '', value)
  }

  let paths = new Map(), pathsAt = 0, listing = null
  /** The file behind each running process name, listed at most once a minute. */
  async function pathOf(name) {
    const s = stem(name)
    if (!s) return null
    if (!paths.has(s) && !gameRunning() && now() - pathsAt > PATHS_TTL) {
      listing = listing || Promise.resolve().then(listProcesses).then(list => {
        for (const p of list || []) if (p && p.Path) paths.set(stem(p.Name), String(p.Path))
      }).catch(() => {}).finally(() => { pathsAt = now(); listing = null })
    }
    if (listing) await listing
    return paths.get(s) || null
  }
  const processIcon = async name => { const p = await pathOf(name); return p ? icon(p) : null }

  return { icon, xboxLogo, pathOf, processIcon }
}

module.exports = { createArt, iconPath, stem, AT_ONCE, CACHE }
