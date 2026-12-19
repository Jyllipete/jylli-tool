// An in-memory disk for the demo. build.js preloads the few repo files the fixtures read; everything written stays in the tab.
const { Buffer } = require('./buffer')
const path = require('./path')
const key = p => path.resolve(String(p)).toLowerCase()
const files = new Map(), dirs = new Map([[key('C:\\'), 'C:\\']])
const err = (code, p) => Object.assign(new Error(`${code}: ${p}`), { code, path: p })
const encOf = o => (typeof o === 'string' ? o : o && o.encoding)
function addDirs(p) { let d = path.resolve(p); while (!dirs.has(d.toLowerCase())) { dirs.set(d.toLowerCase(), d); d = path.dirname(d) } }
function writeFileSync(p, data, o) {
  addDirs(path.dirname(path.resolve(String(p))))
  files.set(key(p), { name: path.resolve(String(p)), data: typeof data === 'string' ? Buffer.from(data, encOf(o)) : Buffer.from(data), at: Date.now() })
}
function readFileSync(p, o) {
  const f = files.get(key(p))
  if (!f) throw err('ENOENT', p)
  return encOf(o) ? f.data.toString(encOf(o)) : Buffer.from(f.data)
}
function statSync(p) {
  const k = key(p), f = files.get(k)
  if (!f && !dirs.has(k)) throw err('ENOENT', p)
  const at = f ? f.at : Date.now(), size = f ? f.data.length : 0
  return { size, mtimeMs: at, atimeMs: at, ctimeMs: at, birthtimeMs: at, mtime: new Date(at), atime: new Date(at), ctime: new Date(at), birthtime: new Date(at), mode: 0o666, isFile: () => !!f, isDirectory: () => !f, isSymbolicLink: () => false }
}
function readdirSync(p, o) {
  const k = key(p)
  if (!dirs.has(k)) throw err(files.has(k) ? 'ENOTDIR' : 'ENOENT', p)
  const at = path.resolve(String(p)).toLowerCase(), out = []
  const kids = (name, isDir) => { if (path.dirname(name).toLowerCase() === at && name.toLowerCase() !== at) out.push({ name: path.basename(name), isDir }) }
  for (const f of files.values()) kids(f.name, false)
  for (const d of dirs.values()) kids(d, true)
  return o && o.withFileTypes ? out.map(e => ({ name: e.name, parentPath: String(p), path: String(p), isFile: () => !e.isDir, isDirectory: () => e.isDir, isSymbolicLink: () => false })) : out.map(e => e.name)
}
function unlinkSync(p) { if (!files.delete(key(p))) throw err('ENOENT', p) }
function rmSync(p, o = {}) {
  const k = key(p)
  if (files.delete(k)) return
  if (!dirs.has(k)) { if (o.force) return; throw err('ENOENT', p) }
  for (const f of [...files.keys()]) if (f.startsWith(k + '\\')) files.delete(f)
  for (const d of [...dirs.keys()]) if (d === k || d.startsWith(k + '\\')) dirs.delete(d)
}
function rmdirSync(p) { if (readdirSync(p).length) throw err('ENOTEMPTY', p); dirs.delete(key(p)) }
function renameSync(a, b) { const data = readFileSync(a); files.delete(key(a)); writeFileSync(b, data) }
const fs = {
  writeFileSync, readFileSync, statSync, lstatSync: statSync, readdirSync, unlinkSync, rmSync, rmdirSync, renameSync,
  appendFileSync: (p, data, o) => writeFileSync(p, Buffer.concat([files.has(key(p)) ? readFileSync(p) : Buffer.alloc(0), typeof data === 'string' ? Buffer.from(data, encOf(o)) : data])),
  copyFileSync: (a, b) => writeFileSync(b, readFileSync(a)),
  existsSync: p => files.has(key(p)) || dirs.has(key(p)),
  accessSync: p => { statSync(p) },
  mkdirSync: p => { addDirs(path.resolve(String(p))) },
  mkdtempSync: prefix => { const d = prefix + Math.random().toString(36).slice(2, 8); addDirs(d); return d },
  realpathSync: p => path.resolve(String(p)),
}
fs.promises = {}
for (const n of ['readFile', 'writeFile', 'appendFile', 'stat', 'lstat', 'readdir', 'unlink', 'rm', 'rmdir', 'rename', 'copyFile', 'access', 'mkdir', 'mkdtemp', 'realpath']) {
  const sync = fs[n + 'Sync']
  fs.promises[n] = async (...a) => sync(...a)
  fs[n] = (...a) => { const cb = a.pop(); queueMicrotask(() => { let r; try { r = sync(...a) } catch (e) { return cb(e) } cb(null, r) }) }
}
module.exports = fs
