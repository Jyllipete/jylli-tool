# Redesign progress

Brief: the owner's "full UI/UX rebuild" brief (pasted in chat, 2026-12-06). Source of truth together with `CLAUDE.md`.
If context resets: read the brief, `CLAUDE.md`, then this file, and continue.

- Branch: `redesign`, cut from `949f8e9` on `feature/luminapp-gap-switches-and-game-settings` (local `main` is 48 commits stale, so the engine diff is measured against `949f8e9`, see [[OPEN_QUESTIONS]]).
- Phase now: **Phase 0 (understand)**, then Phase 1 (design) and the **checkpoint**. No app code changes before approval.

## Decisions (owner)
- 2026-12-06: screenshots: full sets local (`docs/redesign/shots/`, gitignored), curated WebP set committed.
- 2026-12-06: icon set: Fluent System Icons (`@fluentui/svg-icons`, devDependency, only used icons go into an inline sprite).

## Done
- Step 0: branch, `docs/redesign/`.

## Next
- 0.2 harness `--state` / `--file`; 0.3 before-shots + perf baseline; 0.4 inventory; 0.5 diagnosis; 1.1 theme lab; 1.2 spec; 1.3 `design-5-preview.html`; checkpoint.

## Open issues
See [[OPEN_QUESTIONS]].
