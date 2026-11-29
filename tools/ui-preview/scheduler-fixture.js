'use strict'
// Preview / test PC for the Scheduler tab: the REAL service (lib/scheduler) on a fake Task Scheduler. The fake reads the scripts the service builds, so
// create, edit, pause, delete, upgrade and "Run now" all round-trip; nothing touches Windows. States: ?sc=full|first|legacy|running|failing|missed|noadmin|fail
const Scheduler = require('../../lib/scheduler')
const S = require('../../lib/scheduler/scripts')
const catalog = require('../../lib/scheduler/catalog')
const O = require('../../lib/scheduler/occurrences')

const H = 3600000, D = 24 * H, MB = 1024 * 1024
const ENV = { ProgramData: 'C:\\ProgramData', SystemRoot: 'C:\\Windows', SystemDrive: 'C:', TEMP: 'C:\\Users\\Preview\\AppData\\Local\\Temp', LOCALAPPDATA: 'C:\\Users\\Preview\\AppData\\Local', USERPROFILE: 'C:\\Users\\Preview' }
const FS = { existsSync: p => !/D3DSCache|MEMORY\.DMP|LiveKernelReports/.test(p), readdirSync: () => [] }
const GAMES = ['FortniteClient-Win64-Shipping.exe', 'GTA5.exe', 'cs2.exe', 'FiveM.exe']
const unq = s => String(s).replace(/''/g, "'")
const pad = n => String(n).padStart(2, '0')
const stamp = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00` }

function triggerOf(when, now) {
  const base = { c: '', s: '', d: 0, w: 0, di: 0, r: '', delay: '' }
  if (when.kind === 'startup' || when.kind === 'logon') return { ...base, c: when.kind === 'startup' ? 'MSFT_TaskBootTrigger' : 'MSFT_TaskLogonTrigger', delay: when.delay ? `PT${when.delay}M` : '' }
  const s = S.startAt(when, now - 30 * D)
  if (when.kind === 'hourly') return { ...base, c: 'MSFT_TaskTimeTrigger', s, r: `PT${when.hours}H` }
  if (when.kind === 'daily') return { ...base, c: 'MSFT_TaskDailyTrigger', s, di: 1 }
  return { ...base, c: 'MSFT_TaskWeeklyTrigger', s, d: when.days.reduce((a, d) => a | (1 << d), 0), w: when.every }
}

function parseRegister(script, now) {
  const get = rx => { const m = rx.exec(script); return m ? m[1] : null }
  const base = { c: '', s: get(/\$tr\.StartBoundary = '([^']+)'/) || '', d: 0, w: 0, di: 0, r: '', delay: get(/\$tr\.Delay = '([^']+)'/) || '' }
  let t = base
  if (/-AtStartup/.test(script)) t = { ...base, c: 'MSFT_TaskBootTrigger' }
  else if (/-AtLogOn/.test(script)) t = { ...base, c: 'MSFT_TaskLogonTrigger' }
  else if (/-Once -At/.test(script)) t = { ...base, c: 'MSFT_TaskTimeTrigger', r: `PT${get(/-RepetitionInterval \(New-TimeSpan -Hours (\d+)\)/)}H` }
  else if (/-Daily -At/.test(script)) t = { ...base, c: 'MSFT_TaskDailyTrigger', di: 1 }
  else {
    const days = (get(/-DaysOfWeek ([A-Za-z,]+)/) || '').split(',')
    t = { ...base, c: 'MSFT_TaskWeeklyTrigger', w: Number(get(/-WeeksInterval (\d+)/)), d: days.reduce((a, n) => a | (1 << S.DAY_NAMES.indexOf(n)), 0) }
  }
  const desc = get(/-Description '((?:[^']|'')*)'/)
  return {
    name: get(/Register-ScheduledTask -TaskPath '[^']*' -TaskName '(JT_[^']+)'/), path: S.TASK_PATH, desc: desc ? unq(desc) : '', state: /\nDisable-ScheduledTask/.test(script) ? 'Disabled' : 'Ready',
    triggers: [t], wake: /-WakeToRun/.test(script), catchUp: /-StartWhenAvailable/.test(script), noBattery: !/-AllowStartIfOnBatteries/.test(script),
    args: get(/-Argument '([^']+)'/), last: '', next: '', result: 267011, missed: 0, createdAt: now,
  }
}

function build(state, premium, opts = {}) {
  const now = () => (opts.now ? opts.now() : Date.now())
  const pc = { tasks: [], receipts: '', saved: null, scripts: [], runMs: opts.runMs || 4500, deny: false, probeFails: state === 'fail', dropWrites: false }
  const find = (path, name) => pc.tasks.find(t => t.name === name && t.path === path)

  function nextOf(t) {
    if (t.state === 'Disabled') return ''
    const spec = S.decodeSpec(t.args)
    const when = spec ? spec.when : t.legacyWhen
    if (!when || !O.isTimed(when)) return ''
    const anchor = t.triggers[0].s ? Date.parse(t.triggers[0].s) : null
    const [n] = O.after(when, now(), 1, anchor)
    return n ? new Date(n).toISOString() : ''
  }

  function receipt(task, at, status, steps, reason = '', ms = 4200) {
    pc.receipts += JSON.stringify({ v: 1, task, at: new Date(at).toISOString(), ms, status, reason, steps }) + '\n'
  }
  const fakeStep = (id, scale = 1) => {
    if (id === 'free-ram') return { id, ok: true, memMB: Math.round(1400 * scale) }
    if (!catalog.isSweep(catalog.get(id))) return { id, ok: true }
    const mb = { 'clean-temp': 640, 'clean-errorlogs': 210, 'clean-deliveryopt': 380, 'clean-nvidia': 910, 'clean-downloads': 1500 }[id] || 120
    return { id, ok: true, freed: Math.round(mb * MB * scale), files: Math.round(mb * scale * 1.7), inUse: id === 'clean-temp' ? 6 : 0, tooNew: id === 'clean-temp' ? 41 : 0, personal: id === 'clean-temp' ? 2 : 0 }
  }

  async function runPS(script) {
    pc.scripts.push(script)
    if (script.includes("'JJSCHED:'")) {
      if (pc.probeFails) return { ok: false, out: '', err: 'The Task Scheduler service is not running' }
      const tasks = pc.tasks.map(t => ({ ...t, next: t.nextFixed || nextOf(t), legacyWhen: undefined, createdAt: undefined, nextFixed: undefined }))
      return { ok: true, out: 'JJSCHED:' + JSON.stringify({ ok: true, admin: state !== 'noadmin', defrag: 'Ready', tasks }) }
    }
    if (script.includes("'JJLIVE:'")) {
      const m = /Get-ScheduledTask -TaskPath '([^']*)' -TaskName '(JT_[^']+)'/.exec(script)
      const t = m && find(m[1], m[2])
      return { ok: true, out: 'JJLIVE:' + JSON.stringify(t ? { state: t.state, result: t.result, last: t.last } : { state: 'Missing' }) }
    }
    if (state === 'noadmin') {
      if (script.includes('Register-ScheduledTask')) return { ok: true, out: 'JJERR:Access is denied.' }
      return { ok: true, out: [...script.matchAll(/'JJITEM:(JT_[A-Za-z0-9_\-]+)\|ok'/g)].map(m => `JJITEM:${m[1]}|Access is denied.`).join('\n') }
    }
    if (script.includes('Register-ScheduledTask')) {
      if (pc.deny) return { ok: true, out: 'JJERR:The request is not supported.' }
      const t = parseRegister(script, now())
      if (!pc.dropWrites) { const old = find(t.path, t.name); if (old) Object.assign(old, t, { last: old.last, result: old.result }); else pc.tasks.push(t) }
      return { ok: true, out: 'JJOK' }
    }
    const out = []
    for (const m of script.matchAll(/try \{ (Unregister|Enable|Disable|Start)-ScheduledTask -TaskPath '([^']*)' -TaskName '(JT_[^']+)'/g)) {
      const [, verb, path, name] = m
      const t = find(path, name)
      if (!t) { out.push(`JJITEM:${name}|The system cannot find the file specified.`); continue }
      out.push(`JJITEM:${name}|ok`)
      if (pc.dropWrites) continue
      if (verb === 'Unregister') pc.tasks = pc.tasks.filter(x => x !== t)
      else if (verb === 'Enable') t.state = 'Ready'
      else if (verb === 'Disable') t.state = 'Disabled'
      else {
        const startedAt = now()
        t.state = 'Running'; t.result = 267009; t.last = new Date(startedAt).toISOString()
        const done = () => {
          const spec = S.decodeSpec(t.args)
          const ids = spec ? spec.steps : [catalog.legacyStep(t.name)].filter(Boolean)
          t.state = 'Ready'; t.result = 0
          if (spec) receipt(t.name, startedAt + 900, 'ok', ids.map(id => fakeStep(id, 0.4)), '', pc.runMs)
        }
        if (opts.schedule) opts.schedule(done, pc.runMs); else { const h = setTimeout(done, pc.runMs); if (h.unref) h.unref() }
      }
    }
    return { ok: true, out: out.join('\n') }
  }

  /** A routine as the app would have registered it. */
  function add(name, raw, extra = {}) {
    const spec = catalog.normalizeSpec({ ...raw, ack: true }).spec
    const encoded = S.encodeScript(S.taskScript({ name, spec, env: ENV, games: GAMES, fs: FS }))
    pc.tasks.push({
      name, path: S.TASK_PATH, desc: spec.label, state: 'Ready', triggers: [triggerOf(spec.when, now())], wake: spec.opts.wake, catchUp: spec.opts.catchUp, noBattery: spec.opts.acOnly,
      args: '-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ' + encoded, last: '', next: '', result: 267011, missed: 0, ...extra,
    })
    return spec
  }
  function addLegacy(name, legacyWhen, extra = {}) {
    pc.tasks.push({ name, path: S.LEGACY_PATH, desc: '', state: 'Ready', triggers: [triggerOf(legacyWhen, now())], wake: false, catchUp: true, noBattery: true, args: '-NonInteractive -WindowStyle Hidden -EncodedCommand SQBlAHgA', last: '', next: '', result: 0, missed: 0, legacyWhen, ...extra })
  }
  /** `n` past runs, `gap` apart, the newest `ago` ms old. */
  function history(name, spec, n, gap, ago, marks = {}) {
    for (let i = n - 1; i >= 0; i--) {
      const at = now() - ago - i * gap
      const status = marks[i] || 'ok'
      const scale = 0.35 + ((i * 7 + name.length * 3) % 10) / 12
      const steps = status === 'skipped' ? [] : spec.steps.map((id, k) => (status === 'failed' && k === spec.steps.length - 1 ? { id, ok: false, err: 'Access is denied' } : fakeStep(id, scale)))
      receipt(name, at, status, steps, status === 'skipped' ? 'game' : '')
    }
    const t = pc.tasks.find(x => x.name === name)
    if (t && n) { t.last = new Date(now() - ago).toISOString(); t.result = marks[0] === 'failed' ? 1 : 0 }
  }

  function seed() {
    if (state === 'first' || state === 'fail') return
    if (state === 'legacy') {
      addLegacy('JT_ClearTemp', { kind: 'startup', delay: 0 }, { last: new Date(now() - 5 * H).toISOString() })
      addLegacy('JT_FlushDNS', { kind: 'daily', time: '03:00' }, { last: new Date(now() - 11 * H).toISOString() })
      addLegacy('JT_WindowsUpdate', { kind: 'weekly', days: [1], time: '12:00', every: 1 }, { desc: '', state: 'Disabled' })
      const a = add('JT_flushdns_p3x9aa', { steps: ['flush-dns'], when: { kind: 'logon' } })
      history('JT_flushdns_p3x9aa', a, 3, D, 6 * H)
      return
    }
    const tune = add('JT_routine_k4m2qa', { steps: ['clean-temp', 'clean-errorlogs', 'clean-deliveryopt', 'flush-dns'], when: { kind: 'weekly', days: [0, 3], time: '03:00' }, label: 'Weekly tune-up', opts: { wake: true } })
    history('JT_routine_k4m2qa', tune, 9, 3.5 * D, 7 * H, { 4: 'skipped' })
    const signin = add('JT_routine_b81zqe', { steps: ['clean-temp', 'flush-dns'], when: { kind: 'logon', delay: 2 } })
    history('JT_routine_b81zqe', signin, 10, 0.9 * D, 2.5 * H, { 0: 'skipped', 6: 'skipped' })
    const shader = add('JT_nvidia_7hw0ce', { steps: ['clean-nvidia'], when: { kind: 'weekly', days: [6], time: '04:00', every: 4 } })
    history('JT_nvidia_7hw0ce', shader, 3, 28 * D, 3 * D)
    const drive = add('JT_optimizedrive_m0d5ll', { steps: ['optimize-drive'], when: { kind: 'weekly', days: [5], time: '22:00' }, opts: { catchUp: false } }, { state: 'Disabled' })
    history('JT_optimizedrive_m0d5ll', drive, 2, 7 * D, 16 * D)
    if (state === 'running') { const t = pc.tasks[0]; t.state = 'Running'; t.result = 267009; t.last = new Date(now() - 20000).toISOString() }
    if (state === 'failing') {
      const ram = add('JT_freeram_z2c4vv', { steps: ['free-ram'], when: { kind: 'hourly', hours: 2 } })
      history('JT_freeram_z2c4vv', ram, 8, 2 * H, 0.6 * H, { 0: 'failed', 1: 'failed' })
      const daily = add('JT_nvidia_q9q9q9', { steps: ['clean-nvidia', 'clean-temp'], when: { kind: 'daily', time: '05:30' }, label: 'Morning scrub' })
      history('JT_nvidia_q9q9q9', daily, 6, D, 9 * H)
    }
    if (state === 'missed') pc.tasks[2].missed = 2
  }
  seed()

  const state_ = state === 'first' ? null : { lastSeenAt: now() - 30 * H, dismissed: [] }
  pc.saved = state_
  const events = []
  const svc = Scheduler.create({
    env: ENV, fs: FS, runPS, now, later: opts.later,
    isPremium: () => premium,
    state: { read: () => (pc.saved ? JSON.parse(JSON.stringify(pc.saved)) : null), write: v => { pc.saved = JSON.parse(JSON.stringify(v)) } },
    receipts: { read: () => pc.receipts, write: t => { pc.receipts = t } },
    gameExes: () => GAMES,
    gpuVendors: () => ['nvidia'],
    restoreSchedule: () => (state === 'first' ? null : { days: 7, nextAt: now() + 2 * D + 5 * H }),
    emit: (ch, p) => {
      events.push({ ch, p })
      const name = { 'sched2-changed': 'onSched2Changed', 'sched2-run': 'onSched2Run' }[ch]
      if (name && !opts.now) (globalThis.__previewEvents || (globalThis.__previewEvents = [])).push({ name, data: p })
    },
  })
  return { svc, pc, events, add, receipt }
}

const rigs = new Map()
function rig(state, premium) {
  const key = state + '|' + premium
  if (!rigs.has(key)) rigs.set(key, build(state, premium))
  return rigs.get(key)
}

async function respond(name, args, ctx) {
  const { svc } = rig(ctx.sc || 'full', !!ctx.premium)
  const a = (args && args[0]) || {}
  try {
    switch (name) {
      case 'sched2Scan': return await svc.scan({ force: !!a.force })
      case 'sched2Preview': return await svc.preview(a.spec)
      case 'sched2Create': return await svc.create(a.spec)
      case 'sched2Update': return await svc.update(a.id, a.spec)
      case 'sched2Remove': return await svc.remove(a.ids)
      case 'sched2Toggle': return await svc.toggle(a.ids, !!a.on)
      case 'sched2Run': return await svc.runNow(a.id)
      case 'sched2Upgrade': return await svc.upgrade(a.id)
      case 'sched2History': return svc.history(a.id)
      case 'sched2Ack': return svc.ack()
      case 'sched2Dismiss': return svc.dismiss(a.id)
      default: return undefined
    }
  } catch (e) { return { ok: false, error: String((e && e.message) || e) } }
}

module.exports = { respond, rig, build, ENV, FS }
