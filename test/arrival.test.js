const test = require('node:test')
const assert = require('node:assert')
const A = require('../js/arrival/pure')

test('greetingKey follows the time of day', () => {
  const want = { 3: 'greetNight', 5: 'greetMorning', 10: 'greetMorning', 11: 'greetDay', 16: 'greetDay', 17: 'greetEvening', 21: 'greetEvening', 22: 'greetNight', 24: 'greetNight' }
  for (const [h, key] of Object.entries(want)) assert.strictEqual(A.greetingKey(+h), key, h)
})

test('resumeScene continues an unfinished run, also one saved by the old setup', () => {
  assert.strictEqual(A.resumeScene(undefined), 'meet')
  assert.strictEqual(A.resumeScene({ scene: 'found' }), 'found')
  assert.strictEqual(A.resumeScene({ scene: 3 }), 'found')
  assert.strictEqual(A.resumeScene({ scene: 5 }), 'ask')
  assert.strictEqual(A.resumeScene({ scene: 'found', completedAt: 1 }), 'meet')
  assert.strictEqual(A.resumeScene({ scene: 'found', deferred: true }), 'meet')
  for (const scene of [0, 9, 'x']) assert.strictEqual(A.resumeScene({ scene }), 'meet')
})

test('the statistics question is asked only while it has no answer', () => {
  assert.deepStrictEqual(A.scenesFor(false), ['meet', 'use', 'found', 'ask', 'ready'])
  assert.deepStrictEqual(A.scenesFor(true), ['meet', 'use', 'found', 'ready'])
  assert.strictEqual(A.step('found', 1, false), 'ask')
  assert.strictEqual(A.step('found', 1, true), 'ready')
  assert.strictEqual(A.step('ready', -1, true), 'found')
  assert.strictEqual(A.step('meet', -1, true), 'meet')
  assert.strictEqual(A.step('ready', 1, true), 'ready')
  assert.strictEqual(A.step('ask', -1, true), 'found')   // still on the question: it stays a step
})

test('useCaseMap gives the existing Auto-Optimize presets', () => {
  assert.deepStrictEqual(['fps', 'open', 'stream', 'work', 'mix', null].map(A.useCaseMap), ['fps', 'open', 'stream', 'mix', 'mix', 'mix'])
})

test('guessUse preselects from the games found, and every use names real parts', () => {
  assert.strictEqual(A.guessUse([]), 'work')
  assert.strictEqual(A.guessUse(null), 'work')
  assert.strictEqual(A.guessUse([{ name: 'Counter-Strike 2' }, { name: 'VALORANT' }]), 'fps')
  assert.strictEqual(A.guessUse([{ id: 'fivem', name: 'FiveM' }]), 'open')
  assert.strictEqual(A.guessUse([{ name: 'Fortnite' }, { name: 'Cyberpunk 2077' }]), 'mix')
  assert.strictEqual(A.guessUse([{ name: 'Some Puzzle' }]), 'mix')
  for (const use of A.USES) assert.ok(A.partsForUse(use).every(p => ['cpu', 'ram', 'gpu', 'storage', 'display'].includes(p)), use)
  assert.strictEqual(A.partsForUse(null), null)
})

test('pickFindings: at most three, strongest first, one per part before a second', () => {
  const f = (id, impact) => ({ id, impact, titleKey: 't_' + id })
  const got = A.pickFindings([f('junk', 'low'), f('display-refresh', 'high'), f('display-wrong-gpu', 'high'), f('ram-xmp-off', 'high'), f('mouse-accel', 'low'), f('not-shown', 'high')])
  assert.strictEqual(got.length, 3)
  assert.deepStrictEqual(got.map(x => x.part), ['display', 'ram', 'storage'])
  assert.strictEqual(got[0].id, 'display-refresh')
  assert.deepStrictEqual(A.pickFindings([f('not-shown', 'high')]), [])
  assert.deepStrictEqual(A.pickFindings(undefined), [])
  assert.deepStrictEqual(A.pickFindings([f('display-refresh', 'high'), f('display-wrong-gpu', 'high')]).map(x => x.id), ['display-refresh', 'display-wrong-gpu'])
})

test('every finding setup can name is one the scan can produce, with words in both languages', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'arrival', 'pure.js'), 'utf8')
  const ids = [...src.slice(src.indexOf('const SHOWN'), src.indexOf('const IMPACT')).matchAll(/'([a-z0-9-]+)': \[/g)].map(m => m[1])
  assert.ok(ids.length > 25)
  const dir = require('path').join(__dirname, '..', 'lib', 'auto-opti')
  const engine = require('fs').readdirSync(dir).filter(n => n.endsWith('.js')).map(n => require('fs').readFileSync(require('path').join(dir, n), 'utf8')).join('\n')
  for (const id of ids) assert.ok(engine.includes(`'${id}'`), 'unknown finding id: ' + id)
})

test('both languages have the same setup strings', () => {
  const load = lang => { const LANG = { en: {}, fi: {} }; new Function('LANG', require('fs').readFileSync(require('path').join(__dirname, '..', 'js', 'lang', `arrival-${lang}.js`), 'utf8'))(LANG); return LANG[lang].arrival }
  const en = load('en'), fi = load('fi')
  assert.deepStrictEqual(Object.keys(fi), Object.keys(en))
  for (const k of Object.keys(en)) assert.deepStrictEqual((fi[k].match(/\{\w+\}/g) || []).sort(), (en[k].match(/\{\w+\}/g) || []).sort(), k)
})
