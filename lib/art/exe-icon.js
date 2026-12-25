'use strict'
// The largest icon inside a program's own .exe (or an .ico), read in plain Node: no process is started and only the headers, the resource
// directory and that one image are read. Anything odd (not a PE, no icon, damaged offsets, a network path) is simply "no icon".
const nodeFs = require('fs')
const path = require('path')

const RT_ICON = 3, RT_GROUP_ICON = 14
const MAX_IMAGE = 1024 * 1024, MAX_ENTRIES = 4096
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47])

/** A program or icon file on a local drive. Network and device paths are refused. */
const localFile = p => typeof p === 'string' && p.length < 520 && /^[A-Za-z]:\\(?!\\)/.test(p) && /\.(exe|ico)$/i.test(p)

async function readAt(fh, pos, len) {
  if (!(pos >= 0 && len > 0 && len <= MAX_IMAGE)) throw new Error('range')
  const b = Buffer.alloc(len)
  const { bytesRead } = await fh.read(b, 0, len, pos)
  if (bytesRead !== len) throw new Error('short')
  return b
}

/** One image of an icon as { url, size }: PNG as it is, a bitmap wrapped back into a one-image .ico (both show in an <img>). */
function dataUrl(image, meta) {
  if (image.subarray(0, 4).equals(PNG)) return { url: 'data:image/png;base64,' + image.toString('base64'), size: meta.width }
  const head = Buffer.alloc(22)
  head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4)
  head[6] = meta.width & 0xff; head[7] = meta.width & 0xff; head[8] = meta.colors
  head.writeUInt16LE(meta.planes, 10); head.writeUInt16LE(meta.bits, 12)
  head.writeUInt32LE(image.length, 14); head.writeUInt32LE(22, 18)
  return { url: 'data:image/x-icon;base64,' + Buffer.concat([head, image]).toString('base64'), size: meta.width }
}

/** Entries of an icon directory (stride 14 in a PE group, 16 in a .ico file), best first: biggest, then most colours. */
function entries(buf, stride) {
  if (buf.length < 6 || buf.readUInt16LE(2) !== 1) return []
  const out = []
  for (let i = 0, n = buf.readUInt16LE(4); i < n && 6 + (i + 1) * stride <= buf.length; i++) {
    const o = 6 + i * stride
    out.push({ width: buf[o] || 256, colors: buf[o + 2], planes: buf.readUInt16LE(o + 4), bits: buf.readUInt16LE(o + 6), bytes: buf.readUInt32LE(o + 8),
      ref: stride === 14 ? buf.readUInt16LE(o + 12) : buf.readUInt32LE(o + 12) })
  }
  return out.sort((a, b) => b.width - a.width || b.bits - a.bits)
}

async function fromIco(fh) {
  const head = await readAt(fh, 0, 6)
  const n = head.readUInt16LE(4)
  if (!n || n > 64) return null
  const best = entries(await readAt(fh, 0, 6 + n * 16), 16)[0]
  return best ? dataUrl(await readAt(fh, best.ref, best.bytes), best) : null
}

async function fromExe(fh) {
  const dos = await readAt(fh, 0, 64)
  if (dos.readUInt16LE(0) !== 0x5a4d) return null
  const pe = dos.readUInt32LE(0x3c)
  const coff = await readAt(fh, pe, 24)
  if (coff.readUInt32LE(0) !== 0x4550) return null
  const sections = coff.readUInt16LE(6), optSize = coff.readUInt16LE(20)
  if (!sections || sections > 96) return null
  const opt = await readAt(fh, pe + 24, optSize)
  const dirs = opt.readUInt16LE(0) === 0x20b ? 112 : 96
  const rva = opt.readUInt32LE(dirs + 2 * 8)
  if (!rva) return null
  const table = await readAt(fh, pe + 24 + optSize, sections * 40)
  const offsetOf = at => {
    for (let i = 0; i < sections; i++) {
      const s = i * 40, va = table.readUInt32LE(s + 12), size = Math.max(table.readUInt32LE(s + 8), table.readUInt32LE(s + 16))
      if (at >= va && at < va + size) return table.readUInt32LE(s + 20) + (at - va)
    }
    throw new Error('rva')
  }
  const base = offsetOf(rva)
  /** The entries of one resource directory: { id (null for a named one), dir, off }. */
  const list = async off => {
    const h = await readAt(fh, base + off, 16)
    const n = h.readUInt16LE(12) + h.readUInt16LE(14)
    if (!n || n > MAX_ENTRIES) return []
    const b = await readAt(fh, base + off + 16, n * 8)
    return Array.from({ length: n }, (_, i) => {
      const id = b.readUInt32LE(i * 8), to = b.readUInt32LE(i * 8 + 4)
      return { id: id >= 0x80000000 ? null : id, dir: to >= 0x80000000, off: to & 0x7fffffff }
    })
  }
  /** Down to the data of a name entry, whatever its language. */
  const data = async e => {
    const leaf = e.dir ? (await list(e.off))[0] : e
    if (!leaf || leaf.dir) return null
    const d = await readAt(fh, base + leaf.off, 16)
    return readAt(fh, offsetOf(d.readUInt32LE(0)), d.readUInt32LE(4))
  }
  const root = await list(0)
  const groups = root.find(e => e.id === RT_GROUP_ICON && e.dir), icons = root.find(e => e.id === RT_ICON && e.dir)
  if (!groups || !icons) return null
  // the first group is the one Windows shows for the file
  const first = (await list(groups.off))[0]
  const group = first && await data(first)
  if (!group) return null
  const byId = new Map((await list(icons.off)).map(e => [e.id, e]))
  for (const m of entries(group, 14)) {
    const entry = byId.get(m.ref)
    const image = entry && await data(entry)
    if (image) return dataUrl(image, m)
  }
  return null
}

/** { url: data URL, size: pixel width } or null. */
async function readIcon(file, fs = nodeFs) {
  if (!localFile(file)) return null
  let fh = null
  try {
    fh = await fs.promises.open(file, 'r')
    return await (path.win32.extname(file).toLowerCase() === '.ico' ? fromIco(fh) : fromExe(fh))
  } catch { return null } finally { if (fh) await fh.close().catch(() => {}) }
}

module.exports = { readIcon, localFile, entries, dataUrl }
