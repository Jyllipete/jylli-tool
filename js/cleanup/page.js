'use strict'
// Cleanup, Clean view: the drive and its magnified strip, one list of everything that can go (the fixed targets and the smart finds in the
// same rows), a details panel, the run, the receipt and the things kept for restore. Everything on screen comes from a scan or a run event.
// The page sends ids and keys, never paths. Pure helpers are exported for node tests (test/cleanup-ui.test.js).
;(function (root) {
  // cleanup rows that belong to one program or game show its picture
  const PROGRAM_OF = { 'clean-discord': { app: 'discord' }, 'clean-spotify': { app: 'spotify' }, 'clean-steam': { app: 'steam' }, 'clean-steam-shaders': { app: 'steam' }, 'clean-xbox': { app: 'xbox' }, 'clean-vscode': { app: 'vscode' }, 'clean-nvidia': { app: 'nvidia' }, 'clean-teams-slack': { app: 'teams' }, 'fivem-clear-cache': { id: 'fivem' } }
  const FINDER_ICON = { appcaches: 'layer-group', temp: 'folder-open', drivers: 'microchip', installers: 'download', versions: 'clock-rotate-left', leftovers: 'box-archive' }
  const GROUP_ICON = { system: 'window-maximize', browsers: 'globe', gpu: 'microchip', apps: 'layer-group', games: 'gamepad', dev: 'code', permanent: 'triangle-exclamation' }
  const LANE_ORDER = ['safe', 'review', 'permanent']
  const HOLD_MS = 1200

  // ── pure ──
  function parts(b) { return b >= 1073741824 ? { v: (b / 1073741824).toFixed(1), u: 'GB' } : b >= 1048576 ? { v: String(Math.round(b / 1048576)), u: 'MB' } : b > 0 ? { v: String(Math.max(1, Math.round(b / 1024))), u: 'KB' } : { v: '0', u: 'MB' } }
  const fmt = b => { const p = parts(b); return p.v + ' ' + p.u }
  const appName = exe => String(exe).replace(/\.exe$/i, '')
  const lockedNames = i => [...new Set((i.lockedBy || []).map(appName))].slice(0, 3).join(', ')
  /** The one-line reasons for anything that was kept. */
  function skippedReasons(sk) {
    return ['inUse', 'access', 'personal', 'tooNew'].filter(k => sk && sk[k]).map(k => [k, sk[k]])
  }
  const sum = (list, f) => list.reduce((a, x) => a + f(x), 0)

  /** Several small finds of one kind share a row: app caches, and the installers app updaters keep. */
  const bundleOf = f => (f.finder === 'appcaches' ? 'appcaches' : f.finder === 'installers' && f.detail && f.detail.what === 'updater' ? 'updaters' : null)

  /** model -> rows, largest first. A row's `members` are what can be ticked: a target id or find keys. Games live in the Drive view. */
  function entries(model) {
    const out = []
    for (const i of (model && model.items) || []) {
      if (!(i.bytes > 0 || i.unknown)) continue
      out.push({ id: i.id, kind: 'target', lane: i.lane, bytes: i.bytes, returns: i.returns || { back: false }, handling: 'delete', item: i, members: [{ key: i.id, bytes: i.bytes, pre: i.lane === 'safe' && i.bytes > 0 }] })
    }
    const bundles = new Map()
    for (const f of (model && model.finds) || []) {
      if (f.handling === 'external' || !(f.bytes > 0)) continue
      const bundle = bundleOf(f)
      const member = { key: f.key, bytes: f.bytes, pre: !!f.preselected, find: f }
      if (!bundle) { out.push({ id: f.key, kind: 'find', finder: f.finder, lane: f.lane, bytes: f.bytes, returns: f.returns || { back: false }, handling: f.handling, find: f, members: [member] }); continue }
      let e = bundles.get(bundle)
      if (!e) { e = { id: 'group:' + bundle, kind: 'group', bundle, finder: f.finder, lane: f.lane, bytes: 0, returns: f.returns || { back: false }, handling: f.handling, members: [] }; bundles.set(bundle, e); out.push(e) }
      e.members.push(member); e.bytes += f.bytes
    }
    return out.sort((a, b) => b.bytes - a.bytes)
  }

  const defaultSelection = list => new Set(list.flatMap(e => e.members.filter(m => m.pre).map(m => m.key)))
  /** 'on' | 'off' | 'mixed' */
  function state(entry, sel) {
    const n = entry.members.filter(m => sel.has(m.key)).length
    return n === 0 ? 'off' : n === entry.members.length ? 'on' : 'mixed'
  }
  /** What the button would do. Permanent items are never part of it. */
  function totals(list, sel) {
    const out = { all: 0, held: 0, stays: 0, refills: 0, can: 0, ids: [], finds: [], review: false, driver: false }
    for (const e of list) {
      if (e.lane === 'permanent') continue
      out.can += e.bytes
      for (const m of e.members) {
        if (!sel.has(m.key)) continue
        out.all += m.bytes
        if (e.handling === 'hold' || e.handling === 'driver') out.held += m.bytes
        if (e.returns.back) out.refills += m.bytes; else out.stays += m.bytes
        if (e.lane === 'review') out.review = true
        if (e.handling === 'driver') out.driver = true
        ;(e.kind === 'target' ? out.ids : out.finds).push(m.key)
      }
    }
    return out
  }

  const api = { parts, fmt, lockedNames, skippedReasons, entries, defaultSelection, state, totals, GROUP_ICON, FINDER_ICON, HOLD_MS }
  root.JylliCleanupPage = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  if (typeof document === 'undefined') return

  const T = (k, v) => root.tG('cleanup2', k, v)
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const ico = (n, o) => root.JylliIcons.svg(n, o)
  const still = () => document.documentElement.classList.contains('motion-reduced') || document.body.classList.contains('game-live')
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e }
  const sizeHtml = b => { const p = parts(b); return `<b>${p.v}</b><small>${p.u}</small>` }
  const day = ts => new Date(ts).toLocaleDateString(root.settings && root.settings.language === 'fi' ? 'fi-FI' : 'en-GB', { day: 'numeric', month: 'short' })

  // ── words ──
  const vars = f => ({ name: f.name || '', n: (f.detail && f.detail.n) || f.paths.length, version: (f.detail && f.detail.version) || '', className: (f.detail && f.detail.className) || '' })
  const findKind = f => (f.finder === 'installers' ? 'installers_' + f.detail.what : f.finder)
  const nameOfFind = f => T('fn_' + findKind(f), vars(f))
  function nameOf(e) {
    if (e.kind === 'target') return T('n_' + e.id)
    if (e.kind === 'group') return T('gn_' + e.bundle)
    return nameOfFind(e.find)
  }
  const shortNameOf = e => (e.kind === 'find' && e.finder === 'drivers' ? T('short_driver', { version: e.find.detail.version }) : e.kind === 'find' && e.finder === 'installers' ? e.find.name : nameOf(e))
  function subOf(e) {
    if (e.kind === 'target') return T('d_' + e.id)
    if (e.kind === 'group') { const names = e.members.slice(0, 3).map(m => m.find.name).join(', '); return e.members.length > 3 ? T('gs_more', { names, n: e.members.length - 3 }) : names }
    return T('w_' + findKind(e.find), { ...vars(e.find), newer: (e.find.detail && e.find.detail.newer) || '', date: e.find.detail && e.find.detail.since ? day(e.find.detail.since) : '' })
  }
  const iconOf = e => (e.kind === 'target' ? e.item.icon || GROUP_ICON[e.item.group] : FINDER_ICON[e.finder] || 'layer-group')
  function returnText(r) {
    if (r.back) return r.days ? T('pBackDays', { days: r.days }) : T('pBackUse')
    return r.days ? T('pBackSlow', { days: r.days }) : T('pBackNo')
  }
  function tags(e) {
    const out = [], i = e.item
    if (i && i.lockedBy.length) out.push(['warn', 'lock', T('locked', { apps: lockedNames(i) })])
    if (e.lane === 'permanent') out.push(['bad', 'ban', T('noUndo')])
    else if (!e.returns.back) out.push(['stay', '', T('tagStays')])
    else out.push(['', '', e.returns.days ? T('tagBack', { days: e.returns.days }) : T('tagRefills')])
    if (e.handling === 'hold' || e.handling === 'driver') out.push(['', 'rotate-left', T('tagHeld')])
    if (i && i.rebuild === 'shaderRecompile') out.push(['warn', '', T('rb_shaderRecompile')])
    if (i && i.personalFiles) out.push(['', 'shield-halved', T('keptPersonal', { n: i.personalFiles })])
    if (i && i.unreadable) out.push(['warn', 'triangle-exclamation', T('tagUnreadable', { n: i.unreadable })])
    for (const flag of (e.find && e.find.flags) || []) out.push(['warn', 'triangle-exclamation', T('flag_' + flag)])
    return out.map(([tone, icon, text]) => `<span class="cu-chip${tone ? ' ' + tone : ''}">${icon ? ico(icon) : ''}${esc(text)}</span>`).join('')
  }

  // Autopilot finished while the app was open: say so wherever the user is
  if (root.api && root.api.onCleanup2Autopilot) root.api.onCleanup2Autopilot(d => { try { root.toast(T('autoDoneTitle'), T('autoDoneBody', { size: fmt(d.freed), n: d.count }), 'ok', 6000) } catch (e) { /* toast not ready */ } })

  function mount(c) {
    const host = el('div', 'jk cu')
    c.appendChild(host)
    const S = { model: null, list: [], sel: new Set(), phase: 'scan', receipt: null, focus: null, run: null, scan: { files: 0, bytes: 0, disk: null, found: {} }, holds: [], never: [], inside: new Map(), disposed: false }
    let view = 'reclaim'
    const call = async (name, ...a) => { try { return await root.api[name](...a) } catch (e) { return null } }
    const toast = (text, tone) => { try { root.toast('', text, tone || 'ok', 3500) } catch (e) { /* toast not ready */ } }

    // ── frame: switch + views ──
    const bar = el('div', 'cu-bar-top')
    const sw = root.JylliTab.seg([
      { id: 'reclaim', label: T('segReclaim'), icon: 'broom' },
      { id: 'map', label: T('segMap'), icon: 'chart-pie' },
      { id: 'keep', label: T('segKeep'), icon: 'wand-magic-sparkles' },
      { id: 'history', label: T('segHistory'), icon: 'clock-rotate-left' },
    ], view, id => show(id))
    bar.appendChild(sw.el)
    host.appendChild(bar)
    const views = { reclaim: el('div', 'cu-view'), map: el('div', 'cu-view'), keep: el('div', 'cu-view'), history: el('div', 'cu-view') }
    for (const k of Object.keys(views)) { views[k].dataset.view = k; host.appendChild(views[k]) }
    const built = {}
    function show(id) {
      view = id
      sw.set(id)
      for (const k of Object.keys(views)) views[k].hidden = k !== id
      if (id === 'keep' && built.keep) views.keep.dispatchEvent(new Event('cu:shown'))
      if (id === 'reclaim') paintAuto()
      if (id === 'history') built.history = false   // cleans happen elsewhere too, so it is read again each time
      if (id !== 'reclaim' && !built[id] && root.JylliCleanupExtras) { built[id] = true; root.JylliCleanupExtras[id](views[id], { T, esc, el, fmt, parts, showClean: () => show('reclaim') }) }
    }

    // ── Clean ──
    const rv = views.reclaim
    const stage = el('section', 'cu-stage')
    const head = el('div', 'cu-head')
    const stationHost = el('div', 'cu-station-host')
    const foot = el('div', 'cu-foot')
    stage.append(head, stationHost, foot)
    const receiptSlot = el('div', 'cu-receipt-slot')
    const body = el('div', 'cu-body')
    const lanes = el('div', 'cu-lanes')
    const side = el('aside', 'cu-side')
    const panel = el('section', 'cu-detail')
    const holdsEl = el('section', 'cu-holds')
    side.append(panel, holdsEl)
    body.append(lanes, side)
    const autoSlot = el('div', 'cu-auto-slot')
    rv.append(stage, receiptSlot, body, autoSlot)
    const station = root.JylliCleanupBar.mount(stationHost, { onPick: pick, onHover: id => lanes.querySelectorAll('.cu-row').forEach(r => r.classList.toggle('hl', r.dataset.id === id)) })

    const entryOf = id => S.list.find(e => e.id === id)
    const entryOfKey = key => S.list.find(e => e.members.some(m => m.key === key))
    const rowOf = id => [...lanes.querySelectorAll('.cu-row')].find(r => r.dataset.id === id)

    // ── head, station, foot ──
    function paintHead() {
      const ph = S.phase, m = S.model, disk = ph === 'scan' ? S.scan.disk : m && m.disk
      const t = totals(S.list, S.sel)
      const eyebrow = disk ? T('eyeDrive', { used: fmt(disk.usedBytes), total: fmt(disk.totalBytes) }) : ph === 'failed' ? '' : T('eyScan')
      let title = '', lead = '', tone = 'idle'
      if (ph === 'scan') { title = T('hScan'); lead = S.scan.files ? T('lScanFiles', { files: S.scan.files.toLocaleString(), size: fmt(S.scan.bytes) }) : T('lScan') }
      else if (ph === 'failed') { title = T('tFail'); lead = T('lFail'); tone = 'danger' }
      else if (ph === 'running') { title = T('hRun', { size: fmt(S.run.total) }); lead = T('lRun'); tone = 'accent' }
      else if (ph === 'done') {
        const r = S.receipt
        title = r.total ? T('tDone', { size: fmt(r.total) }) : r.heldTotal ? T('hMoved', { size: fmt(r.heldTotal) }) : T('hNothingDone')
        lead = r.total && r.heldTotal ? T('lDoneHeld', { held: fmt(r.heldTotal) }) : r.heldTotal ? T('lMoved') : T('lDone'); tone = 'ok'
      } else if (!S.list.some(e => e.lane !== 'permanent')) { title = T('tClean'); lead = T('lClean'); tone = 'ok' }
      else {
        tone = 'accent'
        title = t.all > 0 ? T('hReady', { size: fmt(t.all) }) : T('tNone')
        lead = t.all === 0 ? T('lNone', { size: fmt(t.can) }) : t.refills ? T('lSplit', { stays: fmt(t.stays), refills: fmt(t.refills) }) : T('lStays')
      }
      head.dataset.tone = tone
      head.innerHTML = `<div class="cu-head-text">${eyebrow ? `<div class="cu-eyebrow"><span class="cu-dot"></span><span>${esc(eyebrow)}</span></div>` : ''}
        <h2 class="cu-title">${esc(title)}</h2><p class="cu-lead">${esc(lead)}</p></div>
        <button type="button" class="cu-sec" data-act="scan"${ph === 'running' || ph === 'scan' ? ' disabled' : ''}>${ico('rotate')}<span>${esc(T('rescan'))}</span></button>`
      paintFoot(t)
    }
    function paintFoot(t) {
      const ph = S.phase
      let btn = ''
      if (ph === 'ready' && S.list.some(e => e.lane !== 'permanent')) btn = `<button type="button" class="cu-cta cu-go" data-act="clean"${t.all > 0 ? '' : ' disabled'}>${ico('broom')}<span>${esc(T('cleanBtn', { size: fmt(t.all) }))}</span></button>`
      if (ph === 'running') btn = `<button type="button" class="cu-cta cu-stop" data-act="stop">${ico('stop')}<span>${esc(T('stop'))}</span></button>`
      const note = ph === 'ready' && t.held ? T('heldNote', { size: fmt(t.held) }) : ''
      foot.innerHTML = `<div class="cu-legendrow"><span class="cu-lg stays">${esc(T('legendStays'))}</span><span class="cu-lg back">${esc(T('legendRefills'))}</span><span class="cu-lg off">${esc(T('legendOff'))}</span>${note ? `<em>${esc(note)}</em>` : ''}</div>${btn}`
      stationHost.hidden = ph === 'failed'
      foot.hidden = ph === 'failed' || (ph !== 'scan' && !S.list.some(e => e.lane !== 'permanent'))
    }
    function paintStation() {
      const scanning = S.phase === 'scan'
      station.scanning(scanning)
      const disk = scanning ? S.scan.disk : S.model && S.model.disk
      const found = scanning ? Object.entries(S.scan.found).map(([id, bytes]) => ({ id, bytes }))
        : S.list.filter(e => e.lane !== 'permanent').map(e => ({ id: e.id, bytes: S.run ? Math.max(0, e.bytes - (S.run.gone[e.id] || 0)) : e.bytes }))
      const can = sum(found, f => f.bytes)
      if (disk) {
        const d = { total: disk.totalBytes, used: disk.usedBytes, can, labels: { used: T('barUsed'), can: T('barCan'), free: T('barFree') }, texts: { used: fmt(Math.max(0, disk.usedBytes - can)), can: fmt(can), free: fmt(disk.freeBytes) } }
        d.labels.aria = `${d.labels.used} ${d.texts.used}, ${d.labels.can} ${d.texts.can}, ${d.labels.free} ${d.texts.free}`
        station.drive(d)
        station.el.style.setProperty('--read', String(scanning && disk.usedBytes ? Math.min(1, S.scan.bytes / disk.usedBytes) : 1))
      }
      const list = root.JylliCleanupBar.pieces(found).map(p => {
        if (p.id === 'rest') {
          const members = p.members.map(entryOf).filter(Boolean)
          const st = members.length && members.every(e => state(e, S.sel) === 'on') ? 'on' : members.some(e => state(e, S.sel) !== 'off') ? 'mixed' : 'off'
          const name = T('segRest', { n: p.members.length })
          return { ...p, name, size: fmt(p.bytes), icon: 'layer-group', state: scanning ? 'found' : st, back: false, title: `${name}, ${fmt(p.bytes)}` }
        }
        const e = scanning ? null : entryOf(p.id)
        const name = e ? shortNameOf(e) : T('n_' + p.id)
        const active = S.run && S.run.active === p.id
        return { ...p, name, size: fmt(p.bytes), icon: e ? iconOf(e) : '', state: !e ? 'found' : active ? 'active' : state(e, S.sel), back: !!(e && e.returns.back), hot: S.focus === p.id, title: `${e ? nameOf(e) : name}, ${fmt(p.bytes)}` }
      })
      station.strip(list, T('stripAria'))
    }

    // ── list ──
    function rowHtml(e, max) {
      const st = state(e, S.sel), perm = e.lane === 'permanent', name = nameOf(e)
      const w = e.bytes ? Math.max(2, Math.round((e.bytes / max) * 100)) : 0
      const done = S.run && S.run.done[e.id]
      const ctrl = perm ? `<span class="cu-row-ico bad">${ico(iconOf(e))}</span>`
        : `<label class="cu-check"><input type="checkbox" class="jy-check" data-sel="${esc(e.id)}"${st === 'on' ? ' checked' : ''}${st === 'mixed' ? ' data-mixed="1"' : ''}${S.phase === 'ready' && e.bytes > 0 ? '' : ' disabled'} aria-label="${esc(name)}"></label>`
      const pic = e.kind === 'target' && PROGRAM_OF[e.id] ? root.JylliArt.mini(PROGRAM_OF[e.id]) : ''
      const size = e.item && e.item.unknown ? `<button type="button" class="cu-measure" data-act="measure">${esc(T('measure'))}</button>` : `<span class="cu-num" data-size>${sizeHtml(done ? done.freed + done.held : e.bytes)}</span>`
      return `<article class="cu-row${st !== 'off' && !perm ? ' on' : ''}${perm ? ' perm' : ''}${S.focus === e.id ? ' focus' : ''}${S.run && S.run.active === e.id ? ' running' : ''}${done ? (done.error ? ' failed' : ' done') : ''}" data-id="${esc(e.id)}">
        ${ctrl}${perm ? '' : `<span class="cu-row-ico">${ico(iconOf(e))}</span>`}
        <button type="button" class="cu-row-main" data-act="focus" aria-pressed="${S.focus === e.id}"><span class="cu-name">${pic}${esc(name)}</span><span class="cu-desc">${esc(subOf(e))}</span></button>
        <div class="cu-chips">${tags(e)}</div>
        <div class="cu-size">${size}<span class="cu-meter"><i style="width:${w}%"></i></span></div>
        ${perm ? `<button type="button" class="cu-hold" data-hold="${esc(e.id)}"${S.phase === 'ready' ? '' : ' disabled'} aria-label="${esc(T('holdAria', { name }))}"><span class="cu-hold-fill"></span><span class="cu-hold-t">${esc(T('hold'))}</span></button>` : ''}
      </article>`
    }
    function paintList() {
      if (S.phase === 'scan' || !S.model) { lanes.innerHTML = S.phase === 'failed' ? '' : `<div class="cu-skel">${'<i></i>'.repeat(6)}</div>`; return }
      const max = S.list.reduce((a, e) => Math.max(a, e.bytes), 1)
      let html = ''
      for (const l of LANE_ORDER) {
        const rows = S.list.filter(e => e.lane === l)
        if (!rows.length) continue
        html += `<section class="cu-lane" data-lane="${l}"><header class="cu-lane-h"><div><h3>${esc(T('lane_' + l))}</h3><p>${esc(T('laneSub_' + l))}</p></div><span class="cu-lane-n">${esc(fmt(sum(rows, e => e.bytes)))}</span></header><div class="cu-rows">${rows.map(e => rowHtml(e, max)).join('')}</div></section>`
      }
      const clean = (S.model.items || []).filter(i => !(i.bytes > 0 || i.unknown)).length
      if (clean) html += `<p class="cu-clean-n">${ico('circle-check')}${esc(T('alreadyClean', { n: clean }))}</p>`
      lanes.innerHTML = html
      lanes.querySelectorAll('input[data-mixed]').forEach(i => { i.indeterminate = true })
    }

    // ── details ──
    function paintPanel() {
      panel.hidden = S.phase !== 'scan' && !S.list.length   // nothing to pick from
      const e = S.focus && entryOf(S.focus)
      if (!e || S.phase === 'scan') { panel.innerHTML = `<p class="cu-pick">${ico('arrow-left')}<span>${esc(T('pPick'))}</span></p>`; return }
      const inside = S.inside.get(S.focus)
      const why = e.kind === 'group' ? T('gw_' + e.bundle) : subOf(e)
      const after = e.kind === 'target' ? T('i_' + e.id) : T('h_' + e.handling)
      const members = e.kind !== 'group' ? '' : `<ul class="cu-members">${e.members.map(m => `<li><label><input type="checkbox" class="jy-check" data-member="${esc(m.key)}"${S.sel.has(m.key) ? ' checked' : ''}${S.phase === 'ready' ? '' : ' disabled'}><span>${esc(m.find.name)}</span></label><b>${esc(fmt(m.bytes))}</b></li>`).join('')}</ul>`
      const paths = !inside ? '' : inside.paths.slice(0, 6).map((p, i) => `<li><span title="${esc(p)}">${esc(p)}</span>
        <button type="button" data-open="${i}" title="${esc(T('pOpen'))}" aria-label="${esc(T('pOpen'))}">${ico('arrow-up-right-from-square')}</button>
        <button type="button" data-never="${i}" title="${esc(T('pNever'))}" aria-label="${esc(T('pNever'))}">${ico('eye-slash')}</button></li>`).join('')
      const files = !inside || !inside.files.length ? '' : `<h4>${esc(T('pBiggest'))}</h4><ul class="cu-files">${inside.files.slice(0, 6).map(f => `<li><span class="cu-fn" title="${esc(f.path)}">${esc(f.name)}</span><b>${esc(fmt(f.bytes))}</b></li>`).join('')}</ul>`
      const more = inside ? inside.paths.length + inside.more - 6 : 0
      panel.innerHTML = `<header><span class="cu-row-ico${e.lane === 'permanent' ? ' bad' : ''}">${ico(iconOf(e))}</span><div><h3>${esc(nameOf(e))}</h3><span class="cu-num">${sizeHtml(e.bytes)}</span></div></header>
        <div class="cu-chips">${tags(e)}</div>
        <h4>${esc(T('pWhy'))}</h4><p>${esc(why)}</p>
        <h4>${esc(T('pAfter'))}</h4><p>${esc(after)}</p>
        ${e.lane === 'permanent' ? '' : `<h4>${esc(T('pBack'))}</h4><p>${esc(returnText(e.returns))}</p>`}
        ${members}
        ${paths ? `<h4>${esc(T('pWhere'))}</h4><ul class="cu-paths">${paths}</ul>${more > 0 ? `<p class="cu-small">${esc(T('pMore', { n: more }))}</p>` : ''}` : ''}
        ${files}`
    }
    async function focus(id) {
      S.focus = id
      lanes.querySelectorAll('.cu-row').forEach(r => { const on = r.dataset.id === id; r.classList.toggle('focus', on); const b = r.querySelector('.cu-row-main'); if (b) b.setAttribute('aria-pressed', String(on)) })
      paintPanel(); paintStation()
      const e = entryOf(id)
      if (!e || S.inside.has(id) || (e.item && e.item.special)) return
      const r = await call('cleanup2Inside', e.members[0].key)
      if (S.disposed || !r || !r.ok) return
      S.inside.set(id, r)
      if (S.focus === id) paintPanel()
    }
    const reveal = id => { const r = rowOf(id); if (r) r.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' }) }
    /** A piece of the strip was pressed: it toggles and its row comes into view. The "smaller ones" piece only shows its first row. */
    function pick(pieceId) {
      if (pieceId === 'rest') {
        const rest = root.JylliCleanupBar.pieces(S.list.filter(e => e.lane !== 'permanent').map(e => ({ id: e.id, bytes: e.bytes }))).find(p => p.id === 'rest')
        if (rest) { focus(rest.members[0]); reveal(rest.members[0]) }
        return
      }
      const e = entryOf(pieceId)
      if (!e) return
      if (S.phase === 'ready') toggle(e, state(e, S.sel) !== 'on')
      focus(pieceId); reveal(pieceId)
    }

    function toggle(e, on) { for (const m of e.members) if (on) S.sel.add(m.key); else S.sel.delete(m.key); syncSelection() }
    function syncSelection() {
      lanes.querySelectorAll('.cu-row').forEach(r => {
        const e = entryOf(r.dataset.id), cb = r.querySelector('input[data-sel]')
        if (!e || !cb) return
        const st = state(e, S.sel)
        r.classList.toggle('on', st !== 'off'); cb.checked = st === 'on'; cb.indeterminate = st === 'mixed'
      })
      panel.querySelectorAll('input[data-member]').forEach(i => { i.checked = S.sel.has(i.dataset.member) })
      paintHead(); paintStation()
    }

    // ── kept for restore, and excluded folders ──
    function paintHolds() {
      const holds = S.holds, never = S.never
      holdsEl.hidden = !holds.length && !never.length
      if (holdsEl.hidden) return
      const rows = holds.slice(0, 8).map(h => `<li><div><span>${esc(T('hk_' + h.kind))}</span><em>${esc(T('holdDays', { n: Math.max(1, Math.ceil((h.expires - Date.now()) / 86400000)), date: day(h.ts) }))}</em></div><b>${esc(fmt(h.bytes))}</b>
        <button type="button" class="cu-mini" data-restore="${esc(h.id)}">${esc(T('restore'))}</button><button type="button" class="cu-mini bad" data-purge="${esc(h.id)}">${esc(T('freeNow'))}</button></li>`).join('')
      holdsEl.innerHTML = `${holds.length ? `<header><h3>${esc(T('holdTitle'))}</h3><p>${esc(T('holdSub', { size: fmt(sum(holds, h => h.bytes)) }))}</p></header><ul>${rows}</ul>
        ${holds.length > 1 ? `<button type="button" class="cu-sec" data-purge="all">${esc(T('freeAll'))}</button>` : ''}` : ''}
        ${never.length ? `<details class="cu-never"><summary>${esc(T('neverTitle', { n: never.length }))}</summary><ul>${never.map(p => `<li><span title="${esc(p)}">${esc(p)}</span><button type="button" class="cu-mini" data-allow="${esc(p)}">${esc(T('neverRemove'))}</button></li>`).join('')}</ul></details>` : ''}`
    }
    async function loadHolds() {
      const [h, n] = await Promise.all([call('cleanup2Holds'), call('cleanup2NeverList')])
      if (S.disposed) return
      S.holds = (h && h.holds) || []; S.never = (n && n.paths) || []
      paintHolds()
    }
    async function confirmed(title, body, okText, icon) {
      try { await root.showConfirm({ title, body, okText, okStyle: 'warning', icon }); return true } catch (e) { return false }
    }
    async function purge(id) {
      const size = fmt(sum(S.holds.filter(h => id === 'all' || h.id === id), h => h.bytes))
      if (!await confirmed(T('purgeTitle'), T('purgeBody', { size }), T('freeNow'), 'trash-can')) return
      const r = await call('cleanup2Purge', id)
      toast(r && r.ok ? T('purged', { size: fmt(r.freed) }) : T('restoreFail'), r && r.ok ? 'ok' : 'warn')
      await loadHolds()
      if (S.phase === 'ready') doScan({ quiet: true })
    }
    async function restore(id, btn) {
      btn.disabled = true
      const r = await call('cleanup2Restore', id)
      toast(r && r.ok ? T('restored') : T('restoreFail'), r && r.ok ? 'ok' : 'warn')
      await loadHolds()
      doScan({})
    }

    // ── events ──
    lanes.addEventListener('change', e => {
      const cb = e.target.closest('input[data-sel]'); if (!cb) return
      const entry = entryOf(cb.dataset.sel); if (entry) toggle(entry, cb.checked)
    })
    lanes.addEventListener('click', e => {
      const x = e.target.closest('[data-act]'); if (!x) return
      if (x.dataset.act === 'measure') { doScan({ analyzeDism: true }); return }
      const row = x.closest('.cu-row'); if (row) focus(row.dataset.id)
    })
    panel.addEventListener('change', e => {
      const cb = e.target.closest('input[data-member]'); if (!cb) return
      if (cb.checked) S.sel.add(cb.dataset.member); else S.sel.delete(cb.dataset.member)
      syncSelection()
    })
    panel.addEventListener('click', async e => {
      const open = e.target.closest('[data-open]'), never = e.target.closest('[data-never]'), entry = entryOf(S.focus)
      if (!entry) return
      if (open) call('cleanup2Open', entry.members[0].key, Number(open.dataset.open))
      if (never) {
        const r = await call('cleanup2Never', entry.members[0].key, Number(never.dataset.never))
        if (r && r.ok) { toast(T('neverDone')); await loadHolds(); doScan({}) }
      }
    })
    holdsEl.addEventListener('click', e => {
      const r = e.target.closest('[data-restore]'), p = e.target.closest('[data-purge]'), a = e.target.closest('[data-allow]')
      if (r) restore(r.dataset.restore, r)
      if (p) purge(p.dataset.purge)
      if (a) call('cleanup2NeverRemove', a.dataset.allow).then(() => { loadHolds(); doScan({}) })
    })
    stage.addEventListener('click', e => {
      const x = e.target.closest('[data-act]'); if (!x || x.disabled) return
      if (x.dataset.act === 'clean') cleanSelected()
      if (x.dataset.act === 'stop') { x.disabled = true; call('cleanup2Abort') }
      if (x.dataset.act === 'scan') doScan({})
    })

    // hold to confirm: a permanent item only runs after the button has been held for HOLD_MS
    let holdRaf = 0, holdBtn = null, holdT0 = 0
    function holdStop() { cancelAnimationFrame(holdRaf); if (holdBtn) { holdBtn.style.setProperty('--hold', '0'); holdBtn.classList.remove('holding') } holdBtn = null }
    function holdStart(btn) {
      if (S.phase !== 'ready' || holdBtn) return
      holdBtn = btn; holdT0 = performance.now(); btn.classList.add('holding')
      const step = now => {
        if (!holdBtn) return
        const k = Math.min(1, (now - holdT0) / HOLD_MS); holdBtn.style.setProperty('--hold', String(k))
        if (k >= 1) { const id = holdBtn.dataset.hold; holdStop(); runNow({ ids: [id], finds: [], confirmed: [id] }); return }
        holdRaf = requestAnimationFrame(step)
      }
      holdRaf = requestAnimationFrame(step)
    }
    lanes.addEventListener('pointerdown', e => { const b = e.target.closest('.cu-hold'); if (b) { e.preventDefault(); holdStart(b) } })
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) lanes.addEventListener(ev, e => { if (holdBtn && (ev !== 'pointerleave' || e.target.closest('.cu-hold'))) holdStop() })
    lanes.addEventListener('keydown', e => { const b = e.target.closest('.cu-hold'); if (b && (e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); holdStart(b) } })
    lanes.addEventListener('keyup', e => { if (holdBtn && (e.key === ' ' || e.key === 'Enter')) holdStop() })

    // ── scan ──
    function paintAll() { paintHead(); paintStation(); paintList(); paintPanel() }
    async function doScan(o) {
      if (S.disposed || S.phase === 'running') return
      const quiet = !!(o && o.quiet)
      if (!quiet) { S.phase = 'scan'; S.receipt = null; S.run = null; S.focus = null; S.scan = { files: 0, bytes: 0, disk: S.scan.disk, found: {} }; receiptSlot.innerHTML = ''; paintAll() }
      let painted = 0
      const unsub = root.api.onCleanup2Progress(p => {
        if (p.kind !== 'scan' || quiet || S.disposed) return
        if (p.disk) S.scan.disk = p.disk
        if (p.phase === 'drive') { S.scan.files = p.files; S.scan.bytes = p.bytes }
        if (p.id && p.lane !== 'permanent' && p.bytes > 0) S.scan.found[p.id] = p.bytes
        if (p.disk || performance.now() - painted > 90) { painted = performance.now(); paintHead(); paintStation() }
      })
      const res = await call('cleanup2Scan', { analyzeDism: !!(o && o.analyzeDism) })
      if (typeof unsub === 'function') unsub()
      if (S.disposed) return
      if (!res || !res.ok) { if (quiet) return; S.phase = 'failed'; paintAll(); return }
      S.model = res.model; S.list = entries(S.model); S.inside.clear(); S.sel = defaultSelection(S.list)
      if (quiet && S.phase === 'done') { paintList(); paintStation(); return }
      S.phase = 'ready'
      if (S.focus && !entryOf(S.focus)) S.focus = null
      paintAll()
    }

    // ── run ──
    async function cleanSelected() {
      const t = totals(S.list, S.sel)
      if (!t.ids.length && !t.finds.length) return
      if (t.review || t.driver) {
        const text = [t.review ? T('confirmReview') : '', t.driver ? T('confirmDriver') : ''].filter(Boolean).join(' ')
        if (!await confirmed(T('confirmTitle'), text, T('confirmOk'), 'broom')) return
      }
      await runNow({ ids: t.ids, finds: t.finds, confirmed: [] })
    }
    async function runNow(req) {
      if (S.phase === 'running') return
      S.phase = 'running'
      const run = S.run = { total: 0, active: null, done: {}, gone: {} }
      paintHead(); paintStation(); paintList()
      const unsub = root.api.onCleanup2Progress(p => {
        if (p.kind !== 'run' || S.disposed) return
        const e = entryOfKey(p.key || p.id); if (!e) return
        if (p.phase === 'start') { run.active = e.id; paintStation(); paintList(); reveal(e.id) }
        if (p.phase === 'bytes') { run.total = p.total; paintHead(); const row = rowOf(e.id), n = row && row.querySelector('[data-size]'); if (n) n.innerHTML = sizeHtml(p.freed) }
        if (p.phase === 'done') {
          run.total = p.total
          const done = run.done[e.id] || (run.done[e.id] = { freed: 0, held: 0, error: null })
          done.freed += p.freed || 0; if (p.error) done.error = p.error
          const member = e.members.find(m => m.key === (p.key || p.id))
          run.gone[e.id] = (run.gone[e.id] || 0) + (member ? member.bytes : 0)
          if (run.active === e.id) run.active = null
          paintHead(); paintStation(); paintList()
        }
      })
      const out = await call('cleanup2Run', req)
      if (typeof unsub === 'function') unsub()
      if (S.disposed) return
      if (!out || !out.ok) { S.phase = 'ready'; S.run = null; toast(T('runFailed'), 'warn'); doScan({}); return }
      S.receipt = out.receipt; S.phase = 'done'; S.run = null
      paintHead(); paintReceipt(); loadHolds()
      doScan({ quiet: true })
    }

    // ── receipt ──
    function rowName(x) {
      if (!x.finder) return T('n_' + x.id)
      const e = entryOfKey(x.key), m = e && e.members.find(z => z.key === x.key)
      return m && m.find ? nameOfFind(m.find) : x.name || T('hk_' + x.finder)
    }
    function paintReceipt() {
      const r = S.receipt; if (!r) { receiptSlot.innerHTML = ''; return }
      const rows = r.rows.filter(x => x.freed > 0 || x.heldBytes > 0 || x.error || x.held || skippedReasons(x.skipped).length)
      const disk = r.delta != null && r.disk ? `<div><span>${esc(T('rDisk'))}</span><b>${esc(fmt(r.disk.before))} → ${esc(fmt(r.disk.after))}</b></div>` : ''
      const batches = [...new Set(r.rows.map(x => x.batch).filter(Boolean))]
      receiptSlot.innerHTML = `<section class="cu-receipt">
        <header><div><span class="cu-r-k">${esc(T('rTitle'))}</span><div class="cu-r-big">${sizeHtml(r.total)}</div></div>
          <div class="cu-r-meta">${r.heldTotal ? `<div><span>${esc(T('rHeld'))}</span><b>${esc(fmt(r.heldTotal))}</b></div>` : ''}${disk}<div><span>${esc(T('rTime'))}</span><b>${esc((r.ms / 1000).toFixed(1))} s</b></div>${r.aborted ? `<div><span></span><b>${esc(T('rStopped'))}</b></div>` : ''}</div></header>
        <ul class="cu-r-rows">${rows.map(x => {
          const why = x.held === 'restart-pending' ? T('e_restart-pending') : ['admin-declined', 'copy-failed', 'windows-refused'].includes(x.error) ? T('e_' + x.error) : skippedReasons(x.skipped).map(([k, n]) => T('sk_' + k, { n })).join(' · ')
          return `<li><span>${esc(rowName(x))}${why ? `<em>${esc(why)}</em>` : ''}</span><b>${x.error ? esc(T('failedItem')) : x.heldBytes ? esc(T('rKept', { size: fmt(x.heldBytes) })) : esc(fmt(x.freed))}</b></li>`
        }).join('') || `<li><span>${esc(T('rNothing'))}</span><b>0 MB</b></li>`}</ul>
        <p class="cu-r-note">${esc(T('rNote'))}</p>
        <footer>${batches.length ? `<button type="button" class="cu-sec" data-r="free">${ico('trash-can')}<span>${esc(T('rFreeNow', { size: fmt(r.heldTotal) }))}</span></button>` : ''}
          ${r.retry.length ? `<button type="button" class="cu-sec" data-r="retry">${ico('rotate')}<span>${esc(T('rRetry', { n: r.retry.length }))}</span></button>` : ''}
          <button type="button" class="cu-sec" data-r="share">${ico('image')}<span>${esc(T('rShare'))}</span></button>
          <button type="button" class="cu-cta" data-r="done">${ico('check')}<span>${esc(T('rDone'))}</span></button></footer></section>`
      if (!still()) receiptSlot.firstElementChild.classList.add('enter')
    }
    receiptSlot.addEventListener('click', async e => {
      const b = e.target.closest('[data-r]'); if (!b || !S.receipt) return
      const r = S.receipt
      if (b.dataset.r === 'done') { S.receipt = null; S.phase = 'ready'; receiptSlot.innerHTML = ''; paintAll() }
      if (b.dataset.r === 'retry') {
        const again = r.rows.filter(x => r.retry.includes(x.id) && (x.error || x.skipped.inUse || x.skipped.access))
        const ids = again.filter(x => !x.finder).map(x => x.id), finds = again.filter(x => x.finder).map(x => x.key)
        S.receipt = null; receiptSlot.innerHTML = ''; S.phase = 'ready'
        await runNow({ ids, finds, confirmed: ids })   // a permanent row is in the receipt only because it was held to confirm
      }
      if (b.dataset.r === 'free') {
        const batches = [...new Set(r.rows.map(x => x.batch).filter(Boolean))]
        if (!await confirmed(T('purgeTitle'), T('purgeBody', { size: fmt(r.heldTotal) }), T('freeNow'), 'trash-can')) return
        b.disabled = true
        let freed = 0
        for (const id of batches) { const res = await call('cleanup2Purge', id); freed += (res && res.freed) || 0 }
        toast(T('purged', { size: fmt(freed) })); await loadHolds(); doScan({ quiet: true })
      }
      if (b.dataset.r === 'share') shareImage(r)
    })
    function shareImage(r) {
      const cv = document.createElement('canvas'); cv.width = 1200; cv.height = 630
      const x = cv.getContext('2d'), cs = getComputedStyle(document.documentElement)
      const tok = n => cs.getPropertyValue(n).trim(), accent = tok('--c-accent'), ink = tok('--c-text-primary')
      const g = x.createLinearGradient(0, 0, 1200, 630); g.addColorStop(0, tok('--c-bg-base')); g.addColorStop(1, tok('--c-bg-raised'))
      x.fillStyle = g; x.fillRect(0, 0, 1200, 630)
      x.fillStyle = ink; x.font = '600 34px sans-serif'; x.fillText(T('shareTitle'), 80, 130)
      const p = parts(r.total || r.heldTotal)
      x.font = '700 150px sans-serif'; x.fillStyle = accent; x.fillText(p.v, 80, 330); const w = x.measureText(p.v).width
      x.font = '600 56px sans-serif'; x.fillStyle = ink; x.fillText(p.u, 100 + w, 330)
      x.font = '400 30px sans-serif'; x.globalAlpha = 0.72
      x.fillText(T('shareLine', { n: r.rows.filter(z => z.freed > 0 || z.heldBytes > 0).length, s: (r.ms / 1000).toFixed(1) }), 80, 400)
      x.fillText(new Date(r.endedAt).toLocaleDateString(root.settings && root.settings.language === 'fi' ? 'fi-FI' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }), 80, 450)
      x.globalAlpha = 1; x.fillStyle = accent; x.fillRect(80, 490, 1040, 10)
      x.font = '600 28px sans-serif'; x.fillStyle = ink; x.fillText('Jylli Tool', 80, 560)
      cv.toBlob(b => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'jylli-cleanup.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000) }, 'image/png')
    }

    // ── keep clean: a line at the foot of the list, the rest has its own view ──
    async function paintAuto() {
      const prem = !!(root.settings && root.settings.isPremium)
      const g = prem ? await call('cleanup2AutopilotGet') : null
      const mode = g && g.ok ? g.rule.mode : 'off'
      autoSlot.innerHTML = `<section class="cu-auto${prem ? '' : ' locked'}"><div class="cu-auto-t"><span class="cu-auto-ico">${ico('wand-magic-sparkles')}</span>
        <div><h3>${esc(T('autoTitle'))} ${root.JylliSign.tag('autopilot', { word: !prem, press: true })}</h3><p>${esc(mode === 'off' ? T('autoSub') : T('autoIs', { rule: T('is_' + mode, { gb: mode === 'off' ? 0 : Math.round((mode === 'free' ? g.rule.freeBytes : g.rule.thresholdBytes) / 1073741824) }) }))}</p></div></div>
        <button type="button" class="cu-sec" data-act="keep">${ico('sliders')}<span>${esc(T('autoSet'))}</span></button></section>`
    }
    autoSlot.addEventListener('click', e => { if (e.target.closest('[data-act="keep"]')) { show('keep'); sw.el.scrollIntoView({ block: 'nearest' }) } })

    // ── start ──
    paintAll(); paintHolds(); paintAuto(); loadHolds()
    show(view)
    doScan({})
    if (root.registerPageCleanup) root.registerPageCleanup('cleanup', () => { S.disposed = true; holdStop(); station.destroy(); call('cleanup2Close') })
    return { rescan: () => doScan({}), state: S }
  }
  api.mount = mount
})(typeof window !== 'undefined' ? window : globalThis)
