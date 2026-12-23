## Jylli Tool [version]
Six areas rebuilt, a much more capable Auto-Optimize, input delay in Replay and a long list of fixes. **Please update: this version fixes problems that could remove your own files.**

### Important fixes
- Removing Windows.old could follow links into the running system. It now uses Windows' own cleanup
- "Leftover app folders" could offer real app data for removal (for example .minecraft or OBS scenes). Only empty or log-only folders are offered now
- The check for tweaks that are already applied did not work. It does now, as do four network adapter tweaks, the NVIDIA panel fallback and the Wi-Fi name lookup
- Letters such as ä and ö could get garbled, so Undo could write back a wrong value
- "Unused devices" could pre-select a device that was plugged in

### Rebuilt
- **BIOS:** a map of your board, your current settings, a multi-threaded memory check and history. Premium: a guided BIOS visit that shows what actually took effect, and a warning if a reset or update turned your settings off
- **GPU:** what is holding your card back, NVIDIA driver settings with undo, a speed check and per-game settings, including FiveM. Premium: a power limit finder and per-game driver settings
- **CPU & Memory:** a checklist of what can hold your PC back, new repair switches, a before and after speed check, per-game settings and "Run quietly"
- **Windows:** Quality of Life is now part of this tab. Choose by goal, see what changed outside Jylli, check the background load, and save or load your setup. New switches for transparency, widgets, End task and file extensions
- **FiveM:** Overview with your last launch, Performance, Graphics, Connection, Mods and Repair. Presets only ever lower settings
- **Auto-Optimize:** one Boost button, a faster scan, a before and after test and game settings fitted to your PC. Safer cleanup and undo. Premium: live tuning, game settings and Maximum mode with an optional NVIDIA power limit

### New
- Input delay in Replay (the PC's share, without mouse and monitor)
- Replay shows whether the processor or graphics card limited your frame rate, and what changed between sessions
- A warning when a game gets noticeably slower after a change
- Live tuning (Premium) now works in FPS-capped games and can be turned on mid-game
- Debloater: 21 more services, and a Services view that can turn them back on

### Improvements
- Home shows what live tuning proved and links to Auto-Optimize
- Search finds every tab, including Auto-Optimize
- Text wraps instead of being cut off, and small text is larger
- The status bar works on every page and changes language at once
- Pulse never lowers the priority of FiveM, game input or driver processes

### Fixes
- Non-English Windows: Undo, network checks, GPU load, system health and file check results, and folder permissions
- Undo no longer deletes your own commandline.txt or user.js, or writes a wrong value to the registry
- Fewer false warnings about switched-off devices, startup tasks, boot settings and overlays
- Game and FiveM config files keep their original text encoding
- Better detection of GTA V Legacy and Enhanced, Siege X and Steam and Xbox games
- Uninstalls and device removals report what really happened
- Home showed [object Object] instead of the last game's name
- Missing texts, squeezed Apps columns, comma decimals in electricity price, apostrophes in user names and slow quitting

### Removed
- Advanced Mode, the old profile manager, the Arma Reforger settings window, Session Coach, Tweak Insights and other unused features
