'use strict'
// Who asked Windows for a faster timer: reads the "Platform Timer Resolution" section of `powercfg /energy /xml`.
// Elements are matched by their GUIDs, not their names, so a localised report reads the same. Pure; anything unread is null.

const SECTION = 'b80a1fd9-c81e-479f-8f72-c6a1e9e54dec'
const ENTRIES = { '436954b1-cc2d-4740-9f97-23d1f2c1210e': 'outstanding', 'f84b604c-98bb-47ba-a789-75cde4996a87': 'stack' }
const DETAILS = {
  'df18c017-1af7-45aa-8393-f922d1c6046b': 'period', '039d0c56-f34d-4a82-82a9-85e65773ee94': 'period',
  '0ce5eb38-d897-4749-8210-242e77718472': 'pid', '01ee080e-57de-431b-8016-8354fb450f1b': 'pid',
  'd08924ce-6dac-46b4-80c2-4ece748e059c': 'path', 'd15575fe-5c30-4eca-a1e8-583573756e7f': 'path',
}
const DURATION_SEC = 5

const args = outPath => ['/energy', '/xml', '/duration', String(DURATION_SEC), '/output', outPath]
const unescapeXml = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
/** "\Device\HarddiskVolume3\Program Files\x\y.exe" -> "Program Files\x\y.exe" */
const shortPath = p => String(p).replace(/^\\Device\\HarddiskVolume\d+\\/i, '').replace(/^Users\\[^\\]+\\/i, 'Users\\…\\')

/** { requests: [{ exe, path, periodMs, processes }] } fastest request first, or null when the report has no timer section. */
function parse(xml) {
  const text = String(xml || '')
  const start = text.indexOf(`<Troubleshooter guid="${SECTION}"`)
  if (start < 0) return null
  const end = text.indexOf('</Troubleshooter>', start)
  if (end < 0) return null
  const section = text.slice(start, end)
  const byExe = new Map()
  for (const m of section.matchAll(/<LogEntry guid="([0-9a-f-]+)">([\s\S]*?)<\/LogEntry>/gi)) {
    if (!ENTRIES[m[1].toLowerCase()]) continue
    const d = {}
    for (const x of m[2].matchAll(/<Detail guid="([0-9a-f-]+)">[\s\S]*?<Value>([\s\S]*?)<\/Value>/gi)) {
      const key = DETAILS[x[1].toLowerCase()]
      if (key && d[key] === undefined) d[key] = unescapeXml(x[2].trim())
    }
    const period = Number(d.period)
    if (!d.path || !Number.isFinite(period) || period <= 0) continue
    const exe = d.path.split('\\').pop()
    const key = exe.toLowerCase()
    const periodMs = Math.round(period) / 10000
    const have = byExe.get(key)
    if (!have) byExe.set(key, { exe, path: shortPath(d.path), periodMs, pids: new Set([d.pid || '']) })
    else { have.periodMs = Math.min(have.periodMs, periodMs); have.pids.add(d.pid || '') }
  }
  const requests = [...byExe.values()].map(r => ({ exe: r.exe, path: r.path, periodMs: r.periodMs, processes: r.pids.size }))
    .sort((a, b) => a.periodMs - b.periodMs || a.exe.localeCompare(b.exe))
  return { requests }
}

module.exports = { DURATION_SEC, SECTION, args, parse, shortPath }
