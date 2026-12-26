# 01 Design spec: Jylli Tool, one design language

Status: **for owner review at the Phase 1 checkpoint. No app code has changed.** Branch `redesign` from `949f8e9`.
Evidence: `00-census.md`, `00-diagnosis.md`, `00-inventory.md` + `inventory/*.md`, `01-mapping.md` (every inventory row, 761 of 761), `themes.json` + `theme-report.md` (1216 checks, 0 failing), `design-5-preview.html` (the look, switchable by theme, mode and language).

The brief's non-negotiables are treated as part of the spec: engines read-only, no safety friction removed, nothing touches the real system, EN and FI for everything, Windows-native, no fake numbers, nothing runs while a game runs.

---

## 1. Direction

Jylli Tool tunes a Windows PC. The people using it are about to change settings they cannot see, so the whole interface has one job: **make each change understandable, reversible and visibly reversed.** The look follows from that.

- **Windows-native precision, not decoration.** Segoe UI Variable, Fluent System Icons, native caption buttons with Snap Layouts, Mica where Windows 11 offers it. It should look like it belongs next to Settings and Task Manager.
- **Calm.** Quiet surfaces, one accent, status colour only for status. The product is trusted when it is not shouting.
- **One component per job.** One row, one switch, one confirm, one history list. No page has its own copy.
- **Show the change.** Every tweak can show the exact registry path, value, before and after, whether it was read back, and how to undo it. This is the product's trust story; it was buried, and becomes the anatomy of every row.
- **Content leads.** The first screen shows the state of the PC and the next useful thing to do. A hero is allowed only where it carries a number or a decision.

What goes: the 3D PC, glass and Liquid Glass, the four visual modes, codenames, three-level navigation, five copies of the same page template.

## 2. Navigation

Five sections plus Settings, at most two levels. Segments inside today's tabs become sections of one scrolling page with an in-page index (the page is the unit; scroll position and state are kept when you leave and return).

```
Home
Optimize     Windows · CPU & memory · Graphics · Power · Network
Gaming       Games · Pulse · Automation · FiveM
Clean        Cleanup · Debloat · Startup · Schedule
System       Checkup · Latency · Processes · Firmware · Changes
Settings
```

20 destinations instead of 25 tabs; depth 2 instead of 3. Latency, Processes and Firmware are **shown to everyone** (owner decision 2026-12-08: no hiding when the structure is clean). With five pages under System the sidebar stays short, so the Advanced gate on navigation goes; if it turns out cluttered in Phase 3 shots, this is revisited with the owner, not silently re-hidden.

Always visible in the shell (title bar and status bar), because trust must not be three pages deep:

