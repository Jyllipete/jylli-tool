'use strict'
// Home HTML builders (strings only; the section files own the data flow and the events). Copy: LANG group `home2` via T.
// Everything user- or machine-derived goes through esc(). Colour comes from css/home.css (data-tone), never from here.
;(function (root) {
  const art = () => (typeof window !== 'undefined' && window.JylliArt) || require('../ui/art')
  const P = () => root.JylliHomePure
  const esc = s => String(s == null ? '' : s).replace(/[&<>"'`]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c]))
  const ic = (name, extra) => JylliIcons.svg(name, extra ? { cls: extra } : undefined)

  const SUBS = ['stability', 'storage', 'memory', 'cpu', 'gpu', 'drivers', 'windows', 'security', 'network', 'config']
  const PILLARS = ['health', 'tuned', 'protected']
  const PILLAR_ICON = { health: 'heart-pulse', tuned: 'sliders', protected: 'shield-halved' }
  const BTN_ICON = { restore: 'shield-halved', autoOpti: 'rocket', tab: 'arrow-right', batch: 'bolt', drift: 'rotate-left', admin: 'lock' }
  const STEP_ICON = { restore: 'shield-halved', checkup: 'stethoscope', drift: 'rotate-left', cleanup: 'broom' }
  const STATUS_ICON = { waiting: 'circle', running: 'spinner spin', ok: 'circle-check', partial: 'triangle-exclamation', failed: 'circle-xmark', skipped: 'minus', stopped: 'minus' }
  const STATUS_TONE = { ok: 'ok', partial: 'warn', failed: 'danger' }
  const SINCE_ICON = { played: 'gamepad', playedMany: 'gamepad', scoreUp: 'arrow-up', scoreDown: 'arrow-down', drift: 'rotate-left', driver: 'microchip', windows: 'desktop', slower: 'triangle-exclamation', auto: 'clock', restore: 'shield-halved' }

  const btn = (act, label, o = {}) => `<button type="button" class="j-btn ${o.cls || ''}" data-act="${act}"${o.data ? Object.entries(o.data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('') : ''}${o.disabled ? ' disabled' : ''}${o.key ? ` data-key="${esc(o.key)}"` : ''}>${o.icon ? ic(o.icon) : ''}<span>${esc(label)}</span></button>`

  // ── Status ───────────────────────────────────────────────────────────────────────
  function pillarButton(T, key, index, open) {
    const p = index.pillars[key]
    return `<button type="button" class="hm-pillar" data-act="why" data-pillar="${key}" data-key="p-${key}" data-tone="${p.tone}" aria-expanded="${open ? 'true' : 'false'}" aria-controls="hm-why">
      ${ic(PILLAR_ICON[key])}<span>${esc(T('p_' + key))}</span><b>${p.pct == null ? esc(T('notMeasuredShort')) : p.pct}</b></button>`
  }

  /** line = JylliHomePure.scoreLine() or null. The box is 300 x 64 and stretches sideways; strokes do not. */
  function scoreSvg(T, line) {
    if (!line) return `<div class="hm-line-empty">${esc(T('lineEmpty'))}</div>`
    const last = line.points[line.points.length - 1]
    return `<svg viewBox="0 0 300 72" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <line class="hm-line-base" x1="0" y1="66" x2="300" y2="66" vector-effect="non-scaling-stroke"/>
      <path class="hm-line-area" d="${line.area}"/>
      <path class="hm-line-path" d="${line.path}" vector-effect="non-scaling-stroke"/>
      ${line.marks.map(m => `<line class="hm-line-mark" x1="${m.x}" y1="67" x2="${m.x}" y2="72" vector-effect="non-scaling-stroke"/>`).join('')}
      <line class="hm-line-cursor" x1="${last.x}" y1="0" x2="${last.x}" y2="66" vector-effect="non-scaling-stroke"/>
    </svg>`
  }

  // ── Why this number ──────────────────────────────────────────────────────────────
  /** rows: { health: { items: [{ label, value, state }], extra, action }, ... }; status.js fills them from the snapshot. */
  function whyDrawer(T, index, rows, trendText) {
    const w = index.pillars
    return `<div class="hm-why-h"><div><h3>${esc(T('whyTitle'))}</h3><p>${esc(T('whyLead'))}</p></div>
      ${btn('why-close', T('close'), { cls: 'j-btn-ghost j-btn-sm', key: 'why-close' })}</div>
      <div class="hm-why-g">${PILLARS.map(k => {
    const r = rows[k] || { items: [] }
    return `<section class="hm-why-p" data-tone="${w[k].tone}" id="hm-why-${k}"><header>${ic(PILLAR_ICON[k])}<h4>${esc(T('p_' + k))}</h4><span>${esc(T('weight', { n: w[k].weight }))}</span></header>
        <p>${esc(T('pd_' + k))}</p>
        <ul>${r.items.map(i => `<li data-state="${i.state}"><span>${esc(i.label)}</span><b>${esc(i.value)}</b></li>`).join('')}</ul>
        ${r.extra || ''}${r.action ? btn(r.action.act, r.action.label, { cls: 'j-btn-sm', key: r.action.act }) : ''}</section>`
  }).join('')}</div>${trendText ? `<p class="hm-why-t">${esc(trendText)}</p>` : ''}`
  }

  function gradesMini(T, g, takenText) {
    return `<div class="hm-gm"><div class="hm-gm-h"><span>${esc(T('gradesTitle'))}</span><span>${esc(takenText || '')}</span></div>
      <ul>${SUBS.map(s => {
      const v = g && typeof g[s] === 'number' ? g[s] : null
      return `<li data-tone="${P().tone(v)}"><span>${esc(T('sub_' + s))}</span><b>${v == null ? '–' : v}</b><span class="hm-bar" aria-hidden="true"><i style="width:${v == null ? 0 : v}%"></i></span></li>`
    }).join('')}</ul></div>`
  }

  // ── Catch up ─────────────────────────────────────────────────────────────────────
  /** A step still to be chosen. s = { id, effect, block, title, why, checked, names? } */
  function stepRow(T, s) {
    const id = 'hm-step-' + s.id
    const names = s.names && s.names.length ? `<details class="hm-names"><summary>${esc(T('cuShowNames'))}</summary><ul>${s.names.map(n => `<li>${esc(n)}</li>`).join('')}</ul></details>` : ''
    const block = s.block === 'admin' ? `<span class="hm-row-block">${ic('lock')} ${esc(T('cuNeedsAdmin'))}</span>` : ''
    return `<li class="hm-row" data-step="${s.id}" data-off="${s.block || !s.checked ? 1 : 0}">
      <label class="hm-hit"><input type="checkbox" id="${id}" class="jy-check hm-check" data-act="tick" data-step="${s.id}" data-key="${id}"${s.checked && !s.block ? ' checked' : ''}${s.block ? ' disabled' : ''}></label>
      <span class="hm-row-i">${ic(STEP_ICON[s.id])}</span>
      <div class="hm-row-t"><label for="${id}">${esc(s.title)}</label><span>${esc(s.why)}</span>${block}${names}</div>
      <span class="hm-tag" data-effect="${s.effect}">${esc(T('fx_' + s.effect))}</span></li>`
  }

  /** A step of a run, while it happens and afterwards. */
  function runRow(T, r) {
    return `<li class="hm-row" data-status="${r.status}"${STATUS_TONE[r.status] ? ` data-tone="${STATUS_TONE[r.status]}"` : ''}>
      <span class="hm-row-s">${ic(STATUS_ICON[r.status] || 'circle')}</span>
      <span class="hm-row-i">${ic(STEP_ICON[r.id])}</span>
      <div class="hm-row-t"><b>${esc(r.title)}</b><span>${esc(r.text)}</span>${r.pct != null ? `<span class="hm-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${r.pct}"><i style="width:${r.pct}%"></i></span>` : ''}</div>
      ${r.action || ''}</li>`
  }

  /** A move that needs the user's own choice. m = { id, title, why, label, icon, blocking, choosing } */
  function needRow(T, m) {
    const later = m.choosing
      ? `${btn('later', T('later3'), { cls: 'j-btn-sm', data: { move: m.id, days: 3 }, key: 'l3-' + m.id })}${btn('later', T('later30'), { cls: 'j-btn-sm', data: { move: m.id, days: 30 }, key: 'l30-' + m.id })}${btn('later-cancel', T('cancel'), { cls: 'j-btn-ghost j-btn-sm', key: 'lc-' + m.id })}`
      : `${btn('run-move', m.label, { cls: 'j-btn-sm', data: { move: m.id }, key: 'm-' + m.id })}${btn('later-ask', T('notNow'), { cls: 'j-btn-ghost j-btn-sm', data: { move: m.id }, key: 'la-' + m.id })}`
    return `<li class="hm-row hm-need"${m.blocking ? ' data-tone="danger"' : ''}>
      <span class="hm-row-i">${ic(BTN_ICON[m.icon] || 'arrow-right')}</span>
      <div class="hm-row-t"><b>${esc(m.title)}</b>${m.why ? `<span>${esc(m.why)}</span>` : ''}</div>
      <div class="hm-row-a">${later}</div></li>`
  }

  // ── Play ─────────────────────────────────────────────────────────────────────────
  /** g = a lib/home/play.js row plus { when, fps, hue } texts. */
  function gameCard(T, g, o) {
    const spark = g.trend.length > 1 ? (() => {
      const max = Math.max(...g.trend) || 1
      return `<svg class="hm-spark" viewBox="0 0 60 20" preserveAspectRatio="none" aria-hidden="true"><path d="${P().spark(g.trend.map(v => (v / max) * 100), 60, 20)}" vector-effect="non-scaling-stroke"/></svg>`
    })() : ''
    return `<li class="hm-game" data-game="${esc(g.id)}"${g.running ? ' data-running="1"' : ''}>
      <div class="hm-cover" aria-hidden="true">${art().cover({ id: g.id, name: g.name })}</div>
      <div class="hm-game-t"><b title="${esc(g.name)}">${g.fav ? ic('star', 'hm-fav') : ''}${esc(g.name)}</b><span>${esc(g.running ? T('playRunning') : g.when)}</span><span class="hm-fps">${esc(g.fps)}</span></div>
      ${spark}
      <div class="hm-game-a">
        ${g.canLaunch && !g.running ? btn('launch', o.starting === g.id ? T('playStarting') : T('playLaunch'), { cls: 'j-btn-sm', icon: 'play', data: { game: g.id }, key: 'go-' + g.id, disabled: o.starting === g.id }) : ''}
        ${btn('game', T('playDetails'), { cls: 'j-btn-sm j-btn-ghost', data: { game: g.id }, key: 'gd-' + g.id })}
        ${o.premium && g.canLaunch && !g.running ? `<button type="button" class="j-btn j-btn-sm j-btn-ghost" data-act="compete" data-game="${esc(g.id)}" data-key="gc-${esc(g.id)}" ${root.JylliSign ? root.JylliSign.attrs('compete') : ''} title="${esc(T('playCompete'))}" aria-label="${esc(T('playCompete') + ': ' + g.name)}">${ic('trophy')}<span>${esc(T('playCompete'))}</span>${root.JylliSign ? root.JylliSign.tag('compete', { word: false }) : ''}</button>` : ''}
      </div></li>`
  }

  // ── Right now ────────────────────────────────────────────────────────────────────
  function vital(T, v) {
    return `<li class="hm-vital" data-vital="${v.id}"><span class="hm-vital-l">${esc(T('v_' + v.id))}</span><b data-v>${esc(T('noReading'))}</b><svg viewBox="0 0 60 20" preserveAspectRatio="none" aria-hidden="true"><path data-spark d="" vector-effect="non-scaling-stroke"/></svg></li>`
  }

  const TL_TABS = ['cpu', 'gpu', 'ram', 'disk', 'net']
  const TL_WINS = ['1m', '10m', '7d']
  function timelineHead(T) {
    return `<div class="hm-tl-bar"><div class="hm-tabs" role="tablist" aria-label="${esc(T('trTitle'))}">${TL_TABS.map(id => `<button type="button" role="tab" class="hm-tab" data-act="tl-tab" data-tab="${id}" aria-selected="false">
        <span class="hm-tab-n">${esc(T('trTab_' + id))}</span><span class="hm-tab-v" data-tab-v="${id}">–</span><span class="hm-tab-s" data-tab-s="${id}"></span></button>`).join('')}</div>
      <div class="hm-seg" role="group" aria-label="${esc(T('trTitle'))}">${TL_WINS.map(w => `<button type="button" class="hm-seg-b" data-act="tl-win" data-win="${w}" aria-pressed="false">${esc(T('trWin_' + w))}</button>`).join('')}</div></div>`
  }

  // ── Recent changes ───────────────────────────────────────────────────────────────
  function tile(id, big, unit, label, sub, tone) {
    return `<li class="hm-tile" data-tile="${id}" data-tone="${tone || 'ok'}"><span class="hm-tile-l">${esc(label)}</span>
      <span class="hm-tile-v"><b>${esc(big)}</b>${unit ? `<small>${esc(unit)}</small>` : ''}</span>${sub ? `<span class="hm-tile-s">${esc(sub)}</span>` : ''}</li>`
  }

  function ledger(T, L, canUndo) {
    const t = L.tiles, p = P(), tiles = []
    if (t.boot) {
      const s = p.seconds(t.boot.deltaMs)
      tiles.push(tile('boot', (t.boot.faster ? '−' : '+') + s, 's', T(t.boot.faster ? 'tileBootFaster' : 'tileBootSlower'), T('tileBootSub', { a: p.seconds(t.boot.beforeMs), b: p.seconds(t.boot.afterMs) }), t.boot.faster ? 'ok' : 'warn'))
    }
    if (t.reclaimed) {
      const b = p.bytes(t.reclaimed.bytes)
      tiles.push(tile('reclaimed', b.n, b.u, T('tileReclaimed'), T('tileReclaimedSub', { n: t.reclaimed.runs }), 'ok'))
    }
    if (t.removed) {
      const n = t.removed.startup + t.removed.tasks + t.removed.apps
      tiles.push(tile('removed', String(n), '', T('tileRemoved'), T('tileRemovedSub', { s: t.removed.startup, k: t.removed.tasks, a: t.removed.apps }), 'ok'))
    }
    if (t.tweaks) {
      tiles.push(tile('tweaks', String(t.tweaks.holding), '', T('tileTweaks'), t.tweaks.drifted ? T('tileTweaksDrift', { n: t.tweaks.drifted }) : T(t.tweaks.checked ? 'tileTweaksSub' : 'tileTweaksUnchecked', { n: t.tweaks.inPlace }), t.tweaks.drifted ? 'warn' : t.tweaks.checked ? 'ok' : 'idle'))
    }
    if (t.tuner) {
      const x = t.tuner.best
      tiles.push(tile('tuner', String(t.tuner.kept), '', T('tileTuner'), T('tileTuner_' + x.kind, { game: x.game, pct: x.pct }), 'ok'))
    }
    const w = L.week
    const week = w.batches ? `<p class="hm-week">${ic('clock')} ${esc(T('weekLine', { b: w.batches, c: w.changes }))}${w.undone ? ' · ' + esc(T('weekUndone', { n: w.undone })) : ''}${w.failed ? ' · ' + esc(T('weekFailed', { n: w.failed })) : ''}</p>` : ''
    const undo = canUndo ? btn('undo-last', T('undoLast'), { cls: 'j-btn-ghost j-btn-sm', icon: 'rotate-left', key: 'undo-last' }) : ''
    if (!tiles.length && !week) return ''
    return `${tiles.length ? `<ul class="hm-tiles">${tiles.join('')}</ul>` : ''}<div class="hm-ledger-f">${week}${undo}</div>`
  }

  function empty(icon, title, body) {
    return `<div class="hm-empty">${ic(icon)}<div><b>${esc(title)}</b><p>${esc(body)}</p></div></div>`
  }

  function dock(T, isAdmin) {
    const b = (act, icon, label, extra) => `<button type="button" class="j-btn j-btn-sm hm-dock-b" data-act="${act}" data-key="d-${act}"${extra || ''}>${ic(icon)}<span>${esc(label)}</span></button>`
    return [
      b('rp', 'shield-halved', T('btn_restore')), b('ram', 'memory', T('dockRam'), ' id="btn-ram-clean"'), b('dns', 'trash', T('dockDns')), b('temp', 'broom', T('dockTemp')),
      b('specs', 'arrows-rotate', T('dockSpecs')), isAdmin === false ? b('admin', 'lock', T('dockAdmin'), ' id="btn-relaunch-admin" data-urgent="1"') : '',
    ].join('')
  }

  root.JylliHomeViews = { esc, ic, btn, SUBS, PILLARS, SINCE_ICON, pillarButton, scoreSvg, whyDrawer, gradesMini, stepRow, runRow, needRow, gameCard, vital, timelineHead, TL_TABS, TL_WINS, ledger, empty, dock }
})(typeof window !== 'undefined' ? window : globalThis)
