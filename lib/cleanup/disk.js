'use strict'
// The drive tree the Cleanup finders and the Drive view ask questions about. One interface, two backends:
//   native  assets/disk/JylliDisk.exe (tools/JylliDisk): many threads, the whole drive in seconds, the tree stays in the helper
//   js      the same questions answered in Node, used when the helper is missing or will not start (antivirus, damaged install)
// Both only read. Neither follows a link.
const path = require('path')
const realFs = require('fs')
const crypto = require('crypto')

const CHUNK = 32
const trim = p => path.win32.normalize(String(p || '')).replace(/\\+$/, '')
const join = (a, b) => (a.endsWith('\\') ? a + b : a + '\\' + b)
const biggest = (list, max) => list.sort((a, b) => b.bytes - a.bytes).slice(0, max)

// ───────── JavaScript backend ─────────
function jsBackend(deps) {
  const fsp = (deps.fs || realFs).promises
  const roots = new Map()   // lower-case path -> node
  let aborted = false

  const node = (name, parent) => ({ name, parent, dirs: new Map(), files: [], bytes: 0, count: 0, newest: 0, time: 0, unreadable: 0 })
  const fullPath = n => { const parts = []; for (let p = n; p; p = p.parent) parts.unshift(p.name); const s = parts.join('\\'); return /^[a-z]:$/i.test(s) ? s + '\\' : s }

  async function read(n, dir, tick) {
    if (aborted) return
    let entries
    try { entries = await fsp.readdir(dir, { withFileTypes: true }) } catch (e) { if (e && e.code !== 'ENOENT') n.unreadable = 1; return }
    const subs = []
    for (let i = 0; i < entries.length; i += CHUNK) {
      if (aborted) return
      await Promise.all(entries.slice(i, i + CHUNK).map(async d => {
        if (d.isSymbolicLink()) return
        const full = join(dir, d.name)
        if (d.isDirectory()) { const c = node(d.name, n); n.dirs.set(d.name.toLowerCase(), c); subs.push([c, full]); return }
        if (!d.isFile()) return
        let st; try { st = await fsp.lstat(full) } catch { return }
        n.files.push({ name: d.name, size: st.size, time: Math.round(st.mtimeMs) })
        tick(st.size, full)
      }))
    }
    for (const [c, full] of subs) await read(c, full, tick)
  }
  function total(n) {
    let bytes = 0, count = 0, newest = 0, bad = n.unreadable ? 1 : 0
    for (const f of n.files) { bytes += f.size; count++; if (f.time > newest) newest = f.time }
    for (const c of n.dirs.values()) { total(c); bytes += c.bytes; count += c.count; bad += c.unreadable; if (c.newest > newest) newest = c.newest }
    n.bytes = bytes; n.count = count; n.newest = newest; n.unreadable = bad
  }
  function find(p) {
    const want = trim(p).toLowerCase()
    for (const [key, top] of roots) {
      if (want === key) return top
      if (!want.startsWith(key + '\\')) continue
      let n = top
      for (const part of want.slice(key.length + 1).split('\\')) { n = n.dirs.get(part); if (!n) break }
      if (n) return n
    }
    return null
  }
  const dirInfo = (n, p) => ({ path: p, name: n.name, dir: true, bytes: n.bytes, files: n.count, newest: n.newest, unreadable: n.unreadable })
  const fileInfo = (f, p) => ({ path: p, name: f.name, dir: false, bytes: f.size, files: 1, newest: f.time })
  function* tree(top) { const stack = [top]; while (stack.length) { const n = stack.pop(); yield n; stack.push(...n.dirs.values()) } }
  function* starts(under) { if (under) { const n = find(under); if (n) yield n } else yield* roots.values() }

  async function hash(file, limit) {
    const h = crypto.createHash('sha256'), fd = await fsp.open(file, 'r')
    try {
      const buf = Buffer.alloc(1 << 16); let pos = 0
      while (pos < limit && !aborted) { const { bytesRead } = await fd.read(buf, 0, Math.min(buf.length, limit - pos), pos); if (!bytesRead) break; h.update(buf.subarray(0, bytesRead)); pos += bytesRead }
      return h.digest('hex')
    } finally { await fd.close() }
  }
  async function group(paths, limit) {
    const by = new Map()
    for (const p of paths) { let k; try { k = await hash(p, limit) } catch { continue } if (!by.has(k)) by.set(k, []); by.get(k).push(p) }
    return [...by.values()].filter(g => g.length > 1)
  }

  return {
    native: false,
    async scan(list, onTick) {
      aborted = false
      const t0 = Date.now(); let files = 0, bytes = 0, last = 0
      for (const raw of list) {
        const p = trim(raw)
        const st = await fsp.lstat(p + '\\').catch(() => null)
        if (!st || !st.isDirectory()) continue
        const top = node(p, null)
        await read(top, p + '\\', (size, dir) => { files++; bytes += size; if (onTick && Date.now() - last > 150) { last = Date.now(); onTick({ files, bytes, dir }) } })
        total(top)
        if (!aborted) roots.set(p.toLowerCase(), top)
      }
      let all = 0, denied = 0, count = 0
      for (const r of roots.values()) { all += r.bytes; denied += r.unreadable; count += r.count }
      return { files: count, bytes: all, denied, ms: Date.now() - t0, aborted }
    },
    async size(paths) {
      return paths.map(p => {
        const n = find(p); if (n) return dirInfo(n, p)
        const t = trim(p), parent = find(path.win32.dirname(t)), name = path.win32.basename(t).toLowerCase()
        const f = parent && parent.files.find(x => x.name.toLowerCase() === name)
        return f ? fileInfo(f, p) : null
      })
    },
    async children(p, max = 500) {
      const n = find(p); if (!n) return { found: false, items: [] }
      const at = fullPath(n)
      return { found: true, bytes: n.bytes, files: n.count, unreadable: n.unreadable, items: biggest([...[...n.dirs.values()].map(c => dirInfo(c, join(at, c.name))), ...n.files.map(f => fileInfo(f, join(at, f.name)))], max) }
    },
    async dirs(names, under, max = 2000) {
      const want = new Set(names.map(s => s.toLowerCase())), out = []
      for (const s of starts(under)) for (const n of tree(s)) if (n.parent && want.has(n.name.toLowerCase())) out.push(dirInfo(n, fullPath(n)))
      return biggest(out, max)
    },
    async largest({ under, min = 1 << 27, max = 200, olderDays = 0, ext } = {}) {
      const cutoff = olderDays ? Date.now() - olderDays * 86400000 : Infinity, want = ext && ext.length ? new Set(ext) : null, out = []
      for (const s of starts(under)) for (const n of tree(s)) for (const f of n.files) if (f.size >= min && f.time <= cutoff && (!want || want.has(path.win32.extname(f.name).toLowerCase()))) out.push(fileInfo(f, join(fullPath(n), f.name)))
      return biggest(out, max)
    },
    async search(text, { under, max = 200 } = {}) {
      const want = String(text || '').toLowerCase(), out = []
      if (want.length < 2) return out
      for (const s of starts(under)) for (const n of tree(s)) {
        if (n.parent && n.name.toLowerCase().includes(want)) out.push(dirInfo(n, fullPath(n)))
        for (const f of n.files) if (f.name.toLowerCase().includes(want)) out.push(fileInfo(f, join(fullPath(n), f.name)))
      }
      return biggest(out, max)
    },
    async dupes(under, { min = 1 << 20, max = 100, skip = [], budgetMs = 120000 } = {}, onTick) {
      aborted = false
      const omit = new Set(skip.map(s => s.toLowerCase())), bySize = new Map(), seen = new Set(), t0 = Date.now()
      const skipped = n => { for (let p = n; p; p = p.parent) if (omit.has(p.name.toLowerCase())) return true; return false }
      for (const top of under) {
        const s = find(top); if (!s) continue
        for (const n of tree(s)) {
          if (skipped(n)) continue
          for (const f of n.files) { if (f.size < min) continue; const full = join(fullPath(n), f.name); if (seen.has(full.toLowerCase())) continue; seen.add(full.toLowerCase()); if (!bySize.has(f.size)) bySize.set(f.size, []); bySize.get(f.size).push(full) }
        }
      }
      const groups = []; let partial = false, done = 0
      const sizes = [...bySize.keys()].sort((a, b) => b - a)
      for (const size of sizes) {
        if (aborted || groups.length >= max || Date.now() - t0 > budgetMs) { partial = true; break }
        done++
        if (bySize.get(size).length < 2) continue
        for (const head of await group(bySize.get(size), 1 << 16)) for (const same of size <= (1 << 16) ? [head] : await group(head, Infinity)) groups.push({ bytes: size, paths: same })
        if (onTick) onTick({ done, total: sizes.length })
      }
      return { groups, partial }
    },
    async refresh(paths) {
      for (const p of paths) {
        const n = find(p); if (!n) continue
        const at = fullPath(n), st = await fsp.lstat(at).catch(() => null)
        const fresh = node(n.name, n.parent)
        if (st) { await read(fresh, at, () => {}); total(fresh) }
        if (!n.parent) { roots.set(trim(at).toLowerCase(), fresh); continue }
        if (st) n.parent.dirs.set(n.name.toLowerCase(), fresh); else n.parent.dirs.delete(n.name.toLowerCase())
        for (let up = n.parent; up; up = up.parent) { up.bytes += fresh.bytes - n.bytes; up.count += fresh.count - n.count; up.unreadable += fresh.unreadable - n.unreadable }
      }
    },
    abort() { aborted = true },
    stop() { aborted = true; roots.clear() },
  }
}

