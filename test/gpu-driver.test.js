const test = require('node:test')
const assert = require('node:assert')
const nvdrs = require('../lib/gpu/nvdrs')
const games = require('../lib/gpu/games')
const { undoEntry } = require('../lib/journal')

const PM = nvdrs.SETTINGS.powerMode.id, CAP = nvdrs.SETTINGS.frameCap.id
const EXE = 'C:\\Games\\Race\\race.exe'

// A driver that keeps profiles in memory and answers the script the way the real one does.
function fakeDriver({ admin = true } = {}) {
  const profiles = { '': { name: 'Base Profile', predefined: false, values: { [PM]: { v: 1, user: true } } } }
  const scripts = []
  const run = script => {
    scripts.push(script)
    const req = JSON.parse(/\$in = '(.*)' \| ConvertFrom-Json/.exec(script)[1].replace(/''/g, "'"))
    let save = 0
    const done = {}
    for (const t of req.targets) {
      if (!t.writes) continue
      let p = profiles[t.exe], made = null, removed = false
      if (!admin) { save = -137; continue }
      if (!p && t.create && t.writes.some(w => w.value !== null)) { p = profiles[t.exe] = { name: t.create, predefined: false, values: {} }; made = t.create }
      for (const w of t.writes) {
        if (!p) continue
        if (w.value !== null) p.values[w.id] = { v: w.value, user: true }
        else if (w.shipped && p.shipped && p.shipped[w.id] != null) p.values[w.id] = { v: p.shipped[w.id], user: false }
        else delete p.values[w.id]
      }
      if (p && t.removeEmpty && p.name === t.removeEmpty && !p.predefined && !Object.keys(p.values).length) { delete profiles[t.exe]; removed = true }
      done[t.exe] = { made, removed, writes: t.writes.map(w => ({ id: w.id, status: 0 })) }
    }
    const targets = req.targets.map(t => {
      const p = profiles[t.exe]
      const values = p ? t.ids.map(id => {
        const x = p.values[id]
        return x ? { id, status: 0, set: x.user ? 1 : 0, shipped: p.shipped && p.shipped[id] != null ? 1 : 0, value: x.v } : { id, status: nvdrs.SETTING_NOT_FOUND, set: 0, shipped: 0, value: 0 }
      }) : []
      return { exe: t.exe, ids: t.ids, found: !!p, made: (done[t.exe] || {}).made, removed: (done[t.exe] || {}).removed, writes: (done[t.exe] || {}).writes || [null], values }
    })
    return { ok: true, out: 'JJNV:' + JSON.stringify({ ok: true, save, targets }) }
  }
  return { profiles, scripts, run }
}

function harness(o = {}) {
  const driver = fakeDriver(o)
  const dx = { ...(o.dx || {}) }
  const journal = []
  let premium = o.premium !== false
  const runPS = async script => {
    if (script.includes('JJNV:')) return driver.run(script)
    if (script.includes(games.MARK)) {
      const out = {}
      for (const m of /foreach \(\$n in @\((.*)\)\) \{/.exec(script)[1].matchAll(/'((?:[^']|'')*)'/g)) out[m[1]] = dx[m[1]] || ''
      return { ok: true, out: games.MARK + JSON.stringify(out) }
    }
    return { ok: true, out: '' }
  }
  const nv = nvdrs.create({ runPS })
  const svc = games.create({
    runPS, nv, isPremium: () => premium, nvidia: () => o.nvidia !== false,
    library: async () => [{ id: 'race', name: "Racer's Cup", exe: EXE }, { id: 'noexe', name: 'No program', exe: null }],
    runRecorded: async (control, action, meta, fn) => {
      const changes = []
      const ps = async script => {
        const set = /Set-ItemProperty .* -Name '((?:[^']|'')*)' -Value '((?:[^']|'')*)'/.exec(script), rem = /Remove-ItemProperty .* -Name '((?:[^']|'')*)'/.exec(script)
        if (set) dx[set[1]] = set[2]; else if (rem) delete dx[rem[1]]
        return { ok: true }
      }
      await fn(ps, async () => ({ ok: true }), c => changes.push(c))
      if (changes.length) journal.push({ control, action, meta, changes })
    },
  })
  return { svc, nv, driver, dx, journal, setPremium: v => { premium = v } }
}

