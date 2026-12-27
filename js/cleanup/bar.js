'use strict'
// Cleanup's main visual: the whole drive as one bar drawn to scale, and the part that can be cleaned magnified underneath, one piece per
// find. Every piece is a button. The geometry is pure (unit-tested); widths animate through flex-grow, so a cleaned piece closes up.
;(function (root) {
  const MIN_SHARE = 0.018   // a piece is never thinner than this share of the strip, so it can still be pointed at
  const MAX_PIECES = 18

  /** Drive bar, percentages that add to 100: other used space, the cleanable part, free. A cleanable sliver stays visible. */
  function shares(total, used, can) {
    const t = Math.max(1, +total || 0), u = Math.max(0, Math.min(t, +used || 0)), c = Math.max(0, Math.min(u, +can || 0))
    const free = ((t - u) / t) * 100, cp = c > 0 ? Math.max(0.8, (c / t) * 100) : 0
    return { used: +Math.max(0, 100 - free - cp).toFixed(2), can: +cp.toFixed(2), free: +free.toFixed(2) }
  }

  /** [{ id, bytes }] -> pieces, largest first; everything too small to show is gathered into one 'rest' piece. */
  function pieces(list) {
    const items = (list || []).filter(i => i.bytes > 0).sort((a, b) => b.bytes - a.bytes)
    const total = items.reduce((a, i) => a + i.bytes, 0)
    if (!total) return []
    let head = items.slice(0, MAX_PIECES).filter(i => i.bytes / total >= MIN_SHARE / 2)
    let tail = items.filter(i => !head.includes(i))
    if (tail.length === 1) { head.push(tail[0]); tail = [] }
    const out = head.map(i => ({ id: i.id, bytes: i.bytes, weight: Math.max(MIN_SHARE, i.bytes / total), members: [i.id] }))
    if (tail.length) { const bytes = tail.reduce((a, i) => a + i.bytes, 0); out.push({ id: 'rest', bytes, weight: Math.max(MIN_SHARE * 3, bytes / total), members: tail.map(i => i.id) }) }
    return out
  }

  const api = { shares, pieces, MIN_SHARE, MAX_PIECES }
  root.JylliCleanupBar = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  /** mount(host, { onPick(id), onHover(id|null) }) -> { drive(), strip(), scanning() } */
  function mount(host, opts) {
    const node = document.createElement('div')
    node.className = 'cu-station'
    node.innerHTML = `<div class="cu-drive" role="img"><i class="cu-d-used"></i><i class="cu-d-can"></i><i class="cu-d-free"></i></div>
      <div class="cu-keys"><span data-k="used"><i></i><em></em><b></b></span><span data-k="can"><i></i><em></em><b></b></span><span data-k="free"><i></i><em></em><b></b></span></div>
      <svg class="cu-zoom" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,0 0,0 100,10 0,10"/><path d=""/></svg>
      <div class="cu-strip" role="group"></div>`
    host.appendChild(node)
    const q = s => node.querySelector(s)
    const strip = q('.cu-strip'), nodes = new Map()
    strip.addEventListener('click', e => { const b = e.target.closest('.cu-piece'); if (b && opts.onPick) opts.onPick(b.dataset.id) })
    strip.addEventListener('mouseover', e => { const b = e.target.closest('.cu-piece'); if (opts.onHover) opts.onHover(b ? b.dataset.id : null) })
    strip.addEventListener('mouseleave', () => opts.onHover && opts.onHover(null))

    return {
      el: node,
      /** d: { total, used, can, labels: { used, can, free, aria }, texts: { used, can, free } } */
      drive(d) {
        const s = shares(d.total, d.used, d.can)
        q('.cu-d-used').style.flexGrow = s.used; q('.cu-d-can').style.flexGrow = s.can; q('.cu-d-free').style.flexGrow = s.free
        q('.cu-drive').setAttribute('aria-label', d.labels.aria)
        for (const k of ['used', 'can', 'free']) { const span = q(`.cu-keys [data-k="${k}"]`); span.querySelector('em').textContent = d.labels[k]; span.querySelector('b').textContent = d.texts[k] }
        // two lines from the edges of the cleanable part down to the edges of the strip
        const a = s.used, b = s.used + s.can
        q('.cu-zoom polygon').setAttribute('points', s.can ? `${a},0 ${b},0 100,10 0,10` : '0,0 0,0 0,0')
        q('.cu-zoom path').setAttribute('d', s.can ? `M${a} 0L0 10M${b} 0L100 10` : '')
      },
      /** list: [{ id, weight, name, size, state, back, hot, title }] in the order to draw. A piece that left the list closes up. */
      strip(list, label) {
        strip.setAttribute('aria-label', label)
        node.classList.toggle('empty', !list.length)
        const seen = new Set()
        let prev = null
        for (const p of list) {
          let b = nodes.get(p.id)
          if (!b) {
            b = document.createElement('button'); b.type = 'button'; b.className = 'cu-piece'; b.dataset.id = p.id
            b.innerHTML = '<i></i><b></b><span></span>'
            b.style.flexGrow = '0'; nodes.set(p.id, b)
            strip.appendChild(b); void b.offsetWidth
          }
          seen.add(p.id)
          b.style.flexGrow = String(p.weight)
          b.dataset.state = p.state; b.dataset.back = p.back ? '1' : '0'
          b.classList.toggle('hot', !!p.hot)
          b.classList.toggle('slim', p.weight < 0.064)
          b.classList.toggle('tiny', p.weight < 0.028)
          const icon = b.querySelector('i')
          if (icon.dataset.n !== p.icon) { icon.dataset.n = p.icon || ''; icon.innerHTML = p.icon && root.JylliIcons ? root.JylliIcons.svg(p.icon) : '' }
          b.querySelector('b').textContent = p.name; b.querySelector('span').textContent = p.size
          b.title = p.title; b.setAttribute('aria-label', p.title); b.setAttribute('aria-pressed', String(p.state === 'on'))
          if (b.previousElementSibling !== prev) strip.insertBefore(b, prev ? prev.nextSibling : strip.firstChild)
          prev = b
        }
        for (const [id, b] of nodes) if (!seen.has(id)) { b.style.flexGrow = '0'; b.dataset.state = 'gone'; b.disabled = true; nodes.delete(id); setTimeout(() => b.remove(), 700) }
      },
      scanning(on) { node.classList.toggle('scanning', !!on) },
      destroy() { node.remove() },
    }
  }
  api.mount = mount
})(typeof window !== 'undefined' ? window : globalThis)
