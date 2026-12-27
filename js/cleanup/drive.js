'use strict'
// Cleanup, the Drive view (Premium): every drive as a map you can walk into, search, and four lists of what a cache cleaner never
// touches: the largest files, doubled files, games nobody plays, and what removed programs left behind. Windows' own big files are shown
// and explained, with the way to the switch that owns them. Only the Recycle Bin is used, and only for files in the user's own folders.
;(function (root) {
  const BS = String.fromCharCode(92)
  const SYSTEM_FILES = { 'hiberfil.sys': ['hiber', 'windows-opti'], 'pagefile.sys': ['page', 'hardware', 'cpumem'], 'swapfile.sys': ['swap', 'hardware', 'cpumem'] }

  /** The tiles of one folder: the largest entries, the rest gathered into one. Pure. */
  function tiles(items, total, max) {
    const list = items.filter(i => i.bytes > 0).sort((a, b) => b.bytes - a.bytes)
    const top = list.slice(0, max || 40).filter(i => i.bytes >= total / 400)
    const shown = top.reduce((a, i) => a + i.bytes, 0)
    if (total - shown > total / 400) top.push({ rest: true, bytes: total - shown, n: list.length - top.length })
    return top
  }
  /** Which ticked copies may go: every set keeps at least one. -> the paths that are allowed. Pure. */
  function keepOne(groups, ticked) {
    const out = []
    for (const g of groups) {
      const on = g.paths.filter(p => ticked.has(p))
      out.push(...(on.length >= g.paths.length ? on.slice(1) : on))
    }
    return out
  }
  const folderOf = p => p.slice(0, Math.max(3, p.lastIndexOf(BS)))
  const api = { tiles, keepOne, folderOf, SYSTEM_FILES }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  root.JylliCleanupDrive = api
  if (typeof document === 'undefined') return

  root.JylliCleanupExtras.map = function (host, ctx) {
    const { T, esc, fmt, crumbs, squarify } = { ...ctx, ...root.JylliCleanupExtras, T: ctx.T }
    const ico = (n, o) => root.JylliIcons.svg(n, o)
    const tag = (id, o) => root.JylliSign.tag(id, o || { press: true })
    if (!(root.settings && root.settings.isPremium)) {
      host.innerHTML = `<section class="cu-lock" data-sg-home><div class="cu-lock-ico">${root.JylliSign.mark('spaceMap', 'j-ic')}</div>
        <h3>${esc(T('mapLockTitle'))}</h3><p>${esc(T('mapLockSub'))}</p><div class="cu-lock-tags">${['spaceMap', 'duplicates', 'unplayed', 'leftovers'].map((id, i) => tag(id, { press: true, word: i === 0 })).join('')}</div>
        <button type="button" class="cu-cta" data-sg-open="spaceMap">${ico('unlock')}<span>${esc(T('unlock'))}</span></button><small>${esc(T('freeStays'))}</small></section>`
      return
    }
    host.dataset.sig = 'spaceMap'
    const toast = (text, tone) => { try { root.toast('', text, tone || 'ok', 4000) } catch (e) { /* toast not ready */ } }
    const call = async (name, ...a) => { try { return await root.api[name](...a) } catch (e) { return null } }
    const loc = () => (root.settings && root.settings.language === 'fi' ? 'fi-FI' : 'en-GB')
    const day = ts => new Date(ts).toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' })
    const wait = text => `<div class="cu-wait">${ico('spinner', { cls: 'j-spin' })}<span>${esc(text)}</span></div>`
    const empty = text => `<p class="cu-empty sm">${esc(text)}</p>`
    const panel = (key, mark, title, sub) => `<section class="cu-panel cu-list-${key}" data-sg-home><header><h3>${mark ? mark + ' ' : ''}${esc(title)}</h3><p>${esc(sub)}</p></header><div data-body="${key}"></div></section>`

    host.innerHTML = `<div class="cu-drv">
      <div class="cu-drv-top"><div class="cu-drives" role="group" aria-label="${esc(T('drvPick'))}"></div>
        <label class="cu-search">${ico('magnifying-glass')}<input type="search" maxlength="80" placeholder="${esc(T('drvSearch'))}" aria-label="${esc(T('drvSearch'))}"></label></div>
      <section class="cu-panel cu-map-main" data-sg-home><header><h3>${tag('spaceMap')} ${esc(T('mapTitle'))}</h3><nav class="cu-crumbs" aria-label="${esc(T('mapPath'))}"></nav></header>
        <div class="cu-tm" aria-live="polite"></div>
        <div class="cu-tm-foot"><div class="cu-legend">${['games', 'media', 'apps', 'system', 'files'].map(k => `<span><i class="cu-k-${k}"></i>${esc(T('k_' + k))}</span>`).join('')}</div><span class="cu-tm-note"></span></div></section>
      <div class="cu-drv-grid">
        ${panel('big', tag('spaceMap'), T('bigTitle'), T('drvBigSub'))}
        ${panel('dupes', tag('duplicates'), T('dupTitle'), T('dupSub'))}
        ${panel('games', tag('unplayed'), T('gamesTitle'), T('gamesSub'))}
        ${panel('left', tag('leftovers'), T('leftTitle'), T('drvLeftSub'))}
        ${panel('system', '', T('sysTitle'), T('sysSub'))}
      </div></div>`
    const $ = s => host.querySelector(s)
    const body = k => host.querySelector(`[data-body="${k}"]`)
    const tm = $('.cu-tm'), note = $('.cu-tm-note'), nav = $('.cu-crumbs'), search = $('.cu-search input')
    const S = { drive: '', system: '', path: '', drives: [], old: false, query: '', big: [], groups: [], ticked: new Set(), nodes: [], width: 0 }
    let mapToken = 0, listToken = 0

    const unsub = root.api.onCleanup2Progress(p => {
      if (!host.isConnected) return
      const w = p.kind === 'drive' ? host.querySelector('.cu-wait[data-scan] span') : p.kind === 'dupes' ? body('dupes').querySelector('.cu-wait span') : null
      if (w) w.textContent = p.kind === 'drive' ? T('lScanFiles', { files: p.files.toLocaleString(), size: fmt(p.bytes) }) : T('dupProgress', { done: p.done, total: p.total })
    })
    if (root.registerPageCleanup) root.registerPageCleanup('cleanup', () => { if (typeof unsub === 'function') unsub(); sizes.disconnect() })

    // ── drives ──
    function paintDrives() {
      $('.cu-drives').innerHTML = S.drives.map(d => {
        const used = d.totalBytes - d.freeBytes
        return `<button type="button" class="cu-drivebtn" data-drive="${esc(d.root)}" aria-pressed="${d.root === S.drive}">${ico('hard-drive')}<span><b>${esc(d.root.slice(0, 2))}</b><em>${esc(T('drvFree', { size: fmt(d.freeBytes) }))}</em><span class="cu-meter"><i style="width:${d.totalBytes ? Math.round((used / d.totalBytes) * 100) : 0}%"></i></span></span></button>`
      }).join('')
    }

    // ── map ──
    async function go(p) {
      const my = ++mapToken
      nav.innerHTML = crumbs(p).map(c => `<button type="button" data-p="${esc(c.path)}">${esc(c.name)}</button>`).join(ico('chevron-right'))
      tm.innerHTML = `<div class="cu-wait" data-scan>${ico('spinner', { cls: 'j-spin' })}<span>${esc(T('mapWait'))}</span></div>`
      note.textContent = ''
      const r = await call('cleanup2Map', p)
      if (my !== mapToken || !host.isConnected) return
      if (!r || !r.ok) { tm.innerHTML = `<p class="cu-empty">${esc(T('mapFail'))}</p>`; return }
      S.path = r.path
      S.nodes = tiles(r.items, r.bytes)
      draw()
      note.textContent = [T('mapTotal', { size: fmt(r.bytes) }), r.unreadable ? T('drvDenied', { n: r.unreadable }) : ''].filter(Boolean).join(' · ')
      return r
    }
    // the tiles are placed in pixels, so they are laid out again whenever the box changes width
    function draw() {
      const nodes = S.nodes
      if (!nodes.length) { tm.innerHTML = `<p class="cu-empty">${esc(T('mapEmpty'))}</p>`; return }
      const w = tm.clientWidth, h = tm.clientHeight
      if (!w || !h) return
      S.width = w
      tm.innerHTML = squarify(nodes.map(n => n.bytes), w, h).map(q => {
        const n = nodes[q.i], big = q.w > 90 && q.h > 44
        const label = n.rest ? T('drvRest', { n: n.n }) : n.name
        const act = n.rest ? 'disabled' : n.dir ? `data-p="${esc(n.path)}"` : `data-reveal="${esc(n.path)}"`
        return `<button type="button" class="cu-tile cu-k-${n.rest ? 'files' : esc(n.kind)}${n.dir ? '' : ' loose'}" ${act} style="left:${q.x.toFixed(1)}px;top:${q.y.toFixed(1)}px;width:${Math.max(0, q.w - 2).toFixed(1)}px;height:${Math.max(0, q.h - 2).toFixed(1)}px" title="${esc(label)} · ${esc(fmt(n.bytes))}" aria-label="${esc(label)} ${esc(fmt(n.bytes))}">${big ? `<b>${esc(label)}</b><span>${esc(fmt(n.bytes))}</span>` : ''}</button>`
      }).join('')
    }
    const sizes = new ResizeObserver(() => { if (tm.clientWidth && tm.clientWidth !== S.width && !tm.querySelector('.cu-wait')) draw() })
    sizes.observe(tm)

    // ── largest files and search (one list) ──
    function fileRows(items) {
      return `<ul class="cu-flist">${items.map(f => `<li>${f.trash ? `<input type="checkbox" class="jy-check" data-f="${esc(f.path)}" data-b="${f.bytes}" aria-label="${esc(f.name)}">` : `<span class="cu-fico">${ico(f.dir ? 'folder' : 'file-lines')}</span>`}
        <span class="cu-fn" title="${esc(f.path)}"><b>${esc(f.name)}</b><em>${esc(folderOf(f.path))}${f.time ? ' · ' + esc(day(f.time)) : ''}</em></span><span class="cu-fsize">${esc(fmt(f.bytes))}</span>
        <button type="button" class="cu-ib" data-reveal="${esc(f.path)}" title="${esc(T('pOpen'))}" aria-label="${esc(T('pOpen'))}">${ico('folder-open')}</button></li>`).join('')}</ul>`
    }
    function paintBig() {
      const el = body('big'), h = el.closest('.cu-panel').querySelector('header p')
      h.textContent = S.query ? T('drvResults', { q: S.query }) : T('drvBigSub')
      el.innerHTML = `${S.query ? '' : `<label class="cu-toggle"><input type="checkbox" class="jy-check" data-old${S.old ? ' checked' : ''}><span>${esc(T('drvOld'))}</span></label>`}
        ${S.big.length ? fileRows(S.big) : empty(T(S.query ? 'drvNoHits' : 'bigNone'))}
        ${S.big.some(f => f.trash) ? `<button type="button" class="cu-sec" data-trash disabled>${ico('trash-can')}<span>${esc(T('trashPick'))}</span></button><p class="cu-r-note">${esc(T('bigNote'))}</p>` : ''}`
    }
    async function loadBig() {
      const my = ++listToken
      body('big').innerHTML = wait(T('bigWait'))
      const r = S.query ? await call('cleanup2Search', S.drive, S.query) : await call('cleanup2Largest', S.drive, S.old)
      if (my !== listToken || !host.isConnected) return
      if (!r || !r.ok) { body('big').innerHTML = empty(T('mapFail')); return }
      S.big = r.items
      paintBig()
    }
    const bigPicks = () => [...body('big').querySelectorAll('input[data-f]:checked')]
    function refreshTrash() {
      const btn = body('big').querySelector('[data-trash]'); if (!btn) return
      const sel = bigPicks()
      btn.disabled = !sel.length
      btn.querySelector('span').textContent = sel.length ? T('trashN', { n: sel.length, size: fmt(sel.reduce((a, c) => a + Number(c.dataset.b), 0)) }) : T('trashPick')
    }
    async function trashBig(btn) {
      const sel = bigPicks()
      try { await root.showConfirm({ title: T('trashConfirmTitle'), body: T('trashConfirm', { n: sel.length }), okText: T('trashOk'), okStyle: 'warning', icon: 'trash-can' }) } catch (x) { return }
      btn.disabled = true
      const r = await call('cleanup2Trash', sel.map(c => c.dataset.f))
      if (!r || !r.ok) { toast(T('mapFail'), 'warn'); return }
      if (r.removed.length) toast(T('trashDone', { size: fmt(r.freed) }))
      if (r.failed.length) toast(T('drvKept', { n: r.failed.length }), 'warn')
      loadBig(); go(S.path)
    }

    // ── duplicates ──
    function paintDupes(partial) {
      const el = body('dupes')
      if (!S.groups.length) { el.innerHTML = empty(T('dupNone')) + `<button type="button" class="cu-sec" data-dupes>${ico('rotate')}<span>${esc(T('dupAgain'))}</span></button>`; return }
      const waste = S.groups.reduce((a, g) => a + g.waste, 0)
      el.innerHTML = `<div class="cu-dup-bar"><span>${esc(T('dupFound', { n: S.groups.length, size: fmt(waste) }))}${partial ? ' ' + esc(T('dupPartial')) : ''}</span><button type="button" class="cu-mini-b" data-extra>${esc(T('dupSelect'))}</button></div>
        <ul class="cu-dups">${S.groups.map((g, i) => `<li><div class="cu-dup-h"><b>${esc(g.paths[0].slice(g.paths[0].lastIndexOf(BS) + 1))}</b><span>${g.paths.length} × ${esc(fmt(g.bytes))}</span></div>
          ${g.paths.map((p, k) => `<div class="cu-dup-p"><input type="checkbox" class="jy-check" data-dup="${esc(p)}" data-g="${i}"${S.ticked.has(p) ? ' checked' : ''} aria-label="${esc(p)}"><span title="${esc(p)}">${esc(folderOf(p))}${k === 0 ? `<em>${esc(T('dupOriginal'))}</em>` : ''}</span><button type="button" class="cu-ib" data-reveal="${esc(p)}" title="${esc(T('pOpen'))}" aria-label="${esc(T('pOpen'))}">${ico('folder-open')}</button></div>`).join('')}</li>`).join('')}</ul>
        <button type="button" class="cu-sec" data-dup-trash></button><p class="cu-r-note">${esc(T('dupNote'))}</p>`
      refreshDupes()
    }
    function refreshDupes() {
      const btn = body('dupes').querySelector('[data-dup-trash]'); if (!btn) return
      let size = 0, n = 0
      for (const g of S.groups) { const on = g.paths.filter(p => S.ticked.has(p)).length; n += on; size += on * g.bytes }
      btn.disabled = !n
      btn.innerHTML = `${ico('trash-can')}<span>${esc(n ? T('trashN', { n, size: fmt(size) }) : T('trashPick'))}</span>`
    }
    async function loadDupes() {
      body('dupes').innerHTML = wait(T('dupWait')) + `<button type="button" class="cu-sec" data-stop>${ico('stop')}<span>${esc(T('stop'))}</span></button>`
      const r = await call('cleanup2Dupes')
      if (!host.isConnected) return
      if (!r || !r.ok) { body('dupes').innerHTML = empty(T('mapFail')) + `<button type="button" class="cu-sec" data-dupes>${esc(T('dupAgain'))}</button>`; return }
      S.groups = r.groups; S.ticked = new Set()
      paintDupes(r.partial)
    }
    async function trashDupes(btn) {
      const paths = keepOne(S.groups, S.ticked)
      if (!paths.length) return
      try { await root.showConfirm({ title: T('trashConfirmTitle'), body: T('trashConfirm', { n: paths.length }), okText: T('trashOk'), okStyle: 'warning', icon: 'trash-can' }) } catch (x) { return }
      btn.disabled = true
      const r = await call('cleanup2DupesRemove', paths)
      if (!r || !r.ok) { toast(T('mapFail'), 'warn'); return }
      if (r.removed.length) toast(T('trashDone', { size: fmt(r.freed) }))
      if (r.refused.length) toast(T('drvKept', { n: r.refused.length }), 'warn')
      const gone = new Set(r.removed)
      S.groups = S.groups.map(g => ({ ...g, paths: g.paths.filter(p => !gone.has(p)) })).filter(g => g.paths.length > 1).map(g => ({ ...g, waste: g.bytes * (g.paths.length - 1) }))
      S.ticked = new Set()
      paintDupes()
      go(S.path)
    }

    // ── games, leftovers, Windows' own files ──
    async function loadGames() {
      body('games').innerHTML = wait(T('gamesWait'))
      const r = await call('cleanup2Games')
      if (!host.isConnected) return
      if (!r || !r.ok) { body('games').innerHTML = empty(T('mapFail')); return }
      if (!r.games.length) { body('games').innerHTML = empty(T(r.steam ? 'gamesNone' : 'gamesNoSteam')); return }
      body('games').innerHTML = `<ul class="cu-flist">${r.games.map(g => `<li><span class="cu-fico">${ico('gamepad')}</span><span class="cu-fn"><b>${esc(g.name)}</b><em>${esc(g.played ? T('gamesPlayed', { date: day(g.played) }) : T('gamesIdle', { d: g.idleDays }))}</em></span><span class="cu-fsize">${esc(fmt(g.bytes))}</span><button type="button" class="cu-mini-b" data-uninstall="${esc(g.key)}">${esc(T('gamesUninstall'))}</button></li>`).join('')}</ul><p class="cu-r-note">${esc(T('gamesNote'))}</p>`
    }
    async function loadLeft() {
      const r = await call('cleanup2Leftovers')
      if (!host.isConnected) return
      if (!r || !r.ok || !r.items.length) { body('left').innerHTML = empty(T('leftNone')); return }
      body('left').innerHTML = `<ul class="cu-flist">${r.items.map(i => `<li><span class="cu-fico">${ico('folder')}</span><span class="cu-fn"><b>${esc(i.name)}</b>${i.saves ? `<em class="warn">${esc(T('flag_saves'))}</em>` : ''}</span><span class="cu-fsize">${esc(fmt(i.bytes))}</span></li>`).join('')}</ul>
        <button type="button" class="cu-sec" data-clean>${ico('broom')}<span>${esc(T('drvReview'))}</span></button>`
    }
    function paintSystem(map) {
      if (S.drive !== S.system) return
      const found = map ? map.items.filter(i => !i.dir && SYSTEM_FILES[i.name.toLowerCase()]) : []
      const rows = found.map(f => { const [k, page, tab] = SYSTEM_FILES[f.name.toLowerCase()]; return { k, page, tab, name: f.name, size: fmt(f.bytes) } })
      rows.push({ k: 'restore', page: 'restore-points', name: T('sys_restore_n'), size: '' })
      body('system').innerHTML = `<ul class="cu-flist">${rows.map(x => `<li><span class="cu-fico">${ico('windows')}</span><span class="cu-fn"><b>${esc(x.name)}</b><em>${esc(T('sys_' + x.k))}</em></span><span class="cu-fsize">${esc(x.size)}</span><button type="button" class="cu-mini-b" data-page="${x.page}" data-tab="${x.tab || ''}">${esc(T('sysOpen'))}</button></li>`).join('')}</ul>`
    }

    async function choose(drive) {
      S.drive = drive; S.query = ''; search.value = ''
      paintDrives()
      body('big').innerHTML = wait(T('bigWait'))
      const map = await go(drive)
      if (S.drive !== drive || !host.isConnected) return
      if (drive === S.system) paintSystem(map)
      loadBig()
    }

    let typing = 0
    search.addEventListener('input', () => {
      clearTimeout(typing)
      typing = setTimeout(() => { const q = search.value.trim(); const next = q.length >= 2 ? q : ''; if (next !== S.query) { S.query = next; loadBig() } }, 300)
    })
    host.addEventListener('change', e => {
      const t = e.target
      if (t.matches('[data-old]')) { S.old = t.checked; loadBig() }
      else if (t.matches('[data-f]')) refreshTrash()
      else if (t.matches('[data-dup]')) {
        const g = S.groups[Number(t.dataset.g)]
        if (t.checked) S.ticked.add(t.dataset.dup); else S.ticked.delete(t.dataset.dup)
        if (g.paths.every(p => S.ticked.has(p))) { S.ticked.delete(t.dataset.dup); t.checked = false; toast(T('dupLast'), 'warn') }
        refreshDupes()
      }
    })
    host.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.disabled) return
      const d = b.dataset
      if (d.drive) choose(d.drive)
      else if (d.p) go(d.p)
      else if (d.reveal) call('cleanup2Reveal', d.reveal)
      else if ('trash' in d) trashBig(b)
      else if ('dupes' in d) loadDupes()
      else if ('stop' in d) call('cleanup2Stop')
      else if ('extra' in d) { S.ticked = new Set(S.groups.flatMap(g => g.paths.slice(1))); paintDupes() }
      else if ('dupTrash' in d) trashDupes(b)
      else if (d.uninstall) call('cleanup2UninstallGame', d.uninstall).then(r => toast(T(r && r.ok ? 'gamesOpened' : 'mapFail'), r && r.ok ? 'ok' : 'warn'))
      else if ('clean' in d) ctx.showClean()
      else if (d.page) root.showPage(d.page, d.tab || undefined)
    })

    body('dupes').innerHTML = `<button type="button" class="cu-sec" data-dupes>${ico('magnifying-glass')}<span>${esc(T('dupStart'))}</span></button>`
    body('system').innerHTML = wait(T('mapWait'))
    ;(async () => {
      const r = await call('cleanup2Drives')
      if (!r || !r.ok || !r.drives.length) { tm.innerHTML = `<p class="cu-empty">${esc(T('mapFail'))}</p>`; return }
      S.drives = r.drives; S.system = r.system
      loadLeft()
      await choose(r.drives.some(d => d.root === r.system) ? r.system : r.drives[0].root)
      loadGames()
    })()
  }
})(typeof window !== 'undefined' ? window : globalThis)
