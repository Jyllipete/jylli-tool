'use strict'
// Home: the Aria FPS panel and the last frame session card. index.html writes into these ids (ariaInitPanel, ariaOnFpsTick,
// showAriaSessionSummary, showFrameSession), so the markup stays; both stay hidden until there is something to show.
;(function (root) {
  if (typeof document === 'undefined') return
  const H = root.JylliHome = root.JylliHome || {}

  H.legacy = {
    html(V) {
      const { esc, ic } = V
      const fps = [['ariaAvgFps', 'aria-fps-avg', 'ok'], ['ariaLow1Fps', 'aria-fps-low1', 'warn'], ['ariaFpsStab', 'aria-fps-stab', 'info']]
      return `<section class="aria-panel j-card" id="db-aria-panel">
        <div class="j-card-head"><div><h3 class="j-card-title">${tUI('ariaTitle')} <span class="aria-pulse" id="aria-pulse-dot"></span></h3><p class="j-card-sub">${tUI('ariaSubtitle')}</p></div></div>
        <div class="j-card-body">
          <div id="aria-fps-counter" class="j-stack">
            <div class="j-home-fps-row">${fps.map(([k, id, tn]) => `<div class="j-stat j-home-fps"><div class="j-stat-label">${tUI(k)}</div><div class="j-stat-value j-stat-${tn}" id="${id}">—</div></div>`).join('')}</div>
            <canvas id="aria-fps-sparkline" class="j-home-fps-spark" width="300" height="28"></canvas>
          </div>
          <div id="aria-anomaly-feed" class="j-home-feed-scroll"></div>
          <div id="aria-session-summary" class="j-callout j-callout-info"><div class="j-grow">
            <div class="j-hstack"><b>${tUI('ariaSessionSummaryTitle')}</b></div>
            <div id="aria-session-summary-body" class="j-home-chips"></div></div></div>
        </div>
      </section>
      <section id="db-frame-session-panel" class="j-card">
        <div class="j-card-head"><h3 class="j-card-title">${ic('chart-line')} ${tUI('dashFrameSession')} <span id="db-frame-session-game" class="j-badge"></span></h3>
          <button class="j-btn j-btn-ghost j-btn-sm j-btn-icon" type="button" data-act="frame-close" aria-label="${esc(tUI('ttDismiss'))}">${ic('xmark')}</button></div>
        <div class="j-card-body"><div id="db-frame-session-stats" class="j-home-chips"></div><canvas id="db-frame-session-canvas" class="j-home-fps-spark" width="600" height="60"></canvas></div>
      </section>`
    },
    init() {
      ariaInitPanel()
      if (root._pendingFrameSession) showFrameSession(root._pendingFrameSession)
    },
    acts: { 'frame-close': () => { const p = document.getElementById('db-frame-session-panel'); if (p) p.style.display = 'none' } },
  }
})(typeof window !== 'undefined' ? window : globalThis)
