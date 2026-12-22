'use strict'
// Windows translates powercfg's labels with the display language. The value the journal reads before a change is what Undo puts back.
const test = require('node:test')
const assert = require('node:assert')
const cp = require('../lib/cmd-parse')

const range = (ac, dc) => ['    Power Setting GUID: 0cc5b647-c1df-4637-891a-dec35c318583', '      Minimum Possible Setting: 0x00000000',
  '      Maximum Possible Setting: 0x00000064', '      Possible Settings increment: 0x00000001', `    ${ac}: 0x00000064`, `    ${dc}: 0x0000000a`, ''].join('\r\n')

for (const [lang, ac, dc] of [['English', 'Current AC Power Setting Index', 'Current DC Power Setting Index'],
  ['Finnish', 'Nykyinen verkkovirta-asetuksen indeksi', 'Nykyinen akkuvirta-asetuksen indeksi']]) {
  test(`powercfg values are read on a ${lang} Windows`, () => {
    const d = { kind: 'powercfg', scheme: 's', sub: 'u', setting: 'x' }
    assert.deepStrictEqual(cp.parseReadBack({ ...d, ac: true }, range(ac, dc), 0), { exists: true, value: '100' })
    assert.deepStrictEqual(cp.parseReadBack({ ...d, ac: false }, range(ac, dc), 0), { exists: true, value: '10' })
  })
}

test('output without two values is not turned into a number', () => {
  assert.deepStrictEqual(cp.parseReadBack({ kind: 'powercfg', ac: true }, 'The power scheme, subgroup or setting specified does not exist.', 0), { exists: false })
})
