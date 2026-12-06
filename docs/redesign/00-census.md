# Census of the visual layers (2026-12-06)

Taken by `node tools/redesign/census.js`. The same script is re-run in Phase 6; the legacy rows must reach zero.

## CSS

44 files, 11399 lines, 43 linked from index.html. Legacy loads after the 2.0 base: **yes** (style.css and pro.css win the cascade over ui.css).

| Layer | Files | Lines |
|---|---|---|
| feature file | 35 | 5081 |
| 2.0 base (tokens + components) | 3 | 1149 |
| glass (4.0) + Liquid Glass | 2 | 300 |
| legacy (pre-2.0) | 3 | 4669 |
| tab kit | 1 | 200 |

Largest: css/style.css 3708, css/ui.css 842, css/inline-extract.css 745, css/debloat.css 315, css/home.css 293, css/tokens.css 291, css/network.css 263, css/scheduler.css 241.

## Tokens, colours, inline styles, icons

- Custom properties in tokens.css: 184.
- Hex colours in CSS declarations outside tokens.css: **125** (css/style.css 74, css/glass.css 13, css/pro.css 8, css/home.css 4, css/games.css 3, css/premium.css 3).
- Six-digit hex in JS/HTML outside lang files: **158** (index.html 89, fivem-hud.html 16, js/theme-sync.js 15, fps-hud-settings.html 9, arma-settings.html 7, js/sharecard.js 6).
- `style="` attributes in JS/HTML: **186** (index.html 61, arma-settings.html 14, js/chronoline.js 7, js/latency/views.js 6, fivem-hud.html 5, js/apps/page.js 5).
- Font Awesome class references: **929**, 165 distinct icon names.
- Theme presets in index.html THEMES: 9.

## Legacy still alive

- tweak-card refs in css: 70
- jx-N rules (inline-extract): 743
- makeCard( calls: 0
- showPage( callers (files): 29
- div/span onclick= attributes: 9
- jk root class users (js): 26

## 3D rig

Files that read `THREE`: js/twin/engine.js, js/twin/host.js.

## Size of the renderer

- 204 JS files, 39269 lines, plus index.html (5201 lines); 60 language files.
