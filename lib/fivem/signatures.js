'use strict'
// The only list of things the tab may say it found in a CitizenFX log. Community-graded (docs/FIVEM_EVIDENCE.md: there is no
// official list of log messages), so each entry names a failure class from the text that was actually in the log, and says
// whose it is: 'yours' (this PC can do something), 'server' (only the server's own files can), 'net' (the connection).
// Wording lives in LANG sig_<id> / sigf_<id>.
;(function (root) {
  // name(match) -> the resource or file a line is about, so repeats are grouped instead of listed a thousand times
  const SIGNATURES = [
    { id: 'gpu-removed',   sev: 'danger', side: 'yours',  re: /DXGI_ERROR_DEVICE_(REMOVED|HUNG|RESET)|(video|graphics|d3d(11)?) device (was )?(removed|hung)/i },
    { id: 'out-of-memory', sev: 'danger', side: 'yours',  re: /\bout of memory\b|not enough (virtual )?memory|insufficient memory/i },
    { id: 'd3d-init',      sev: 'danger', side: 'yours',  re: /ERR_GFX_D3D_INIT|d3d(11)? (device )?(creation|init)[^\n]{0,30}fail/i },
    { id: 'crash',         sev: 'danger', side: 'yours',  re: /unhandled exception|access violation|exception_access_violation|minidump written/i },
    { id: 'dll-load',      sev: 'warn',   side: 'yours',  re: /(failed|unable|could not|couldn't) to? ?load[^\n]{0,80}\.dll/i },
    { id: 'pack-file',     sev: 'warn',   side: 'yours',  re: /can'?t open pack ?file|pack ?file[^\n]{0,40}(fail|corrupt|invalid)/i },
    { id: 'gfx-ignored',   sev: 'warn',   side: 'yours',  re: /Ignored graphics mod: (.+?)(?: - |$)/i, name: m => base(m[1]) },
    { id: 'conn-timeout',  sev: 'warn',   side: 'net',    re: /(server )?connection (to the server )?timed out|connection (was )?lost|lost connection to the server/i },
    { id: 'rejected',      sev: 'warn',   side: 'server', re: /OnConnectionError: (?:Connection rejected by server: )?(.+)/, name: m => m[1].trim().slice(0, 140) },
    { id: 'script-errors', sev: 'warn',   side: 'server', re: /SCRIPT ERROR:(?: @([\w\-.]+)\/| .*?in resource ([\w\-.]+))?/, name: m => m[1] || m[2] || null },
    { id: 'blocking-load', sev: 'warn',   side: 'server', re: /THIS BLOCKING LOAD _?WILL_? CAUSE/i },
    { id: 'bad-asset',     sev: 'info',   side: 'server', re: /\(in txd ([\w\-.+]+?\.ytd)\)|mod fragment crash triggered \(debug name: (?:pack:\/)?([\w\-.+]+)\)|processed by a bad tool/i, name: m => m[1] || m[2] || null },
    { id: 'missing-files', sev: 'info',   side: 'server', re: /failed loading resources:\/([\w\-.]+)\/|Failed to load (?:script|DLC [\w ]+file) @?(?:resources:\/)?([\w\-.]+)\//i, name: m => m[1] || m[2] || null },
    { id: 'log-spam',      sev: 'info',   side: 'server', re: /\[ERROR\] Resource [\w\-.]+ \/ ([\w\-.]+)|([\w\-.]+) Used the getSharedObject Event/i, name: m => m[1] || m[2] || null },
  ]
  const IDS = SIGNATURES.map(s => s.id)
  const RANK = { danger: 0, warn: 1, info: 2 }

  function base(p) { return String(p || '').trim().replace(/^.*[\\/]/, '').slice(0, 80) }

  /** Account ids, names, addresses and the Windows user name never leave a log line. */
  function scrub(line) {
    return String(line == null ? '' : line)
      .replace(/\b(discord|license2?|steam|fivem|xbl|live|ip|netid):[0-9a-z.]+/gi, '$1:…')
      .replace(/\b(account ?id|nickname|user ?name|player ?name)\b.*$/i, '$1 …')
      .replace(/[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s'"`)]+/gi, 'C:\\Users\\…')
      .replace(/(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/g, '…')
      .replace(/(?<!\d)\d{15,20}(?!\d)/g, '…')
  }

  /** log text -> [{ i, text, sev }] for the last `max` non-empty lines. sev: error | warn | info (by the words in the line). */
  function parse(text, max = 400) {
    const lines = String(text || '').split(/\r?\n/)
    const out = []
    for (let i = lines.length - 1; i >= 0 && out.length < max; i--) {
      if (!lines[i].trim()) continue
      const t = scrub(lines[i]).replace(/\^\d/g, '')
      out.push({ i, text: t.length > 400 ? t.slice(0, 400) : t, sev: /\b(error|fatal|exception|failed|crash)\b/i.test(t) ? 'error' : /\bwarn(ing)?\b/i.test(t) ? 'warn' : 'info' })
    }
    return out.reverse()
  }

  /** lines (strings, or parsed rows with .text) -> [{ id, sev, side, count, sample, top: [{ name, count }] }], worst first.
   *  Every line is looked at once; only the first signature that matches it counts. */
  function scan(lines) {
    const hits = new Map()
    for (const l of lines) {
      const t = typeof l === 'string' ? l : l.text
      if (!t) continue
      for (const s of SIGNATURES) {
        const m = s.re.exec(t)
        if (!m) continue
        let h = hits.get(s.id)
        if (!h) hits.set(s.id, h = { id: s.id, sev: s.sev, side: s.side, count: 0, sample: '', names: new Map() })
        h.count++
        h.sample = t
        const n = s.name ? s.name(m) : null
        if (n) h.names.set(n, (h.names.get(n) || 0) + 1)
        break
      }
    }
    return [...hits.values()]
      .map(h => ({ id: h.id, sev: h.sev, side: h.side, count: h.count, sample: scrub(h.sample).replace(/\^\d/g, '').replace(/^\[[ \d]+\]\s*\[[^\]]*\]\s*[^/]{0,40}\/\s*/, '').trim().slice(0, 200), top: [...h.names].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => ({ name: scrub(name), count })) }))
      .sort((a, b) => RANK[a.sev] - RANK[b.sev] || b.count - a.count)
  }

  const api = { SIGNATURES, IDS, parse, scan, scrub }
  root.JylliFivemSignatures = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
