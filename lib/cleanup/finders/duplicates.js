'use strict'
// Byte-identical files in the user's own folders. The scanner compares whole contents; before anything goes to the Recycle Bin the copies
// are read and compared again, and at least one of each set must remain.
const path = require('path')
const realFs = require('fs')
const crypto = require('crypto')
const { j, lc, within } = require('./common')
const exclude = require('../exclude')

const SKIP = ['node_modules', '.git', '.svn', '$RECYCLE.BIN', 'AppData', '.venv', 'venv', 'steamapps', '__pycache__', '.gradle', '.nuget']
const FOLDERS = ['Documents', 'Downloads', 'Pictures', 'Videos', 'Music', 'Desktop']
const userFolders = env => (env.USERPROFILE ? [...FOLDERS.map(n => j(env.USERPROFILE, n)), ...FOLDERS.map(n => j(env.USERPROFILE, 'OneDrive', n))] : [])

/** -> { groups: [{ bytes, waste, files: [{ path }] }], partial } */
async function search({ disk, env, excluded = [] }, o = {}, onTick) {
  const under = (o.under && o.under.length ? o.under : userFolders(env))
  const r = await disk.dupes(under, { min: o.min || 5 * 1048576, max: o.max || 100, skip: SKIP }, onTick)
  const groups = r.groups.map(g => ({ bytes: g.bytes, paths: g.paths.filter(p => !exclude.covers(excluded, p)) }))
    .filter(g => g.paths.length > 1).map(g => ({ bytes: g.bytes, waste: g.bytes * (g.paths.length - 1), paths: g.paths.sort((a, b) => a.length - b.length) }))
  return { groups: groups.sort((a, b) => b.waste - a.waste), partial: r.partial }
}

const hashFile = (fs, p) => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha256')
  fs.createReadStream(p).on('error', reject).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex')))
})

/**
 * groups = the last search; wanted = paths the user ticked. trash(path) sends one file to the Recycle Bin.
 * A path that was not part of the search is ignored. A set that would lose every copy keeps all of them.
 */
async function remove({ fs = realFs, env, excluded = [] }, groups, wanted, trash) {
  const pick = new Set((wanted || []).map(lc))
  const out = { removed: [], freed: 0, refused: [] }
  for (const g of groups) {
    const gone = g.paths.filter(p => pick.has(lc(p)))
    if (!gone.length) continue
    const keep = g.paths.filter(p => !pick.has(lc(p)))
    let original = null
    for (const k of keep) {
      const st = await fs.promises.lstat(k).catch(() => null)
      if (st && st.isFile() && st.size === g.bytes) { try { original = { path: k, hash: await hashFile(fs, k), ino: st.ino, dev: st.dev }; break } catch { /* try the next one */ } }
    }
    for (const p of gone) {
      const st = await fs.promises.lstat(p).catch(() => null)
      const mine = userFolders(env).some(r => within(r, p))
      let same = false
      // two names for one file (hard link) would free nothing and is left alone
      if (original && st && st.isFile() && !st.isSymbolicLink() && mine && !exclude.covers(excluded, p) && !(st.ino && st.ino === original.ino && st.dev === original.dev)) {
        try { same = await hashFile(fs, p) === original.hash } catch { same = false }
      }
      if (!same) { out.refused.push(path.win32.resolve(p)); continue }
      try { await trash(p); out.removed.push(p); out.freed += g.bytes } catch { out.refused.push(p) }
    }
  }
  return out
}

module.exports = { search, remove, userFolders, SKIP }
