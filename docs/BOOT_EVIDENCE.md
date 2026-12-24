# Boot screen ("Machined light core"): what was checked

2026-12-24, DESKTOP-2QHVPTT (Ryzen 7 9700X, RTX 5070, 32 GB, Windows 11), branch `redesign`. Real app runs used a throwaway data folder, a stand-in sign-in and blocked outgoing HTTPS from the main process.

## Measured
| | Before | After |
|---|---|---|
| Full hardware read | 10.6 s | 1.5 to 2.1 s (the probe) |
| First scan, window shown to app | about 3.5 s + fade, plain list | 6.8 s, staged |
| Normal start, window shown to app | about 3.5 s + fade | 2.8 to 2.9 s |
| RAM on this PC | 31 GB | 32 GB |

- Frames: median 5.0 ms (200 Hz screen), 95th percentile 5.1 ms. One stall as the 3D and the audio device open: 165 to 250 ms at first, 80 to 175 ms over later runs after splitting the two into separate frames and dropping the per-shader status reads. The rest is the cost of opening both devices, while the screen is near still.
- Sound (rendered offline with `score.js` on the logged timeline): first scan peak -9.8 dBFS, normal start -17.9 dBFS; under 100 Hz 0.1 % of the energy; above 2 kHz 0.1 %; largest sample step 0.031; ends in silence. **Not judged by ear yet.**
- Welcome film: stills and sound buffer unchanged by moving the shared code out (audio difference 7e-5, the same as between two runs of the old code).

## Run in the real app
First scan, normal start, Skip, mute (saved and remembered), hand-off to the Premium film, a probe killed after 250 ms (screen finishes, fallbacks give RAM 32 and the graphics card), reduced motion.

## Follow-up runs (same day, windows off screen, muted)
| Case | Result in the real app |
|---|---|
| Remembered PC had 16 GB | "RAM 16 → 32 GB" shown |
| Every PowerShell call fails | finishes in 7 s; graphics, storage and board "unavailable"; RAM reads 31 |
| `--disable-gpu` | flat list, finishes normally |
| Software graphics (WARP) | 3D runs, median frame 15 ms, 95th percentile 25 ms |
| A process named `cs2.exe` running (a copy of ping, not the game) | no 3D, no sound |
| Restart-needed changes after a new boot | the one Windows kept is verified, the one it did not is reset |
| Animations off (emulated `prefers-reduced-motion`, what Windows "Best performance" sends) | still pictures of each step, first scan and normal start; the opening ring shown as one still picture |
| Real "Best performance" setting (VirtualBox VM, Windows 11 Home, software 3D) | still pictures, nothing broken |
| First scan in the same VM, no real graphics | flat list, finishes; the graphics row and dashboard name the adapter Windows has ("VirtualBox Graphics Adapter (WDDM)", before the fix the placeholder "Detecting…"); RAM arrives several seconds late |
| Skip on a fresh profile | opens at once; the restart check no longer holds the first page |

## Preview only
Slow read, hybrid laptop, 128 threads with eight sticks; 1060x660, 1280x820, 1920x1080; English and Finnish; light scheme.

## Not checked
- AMD graphics card and integrated graphics: this PC's integrated AMD GPU has no driver (Windows shows "Microsoft Basic Display Adapter" with an error).
- A real laptop, and a real game running.
- With every PowerShell call failing the graphics card is now empty, not the old placeholder.

## Final checks, 2026-12-24

- Welcome film compared again with the original after the last shared-code change: stills differ by at most 1 of 255, sound by less than 0.0001.
- Test installer built from the final code (into a separate folder, not `dist`), installed silently in a clean VM, started: Windows asks for admin, then the Discord sign-in screen opens (network unplugged).
- The scan run elevated in the VM (source build, stand-in sign-in): finishes on the flat list, admin true.
- Not done: AMD card, weak or integrated graphics, laptop, a real game.
- Preview sweep on this PC: 9 states at 3 sizes in EN and FI, 8 themes and light, no script errors. Found and fixed: the slow-read line ran under the footer at 1060x660. The preview applies `--theme` after the scan has started, so themes were checked in the real app (Fern gives a green accent).
- Real app on this PC on the final code: first, normal, Skip, mute and remembered mute, probe killed, no GPU. Found and fixed: a killed probe announced "Storage changed" to "SSD/HDD".
