'use strict'
// System > History: HTML builders (journal sessions / batches / rows, the older log). page.js owns state and passes `ctx`.
;(function (root) {
  const V = {}
  root.JylliHistoryViews = V
  if (typeof module !== 'undefined' && module.exports) module.exports = V
  if (typeof document === 'undefined') return

  const BADGE = { undone: ['', 'rotate-left'], rolled: ['', 'clock-rotate-left'], left: ['', 'hand'], restored: ['', 'rotate-left'], marker: ['', 'rotate-left'] }

  V.badges = (ctx, e) => {
    const { T, P, esc } = ctx
    const st = P.statusOf(e), out = []
    if (BADGE[st]) out.push(`<span class="nt-chip-s"><i class="fa fa-${BADGE[st][1]}" aria-hidden="true"></i>${esc(T('st_' + st))}</span>`)
    if (st === 'active') {
      const f = P.fidelitySummary(e)
      if (!ctx.canUndo(e)) out.push(`<span class="nt-chip-s" title="${esc(T('fid_noneTip'))}">${esc(T('fid_none'))}</span>`)
      else if (f.unresolved) out.push(`<span class="nt-chip-s risk2" title="${esc(T('fid_partTip'))}">${esc(T(f.unresolved === 1 ? 'fid_part_1' : 'fid_part', { n: f.unresolved }))}</span>`)
      else out.push(`<span class="nt-chip-s hs-exact"><i class="fa fa-check" aria-hidden="true"></i>${esc(T('fid_exact'))}</span>`)
    }
    return out.join('')
  }

  V.diff = (ctx, e) => {
    const { T, P, esc } = ctx
    if (!e.changes.length) return `<p class="hs-foot">${esc(T(P.statusOf(e) === 'marker' ? 'diffMarker' : 'diffNone'))}</p>`
    const none = v => (v == null ? `<i>${esc(T('notSet'))}</i>` : esc(v))
    const rows = e.changes.slice(0, 60).map(c => {
      const d = P.describe(c)
      const values = d.unresolved ? `<td colspan="2"><i>${esc(T('notTracked'))}</i></td>` : d.opaque ? `<td colspan="2"><i>${esc(T('savedCopy'))}</i></td>` : `<td>${none(d.before)}</td><td><b>${none(d.after)}</b></td>`
      return `<tr><th scope="row">${esc(d.label)}</th>${values}</tr>`
    }).join('')
    return `<div class="hs-diff-t" tabindex="0" role="region" aria-label="${esc(T('diffLabel', { name: ctx.name(e) }))}"><table><thead><tr><th scope="col">${esc(T('colItem'))}</th><th scope="col">${esc(T('colBefore'))}</th><th scope="col">${esc(T('colAfter'))}</th></tr></thead><tbody>${rows}</tbody></table></div>${e.changes.length > 60 ? `<p class="hs-foot">${esc(T('diffMore', { n: e.changes.length - 60 }))}</p>` : ''}`
  }

  V.row = (ctx, e) => {
    const { T, P, esc, S } = ctx
    const name = ctx.name(e), st = P.statusOf(e), src = P.sourceOf(e)
    const busy = S.busy === 'entry:' + e.id
    const undo = ctx.canUndo(e) ? `<button type="button" class="nt-sec sm" data-act="undo" data-id="${esc(e.id)}" aria-label="${esc(T('undoA', { name }))}"${S.busy ? ' aria-disabled="true"' : ''}><i class="fa fa-${busy ? 'circle-notch fa-spin' : 'rotate-left'}" aria-hidden="true"></i><span>${esc(T(busy ? 'undoing' : 'undo'))}</span></button>` : ''
    const err = S.errors.get('entry:' + e.id)
    const verb = st === 'marker' ? T('did_undo') : e.action === 'apply' ? T('did_apply') : T('did_restore')
    return `<li class="hs-row" data-st="${st}">
      <details data-open="${esc(e.id)}"${S.open.has(e.id) ? ' open' : ''}><summary>
        <span class="hs-ico" aria-hidden="true"><i class="fa fa-${P.SOURCE_ICON[src]}"></i></span>
        <span class="hs-n"><b>${esc(name)}</b><i>${esc(T('src_' + src))} · ${esc(verb)}</i></span>
        <span class="hs-badges">${V.badges(ctx, e)}</span>
        <time datetime="${new Date(e.ts).toISOString()}">${esc(ctx.time(e.ts))}</time>
      </summary>${S.open.has(e.id) ? V.diff(ctx, e) : ''}</details>
      <div class="hs-act">${undo}</div>${err ? `<p class="hs-err" role="alert">${esc(err)}</p>` : ''}</li>`
  }

  V.sessions = (ctx, sessions) => {
    const { T, esc, S } = ctx
    return sessions.map(s => {
      const batches = s.batches.map(b => {
        const undoable = b.batchId ? ctx.undoableIn('batchId', b.batchId) : 0
        const key = 'batch:' + b.batchId, err = S.errors.get(key)
        return `<div class="hs-batch"><div class="hs-batch-h"><b>${esc(T('via_' + (b.via || 'manual')))}</b><span>${esc(T(b.entries.length === 1 ? 'nChanges_1' : 'nChanges', { n: b.entries.length }))}</span>
          ${undoable > 1 ? `<button type="button" class="nt-sec sm" data-act="undo-batch" data-id="${esc(b.batchId)}" aria-label="${esc(T('undoBatchA', { n: undoable, time: ctx.time(b.ts) }))}"${S.busy ? ' aria-disabled="true"' : ''}><i class="fa fa-${S.busy === key ? 'circle-notch fa-spin' : 'rotate-left'}" aria-hidden="true"></i>${esc(T('undoBatch', { n: undoable }))}</button>` : ''}</div>
          ${err ? `<p class="hs-err" role="alert">${esc(err)}</p>` : ''}<ul class="hs-rows">${b.entries.map(e => V.row(ctx, e)).join('')}</ul></div>`
      }).join('')
      const sid = s.sessionId, key = 'session:' + sid, err = S.errors.get(key)
      const undoable = sid !== 'unknown' ? ctx.undoableIn('sessionId', sid) : 0
      return `<section class="hs-session"><header class="hs-session-h"><h3>${esc(ctx.day(s.ts))}</h3><span>${esc(T('sessionAt', { time: ctx.time(Math.min(...s.batches.flatMap(b => b.entries.map(e => e.ts)))) }))}</span>
        ${undoable > 1 ? `<button type="button" class="nt-link" data-act="undo-session" data-id="${esc(sid)}"${S.busy ? ' aria-disabled="true"' : ''}>${esc(T('undoSession', { n: undoable }))}</button>` : ''}</header>
        ${err ? `<p class="hs-err" role="alert">${esc(err)}</p>` : ''}${batches}</section>`
    }).join('')
  }

  V.legacy = (ctx, list, diffs) => {
    const { T, P, esc, S } = ctx
    if (S.legacyFailed) return `<p class="hs-err" role="alert">${esc(T('olderFail'))}</p>`
    if (!list.length) return `<p class="hs-foot">${esc(T('olderEmpty'))}</p>`
    return `<ul class="hs-rows">${list.slice(0, 100).map((e, i) => {
      const applied = e.action === 'apply', t = P.legacyTs(e.ts), name = ctx.tweakName(e.id)
      const diff = P.diffFor(diffs, e)
      const reversible = applied ? S.restorable.has(e.id) : S.known.has(e.id)
      return `<li class="hs-old"><span class="hs-n"><b>${esc(name)}</b><i>${esc(T(applied ? 'did_apply' : 'did_restore'))} · ${esc(t == null ? '' : new Date(t).toLocaleString(ctx.locale))}</i></span>
        <div class="hs-act">${diff ? `<button type="button" class="nt-sec sm" data-act="diff" data-i="${i}" aria-label="${esc(T('diffA', { name }))}"><i class="fa fa-code-compare" aria-hidden="true"></i>${esc(T('diffBtn'))}</button>` : ''}${reversible ? `<button type="button" class="nt-sec sm" data-act="old-flip" data-i="${i}" aria-label="${esc(T(applied ? 'undoA' : 'reapplyA', { name }))}"${S.busy ? ' aria-disabled="true"' : ''}>${esc(T(applied ? 'undo' : 'reapply'))}</button>` : ''}</div></li>`
    }).join('')}</ul>`
  }
})(typeof window !== 'undefined' ? window : globalThis)
