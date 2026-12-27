'use strict'
// Folders the user marked "never touch this". Every deletion and move asks here.
const path = require('path')
const { isStrictSubpath } = require('../paths')

const norm = p => path.win32.resolve(String(p || '')).toLowerCase()
const inside = (root, p) => norm(root) === norm(p) || isStrictSubpath(root, p)
/** `p` is excluded, or lies in an excluded folder. */
const covers = (list, p) => list.some(x => inside(x, p))
/** Removing or moving `p` as a whole would take an excluded folder with it. */
const touches = (list, p) => list.some(x => inside(x, p) || inside(p, x))
const fromEnv = env => String((env && env.JYLLI_CLEAN_EXCLUDE) || '').split('\n').filter(Boolean)

/** store: { read() -> string[], write(string[]) } */
function create(store) {
  const list = () => (store.read() || []).filter(x => typeof x === 'string' && x)
  return {
    list,
    add(p) {
      const full = path.win32.resolve(String(p || ''))
      if (!/^[a-z]:\\.+/i.test(full)) return { ok: false, error: 'not-a-folder' }
      const cur = list()
      if (!covers(cur, full)) store.write([...cur.filter(x => !inside(full, x)), full])
      return { ok: true }
    },
    remove(p) { store.write(list().filter(x => norm(x) !== norm(p))); return { ok: true } },
  }
}

module.exports = { create, covers, touches, fromEnv, inside }
