# History tab: evidence

System > History, rebuilt 2026-11-30 (`js/history/`).

## Bugs found in the old tab
- The older log stores ISO times; the page did number arithmetic on them, so "last 24 hours" was always 0, "last change" always "just now" and the Diff button never appeared. The preview fixture used numbers, which hid it.
- The record an undo leaves dropped the control name, so those rows read "undefined".
- Most controls showed raw ids. A restore-point rollback read as a plain "Undone".
- A batch or session undo marked entries with nothing recorded as undone.
- A failed journal read looked like an empty history. "Clear history" cleared only the older log.
- The page could write any object into the older log.

## Rules now
- The change journal is the only truth. The older log is kept, collapsed, and says what clearing it does.
- `js/history/pure.js` is the only place that turns a control or tweak id into a source and a name.
- Undo is offered only when a recorded value or the tweak's own Restore exists. A failed undo says where it stopped.
- Export (CSV or JSON) is built in main from the journal. CSV cells that a spreadsheet would run as a formula are prefixed with an apostrophe.

## Checked
Unit tests (`test/history-pure.test.js`, `test/journal-service.test.js`) and the browser preview on a synthetic journal. Not run against a real journal in the packaged app; the save dialog was not exercised.

Back to [[Home]]
