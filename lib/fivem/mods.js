'use strict'
// Mod conflict scan. File names only (no reading of DLL contents: the old export-string search flagged every normal ASI
// loader). Patterns are anchored to the product's own file names so "enb" no longer matches half the alphabet. Wording
// lives in LANG mod_<id>; the scan states that a file is there, never that it will get anyone banned.
const PATTERNS = [
  { id: 'menyoo',        re: /menyoo/i, sev: 'high' },
  { id: 'trainer',       re: /(^|[^a-z])trainer([^a-z]|$)/i, sev: 'high' },
  { id: 'lambda',        re: /lambda ?menu|lambdamenu/i, sev: 'high' },
  { id: 'scripthookv',   re: /scripthookv/i, sev: 'high' },
  { id: 'lspdfr',        re: /lspdfr/i, sev: 'high' },
  { id: 'openiv',        re: /openiv/i, sev: 'medium' },
  { id: 'visualv',       re: /visualv/i, sev: 'medium' },
  { id: 'naturalvision', re: /naturalvision/i, sev: 'medium' },
  { id: 'enb',           re: /^enb(series|local|helper)?(\.|$)|enbseries/i, sev: 'medium' },
  { id: 'reshade',       re: /reshade/i, sev: 'low' },
]
const IDS = PATTERNS.map(p => p.id).concat(['dll-override'])
const MAX_ENTRIES = 2000

function match(file) {
  for (const p of PATTERNS) if (p.re.test(file)) return p
  return null
}

/** deps: { fs, path }; dirs: { plugins:[…], gta: path|null }. -> { found:[{ file, dir, id, sev }], scanned:[dir] } */
function scan(deps, dirs) {
  const { fs, path } = deps
  const found = [], scanned = [], seen = new Set()
  const walk = (dir, root) => {
    if (!dir) return
    let names
    try { names = fs.readdirSync(dir) } catch { return }
    scanned.push(dir)
    for (const file of names.slice(0, MAX_ENTRIES)) {
      const key = path.join(dir, file).toLowerCase()
      if (seen.has(key)) continue
      const p = match(file)
      if (p) { found.push({ file, dir, id: p.id, sev: p.sev }); seen.add(key); continue }
      // A graphics hook DLL next to GTA5.exe is only worth a mention in the GTA folder itself.
      if (root && /^(dxgi|d3d11|d3d9)\.dll$/i.test(file)) { found.push({ file, dir, id: 'dll-override', sev: 'low' }); seen.add(key) }
    }
  }
  for (const d of (dirs.plugins || [])) walk(d, false)
  if (dirs.gta) walk(dirs.gta, true)
  const rank = { high: 0, medium: 1, low: 2 }
  // ReShade and ENB bring several files each: one mention per product and folder is enough
  const once = new Set()
  for (let i = 0; i < found.length; i++) { const k = found[i].dir + '|' + found[i].id; if (once.has(k)) found.splice(i--, 1); else once.add(k) }
  found.sort((a, b) => rank[a.sev] - rank[b.sev] || a.file.localeCompare(b.file))
  return { found, scanned }
}

// ── the shelf: what FiveM loads from its own folders, and switching one off ─────────────────────────────────────────
// A mod is switched off by MOVING it out of FiveM.app into a folder of ours beside it (same drive, so nothing is copied and
// nothing is deleted), and switched back on by moving it home.
const AREAS = ['mods', 'plugins']
const OFF_DIR = 'JylliTool-disabled'
const LOADABLE = { mods: /\.rpf$/i, plugins: /\.(dll|asi)$/i }
const SAFE_NAME = /^(?!\.)[^<>:"/\\|?*\x00-\x1f]{1,160}$/

const safeName = n => typeof n === 'string' && SAFE_NAME.test(n) && !n.includes('..')
/** -> the two places a mod can be: { on, off }. appDir = …\FiveM\FiveM.app */
function places(path, appDir, area, name) {
  if (!AREAS.includes(area) || !safeName(name) || !LOADABLE[area].test(name)) return null
  return { on: path.join(appDir, area, name), off: path.join(path.dirname(appDir), OFF_DIR, area, name) }
}

const DLL_MAX = 40 * 1048576
const PRODUCT_KEY = Buffer.from('ProductName', 'utf16le')
/** The product name from a DLL's version resource (the line Windows shows under Properties), or null. */
function productName(fs, file) {
  try {
    if (fs.statSync(file).size > DLL_MAX) return null
    const buf = fs.readFileSync(file)
    const at = buf.indexOf(PRODUCT_KEY)
    if (at < 0) return null
    let i = at + PRODUCT_KEY.length
    while (i + 1 < buf.length && buf.readUInt16LE(i) === 0) i += 2
    let out = ''
    while (i + 1 < buf.length && out.length < 64) { const c = buf.readUInt16LE(i); if (!c) break; out += String.fromCharCode(c); i += 2 }
    return out.trim() || null
  } catch { return null }
}

/** What a DLL in plugins is: the product it names itself as, else told by the files beside it. */
function kindOf(area, name, siblings, product) {
  if (area === 'mods') return 'pack'
  if (/\.asi$/i.test(name)) return 'asi'
  if (/enbseries/i.test(product || '')) return 'enb'
  if (/^reshade$/i.test(product || '')) return 'reshade'
  const has = re => siblings.some(s => re.test(s))
  if (/^(dxgi|d3d9|d3d11|d3d10|opengl32)\.dll$/i.test(name)) {
    if (/^d3d(9|11)\.dll$/i.test(name) && has(/^enb(series|local)\.ini$/i)) return 'enb'
    if (has(/^reshade.*\.(ini|log)$|^reshade-shaders$/i)) return 'reshade'
    return 'hook'
  }
  return 'dll'
}

/** deps: { fs, path }. opts: { appDir, loaded: [file names the last log says were loaded] | null }.
 *  -> [{ name, area, kind, mb, on, loaded: true | false | null }]. null: the log does not list this kind of file. */
function shelf({ fs, path }, { appDir, loaded = null }) {
  const out = []
  const names = d => { try { return fs.readdirSync(d) } catch { return [] } }
  const seenLoaded = loaded ? loaded.map(x => String(x).toLowerCase()) : null
  for (const area of AREAS) {
    for (const on of [true, false]) {
      const dir = on ? path.join(appDir, area) : path.join(path.dirname(appDir), OFF_DIR, area)
      // the files beside a switched-off DLL stay where they were, so it is named from the live folder's neighbours
      const siblings = names(path.join(appDir, area))
      for (const name of names(dir).slice(0, MAX_ENTRIES)) {
        if (!LOADABLE[area].test(name) || !safeName(name)) continue
        let bytes = null
        try { const s = fs.statSync(path.join(dir, name)); if (!s.isFile()) continue; bytes = s.size } catch { continue }
        const listed = on && area === 'plugins' && seenLoaded && /\.dll$/i.test(name)
        const product = area === 'plugins' && /\.dll$/i.test(name) ? productName(fs, path.join(dir, name)) : null
        out.push({ name, area, kind: kindOf(area, name, siblings, product), mb: Math.round(bytes / 1048576 * 10) / 10, on, loaded: listed ? seenLoaded.includes(name.toLowerCase()) : null })
      }
    }
  }
  return out.sort((a, b) => a.area.localeCompare(b.area) || b.mb - a.mb || a.name.localeCompare(b.name))
}

module.exports = { PATTERNS, IDS, AREAS, OFF_DIR, match, scan, safeName, places, productName, shelf }
