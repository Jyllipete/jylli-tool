# Auto-Optimize: what the rules rest on

Back to [[Home]]. Audit: [[AUTO_OPTI_AUDIT]].

## Labels
- **Measured on this PC**: the finding comes from a reading of this PC that shows the problem.
- **Known to help**: a documented setting whose effect is not measured here.
- **Tidy-up**: no performance claim.

## Proof test (`lib/auto-opti/bench.js`)
Three repeats of graphics work, one-core work and frame delivery. A change within this PC's own run-to-run spread (with a floor of 2 %, or 1 point for late frames) is reported as no measurable change. It is synthetic and is never called game FPS. Game FPS comes only from recorded sessions (`lib/games/stats.js`).

## Live tuner (`lib/auto-opti/tuner.js`)
- Random on/off pairs of 20 s blocks, first 4 s ignored.
- Keep: average FPS +1 % or slowest-1 % frame time 2 % better, the other not worse, or 3 % less delay with frame rate about unchanged; always with an exact sign-flip test at 8 or 12 pairs (0.5 % per look). Delay, capped games and the newer levers: [[TUNER_EVIDENCE]].
- Simulated: with no effect it keeps a lever in at most 1 % of 1500 runs; a 3 % gain is found in at least 85 % of 300 runs at 1.2 % average and 5 % low-frame noise (`test/auto-opti-tuner.test.js`). Real games may be noisier.
- Blocks are thrown away for few frames, a frame rate far from the usual one (menus, loading), heat, or a frame cap without a delay reading.

## Games the tuner may touch directly
Priority and core pinning are used only for `PROCESS_SAFE`: Cyberpunk 2077, which has no online play (general knowledge, not checked against an anti-cheat list). Every other game, FiveM and Minecraft included, gets only the levers that change the PC around it, never the game process. No official source was found for Minecraft having no anti-cheat, and third-party clients bring their own.

No code is injected into any game.

## Game settings fitting (`lib/gameconfig/fit.js`)
Lowers only, and only when the game does not reach the screen's refresh rate (measured when sessions exist, otherwise estimated from GPU memory and resolution). The "measured" label on a game says which.

