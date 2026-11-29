'use strict'
// Source-level guards for the Scheduler glue (main.js has no Electron-free harness): every call the page makes exists end to end, the page can only send
// specs and task names, and the legacy tab is gone.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n')
const main = read('main.js'), preload = read('preload.js'), page = read('js/scheduler/page.js'), svc = read('lib/scheduler/index.js'), html = read('index.html')
const kebab = name => 'sched2-' + name.slice('sched2'.length).toLowerCase()
const calls = [...new Set([...page.matchAll(/\bapi\.(sched2[A-Za-z]+)\(/g)].map(m => m[1]))]

test('every sched2 call has a preload method and a main handler', () => {
  assert.ok(calls.length >= 11, 'found ' + calls.join(','))
  for (const name of calls) {
    assert.match(preload, new RegExp(`^\\s{2}${name}:\\s+.*ipcRenderer\\.invoke\\('${kebab(name)}'`, 'm'), name)
    assert.ok(main.includes(`ipcMain.handle('${kebab(name)}'`), 'handler ' + kebab(name))
  }
})
test('no orphan handlers', () => {
  for (const m of main.matchAll(/ipcMain\.handle\('(sched2-[a-z]+)'/g)) assert.ok(preload.includes(`'${m[1]}'`), m[1])
})
test('live events exist on both ends', () => {
  for (const [on, ch] of [['onSched2Changed', 'sched2-changed'], ['onSched2Run', 'sched2-run']]) {
    assert.match(preload, new RegExp(`${on}:.*ipcRenderer\\.on\\('${ch}'`))
    assert.ok(svc.includes(`'${ch}'`), ch)
    assert.ok(page.includes(on))
  }
})
test('the page sends specs and task names only, and ids are checked in main', () => {
  const block = main.slice(main.indexOf('// ─── Scheduler ───'), main.indexOf('// ─── PC Health Score'))
  assert.match(block, /V\.isJylliTaskName/)
  assert.doesNotMatch(block, /r\.(path|cmd|command|script|file)\b/)
  for (const m of block.matchAll(/ipcMain\.handle\('sched2-[a-z]+'[^\n]*/g)) assert.doesNotMatch(m[0], /runPS\(/)
  assert.match(block, /isPremium: \(\) => !!auth && auth\.isPremium\(\)/)
})
test('the legacy tab is gone', () => {
  for (const ch of ['schedule-tweak', 'list-scheduled-tweaks', 'delete-scheduled-tweak', 'run-scheduled-tweak', 'toggle-scheduled-tweak', 'get-scheduled-task-history']) assert.ok(!main.includes(`ipcMain.handle('${ch}'`), ch)
  for (const old of ['doScheduleTask', 'loadScheduledTasks', 'SCHED_ACTION_DEFS']) assert.ok(!html.includes(old), old)
  assert.doesNotMatch(preload, /ScheduledTweak/)
})
test('the page is wired into the shell and every asset loads in order', () => {
  const files = ['css/scheduler.css', 'js/lang/scheduler-en.js', 'js/lang/scheduler-fi.js', 'lib/scheduler/occurrences.js', 'js/scheduler/pure.js', 'js/scheduler/views.js', 'js/scheduler/page.js']
  for (const f of files) { assert.ok(html.includes(`"${f}"`), f); assert.ok(fs.existsSync(path.join(root, f)), f) }
  assert.ok(html.indexOf('lib/scheduler/occurrences.js') < html.indexOf('js/scheduler/pure.js'))
  assert.match(read('js/pages/system-scheduler.js'), /JylliPremium\.build\(c, 'scheduler'\)[\s\S]*JylliSchedulerPage\.mount/)
  assert.match(read('js/shell.js'), /scheduler: c => buildScheduler\(c\)/)
  assert.match(read('js/tours.js'), /'scheduler-create': '#sd-compose', 'scheduler-tasks': '#sd-routines'/)
  assert.match(page, /compose\.id = 'sd-compose'/); assert.match(page, /listCard\.id = 'sd-routines'/)
})
test('the preview fixture answers every call', () => {
  const fx = read('tools/ui-preview/scheduler-fixture.js')
  for (const name of calls) assert.ok(fx.includes(`case '${name}'`), name)
  assert.match(read('tools/ui-preview/fixtures.js'), /\^sched2/)
})
