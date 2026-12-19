// Windows path rules for the browser demo (the fixtures describe a Windows PC, so Node's path must behave like win32).
const SEP = '\\'
const CWD = 'C:\\JylliTool'
const isSep = c => c === '\\' || c === '/'
function split(p) {
  let m
  if ((m = /^[\\/]{2}([^\\/]+)[\\/]+([^\\/]+)/.exec(p))) return { root: '\\\\' + m[1] + SEP + m[2] + SEP, rest: p.slice(m[0].length), abs: true }
  if ((m = /^([a-zA-Z]:)([\\/]?)/.exec(p))) return { root: m[1] + (m[2] ? SEP : ''), rest: p.slice(m[0].length), abs: !!m[2] }
  if (isSep(p[0] || '')) return { root: SEP, rest: p.slice(1), abs: true }
  return { root: '', rest: p, abs: false }
}
function segments(rest, abs) {
  const out = []
  for (const s of rest.split(/[\\/]+/)) {
    if (!s || s === '.') continue
    if (s === '..') { if (out.length && out[out.length - 1] !== '..') out.pop(); else if (!abs) out.push('..') } else out.push(s)
  }
  return out
}
function normalize(p) {
  p = String(p)
  if (!p) return '.'
  const { root, rest, abs } = split(p), body = segments(rest, abs).join(SEP)
  let out = root + body
  if (!out) return '.'
  if (body && isSep(p[p.length - 1])) out += SEP
  return out
}
const join = (...parts) => normalize(parts.map(String).filter(Boolean).join(SEP))
const isAbsolute = p => { const s = split(String(p)); return s.abs }
function resolve(...parts) {
  let out = ''
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = String(parts[i])
    if (!p) continue
    out = out ? p + SEP + out : p
    if (split(p).abs) break
  }
  if (!split(out).abs) out = CWD + (out ? SEP + out : '')
  const { root, rest } = split(out)
  return root + segments(rest, true).join(SEP)
}
function trim(p) {
  const { root } = split(p)
  let e = p.length
  while (e > root.length && isSep(p[e - 1])) e--
  return p.slice(0, e)
}
function dirname(p) {
  p = String(p)
  const { root } = split(p), t = trim(p), i = Math.max(t.lastIndexOf('\\'), t.lastIndexOf('/'))
  if (i < root.length) return root || '.'
  return t.slice(0, i) || root || '.'
}
function basename(p, ext) {
  p = String(p)
  const { root } = split(p), t = trim(p).slice(root.length)
  let b = t.slice(Math.max(t.lastIndexOf('\\'), t.lastIndexOf('/')) + 1)
  if (ext && b.endsWith(ext) && b !== ext) b = b.slice(0, -ext.length)
  return b
}
function extname(p) {
  const b = basename(p), i = b.lastIndexOf('.')
  return i > 0 && b !== '..' ? b.slice(i) : ''
}
function relative(from, to) {
  const a = resolve(from), b = resolve(to)
  if (a.toLowerCase() === b.toLowerCase()) return ''
  const A = a.split(SEP).filter(Boolean), B = b.split(SEP).filter(Boolean)
  let i = 0
  while (i < A.length && i < B.length && A[i].toLowerCase() === B[i].toLowerCase()) i++
  if (!i) return b
  return [...A.slice(i).map(() => '..'), ...B.slice(i)].join(SEP)
}
function parse(p) {
  const { root } = split(String(p)), base = basename(p), ext = extname(p), d = dirname(p)
  return { root, dir: d === '.' && !String(p).startsWith('.') ? '' : d, base, ext, name: ext ? base.slice(0, -ext.length) : base }
}
const path = { sep: SEP, delimiter: ';', normalize, join, isAbsolute, resolve, dirname, basename, extname, relative, parse, format: o => (o.dir ? o.dir + SEP : o.root || '') + (o.base || (o.name || '') + (o.ext || '')), toNamespacedPath: p => p }
path.win32 = path
path.posix = path
module.exports = path
