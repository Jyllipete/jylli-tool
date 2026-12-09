# Redesign progress

Brief: the owner's "full UI/UX rebuild" brief (pasted in chat, 2026-12-06). Source of truth together with `CLAUDE.md`.
If context resets: read the brief, `CLAUDE.md`, then this file, and continue.

- Branch: `redesign`, cut from `949f8e9` (local `main` is 48 commits stale, so the engine diff is measured from `949f8e9`, see [[OPEN_QUESTIONS]]).
- Phase now: **Phase 2 done (2026-12-09, last commit 0daf907). Next: Phase 3, the shell (nav, title bar, status bar, palette, toasts, dialogs, sheets) on the jy- layer.**

## Decisions (owner)
- Screenshots: full sets local (`docs/redesign/shots/`, gitignored), curated WebP set committed (`before/`, `preview/`).
- Checkpoint answers (2026-12-08): keep both Fog and Dusk (tune apart, no merge); only Pulse keeps its codename; Latency, Processes and Firmware shown to everyone (no Advanced gate) while the structure stays clean; share card kept flat (delegated to me); installer previews approved. Recorded in the spec. Phase 2 approved 2026-12-08.
- Icon set: Fluent System Icons. The preview uses 51 icons copied into `tools/redesign/icons/` (MIT); the package becomes a devDependency in Phase 2, not before.

## Done
- Step 0: branch, docs folder, vault note.
- Harness: `--state k=v`, `--variants`, `--file`, `--query`, `--coverage`, `--pages page:tab`, gate scenes (`tools/ui-preview/preview-main.js`). The settings fixture no longer raises the startup drift dialog unless `--state st=drift` (it covered every shot).
- Perf baseline: `docs/perf/redesign-before.json`.
- "Before" matrix: `node tools/redesign/shoot-matrix.js --jobs 3`, 137 runs, 3,242 PNGs in `shots/before/`. 12 scene runs (scene-windows, scene-network, scene-cpumem, all 4 lang/scheme) stopped at a late step (`timeout: .wn-receipt` etc.); their earlier steps are shot and the tabs themselves are covered by the `tabs` job. A `--force` re-run hit the same wall; left as is.
- Census [[00-census]], inventory [[00-inventory]] (761 rows), diagnosis [[00-diagnosis]] (25 ranked problems).
- Theme lab: `themes.json`, [[theme-report]] (1216 checks, 0 failing). Report bug fixed: the "UI parts" column had included chart-distance checks.
- Spec [[01-design-spec]] and generated mapping [[01-mapping]] (`node tools/redesign/map-check.js`, 761/761 rows mapped: rebuild 596, merge 153, cut 12; no demotions after the owner kept advanced pages visible).
- Preview: `design-5-preview.html` (built by `node tools/redesign/build-preview.js` from `tools/redesign/preview-template.html`), 7 screens, 8 themes x 2 schemes x FI/EN. Shot by `node tools/redesign/shoot-preview.js` (80 shots, 0 failed, reviewed; fixes: nav class collision, missing `.grow`/`.sp` rules, units and labels). Curated WebP in `preview/`.

- Installer before shots: 46 states via `build.ps1 -Preview` + `--shot` in `shots/before/installer/` (local only: they show the user folder path).

## Not done (Phase 1 scope)
- CSS coverage run (`--coverage`) not run; the diagnosis rests on the census instead.

