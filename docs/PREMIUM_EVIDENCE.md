# Premium signatures: evidence

Built 2026-12-26 on DESKTOP-2QHVPTT, branch `redesign`.

## Checked
- `npm test` (2068 pass) and `npm run check`.
- `test/premium-catalog.test.js`: every Premium gate in `main.js` and `lib/` belongs to a feature, every feature has a unique mark, EN and FI text, an existing destination and a tag in the interface.
- Preview, free and Premium: all 35 "open" targets walked with no script errors and a visible tag, EN and FI, Simple and Advanced, 1060x660, 1280x820 and 1920x1080.
- All 9 themes, dark and light: mark against its plate at least 3.1:1. Every tag has a screen-reader name.
- Real app (Electron, stand-in sign-in, empty data folder, muted): free, Premium arrives, film, Premium page, use a feature, restart, Premium removed. No real account was touched.

## Found and fixed on the way
- A plan change rebuilt the open page without running its clean-up.
- Premium arriving while the Premium page was open drew the marks behind the film and cleared the sidebar dot unseen.
- Premium repairs with nothing to repair (runtimes, driver reset) were invisible; they are now listed with that answer.

## Not checked
- A real store purchase.
- The unlock animation by eye at full speed, and a weak GPU.
- Themes were judged by contrast numbers and a few screenshots, not one screenshot per page per theme.
- Keyboard order was not walked through by hand.
