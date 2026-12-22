# LuminApp: audit of its changelog (Jul to Dec 2026)

Back to [[Home]]. Decided 2026-12-22.

**Source:** Lumin's own changelog posts, versions 0.2.x to 2.0.9. Nothing was tested in their app, so "they have it" means "they say so".

**Verdict: nothing in the list is revolutionary.** It is broad, and it never shows a gain in a game. Its numbers are about the app itself (tweaks apply in 3.3 s, BIOS export in 1 s). Version 2.0.7 says Booster made games slower; 2.0.1 says network tweaks could lower download speed. The opening is proof: the live tuner, which measures a change while you play ([[TUNER_EVIDENCE]]).

| Feature | Verdict | Why |
|---|---|---|
| Game Booster, priority, core placement | Have it, better | Pulse and Competitive Mode read back and undo. Lumin had to fix Booster putting games on too few cores |
| Easy/Full mode, one-click optimize, health check, undo | Have it | Auto-Optimize, Diagnostics, History |
| Cleanup, debloat, startup, network, power plans, scheduler | Have it | Registry network tweaks are already retired ([[TWEAK_EVIDENCE]]) |
| LuminAMI (BIOS writes) | Skip, watch | "9.8x faster" is export time on one PC. No verified changed-setting write on a named board and no reboot test. Ships AMI's kernel drivers with no stated redistribution terms. A bad write can stop a PC booting |
| BIOS presets, "500+ settings each" | Reject | A count is not a benefit |
| CPU tuning, Curve Optimizer | Real gain, not now | Needs a kernel driver, per-CPU support and stability testing. Lumin has been repairing it since November |
| GPU overclock, fan curves | Skip | NVIDIA App and Afterburner do it. Jylli keeps its guarded power limit |
| NVIDIA per-game profiles, DLSS override | Good, next round | Catching up, see [[Roadmap]] |
| "3,000+ hidden driver options" | Reject | A copy of Profile Inspector; creates support tickets |
| Mouse and keyboard DPI or polling writes | Skip | Private protocol per model; a wrong write can break a device. 2.0.9 is largely detection fixes |
| Themes, Spotify, taskbar, Start menu, wallpapers, RGB | Reject | No performance value; Explorer changes break with Windows updates |
| Lumin OS | Reject hard | You own every boot, driver, activation and security problem. It shipped with Defender off in Ultra, then reversed that |
| Linux app | Reject | A second product |
| AI helper with live access to the PC | Skip | Large security surface. The support bundle covers the need |
| Referral unlocks | Business choice | Not a PC feature |
| Error reports on by default | Do not copy | Keep any reporting opt-in |

Sources: [LuminAMI](https://github.com/V-Jayy/LuminAMI), [PresentMon console README](https://github.com/GameTechDev/PresentMon/blob/main/README-ConsoleApplication.md), [NVIDIA NVAPI](https://github.com/NVIDIA/nvapi), [Lumin's safety page](https://lumintweaks.com/guides/is-lumin-tweaks-safe).