- **Last change · Undo** (one click, same confirm as today's History undo).
- **Restore point: age** (the Home "Create restore point" action is also here).
- Admin state, live CPU/RAM/GPU, activity log. A game-running state replaces the live numbers (nothing polls while a game runs, as today).

Compatibility: `JylliRoutes` keeps every old page id and alias, so `showPage('hardware','gpu')`, `?resume=`, Discord presence ids, the release banner and promo pipelines, and the 55 `showPage` callers keep resolving. The route table gets new tab ids and an `old -> new` map; `routes.test.js` is rewritten in the same commit.

## 3. Merged, demoted and cut

Every row of the mapping is in `01-mapping.md`; the structural decisions are:

| Change | From | To | Reason |
|---|---|---|---|
| Merge | Windows + Quality of life | Optimize > Windows, filter "Everyday" | Four rows do not need a tab (INV B:130-133) |
| Rename | Graphics tab "GPU" | Graphics | The tab also holds display and driver items |
| Merge | Fixes (Optimize) + Diagnostics + Devices (System) | System > Checkup (Findings · Fixes · Hardware) | Finding, fix, verify belong together; Fixes is not a tweak |
| Merge | Restore + History | System > Changes | One place for undo and receipts; today receipts live in two places |
| Merge | Replay | Gaming > Pulse > Sessions | A recording is a session |
| Merge | Game automation (Pulse > Rules and Games > Automation) + Apps ("Backstage") | Gaming > Automation | Same engine, three entry points today |
| Move | Scheduler (System) | Clean > Schedule | Scheduled work sits next to what it schedules (Cleanup, Startup) |
| Keep visible | Latency, Processes, Firmware | System (no Advanced gate) | Owner decision: shown when the structure is clean |
| Plain names | Vitals, Lean, Uplink, Backstage, Headroom, Cadence, Lifeline, Proof Ledger, Jylli Index, Next Best Move | Health / Lighter / FiveM / Apps during games / Headroom stays only if it names a metric / Latency / Restore points / Change history / Score (labelled with what it measures) / Next step | A codename costs the reader a lesson and adds no meaning. **Pulse** stays: it is the product name. |
| Cut | 3D rig (`world.js`, `twin/*`, `three.bundle.js` 771 KB), glass tiers, Liquid Glass, `uiMode` (4 modes), `accentColor`, `visuals3d` | nothing | See 3.1 |
| Cut (dead) | `spw*` wizard and its 201-key LANG group, `makeCard`, hidden Aria panels, dead preload keys, "Reforger window with no entry point" (gets one, see mapping) | nothing | No callers |
| Reduce | 24 tours | 1-2 first-use hints per page + Home "Next step" | Tours teach navigation that the new structure should not need |

### 3.1 The 3D rig, glass and the visual modes

- **Rig: cut.** It costs 771 KB of bundle and a WebGL loop, it is dark-only, 20 files depend on it, and it puts a rotating render where the first useful information should be. Measured: the idle baseline is `docs/perf/redesign-before.json` (visible 2.65 % CPU, 441 MB on the Discord gate; tray 0.21 %, 227 MB). Home measured 2026-12-08 (harness, visible 1280x820 window, 30 s, `--home --gl --rig on|off --metrics 30`): **rig on 12.2 % CPU average (peak 55.5 %), 919 MB working set (peak 1,177 MB); rig off 1.5 % CPU (peak 2.3 %), 714 MB.** The rig costs about 8x the idle CPU and about 200 MB. What replaces it: a flat, honest summary (health, what changed, next step) and a flat share card (see 10).
- **Glass and Liquid Glass: cut.** Backdrop blur is the most expensive paint on a gaming PC, only looks right on dark, and is the reason the HUDs need blur budgets. Replaced by Mica on the window frame (Windows 11) and opaque layered surfaces.
- **Visual modes: cut.** `uiMode` only toggled body classes. A theme changes colour only; reduced motion and a "calm" density follow the OS (`prefers-reduced-motion`) and the existing `motionMode` setting.

## 4. Themes and tokens

### 4.1 Model

A theme changes **colour only**, with one exception added on 2026-12-26: **Liquid Glass** also changes the shell's layout (see `docs/GLASS_EVIDENCE.md`). Eight of the themes, each with a dark and a light variant, generated by `tools/redesign/theme-lab.js` from the owner's palettes (exact given values at the stated ramp steps, the rest derived in OKLCH). Neutrals (backdrop, layer, card, raised, lines) are the theme hue at very low chroma (cap 0.012 dark, 0.008 light) so no theme is pure grey. Status colours keep their meaning with icon + label and are only shifted when they come within 28° of the accent hue (a status colour may move at most 35°).

Token families (all generated, none hand-written): `bg layer card raised hover line lineStrong`, `t1 t2 t3`, `accent onAccent accentHover accentPress accentText accentSoft focus select`, `chart1-3`, `gradFrom gradTo gradTextFrom gradTextTo onGradient` (the gradient is decoration; text on it uses the text-safe pair), `ok warn danger info` (+ their soft fills). Phase 2 emits `css/tokens.generated.css` from `themes.json` and feeds `check-contrast.js` from the same file, so the shipped CSS and this table cannot drift apart.

| Theme | Accent policy | Notes |
|---|---|---|
| Jylli (default) | ramp, `#8B7CF6` at step 5 | today's violet, ramp derived around it |
| Fern | ramp step 4 on dark | status `ok` moved +12° dark / +20° light to stay apart from the accent |
| Mauve | ramp | status collisions none |
| Ultramarine | ramp | status `info` moved -17° / -26° |
| Fog | **ink** (near-white on dark, dark slate on light) | neutral accent: no hue to collide with |
| Apricot | ramp, **dark text on the fill** | `danger` moved -10° / -15°, light `warn` +22° |
| Moss | ramp, derived lighter step for text on dark | `ok` moved +4° / +16° |
| Dusk | **ink** | light `info` -13° |

### 4.2 Results (full tables in `theme-report.md`)

1216 checks, 0 failing. Worst cases per theme and mode:

- Text on surfaces: min 5.5:1 (body text 1 is held to 7:1; t3 is 5:1 or better).
- Accent as text: min 5.0:1. On-accent text: min 4.6:1 (Moss light 4.73, Mauve dark 4.57).
- UI parts (input borders, focus ring, selection): min 3.06:1 against 3:1 required (thin margin; Phase 2 keeps the check as a hard failure).
- Charts: the three series stay at least 0.08 apart (OKLCH ΔE) in every theme and mode.
- Status text: min 4.55:1; gradient text 4.58:1.
- Accent ↔ status hue distance: all at or above 29° (neutral-accent themes exempt).

The owner's measured figures are reproduced by the same maths (Fern 5.7, Mauve 6.3, Ultramarine 6.3, Moss 4.8, Apricot 2.7, Fog 2.1, Dusk 2.9, mid-steps 4.1). Those low figures are exactly why Fog, Apricot and Dusk use ink buttons, dark-on-fill text or derived text steps rather than the raw colour on text.

### 4.3 Fog and Dusk: decision needed

Both are blue-grey neutrals and, in dark mode, their accents (`#EEF1F6` and `#D4D9E4`) and surfaces are nearly the same. **Recommendation: keep both, but separate them by temperature and depth**: Fog is the light, cool, paper-like theme (light mode is its home; dark is a restrained variant), Dusk is the deep indigo-slate theme (dark is its home). Phase 2 measures the OKLCH ΔE between each pair of surfaces in dark and light; **if any pair measures under 0.04 the themes are re-tuned until they clear it**; they are not merged (owner decision 2026-12-08).

### 4.4 Migration of the old settings

`lib/settings/schema.js` is the only engine file touched. `theme` is validated against the eight ids; an old value migrates on read, the old key is never written again.

| Old `theme` | New | Old setting | New |
|---|---|---|---|
| jylli, violet, neon, liquid | jylli | `accentColor` | dropped (theme owns colour) |
| forest | fern | `uiMode` (cinematic, balanced, light, classic) | dropped; `motionMode` stays |
| rose | mauve | `visuals3d` and any `world-*` flags | dropped |
| midnight | ultramarine | `colorScheme` (dark, light, system) | kept as is |
| slate | dusk | unknown or missing | jylli |
| amber | apricot | | |

Test cases (Phase 2): every old value above, an unknown string, `null`, a number, an imported settings file (`settings2Import`) carrying an old theme (the Settings fixture already imports `theme: 'amber'`), and idempotence (migrating twice changes nothing). The installer and tray read the same ids through `theme-sync.js` `ACCENTS` (regenerated from `themes.json`).

## 5. Type, icons, layout

- **Type.** Segoe UI Variable (Text for body, Display for headings) falling back to Segoe UI; `tabular-nums` on every live number; Cascadia Mono, then Consolas, for paths, registry values and commands. Geist is removed (and with it a bundled font download). Scale 12 / 13 / 14 / 16 / 20 / 28 / 40 px; body 14 px; nothing under 12 px. Finnish compounds are designed in first: no fixed-width chips, labels wrap before they clip.
- **Icons.** Fluent System Icons (MIT, approved), Regular at 20 and 16 px, Filled only for the selected nav item. One inline SVG sprite containing only the icons used (generated by a script at build time; `@fluentui/svg-icons` is a devDependency and never ships). 165 Font Awesome names collapse to roughly 80 Fluent symbols; the mapping table lives in the Phase 2 script.
- **Layout.** 4 px base grid. Radii 4 (controls) and 8 (cards, dialogs, sheets). Borders carry structure; shadows only on floating surfaces (menus, dialogs, toasts). Targets 32 px (compact) and 36 px (default); focus ring 2 px accent with 2 px offset. Content max width 1120 px; sidebar 232 px expanded, 56 px collapsed. Minimum window 1060 x 660 is a first-class size.
- **Density.** One density. The "calm" feel comes from spacing and fewer simultaneous colours, not a mode.

## 6. Components and their states

Every component below ships with all its states in the gallery (`--file` harness shot, Phase 2) and in `design-5-preview.html`.

| Component | States and variants | Notes |
|---|---|---|
| Button | primary, secondary, subtle, danger, ink; default, hover, pressed, focus, disabled, busy | Fog/Dusk primary = ink; Apricot primary = dark text on fill |
| Switch | on, off, mixed, locked (native), drifted, unavailable (with reason), busy | Drifted reads "off" and says why |
| **TweakRow** | see 6.1 | The single row used by every Optimize page |
| Chip / Badge | neutral, risk (low, medium, expert), restart, Premium, Example | Status chips always carry an icon and a word |
| Banner | info, success, warning, danger, with action | Replaces blocking modals for background findings |
| Section, Card | plain, with header action | One card; no nested cards |
| Segmented, Tabs, Index | in-page section index replaces segment bars | |
| Field, Search | default, filled, error, disabled | One filter component (`JylliFilter` becomes the only one) |
| Dialog, Confirm | warning, danger | Same strictness as today |
| **Typed confirm** | exact-phrase input, mismatch, matched | Unchanged rule: `confirmTier` and BIOS `WRITE` |
| **Hold** | idle, holding (progress), done, cancelled | One component, one duration (see 14.4) |
| Toast | info, success, warning, with Undo | Undo stays 1 click |
| Sheet | preview-of-change sheet | Review before apply |
| Stat, Meter, Sparkline, Chart | live, stale, unread ("not measured", never 0) | One sparkline, one chart style |
| List / Table | row, selected, grouped, empty, loading, error | |
| Skeleton, Empty, Error | one each | Empty and error always say what to do next |
| Menu, Tooltip | | |

### 6.1 TweakRow anatomy

```
[icon]  Title (catalog name)                         [risk] [restart]      [ switch / button ]
        One plain sentence of what changes and why you might want it.
        ▸ Exact change   HKLM\...\Key  Value  before → after  (service / command where relevant)
        Evidence: source or measurement   ·   Example (if illustrative)
        ✓ Undoable · read back · last applied 3 d ago · verified
```

States: not applied · applied and verified · drifted (Windows changed it back) · Premium-locked · unavailable (with the reason) · staged for review · applying · failed (with reason, nothing half-done claimed) · needs restart. The exact-change disclosure and the footer exist for **every** row, so a power user can audit and a new user can ignore them. Typed confirm, risk chip, hold-to-apply and the Premium lock stay attached to the same rows as today (the catalog's `safetyTier` drives them, not the page).

## 7. Motion

Motion explains, never decorates. 120-200 ms ease-out for state changes (switch, disclosure, banner), 200 ms for page content fade, none for live numbers. Each animation has a reason: *switch* (confirms the change took), *disclosure* (shows where the content came from), *toast* (arrives from where the action was), *hold progress* (shows the point of no return). `prefers-reduced-motion` and `motionMode` remove all but opacity changes. Nothing animates while a game runs.

## 8. Windows integration

- **Title bar:** `titleBarStyle: 'hidden'` + `titleBarOverlay` for the native caption buttons, so Snap Layouts, correct hit targets and accent-aware caption colours work. The overlay colour follows the theme token and updates when the theme or `nativeTheme` changes.
- **Material:** `backgroundMaterial: 'mica'` on Windows 11 22H2+, with the opaque tinted layer panel above it; on Windows 10 and older builds a solid tinted background (`bg` token). No blur anywhere in the page.
- **Theme:** `nativeTheme` live; `colorScheme: system` follows it instantly.
- **Scaling:** 100-200 %, tested in the harness at 150 % and with `--zoom`. Hit targets stay at 32/36 px.
- **Assumptions to verify in Phase 2 before relying on them** (not yet tested on this machine): `titleBarOverlay` height and colour in Electron 45 on frameless windows, `backgroundMaterial` availability on this Windows 11 build (10.0.26200), fallback on Windows 10. If either fails the fallback is the solid tinted bar, which still follows tokens.

## 9. Pages

Each page answers the brief's three questions: *what is the user here to do, what do they need to see to decide, what happens if they are wrong.* Source rows in `01-mapping.md`.

| Page | Job | Sees | If wrong |
|---|---|---|---|
| **Home** | Know the PC's state, do the next useful thing | Health with the reason, last change + Undo, restore point age, "Next step" (one, from Next Best Move), your games | Nothing is applied from Home without the same review step |
| **Windows** | Choose Windows tweaks | Areas as sections (privacy, gaming, input, power, UI, network…), filter Everyday/All, TweakRow | Each row: risk, restart, exact change, undo |
| **CPU & memory** | Tune scheduling, RAM, priorities | Live state strip, sections, Lab (Premium) | Same row; live feed pauses when a game runs |
| **Graphics** | GPU/display tweaks, driver facts | Sections; display keep/revert (15 s) | Keep/revert timer reverts automatically |
| **Power** | Plans, sleep/wake, energy, tune | Overview stays; 6 segments become sections | Same row |
| **Network** | DNS, adapter, repair | Section for resolver, adapter, repair; live trace on demand | Run-once rows say so |
| **Games** | Library, Competitive mode, per-game settings | Library, game settings sheet (Premium), Competitive mode as a section | Session safety rules untouched (`lib/compete`) |
| **Pulse** | Watch a session; review sessions | Live overview, Sessions (incl. replays), HUD settings entry | HUD costs measured |
| **Automation** | Rules that run around games | Rules, Apps during games, Schedule link | One copy of the panel |
| **FiveM** | Tune FiveM | Sections instead of 5 segments + route switch | Backups kept |
| **Cleanup** | Free space | Scan result, selected size, **item-count confirmation**, hold | Hold unified (14.4) |
| **Debloat** | Remove Windows bloat | Findings, drift banner, receipt | Restore-point step kept |
| **Startup** | Control startup items | List with impact | Undo kept |
| **Schedule** | Run maintenance on a timetable | Timetable, last results | Premium gate kept |
| **Checkup** | Find and fix problems | Findings → Fixes (with verify) → Hardware | Fix receipts in Changes |
| **Latency** | Measure input/system latency | Existing views | Read-only measurements |
| **Processes** | See and act on processes | Existing list | Existing confirms kept |
| **Firmware** | Read and write BIOS settings | Easy/Workstation | **WRITES_VERIFIED locks, WRITE typed confirm, Premium gate unchanged** |
| **Changes** | See and undo what changed | Timeline (one list), restore points, receipts | One undo path |
| **Settings** | App preferences | Appearance (theme colour + scheme only), startup, Discord, privacy, updates, support bundle | Settings export/import kept |

## 10. Other surfaces

- **HUDs (Pulse, FPS, FiveM).** Flat opaque or per-pixel-alpha panels, no backdrop blur, one update timer, contrast measured over a bright and a dark game frame, not over the app background. Safe-by-default positions and click-through kept.
- **Installer / uninstaller (WPF).** `Ui.xaml` colours replaced by values generated from `themes.json`; Segoe UI Variable is native to WPF; previewed only with `-Preview` and `--shot`, never installed.
- **Tray.** Menu strings localised (EN and FI; hard-coded English today); the icon follows the taskbar theme.
- **Release banner and promo.** Both keep working through the route compatibility layer; their selectors are updated in Phase 5 and re-run.
- **Share card.** Kept, rendered flat (2D canvas, no WebGL), same data and same sharing flow. Decided by me as delegated (2026-12-08): it is a user-facing feature people use to show results, and a flat card is cheap; retiring it would remove a feature only to save effort.
- **Discord gate, boot, first launch, What's New.** Same states, new components. The Discord gate keeps all 14 lock states.

## 11. Copy, EN and FI

- Every string exists in both languages; **Finnish is checked first**, in the preview and in the shots. Names that must never be translated follow `CLAUDE.md` (product and Windows feature names).
- Sentences say what happens and what it affects, not how clever it is. No scare tactics ("your PC is at risk"), no invented numbers; an unmeasured value reads "not measured", never 0.
- "Example" labels stay on illustrative data. Premium copy states what is included.
- New strings go through the existing LANG tests (every key in both languages, catalog ids named in both).

## 12. Keyboard and accessibility

- Everything reachable by keyboard; logical tab order; visible focus (2 px, 3:1 minimum, verified per theme by the lab); `Esc` closes the topmost layer; dialogs trap focus and restore it.
- One shortcut registry drives handlers **and** the shortcut sheet (7 of N listed today).
- Colour is never the only signal (status = icon + word). Contrast: section 4.2. Targets 32/36 px. Live numbers are not announced every tick (polite, throttled). The palette (`Ctrl K`) reaches every page, action, setting and tweak.
- Respect `prefers-reduced-motion`, `forced-colors` (focus and borders keep a system colour), and Windows text scaling.

## 13. Performance budget

From `docs/perf/redesign-before.json` (fresh profile, idle, no clicks, non-elevated dev copy; the visible run sat on the Discord gate and shared the machine with other scripts, so treat it as an upper bound):

| State | Baseline | Budget (must not be worse; target) |
|---|---|---|
| Tray start (no window) | 0.21 % CPU, 227 MB | ≤ baseline |
| Hidden window | 0.18 %, 29 MB | ≤ baseline |
| Visible, idle | 2.65 %, 441 MB (gate) | ≤ baseline; Home idle target ≤ 1 % and < 300 MB once measured |
| Startup marks | ready 932 ms, shown 4116 ms | ≤ baseline |

Structural gains: -771 KB JS (three), no WebGL loop, no backdrop blur, one CSS layer instead of 44 files (target ≤ 12 files, no legacy), one font family less. Measured again at the end of Phase 2 (Home with and without the rig) and in Phase 7; the budget is enforced by `tools/perf/bench.ps1` and recorded in `REPORT.md`.

## 14. Technical approach

1. **Tokens.** `tools/redesign/theme-lab.js` emits `css/tokens.generated.css` (8 themes x 2 modes as `[data-theme][data-scheme]` blocks) and the JSON the installer and tray read. `check-contrast.js` reads the same file.
2. **Component layer.** Vanilla JS, one folder (`js/ui/`), one CSS file per component group, no framework. Components render states from data; pages compose them. The old `makeCard`, `tweak-card` and `jx-N` styles are never used by new pages.
3. **Per-page migration behind `showPage`.** Pages migrate one at a time. A page is *done* when it has all states, shots in the matrix, its mapping rows ticked, the guardrail flipped to fail for it, and the old code and CSS deleted **in the same commit**.
4. **Safety friction is shared code.** Hold, typed confirm, item-count confirm and Premium lock are single components; their strictness is covered by tests written *before* the migration (`premium.test.js` and the new friction tests), so a migration cannot loosen them unnoticed. Hold time unifies at the **stricter** existing value for destructive actions (Cleanup's 1200 ms) and the shorter (650 ms) only for reversible ones; the rule is written down, not per-tab.
5. **Guardrails in `npm run check`** (warn at start, fail per migrated page): hex colours outside generated tokens, inline `style=`, legacy class references, Font Awesome, AA for every theme x mode, status hue distance, unlocalised strings.
6. **Tests that read old structure** (`routes`, `premium`, `theme-presets`, about 10 wiring tests) are rewritten in the commit that removes the structure, and keep asserting the *behaviour* they were meant to guard.
7. **Delete list (Phase 6, census-verified):** `style.css`, `pro.css`, `inline-extract.css`, `glass.css`, `liquid-glass.css`, `world.js`, `twin/*`, `three.bundle.js` and the vendor pin test, `makeCard`, Font Awesome, Geist, the `spw*` wizard and its LANG group, the `THEMES` table and `ACCENTS` (replaced by generated tokens), per-tab copies of skeletons, history views and chips. `tools/redesign/census.js` is re-run; legacy rows must read zero.
8. **Read-only IPC proposals.** None needed so far. If the Home summary or "Last change" needs a read-only aggregate that no existing IPC returns, it is listed here and **not built** until approved.

## 15. Self-critique: the ten weakest points

1. **Home without the rig has no hero.** The risk is a flat dashboard that feels emptier than today. Mitigation: one strong health statement, the next step, and the preview's Home mockup, to be judged by the owner.
2. **Depth-2 navigation means long pages.** In-page sections and an index must be good enough that people do not miss tabs; scroll restoration is a hard requirement.
3. **Fog and Dusk are close relatives.** The owner keeps both, so Phase 2 must make them visibly different (temperature, neutral tint, accent depth) and prove it by measurement.
4. **Windows integration is unverified here.** `titleBarOverlay` and Mica behaviour on Electron 45 / Windows 11 26200 are assumptions until Phase 2.
5. **Mica depends on the OS.** Windows 10 gets a solid fallback, so the app looks less rich there by design.
6. **Segoe UI Variable on older Windows 10** may be missing; the fallback is Segoe UI, which changes metrics slightly (tested at 100/150 % only on this machine).
7. **Plain names lose some brand.** Dropping codenames reduces personality; the cost is accepted because the diagnosis found learning cost without meaning. The owner may want to keep two.
8. **Merging Latency and Replay and moving the Scheduler changes where people look.** The palette and deep-link compatibility soften it; release notes must say so.
9. **The scale of the rewrite.** 204 JS files and a 5,201-line `index.html` is a lot of surface. The ratchet (14.3) bounds the risk but does not remove the time.
10. ~~Home-with-rig performance is not measured~~ Measured in Phase 2 (see 3.1): the rig costs about 8x idle CPU and about 200 MB.

## Core flows: steps today and after

Counted from code and the shot matrix; re-counted on the built screens in Phase 7.

| Flow | Today | After |
|---|---|---|
| Undo the last change | Optimize/System > Restore or History, find entry, Undo, confirm (4 + scroll); Power has its own "Undo last change" | Shell "Last change · Undo", confirm (2) |
| Apply one tweak | Section, tab, segment, switch, (confirm), Stage dock "Apply" (5-6) | Section, page, switch, review sheet "Apply" (4); exact change visible before |
| See what a tweak does exactly | Not available in the row | Disclose "Exact change" (1) |
| Find a setting | Palette, page or settings only | Palette finds tweaks too (1 + Enter) |
| Change colour | Settings > theme + accent + visual mode (3 settings) | One colour choice + scheme (2) |
| Free space | Clean > Cleanup > scan > select > confirm > hold | Same steps; one hold; result in Changes |
| Create a restore point | Home button (1) | Shell button (1), age always visible |

## Owner decisions at the checkpoint (2026-12-08)

1. **Fog and Dusk:** keep both. Phase 2 still separates them by temperature and depth (Fog light and cool, Dusk deep indigo-slate) and checks they measure apart; they are not merged.
2. **Codenames:** Pulse stays; all others go to plain names.
3. **Advanced pages:** shown to everyone if the structure stays clean (it does: System has five pages). The navigation Advanced gate goes.
4. **Share card:** delegated; kept, rendered flat (section 10).
5. **Installer previews:** approved; 46 "before" states (EN and FI, 150 %, small screen, accents) shot with `tools/installer/build.ps1 -Preview` and `--shot`, nothing installed. Kept local only, because they show the local user folder path.

## Open questions (resolved, kept for the record)

1. **Fog vs Dusk:** keep both with separated temperature (recommended, auto-merge below ΔE 0.04) or merge now?
2. **Codenames:** any worth keeping besides Pulse?
3. **Advanced tabs:** keep Latency, Processes and Firmware hidden behind Advanced, or show all?
4. **Share card:** keep it (flat), or retire it with the rig?
5. **Installer previews** ("before" shots) need `tools/installer/build.ps1 -Preview`; fine to run now (read-only, never installs)?