## Phase 2
- [x] Theme layer (857d1e5): `theme-lab.js` emits `css/theme.css` (--j-* tokens, 8 themes x dark/light, plus a --c-accent* bridge for unmigrated pages) and `js/theme-data.js`; `--verify` runs in `npm run check`. Settings migration in `lib/settings/schema.js` + `model.js` (approved exception): old ids read and save as successors; `accentColor` removed. Liquid Glass removed. Fog/Dusk tuned apart (1222 checks, 0 failing).
- [x] Home with and without the 3D rig (harness `--metrics`, visible window, 30 s): rig on 12.2 % CPU avg / 55.5 % peak, 919 MB; rig off 1.5 % / 2.3 %, 714 MB. Recorded in the spec 3.1.
- [x] Icons (7ef3b2e): `@fluentui/svg-icons` 1.1.347 devDependency; `tools/redesign/icon-map.js` maps all 230 Font Awesome names used by pages and engine catalogs to Fluent; `build-icons.js` emits `js/icons.js` (sprite + `JylliIcons.svg()`), `--verify` in check. Catalogs under lib/ keep FA names; the map resolves them at runtime.
- [x] Component layer (7ef3b2e): `js/ui/jy.js` + `css/jy-{tokens,base,controls,feedback}.css`, prefix `jy-`, colours only from `--j-*`. Gallery `tools/ui-preview/gallery-5.html` (all states; `--file tools/ui-preview/gallery-5.html --query "theme=fern&scheme=light&lang=en"`), reviewed in Jylli dark FI, Apricot light EN, Dusk dark FI. Typed confirm and hold refuse to render without the caller's word / a duration >= 650 ms.
- [x] Guardrails (2628e61): `tools/check-design.js` + `tools/design-guard.json` + `tools/design-baseline.json`. Rules: hex outside token files, inline style=, legacy CSS files, legacy classes, Font Awesome, unknown --j-/--jy- tokens. New layer always fails; other files warn but may not exceed the baseline; a page flips to fail with `"migrated": true`. AA + hue distance: `theme-lab.js --verify`. Start: hex 194, inlineStyle 186, legacyCss 11, legacyClass 1070, fontAwesome 940.
- [x] Window chrome: native caption buttons (titleBarOverlay, Snap Layouts) on main, Arma settings and FPS HUD settings; Mica on Windows 11 22H2+ (build >= 22621), solid `windowBg()` otherwise. Probe `tools/redesign/chrome-probe/probe.js` proved on this PC (Electron 45.0.0, build 26200): transparent overlay colour works, Mica shows, `navigator.windowControlsOverlay` reports the area. Read-only look at the real app (fresh profile, no clicks) found the sign-in bar's EN/FI switch under the buttons; fixed (`css/jy-chrome.css`). Pulse joined on 2026-12-09 after the owner approved its close IPC. HUD overlays (FiveM, FPS, Pulse HUD) are transparent click-through windows with no caption bar by design.

### main.js lines changed (engine diff from 949f8e9, every line)
All in the window layer; no IPC channel, payload, catalog, script or state file changes.
1. `createWindow`: `frame: false, transparent: false, backgroundColor: windowBg()` -> `...chromeOpts(40)`. Native caption buttons over the 40 px title bar; background stays `windowBg()` without Mica.
2. `createWindow`: `chromeTrack(win)`. Registers the window for live colour refresh; removed on `closed`.
3. Arma settings window: same replacement with `chromeOpts(44)` (its bar is 44 px) and `chromeTrack(armaSettingsWindow)`.
4. FPS HUD settings window: `frame: false` -> `...chromeOpts(40)` and `chromeTrack(_fpsHudSettingsWindow)`. It had no backgroundColor; it now gets `windowBg()` (or Mica), which removes a white flash.
5. New block after `windowBg`: `chromeMica` (Windows 11 22H2+ check from `os.release()`), `chromeColors` (transparent overlay, symbol colour per scheme), `chromeOpts`, `chromeTrack`, `chromeRefresh` (setTitleBarOverlay + setBackgroundColor on every tracked window), `nativeTheme.on('updated', chromeRefresh)` (follows a Windows dark/light switch when the scheme is "system").
6. `saveSettings`: `try { chromeRefresh() } catch {}` after a successful write, so a scheme change in Settings recolours the caption symbols at once. Wrapped in try because a save can run before the chrome block is initialised at start-up, and a chrome error must never turn a good save into a reported failure.
7. Pulse window: `frame: false, transparent: false, backgroundColor: windowBg()` -> `...chromeOpts(40)` and `chromeTrack(win)`.
8. Pulse window: `win.on('close', ...)` holds a close back and sends **`pulse2-close-request`** (new IPC, main -> Pulse window, no payload, approved by the owner 2026-12-09). The window answers with its existing question (keep the boost running / stop it / cancel) and closes through the existing `pulse2-close-cockpit`. The close goes through at once when the page already confirmed (`__puCloseOk`), when the app is quitting (`puQuitting`, set on `before-quit`, so quit and update-restart never wait), or when the page has crashed.
9. `pulse2-close-cockpit`: sets `pulseWindow.__puCloseOk = true` before `close()`, so the confirmed close is not asked again.
preload.js: one line, `onPulse2CloseRequest: (cb) => on('pulse2-close-request', cb)`, using the existing listener helper. js/pulse/cockpit.js: the close question moved into `askClose`, used by both the page button and the native one.
Behaviour kept: the native minimise/maximise/close buttons call the same `win.minimize()`, `maximize()`/`restore()` and `close()` as the custom buttons (`window-minimize`, `window-maximize`, `window-close`, `close-arma-settings`, `close-fps-hud-settings`), so hide-to-tray and close handling are unchanged. Tested in `test/window-chrome.test.js`.

