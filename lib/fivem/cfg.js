'use strict'
// %APPDATA%\CitizenFX\fivem.cfg: the client's archived settings, one `seta "name" "value"` per line. The file also holds the
// player's name, binds and other personal settings, so only the three names below are ever read out of this module or written.
// Each was checked in FiveM's own source (docs/FIVEM_EVIDENCE.md). A patch changes the value text of an existing line and
// nothing else; a missing line is appended. FiveM rewrites the file when it closes, so writes are refused while it runs.
;(function (root) {
  const DEFS = [
    { key: 'str_maxVehicleTextureRes',     def: 1024, opts: [512, 1024, 2048] },          // cap on DXT vehicle textures, pixels
    { key: 'str_maxVehicleTextureResRgba', def: 512,  opts: [256, 512, 1024] },           // cap on uncompressed vehicle textures
    { key: 'vid_budgetScale',              def: 0,    opts: [0, 4, 8, 12, 16, 20], max: 60 }, // texture budget x (1 + value / 12)
  ]
  const BY_KEY = Object.fromEntries(DEFS.map(d => [d.key, d]))
  const KEYS = DEFS.map(d => d.key)
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

  // group 1: everything up to the value, 2: the value, 3: the closing quote (or nothing)
  const lineRe = key => new RegExp('^([ \\t]*seta?[ \\t]+"?' + key + '"?[ \\t]+"?)([^"\\r\\n]*)("?[^\\r\\n]*)$', 'im')

  const validValue = (key, v) => {
    const d = has(BY_KEY, key) ? BY_KEY[key] : null
    if (!d || !/^\d{1,5}$/.test(String(v))) return false
    const n = Number(v)
    return d.max != null ? n >= 0 && n <= d.max : d.opts.includes(n)
  }

  /** -> { <key>: number | null } (null = the file has no line for it, FiveM uses its default). Nothing else is returned. */
  function read(text) {
    const out = {}
    for (const k of KEYS) { const m = lineRe(k).exec(String(text || '')); out[k] = m && /^\d{1,7}$/.test(m[2].trim()) ? Number(m[2].trim()) : null }
    return out
  }

  /** changes: { key: value | null }. null removes the line (undo of a line that was added). -> { ok, text, changed, rejected } */
  function patch(text, changes) {
    let out = String(text || '')
    const eol = /\r\n/.test(out) ? '\r\n' : '\n'
    const changed = [], rejected = []
    for (const [key, value] of Object.entries(changes || {})) {
      if (!has(BY_KEY, key)) { rejected.push({ key, reason: 'unknown-key' }); continue }
      const re = lineRe(key), m = re.exec(out)
      if (value === null) {
        if (!m) continue
        const end = out.indexOf('\n', m.index)
        out = out.slice(0, m.index) + (end < 0 ? '' : out.slice(end + 1))
        changed.push(key)
        continue
      }
      if (!validValue(key, value)) { rejected.push({ key, reason: 'bad-value' }); continue }
      const v = String(Number(value))
      if (m) {
        if (m[2] === v) continue
        out = out.slice(0, m.index) + m[1] + v + m[3] + out.slice(m.index + m[0].length)
      } else {
        if (out && !out.endsWith('\n')) out += eol
        out += `seta "${key}" "${v}"${eol}`
      }
      changed.push(key)
    }
    return { ok: true, text: out, changed, rejected }
  }

  const api = { DEFS, BY_KEY, KEYS, validValue, read, patch }
  root.JylliFivemCfg = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
