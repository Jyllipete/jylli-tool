'use strict'
// Windows.old contains links into the live system. Recursive permission commands follow them (seen on Windows 11 with test folders),
// so its removal is left to Windows' own cleanup.
const test = require('node:test')
const assert = require('node:assert')
const S = require('../lib/cleanup/special')

test('Windows.old is removed by Windows itself, never by walking it with takeown, icacls or a recursive delete', () => {
  assert.doesNotMatch(S.OLDWIN_CLEAN, /takeown|icacls|rd \/s|rmdir|Remove-Item\b(?!Property)|-Recurse/i)
  assert.match(S.OLDWIN_CLEAN, /Previous Installations/)
  assert.match(S.OLDWIN_CLEAN, /cleanmgr\.exe.*\/sagerun:777/)
})

test('only that one cleanup is selected, and the selection is removed afterwards', () => {
  assert.strictEqual(S.OLDWIN_CLEAN.match(/Remove-ItemProperty[^\n]*StateFlags0777/g).length, 2)
  assert.strictEqual(S.OLDWIN_CLEAN.match(/Set-ItemProperty/g).length, 1)
})
