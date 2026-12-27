'use strict'
// What every finder shares. A find: { id, key, finder, name, detail, bytes, files, paths, handling, lane, preselected, flags }
//   id        fixed per finder ('find-appcaches' ...), used by history and Home
//   key       unique in one scan; the only thing the page sends back
//   handling  'delete' (rebuilt by the program) | 'hold' (moved aside, restorable) | 'driver' (copied, then removed by Windows)
//             | 'recycle' | 'external' (the program's own uninstaller does it)
const path = require('path')
const { isStrictSubpath } = require('../../paths')

const DAY = 86400000
const j = (...p) => path.win32.join(...p)
const lc = p => String(p || '').toLowerCase()
/** True when `p` is `root` or inside it. */
const within = (root, p) => lc(path.win32.resolve(root)) === lc(path.win32.resolve(p)) || isStrictSubpath(root, p)
const overlaps = (roots, p) => roots.some(r => within(r, p) || within(p, r))
function find(finder, keyTail, o) {
  return { id: 'find-' + finder, finder, key: finder + ':' + keyTail, name: '', detail: {}, bytes: 0, files: 0, paths: [], handling: 'delete', lane: 'safe', preselected: false, flags: [], ...o }
}
const sum = (list, k) => list.reduce((a, x) => a + (x[k] || 0), 0)

module.exports = { DAY, j, lc, within, overlaps, find, sum }
