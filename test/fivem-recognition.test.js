'use strict'
// FiveM is recognised by every feature that knows games: the library, Competitive Mode, the watcher, CPU & Memory, Cleanup and the first moves.
// Its game file carries the game build (FiveM_b3258_GTAProcess.exe), so nothing may depend on one build's name.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Loc = require('../lib/fivem/locate')
const known = require('../lib/games/known')
const library = require('../lib/games/library')
const exes = require('../lib/games/exes')
const stats = require('../lib/games/stats')
const registry = require('../lib/games-registry')
const launch = require('../lib/compete/launch')
const Compete = require('../lib/compete')
const P = require('../lib/compete/plan')
const targets = require('../lib/gameauto/targets')
const cleanup = require('../lib/cleanup/targets')
const concierge = require('../js/concierge')

const ROOT = 'C:\\Users\\Järvi\\AppData\\Local\\FiveM'
const SUB = ROOT + '\\FiveM.app\\data\\cache\\subprocess\\'
const GAME = SUB + 'FiveM_b3889_GTAProcess.exe'
const entry = () => registry.scan({ io: {}, fivem: ROOT })[0]

/** A real folder tree: FiveM.exe, FiveM.app and the given game files. */
function install(t, base, games = []) {
  const root = path.join(base, 'FiveM'), sub = path.join(root, 'FiveM.app', 'data', 'cache', 'subprocess')
  fs.mkdirSync(sub, { recursive: true })
  for (const f of [path.join(root, 'FiveM.exe'), path.join(sub, 'FiveM_ChromeBrowser'), ...games.map(g => path.join(sub, g))]) fs.writeFileSync(f, 'x')
  return root
}
function temp(t) { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'jy-fivem-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d }

test('locate: the usual folder wins, another folder is found through the registry value, a stale value is ignored', t => {
  const usual = temp(t), other = temp(t), env = { LOCALAPPDATA: usual }
  const moved = install(t, other, ['FiveM_b3258_GTAProcess.exe'])
  const at = lastRun => Loc.rootOf({ fs, path, env, lastRun })
  assert.strictEqual(at(moved + '\\FiveM.app\\'), moved, 'the value FiveM writes ends in FiveM.app\\')
  assert.strictEqual(at(moved), moved)
  assert.strictEqual(at('Z:\\gone\\FiveM.app\\'), path.join(usual, 'FiveM'))
  assert.strictEqual(at('..\\FiveM'), path.join(usual, 'FiveM'), 'only a full local path counts')
  const home = install(t, usual)
  assert.strictEqual(at(moved), home)
  assert.strictEqual(Loc.parseLastRun('JJLR:C:\\Users\\Järvi\\AppData\\Local\\FiveM\\FiveM.app\\\r\n'), 'C:\\Users\\Järvi\\AppData\\Local\\FiveM\\FiveM.app\\')
  assert.strictEqual(Loc.parseLastRun('JJLR:\r\n'), null); assert.strictEqual(Loc.parseLastRun(''), null)
})
test('locate: every game build on disk is listed, helpers are not; the FiveM tab uses the same folder', async t => {
  const root = install(t, temp(t), ['FiveM_b3258_GTAProcess.exe', 'FiveM_GTAProcess.exe', 'FiveM_ROSLauncher.exe'])
  const names = Loc.exesIn({ fs, path, root }).map(p => path.basename(p)).sort()
  assert.deepStrictEqual(names, ['FiveM.exe', 'FiveM_GTAProcess.exe', 'FiveM_b3258_GTAProcess.exe'].sort())
  const loc = await Loc.locate({ fs, path, env: { LOCALAPPDATA: 'Q:\\none', APPDATA: 'Q:\\none' }, root: () => root })
  assert.ok(loc.installed); assert.strictEqual(loc.appDir, path.join(root, 'FiveM.app')); assert.strictEqual(loc.exes.length, 3)
})

test('library: FiveM is a game of its own, apart from GTA V, and only when it is installed', () => {
  assert.deepStrictEqual(registry.scan({ io: {} }), [])
  const lib = library.build({ registry: [entry(), { id: 'steam:271590', source: 'steam', name: 'Grand Theft Auto V Legacy', install: 'D:\\gta' }] })
  const fivem = library.find(lib, 'fivem'), gta = library.find(lib, 'gtav')
  assert.deepStrictEqual([fivem.id, fivem.name, fivem.knownId, fivem.pulse, fivem.launchable], ['fivem', 'FiveM', 'fivem', 'fivem', true])
  assert.deepStrictEqual([gta.id, gta.pulse], ['steam:271590', null])
  assert.strictEqual(known.knownIdOf('fivem'), 'fivem')
  const s = stats.byGame(lib, [{ game: { id: 'fivem' }, durationSec: 60, startedAt: 1 }, { game: { id: 'gtav' }, durationSec: 30, startedAt: 2 }])
  assert.deepStrictEqual([s.fivem.seconds, s['steam:271590'].seconds], [60, 30], 'FiveM play time is not counted as GTA V')
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'games', known.BY_ID.fivem.icon)))
})
test('executables: every build of the game file is known; the launcher is never taken for the game, not even as a guess', () => {
  const g = library.build({ registry: [entry()] })[0]
  const files = [{ path: ROOT + '\\FiveM.exe', size: 5e6 }, { path: GAME, size: 8e5 }, { path: SUB + 'FiveM_b3258_GTAProcess.exe', size: 8e5 }]
  assert.deepStrictEqual(exes.locate(g, files).map(e => [e.exe, e.source]), [['FiveM_b3889_GTAProcess.exe', 'known'], ['FiveM_b3258_GTAProcess.exe', 'known']])
  assert.deepStrictEqual(exes.locate(g, files.slice(0, 1)), [])
  const lines = ['@@FiveM.exe|' + ROOT + '\\FiveM.exe', '@@FiveM_SteamChild.exe|' + SUB + 'FiveM_SteamChild.exe']
  assert.strictEqual(exes.learn(g, lines), null)
  assert.strictEqual(exes.learn(g, [...lines, '@@FiveM_b3889_GTAProcess.exe|' + GAME]).path, GAME)
})
test('watcher: the running build is FiveM with its Pulse preset, and it is listed once', () => {
  const t = targets.build({ presets: { fivem: { name: 'FiveM', exe: 'FiveM_GTAProcess' } }, known: known.KNOWN })
  const m = targets.match(new Set(['fivem', 'fivem_b3889_gtaprocess']), t)
  assert.deepStrictEqual([m.id, m.name, m.pulse, m.exe], ['fivem', 'FiveM', 'fivem', 'fivem_b3889_gtaprocess.exe'])
  assert.deepStrictEqual([targets.match(new Set(['gta5']), t).id, targets.match(new Set(['fivem']), t)], ['gtav', null])
  assert.strictEqual(targets.describe(t).filter(x => x.id === 'fivem').length, 1)
})

