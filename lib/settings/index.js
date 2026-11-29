'use strict'
// The main-process side of the Settings tab: facts about this build, how much space the app's own data takes, and reading and writing backup files.
// Everything it touches is injected, so tests run it on a temp folder. It changes no setting: the page applies values through the app's own setters.
const path = require('path')
const nodeFs = require('fs')
const { writeFileAtomic } = require('../atomic-write')
const M = require('./model')

const MAX_ENTRIES = 40000
const BUCKETS = ['settings', 'history', 'backups', 'sessions', 'logs', 'state', 'cache']

// Which of the app's own files belong to which bucket. First match wins; anything unlisted is Chromium's cache and profile data.
function bucketOf(name, isDir) {
  if (/^jt_settings\.json/i.test(name)) return 'settings'
  if (/^jt_(journal|changelog|cleanup_history)/i.test(name)) return 'history'
  if (isDir && /^(snapshots|fivem-backups|gamecfg-backups|power-plans)$/i.test(name)) return 'backups'
  if (isDir && /^(sessions|fivem-sessions|pulse-debriefs)$/i.test(name)) return 'sessions'
  if (/^(jt_log\.txt|perf\.log|admin-debug\.txt)$/i.test(name) || /^logs$/i.test(name)) return 'logs'
  if (/^(jt_.*\.json|custom-games\.json|game-history\.json|unknown-game-blacklist\.json|auth\.json|auto-pulse-overrides\.json)/i.test(name)) return 'state'
  return 'cache'
}

function create(deps) {
  const fs = deps.fs || nodeFs
  const fsp = fs.promises

  /** Facts for the About section and the "copy details" button. A value that cannot be read is null, never made up. */
  async function info() {
    const out = Object.assign({ appVersion: null, electron: null, chrome: null, node: null, os: null, arch: null, installPath: null, dataPath: null, packaged: false, admin: null, startupTask: null }, deps.facts())
    try { out.admin = !!(await deps.isAdmin()) } catch { out.admin = null }
    try { out.startupTask = await deps.startupTaskExists() } catch { out.startupTask = null }
    return out
  }

  /** Size of the app's data folder by bucket. Bounded: after MAX_ENTRIES files it stops and says so. */
  async function usage() {
    const root = deps.facts().dataPath
    const bytes = Object.fromEntries(BUCKETS.map(b => [b, 0]))
    let seen = 0, truncated = false
    async function walk(p, bucket) {
      if (seen >= MAX_ENTRIES) { truncated = true; return }
      seen++
      let st
      try { st = await fsp.lstat(p) } catch { return }
      if (st.isSymbolicLink()) return
      if (st.isDirectory()) {
        let names
        try { names = await fsp.readdir(p) } catch { return }
        for (const n of names) await walk(path.join(p, n), bucket)
      } else bytes[bucket] += st.size
    }
    let names
    try { names = await fsp.readdir(root, { withFileTypes: true }) } catch { return { ok: false, reason: 'unreadable' } }
    // The app's own files first, so a very large browser cache can never push them past the limit.
    const entries = names.map(d => ({ name: d.name, bucket: bucketOf(d.name, d.isDirectory()) })).sort((a, b) => (a.bucket === 'cache' ? 1 : 0) - (b.bucket === 'cache' ? 1 : 0))
    for (const e of entries) await walk(path.join(root, e.name), e.bucket)
    return { ok: true, path: root, total: BUCKETS.reduce((n, b) => n + bytes[b], 0), buckets: BUCKETS.map(id => ({ id, bytes: bytes[id] })), truncated }
  }

  function writeBackup(file) {
    const doc = M.exportDoc(deps.loadSettings(), { app: deps.facts().appVersion, now: deps.now ? deps.now() : Date.now() })
    try { writeFileAtomic(file, JSON.stringify(doc, null, 2)) } catch (e) { return { ok: false, reason: 'write_failed', detail: String(e.message).slice(0, 160) } }
    return { ok: true, file, count: Object.keys(doc.values).length }
  }

  /** Reads a backup and returns what applying it would change. Nothing is applied here. */
  function readBackup(file) {
    let text
    try {
      if (fs.statSync(file).size > M.MAX_IMPORT_BYTES) return { ok: false, reason: 'too_large' }
      text = fs.readFileSync(file, 'utf8')
    } catch { return { ok: false, reason: 'unreadable' } }
    const parsed = M.parseImport(text)
    if (!parsed.ok) return parsed
    const plan = M.importPlan(deps.loadSettings(), parsed.doc, { premium: !!deps.isPremium() })
    return Object.assign({ ok: true, file: path.basename(file), app: String(parsed.doc.app || '').slice(0, 40), exportedAt: String(parsed.doc.exportedAt || '').slice(0, 40) }, plan)
  }

  return { info, usage, writeBackup, readBackup }
}

module.exports = { create, bucketOf, BUCKETS, MAX_ENTRIES }
