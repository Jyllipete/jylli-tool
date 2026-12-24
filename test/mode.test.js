const test = require('node:test')
const assert = require('node:assert')
const M = require('../js/mode')
const R = require('../js/routes')

test('a new profile starts Simple, one that finished first launch keeps the full app, a stored choice wins', () => {
  assert.equal(M.modeOf({}), 'simple')
  assert.equal(M.modeOf({ onboardingDone: true }), 'advanced')
  assert.equal(M.modeOf({ onboardingDone: true, experienceMode: 'simple' }), 'simple')
  assert.equal(M.modeOf({ experienceMode: 'advanced' }), 'advanced')
  assert.equal(M.modeOf({ experienceMode: 'junk' }), 'simple')
})

test('every Simple page is a real page, and only Simple mode holds pages back', () => {
  for (const x of M.SIMPLE) assert.ok(M.VIEWS[x.page] || R.resolve(x.page), x.page)
  for (const s of R.SECTIONS) for (const t of s.tabs) {
    assert.equal(M.blocks({ experienceMode: 'advanced' }, t.page), false, t.page)
    assert.equal(M.blocks({ experienceMode: 'simple' }, t.page), !M.simpleItem(t.page), t.page)
  }
})

test('the Simple screens never style the shared small-button class', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '../css/simple.css'), 'utf8')
  assert.doesNotMatch(css, /\.sm(?![\w-])[^}]*\{/)
})
