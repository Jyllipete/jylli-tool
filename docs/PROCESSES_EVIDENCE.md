# Processes tab: evidence

System > Processes, rebuilt 2026-11-30 on `lib/processes`. Rule: unverified = not shipped.

## What the old tab got wrong (read from the code)
- "Froze X" was shown even when the freeze was refused (free account, protected process, failure).
- The toast promised an automatic resume on game exit. Nothing did it; a crash left the process suspended with no way back.
- End reported success when Windows refused.
- End and Freeze acted on the process id alone, which Windows reuses.
- Three different protected lists. The busy rail read a memory-sorted top 80.

## Rules now
- `protect.js` is the only protected list for ending and freezing. Resuming is never blocked.
- Every action checks id, name and start time. The same names are checked again inside the PowerShell script.
- A freeze is written to `jt_processes.json` before it is made; if the write fails, nothing is frozen.
- Frozen programs resume when the game ends (every frozen one, including those frozen just before it started), when Jylli Tool quits, and at the next start.
- Freeze is Premium. Ending and resuming are free.

## Verified on DESKTOP-DBONSL1, 2026-11-30 (not elevated, on throwaway `ping.exe` and PowerShell processes)
| Check | Result |
|---|---|
| Wrong start time, wrong name | `MISMATCH`, process left running |
| `explorer` through the service and through the script alone | `PROTECTED` |
| Freeze, then read back | every thread suspended, also in a multi-threaded process |
| Resume, then read back | running again |
| Recovery from the saved file by a new service | resumed |
| End | confirmed gone; a second End answers `GONE` |
| One probe of about 200 processes | about 2.8 s |

## Not verified
- The elevated, packaged app on a real game session (game-end resume is covered by unit tests only).
- A process whose threads all sit in kernel waits could read as "not suspended" and lose its record after a freeze. Not seen in the checks above.
- CPU % comes from the Windows per-process performance counter; on a PC with broken counters the tab says it could not read CPU.

Back to [[Home]]