test('launch: Explorer starts FiveM (it refuses to run elevated), and the desktop shortcut accepts it', () => {
  assert.deepStrictEqual(launch.launchFor({ id: 'fivem', install: ROOT }), { kind: 'shell', target: ROOT + '\\FiveM.exe' })
  assert.strictEqual(launch.launchFor({ id: 'fivem' }), null)
  assert.strictEqual(launch.launchFor({ id: 'fivem', install: 'relative' }), null)
  assert.strictEqual(launch.idFromArgv(['x.exe', '--compete', 'fivem']), 'fivem')
})

// Competitive Mode with a FiveM whose processes the test controls.
function rig() {
  const log = [], ended = []
  const L = n => '@@' + n + '|' + (n === 'FiveM.exe' ? ROOT + '\\' : SUB) + n
  const pc = { procs: [], others: [], pid: 10 }
  const mk = id => async ctx => { log.push(id + ':' + ctx.game.exe); return { ok: true } }
  const svc = Compete.create({
    isPremium: () => true, resolveGame: id => (id === 'fivem' ? { id, name: 'FiveM', install: ROOT, only: Loc.isGameExe } : null),
    listLines: async () => [...pc.procs.map(L), ...pc.others], lookup: async exe => ({ pid: pc.pid, name: exe.replace('.exe', ''), st: String(pc.pid), cls: 'Normal' }),
    alive: async g => pc.pid === g.pid && pc.procs.some(p => p.toLowerCase() === g.exe),
    launch: async () => { pc.procs = ['FiveM.exe', 'FiveM_b3258_GTAProcess.exe'] },
    facts: async () => ({ form: 'desktop', activePlan: { guid: P.BALANCED, name: 'Balanced' }, highPerfAvailable: true, coreKinds: [], logical: 16 }),
    apply: { priority: mk('priority'), eco: mk('eco'), power: mk('power') }, undo: { power: async () => { log.push('undo:power') } },
    store: { load: () => null, save() {}, remove() {} }, emit: (c, p) => { if (c === 'compete-ended') ended.push(p) }, prefs: { read: () => ({}), write() {} },
    pollMs: 5, waitMs: 1000, rejoinMs: 1000,
  })
  return { svc, pc, log, ended }
}
const until = async (fn, ms = 2000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await new Promise(r => setTimeout(r, 5)) } }

