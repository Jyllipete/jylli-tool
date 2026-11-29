# Settings "Switchboard": what is verified

Rebuilt 2026-11-29. Engine `lib/settings/`, UI `js/settings/`, IPC `settings2-*` in main.js (`// ─── Settings`).

## Rules
- `lib/settings/schema.js` is the only list of user settings. A setting that is not listed is not shown, searched, exported, imported or reset.
- Values are written only through `APPLY` in `js/settings/page.js`, which uses the app's own setters. A switch, a reset and an import therefore have the same effect.
- A backup holds listed, exportable settings only: no account data, no tweak state. Analytics consent is never imported.
- The update panel shows the state main holds (`lib/settings/update-state.js`); the page never guesses.

## Bugs fixed with the rebuild
| Bug | Cause |
|---|---|
| The update banner never appeared | the updater's `sendLog` helper called itself, so nothing after it ran |
| "Already up to date" shown always | `check-update` never returned `available` |
| FPS HUD switch did the opposite | the page saved the new value, then main flipped it again |
| Low-resource mode did nothing until the next hide | empty IPC handler |
| Silent Mode missed games while in the tray | it ran in the page, which is unloaded there; now `silentModeSync` in main |
| Silent Mode restore could remove the user's own notification setting | restore ran without a saved value |
| Timers and listeners stacked on language or style changes | the page was rebuilt without cleanup |
| ThermalGuard stayed off after low-resource mode | the timer was never started again |
| English toasts in the Finnish UI | hard-coded words |

## Verified
- `npm test` (includes `test/settings-*.test.js`).
- `npm run preview -- --pages settings --lint`: clean at 1060x660, 1280x820 and 1920x1080, EN and FI, free and premium; light scheme; Liquid Glass.
- Browser preview (`node tools/ui-preview/serve.js 5188` + `/app?st=full|first|avail|downloading|ready|offline|dev|nolink|broken|fail`): toggles, per-row reset, theme and arrow keys, search, reset all with undo, import preview and apply, command palette jump, scheme rebuild keeps focus and scroll.
- Real app (unpackaged, throwaway profile, elevation, sensor helper and scheduled-task calls faked): switches land in `jt_settings.json`; language switches leave exactly the page's two timers; export, reset and import round trip; invalid values dropped; data folder opens; tweak check runs. Also written to disk: ThermalGuard, tours, 3D visuals, interface style, colour scheme, custom accent. Premium rows are locked without a session; the start-up switch is disabled in a development build.

## Not verified live
- An update check, download and install on a packaged build (unpackaged builds report "unsupported").
- Silent Mode during a real game: Windows toasts, priority, Discord status.
- FPS HUD on a Premium account during a game.
- The Windows logon task created and removed from the new switch (the code path is unchanged).
- Save and open file dialogs (faked in the real-app run).
- The Discord Rich Presence and analytics switches in the real app (they publish to outside services; preview only).

## Known, unrelated
`npm run check` stops at `check-contrast.js` ("glass: no background in body.world-on .j-titlebar"): `css/glass.css` has two rules with that selector and the check reads the first. Not touched here.
