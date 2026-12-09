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
- [x] Window chrome: native caption buttons (titleBarOverlay, Snap Layouts) on main, Arma settings and FPS HUD settings; Mica on Windows 11 22H2+ (build >= 22621), solid `windowBg()` otherwise. Probe `tools/redesign/chrome-probe/probe.js` proved on this PC (Electron 45.0.0, build 26200): transparent overlay colour works, Mica shows, `navigator.windowControlsOverlay` reports the area. Read-only look at the real app (fresh profile, no clicks) found the sign-in bar's EN/FI switch under the buttons; fixed (`css/jy-chrome.css`). Pulse keeps its own buttons (see open issues). HUD overlays (FiveM, FPS, Pulse HUD) are transparent click-through windows with no caption bar by design.

### main.js lines changed (engine diff from 949f8e9, every line)
All in the window layer; no IPC channel, payload, catalog, script or state file changes.
1. `createWindow`: `frame: false, transparent: false, backgroundColor: windowBg()` -> `...chromeOpts(40)`. Native caption buttons over the 40 px title bar; background stays `windowBg()` without Mica.
2. `createWindow`: `chromeTrack(win)`. Registers the window for live colour refresh; removed on `closed`.
3. Arma settings window: same replacement with `chromeOpts(44)` (its bar is 44 px) and `chromeTrack(armaSettingsWindow)`.
4. FPS HUD settings window: `frame: false` -> `...chromeOpts(40)` and `chromeTrack(_fpsHudSettingsWindow)`. It had no backgroundColor; it now gets `windowBg()` (or Mica), which removes a white flash.
5. New block after `windowBg`: `chromeMica` (Windows 11 22H2+ check from `os.release()`), `chromeColors` (transparent overlay, symbol colour per scheme), `chromeOpts`, `chromeTrack`, `chromeRefresh` (setTitleBarOverlay + setBackgroundColor on every tracked window), `nativeTheme.on('updated', chromeRefresh)` (follows a Windows dark/light switch when the scheme is "system").
6. `saveSettings`: `try { chromeRefresh() } catch {}` after a successful write, so a scheme change in Settings recolours the caption symbols at once. Wrapped in try because a save can run before the chrome block is initialised at start-up, and a chrome error must never turn a good save into a reported failure.
Behaviour kept: the native minimise/maximise/close buttons call the same `win.minimize()`, `maximize()`/`restore()` and `close()` as the custom buttons (`window-minimize`, `window-maximize`, `window-close`, `close-arma-settings`, `close-fps-hud-settings`), so hide-to-tray and close handling are unchanged. Tested in `test/window-chrome.test.js`.

## Open issues
- **Pulse caption buttons (needs the owner):** the Pulse window keeps its custom buttons, because its close asks "keep the boost running?" while a boost is active and a native close button would skip that question. Moving Pulse to native buttons needs main to intercept `close` and ask the renderer: a new IPC message, which needs approval first. Proposal: `pulse2-close-request` (main -> Pulse window, no payload); the window shows its existing keep/stop question and answers through the existing `pulse2CloseCockpit`.
See [[OPEN_QUESTIONS]] and the spec's open questions.
