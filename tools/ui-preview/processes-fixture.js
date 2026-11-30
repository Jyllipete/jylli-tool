// Processes answers for the browser preview: the REAL lib/processes service on a fake PC, so freeze / resume / end really round-trip.
// State comes from ?px= on /app (serve.js passes ctx.px):  full | frozen | noadmin | nocpu | fail      (add &tier=free for a free account)
const Proc = require('../../lib/processes')

// [name, instances, cpu% of one core per instance, working set MB per instance]
const PC = [
  ['chrome', 14, 14, 190], ['Discord', 5, 9, 150], ['FiveM_GTAProcess', 1, 190, 3400], ['OneDrive', 1, 52, 120], ['steam', 1, 2, 90], ['steamwebhelper', 6, 3, 110],
  ['Spotify', 4, 4, 130], ['SearchIndexer', 1, 36, 80], ['MsMpEng', 1, 28, 310], ['explorer', 1, 6, 160], ['dwm', 1, 22, 140], ['svchost', 38, 1, 24], ['obs64', 1, 30, 420],
  ['EasyAntiCheat_EOS', 1, 3, 40], ['RtkAudUService64', 2, 0, 14], ['a-very-long-program-name-that-does-not-fit-anywhere', 1, 44, 66], ['Jylli Tool', 4, 2, 95], ['nvcontainer', 3, 1, 45],
]

const rigs = new Map()
function rig(state, premium) {
  const key = state + '|' + premium
  if (rigs.has(key)) return rigs.get(key)
  const world = []
  let pid = 1200
  for (const [name, n, cpu, mb] of PC) for (let i = 0; i < n; i++) world.push({ pid: (pid += 12), name, st: String(134000000000000000n + BigInt(pid)), cpu: Math.round(cpu * (1 - i / (n + 2))), ws: Math.round(mb * (1 - i / (n * 2))), sus: 0 })
  let store = null
  const runPS = async script => {
    if (script.includes('JJPROCMETA')) {
      if (state === 'fail') return { ok: false, out: '', err: 'timeout' }
      const rows = world.map(p => `JJPROC2:${p.pid}|${p.name}|${p.st}|${state === 'nocpu' ? '' : p.sus === 2 ? 0 : Math.max(0, p.cpu + Math.round((Math.random() - .5) * 6))}|${p.ws * 1048576}|${p.ws * 786432}|${p.sus}`)
      return { ok: true, out: [`JJPROCMETA:12|16654320|5210000|${state === 'nocpu' ? 0 : 1}|${state === 'noadmin' ? 0 : 1}`, ...rows, 'JJPROCEND'].join('\n') }
    }
    const mode = /\$mode = '(\w+)'/.exec(script)[1]
    const items = JSON.parse(/\$items = ConvertFrom-Json '(.*)'/.exec(script)[1])
    await new Promise(r => setTimeout(r, 450))
    const out = items.map(i => {
      const at = world.findIndex(p => p.pid === i.id)
      if (at < 0) return `JJACT:GONE|${i.id}`
      const p = world[at], tail = `|${p.pid}|${p.name}|${p.st}`
      if (state === 'noadmin' && /onedrive|search/i.test(p.name)) return 'JJACT:DENIED' + tail
      if (mode === 'kill') { world.splice(at, 1); return 'JJACT:KILLED' + tail }
      p.sus = mode === 'freeze' ? 2 : 0
      return `JJACT:${mode === 'freeze' ? 'FROZEN' : 'THAWED'}` + tail
    })
    return { ok: true, out: out.join('\n') }
  }
  const svc = Proc.create({ runPS, isPremium: () => premium, isGameRunning: () => false, ownPids: () => [], state: { read: () => store, write: v => { store = JSON.parse(JSON.stringify(v)); return true } } })
  const r = { svc, ready: null }
  r.ready = (async () => {
    if (state === 'frozen') await svc.freeze(world.filter(p => p.name === 'OneDrive' || p.name === 'Spotify').map(p => ({ pid: p.pid, name: p.name, st: p.st })))
  })()
  rigs.set(key, r)
  return r
}

async function respond(name, args, ctx) {
  const r = rig(ctx.px || 'full', !!ctx.premium)
  await r.ready
  switch (name) {
    case 'proc2Scan': return r.svc.scan((args && args[0]) || {})
    case 'proc2Kill': return r.svc.kill(args[0])
    case 'proc2Freeze': return r.svc.freeze(args[0])
    case 'proc2Thaw': return r.svc.thaw(args && args[0])
    default: return undefined
  }
}

module.exports = { respond }
