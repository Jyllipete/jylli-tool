'use strict'
const test = require('node:test')
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')
const root = path.join(__dirname, '..')
const catalog = require('../lib/art/catalog')
const known = require('../lib/games/known')
const apps = require('../lib/apps/known')
const art = require('../js/ui/art')
const { readIcon, localFile } = require('../lib/art/exe-icon')
const { createArt, iconPath, AT_ONCE } = require('../lib/art')

/** Width and height of a WebP file (VP8, VP8L or VP8X). */
function webpSize(file) {
  const b = fs.readFileSync(path.join(root, file))
  assert.strictEqual(b.toString('latin1', 8, 12), 'WEBP', file)
  const kind = b.toString('latin1', 12, 16)
  if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1]
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
  const v = b.readUInt32LE(21)
  return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]
}

test('every known game has a tall cover, a wide cover and an icon of the right shape', () => {
  for (const k of known.KNOWN) {
    const a = catalog.game(k.id)
    assert.ok(a, k.id)
    assert.deepStrictEqual(webpSize(a.tall), [600, 900], a.tall)
    assert.deepStrictEqual(webpSize(a.wide), [616, 353], a.wide)
    assert.deepStrictEqual(webpSize(a.icon), [128, 128], a.icon)
  }
  assert.deepStrictEqual(Object.keys(catalog.GAMES).sort(), known.KNOWN.map(k => k.id).sort())
})

test('every known program has a logo, and no logo file is left over', () => {
  for (const a of apps.APPS) assert.ok(catalog.app(a.id) && fs.existsSync(path.join(root, catalog.app(a.id).icon)), a.id)
  const used = apps.APPS.map(a => path.basename(catalog.app(a.id).icon)).sort()
  assert.deepStrictEqual(fs.readdirSync(path.join(root, 'assets', 'art', 'apps')).sort(), used)
  for (const f of used.filter(f => f.endsWith('.svg'))) assert.ok(!/<script|\son\w+=|href="http/i.test(fs.readFileSync(path.join(root, 'assets', 'art', 'apps', f), 'utf8')), f)
})

test('a game or program is found by any way a page names it', () => {
  const id = ref => art.resolve(ref).id
  for (const [ref, want] of [[{ name: 'CS2 / CS:GO' }, 'cs2'], [{ id: 'csgo' }, 'cs2'], [{ name: 'cs2.exe' }, 'cs2'], [{ id: 'steam:730', name: 'Counter-Strike 2' }, 'cs2'],
    [{ exe: 'FiveM_b3889_GTAProcess.exe' }, 'fivem'], [{ name: 'Discord' }, 'discord'], [{ name: 'Google Chrome' }, 'chrome'], [{ exe: 'msedge.exe' }, 'edge'], [{ app: 'steam' }, 'steam']]) assert.strictEqual(id(ref), want, JSON.stringify(ref))
  assert.strictEqual(art.resolve({ name: 'Rust Hour' }).kind, 'other')
})

test('the markup: shipped art is in it at once; anything else is a monogram that names where to look', () => {
  assert.match(art.icon({ app: 'discord' }), /data-art-id="discord".*assets\/art\/apps\/discord\.svg/)
  assert.match(art.cover({ id: 'fivem' }, { wide: true }), /assets\/art\/games\/fivem-wide\.webp/)
  assert.match(art.icon({ name: '<b>x', path: 'C:\\a\\b.exe' }), /data-art-src="C:\\a\\b\.exe"[^>]*><b>B<\/b>/)
  assert.match(art.cover({ id: 'steam:1', name: 'Zed' }), /data-art-cover="steam:1".*data-art-src="game:steam:1"/)
  assert.ok(!art.icon({ name: '"><img>' }).includes('<img>'))
})

test('no page draws game or program art past the shared component', () => {
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
  const files = [...walk(path.join(root, 'js')), path.join(root, 'index.html'), path.join(root, 'pulse.html'), path.join(root, 'main.js')].filter(f => /\.(js|html)$/.test(f))
  for (const f of files) assert.ok(!/assets[\\/](games|apps)[\\/]/.test(fs.readFileSync(f, 'utf8')), path.relative(root, f))
})

/** A minimal .ico with one image of the given size. */
function ico(width, image) {
  const h = Buffer.alloc(22)
  h.writeUInt16LE(1, 2); h.writeUInt16LE(1, 4); h[6] = width & 0xff; h[7] = width & 0xff; h.writeUInt16LE(1, 10); h.writeUInt16LE(32, 12)
  h.writeUInt32LE(image.length, 14); h.writeUInt32LE(22, 18)
  return Buffer.concat([h, image])
}

test('icon reader: an icon file, this Node.js as a program, and everything that has none', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jylli-art-'))
  const put = (n, b) => { const p = path.join(dir, n); fs.writeFileSync(p, b); return p }
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(60)])
  assert.deepStrictEqual(await readIcon(put('a.ico', ico(256, png))), { url: 'data:image/png;base64,' + png.toString('base64'), size: 256 })
  const small = await readIcon(put('b.ico', ico(16, Buffer.alloc(40))))
  assert.strictEqual(small.size, 16); assert.ok(small.url.startsWith('data:image/x-icon;base64,'))
  if (process.platform === 'win32') assert.ok((await readIcon(process.execPath)).size >= 32)
  for (const [n, b] of [['c.exe', Buffer.from('MZ')], ['d.exe', Buffer.alloc(4096)], ['e.ico', ico(32, png).subarray(0, 30)], ['f.exe', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200, 0xff)])]]) assert.strictEqual(await readIcon(put(n, b)), null, n)
  assert.strictEqual(await readIcon(path.join(dir, 'missing.exe')), null)
  for (const p of ['\\\\server\\share\\a.exe', '//server/a.exe', 'C:\\\\x.exe', 'relative.exe', 'C:\\a.dll', null]) { assert.strictEqual(localFile(p), false, String(p)); assert.strictEqual(await readIcon(p), null) }
  fs.rmSync(dir, { recursive: true, force: true })
})

