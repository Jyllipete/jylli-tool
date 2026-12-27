'use strict'
// Driver packages Windows keeps after an update. A package is old only when all of these hold: the same driver (name and publisher) has a
// newer package, that newer one is in use by a device, and this one is used by none. It is copied aside first and removed by Windows'
// own pnputil without /force, which refuses anything still in use. Nothing here touches the driver store's files directly.
const path = require('path')
const realFs = require('fs')
const { j, lc, find } = require('./common')

const MIN_BYTES = 2 * 1048576
const unxml = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

/** `pnputil /enum-drivers /devices /format xml` -> [{ inf, original, provider, className, version, date, devices }] */
function parse(xml) {
  const out = []
  for (const m of String(xml || '').matchAll(/<Driver DriverName="([^"]+)">([\s\S]*?)<\/Driver>/g)) {
    const body = m[2], tag = n => { const t = new RegExp('<' + n + '>([^<]*)</' + n + '>').exec(body); return t ? unxml(t[1]).trim() : '' }
    const ver = /^(\S+)\s+([\d.]+)$/.exec(tag('DriverVersion'))
    out.push({ inf: lc(m[1]), original: lc(tag('OriginalName')), provider: tag('ProviderName'), className: tag('ClassName'), date: ver ? ver[1] : '', version: ver ? ver[2] : '', devices: (body.match(/<Device InstanceId=/g) || []).length })
  }
  return out
}
function cmpVersion(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0)
  return 0
}
function outdated(list) {
  const groups = new Map()
  for (const d of list) {
    if (!/^oem\d+\.inf$/.test(d.inf) || !d.original || !d.version) continue
    const k = d.original + '|' + lc(d.provider)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(d)
  }
  const out = []
  for (const g of groups.values()) {
    const used = g.filter(d => d.devices > 0).sort((a, b) => cmpVersion(b.version, a.version))[0]
    if (!used) continue
    for (const d of g) if (!d.devices && cmpVersion(d.version, used.version) < 0) out.push({ ...d, newer: used.version })
  }
  return out
}
/** DriverVer in an .inf file -> the version text, whatever the file's encoding. */
function infVersion(buf) {
  const text = buf[0] === 0xff && buf[1] === 0xfe ? buf.toString('utf16le') : buf.toString('latin1')
  const m = /^\s*DriverVer\s*=\s*[^,\r\n]+,\s*([\d.]+)/mi.exec(text)
  return m ? m[1] : null
}
/** The package's folder in the driver store: the one of this .inf name whose .inf carries the same version. */
function storeFolder(env, d, fs = realFs) {
  const repo = j(env.SystemRoot || 'C:\\Windows', 'System32', 'DriverStore', 'FileRepository')
  let names = []
  try { names = fs.readdirSync(repo) } catch { return null }
  const hits = names.filter(n => lc(n).startsWith(d.original + '_')).filter(n => { try { return infVersion(fs.readFileSync(j(repo, n, d.original))) === d.version } catch { return false } })
  return hits.length === 1 ? j(repo, hits[0]) : null
}

async function run({ disk, env, facts, fs }) {
  const out = []
  for (const d of outdated(parse(facts.driversXml))) {
    const folder = storeFolder(env, d, fs)
    const size = folder ? (await disk.size([folder]))[0] : null
    if (!size || size.bytes < MIN_BYTES) continue   // a few kilobytes are not worth an administrator prompt
    out.push(find('drivers', d.inf, {
      name: d.provider, detail: { className: d.className, original: d.original, version: d.version, newer: d.newer, date: d.date, inf: d.inf },
      bytes: size.bytes, files: size.files, paths: [folder], handling: 'driver', preselected: true,
    }))
  }
  return out.sort((a, b) => b.bytes - a.bytes)
}

module.exports = { run, parse, outdated, cmpVersion, infVersion, storeFolder }
