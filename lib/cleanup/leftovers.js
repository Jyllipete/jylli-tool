'use strict'
// "Leftover app folders": the ONLY rule for what that list may offer to remove. A folder without a program file is normal for application
// data (saves, scenes, settings), so a folder counts only when nothing in it could be wanted: no files at all, or only old logs, dumps and
// temporary files. The delete handler asks the same question again, because the folder may have filled up since the scan.
const path = require('path')

const JUNK_EXT = new Set(['.log', '.tmp', '.dmp', '.etl'])
const MIN_AGE_DAYS = 30        // a folder a program made a moment ago is not a leftover
const MAX_ENTRIES = 400        // anything bigger is in use for something
const PROTECTED = new Set(['microsoft', 'windows', 'windowsapps', 'modifiablewindowsapps', 'common files', 'windows defender', 'windows nt', 'windows mail',
  'windows media player', 'windows photo viewer', 'windows security', 'windowspowershell', 'internet explorer', 'dotnet', 'reference assemblies', 'msbuild', 'nvidia corporation',
  'nvidia', 'amd', 'intel', 'realtek', 'packages', 'programs', 'temp', 'google', 'mozilla', 'discord', 'steam', 'epic games', 'jylli tool', 'jylli-tool'])

/** -> { bytes } when `dir` is a leftover, otherwise null. Anything that cannot be read, and any link inside, means "leave it". */
async function inspect(fsp, dir, now = Date.now()) {
  const cutoff = now - MIN_AGE_DAYS * 86400000
  let bytes = 0, seen = 0
  const queue = [dir]
  try {
    const top = await fsp.lstat(dir)
    if (top.isSymbolicLink() || !top.isDirectory() || top.mtimeMs > cutoff) return null
    while (queue.length) {
      const cur = queue.pop()
      for (const d of await fsp.readdir(cur, { withFileTypes: true })) {
        if (++seen > MAX_ENTRIES || d.isSymbolicLink()) return null
        const full = path.join(cur, d.name)
        if (d.isDirectory()) { queue.push(full); continue }
        if (!d.isFile() || !JUNK_EXT.has(path.extname(d.name).toLowerCase())) return null
        const st = await fsp.lstat(full)
        if (st.mtimeMs > cutoff) return null
        bytes += st.size
      }
    }
  } catch { return null }
  return { bytes }
}

/** The leftover folders directly inside `roots`. */
async function scan(fsp, roots, now = Date.now()) {
  const out = []
  for (const root of new Set(roots.filter(Boolean))) {
    let entries
    try { entries = await fsp.readdir(root, { withFileTypes: true }) } catch { continue }
    for (const d of entries) {
      if (!d.isDirectory() || d.isSymbolicLink() || PROTECTED.has(d.name.toLowerCase())) continue
      const folderPath = path.join(root, d.name)
      const hit = await inspect(fsp, folderPath, now)
      if (hit) out.push({ folderPath, folderName: d.name, sizeBytes: hit.bytes })
    }
  }
  return out.sort((a, b) => b.sizeBytes - a.sizeBytes)
}

module.exports = { inspect, scan, PROTECTED, JUNK_EXT, MIN_AGE_DAYS }