test('Competitive Mode: works on the game file, follows it to another game build, and ends when FiveM closes', async () => {
  const r = rig()
  await r.svc.start({ gameId: 'fivem' })
  await until(() => r.svc.status().state === 'running' && r.log.length === 3)
  assert.deepStrictEqual(r.log, ['priority:fivem_b3258_gtaprocess.exe', 'eco:fivem_b3258_gtaprocess.exe', 'power:fivem_b3258_gtaprocess.exe'], 'never the launcher')
  r.pc.procs = ['FiveM.exe']                                              // the server wants another build: the game file closes …
  await new Promise(x => setTimeout(x, 30)); assert.strictEqual(r.svc.status().state, 'running')
  r.pc.pid = 11; r.pc.procs = ['FiveM.exe', 'FiveM_b3889_GTAProcess.exe'] // … and the other one starts
  await until(() => r.log.length === 5)
  assert.deepStrictEqual(r.log.slice(3), ['priority:fivem_b3889_gtaprocess.exe', 'eco:fivem_b3889_gtaprocess.exe'], 'only what belongs to one process is applied again')
  assert.strictEqual(r.svc.status().exe, 'fivem_b3889_gtaprocess.exe')
  r.pc.procs = []; r.pc.others = ['@@chrome.exe|C:\\chrome.exe']               // the player quits: nothing of FiveM is left, so no waiting for a restart
  const t0 = Date.now()
  await until(() => r.ended.length === 1)
  assert.ok(Date.now() - t0 < 700, 'well before rejoinMs'); assert.strictEqual(r.ended[0].why, 'game-closed'); assert.deepStrictEqual(r.log.slice(5), ['undo:power'])
})
test('Competitive Mode: nothing left of FiveM is told apart from a restart', () => {
  assert.ok(launch.anyFrom(['@@FiveM.exe|' + ROOT + '\\FiveM.exe'], ROOT))
  assert.ok(!launch.anyFrom(['@@x.exe|' + ROOT + ' old\\x.exe', '@@chrome.exe|C:\\chrome.exe'], ROOT)); assert.ok(!launch.anyFrom([], ROOT)); assert.ok(!launch.anyFrom(['@@a.exe|C:\\a.exe'], null))
})

test('Cleanup: the cache is cleaned where FiveM is, and only its rebuildable folders', () => {
  const t = cleanup.get('fivem-clear-cache')
  const usual = cleanup.resolveRoots(t, { LOCALAPPDATA: 'C:\\L' }, fs), moved = cleanup.resolveRoots(t, { LOCALAPPDATA: 'C:\\L', JYLLI_FIVEM_ROOT: 'D:\\Games\\FiveM' }, fs)
  assert.ok(usual.every(p => p.startsWith('C:\\L\\FiveM\\FiveM.app\\data\\'))); assert.strictEqual(moved.length, usual.length)
  assert.ok(moved.every(p => p.startsWith('D:\\Games\\FiveM\\FiveM.app\\data\\') && !/\\(cache|server-cache)$/.test(p)))
})
test('first moves: the FiveM tab is suggested when FiveM is installed, not because the scan knows GTA V', () => {
  const input = fivemInstalled => ({ sysInfo: { fivemInstalled }, profile: { useCase: 'fps', comfort: 'expert', priorities: [] }, games: [{ id: 'gtav', name: 'GTA V' }], health: { restorePoint: true }, settings: {}, isPremium: true })
  const has = v => concierge.recommend(input(v), {}).some(m => m.id === 'fivem')
  assert.deepStrictEqual([has(true), has(false), has(undefined)], [true, false, true])
})

test('main.js: FiveM is looked up in one place, and no live list depends on one game build', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8')
  assert.strictEqual((main.match(/'FiveM\.app'/g) || []).length, 1, 'fivemAppDir() is the only path')
  assert.match(main, /GamesRegistry\.scan\(\{[^\n]*fivem: \(await fivemFind\(\)\) \? fivemRoot\(\) : null/)
  assert.match(main, /gameNames: gameExeNames,/); assert.match(main, /const known = new Set\(gameExeNames\(\)\)/)
  // the process list calls the field Name: reading `name` marked no game at all
  const row = require('../lib/processes/model').legacy([{ pid: 1, name: 'FiveM_b3889_GTAProcess', ws: 1e9, cpu: 5 }])[0]
  assert.ok(row && 'Name' in row && !('name' in row)); assert.match(main, /const exe = String\(p\.Name \|\| ''\)[^\n]*exe !== 'fivem\.exe'/)
  assert.match(main, /find\(FvLoc\.isGameExe\)[\s\S]{0,200}exe: fvExe/, 'the detector hands on the real game file')
  assert.match(main, /_puGameExe = gameId === 'fivem' \? 'FiveM'/, 'Pulse never names FiveM as the background program')
  assert.match(main, /found\.push\(\{ id: 'fivem'/); assert.match(main, /only: g\.id === 'fivem' \? FvLoc\.isGameExe/)
  const db = main.slice(main.indexOf('const GAME_DATABASE = ['), main.indexOf('let _systemContext'))
  assert.ok(!/_gtaprocess/i.test(db))
})
