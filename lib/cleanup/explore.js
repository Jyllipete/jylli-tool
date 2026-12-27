'use strict'
// Two rules of the Drive view: what a folder is (for the map's colour key) and what may go to the Recycle Bin. Read-only.
const path = require('path')

const KIND_RX = [
  ['games', /\\(steamapps|steam|epic games|riot games|xboxgames|gog galaxy|battle\.net|origin games|ea games|ubisoft|fivem)(\\|$)/i],
  ['media', /\\(videos|pictures|music|onedrive|dropbox)(\\|$)/i],
  ['system', /^[a-z]:\\(windows|\$recycle\.bin|system volume information|recovery|boot|programdata\\microsoft)(\\|$)/i],
  ['apps', /^[a-z]:\\(program files|program files \(x86\)|users\\[^\\]+\\appdata)(\\|$)/i],
]
/** Folder path -> 'games' | 'media' | 'system' | 'apps' | 'files'. Pure. */
function kindOf(p) { for (const [k, rx] of KIND_RX) if (rx.test(p)) return k; return 'files' }

/** A path the app may send to the Recycle Bin from the explorers: inside the user profile, not a drive root or a profile root. */
function trashAllowed(p, env) {
  const { isStrictSubpath } = require('../paths')
  if (typeof p !== 'string' || !p || p.length > 520 || /[*?<>|"\0]/.test(p)) return false
  const up = env.USERPROFILE
  if (!up || !isStrictSubpath(up, p)) return false
  const rel = path.win32.relative(up.toLowerCase(), path.win32.resolve(p).toLowerCase())
  return rel.split('\\').length >= 2 && !/^appdata(\\|$)/.test(rel)
}

module.exports = { kindOf, trashAllowed }
