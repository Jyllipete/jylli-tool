'use strict'
// The files FiveM leaves behind: CitizenFX logs and crash dumps. Reads them, never changes them. A log is parsed once: its
// summary is cached by name, size and time, so opening the tab again costs a directory listing.
const L = require('./launches')
const Sig = require('./signatures')

const LOG_RE = /^CitizenFX.*\.log$/i
const MAX_LOGS = 30                    // newest runs summarised
const MAX_BYTES = 8 * 1024 * 1024      // one log; a bigger one is read from its end
const MAX_CRASHES = 20
const CACHE_V = 3

function create({ fs, path, cache, now = Date.now, pause = () => new Promise(r => setImmediate(r)) }) {
  function files(dir) {
    try {
      return fs.readdirSync(dir).filter(f => LOG_RE.test(f)).map(f => { try { const s = fs.statSync(path.join(dir, f)); return { f, t: s.mtimeMs, size: s.size } } catch { return null } }).filter(Boolean).sort((a, b) => b.t - a.t)
    } catch { return [] }
  }
  function readText(file, size) {
    if (size <= MAX_BYTES) return fs.readFileSync(file, 'utf8')
    const fd = fs.openSync(file, 'r')
    try { const buf = Buffer.alloc(MAX_BYTES); fs.readSync(fd, buf, 0, MAX_BYTES, size - MAX_BYTES); return buf.toString('utf8') } finally { fs.closeSync(fd) }
  }
  let busy = null
  /** -> { runs: [summary + { file, mtime }] newest first, total }. One read at a time; unreadable files are left out. */
  function runs(dir) {
    if (!busy) busy = readRuns(dir).finally(() => { busy = null })
    return busy
  }
  async function readRuns(dir) {
    const all = files(dir)
    let old = null
    try { old = cache && cache.read() } catch { old = null }
    const have = old && old.v === CACHE_V && old.files ? old.files : {}
    const next = {}, out = []
    let parsed = 0
    for (const x of all.slice(0, MAX_LOGS)) {
      const key = x.size + ':' + Math.round(x.t)
      let hit = have[x.f] && have[x.f].key === key ? have[x.f] : null
      if (!hit) {
        try { hit = { key, run: L.summarize(readText(path.join(dir, x.f), x.size)) } } catch { continue }
        parsed++
        await pause()
      }
      next[x.f] = hit
      out.push({ ...hit.run, file: x.f, mtime: x.t })
    }
    if (parsed || Object.keys(have).length !== Object.keys(next).length) { try { cache && cache.write({ v: CACHE_V, at: now(), files: next }) } catch { /* the next look parses again */ } }
    return { runs: out, total: all.length }
  }
  /** The newest lines of one log for the viewer. want: a name from the listing; anything else means the newest. */
  function lines(dir, want, max = 400) {
    const all = files(dir)
    if (!all.length) return { ok: false, error: 'no-log' }
    const pick = all.find(x => x.f === want) || all[0]
    let text
    try { text = readText(path.join(dir, pick.f), pick.size) } catch { return { ok: false, error: 'unreadable' } }
    return { ok: true, file: pick.f, at: pick.t, lines: Sig.parse(text, max), found: Sig.scan(text.split(/\r?\n/)), files: all.slice(0, MAX_LOGS).map(x => ({ f: x.f, t: x.t })) }
  }

  /** What a crash's .gamelog says about the moment it happened. Only numbers that are there; nothing about the player. */
  function gameLogFacts(text) {
    const t = String(text || '')
    const one = re => { const m = re.exec(t); return m ? m[1].trim() : null }
    const mb = re => { const v = one(re); return v == null ? null : Number(v) }
    return {
      state: one(/^Game State\s*:\s*(.+)$/m),
      streamUsedMB: mb(/Streaming Memory Occupancy[\s\S]{0,40}?Physical\s*:\s*used\(\s*(\d+)Mb\)/),
      streamFreeMB: mb(/Streaming Memory Occupancy[\s\S]{0,40}?Physical\s*:\s*used\(\s*\d+Mb\) - available\(\s*(\d+)Mb\)/),
      virtualUsedMB: mb(/^\s*Virtual\s*:\s*used\(\s*(\d+)Mb\)/m),
      virtualFreeMB: mb(/^\s*Virtual\s*:\s*used\(\s*\d+Mb\) - available\(\s*(\d+)Mb\)/m),
      memoryLoadPct: mb(/Memory Load\s*:\s*\(\s*(\d+)%\)/),
      ramFreeMB: mb(/Physical Free\s*:\s*\(\s*(\d+)Mb\)/),
      pageFreeMB: mb(/PageFile Free\s*:\s*\(\s*(\d+)Mb\)/),
    }
  }
  /** -> [{ id, at, kb, game: facts|null }] newest first. A dump file says that something crashed, not why. */
  function crashes(dir) {
    let names = []
    try { names = fs.readdirSync(dir) } catch { return [] }
    return names.filter(f => /\.dmp$/i.test(f)).map(f => {
      try { const s = fs.statSync(path.join(dir, f)); return { f, at: s.mtimeMs, kb: Math.round(s.size / 1024) } } catch { return null }
    }).filter(Boolean).sort((a, b) => b.at - a.at).slice(0, MAX_CRASHES).map(x => {
      let game = null
      if (names.includes(x.f + '.gamelog')) { try { game = gameLogFacts(fs.readFileSync(path.join(dir, x.f + '.gamelog'), 'utf8')) } catch { game = null } }
      return { id: x.f.replace(/\.dmp$/i, ''), at: x.at, kb: x.kb, game }
    })
  }
  return { files, runs, lines, crashes, gameLogFacts }
}

module.exports = { create, MAX_LOGS, MAX_BYTES, CACHE_V }
