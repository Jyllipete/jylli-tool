// Settings search: every word typed has to be found in the row's title, description or keywords. Accents are ignored ("lampotila" finds "lämpötila").
// Pure and UMD.
;(function (root) {
  'use strict'

  // One output character per input character, so highlight positions stay valid.
  const foldChar = ch => { const d = ch.normalize('NFD'); return (d[0] || ch).toLowerCase().charAt(0) || ch }
  const fold = s => Array.from(String(s == null ? '' : s), foldChar).join('')
  const tokens = q => fold(q).split(/\s+/).filter(Boolean).slice(0, 8)

  /** items: [{ id, title, desc, words }]. Returns [{ id, score }] best first; null when there is no query (everything shows). */
  function match(items, query) {
    const t = tokens(query)
    if (!t.length) return null
    const out = []
    for (const it of items) {
      const title = fold(it.title), desc = fold(it.desc), words = fold(it.words)
      let score = 0, all = true
      for (const w of t) {
        const at = title.indexOf(w)
        if (at !== -1) score += at === 0 || title[at - 1] === ' ' ? 10 : 6
        else if (words.indexOf(w) !== -1) score += 3
        else if (desc.indexOf(w) !== -1) score += 1
        else { all = false; break }
      }
      if (all) out.push({ id: it.id, score })
    }
    return out.sort((a, b) => b.score - a.score)
  }

  /** text split into [{ text, hit }] so a view can mark what matched. */
  function highlight(text, query) {
    const chars = Array.from(String(text == null ? '' : text))
    const folded = chars.map(foldChar).join('')
    const mark = new Array(chars.length).fill(false)
    for (const w of tokens(query)) {
      for (let at = folded.indexOf(w); at !== -1; at = folded.indexOf(w, at + w.length)) for (let i = at; i < at + w.length; i++) mark[i] = true
    }
    const out = []
    chars.forEach((ch, i) => {
      const last = out[out.length - 1]
      if (last && last.hit === mark[i]) last.text += ch
      else out.push({ text: ch, hit: mark[i] })
    })
    return out
  }

  const api = { fold, tokens, match, highlight }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.JylliSettingsSearch = api
})(typeof window !== 'undefined' ? window : globalThis)
