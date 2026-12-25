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
  const rate = 22050, seconds = kind === 4 ? 2.6 : 1.1
  const ctx = new OfflineAudioContext(1, Math.round(rate * seconds), rate)
  const K = window.JylliSynth.studio(ctx)
  K.master.gain.value = 1.3   // short sounds need the level a held tone does not
  // the installer is the machine being built: each ring turns in and lands as machined metal (its partials are not in tune with each
  // other, so it rings without playing the lock's melody, which is kept for the app)
  const metal = (at, f, level, release) => [[1, 1], [2.76, 0.42], [5.4, 0.14]]
    .forEach(([m, k], i) => K.voice(at, f * m, level * k, 0.004, 0.02, release / (1 + i * 0.7), (i - 1) * 0.3, 0.45))
  if (kind < 4) {
    const pan = (kind % 2 ? 1 : -1) * 0.25, f = 262 - kind * 18   // each ring a little bigger than the last
    K.whoosh(0.01, 0.2, 300, 2600, 0.09, -pan, pan, 0.75, false, 0.2)
    K.click(0.14, 0.3, pan, 2100, 0.2)
    K.click(0.14, 0.34, pan * 0.5, 750, 0.15)
    K.impact(0.14, 200, 118, 0.15, 0.42, true)
    metal(0.14, f, 0.07, 0.75)
  } else {
    K.whoosh(0.01, 0.8, 200, 3200, 0.12, -0.4, 0.4, 0.45, false, 0.35)
    K.click(0.36, 0.34, 0, 2100, 0.35)
    K.impact(0.36, 180, 110, 0.17, 1.5, true)
    metal(0.36, 196, 0.075, 1.8)
    metal(0.38, 294, 0.035, 1.6)
  }
  const data = (await ctx.startRendering()).getChannelData(0)
  const wav = new DataView(new ArrayBuffer(44 + data.length * 2))
  const text = (at, s) => { for (let i = 0; i < s.length; i++) wav.setUint8(at + i, s.charCodeAt(i)) }
  text(0, 'RIFF'); wav.setUint32(4, 36 + data.length * 2, true); text(8, 'WAVEfmt ')
  wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, rate, true)
  wav.setUint32(28, rate * 2, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); text(36, 'data'); wav.setUint32(40, data.length * 2, true)
  const tail = Math.round(rate * 0.08)   // ends at zero, never with a click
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
  for (let k = 0; k <= 4; k++) fs.writeFileSync(path.join(OUT, k === 4 ? 'done.wav' : `ring${k}.wav`), Buffer.from(await run(renderSound, k), 'base64'))
  app.exit(0)
}).catch(e => { console.error(e.stack || e); app.exit(1) })
