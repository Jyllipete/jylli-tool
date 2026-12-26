'use strict'
// The app's side of the stutter guard (tools/JylliGuard, assets/guard/JylliGuard.exe): starts it for one game, reads what it sees and
// does, and makes sure nothing stays lowered (stop, crash, leftover state). The helper gets the one keep list from here
// (lib/processes/protect.js); it has none of its own. Nothing here touches a process.
const Protect = require('../processes/protect')

const STOP_MS = 6000
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** The keep list as patterns for the helper. */
const keepPatterns = () => Protect.KEEP.map(r => r.source).concat('^(' + Protect.NAMES.map(escape).join('|') + ')$', '^jylli')

/**
 * deps: { spawn, fs, path, exe, dir, parentPid, onTick?(tick), log?(msg) }
 */
function create(deps) {
  const { spawn, fs, path } = deps
  const stateFile = path.join(deps.dir, 'guard-state.txt')
  const configFile = path.join(deps.dir, 'guard.json')
  let run = null        // { proc, acts, tick, report, gone, closed: Promise }

  const available = () => { try { return fs.existsSync(deps.exe) } catch { return false } }
  const send = text => { try { if (run && run.proc.stdin.writable) run.proc.stdin.write(text + '\n') } catch { /* the helper ended: stop() cleans up */ } }

  function read(r, line) {
    let m
    try { m = JSON.parse(line) } catch { return }
    if (m.t === 'tick') { r.tick = m; if (deps.onTick) deps.onTick(m) }
    else if (m.t === 'act') { r.acts++; if (deps.onAct) deps.onAct(m) }
    else if (m.t === 'gone') r.gone = true
    else if (m.t === 'end') r.report = { restored: m.restored, left: m.left, failed: m.failed, acts: m.acts || [] }
  }

  /** game: { pid }. opts: { act: lower what competes (false: only watch), gameDir } -> true when the helper is running */
  async function start(game, opts = {}) {
    if (run) await stop()
    if (!available() || !(game && game.pid > 0)) return false
    try {
      fs.mkdirSync(deps.dir, { recursive: true })
      fs.writeFileSync(configFile, JSON.stringify({ keep: keepPatterns(), gameDir: opts.gameDir || null }))
    } catch { return false }
    const args = ['--run', '--game', String(game.pid), '--parent', String(deps.parentPid), '--state', stateFile, '--config', configFile]
    if (opts.act) args.push('--act')
    let proc
    try { proc = spawn(deps.exe, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }) } catch { return false }
    const r = run = { proc, acts: 0, tick: null, report: null, gone: false, buffer: '' }
    let settle
    const started = new Promise(resolve => { settle = resolve })
    r.closed = new Promise(resolve => {
      const end = () => { r.ended = true; settle(false); resolve() }
      proc.on('error', end)
      proc.on('close', end)
    })
    proc.on('spawn', () => settle(true))
    if (proc.stdin) proc.stdin.on('error', () => {})
    proc.stdout.on('data', chunk => {
      const parts = (r.buffer + chunk.toString('utf8')).split('\n')
      r.buffer = parts.pop()
      for (const line of parts) if (line.trim()) read(r, line.trim())
    })
    if (proc.stderr) proc.stderr.on('data', chunk => { if (deps.log) deps.log('guard: ' + String(chunk).trim().slice(0, 300)) })
    return started
  }

  /** Runs the helper once to give back what a state file still lists. */
  function restoreLeftover() {
    if (!available() || !fs.existsSync(stateFile)) return Promise.resolve(false)
    return new Promise(resolve => {
      let proc
      try { proc = spawn(deps.exe, ['--restore', stateFile], { windowsHide: true, stdio: 'ignore' }) } catch { return resolve(false) }
      proc.on('error', () => resolve(false))
      proc.on('close', code => resolve(code === 0))
    })
  }

  /** -> { restored, left, failed, acts:[{ n, times, seconds, cpu, io }] } | null when no guard was running */
  async function stop() {
    const r = run
    if (!r) return null
    send('stop')
    try { r.proc.stdin.end() } catch { /* gone */ }
    const late = new Promise(resolve => { const t = setTimeout(() => resolve('late'), STOP_MS); if (t.unref) t.unref() })
    if (await Promise.race([r.closed, late]) === 'late') { try { r.proc.kill() } catch { /* gone */ } await r.closed }
    run = null
    await restoreLeftover()                 // normally there is nothing left: the helper removes the file itself
    return r.report
  }

  return {
    available, start, stop,
    recover: restoreLeftover,
    setActing: on => send(on ? 'on' : 'off'),
    retarget: game => { if (run) { run.gone = false; send('game ' + game.pid) } },
    acted: () => (run ? run.acts : 0),
    busy: () => (run && run.tick ? Math.max(run.tick.cpu || 0, run.tick.io > 0 ? 0.1 : 0) : 0),
    tick: () => (run ? run.tick : null),
    gameGone: () => !!(run && run.gone),
    running: () => !!(run && !run.ended),
    stateFile,
  }
}

module.exports = { create, keepPatterns }
