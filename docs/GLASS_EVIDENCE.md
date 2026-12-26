# Liquid Glass: what was checked and what was not (2026-12-26)

## Checked
- `npm run check` (theme lab: 1418 contrast checks, 0 failing; text is measured over the darkest and brightest backdrop allowed) and `npm test`, including `test/glass.test.js`.
- Browser preview with the mock API: Home, Windows, Games, Cleanup, Settings in dark; Home and Windows in light; rail, dock and capsule at 1024x768 and 1280x820.
- `npm run dist` builds the installer.

## Not checked
- Frame rate and idle CPU in Electron (a game was running on the PC).
- The real app: wallpaper backdrop, restart keeping the choice, Undo, palette, dialogs, theme switch both ways.
- Every other page, Finnish, 1060x660, 1920x1080, keyboard and reduced motion.
- The calm state while a real game runs.

## Differences from the plan
- Dock and capsule have no live blur or SVG refraction: they sit over the static scene.
- The rail opens a per-section page list, not one full tree; "Keep open" is hidden.
- Scenes are CSS gradients, not generated image files.
- Home tiles and dock icons are neutral glass instead of vivid colours (owner's call).
- The orange dot by "Home" in the sidebar was not looked into.
