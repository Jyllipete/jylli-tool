# Inventory of every surface (Phase 0)

Built from a read-only code sweep (no app run). One row per item with an id `INV-nnn`; the Phase 1 mapping table in [[01-design-spec]] refers to these ids. Gaps each part could not confirm are listed at the end of its file.

| Part | File | Covers | Rows |
|---|---|---|---|
| A | [[inventory/A-shell]] | shell, navigation, palette, shortcuts, toasts, dialogs, boot, gate, Arrival, tours, Premium pitch, Auto-Optimize, tray, LANG | 219 |
| B | [[inventory/B-optimize]] | Windows, Quality of life, CPU & Memory, GPU, Power, Network, Fixes | 166 |
| C | [[inventory/C-gaming]] | Pulse, Games (+Competitive, automation, game settings), Apps, FiveM, Latency, Replay, Cockpit, HUDs, FPS HUD and Arma settings windows | 170 |
| D | [[inventory/D-clean-system]] | Home, Cleanup, Debloat, Startup, Diagnostics, Processes, Devices, BIOS, Scheduler, Restore, History, Settings (every setting), support bundle, installer | 206 |

Total: 761 rows. Id ranges: A INV-001+, B INV-100 to 346, C INV-200 to 369, D INV-300+ and installer INV-400 to 426 (ranges interleave; ids are unique per file prefix, the spec cites file + id).

Not renderable in the harness (to be looked at read-only in the real app in Phase 7): tray menu, native window chrome, Mica, scaling.
