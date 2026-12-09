'use strict'
// Window chrome probe (Phase 2, spec 8): opens a throwaway window with titleBarOverlay (+ Mica where available),
// captures it with desktopCapturer (native caption buttons included) and exits. Touches nothing on the system.
// Usage: npx electron tools/redesign/chrome-probe/probe.js <outDir> [scheme] [overlayColor]
const { app, BrowserWindow, desktopCapturer, nativeTheme } = require('electron')
const fs = require('fs'), path = require('path'), os = require('os')
const [out = 'docs/redesign/shots/chrome', scheme = 'dark', color = '#00000000'] = process.argv.slice(2).filter(a => !a.startsWith('--') && !a.endsWith('probe.js'))
const mica = Number(os.release().split('.')[2] || 0) >= 22621
app.whenReady().then(async () => {
  nativeTheme.themeSource = scheme
  const title = 'jylli-chrome-probe-' + Date.now()
  const win = new BrowserWindow({ width: 900, height: 420, show: false, title, titleBarStyle: 'hidden', titleBarOverlay: { color, symbolColor: scheme === 'light' ? '#1B1B1F' : '#F3F3F7', height: 40 }, ...(mica ? { backgroundMaterial: 'mica', backgroundColor: '#00000000' } : { backgroundColor: scheme === 'light' ? '#EFEFF5' : '#0B0A10' }) })
  const bar = scheme === 'light' ? '#E7E7ED' : '#17171D'
  const html = `<html><body style="margin:0;font:14px Segoe UI;color:${scheme === 'light' ? '#16161A' : '#EFEFF8'}"><div style="height:40px;background:${bar};-webkit-app-region:drag;display:flex;align-items:center;padding-left:12px">Title bar (page) — overlay ${color}</div><div style="padding:16px">Left 40% transparent (Mica shows through):<div style="display:flex;height:300px"><div style="width:40%"></div><div style="flex:1;background:${scheme === 'light' ? '#FDFDFF' : '#111117'}">opaque layer</div></div></div><script>document.title=${JSON.stringify(title)};document.body.dataset.wco=String(!!(navigator.windowControlsOverlay&&navigator.windowControlsOverlay.visible));document.body.append(' wco=' + document.body.dataset.wco + ' rect=' + JSON.stringify(navigator.windowControlsOverlay&&navigator.windowControlsOverlay.getTitlebarAreaRect()))</script></body></html>`
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  win.setAlwaysOnTop(true); win.showInactive(); await new Promise(r => setTimeout(r, 1800))
  const b = win.getBounds(), screenFile = path.resolve(out, `screen-${scheme}-${mica ? 'mica' : 'solid'}.png`)
  fs.mkdirSync(out, { recursive: true })
  try { require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Drawing; $b = New-Object System.Drawing.Bitmap(${b.width}, ${b.height}); $g = [System.Drawing.Graphics]::FromImage($b); $g.CopyFromScreen(${b.x}, ${b.y}, 0, 0, $b.Size); $b.Save('${screenFile.replace(/'/g, "''")}')`]) } catch (e) { console.log('screen grab failed: ' + e.message) }
  const srcs = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 900, height: 460 } })
  const s = srcs.find(x => x.name === title)
  fs.mkdirSync(out, { recursive: true })
  const file = path.join(out, `probe-${scheme}-${color.replace('#', '')}-${mica ? 'mica' : 'solid'}.png`)
  if (s) fs.writeFileSync(file, s.thumbnail.toPNG())
  const info = await win.webContents.executeJavaScript('document.body.innerText.split(" wco=")[1]')
  console.log(JSON.stringify({ electron: process.versions.electron, osRelease: os.release(), mica, captured: !!s, file, wco: info }))
  app.exit(0)
})
