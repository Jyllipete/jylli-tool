'use strict'
// Undo for the files Auto-Optimize writes. The journal that names them lives in the user's own folder while the app runs as
// administrator, so a path read from it is never trusted: the destination must be the one settings file this feature writes,
// and the source must be a backup Jylli made itself.
const crypto = require('crypto')
const { isStrictSubpath } = require('../paths')

const MAX_BACKUPS = 20
const same = (path, a, b) => path.resolve(String(a)).toLowerCase() === path.resolve(String(b)).toLowerCase()
const sha1 = (fs, f) => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex')

/** A plain file (not a link) at this path, or nothing there yet. */
function plainOrAbsent(fs, f) {
  try { return !fs.lstatSync(f).isSymbolicLink() } catch (e) { return !!e && e.code === 'ENOENT' }
}

/** Copy `file` to a new, never reused name under `dir`. -> { file, sha } */
function backupFile({ fs, path, file, dir, name, now = Date.now }) {
  fs.mkdirSync(dir, { recursive: true })
  const dest = path.join(dir, `${name}-${now()}-${crypto.randomBytes(3).toString('hex')}.bak`)
  fs.copyFileSync(file, dest)
  try {
    const old = fs.readdirSync(dir).filter(f => f.startsWith(name + '-')).sort()
    for (const f of old.slice(0, Math.max(0, old.length - MAX_BACKUPS))) fs.unlinkSync(path.join(dir, f))
  } catch { /* keep what is there */ }
  return { file: dest, sha: sha1(fs, dest) }
}

/** deps: { fs, path, settingsFile() , backupDir() } */
function fileHandlers({ fs, path, settingsFile, backupDir }) {
  const isSettings = c => !!c && typeof c.file === 'string' && same(path, c.file, settingsFile()) && plainOrAbsent(fs, c.file)
  const put = (from, to) => { try { fs.copyFileSync(from, to); return true } catch { return false } }
  return {
    'fivem-gfx-file': {
      read: async c => { try { return { exists: true, value: sha1(fs, c.file) } } catch { return { exists: false } } },
      restore: async c => {
        if (!isSettings(c) || typeof c.backup !== 'string' || !isStrictSubpath(backupDir(), c.backup) || !plainOrAbsent(fs, c.backup)) return false
        try { if (c.sha && sha1(fs, c.backup) !== c.sha) return false } catch { return false }
        return put(c.backup, c.file)
      },
    },
    // Entries written by earlier versions: the backup sat next to the file and was compared by size.
    'file-backup': {
      read: async c => { try { return { exists: true, value: fs.statSync(c.file).size } } catch { return { exists: false } } },
      restore: async c => (isSettings(c) && typeof c.backup === 'string' && same(path, c.backup, c.file + '.bak') && plainOrAbsent(fs, c.backup) ? put(c.backup, c.file) : false),
    },
  }
}

module.exports = { fileHandlers, backupFile, sha1, plainOrAbsent, MAX_BACKUPS }
