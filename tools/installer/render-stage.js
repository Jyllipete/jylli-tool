'use strict'
// Renders the installer's left-hand stage from the app's own lock (js/gate/core.js) and sound kit (js/audio/synth.js):
//   stage/stage.bin  the frames, raw rings seating one by one until the lock is closed. Metal and accent light are separate, so the
//                    installer can colour the light with the user's theme. Layout: int32 count, then per frame int32 + JPEG (metal),
//                    int32 + JPEG (grey light).
//   stage/still.bin  the same layout with only the closed lock, for the uninstaller.
//   stage/ring0-3.wav, stage/done.wav   one soft knock per ring, and the closing chord.
// Run: electron tools/installer/render-stage.js   (on a machine without a GPU add: ignore-gpu-blocklist use-angle=d3d11-warp)
const { app, BrowserWindow } = require('electron')
const fs = require('fs'), path = require('path')
const OUT = path.join(__dirname, 'stage')
for (const sw of process.argv.slice(2)) { const [k, v] = sw.split('='); app.commandLine.appendSwitch(k, v) }
app.commandLine.appendSwitch('force-device-scale-factor', '1')

/** Runs in the page: the timeline, frame by frame. A ring seats at each of SEATS; the frames at those times are listed in main(). */
function renderFrames(accent) {
  const canvas = document.createElement('canvas')
  document.body.appendChild(canvas)
  const core = window.JylliGateCore.create(canvas, { accent, mark: window.JylliMarkData, allowSlow: true })
  core.setBox({ x: 0, y: 0, w: 540, h: 540 })
  core.set({ done: [], active: -1, failed: -1 }, 0)
  const FPS = 20, SEATS = [0.3, 1.25, 2.2, 3.15], LENGTH = 4.5, START = 3
  const frames = []
  for (let t = 0; t < START; t += 1 / 30) core.frame(t)   // let it wake
  let seated = 0
  for (let n = 0; n <= Math.round(LENGTH * FPS); n++) {
    const t = START + n / FPS
    if (seated < 4 && n / FPS >= SEATS[seated]) core.set({ done: Array.from({ length: ++seated }, (_, i) => i), active: -1, failed: -1 }, t)
    core.frame(t)
    frames.push(canvas.toDataURL('image/jpeg', 0.76))
  }
  core.destroy(); canvas.remove()
  return { frames, seats: SEATS.map(s => Math.round(s * FPS)) }
}

/** Grey picture of what the accent adds: (lit with a white accent) minus (lit with none). */
async function lightLayer(dark, lit) {
  const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src })
  const c = document.createElement('canvas'); c.width = c.height = 540
  const g = c.getContext('2d', { willReadFrequently: true })
  const read = async src => { g.drawImage(await load(src), 0, 0); return g.getImageData(0, 0, 540, 540) }
  const out = []
  for (let n = 0; n < dark.length; n++) {
    const a = await read(dark[n]), b = await read(lit[n])
    for (let i = 0; i < a.data.length; i += 4) {
      const d = Math.max(0, 0.3 * (b.data[i] - a.data[i]) + 0.55 * (b.data[i + 1] - a.data[i + 1]) + 0.15 * (b.data[i + 2] - a.data[i + 2]))
      b.data[i] = b.data[i + 1] = b.data[i + 2] = d
    }
    g.putImageData(b, 0, 0)
    out.push(c.toDataURL('image/jpeg', 0.66))
  }
  return out
}

