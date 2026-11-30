'use strict'
// The app's activity log, kept for support: the last lines the log pane showed, also across a restart (userData/jt_activity.log).
// It stays on this PC; it leaves only inside a support bundle the user saves or sends, after redaction.
const MAX_LINES = 400
const MAX_LINE = 600

/** deps: { read(file)->text, write(file, text), now?(), delay? } */
function create(deps = {}) {
  const now = deps.now || (() => Date.now())
  const delay = deps.delay == null ? 4000 : deps.delay
  let lines = [], file = null, timer = null, dirty = false

  const clean = s => String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_LINE)
  function add(entry) {
    const msg = clean(entry && entry.msg)
    if (!msg) return
    lines.push(`${new Date(now()).toISOString()} ${String((entry && entry.level) || 'info').slice(0, 8)} ${msg}`)
    if (lines.length > MAX_LINES) lines = lines.slice(-MAX_LINES)
    dirty = true
    if (file && !timer) { timer = setTimeout(flush, delay); if (timer.unref) timer.unref() }
  }
  function flush() {
    if (timer) { clearTimeout(timer); timer = null }
    if (!file || !dirty) return
    try { deps.write(file, lines.join('\n') + '\n'); dirty = false } catch { /* the next line tries again */ }
  }
  /** Called once the userData folder is known: earlier runs' lines go in front of anything already collected. */
  function attach(path) {
    file = path
    let old = ''
    try { old = deps.read(path) || '' } catch { old = '' }
    lines = [...String(old).split('\n').filter(Boolean), ...lines].slice(-MAX_LINES)
    if (dirty) flush()
  }
  return { add, attach, flush, lines: () => [...lines] }
}

module.exports = { create, MAX_LINES }
