'use strict'
// Caches of programs nobody listed by hand. A folder counts because of what is inside it (the layout Chromium and Electron write),
// never because of its name alone. Sign-ins, cookies, local storage, IndexedDB and Service Worker data are never matched.
const path = require('path')
const { j, lc, find, sum, overlaps, within } = require('./common')

const NAMES = ['Cache_Data', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'ShaderCache', 'GrShaderCache', 'Crashpad']
const MIN_BYTES = 1048576

/** Does this folder hold what its name says? children: [{ name, dir }] */
function looksLike(name, children) {
  const files = new Set(children.filter(c => !c.dir).map(c => lc(c.name))), dirs = new Set(children.filter(c => c.dir).map(c => lc(c.name)))
  const n = lc(name)
  if (n === 'code cache') return dirs.has('js') || dirs.has('wasm')
  if (n === 'crashpad') return dirs.has('reports')
  if (n === 'cache_data') return files.has('index') || files.has('data_0') || [...files].some(f => /^f_[0-9a-f]{6}$/.test(f))
  return files.has('index') && files.has('data_0') || files.has('data_1') && files.has('data_2')
}
const VENDORS = /^(imput|google|bravesoftware|microsoft|mozilla|opera software|vivaldi|yandex|electronic arts)$/i
const STRUCTURE = /^(user data|default|ebwebview|cache|cache_data|code cache|gpucache|crashpad|partitions|profile \d+)$/i
/** The program a cache belongs to: the first folder under AppData, or the one below it when the first only names the maker. */
function owner(base, p) {
  const parts = path.win32.relative(base, p).split('\\')
  return VENDORS.test(parts[0]) && parts[1] && !STRUCTURE.test(parts[1]) ? parts[1] : parts[0]
}

async function run({ disk, env, covered }) {
  const bases = [env.LOCALAPPDATA, env.APPDATA].filter(Boolean)
  const skip = [...covered, env.LOCALAPPDATA && j(env.LOCALAPPDATA, 'Temp'), env.LOCALAPPDATA && j(env.LOCALAPPDATA, 'Packages'), env.LOCALAPPDATA && j(env.LOCALAPPDATA, 'JylliTool'), env.JYLLI_OWN].filter(Boolean)
  const groups = new Map()
  for (const base of bases) {
    const hits = await disk.dirs(NAMES, base, 4000)
    for (const h of hits) {
      if (h.bytes <= 0 || overlaps(skip, h.path)) continue
      const kids = (await disk.children(h.path, 400)).items
      if (!looksLike(h.name, kids)) continue
      // of Crashpad only the collected dumps go
      let p = h.path, bytes = h.bytes, files = h.files
      if (lc(h.name) === 'crashpad') {
        const r = kids.find(c => c.dir && lc(c.name) === 'reports')
        if (!r || r.bytes <= 0) continue
        p = r.path; bytes = r.bytes; files = r.files
      }
      const app = owner(base, p), key = lc(app)
      const g = groups.get(key) || { app, items: [] }
      if (g.items.some(i => within(i.path, p))) continue
      g.items = g.items.filter(i => !within(p, i.path))
      g.items.push({ path: p, bytes, files })
      groups.set(key, g)
    }
  }
  return [...groups.entries()].map(([key, g]) => find('appcaches', key, {
    name: g.app.replace(/^@/, ''), bytes: sum(g.items, 'bytes'), files: sum(g.items, 'files'), paths: g.items.sort((a, b) => b.bytes - a.bytes).map(i => i.path), preselected: true,
  })).filter(f => f.bytes >= MIN_BYTES)
}

module.exports = { run, looksLike, NAMES }
