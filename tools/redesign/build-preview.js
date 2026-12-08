'use strict'
// Builds design-5-preview.html (repo root; excluded from builds and checks by the existing !design-*.html rule).
//   node tools/redesign/build-preview.js
// Tokens come from docs/redesign/themes.json (run theme-lab.js first), icons from tools/redesign/icons/*.svg,
// the page from tools/redesign/preview-template.html. The output is self-contained: no app CSS, no fonts to load.
const fs = require('fs')
const path = require('path')
const ROOT = path.join(__dirname, '..', '..')
const T = require(path.join(ROOT, 'docs', 'redesign', 'themes.json'))

const css = []
for (const [id, th] of Object.entries(T.themes)) {
  for (const [mode, m] of Object.entries(th.modes)) {
    const v = []
    for (const [k, val] of Object.entries(m.tokens)) v.push(`--${k}:${val}`)
    for (const [s, o] of Object.entries(m.status)) v.push(`--${s}:${o.text}`, `--${s}-soft:${o.soft}`, `--${s}-fill:${o.fill}`, `--on-${s}:${o.onFill}`)
    css.push(`[data-theme="${id}"][data-scheme="${mode}"]{color-scheme:${mode};${v.join(';')}}`)
  }
}

const dir = path.join(__dirname, 'icons')
const sprite = fs.readdirSync(dir).filter(f => f.endsWith('.svg')).map(f => {
  const svg = fs.readFileSync(path.join(dir, f), 'utf8')
  const vb = (svg.match(/viewBox="([^"]+)"/) || [, '0 0 20 20'])[1]
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
  const name = f.replace(/_20_regular\.svg$/, '').replace(/_20_filled\.svg$/, '-f').replace(/_/g, '-')
  return `<symbol id="i-${name}" viewBox="${vb}">${inner}</symbol>`
}).join('')

const themes = Object.values(T.themes).map(t => ({ id: t.id, name: t.name, kind: t.kind, ramp: t.ramp, given: t.given }))
let html = fs.readFileSync(path.join(__dirname, 'preview-template.html'), 'utf8')
html = html.replace('/*@@TOKENS@@*/', css.join('\n'))
  .replace('<!--@@SPRITE@@-->', `<svg width="0" height="0" class="sprite" aria-hidden="true">${sprite}</svg>`)
  .replace('/*@@THEMES@@*/', `const THEMES=${JSON.stringify(themes)};`)
fs.writeFileSync(path.join(ROOT, 'design-5-preview.html'), html)
console.log('design-5-preview.html', Math.round(html.length / 1024) + ' KB', sprite.split('<symbol').length - 1, 'icons')