test('art service: cached by file date, nothing is read while a game runs, a process name is listed once', async () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(8)])
  const file = ico(64, png)
  let opens = 0, mtime = 1, game = false, lists = 0, most = 0, open = 0
  const fsFake = { promises: {
    stat: async () => ({ mtimeMs: mtime, size: file.length }),
    open: async () => { opens++; most = Math.max(most, ++open); return { read: async (b, o, len, pos) => ({ bytesRead: file.copy(b, o, pos, pos + len) }), close: async () => { open-- } } },
    readFile: async () => { throw new Error('none') },
  } }
  const svc = createArt({ fs: fsFake, gameRunning: () => game, listProcesses: async () => { lists++; return [{ Name: 'tool', Path: 'C:\\t\\tool.ico' }] } })
  await svc.icon('C:\\a.ico'); await svc.icon('C:\\A.ico'); assert.strictEqual(opens, 1)
  mtime = 2; await svc.icon('C:\\a.ico'); assert.strictEqual(opens, 2)
  game = true; mtime = 3
  assert.ok(await svc.icon('C:\\a.ico'), 'what is cached is still answered')
  assert.strictEqual(await svc.icon('C:\\new.ico'), null); assert.strictEqual(await svc.processIcon('tool'), null)
  assert.deepStrictEqual([opens, lists], [2, 0])
  game = false
  const [x, y] = await Promise.all([svc.processIcon('tool.exe'), svc.processIcon('Tool')])
  assert.ok(x && y); assert.strictEqual(lists, 1)
  most = 0; await Promise.all(Array.from({ length: 20 }, (_, i) => svc.icon('C:\\' + i + '.ico')))
  assert.ok(most <= AT_ONCE)
  assert.strictEqual(iconPath('"C:\\x\\app.exe",0'), 'C:\\x\\app.exe')
  assert.strictEqual(iconPath('MsiExec.exe /X{1}'), null)
})
