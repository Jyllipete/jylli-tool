# 00 Diagnosis: why the app feels like five apps

Branch `redesign`, base `949f8e9`. Numbers come from `00-census.md` (re-run by `node tools/redesign/census.js`). Inventory ids (`INV-nnn`) point into `00-inventory.md` and `inventory/*.md`. Screenshot paths are relative to `docs/redesign/shots/before/` (full PNGs, local and gitignored; a curated WebP set is committed under `docs/redesign/before/`). `T` below is shorthand for `tabs/en-dark/en-premium-1280x820`.

## 1. What the census says

- 44 CSS files, 11,399 lines. Three design languages are linked at once, in this order: 2.0 base (`tokens.css`, `ui.css`), then **legacy** (`style.css` 3,708 lines, `inline-extract.css` 745, `pro.css`), then glass (`glass.css`, `liquid-glass.css`), then 35 feature files. Legacy loads **after** the 2.0 base, so it wins the cascade wherever both define a rule.
- 125 hex colours in CSS outside `tokens.css`, 158 six-digit hex in JS/HTML, 186 inline `style=` attributes, 929 Font Awesome references (165 distinct icons), 9 theme presets of which only the accent is really applied.
- Four visual modes (`uiMode`) that only toggle body classes, plus `data-material="liquid"` from one theme preset. A 3D rig (`world.js`, `twin/*`, `three.bundle.js` 771 KB) with about 20 consumers.
- 7 frameless windows with hand-drawn caption buttons, no `titleBarOverlay`, no `backgroundMaterial`.
- Navigation: 6 sections, 25 tabs, up to 6 segments inside a tab: depth 3. 24 tours. 761 inventoried items.

## 2. The 25 worst UX problems, ranked

Rank = how much a first-time player or a careful power user loses. Each has evidence and an owner in the new design (see the spec).