async function renderSound(kind) {
  // one unlock, in order: the start (5), four rings opening (0..3), the lock giving way (4). Everything swells in and lets go slowly, and
  // the installer lays each new sound over the tail of the last, so they run into each other. A chord climbs to the home chord
  const rate = 22050, seconds = [2.6, 2.6, 2.6, 2.6, 3.4, 2.2][kind]
  const ctx = new OfflineAudioContext(1, Math.round(rate * seconds), rate)
  const K = window.JylliSynth.studio(ctx)
  K.master.gain.value = 2.5
  const bloom = (at, notes, level, stagger, release) => notes.forEach((f, i) =>
    K.voice(at + i * stagger, f, level / (1 + i * 0.55), 0.14 + i * 0.04, 0.12, release, 0, 0.45))
  const RINGS = [
    [146.83, 220, 293.66, 369.99],    // D
    [164.81, 246.94, 329.63, 415.3],  // E
    [185, 277.18, 369.99, 440],       // F# minor
    [164.81, 246.94, 369.99, 493.88], // E, held open: it wants to resolve
  ]
  if (kind < 4) {
    K.whoosh(0.01, 0.7, 180, 1500 + kind * 150, 0.045, 0, 0, 0.35, false, 0.3)
    K.thock(0.06, RINGS[kind][1], 0.075, 0)   // the catch letting go
    bloom(0.08, RINGS[kind], 0.06, 0.05, 1.7)
  } else if (kind === 4) {
    K.whoosh(0.01, 1.5, 160, 3000, 0.08, 0, 0, 0.3, false, 0.4)
    K.thock(0.05, 220, 0.11, 0); K.thock(0.21, 329.63, 0.13, 0)   // unlatched: two soft steps up
    K.impact(0.34, 140, 110, 0.1, 1.6, true)
    bloom(0.34, [110, 220, 277.18, 329.63, 440, 554.37], 0.075, 0.07, 2.2)
  } else {
    K.whoosh(0.01, 1.4, 130, 900, 0.06, 0, 0, 0.65, false, 0.35)
    bloom(0.05, [110, 164.81, 220], 0.045, 0.12, 1.3)
  }
  const data = (await ctx.startRendering()).getChannelData(0)
  const wav = new DataView(new ArrayBuffer(44 + data.length * 2))
  const text = (at, s) => { for (let i = 0; i < s.length; i++) wav.setUint8(at + i, s.charCodeAt(i)) }
  text(0, 'RIFF'); wav.setUint32(4, 36 + data.length * 2, true); text(8, 'WAVEfmt ')
  wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, rate, true)
  wav.setUint32(28, rate * 2, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); text(36, 'data'); wav.setUint32(40, data.length * 2, true)
  const tail = Math.round(rate * 0.4)   // ends at zero, never with a click
  for (let i = 0; i < data.length; i++) wav.setInt16(44 + i * 2, Math.max(-1, Math.min(1, data[i] * Math.min(1, (data.length - i) / tail))) * 32767, true)
  let bin = ''; const bytes = new Uint8Array(wav.buffer)
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin)
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 560, height: 580, show: false, webPreferences: { offscreen: false, backgroundThrottling: false } })
  await win.loadFile(path.join(__dirname, 'render-stage.html'))
  const run = (fn, ...args) => win.webContents.executeJavaScript(`(${fn})(...${JSON.stringify(args)})`)
  fs.mkdirSync(OUT, { recursive: true })
  if (!process.argv.includes('sounds')) {
    const dark = await run(renderFrames, [0, 0, 0]), lit = await run(renderFrames, [1, 1, 1])
    const light = await run(lightLayer, dark.frames, lit.frames)
    const parts = [], int = n => { const b = Buffer.alloc(4); b.writeInt32LE(n); return b }
    const bytes = url => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
    parts.push(int(dark.frames.length))
    dark.frames.forEach((f, i) => { for (const b of [bytes(f), bytes(light[i])]) parts.push(int(b.length), b) })
    fs.writeFileSync(path.join(OUT, 'stage.bin'), Buffer.concat(parts))
    // the uninstaller ships inside the app and only ever shows the closed lock: one frame is all it carries
    const last = dark.frames.length - 1
    fs.writeFileSync(path.join(OUT, 'still.bin'), Buffer.concat([int(1), ...[bytes(dark.frames[last]), bytes(light[last])].flatMap(b => [int(b.length), b])]))
    console.log(`${dark.frames.length} frames, seats at ${dark.seats.join(' ')}, ${Buffer.concat(parts).length} bytes`)
  }
  for (let k = 0; k <= 5; k++) fs.writeFileSync(path.join(OUT, ['ring0', 'ring1', 'ring2', 'ring3', 'done', 'start'][k] + '.wav'), Buffer.from(await run(renderSound, k), 'base64'))
  app.exit(0)
}).catch(e => { console.error(e.stack || e); app.exit(1) })
