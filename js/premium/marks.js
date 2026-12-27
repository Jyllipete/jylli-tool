'use strict'
// One mark per Premium feature (lib/premium/catalog.js), drawn like a signature: a single continuous line on a 24 x 24 grid,
// one stroke weight (css/sign.css), no fill. test/premium-catalog.test.js holds every feature to one unique path with one "M".
;(function (root) {
  const MARKS = {
    premium: 'M2.5 16c3-9 6.5-11 7-7s-2 9 0 9 3-8 5.5-8 0 6 1.5 6 2.5-2 5-3.5',

    // play
    autoPulse: 'M3 13h3l2.5-6 3.5 11 2.5-6h2.5a3.75 3.75 0 1 0-3.75-3.75',
    gameShield: 'M12 3l8 3v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6l8-3v18',
    updateGuard: 'M12 3v12l-4.5-4.5L12 15l4.5-4.5L12 15v5H5h14',
    latency: 'M2 17h7.5l2-12 2 12h8.5',
    fivem: 'M4 21V9a5 5 0 0 1 10 0v6a3 3 0 0 0 6 0V3',
    gameTune: 'M3 8h10a2.5 2.5 0 1 1 5 0 2.5 2.5 0 1 1-5 0h8v8H11a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0H3',
    gameSheets: 'M14 3H6v18h12V7l-4-4v4h4v5h-8v4h5',
    compete: 'M5 21V4h13l-3 4.5 3 4.5H5',
    quietApps: 'M2 12c1.5-9 3.5-9 5 0s3 6 4 0 2.5-3.5 3.5 0 1.5 1.5 2.5 0h5',
    fpsHud: 'M4.5 19a9 9 0 1 1 15 0L12 14l5-5',
    aria: 'M16.5 10c-2-4.5-11.5-3-11.5 4s10 8 11.5-.5l.5-5.5-.5 8c0 3.5 2 4 4.5 2',

    // tune
    maxMode: 'M3 20l6-7 4 3.5 8-10.5h-6h6v6',
    liveTuner: 'M2 19h3V4h3.5v13H12V7.5h3.5v8H19V12h3',
    corePower: 'M4 4h16v16H4V8h12v8H8v-4h4',
    gameCores: 'M3 3h7v7h4v4h7v7h-7v-7h-4v-4H3V3',
    gpuSched: 'M3 7h4l10 10h4l-3-3 3 3-3 3 3-3h-4L14 14l-4-4-3 3-4 4',
    powerFinder: 'M5 3.5h14h-7V21V8.5l-5 5 5-5 5 5',
    gameGpu: 'M3 21V4v3h18v10H3h6a3 3 0 1 1 6 0 3 3 0 1 1-6 0',
    powerPlans: 'M13.5 2.5L4.5 13.5h7L10 21.5l9.5-11.5h-7l1-7.5',
    tradeoffs: 'M3 14h6L6 7l-3 7a3 3 0 0 0 6 0L6 7h6v13H8h8h-4V7h6l-3 7a3 3 0 0 0 6 0l-3-7-3 7h6',
    memCheck: 'M2 7h20v10h-4v-2.5h-3V17H9v-2.5H6V17H2V7',

    // care
    autopilot: 'M21 3L3 10.5l8 2.5 2.5 8L21 3 11 13',
    spaceMap: 'M3 3h18v18H3V3h10v18V11h8',
    duplicates: 'M9 15H3V3h12v6h6v12H9V9h6',
    unplayed: 'M12 3a9 9 0 1 1-9 9h9V3',
    leftovers: 'M5 21V10a7 7 0 0 1 14 0v11l-2.5-2-2 2-2.5-2-2.5 2-2-2-2.5 2',
    debloatGuard: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0h-4H7',
    startupGuard: 'M7.5 5.5a8.5 8.5 0 1 0 9 0L12 10V2',
    deepCheck: 'M21 21l-5.5-5.5A7.2 7.2 0 1 1 17.6 10H15l-1.5 3.5-3-7L9 10H3.5',
    runtimes: 'M3 8l9-5 9 5-9 5-9-5v8l9 5 9-5V8',
    driverReset: 'M4 3.5V9h5.5H4c1.5-3 4.5-5 8-5a8 8 0 1 1-7.7 10',

    // control
    scheduler: 'M16 15l-4-3V6.5V3a9 9 0 1 1-7.8 4.5',
    themes: 'M12 3a9 9 0 0 1 0 18 9 9 0 0 1 0-18c4 3 4 6 0 9s-4 6 0 9',
    freeze: 'M12 3v18-9L4 7.5 12 12l8 4.5L12 12l-8 4.5L12 12l8-4.5',
    biosVisit: 'M10 8V3.5h10v17H10V16l4-4-4-4 4 4H3',
    biosSettings: 'M9 3v3H6v3H3h3v6H3h3v3h3v3-3h6v3-3h3v-3h3-3V9h3-3V6h-3V3v3H9',
  }

  const has = id => Object.prototype.hasOwnProperty.call(MARKS, id)
  const path = id => (has(id) ? MARKS[id] : MARKS.premium)

  const api = { MARKS, has, path }
  root.JylliMarks = api
  if (typeof module !== 'undefined' && module.exports) module.exports = api
})(typeof window !== 'undefined' ? window : globalThis)
