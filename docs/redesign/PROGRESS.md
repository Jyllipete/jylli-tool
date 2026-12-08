# Redesign progress

Brief: the owner's "full UI/UX rebuild" brief (pasted in chat, 2026-12-06). Source of truth together with `CLAUDE.md`.
If context resets: read the brief, `CLAUDE.md`, then this file, and continue.

- Branch: `redesign`, cut from `949f8e9` (local `main` is 48 commits stale, so the engine diff is measured from `949f8e9`, see [[OPEN_QUESTIONS]]).
- Phase now: **Phase 2 (foundation and guardrails), approved by the owner 2026-12-08.**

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
- [ ] Icons: Fluent devDependency, sprite script, FA mapping table.
- [ ] Component layer + gallery in the harness (all states, theme switch).
- [ ] Guardrails in `npm run check` (warn now, fail per migrated page).
- [ ] Window chrome (titleBarOverlay, Snap Layouts, Mica + Win10 fallback); every main.js line explained here.

## Open issues
See [[OPEN_QUESTIONS]] and the spec's open questions.
