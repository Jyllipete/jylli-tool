'use strict'
// Premium welcome film, pure part: whether it plays and in which form, the storyboard, the captions and the one suggestion at the end.
// No DOM, no IPC — unit-tested (test/welcome.test.js). Drawing is js/welcome/render.js, sound score.js, the screen film.js.
;(function (root) {
  const VERSION = 1
  const DURATION = 24        // seconds; after this the end screen holds until the person chooses

  /**
   * null = nothing to show; 'film' = the moving version; 'still' = one composed frame with the same words.
   * A film that started and never finished (closed, or the graphics driver gave up) comes back as the still frame, so it cannot loop.
   */
  function decide({ premium, record, reducedMotion }) {
    if (!premium) return null
    const r = record && typeof record === 'object' ? record : {}
    if (r.completedAt && (r.v || 0) >= VERSION) return null
    if (r.startedAt && (r.v || 0) >= VERSION) return 'still'
    return reducedMotion ? 'still' : 'film'
  }

  const started = (record, now) => ({ v: VERSION, startedAt: (record && record.startedAt) || now, completedAt: (record && record.completedAt) || null })
  const completed = (record, now) => ({ v: VERSION, startedAt: (record && record.startedAt) || now, completedAt: now })

  // ── storyboard (seconds) ──
  const SHOTS = [
    { id: 'ignition',  from: 0,  to: 3.2 },
    { id: 'pc',        from: 3.2,  to: 9 },
    { id: 'precision', from: 9,  to: 14 },
    { id: 'mark',      from: 14, to: 18 },
    { id: 'thanks',    from: 18, to: DURATION },
  ]
  // Beats the sound and the picture share
  const CUES = {
    ignite: 0.35, gather: 3.0, names: [5.0, 5.55, 6.1], lock: 9.1, tools: [10.0, 10.6, 11.2, 11.8, 12.4], close: 13.9,
    reveal: 15.0, sweep: 15.4, thanks: 18.2, actions: 21.2,
  }
  const shotAt = t => (SHOTS.find(s => t >= s.from && t < s.to) || SHOTS[SHOTS.length - 1]).id

  // ── captions: key in LANG group `welcome`, on screen from..to (to = DURATION means it stays) ──
  const CAPTIONS = [
    { key: 'opening',   from: 0.9,  to: 3.0,      pos: 'low' },
    { key: 'yourPc',    from: 4.2,  to: 8.7,      pos: 'low', needs: 'signature' },
    { key: 'precision', from: 9.7,  to: 13.5,     pos: 'core' },
    { key: 'mark',      from: 15.6, to: 17.8,     pos: 'mark' },
    { key: 'thanks',    from: CUES.thanks, to: DURATION, pos: 'end', title: true },
    { key: 'support',   from: 19.4, to: DURATION, pos: 'end' },
  ]
  /** The captions for this PC: a line about something that was not read is left out. */
  const captionsFor = facts => CAPTIONS.filter(c => !c.needs || !!(facts && facts[c.needs]))
  /** Seconds a line needs on screen: a calm reading speed, never under 1.6 s. */
  const readSeconds = text => Math.max(1.6, String(text || '').length / 16)

  /** Real hardware names only; anything not read is left out, never guessed. */
  function hardwareLines(info) {
    const i = info || {}
    const ok = v => typeof v === 'string' && v.trim() && !/^(detecting|unknown)/i.test(v.trim())
    const clean = v => v.replace(/\(R\)|\(TM\)|®|™/g, '').replace(/\s+\d+-Core Processor$/i, '').replace(/\s+CPU @.*$/i, '').replace(/\s+/g, ' ').trim()
    const out = []
    if (ok(i.cpu)) out.push({ k: 'CPU', v: clean(i.cpu) })
    if (ok(i.gpu)) out.push({ k: 'GPU', v: clean(i.gpu) })
    if (Number(i.ramGB) > 0) out.push({ k: 'RAM', v: Math.round(Number(i.ramGB)) + ' GB' })
    return out
  }

  /** The one next step offered at the end. `ids` = ids of installed games; Simple mode has its own pages. */
  function suggestion(ids, simple) {
    const list = Array.isArray(ids) ? ids.map(String) : []
    if (list.some(id => /^fivem/i.test(id))) return { key: 'tryFivem', page: simple ? 'sm-fivem' : 'fivem' }
    if (list.length) return { key: 'tryGames', page: 'game-opti' }
    return { key: 'tryLatency', page: simple ? 'sm-results' : 'latency-monitor' }
  }

  const api = { VERSION, DURATION, SHOTS, CUES, CAPTIONS, decide, started, completed, shotAt, captionsFor, readSeconds, hardwareLines, suggestion }
  root.JylliWelcomePure = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
