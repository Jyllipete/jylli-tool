'use strict'
const test = require('node:test')
const assert = require('node:assert')
const P = require('../lib/home/proof')

const lever = (verdict, avgPct, lowPct, latPct, capped = false) => ({ lever: 'powerplan', verdict, avgPct, lowPct, latPct, capped })

test('only settings the tuner kept count, and the best gain is named by what it improved', () => {
  const t = P.tunerTile([{ name: 'FiveM', levers: [lever('keep', 3.1, 4.4, null), lever('drop', 9, 9, 9)] }, { name: 'Valorant', levers: [lever('keep', 0, 1.2, 4.1, true)] }])
  assert.deepStrictEqual(t, { kept: 2, best: { game: 'Valorant', lever: 'powerplan', kind: 'delay', pct: 4.1 } })
})

test('nothing kept, nothing shown', () => {
  assert.strictEqual(P.tunerTile([{ name: 'FiveM', levers: [lever(null, null, null, null), lever('unclear', null, null, null)] }]), null)
  assert.strictEqual(P.ledger({}).tiles.tuner, null)
  assert.strictEqual(P.ledger({ tuner: [{ name: 'FiveM', levers: [lever('keep', 5, 1, null)] }] }).hasProof, true)
})
