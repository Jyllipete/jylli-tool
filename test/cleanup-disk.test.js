'use strict'
// The drive reader: the native helper and the JavaScript stand-in must give the same answers, and neither may follow a link.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawn, spawnSync } = require('child_process')
const Disk = require('../lib/cleanup/disk')

const EXE = path.join(__dirname, '..', 'assets', 'disk', 'JylliDisk.exe')
function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-disk-'))
  const put = (rel, size, fill = 1) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.alloc(size, fill)) }
  put('app/Cache/data_0', 5000); put('app/Cache/index', 100); put('app/big.iso', 300000, 7); put('copy/big-again.iso', 300000, 7); put('copy/other.iso', 300000, 8); put('ä ö/x.txt', 10)
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-out-'))
  fs.writeFileSync(path.join(outside, 'keep.bin'), Buffer.alloc(9999))
  try { fs.symlinkSync(outside, path.join(root, 'link'), 'junction') } catch { /* no junction here */ }
  return { root, outside, done: () => { for (const d of [root, outside]) fs.rmSync(d, { recursive: true, force: true }) } }
}

async function answers(disk, root) {
  const scan = await disk.scan([root])
  const rel = p => path.win32.relative(root, p)
  const list = l => l.map(i => [rel(i.path), i.bytes]).sort((a, b) => a[0].localeCompare(b[0]))
  return {
    total: [scan.files, scan.bytes],
    sizes: (await disk.size([path.join(root, 'app'), path.join(root, 'app', 'big.iso'), path.join(root, 'nope')])).map(i => i && i.bytes),
    children: list((await disk.children(root)).items),
    dirs: list(await disk.dirs(['cache'])),
    largest: list(await disk.largest({ min: 200000 })),
    search: list(await disk.search('big')),
    dupes: (await disk.dupes([root], { min: 1000 })).groups.map(g => [g.bytes, g.paths.map(rel).sort()]),
  }
}

test('the JavaScript reader: totals, questions, identical files, no link is followed', async () => {
  const t = tree()
  const a = await answers(Disk.create({}), t.root)
  assert.deepStrictEqual(a.total, [6, 905110])
  assert.deepStrictEqual(a.sizes, [305100, 300000, null])
  assert.deepStrictEqual(a.dirs, [['app\\Cache', 5100]])
  assert.deepStrictEqual(a.dupes, [[300000, ['app\\big.iso', 'copy\\big-again.iso']]], 'same size, different content is not a copy')
  t.done()
})

test('the native reader answers exactly what the JavaScript one does', async t => {
  if (process.platform !== 'win32') return t.skip('Windows only')
  if (!fs.existsSync(EXE)) {
    const b = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, '..', 'tools', 'JylliDisk', 'build.ps1')], { windowsHide: true })
    if (b.status !== 0 || !fs.existsSync(EXE)) return t.skip('the helper could not be built here')
  }
  const tr = tree()
  const native = Disk.create({ exe: EXE, spawn })
  t.after(() => { native.stop(); tr.done() })
  assert.strictEqual(native.native(), true)
  const a = await answers(native, tr.root), b = await answers(Disk.create({}), tr.root)
  assert.deepStrictEqual(a, b)
  fs.writeFileSync(path.join(tr.root, 'app', 'new.bin'), Buffer.alloc(1000))
  await native.refresh([path.join(tr.root, 'app')])
  assert.strictEqual((await native.size([tr.root]))[0].bytes, a.total[1] + 1000, 'a refreshed folder updates its parents')
})

test('a helper that will not run is replaced by the JavaScript reader', async () => {
  const tr = tree()
  const disk = Disk.create({ exe: process.execPath, spawn: (_, __, o) => spawn(process.execPath, ['-e', 'process.exit(1)'], o) })
  assert.strictEqual((await disk.scan([tr.root])).files, 6)
  assert.strictEqual(disk.native(), false)
  disk.stop(); tr.done()
})
