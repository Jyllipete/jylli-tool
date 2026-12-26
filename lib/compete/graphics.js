'use strict'
// Graphics levels for one session: write a game's own settings file before it starts and give the player's values back afterwards.
// What makes the give-back safe:
//   - what was changed (key, old value, new value) is stored BEFORE the file is written, so a crash can be repaired at the next start
//   - only values that are still the ones written here go back; anything changed in the game meanwhile is the player's choice
//   - nothing is written back while the game runs (it keeps settings in memory and saves them on exit): the give-back waits
// The file is patched value by value (lib/fivem/graphics.js for gta5_settings.xml, lib/gameconfig/formats.js for the others), so
// everything else in it survives byte for byte.
const crypto = require('crypto')
const Levels = require('./levels')
const Gfx = require('../fivem/graphics')
const Formats = require('../gameconfig/formats')
const GameCfg = require('../gameconfig/catalog')
const T = require('../textfile')

const KEY = 'compete-graphics'
const MAX_BACKUPS = 30

/**
 * deps: { fs, path, backupDir, store: { load(key), save(key, value), remove(key) }, locate(kind) -> Promise<file|null>,
 *         isRunning(kind) -> Promise<bool>, journal?: { record(meta, change), done() } }
 */
function create(deps) {
  const { fs, path } = deps
  const sha = text => crypto.createHash('sha1').update(text).digest('hex')

  const format = kind => (Levels.KINDS[kind] === 'gta' ? 'gta' : (GameCfg.get(kind) || {}).format)
  function values(kind, text) {
    if (format(kind) === 'gta') { const g = Gfx.read(text); return g.structure ? g.values : null }
    return Formats.parse(format(kind), text).values
  }
  function patch(kind, text, changes) {
    const want = {}
    for (const c of changes) want[c.key] = c.to
    return format(kind) === 'gta' ? Gfx.patch(text, want).text : Formats.patch(format(kind), text, want).text
  }

  const records = () => { const r = deps.store.load(KEY); return r && r.files ? r.files : {} }
  function keep(files) { if (Object.keys(files).length) deps.store.save(KEY, { files }); else deps.store.remove(KEY) }

  async function read(kind) {
    if (!Levels.supports(kind)) return { ok: false, reason: 'unsupported' }
    const file = await deps.locate(kind)
    if (!file) return { ok: false, reason: 'no-file' }
    let text, encoding
    try { ({ text, encoding } = T.read(fs, file)) } catch { return { ok: false, reason: 'no-file' } }
    const v = values(kind, text)
    return v ? { ok: true, file, text, encoding, values: v } : { ok: false, reason: 'corrupt' }
  }

  /** What a level would change in this game's file now. -> { ok, file, changes } | { ok:false, reason } */
  async function preview(kind, level, side) {
    const r = await read(kind)
    if (!r.ok) return r
    return { ok: true, file: r.file, changes: Levels.changes(kind, level, r.values, side) }
  }

  function write(file, text, encoding) {
    const tmp = file + '.jt-tmp'
    try { fs.writeFileSync(tmp, text, encoding); fs.renameSync(tmp, file) } catch (e) { try { fs.unlinkSync(tmp) } catch { /* none */ } throw e }
  }

  function backup(file) {
    fs.mkdirSync(deps.backupDir, { recursive: true })
    const dest = path.join(deps.backupDir, Date.now() + '-' + crypto.randomBytes(2).toString('hex') + '-' + path.basename(file))
    fs.copyFileSync(file, dest)
    try {
      const all = fs.readdirSync(deps.backupDir).sort().reverse()
      for (const f of all.slice(MAX_BACKUPS)) fs.unlinkSync(path.join(deps.backupDir, f))
    } catch { /* keep them */ }
    return dest
  }

  /** Writes a level's values. -> { ok, changes, file } | { ok:false, reason: 'unsupported'|'no-file'|'corrupt'|'game-running'|'already'|'write-failed' } */
  async function apply(kind, level, side) {
    if (!Levels.supports(kind)) return { ok: false, reason: 'unsupported' }
    if (await deps.isRunning(kind).catch(() => true)) return { ok: false, reason: 'game-running' }
    await restore()                                   // anything still waiting from an earlier session goes back first
    const r = await read(kind)
    if (!r.ok) return r
    const changes = Levels.changes(kind, level, r.values, side)
    if (!changes.length) return { ok: false, reason: 'already' }
    const files = records()
    const prior = files[r.file]                        // could not be given back yet: keep the oldest "from"
    const merged = changes.map(c => { const old = prior && prior.changes.find(x => x.key === c.key); return old ? { ...c, from: old.from } : c })
    for (const old of (prior && prior.changes) || []) if (!merged.some(c => c.key === old.key)) merged.push(old)
    const patched = patch(kind, r.text, changes)
    let bak
    try { bak = backup(r.file) } catch { return { ok: false, reason: 'write-failed' } }
    files[r.file] = { kind, file: r.file, backup: (prior && prior.backup) || bak, changes: merged, at: Date.now() }
    keep(files)                                        // before the write: a crash now restores a file that was never changed (a no-op)
    try {
      write(r.file, patched, r.encoding)
      const back = values(kind, T.read(fs, r.file).text)
      if (!back || changes.some(c => !Levels.same(back[c.key], c.to))) throw new Error('verify')
    } catch {
      try { fs.copyFileSync(bak, r.file) } catch { /* the record stays and restore tries again */ }
      await restore()
      return { ok: false, reason: 'write-failed' }
    }
    if (deps.journal) { try { deps.journal.record({ file: r.file, backup: bak, before: { exists: true, value: sha(r.text) }, after: { exists: true, value: sha(patched) } }) } catch { /* the store above is what restores */ } }
    return { ok: true, file: r.file, changes }
  }

  async function restoreOne(rec) {
    let text, encoding
    try { ({ text, encoding } = T.read(fs, rec.file)) } catch { return { state: 'gone', restored: [], kept: [] } }
    const v = values(rec.kind, text)
    if (!v) return { state: 'failed', restored: [], kept: [] }
    const back = [], kept = []
    for (const c of rec.changes) {
      if (v[c.key] == null) continue
      if (Levels.same(v[c.key], c.to)) back.push({ key: c.key, from: c.to, to: c.from })
      else if (!Levels.same(v[c.key], c.from)) kept.push(c.key)
    }
    if (back.length) {
      try {
        write(rec.file, patch(rec.kind, text, back), encoding)
        const now = values(rec.kind, T.read(fs, rec.file).text)
        if (back.some(c => !Levels.same(now[c.key], c.to))) return { state: 'failed', restored: [], kept }
      } catch { return { state: 'failed', restored: [], kept } }
    }
    return { state: 'restored', restored: back.map(c => c.key), kept }
  }

  let chain = Promise.resolve()
  /** Gives back everything that can be given back now. -> { state: 'none'|'restored'|'pending'|'failed', restored:[], kept:[] } */
  function restore() {
    const run = async () => {
      const files = records()
      const names = Object.keys(files)
      if (!names.length) return { state: 'none', restored: [], kept: [] }
      let state = 'restored'
      const restored = [], kept = []
      for (const name of names) {
        const rec = files[name]
        if (await deps.isRunning(rec.kind).catch(() => true)) { state = 'pending'; continue }
        const r = await restoreOne(rec)
        if (r.state === 'failed') { if (state !== 'pending') state = 'failed'; continue }
        restored.push(...r.restored); kept.push(...r.kept)
        delete files[name]
        if (deps.journal) { try { deps.journal.done() } catch { /* History shows it as applied until the next restore */ } }
      }
      keep(files)
      return { state, restored, kept }
    }
    return (chain = chain.then(run, run))
  }

  const pending = () => Object.keys(records()).length > 0

  return { read, preview, apply, restore, pending }
}

module.exports = { create, KEY }