// ───────── native backend ─────────
function nativeBackend(deps, onExit) {
  const proc = deps.spawn(deps.exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  const waiting = new Map(), ticks = new Map()
  let next = 1, buffer = '', dead = false
  const fail = why => { if (dead) return; dead = true; for (const w of waiting.values()) w.reject(new Error(why)); waiting.clear(); onExit() }
  proc.on('error', () => fail('helper-failed'))
  proc.on('close', () => fail('helper-closed'))
  if (proc.stdin.on) proc.stdin.on('error', () => fail('helper-closed'))
  proc.stdout.setEncoding('utf8')
  proc.stdout.on('data', chunk => {
    const parts = (buffer + chunk).split('\n'); buffer = parts.pop()
    for (const line of parts) {
      let m; try { m = JSON.parse(line) } catch { continue }
      if (m.t === 'tick') { const f = ticks.get(m.id); if (f) f(m); continue }
      const w = waiting.get(m.id); if (!w) continue
      waiting.delete(m.id); ticks.delete(m.id)
      if (m.ok) w.resolve(m.result); else w.reject(new Error(m.error || 'helper-error'))
    }
  })
  function ask(cmd, args, onTick) {
    if (dead) return Promise.reject(new Error('helper-closed'))
    const id = next++
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject }); if (onTick) ticks.set(id, onTick)
      proc.stdin.write(JSON.stringify({ id, cmd, ...args }) + '\n')
    })
  }
  return {
    native: true,
    scan: (roots, onTick) => ask('scan', { roots }, onTick),
    size: paths => ask('size', { paths }).then(r => r.items),
    children: (p, max = 500) => ask('children', { path: p, max }),
    dirs: (names, under, max = 2000) => ask('dirs', { names, under, max }).then(r => r.items),
    largest: o => ask('largest', { ...o }).then(r => r.items),
    search: (text, o = {}) => ask('search', { text, ...o }).then(r => r.items),
    dupes: (under, o = {}, onTick) => ask('dupes', { under, ...o }, onTick),
    refresh: paths => ask('refresh', { paths }),
    abort() { if (!dead) proc.stdin.write('{"cmd":"abort"}\n') },
    stop() { if (dead) return; dead = true; try { proc.stdin.end() } catch { /* gone */ } setTimeout(() => { try { proc.kill() } catch { /* gone */ } }, 1500).unref() },
  }
}

