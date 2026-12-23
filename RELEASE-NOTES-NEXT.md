# Jylli Tool: release notes (since 1.6.3)

Version number to be decided. Covers everything after the 1.6.3 release (29 Nov 2026).

## A new look

Jylli Tool has been redesigned from the ground up for a calmer, cleaner, more Windows-native feel.

- **8 themes, each in dark and light.** The in-app logo now follows your theme's accent colour.
- **Native Windows window.** Real caption buttons and Mica backdrop. Pulse gets them too, and still asks before closing.
- **Fluent icons everywhere.** Sharper and consistent across every page.
- **System fonts.** Segoe UI Variable and Cascadia Mono replace the bundled fonts.
- **Flatter, lighter interface.** The 3D scene, glass layer and visual modes are gone. Buttons no longer lift or shimmer.
- **Tidier navigation.** Fixes sits next to Diagnostics. Replay and Latency sit next to Pulse. The Advanced gate is removed, so everything is available straight away.
- **Real switches.** CPU & Memory, GPU and Power settings now use proper toggle switches.
- **Faster and smaller.** Old styles, fonts, icon packs and unused code were removed, including the old Smart Profile Wizard.

## Tabs rebuilt to show what really happened

- **Processes, History, Fixes and Replay** were rebuilt to report actual events rather than guesses.

## BIOS tab, rebuilt (do one real restart into the BIOS before release, see docs/BIOS_EVIDENCE.md)

- **Works on every PC.** A board map of your processor, memory and slots, BIOS version and start time, and what your BIOS is set to. Free.
- **BIOS visit** (Premium): pick the changes, take the list with you on your phone, restart into the BIOS, then see what actually took effect.
- **Reset warning** (Premium): told when a BIOS update or reset turned your settings off.
- **New memory check** (Premium) that uses every processor thread.

## GPU tab, rebuilt (hold back until checked on a real PC, see docs/GPU_EVIDENCE.md)

- **What holds your card back.** A checklist, a live chart of the last minute and what set the frame rate in your recorded games.
- **NVIDIA driver settings** for all games (shader cache, power mode, texture filtering), with undo. **Per game** (Premium): power mode and frame cap.
- **Speed check** with an honest before and after: a difference only counts when it is bigger than the noise.
- **Power finder** (Premium, desktop NVIDIA): the lowest power limit that costs no measurable speed.
- Fixed: history always said "Monitor 1"; a PC with two graphics chips could mix their readings; hardware scheduling is now one Default / On / Off row.

## Measuring (hold back until checked on a real PC, see docs/TUNER_EVIDENCE.md)

- **Input delay.** Replay shows the PC's delay, without mouse and monitor.
- **Warning when a game got slower** after a driver, Windows, game or settings change.
- **Live tuning (Premium)** also works in FPS-capped games and can test Windows Search and, if you allow it, the GPU power limit.

## Support

- **Fix checks and support bundle.** Collect diagnostics for a Discord support ticket in one step.
- **Safer sign-in.** Sign-in now finishes on the computer that started it, so a sign-in link sent to someone else does nothing.

## Fixes

- Fixed the boot screen styling that broke after an edit.
- Fixed the Scheduler losing its colours.
- Fixed Pulse score labels being clipped.
- Fixed Pulse close behaviour and Session Coach issues.
- Fixed icon sizing and spacing on several pages, including the Fixes search icon.
- Fixed the status bar icon size.

## Under the hood (not user-visible)

- The design is checked automatically on every build (`npm run check`), and all 34 pages pass.
- Added a CSS syntax check and a test covering every switch type.
- Added a link preview image generator for the website.

---

# 1.6.3 (29 Nov 2026), for reference

- **Scheduler is now "Rhythm":** routines, a week view and run receipts.
- **Latency is now "Cadence":** per-driver stalls, recordings and comparisons.
- **Settings:** search works in English and Finnish.
- **Premium:** wording is now consistent. ARIA and the FPS overlay stop when Premium ends.
- **New logo and Windows icon.**
- **Fixed:** Discord showing as "unlinked", and Windows reverting tweaks.
- **Rebuilt installer.**
