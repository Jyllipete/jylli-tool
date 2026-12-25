# First launch: evidence

Checked 2026-12-25. Plan: one unbroken shot (see [[Decisions]]).

## Checked

- `npm run check` passes; `npm test` 1992 of 1992.
- Browser preview (synthetic PC): whole flow in EN at 1280x820 and FI at 1060x660, arrow keys, Escape, Finish later and resume from Home. Flat version with a game running.
- Real app in a Windows 11 VM (software graphics, muted, stand-in sign-in): threshold, sign-in, boot, every scene, Home; Home was not seen early. Finish later, resume, "Make my PC faster", then the Premium film.
- Installer in the VM: new install, repair and uninstall with the new screens. The payload inside was the released 1.6.6, so the app it opened shows the old first launch. Installer `--selftest` 478 passed; `--shot` in every mode.
- Installer in the VM: update from a real 1.6.5 to 1.6.6 and a downgrade both finished, the app opened and the user data stayed.
- Sound, rendered offline: setup peak 0.17, installer sounds peak 0.4 or less, no clipping. Each part has its own sound: one smooth unlock in the installer, each sound crossfading into the next (dry clicks, then metal seats, were rejected), the lock and boot sounds unchanged, a moving pad with mallets in setup, one resolving hit at the seal.

## Fixed on the way

Sign-in opening over the language picker; a Finish later reminder that was never drawn; Home flashing between boot and setup; setup creating a restore point and running SFC on its own; lower-case "intel" in a finding; the Premium film playing over Home after Finish later.

## Not checked

- Smoothness live on real hardware (only seen as a recording); the reworked sounds by ear.
- A start of an already set-up app compared frame by frame.
- A downgrade from a really newer build (none exists: the installed version number was set to 1.7.0).
- AMD or weak graphics, a laptop, a new customer's Discord sign-in.
- The sound fix for the flat version and the film hold were not re-run in the real app.
- Instrument with unread hardware drawn dim: not re-seen after the change.