## Open issues
- ~~Pulse caption buttons~~ Resolved 2026-12-09: the owner approved the new IPC `pulse2-close-request`; Pulse now has native buttons too (see the main.js list, items 7-9).
See [[OPEN_QUESTIONS]] and the spec's open questions.

## Phase 3: Shell (in progress, 2026-12-09)
Done:
- c40f29c: generated theme.css maps the legacy neutrals/status tokens onto `--j-*` (unmigrated pages follow the theme); 3D stage no longer renders (`RIG_RENDERS = false` in js/world.js). Hold-to-apply kept its exact old condition, pinned by test/hold-friction.test.js.
- Advanced mode no longer hides Latency, Processes and Firmware (owner decision). The setting still exists; its Settings row text ("Unlock...") is rewritten when the Settings page is rebuilt in Phase 4.
- `css/jy-shell.css` (guarded, fail-hard): transparent frame for Mica, themed nav/title bar/status bar. `js/shell-status.js`: status bar shows "Last change · Undo" (existing journalList + the existing journalUndo path with its conflict confirm), restore-point age (warns when stale), and replaces live CPU/RAM/GPU with "Game running" while a game runs. EN + FI keys `sb*`.
Still to do in Phase 3: palette, toasts, dialogs and sheets onto the jy layer; icons in the shell from FA to Fluent; flip `shell` to migrated in design-guard.json; shell shot matrix (all themes x schemes x EN/FI, 1060x660, 150 % zoom).

### Phase 3 update (2026-12-09, later)
- Shell icons are Fluent (nav and toggle in js/shell.js; js/icon-upgrade.js renders the remaining Font Awesome markup in the title bar, status bar, head, toasts, palette and dialogs as Fluent until Phase 6 deletes both).
- Toasts, command palette and dialog/sheet surfaces restyled on `--j-*` in css/jy-shell.css (loaded last; the older glass/pro/style rules still exist and are deleted in Phase 6). Logic of toasts, palette and `showConfirm` is untouched, so typed confirm, hold and BIOS locks behave as before.
- index.html now loads jy-tokens.css and jy-base.css. Guard: new `shell-chrome` entry (js/shell-status.js, css/jy-shell.css) is migrated; the `shell` entry stays unmigrated because index.html still carries legacy page markup (flips in Phase 6).
- Harness: `--eval <js>` runs a script before the shot; `tools/redesign/shoot-shell.sh` shoots the shell matrix (22 shots, gitignored). Reviewed: Fog light, Apricot dark, Mauve dark, Fern light, FI at 1060x660, 150 % zoom. Known leftovers: the Home page's dark 3D-stage panel inside light themes (Home is rebuilt in Phase 4); the restore-point age hides under 1100 px width.
- Not done: real-app Mica look (read-only) and a live check of the status-bar Undo and "Game running".
Phase 3 closed apart from those two checks; Phase 4 (pages) is next.

## Phase 4/6 progress (2026-12-09, no-stop run)
Done, all committed, tests and checks green at each commit:
- e0ae1af Home without the rig (identity strip + flat hero); `css/fluent-bridge.css` (generated, verified in `npm run check`): every old Font Awesome name draws its Fluent icon as a CSS mask, so every page and every class toggle shows the new set.
- css/jy-pages.css: all page "stage" heroes flattened (no grid texture, glow, gradient, shadow; system radius; UI font eyebrows).
- dce287c The 3D rig, glass layer and visual modes are deleted: js/twin, js/world.js, callouts, boot-stage, chronoline UI, three bundle (-771 KB), css/glass.css, rig CSS, rig tools and tests; Visual style and 3D visuals settings removed from the schema and page. `js/friction.js`: hold-to-apply is now always on (stricter than before: it used to depend on dark scheme / not "classic" / 3D not off); test/hold-friction.test.js pins every apply button to it. js/chronoline.js remains as the pure marks module because lib/home/rewind.js (read-only) loads it by that name. js/stage.js is the staged-apply review queue (a safety feature), not the rig, and stays.
- 8b1e8a9 Geist is gone: Segoe UI Variable + Cascadia Mono everywhere (css/fonts.css and assets/fonts deleted).
- 1cc7674 + next: `tools/redesign/purge-css.js` removes rules whose class/id appears nowhere in HTML/JS: style.css 213 -> 126 KB, inline-extract.css 73 -> 17 KB, feature CSS -271 rules. Harness sweeps show the same pages before and after.
Still open: legacy page markup is not rewritten onto the jy- components page by page (pages follow the theme and the flat language through the bridge layers, but still carry legacy classes, inline styles, hex colours and Font Awesome markup: design-guard baseline ratchet counts them); style.css/pro.css/inline-extract.css still exist (smaller); Font Awesome files stay until the markup moves; installer, banner and HUD refresh (Phase 5); Phase 7 review and REPORT.md.
- Font Awesome is gone except two brand marks: `css/jy-brands.css` keeps only the Discord and Windows glyphs from the brands font (Fluent has no brand icons); solid/regular fonts and all FA stylesheets deleted (-~700 KB). Pulse and Arma windows now load css/fluent-bridge.css, so every window draws Fluent icons.

