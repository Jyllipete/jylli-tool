'use strict'
// Safety rules of Auto-Optimize: what it may delete, what Undo may write, and that no second, unguarded way to run tweaks exists.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const controls = require('../lib/auto-opti/controls')

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
const OLD = new Date(Date.now() - 20 * 86400000)

function tree() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-ao-'))
  const put = (rel, old = true) => {
    const f = path.join(base, rel)
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, 'x'.repeat(100))
    if (old) fs.utimesSync(f, OLD, OLD)
    return f
  }
  return { base, put, rm: () => fs.rmSync(base, { recursive: true, force: true }) }
}

test('temp cleanup keeps links, shader caches, personal files and fresh files', { skip: process.platform !== 'win32' }, async () => {
  const t = tree()
  try {
    const junk = t.put('temp/setup-log.bin'), wintemp = t.put('win/Temp/old.tmp'), wu = t.put('win/SoftwareDistribution/Download/a/pkg.cab')
    const shader = t.put('temp/NVIDIA Corporation/NV_Cache/s.bin'), personal = t.put('temp/thesis.docx'), fresh = t.put('temp/new.bin', false)
    const outside = t.put('outside/keep.bin')
    fs.symlinkSync(path.join(t.base, 'outside'), path.join(t.base, 'temp', 'link'), 'junction')
    const env = { TEMP: path.join(t.base, 'temp'), SystemRoot: path.join(t.base, 'win') }
    let counted = 0
    const r = await controls.junkClean({ profile: { storage: {} }, env, runPS: async () => assert.fail('cleanup must not shell out'), count: (_, n) => { counted += n } })
    assert.deepStrictEqual([r.status, r.bytes, counted], ['ok', 300, 300])
    for (const f of [junk, wintemp, wu]) assert.ok(!fs.existsSync(f), 'removed ' + f)
    for (const f of [shader, personal, fresh, outside]) assert.ok(fs.existsSync(f), 'kept ' + f)
  } finally { t.rm() }
})

test('the update cache is left alone while a restart is pending', { skip: process.platform !== 'win32' }, async () => {
  const t = tree()
  try {
    const wu = t.put('win/SoftwareDistribution/Download/pkg.cab')
    const r = await controls.junkClean({ profile: { storage: { wuRebootPending: true } }, env: { TEMP: path.join(t.base, 'temp'), SystemRoot: path.join(t.base, 'win') }, count: () => {} })
    assert.strictEqual(r.status, 'skipped')
    assert.ok(fs.existsSync(wu))
  } finally { t.rm() }
})

test('there is one way to run Auto-Optimize: the old call that skipped the allowlist is gone', () => {
  const main = read('main.js'), preload = read('preload.js')
  for (const gone of ['run-auto-opti', 'runAutoOptiBody', 'buildAutoOptiSteps', 'auto-opti-progress', '_triggerGameAutoOptimize', 'auto-opti-metrics']) {
    assert.ok(!main.includes(gone), 'main.js still has ' + gone)
  }
  assert.ok(!/runAutoOpti:|onAutoOptiProgress|offAutoOptiProgress|aoMetrics/.test(preload))
  assert.ok(!read('index.html').includes('onAutoOptiProgress'))
})

test('undo only writes the FiveM settings file, and only from a backup Jylli made', async () => {
  const H = require('../lib/auto-opti/undo-handlers')
  const t = tree()
  try {
    const settings = t.put('roaming/CitizenFX/gta5_settings.xml'), dir = path.join(t.base, 'backups')
    const victim = t.put('victim.txt'), evil = t.put('evil.bin')
    fs.writeFileSync(evil, 'evil')
    const h = H.fileHandlers({ fs, path, settingsFile: () => settings, backupDir: () => dir })
    const before = fs.readFileSync(victim, 'utf8')
    // journal entries are user-writable: a changed path must be refused
    assert.strictEqual(await h['fivem-gfx-file'].restore({ file: victim, backup: evil }), false)
    assert.strictEqual(await h['fivem-gfx-file'].restore({ file: settings, backup: evil }), false)
    assert.strictEqual(await h['file-backup'].restore({ file: victim, backup: victim + '.bak' }), false)
    assert.strictEqual(await h['file-backup'].restore({ file: settings, backup: evil }), false)
    assert.strictEqual(fs.readFileSync(victim, 'utf8'), before)

    const bak = H.backupFile({ fs, path, file: settings, dir, name: 'gta5' })
    fs.writeFileSync(settings, 'changed')
    assert.strictEqual(await h['fivem-gfx-file'].restore({ file: settings, backup: bak.file, sha: bak.sha }), true)
    assert.strictEqual(fs.readFileSync(settings, 'utf8'), 'x'.repeat(100))
    // a backup edited after the fact is not put back
    fs.writeFileSync(bak.file, 'tampered')
    assert.strictEqual(await h['fivem-gfx-file'].restore({ file: settings, backup: bak.file, sha: bak.sha }), false)
  } finally { t.rm() }
})

test('two FiveM writes keep two backups, so undo restores the version from before its own run', () => {
  const H = require('../lib/auto-opti/undo-handlers')
  const t = tree()
  try {
    const f = t.put('s.xml'), dir = path.join(t.base, 'b')
    let n = 0
    const a = H.backupFile({ fs, path, file: f, dir, name: 'gta5', now: () => 1000 + n++ })
    fs.writeFileSync(f, 'second')
    const b = H.backupFile({ fs, path, file: f, dir, name: 'gta5', now: () => 1000 + n++ })
    assert.notStrictEqual(a.file, b.file)
    assert.strictEqual(fs.readFileSync(a.file, 'utf8'), 'x'.repeat(100))
    assert.strictEqual(fs.readFileSync(b.file, 'utf8'), 'second')
  } finally { t.rm() }
})
