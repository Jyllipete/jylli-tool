// lib/premium/catalog.js is the only list of what Premium opens. These tests keep it whole: a new Premium gate without a feature, a
// feature without a mark, words, a way there or a tag on screen, and an old-style Premium label coming back all fail here.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const C = require('../lib/premium/catalog')
const M = require('../js/premium/marks')
const Sign = require('../js/premium/sign')
const Status = require('../lib/premium/status')
const Page = require('../js/premium/page')
const Routes = require('../js/routes')

const read = f => fs.readFileSync(f, 'utf8')
function walk(dir, ext, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, ext, out)
    else if (e.name.endsWith(ext)) out.push(p.replace(/\\/g, '/'))
  }
  return out
}
const main = read('main.js')
// some IPC is registered by the module itself (lib/bios/ipc.js), so handlers are looked for in both
const wired = () => main + walk('lib', '.js').filter(f => !f.startsWith('lib/premium/')).map(read).join('\n')
const gates = C.FEATURES.flatMap(f => f.gates)
const has = gate => gates.includes(gate) || gates.some(g => g.endsWith('-*') && gate.startsWith(g.slice(0, -1)))
const engines = ['cpumem', 'gpu', 'power']
const premiumItems = name => require(`../lib/${name}/catalog`).ITEMS.filter(i => i.premium).map(i => i.id)
const Schema = require('../lib/settings/schema')
const settingKeys = () => Schema.LIST.filter(e => e.premium).map(e => e.key)

