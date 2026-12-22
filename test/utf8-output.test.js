'use strict'
// Windows PowerShell and console tools write in the OEM code page. A garbled "ä" breaks paths, and the journal would write the
// garbled value back on Undo, so both runners ask for UTF-8.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const { exec } = require('child_process')
const { runFile, psEncoded, utf8Args, PS_UTF8, CMD_UTF8 } = require('../lib/shell')
const ledger = require('../lib/perf/spawn-ledger')

const NAME = 'Järvi Åke Öhman'
const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8')
const win = { skip: process.platform !== 'win32' }

test('PowerShell output keeps Finnish letters', win, async () => {
  const r = await runFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `'${NAME}'`])
  assert.strictEqual(r.out, NAME)
})

test('console tool output keeps Finnish letters', win, async () => {
  const out = await new Promise(res => exec(CMD_UTF8 + `powershell -NoProfile -Command "[Console]::Out.Write([string][char]0xE4 + [char]0xF6)"`, { windowsHide: true }, (e, o) => res(o)))
  assert.strictEqual(out, 'äö')
})

test('only PowerShell commands are changed, and encoded scripts carry the line too', () => {
  assert.deepStrictEqual(utf8Args('netsh.exe', ['-Command', 'x']), ['-Command', 'x'])
  assert.deepStrictEqual(utf8Args('C:\\a\\powershell.exe', ['-NoProfile', '-Command', 'x']), ['-NoProfile', '-Command', PS_UTF8 + 'x'])
  assert.strictEqual(Buffer.from(psEncoded('x'), 'base64').toString('utf16le'), PS_UTF8 + 'x')
})

test('main.js uses them in both runners', () => {
  assert.match(main, /'-Command', PS_UTF8 \+ command/)
  assert.match(main, /exec\(CMD_UTF8 \+ cmd,/)
})

test('the spawn counter still names the real program', () => {
  assert.strictEqual(ledger.exeName(CMD_UTF8 + 'reg query HKCU\\X'), 'reg')
  assert.strictEqual(ledger.cmdLabel(CMD_UTF8 + 'reg query HKCU\\X'), 'reg: query HKCU\\X')
})

test('the system file check works in any Windows language: sfc is read as UTF-16 and matched by message number', () => {
  const { sfcScript, MESSAGES } = require('../lib/sfc')
  const s = sfcScript('/verifyonly')
  assert.match(s, /OutputEncoding=\[Text\.Encoding\]::Unicode/)
  assert.match(s, /sfc\.exe\.mui/)
  assert.deepStrictEqual([...new Set(MESSAGES.map(m => m[0]))].sort(), ['clean', 'corrupt', 'pending'])
  for (const [, id] of MESSAGES) assert.ok(s.includes(',' + id + ')'), String(id))
  assert.match(main, /sfcScript\('\/verifyonly'\)/)
  const probe = require('../lib/diagnostics/probes').PROBES.find(p => p.id === 'health')
  assert.ok(probe.script.includes(s), 'Diagnostics runs the same check')
})

test('the 32-bit Program Files folder is written so PowerShell expands it with its space', () => {
  assert.doesNotMatch(main, /\$env:ProgramFiles\(x86\)/)
})

test('Steam\'s library files are read as UTF-8, so a library folder with "ä" in its name is found', () => {
  const root = path.join(__dirname, '..')
  for (const f of ['lib/auto-opti/probes2.js', 'lib/fivem/locate.js', 'main.js']) {
    for (const line of fs.readFileSync(path.join(root, f), 'utf8').split('\n')) {
      if (/Get-Content \$(vdf|manifest)\b|Get-Content \$m[ |]/.test(line)) assert.match(line, /Get-Content \$\w+[^|)]*-Encoding UTF8/, f)
    }
  }
})

test('a startup task whose program path is already quoted is not quoted again', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib/startup/detect.js'), 'utf8')
  assert.match(src, /ExpandEnvironmentVariables\(\$ex\.Trim\(\)\.Trim\('"'\)\)/)
})

test('Xbox game manifests are read as UTF-8, so a title with "™" or "ä" is not garbled', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8')
  assert.match(src, /config=\(Get-Content -Raw -Encoding UTF8 [^)]*\$c\); manifest=\(Get-Content -Raw -Encoding UTF8 [^)]*\$m\)/)
})

test('the store titles of GTA V and Siege as they are named today are recognised', () => {
  const known = require('../lib/games/known')
  for (const n of ['Grand Theft Auto V', 'Grand Theft Auto V Legacy', 'Grand Theft Auto V Enhanced']) assert.strictEqual(known.matchName(n).id, 'gtav', n)
  assert.strictEqual(known.matchName("Tom Clancy's Rainbow Six® Siege X").id, 'r6siege')
})

test('Pulse never lowers the parts of FiveM, game input or the driver host', () => {
  const P = require('../lib/pulse/plan')
  for (const n of ['FiveM_ChromeBrowser', 'FiveM_ROSService', 'GameInputRedistService', 'gamingservices', 'WUDFHost', 'MidiSrv', 'atk-hub-service']) assert.ok(P.isProtected(n), n)
  assert.ok(!P.isProtected('chrome'))
})

test('boot settings are read by element name, so a translated Yes still counts and Windows defaults do not', () => {
  const Bcd = require('../lib/bcd')
  const re = src => new RegExp(src.replace('(?m)', ''), 'm')
  for (const v of ['Yes', 'Kyllä', 'Ja']) assert.ok(re(Bcd.on('useplatformtick')).test(`useplatformtick         ${v}\r\n`), v)
  for (const v of ['No', 'Ei', 'Nein']) assert.ok(!re(Bcd.on('useplatformtick')).test(`useplatformtick         ${v}\r\n`), v)
  assert.ok(!re(Bcd.on('useplatformtick')).test('timeout                 30\r\n'))
  const stock = 'timeout                 30\r\nbootmenupolicy          Standard\r\n'
  assert.ok(!re(Bcd.is('timeout', '0')).test(stock))
  assert.ok(re(Bcd.is('timeout', '0')).test('timeout                 0\r\n'))
  assert.ok(!/bootmenupolicy\.\*Standard/.test(main))
})

test('the "already applied" scan is valid PowerShell 5.1 and its helpers and backslashes survive', () => {
  const Bcd = require('../lib/bcd')
  const head = 'const tweakScanR = await runPS(`'
  const i = main.indexOf(head) + head.length
  const raw = main.slice(i, main.indexOf('`, 45000)', i))
  // every backslash written in the source must reach PowerShell
  assert.deepStrictEqual(raw.match(/(?<!\\)(?:\\\\)*\\(?![\\`$])/g), null)
  assert.ok(!/(?<![\w$-])gp(?![\w-])/.test(raw), 'gp is a built-in alias and would win over a function of that name')
  const script = eval('`' + raw + '`')
  const file = require('path').join(require('os').tmpdir(), `jt-scan-parse-${process.pid}.ps1`)
  require('fs').writeFileSync(file, '\uFEFF' + script)
  try {
    const out = require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `$e=$null; $t=$null; $null=[System.Management.Automation.Language.Parser]::ParseFile('${file}',[ref]$t,[ref]$e); "errors=$($e.Count)"`], { encoding: 'utf8' })
    assert.match(out, /errors=0/)
  } finally { require('fs').unlinkSync(file) }
})
