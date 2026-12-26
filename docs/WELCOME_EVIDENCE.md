# Premium welcome film: what is verified

Measured 2026-12-24 on DESKTOP-2QHVPTT. Synthetic PC and account; the real backend was not run.

## Verified
Real app (main.js, preload, real hardware detection, Electron 45, RTX 5070) with its own empty data folder, a stand-in Premium sign-in and muted sound:
- Cold start straight from the boot screen; the role arriving mid-session (focus, then the real auth-recheck, film 0.3 s later); signing in again while open.
- Waits while a game runs or the window is hidden; pauses (picture and sound) when hidden or minimised.
- Lost graphics context falls back to the flat version. App killed mid-film: next start shows the still frame, the one after shows nothing and loads no film scripts.
- First launch follows the film (Finnish, Simple). Tab stays on the two buttons, Ctrl+K does nothing. Window buttons visible on the film, restored to the scheme's colour after.
- 2026-12-26: the main end button now opens the Premium page ("See what you got") and the caption counts the features; FiveM is the second button.
- The end suggestion opens FiveM in both modes. Twelve replays left at different moments: no overlay or audio context left, memory flat.
- All 8 themes (end frame), 1060x660, 1280x820, 1920x1080. Light scheme.
- Sound: -19 LUFS, peak -2.9 dBFS, no clicks or clipping. Reworked after the owner heard it "bugging": no compressor, much quieter sub drone, fade-in on start.
- Earlier, browser preview: still version, no WebGL, no name, missing CPU, long names, waits under an open dialog.
- Electron frame time (200 Hz): median 5 ms, worst 35 ms.
- npm test, npm run check.

Found by this testing and fixed: the film played over a running game (JylliTour.blocked read a main-process variable, so tours did too); the soundtrack fell silent for about a second before the thank-you and had almost nothing small speakers can play.

## Not verified
- Sound on real speakers in the app (the owner approved the reworked soundtrack from the recording, 2026-12-24).
- A real store purchase. (The owner took the Premium role off and gave it back on a real account, 2026-12-24: the film started.)
- The real tray icon (hide/show called directly), a game found by the real watcher.
- A weak or integrated GPU. The app was run without administrator rights.

The owner's headset rattled on the deep hit at the J: it now lands on 110 Hz without noise or reverb, chosen by ear from samples.