/**
 * deps: { exe, spawn, fs? }. -> the interface above plus ensure(roots, onTick), which scans only what is not held yet.
 * A helper that dies is replaced by the JavaScript backend for the rest of the run.
 */
function create(deps) {
  let back = null, broken = false, held = new Set(), pending = null
  function backend() {
    if (back) return back
    const exists = (deps.fs || realFs).existsSync
    if (!broken && deps.exe && deps.spawn && exists(deps.exe)) {
      try { back = nativeBackend(deps, () => { back = null; held = new Set() }) } catch { broken = true }
    }
    if (!back) back = jsBackend(deps)
    return back
  }
  /** Runs fn on the backend; a helper that fails is retried once on the JavaScript one. */
  async function safe(fn) {
    const b = backend()
    try { return await fn(b) } catch (e) {
      if (!b.native) throw e
      broken = true; try { b.stop() } catch { /* gone */ }
      const roots = [...held]; back = null; held = new Set()
      if (roots.length) await scan(roots)
      return fn(backend())
    }
  }
  async function scan(roots, onTick) {
    const out = await safe(b => b.scan(roots, onTick))
    if (!out.aborted) roots.forEach(r => held.add(trim(r)))
    return out
  }
  const covered = r => { const t = trim(r).toLowerCase(); return [...held].some(h => t === h.toLowerCase() || t.startsWith(h.toLowerCase() + '\\')) }
  return {
    scan,
    // one scan at a time: a second asker waits for the first instead of reading the same drive again
    async ensure(roots, onTick) {
      while (pending) await pending.catch(() => {})
      const missing = roots.filter(r => !covered(r))
      if (!missing.length) return null
      pending = scan(missing, onTick)
      try { return await pending } finally { pending = null }
    },
    size: paths => safe(b => b.size(paths)),
    children: (p, max) => safe(b => b.children(p, max)),
    dirs: (names, under, max) => safe(b => b.dirs(names, under, max)),
    largest: o => safe(b => b.largest(o)),
    search: (text, o) => safe(b => b.search(text, o)),
    dupes: (under, o, onTick) => safe(b => b.dupes(under, o, onTick)),
    refresh: paths => safe(b => b.refresh(paths)),
    abort() { if (back) back.abort() },
    stop() { if (back) back.stop(); back = null; held = new Set() },
    native: () => backend().native,
  }
}

module.exports = { create, jsBackend }