test('every Premium gate in main.js and lib/ belongs to a feature', () => {
  for (const m of main.matchAll(/requiresPremium\('([^']+)'\)/g)) assert.ok(has(m[1]), `main.js gate '${m[1]}' has no feature`)
  // lib/settings only refuses importing Premium settings (covered by the setting: gates); lib/premium is this list itself
  const skip = new Set(['settings', 'premium'])
  for (const file of walk('lib', '.js')) {
    const [, folder, rest] = file.split('/')
    const name = rest ? folder : folder.replace(/\.js$/, '')
    if (skip.has(name) || name === 'auth' || !/isPremium|premium_required/.test(read(file))) continue
    assert.ok(has('lib:' + name), `${file} checks Premium but no feature names lib:${name}`)
  }
  for (const e of engines) for (const id of premiumItems(e)) assert.ok(has(`${e}:${id}`), `${e} switch ${id} has no feature`)
  for (const key of settingKeys()) assert.ok(has('setting:' + key), `setting ${key} has no feature`)
  for (const group of require('../js/compete/pure').GROUPS) for (const r of group.rows) if (r.premium) assert.ok(has('compete:' + r.id), `Competitive Mode row ${r.id} has no feature`)
})

test('no feature names a gate that is gone', () => {
  const src = wired()
  const handlers = [...src.matchAll(/(?:ipcMain\.(?:handle|on)|\w+Handle)\(\s*'([^']+)'/g)].map(m => m[1])
  for (const gate of new Set(gates)) {
    const [kind, id] = gate.includes(':') ? gate.split(':') : [null, gate]
    if (!kind) {
      if (id.endsWith('-*')) assert.ok(handlers.some(h => h.startsWith(id.slice(0, -1))), `no handler matches ${id}`)
      else assert.ok(src.includes(`'${id}'`), `nothing mentions ${id} any more`)
    } else if (kind === 'lib') assert.ok(fs.existsSync(`lib/${id}`) || fs.existsSync(`lib/${id}.js`), `lib/${id} is gone`)
    else if (engines.includes(kind)) assert.ok(premiumItems(kind).includes(id), `${gate} is not a Premium switch any more`)
    else if (kind === 'setting') assert.ok(settingKeys().includes(id), `${gate} is not a Premium setting any more`)
  }
})

test('every feature has its own mark', () => {
  const seen = new Map()
  for (const f of C.FEATURES) {
    assert.ok(M.has(f.id), `${f.id} has no mark`)
    const d = M.path(f.id)
    assert.ok(!seen.has(d), `${f.id} shares its mark with ${seen.get(d)}`)
    seen.set(d, f.id)
    assert.strictEqual((d.match(/M/g) || []).length, 1, `${f.id}: a mark is one continuous line`)
  }
})

test('every feature has a name and a sentence in English and Finnish', () => {
  const LANG = vm.runInNewContext(['js/lang/en.js', 'js/lang/fi.js', 'js/lang/premium-en.js', 'js/lang/premium-fi.js'].map(read).join('\n') + ';LANG', { window: {} })
  for (const lang of ['en', 'fi']) for (const f of C.FEATURES) for (const k of ['name_', 'text_']) assert.ok(LANG[lang].premiumFeat[k + f.id], `${lang} ${k}${f.id}`)
  assert.deepStrictEqual(Object.keys(LANG.en.premiumPage).sort(), Object.keys(LANG.fi.premiumPage).sort())
  for (const g of C.GROUPS) assert.ok(LANG.en.premiumPage['group_' + g] && LANG.en.premiumPage['groupS_' + g], g)
})

test('every feature leads somewhere that exists', () => {
  const tabs = Routes.SECTIONS.flatMap(s => s.tabs)
  const mode = read('js/mode.js')
  for (const f of C.FEATURES) {
    assert.ok(C.GROUPS.includes(f.group), f.id)
    if (f.to.open === 'auto-opti') continue
    const tab = tabs.find(t => t.page === f.to.page && (!f.to.tab || t.id === f.to.tab))
    assert.ok(tab, `${f.id}: no tab for ${f.to.page}/${f.to.tab || ''}`)
    if (f.simple) assert.ok(mode.includes(`'${f.simple}'`), `${f.id}: Simple page ${f.simple} is gone`)
  }
})

test('every feature wears its tag somewhere in the app', () => {
  const src = walk('js', '.js').filter(f => !f.startsWith('js/premium/') && !f.startsWith('js/lang/')).map(read).join('\n') + read('index.html')
  const viaSwitch = f => f.gates.some(g => { const kind = g.split(':')[0]; return [...engines, 'setting'].includes(kind) && src.includes(`ofSwitch('${kind}'`) })
  for (const f of C.FEATURES) {
    const id = f.id
    const direct = new RegExp([
      `(?:tag|attrs|mark|show|head)\\(\\s*'${id}'`, `sig: '${id}'`, `\\? '${id}' :`, `: '${id}'`, `data-sg-open="${id}"`,
      `premiumId[^\\n]*'${id}'`, `'${id}'\\); return`,
    ].join('|'))
    assert.ok(direct.test(src) || viaSwitch(f), `${id} has no tag on any page`)
  }
})

test('the old Premium labels stay gone', () => {
  const old = /\b(cu-prem|db-prem|st-tag|cp-tag-lock|lg-fly-pro|sm-premium|su-lock|j-badge-pro|tagPremium)\b|(?:JylliIcons\.)?(?:svg|icon)\('(?:crown|gem)'/
  for (const file of [...walk('js', '.js').filter(f => !f.startsWith('js/lang/') && !/icons/.test(f)), ...walk('css', '.css'), 'index.html']) {
    const m = read(file).match(old)
    assert.ok(!m, `${file}: ${m && m[0]}`)
  }
})

test('a tag is lit only until the feature is used, and never for switches that lower protection', () => {
  const f = C.get('compete'), risky = C.get('tradeoffs')
  assert.strictEqual(Sign.stateOf(f, { premium: false, used: {}, on: {} }), 'locked')
  assert.strictEqual(Sign.stateOf(f, { premium: true, used: {}, on: {} }), 'new')
  assert.strictEqual(Sign.stateOf(f, { premium: true, used: { compete: 1 }, on: {} }), 'used')
  assert.strictEqual(Sign.stateOf(f, { premium: true, used: {}, on: { compete: true } }), 'used')
  assert.strictEqual(Sign.stateOf(risky, { premium: true, used: {}, on: {} }), 'used')
})

test('the Premium page lists unused features first and Simple mode only what it can open', () => {
  const groups = Page.plan(C, { simple: false, stateOf: f => (f.id === 'compete' ? 'used' : 'new') })
  assert.strictEqual(groups.flatMap(g => g.features).length, C.FEATURES.length)
  assert.strictEqual(groups[0].features[groups[0].features.length - 1].id, 'compete')
  const simple = Page.plan(C, { simple: true, stateOf: () => 'new' }).flatMap(g => g.features)
  assert.ok(simple.length > 0 && simple.every(f => f.simple))
})

test('state is reported as unknown rather than guessed, and says why a PC does not fit', () => {
  const states = Status.build({ settings: {}, files: {}, broken: ['autopilot'], gpu: 'AMD Radeon RX 7800 XT', fivem: false })
  assert.strictEqual(Object.keys(states).length, C.FEATURES.length)
  assert.strictEqual(states.autopilot.state, 'unknown')
  assert.deepStrictEqual(states.powerFinder, { state: 'nofit', why: 'noNvidia' })
  assert.deepStrictEqual(states.fivem, { state: 'nofit', why: 'noFivem' })
})
