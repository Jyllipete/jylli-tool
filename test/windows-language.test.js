'use strict'
// Windows translates tool output with the display language (Finnish installs are common among users). These patterns broke features.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..')
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
const files = [path.join(root, 'main.js'), ...walk(path.join(root, 'lib')).filter(f => /\.(js|ps1)$/.test(f))]
const BAD = [
  [/Get-Counter\s+["'\\]/, 'Get-Counter paths are translated: use CIM perf classes or .NET PerformanceCounter'],
  [/(Select-String|-match)\s+'[^']*(Power Scheme GUID|Power Setting Index)/, 'powercfg labels are translated: match the GUID or the hex value'],
  [/netsh int[^\n]*\)\s*-i?match/, 'netsh labels are translated: use Get-NetTCPSetting'],
  [/\bDISM(\.exe)?\s+\/Online/i, 'DISM output is translated: pass /English first'],
  [/icacls[^\n]*\/grant(:r)?\s+["']?(Users|Administrators|Everyone)\b/i, 'built-in group names are translated: use the SID'],
]

test('no script depends on translated Windows output in the known ways', () => {
  const found = []
  for (const f of files) {
    fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      // a command whose output is thrown away may be worded in any language
      if (/^\s*(\/\/|#|\*)/.test(line) || /\bsource:/.test(line) || /2?>\$null['"`]|\| Out-Null/.test(line)) return
      for (const [rx, why] of BAD) if (rx.test(line)) found.push(`${path.relative(root, f)}:${i + 1} ${why}`)
    })
  }
  assert.deepStrictEqual(found, [])
})
