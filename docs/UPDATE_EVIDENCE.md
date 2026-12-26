# Updates: what is verified

Card and title bar button (`js/update/`), state (`lib/settings/update-state.js`), main process `// ─── Auto-Updater`.

## Verified on 2026-12-26 (DESKTOP-2QHVPTT)
Real update of a throwaway build (own app id and data folder, `asInvoker`, sign-in stubbed, local generic feed), 9.0.0 to 9.0.1:
- Found, with the new version's notes and size read from `latest.yml`
- Download with progress and time left; cancel; connection cut mid-file ("connection was lost"); corrupted file ("checksum")
- Restart and update: silent install, the app reopened after 10 s, settings kept, the expected-version marker consumed
- Failed install: with the marker set and the old version running, "Still on 9.0.0"; Try again reaches ready
- Normal close with a downloaded update: installs silently, the app stays closed
- Automatic download reaches ready and only then opens the card

Preview (`?up=`): every state, EN and FI, dark and light, Liquid Glass, 1060x660 and 1280x800, Esc and focus.

## Not verified
- A real GitHub feed and differential download (the local server does not serve ranges)
- The elevated installed app with its NSIS include; the installed Jylli Tool was not touched
- Clean-up before install with Pulse or Game Shield active (by construction: one `quitAndInstall` after `will-quit` cleanup)
- Waiting during a real game (preview and unit test only)

## Limits
- Users see this card from the first update after the release that ships it.
- `latest.yml` needs the `jylliNotes` line (`tools/release/embed-notes.js`, last step of `npm run dist`). Without it the card
  links to the download page.
