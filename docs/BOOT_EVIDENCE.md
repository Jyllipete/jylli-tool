# Boot screen ("Machined light core"): what was checked

2026-12-24, DESKTOP-2QHVPTT (Ryzen 7 9700X, RTX 5070, 32 GB, Windows 11), branch `redesign`. Real app runs used a throwaway data folder, a stand-in sign-in and blocked outgoing HTTPS from the main process.

## Measured
| | Before | After |
|---|---|---|
| Full hardware read | 10.6 s | 1.5 to 2.1 s (the probe) |
| First scan, window shown to app | about 3.5 s + fade, plain list | 6.8 s, staged |
| Normal start, window shown to app | about 3.5 s + fade | 2.8 to 2.9 s |
| RAM on this PC | 31 GB | 32 GB |

- Frames: median 5.0 ms (200 Hz screen), 95th percentile 5.1 ms. One 160 to 250 ms stall about 0.2 s after the screen appears, where the app's own start-up script and the 3D setup run together.
- Sound (rendered offline with `score.js` on the logged timeline): first scan peak -9.8 dBFS, normal start -17.9 dBFS; under 100 Hz 0.1 % of the energy; above 2 kHz 0.1 %; largest sample step 0.031; ends in silence. **Not judged by ear yet.**
- Welcome film: stills and sound buffer unchanged by moving the shared code out (audio difference 7e-5, the same as between two runs of the old code).

## Run in the real app
First scan, normal start, Skip, mute (saved and remembered), hand-off to the Premium film, a probe killed after 250 ms (screen finishes, fallbacks give RAM 32 and the graphics card), reduced motion.

## Preview only
Something changed, slow read, failed reads, hybrid laptop, 128 threads with eight sticks, no WebGL, game running; 1060x660, 1280x820, 1920x1080; English and Finnish; light scheme.

## Not checked
- AMD graphics card, weak or integrated graphics, a real laptop.
- A start with a game running, on a real game.
- Right after a Windows restart the app still waits for the restart check (about 1.4 s here) before opening, Skip included.