test('settings: only listed values can be written, and a stored value reads back as its choice', () => {
  assert.strictEqual(nvdrs.valueFor('powerMode', 'max'), 1)
  assert.strictEqual(nvdrs.valueFor('powerMode', 'default'), null)
  assert.strictEqual(nvdrs.valueFor('powerMode', 7), undefined)
  assert.strictEqual(nvdrs.valueFor('frameCap', 141), 141)
  assert.strictEqual(nvdrs.valueFor('frameCap', 5), undefined)
  assert.strictEqual(nvdrs.valueFor('frameCap', 2000), undefined)
  assert.strictEqual(nvdrs.valueFor('nope', 'default'), undefined)
  assert.strictEqual(nvdrs.choiceFor('frameCap', { set: true, value: 197 }), 197)
  assert.strictEqual(nvdrs.choiceFor('shaderCache', { set: true, value: 16384 }), 'other')
  assert.strictEqual(nvdrs.choiceFor('powerMode', { set: false }), 'default')
  assert.strictEqual(nvdrs.choiceFor('powerMode', null), null)
})
test('script: exe paths stay inside their quotes, sizes and ids are the header\'s', () => {
  const s = nvdrs.buildScript([{ exe: "C:\\a'; Remove-Item x; '.exe", ids: [PM] }])
  assert.ok(s.includes("C:\\\\a''; Remove-Item x; ''.exe"))
  assert.ok(nvdrs.SOURCE.includes('const int SETTING = 12320, APP = 20492, PROFILE = 4116'))
  assert.strictEqual(PM, 0x1057EB71); assert.strictEqual(CAP, 0x10835002); assert.strictEqual(nvdrs.SETTINGS.shaderCache.id, 0x00AC8497)
  assert.strictEqual(nvdrs.parse('garbage').error, 'no-answer')
  assert.strictEqual(nvdrs.parse('JJNV:{"ok":true,"save":-137,"targets":[]}').error, 'not-admin')
})
test('state: card choice and driver settings per game, inherited frame cap visible for all games', async () => {
  const h = harness({ dx: { [EXE]: 'AppStatus=4096;GpuPreference=2;' } })
  h.driver.profiles[''].values[CAP] = { v: 197, user: true }
  const s = await h.svc.state()
  assert.strictEqual(s.games[0].card, 'high'); assert.strictEqual(s.games[1].card, null)
  assert.strictEqual(s.global.choices.powerMode, 'max'); assert.strictEqual(s.global.frameCap, 197)
  assert.strictEqual(s.games[0].driver.frameCap, 'default'); assert.strictEqual(s.games[1].driver, null)
  assert.deepStrictEqual(s.totals, { total: 1, elsewhere: 0, unset: 0, high: 1 })
  const amd = await harness({ nvidia: false }).svc.state()
  assert.strictEqual(amd.driverRead, false); assert.strictEqual(amd.driverError, 'not-nvidia'); assert.strictEqual(amd.games[0].card, 'default')
})
test('card: only GpuPreference changes, other options stay; default removes it', async () => {
  const h = harness({ dx: { [EXE]: 'AppStatus=4096;' }, premium: false })
  assert.ok((await h.svc.setCard({ id: 'race', card: 'high' })).ok)
  assert.strictEqual(h.dx[EXE], 'AppStatus=4096;GpuPreference=2;')
  assert.ok((await h.svc.setCard({ id: 'race', card: 'default' })).ok)
  assert.strictEqual(h.dx[EXE], 'AppStatus=4096;')
  assert.strictEqual((await h.svc.setCard({ id: 'noexe', card: 'high' })).error, 'unknown-game')
  assert.strictEqual((await h.svc.setCard({ id: 'race', card: 'turbo' })).error, 'unknown-choice')
  assert.strictEqual(games.mergePref('GpuPreference=2;', null), null)
  assert.strictEqual(games.cardOf('SwapEffectUpgradeEnable=1;'), 'default')
})
test('driver: a game without a profile gets one named after it; undo puts everything back and removes that profile', async () => {
  const h = harness()
  const r = await h.svc.setDriver({ scope: 'race', key: 'frameCap', choice: 141 })
  assert.ok(r.ok && r.verified)
  assert.strictEqual(h.driver.profiles[EXE].name, 'Jylli Tool - Racers Cup')
  assert.strictEqual(h.journal[0].changes[0].kind, 'nvidia-drs'); assert.strictEqual(h.journal[0].changes[0].before.exists, false); assert.strictEqual(h.journal[0].changes[0].after.value, 141)
  const u = await undoEntry(h.journal[0], { ps: async () => ({}), cmd: async () => ({}), handlers: { 'nvidia-drs': h.nv.undoHandler } })
  assert.ok(u.ok, JSON.stringify(u))
  assert.strictEqual(h.driver.profiles[EXE], undefined)
})
test('driver: NVIDIA\'s own per-game value is restored, not deleted; a value changed elsewhere is not overwritten', async () => {
  const h = harness()
  h.driver.profiles[EXE] = { name: 'Race (NVIDIA)', predefined: true, shipped: { [PM]: 0 }, values: { [PM]: { v: 0, user: false } } }
  assert.ok((await h.svc.setDriver({ scope: 'race', key: 'powerMode', choice: 'max' })).ok)
  const entry = h.journal[0]
  h.driver.profiles[EXE].values[PM] = { v: 5, user: true }
  const conflict = await undoEntry(entry, { handlers: { 'nvidia-drs': h.nv.undoHandler } })
  assert.strictEqual(conflict.ok, false); assert.strictEqual(h.driver.profiles[EXE].values[PM].v, 5)
  const forced = await undoEntry(entry, { handlers: { 'nvidia-drs': h.nv.undoHandler }, force: true })
  assert.ok(forced.ok); assert.deepStrictEqual(h.driver.profiles[EXE].values[PM], { v: 0, user: false })
  assert.ok(h.driver.profiles[EXE], "NVIDIA's profile is never removed")
})
test('driver: all games is free, per game is Premium, wrong scopes and other cards are refused, no rights is said', async () => {
  const h = harness({ premium: false })
  assert.strictEqual((await h.svc.setDriver({ scope: 'race', key: 'frameCap', choice: 141 })).error, 'premium_required')
  assert.ok((await h.svc.setDriver({ scope: 'all', key: 'textureQuality', choice: 'highPerformance' })).ok)
  assert.strictEqual((await h.svc.setDriver({ scope: 'all', key: 'frameCap', choice: 141 })).error, 'unknown-choice')
  assert.strictEqual(h.driver.profiles[''].values[CAP], undefined)
  assert.strictEqual((await harness({ nvidia: false }).svc.setDriver({ scope: 'all', key: 'powerMode', choice: 'max' })).error, 'not-nvidia')
  const n = harness({ admin: false })
  assert.strictEqual((await n.svc.setDriver({ scope: 'all', key: 'powerMode', choice: 'optimal' })).error, 'not-admin')
  assert.strictEqual(n.journal.length, 0)
})
test('driver: writing what is already there records nothing to undo', async () => {
  const h = harness()
  assert.ok((await h.svc.setDriver({ scope: 'all', key: 'powerMode', choice: 'max' })).ok)
  assert.strictEqual(h.journal.length, 0)
})
test('per game: FiveM gets one row per downloaded game build, newest first, helpers left out', () => {
  const dir = 'C:\\Users\\x\\AppData\\Local\\FiveM\\FiveM.app\\data\\cache\\subprocess'
  const names = ['FiveM_ChromeBrowser', 'FiveM_DumpServer', 'FiveM_b3258_GTAProcess.exe', 'FiveM_b3889_GTAProcess.exe']
  assert.deepStrictEqual(games.fivemRows(dir, names).map(r => [r.id, r.name]), [['fivem-b3889', 'FiveM (build 3889)'], ['fivem-b3258', 'FiveM (build 3258)']])
  assert.deepStrictEqual(games.fivemRows(dir, names.slice(3)), [{ id: 'fivem-b3889', name: 'FiveM', exe: dir + '\\FiveM_b3889_GTAProcess.exe', running: false }])
  assert.deepStrictEqual(games.fivemRows(dir, []), [])
})
