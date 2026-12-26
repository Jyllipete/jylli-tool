# Liquid Glass: what was checked and what was not (2026-12-26)

## Checked
- `npm run check` (theme lab: 1418 contrast checks, 0 failing; text is measured over the darkest and brightest backdrop allowed) and `npm test`, including `test/glass.test.js`.
- Browser preview with the mock API: Home, Windows, Games, Cleanup, Settings in dark; Home and Windows in light; rail, dock and capsule at 1024x768 and 1280x820.
- `npm run dist` builds the installer.

- The real app, run hidden and muted next to a running FiveM (dev build, not elevated, throw-away profile, sign-in stubbed for the run): the theme applies at start-up from the saved setting, Home, Windows, GPU, Games, Processes and Settings show it, the wallpaper backdrop loads, calm state is on while the game runs, and switching to Jylli removes the dock and backdrop and switching back restores them.

## Not checked
- Frame rate and idle CPU in Electron (a game was running on the PC).
- In the real app: Undo, palette and dialogs, the installed (elevated) build, and the moving parts as seen on screen.
- Every other page, Finnish, 1060x660, 1920x1080, keyboard and reduced motion.

## Differences from the plan
- Dock and capsule have no live blur or SVG refraction: they sit over the static scene.
- The rail opens a per-section page list, not one full tree; "Keep open" is hidden.
- Scenes are CSS gradients, not generated image files.
- Home tiles and dock icons are neutral glass instead of vivid colours (owner's call).
- The orange dot by "Home" in the sidebar was not looked into.
