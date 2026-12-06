# Redesign progress

Brief: the owner's "full UI/UX rebuild" brief (pasted in chat, 2026-12-06). Source of truth together with `CLAUDE.md`.
If context resets: read the brief, `CLAUDE.md`, then this file, and continue.

- Branch: `redesign`, cut from `949f8e9` (local `main` is 48 commits stale, so the engine diff is measured from `949f8e9`, see [[OPEN_QUESTIONS]]).
- Phase now: **Phase 0 finishing, Phase 1 started**. No app code changes before the checkpoint is approved.

## Decisions (owner)
- Screenshots: full sets local (`docs/redesign/shots/`, gitignored), curated WebP set committed.
- Icon set: Fluent System Icons (`@fluentui/svg-icons`, devDependency, only used icons go into an inline sprite). Not installed yet.

## Done
- Step 0: branch, docs folder, vault note.
- Harness: `--state k=v`, `--variants`, `--file`, `--query`, `--coverage`, `--pages page:tab`, gate scenes (`tools/ui-preview/preview-main.js`).
- `tools/redesign/shoot-matrix.js` (137 runs: 25 tabs, all fixture states, flows, overlays, EN/FI, dark/light). Not run yet.
- Census: `tools/redesign/census.js` -> [[00-census]].
- Inventory: [[00-inventory]] (761 rows, parts A-D in `inventory/`).
- Theme lab: `tools/redesign/theme-lab.js` -> `themes.json`, [[theme-report]] (8 themes x 2 modes, 1216 checks, 0 failing; the ratio maths reproduces the owner's figures).

## Next
1. Perf baseline (`tools/perf/bench.ps1 -Out docs/perf/redesign-before.json -Tray`; needs ELECTRON_RUN_AS_NODE unset; opens the dev app window for ~8 min, not elevated, fresh profile).
2. Run the matrix: `node tools/redesign/shoot-matrix.js --jobs 3` (after the bench, never during it); then CSS coverage run (`--coverage`), then `00-diagnosis.md` (25 worst problems from the shots).
3. `01-design-spec.md`, `design-5-preview.html`, checkpoint report. Wait for approval.

## Open issues
See [[OPEN_QUESTIONS]]. Bench script bug found and fixed: it did not quote the repo path (space in "Jylli Tool"), which popped an Electron error dialog.
