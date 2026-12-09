# Jylli Tool UI/UX rebuild: report (2026-12-09)

Branch `redesign`, cut from `949f8e9`. 34 commits. `npm test` 1663 pass / 0 fail, `npm run check` clean at the last commit.
`git diff 949f8e9..redesign --shortstat`: 394 files, +12.1k / -43.8k lines.

## What is done

- **One design language, 8 themes, dark and light.** Tokens are generated (`tools/redesign/theme-lab.js` -> `css/theme.css`, `js/theme-data.js`) and every text/surface pair is measured for contrast and status-hue distance (`docs/redesign/theme-report.md`; `npm run check` fails if a pair drops). Themes: jylli, fern, mauve, ultramarine, fog, apricot, moss, dusk. Old ids (violet, neon, liquid, forest, rose, midnight, slate, amber) migrate through aliases.
- **New component layer** `js/ui/jy.js` + `css/jy-*.css`, system fonts (Segoe UI Variable, Cascadia Mono), Fluent System Icons (sprite; dev dependency, never ships).
- **Shell:** native caption buttons with Snap Layouts, Mica on Windows 11 22H2+ and a solid tinted fallback elsewhere, themed navigation (4 sections plus Settings), search bar, status bar with "Last change · Undo", restore-point age and a "Game running" state, toasts, command palette and dialogs on the same tokens.
- **Home** rebuilt without the 3D rig (identity strip, three-pillar score, flat hero). All page stage heroes flattened.
- **Removed:** the 3D rig (three.js bundle 771 KB, twin, world, callouts, boot stage), glass and Liquid Glass layers, the four visual modes and the 3D setting, Geist fonts, Font Awesome (only the Discord and Windows brand glyphs stay, `css/jy-brands.css`), and ~1,500 unreferenced rules from the legacy stylesheets (style.css 213 -> 126 KB, inline-extract.css 73 -> 17 KB). Every old `fa-*` class still works because `css/fluent-bridge.css` (generated, verified in `npm run check`) draws its Fluent icon.
- **Secondary windows** (Pulse, three HUDs, FPS and Arma settings) use the same tokens, caption buttons and Fluent bridge. Installer takes its accent from the 8 themes (`gen-data.js`).
- **Safety friction unchanged or stricter.** Hold-to-apply is now always on (before it depended on scheme, mode and the 3D setting); `test/hold-friction.test.js` pins it for every apply button. Item-count confirms, typed CONFIRM/VAHVISTA, BIOS locks, restore-point steps, Premium gates and "Example" labels untouched.

## Engine diff against the fork point (all explained)

`git diff 949f8e9..redesign -- lib main.js preload.js` is 4 files, 38 insertions:
- `lib/settings/schema.js`: theme list is the 8 new ids with an alias map for the old ones; `accentColor`, `uiMode` and `visuals3d` entries removed. `lib/settings/model.js`: enum values may carry `aliases`, so old saved values read as their successor. (Approved exception, tests in `test/settings-engine.test.js` cover every old value.)
- `main.js`: windows use `titleBarStyle: 'hidden'` + `titleBarOverlay`, Mica where supported, caption symbols follow scheme changes (`chromeOpts`, `chromeTrack`, `chromeRefresh`); Pulse's native close asks first while a boost runs (approved IPC `pulse2-close-request`, one line in `preload.js`).
- No IPC channel or payload removed or changed. Catalogs, PowerShell scripts, journal and state files untouched.

## Page migration (second pass, same day)

33 of 34 guarded pages are guard-clean and fail-hard in `npm run check` (no hex colours, no fixed inline styles, no legacy classes, no Font Awesome names in their files). What changed to get there:
- `tools/redesign/fa-to-svg.js` turned ~600 `<i class="fa ...">` in JS into `JylliIcons.svg(name)`; `JylliIcons.swap` handles run-time icon swaps; `name spin` spins one. The shell's static markup and toasts use the same sprite.
- Static colours and fixed inline styles moved into the page stylesheets and tokens; computed values (`style="left:${x}%"`) stay, the guard allows them. HUD colour swatches are literal user data and are exempt.
- The Smart Profile Wizard (never reachable: nothing called `spwOpen`) and its 169 EN/FI language lines are deleted.
- Guard bug fixed: a trailing `**` glob matched only directories, so the page guards had been looking at almost no files.

## Not done (honest list)

- **The shell (`index.html`) was the last page to flip; its two legacy stylesheets are now split into jy-core, jy-forms and jy-dialogs**: `css/style.css` (131 KB) and `css/pro.css` (18 KB). Everything else in it is clean: the numbered `jx-N` classes became self-describing utilities (`css/jy-shell-utils.css`) and `inline-extract.css` is deleted; the dead tweak-card builder, section card code and wizard are gone. style.css/pro.css still carry the base rules (buttons, modals, forms, cards) that the pages use, so removing them means rebuilding those on the `jy-` components first.
- Some feature pages still use their own class prefixes (nt-, cm-, pw-...) instead of the `jy-` components; they are token-clean but not rebuilt on the shared components.
- Navigation merges proposed in the spec (Changes & undo, Replay/Latency into Pulse sessions, Fixes next to Diagnostics) and the 24 tours -> 1-2 hints are not implemented.
- Real-app look (Mica, live Undo, "Game running") not checked in the packaged app; banner template and installer neutrals still use the jylli palette.
- `tools/og-image/` is untracked and not mine; it is not committed.

## Where to look

`docs/redesign/PROGRESS.md` (step log), `01-design-spec.md`, `01-mapping.md`, `theme-report.md`, `before/` and `preview/` (curated shots). Full shot sets are local in gitignored `docs/redesign/shots/`.