## Page migration pass (2026-12-09, no-stop run, df294c7)
33 of 34 guard pages fail-hard. Tools: `tools/redesign/page-debt.js` (remaining hits per page), `fa-to-svg.js`, `alias-icon-rules.js` (twin rules for svg icons; applied to feature CSS only, reverted for ui.css/style.css because it shrank the sidebar icons). Shell (`index.html`) still has jx-N classes, three legacy stylesheet links and a few inline styles. See REPORT.md.

## Shell pass (2026-12-09)
`tools/redesign/jx-to-utils.js` replaced the 115 used jx-N classes with named utilities in css/jy-shell-utils.css; css/inline-extract.css deleted. Dead code removed: makeCard + applyTweakCard + tcMeasure/tcToggle (no callers), `.tweak-card` rules. Static inline styles moved to css/jy-shell.css; script-shown elements keep a bare `style="display:none"` (the guard allows it, because scripts reveal them with an empty display value). Guard: shell has 2 hits left, the style.css and pro.css links.

## Legacy sheets retired (2026-12-09)
style.css and pro.css are deleted. tools/redesign/split-legacy.js split them losslessly (859 blocks in, 859 out) into css/jy-core.css (layout, shell panes, cards), jy-forms.css (buttons, toggles, inputs, badges) and jy-dialogs.css (modals, overlays, toasts, palette, debug console), loaded in the same cascade position. Their 43 hard-coded hex values became theme tokens; a before/after sweep differs by under 0.1 % on every page. All 34 guard pages are fail-hard. Still to do: the rules inside those three files keep the old class names (.btn, .toggle-*, .section-*) and bridge variables (--bg-card, --pink); renaming them onto jy- components is a later pass.

## Final pass (2026-12-09)
- Navigation: Fixes now sits next to Diagnostics (System); Replay and Latency sit next to Pulse (Gaming); Restore points and History stay adjacent. Page ids and aliases are unchanged, so deep links, the palette and banners still resolve. Section subtitles updated in EN and FI.
- Tours were NOT cut: shortening them is a content decision nobody asked for this session; left as they are.
- tools/redesign/resolve-aliases.js rewrote 3,747 uses of 56 alias variables (--pink, --c-success, --surface-1, ...) to the final --j-* token; 9 unused definitions left jy-core.css. The generated bridge in theme.css/tokens.css still defines them (generator-owned).
- tools/redesign/icon-twins.js: icon rules also style inline svg icons; the Fixes search icon sits in its box again.
- Left: old class names (.btn, .toggle-*, .section-*) still live in jy-core/forms/dialogs; packaged-app check (Mica, live Undo) needs the real build.
- Real-app check (2026-12-09, fresh profile via --user-data-dir, no clicks, nothing signed in): the packaged-style window opens to the Discord gate with the new look, drawn caption buttons and rounded frame. Past the gate (live Undo, "Game running", Mica on the main shell) needs a signed-in session, which only the owner can do; those three stay unchecked.
- Buttons: the shared `.btn` family lost its hover lift, shimmer sweep and pulsing focus ring and now follows the jy-btn spec (jy radius, fast colour transition, standard focus outline, theme tokens for hover and disabled). Class names were deliberately NOT renamed: the visible consistency was the point, a rename would only add risk.
