const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const vm = require('node:vm')

// showPage() is run as it stands in index.html, with just enough of the app around it to reach the clean-up.
function app() {
  const src = fs.readFileSync('index.html', 'utf8').replace(/\r\n/g, '\n')
  const fn = src.match(/\nfunction showPage\(page, tabId\) \{\n[\s\S]*?\n\}\n/)[0]
  const host = { dataset: {}, style: {}, classList: { add() {}, remove() {} }, innerHTML: '', offsetWidth: 0, querySelectorAll: () => [] }
  let pending = null
  const ran = []
  const ctx = {
    window: { matchMedia: () => ({ matches: true }) },
    document: { getElementById: () => host, querySelector: () => null, querySelectorAll: () => [] },
    setTimeout: f => { pending = f; return 1 }, clearTimeout() {},
    settings: {}, _NAV_ORDER: [], _pageCleanupFns: {}, _PAGE_CACHE: new Map(),
    JylliMode: { view: () => null, blocks: () => false, isSimple: () => false },
    JylliRoutes: { resolve: () => null, ALIASES: {} },
    JylliSimple: { builder: () => null }, Shell: { render() {}, TAB_BUILDERS: {} },
    api: { discordSetPage: () => Promise.resolve(), analyticsPageVisit: () => Promise.resolve() },
  }
  vm.createContext(ctx)
  vm.runInContext('var currentPage = "dashboard"\n' + fn, ctx)
  // what a builder does when it mounts: register what leaving the page has to stop
  const mount = page => { ctx._pageCleanupFns[page] = () => ran.push(page) }
  const flush = async () => { const f = pending; pending = null; if (f) await f().catch(() => {}) }
  return { ran, mount, flush, show: page => ctx.showPage(page) }
}

test('rebuilding the page that is open runs its clean-up first', async () => {
  const a = app()
  a.show('pulse'); await a.flush(); a.mount('pulse')
  a.show('pulse'); await a.flush()   // the plan changed
  assert.deepStrictEqual(a.ran, ['pulse'])
})

test('a second click during the exit animation still cleans up the page that was on screen', async () => {
  const a = app()
  a.show('pulse'); await a.flush(); a.mount('pulse')
  a.show('cleanup')                  // never built
  a.show('settings'); await a.flush()
  assert.deepStrictEqual(a.ran, ['pulse'])
})
