'use strict'
// The holding area: instead of deleting, things are renamed into a folder on the same drive and kept for 14 days. Renaming is instant and
// all-or-nothing; there is deliberately no copy-and-delete fallback, so a folder with an open file simply stays where it is.
// The index is written before every move, so an interrupted move is found and sorted out at the next start (recover).
const path = require('path')
const realFs = require('fs')
const { isStrictSubpath } = require('../paths')

const DAY = 86400000
const KEEP_DAYS = 14
const low = p => path.win32.resolve(p).toLowerCase()

/** Folders that are never moved or deleted as a whole, whatever a finder says. */
function forbidden(env, p) {
  const full = low(p)
  if (!/^[a-z]:\\[^\\]+\\./.test(full)) return true                     // drive roots and top-level folders
  const whole = [env.USERPROFILE, env.APPDATA, env.LOCALAPPDATA, env.ProgramData, env.TEMP, env.SystemRoot, env.ProgramFiles, env['ProgramFiles(x86)'],
    ...['Documents', 'Desktop', 'Downloads', 'Pictures', 'Videos', 'Music', 'OneDrive', 'AppData', 'AppData\\Local', 'AppData\\Roaming', 'AppData\\LocalLow'].map(n => env.USERPROFILE && path.win32.join(env.USERPROFILE, n))]
  if (whole.filter(Boolean).some(x => low(x) === full || isStrictSubpath(p, x))) return true
  return !!env.SystemRoot && isStrictSubpath(env.SystemRoot, p)
}

/** deps: { env, fs?, store: { read()->entries[], write(entries[]) }, root(drive)->folder, now? } */
function create(deps) {
  const fs = deps.fs || realFs, fsp = fs.promises, env = deps.env, now = deps.now || Date.now
  const read = () => (deps.store.read() || []).filter(e => e && e.id && Array.isArray(e.items))
  const write = v => deps.store.write(v)
  const exists = p => fsp.lstat(p).then(() => true, () => false)
  let seq = 0

  const rootFor = p => deps.root(path.win32.parse(path.win32.resolve(p)).root.slice(0, 2))
  const newId = () => now().toString(36) + '-' + (++seq).toString(36) + Math.floor(Math.random() * 1296).toString(36)

  function begin(meta) { return { id: newId(), ts: now(), label: meta.label || '', kind: meta.kind || 'files', items: [] } }
  function save(batch) {
    const all = read(), i = all.findIndex(e => e.id === batch.id)
    if (i < 0) all.unshift(batch); else all[i] = batch
    write(all.filter(e => e.items.length))
  }

  /** paths -> { batch, bytes, files, skipped:{inUse,access}, moved:[from] }. sizes: path -> { bytes, files } when known. */
  async function move(paths, meta = {}, sizes = {}) {
    const batch = begin(meta), skipped = { inUse: 0, access: 0, tooNew: 0, personal: 0 }, moved = []
    let n = 0
    for (const from of paths) {
      if (forbidden(env, from)) { skipped.access++; continue }
      const st = await fsp.lstat(from).catch(() => null)
      if (!st || st.isSymbolicLink()) continue
      const dir = path.win32.join(rootFor(from), batch.id, String(n++))
      const item = { from: path.win32.resolve(from), to: path.win32.join(dir, path.win32.basename(from)), bytes: (sizes[from] && sizes[from].bytes) || (st.isFile() ? st.size : 0), files: (sizes[from] && sizes[from].files) || 1, state: 'moving' }
      if (isStrictSubpath(item.from, item.to)) { skipped.access++; continue }   // never into itself
      batch.items.push(item); save(batch)
      try {
        await fsp.mkdir(dir, { recursive: true })
        await fsp.rename(item.from, item.to)
        item.state = 'held'; moved.push(from)
      } catch (e) {
        batch.items.pop()
        if (e && (e.code === 'EBUSY' || e.code === 'EPERM' || e.code === 'EACCES' || e.code === 'ENOTEMPTY')) skipped.inUse++; else skipped.access++
        await fsp.rmdir(dir).catch(() => {})
      }
      save(batch)
    }
    return { batch: batch.items.length ? batch.id : null, bytes: batch.items.reduce((a, i) => a + i.bytes, 0), files: batch.items.reduce((a, i) => a + i.files, 0), skipped, moved }
  }

  /** A copy made by someone else (driver export) is registered so it expires and restores like the rest. */
  function reserve(meta) { const b = begin(meta); return { id: b.id, dir: path.win32.join(rootFor(env.SystemRoot || 'C:\\Windows'), b.id, 'd'), batch: b } }
  function commit(reserved, items) { reserved.batch.items = items.map(i => ({ ...i, state: 'held' })); save(reserved.batch) }

  async function recover() {
    const all = read()
    let changed = false
    for (const e of all) {
      const keep = []
      for (const i of e.items) {
        if (i.state !== 'moving') { keep.push(i); continue }
        changed = true
        if (await exists(i.to)) keep.push({ ...i, state: 'held' })   // the move happened
      }
      e.items = keep
    }
    if (changed) write(all.filter(e => e.items.length))
  }

  const list = () => read().map(e => ({ id: e.id, ts: e.ts, expires: e.ts + KEEP_DAYS * DAY, label: e.label, kind: e.kind, bytes: e.items.reduce((a, i) => a + i.bytes, 0), files: e.items.reduce((a, i) => a + i.files, 0), paths: e.items.map(i => i.from) }))

  const dropBatchDirs = async e => { for (const root of new Set(e.items.map(i => path.win32.dirname(path.win32.dirname(path.win32.dirname(i.to)))))) await fsp.rm(path.win32.join(root, e.id), { recursive: true, force: true }).catch(() => {}) }

  /** Put a batch back. Something new at the old place is kept; the old content then returns next to it as "name (restored)". */
  async function restore(id) {
    const all = read(), e = all.find(x => x.id === id)
    if (!e) return { ok: false, error: 'gone' }
    const left = [], back = []
    for (const i of e.items) {
      let target = i.from
      if (await exists(target)) await fsp.rmdir(target).catch(() => {})   // an empty folder the program recreated
      if (await exists(target)) target = i.from + ' (restored)'
      try { await fsp.mkdir(path.win32.dirname(target), { recursive: true }); await fsp.rename(i.to, target); back.push(target) } catch { left.push(i) }
    }
    const done = { ...e, items: e.items }
    e.items = left
    write(all.filter(x => x.items.length))
    if (!left.length) await dropBatchDirs(done)
    return { ok: !left.length, restored: back, failed: left.map(i => i.from) }
  }

  /** Delete held things for good: one batch, or everything past its 14 days when `id` is null. This is when the space is freed. */
  async function purge(id = null) {
    const all = read()
    const gone = all.filter(e => (id === 'all' ? true : id ? e.id === id : now() - e.ts >= KEEP_DAYS * DAY))
    let freed = 0
    for (const e of gone) {
      await dropBatchDirs(e)
      const left = []
      for (const i of e.items) { if (await exists(i.to)) left.push(i); else freed += i.bytes }
      e.items = left
    }
    write(all.filter(e => e.items.length))
    return { freed }
  }

  /** The batch's own folder (driver copies sit in it). */
  const folder = id => { const e = read().find(x => x.id === id); return e && e.items[0] ? path.win32.dirname(e.items[0].to) : null }

  return { move, reserve, commit, restore, purge, recover, list, folder }
}

module.exports = { create, forbidden, KEEP_DAYS }