| # | Problem | Evidence | Fix direction |
|---|---|---|---|
| 1 | **Two to three design languages on one screen.** A card built in 2.0 sits next to a legacy card; spacing, radii, type and icon weight differ per tab. | `style.css` loads after `ui.css`; 743 `jx-N` rules in `inline-extract.css`; shots `T/dashboard.png` vs `T/hardware-gpu.png` vs `T/cleanup.png` | One component layer; legacy deleted in the same commit each page migrates (spec 14) |
| 2 | **The same template on every tab.** Ring or big number, ledger, stats row, one button. Tabs that do different jobs look identical, so nothing signals what is different or risky. | INV-041..044, inventory B cross-tab 1, 3; `T/hardware-cpumem.png`, `T/hardware-power.png`, `T/network.png` | One TweakRow plus one "area" layout with real hierarchy; the hero only where a hero earns its place |
| 3 | **Home is a 3D PC.** The first screen is a rotating render with a stat card floating over it; the actionable part (health, next moves) starts below the fold at 1280x820. | `T/dashboard.png`; census 3D rig; `js/pages/home.js` | Home = state of the PC + what to do next + last change/undo, no rig |
| 4 | **Navigation depth 3 and 25 tabs.** Section, tab, then segments (Power 6, FiveM 5 + route sub-switch). Segments reset scroll and state in some tabs. | INV-041..044; B cross-tab "one legacy page serves three tabs" | At most 2 levels, segments become in-page sections |
| 5 | **Codenames add learning, not meaning.** Vitals, Lean, Uplink, Backstage, Headroom, Cadence, plus product names (Proof Ledger, Jylli Index, Next Best Move, Competitive Mode). | A-shell nav; C-gaming sections 6, 7, 9 (`"Backstage"`, `"Uplink"`, `"Cadence"`) | Plain nouns on the surface; the codename survives only if it is the actual product name (Pulse) |
| 6 | **Automation lives in three places.** Pulse > Rules, Games > Automation, and the Scheduler under System. | C-gaming section 5 title ("shown in Pulse > Rules AND Games > Automation"); INV-044 | One Automation tab; scheduler becomes its "when" section |
| 7 | **Five implementations of one apply flow.** Gate, flip, batch, execute, undo, undoLast are copy-pasted per tab; undo confirms differ (some none, History one). | B cross-tab 6, 8 | One apply pipeline in the component layer; safety friction identical by construction |
| 8 | **Five implementations of rows, history, skeletons, chips, sparklines, before/after.** | B cross-tab 1-3, 7, 9; C-gaming cross-tab | One of each, with every state |
| 9 | **Raw ids in user-facing text.** The "optimizations no longer active" dialog prints `game-mode` next to a real name, and in Finnish the same id stays English. | `fi` shot of the drift dialog (`tabs/fi-light/fi-premium-1280x820/*.png`, captured before the fixture fix); `runTweakHealth` | Always the catalog title; id only inside "Exact change" |
| 10 | **A blocking modal at startup for a background finding.** The drift dialog interrupts whatever page is open, and re-appears on every page change in the harness. | same shots | A calm inline banner on Home and the Changes page; modal only for an action |
| 11 | **Trust is hidden.** Undo, restore points, read-back and "last change" are three pages deep (System > Restore, System > History), and the receipts of Restore and History live in different places. | INV-044; D-clean-system cross-tab | Persistent "Last change - Undo" and "Restore point: age" in the shell; one Changes page |
| 12 | **Different hold times.** Cleanup's own hold is 1200 ms, `JylliHold` is 650 ms; the safety feel changes by tab. | D-clean-system section 2; B cross-tab 8 | One hold component, one duration (keep the stricter default where the action is destructive) |
| 13 | **Typed confirmation exists in one function but the wiring is per-tab.** | B cross-tab 8; A-shell section 5 | One confirm family; same strictness |
| 14 | **Dead and orphaned UI.** `spw*` wizard (201 LANG keys), `makeCard`, hidden Aria panels, the Arma Reforger settings window with no entry point, dead preload keys. | A-shell section 9; C-gaming section 13; B "Dead or leftover" | Delete (list in spec 14) |
| 15 | **Shortcut sheet lists 7 of the real shortcuts.** | A-shell section 4 | Generate the sheet from one registry |
| 16 | **Tray menu and update banner are hard-coded English.** | A-shell section 7; census | Localise (EN and FI) |
| 17 | **Palette promises more than it does.** It lists pages, actions, settings and 6 symptoms but no tweaks, while its tour says it does. | A-shell section 3 | Index tweaks by title and symptom, same IPC |
| 18 | **Premium gates are three different looks.** Tab pitch, page pitch and inline `locked` rows; the router only badges. | INV-046; B cross-tab "Premium locks inline" | One lock treatment, one pitch layout, copy that states what is included |
| 19 | **The FiveM HUD is the costliest overlay.** Backdrop blur plus 1/2/3 s timers over a game. | C-gaming section 8 | No blur, one timer, measured over bright and dark frames |
| 20 | **Contrast is solved by magic numbers per theme.** `check-contrast.js` hard-codes token names and the glass selectors; presets re-colour only the accent, so text on accent fails on light themes. | `check-contrast.js`; `theme-report.md` (the lab reproduces the owner's measured Apricot 2.7, Fog 2.1, Dusk 2.9) | Derived token set with enforced AA and hue-distance (spec 4) |
| 21 | **Dark-only glass.** Glass and Liquid Glass only look right on dark; light mode is a patch. | census glass layer; `T` vs `tabs/en-light/...` | Dark and light designed together, no blur anywhere |
| 22 | **Window chrome is imitated.** Caption buttons are hand-drawn, so Snap Layouts, accent-aware caption colours and correct hit targets are missing. | A-shell section 1 | `titleBarOverlay` plus Mica on Windows 11, solid tinted fallback on Windows 10 |
| 23 | **Fonts and icons are not the OS's.** Geist plus Font Awesome (165 icons at several weights) next to Windows' own Segoe UI Variable and Fluent icons feels like a web page in a frame. | census icons; fonts | Segoe UI Variable + Fluent System Icons from one inline sprite |
| 24 | **Small-window behaviour is accidental.** At 1060x660 the sidebar, stat rows and segment bars wrap differently per tab. | `tabs-small/fi-dark/*` | One responsive rule set, tested at 1060x660 and 150 % zoom |
| 25 | **Finnish is checked last.** Long compound words overflow chips and buttons (the FI shots break first). | `tabs/fi-light/*`, `tabs/fi-dark/*` | Every screen designed in Finnish first, with a lint for clipped text |

Items 1-8 are structural: they cannot be fixed by restyling. The design spec treats them as the brief.

## 3. Why earlier rounds ended half-finished

1. **They only added layers.** Each round (UI 2.0, 4.0 glass, Liquid Glass, the November per-tab rebuild) shipped new CSS and left the old CSS linked. Nothing in `npm run check` fails when an old class is still used.
2. **The old CSS kept cascade priority.** Legacy loads after the 2.0 base, so partial migrations look partially migrated and a missing new rule silently falls back to the old look.
3. **Tests pinned old structure.** About ten wiring tests plus `routes.test.js`, `premium.test.js` and `theme-presets.test.js` read `index.html` or CSS strings, so removing the old layer breaks tests that were really guarding something else.
4. **No deletion ratchet.** There was never a rule "a page is not migrated until the old code is gone".
5. **Single big file.** `index.html` (5,201 lines) still holds page builders, themes and dialogs, so every page has two homes.

What prevents it this time (details in spec 14):

- Guardrails in `npm run check` for hex outside tokens, inline `style=`, legacy class references, Font Awesome, and AA in every theme x mode. They start as warnings and **flip to failures per page** as the page migrates.
- Old code and CSS are deleted in the **same commit** that migrates a page.
- The old-to-new mapping table must reach 100 % before Phase 6; the census is re-run and its legacy rows must be zero.
- Tests that read old structure are rewritten in the commit that removes the structure.

## 4. Harness notes that affect the "before" record

- The default fixture raised the startup "optimizations no longer active" dialog, which covered the first full matrix run. The fixture now raises it only with `--state st=drift` (`tools/ui-preview/settings-fixture.js`), and the matrix was re-run. The dialog itself is evidence for problems 9 and 10 and is kept as a scene.
- Tray menu, real window chrome and Mica cannot be rendered by the harness. They are looked at read-only in the real app in Phase 7.
- The idle baseline (`docs/perf/redesign-before.json`) was taken on a fresh profile, so it sat on the Discord gate, not on Home with the 3D rig. Home-with-rig cost is measured separately (OPEN_QUESTIONS).
