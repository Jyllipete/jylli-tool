'use strict'
// `detect-games` lists every curated title with an `installed` flag. Setup, the first moves, the Premium pitch and Fixes only act on the installed ones.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const C = require('../js/concierge')
const known = require('../lib/games/known')

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
const SCAN = [{ id: 'cs2', name: 'Counter-Strike 2', installed: true }, { id: 'rust', name: 'Rust', installed: false }, { id: 'fivem', name: 'FiveM', installed: true }]
const NONE = SCAN.map(g => ({ ...g, installed: false }))

test('installedGames: only what is on this PC; both answer shapes and a failed scan are fine', () => {
  assert.deepStrictEqual(C.installedGames(SCAN).map(g => g.id), ['cs2', 'fivem'])
  assert.deepStrictEqual(C.installedGames({ games: SCAN }).map(g => g.id), ['cs2', 'fivem'])
  for (const v of [NONE, [], null, undefined, {}]) assert.deepStrictEqual(C.installedGames(v), [])
})
test('pickedGames: every installed game is ticked at first; saved picks lose what is not here and survive a failed scan', () => {
  assert.deepStrictEqual(C.pickedGames(null, SCAN), ['cs2', 'fivem'])
  assert.deepStrictEqual(C.pickedGames(null, NONE), [])
  assert.deepStrictEqual(C.pickedGames([], SCAN), [], 'the user unticked everything')
  assert.deepStrictEqual(C.pickedGames(['rust', 'fivem'], SCAN), ['fivem'])
  assert.deepStrictEqual(C.pickedGames(['rust'], NONE), [])
  assert.deepStrictEqual(C.pickedGames(['rust'], []), ['rust'])
})
test('first moves: the game count is the installed games, also with picks saved by an older setup', () => {
  const move = (games, picks) => C.recommend({ sysInfo: { fivemInstalled: false }, profile: { useCase: 'fps', comfort: 'expert', priorities: [], games: picks }, games, health: { restorePoint: true }, settings: {}, isPremium: true }, {}).find(m => m.id === 'game')
  assert.strictEqual(move(SCAN, null).vars.n, 2)
  assert.strictEqual(move(SCAN, ['cs2', 'rust', 'apex']).vars.n, 1)
  assert.strictEqual(move(NONE, ['cs2', 'rust']), undefined)
})
test('every page that uses the list goes through the shared rule', () => {
  for (const f of ['js/arrival/view.js', 'js/premium.js', 'js/fixes/page.js']) assert.match(read(f), /JylliConcierge\.installedGames\(/, f)
})
test('a leftover folder is not an install: a program has to be in it', () => {
  const { hasProgram } = require('../lib/games/library')
  const tree = files => dir => { const at = dir + '\\', out = new Map(); for (const f of files) if (f.startsWith(at)) { const [name, ...rest] = f.slice(at.length).split('\\'); out.set(name, { name, dir: rest.length > 0 }) } return [...out.values()] }
  const has = (...files) => hasProgram('D:\\G', tree(files.map(f => 'D:\\G\\' + f)))
  assert.strictEqual(has('Discovery\\.sentry-native\\8db5.run\\session.json', 'Discovery\\.sentry-native\\8db5.run.lock'), false, 'what THE FINALS leaves behind')
  assert.strictEqual(has(), false)
  assert.strictEqual(has('cs2.EXE'), true)
  assert.strictEqual(has('readme.txt', 'Discovery\\Binaries\\Win64\\Discovery.exe'), true)
  assert.strictEqual(hasProgram('D:\\G', () => null), true, 'unreadable: not ruled out')
})
test('main.js: a game a store says is installed counts, wherever its folder is', () => {
  const main = read('main.js'), body = main.slice(main.indexOf("ipcMain.handle('detect-games'"), main.indexOf('// ─── Competitive Mode ──'))
  assert.match(body, /getGamesRegistry\(\)\)\.games\) \{ const k = GamesKnown\.matchName\(g\.name\)/)
  assert.match(body, /installed: !!\(installPath \|\| stores\[game\.id\]\)/)
  const ids = [...body.matchAll(/\{ id:'([^']+)'/g)].map(m => m[1])
  assert.ok(ids.length >= 18); for (const id of ids) assert.ok(known.BY_ID[id], id + ' must be a curated id, or the store lookup cannot find it')
  assert.strictEqual(known.matchName('Call of Duty®').id, 'warzone')
})
