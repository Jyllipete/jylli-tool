# FiveM "Uplink": evidence

`lib/fivem/` only reads, says and changes what this file justifies. Anything not confirmed here is not shipped; the feature
degrades instead of guessing. Grades: **documented** (official docs.fivem.net), **community** (several independent guides,
no official source), **measured** (we measure it on the user's PC at run time).

## CitizenFX.ini (`%LOCALAPPDATA%\FiveM\FiveM.app\CitizenFX.ini`)

Source: <https://docs.fivem.net/docs/client-manual/citizenfx/> (documented). One section, `[Game]`, and these keys only:

| Key | Values | Editable in the tab |
|---|---|---|
| `IVPath` | path to the GTA V folder | read-only here (FiveM asks for it itself) |
| `SavedBuildNumber` | integer game build | yes, integer |
| `UpdateChannel` | `production`, `beta`, `canary` | yes |
| `DisableNVSP` | `0` / `1` (blocks the GeForce Experience overlay) | yes |
| `EnableFullMemoryDump` | `0` / `1` (1 to 10 GB dumps) | yes, with a size warning |
| `DisableOSVersionCheck` | `0` / `1` | yes |
| `DisableCrashUpload` | `0` / `1` | yes |

Keys found in the file that are not in this table are shown read-only and never rewritten.

**Retired from the old tab, no source says FiveM reads them:** `StreamingMemory`, `WorkerThreads`, `MaximumGrass`,
`MaxLodDistance`, `MaxObjectLodDistance`, `DisableCrashReporter`, `DisableSteamAchievements`, `AdaptivePerformanceMode`,
`EndpointPrivacy`, `BoostGamePriority`, `TelemetryUpload`, `ScriptHookAllowed`. The old tab wrote some of them and "restored"
invented defaults. `UpdateChannel=canary` is no longer recommended.

## Executables (what the per-program changes target)

- `FiveM.exe` is the launcher in `%LOCALAPPDATA%\FiveM\`, **beside** `FiveM.app` (**measured**, one PC, 2026-11-28).
- `FiveM.app\` itself holds only `CitizenFX_SubProcess_game_<build>_aslr.bin` templates (**measured**, same PC). They list builds
  the client supports, not builds the PC has run, so they are never counted.
- The game process is `FiveM_b<build>_GTAProcess.exe` in `FiveM.app\data\cache\subprocess\` (**community**; on that PC the folder
  existed and was still empty because the game had never been started). FiveM.app itself is still searched for older layouts.
  **Measured** on a second PC, 2026-12-23: `FiveM_b3889_GTAProcess.exe` (811 KB) is there; the helpers beside it (`FiveM_ChromeBrowser`,
  `FiveM_DumpServer`, `FiveM_ROSLauncher`, `FiveM_ROSService`) have no extension.
- `HKCU\Software\CitizenFX\FiveM` "Last Run Location" is `...\FiveM\FiveM.app\` (**measured**, same PC). It is used only when the usual
  folder has no FiveM.
- Names seen in the running process list are remembered (**measured**), because the cache clear removes the file. A path is trusted
  only inside `%LOCALAPPDATA%\FiveM`; without one, the priority settings (by name) work and the compatibility flag (by path) waits.
- Until a game process is known, the per-program changes are blocked ("needs one game start"). Setting only the launcher would change
  nothing in game, so it is never reported as applied. Earlier versions did report that.

## Applied, and undo

"Applied" is shown only after a read-only probe finds the value on every target; part of the targets shows as "set for n of m".
Undo is offered only for a change in this tab's journal that is still in place; a value set elsewhere says so. Defender state is
unknown without administrator rights (Windows answers "N/A").

## Background cost

- A route trace that starts by itself ends after 120 rounds (about 2 minutes). One the player starts ends after 1800 rounds at the
  latest. It stops when the game is detected.
- The radar requests animation frames only while a trace is running, the Uplink view is open and motion is allowed. Measured with a
  fake-DOM count over 180 refreshes with no trace: 181 requests before, 0 after.

## "Did it help?"

Recorded FiveM sessions before and after the latest change this tab still has in place, compared with the Games tab's rule
(`lib/games/stats.js`: 2 sessions per side, 600 frames each, below 3 % is "no clear difference"). It is a comparison of different
play sessions, not a controlled test, and the page says so. Single-player GTA V sessions are excluded.

## Server endpoints

- `GET /info.json` on the connect endpoint is what the client itself fetches (documented, server proxy page).
- `dynamic.json` and `players.json` exist on every server (documented as URLs that should load in a browser; fields are
  **community**: `hostname`, `clients`, `sv_maxclients`, `gametype`, `mapname`). Fields are read defensively; a missing field
  is "not reported", never zero.
- Default game port is 30120, TCP and UDP (documented).
- A UDP latency query to the game port is **not confirmed** in any source we found, so there is no UDP column. TCP connect
  to the HTTP endpoint and ICMP to the host are both **measured** and are labelled as exactly that.

## Join codes

`cfx.re/join/<code>` resolves through `https://servers-frontend.fivem.net/api/servers/single/<code>` (already used by the app;
**community**, undocumented API). The tab says "could not resolve" on any failure and never invents an address. Direct
`host:port` and `http(s)://host:port` always work.

## In-game tools the tab points to

Documented console commands (<https://docs.fivem.net/docs/client-manual/console-commands/>): `cl_drawperf` (FPS, ping,
packet loss, CPU, GPU), `netgraph` and `net_statsFile` (developer mode), `resmon`, `strdbg`. The tab may tell the user to
type them; it does not toggle them.

## Cache (`%LOCALAPPDATA%\FiveM\FiveM.app\data`)

**Community** (hosting guides agree; no official page). Safe to clear with FiveM closed: `cache\browser`, `cache\subprocess`,
`server-cache-priv`, `nui-storage`, and the contents of `server-cache` except its `game` folder. **Never cleared:**
`cache\game` and `server-cache\game` (multi-GB GTA assets; clearing forces a 4 to 8 GB re-download). The first launch after a
clear is slower. No FPS gain is claimed. Clearing is done through Cleanup's target list, not here.

## Graphics (`%APPDATA%\CitizenFX\gta5_settings.xml`)

No official documentation (community only). The tab edits only keys that already exist in the user's file, writes through a
temp file, verifies, and journals the original bytes. Value ranges come from the file's own current values and the in-game
menu, never from invented tables. Keys the old defs listed but the file does not contain are not created.

## Client tweaks

| Id | Verdict | Why |
|---|---|---|
| `fivem-priority` | kept (community) | IFEO `PerfOptions\CpuPriorityClass` is a widely used Windows mechanism, but no Microsoft page documents these values (not verified); the FiveM benefit is community-reported. Restore deletes the value. The CPU & Memory tab can set the same value, so this tab refuses to overwrite a different one (`owned-elsewhere`). |
| `fivem-io-priority` | kept (community) | IFEO `IoPriority`. Restore deletes the value. |
| `fivem-fso` | kept (documented) | AppCompat flag `DISABLEDXMAXIMIZEDWINDOWEDMODE`; restore removes it. |
| `fivem-gamebar` | kept (documented) | Game DVR off for this user. Original values journaled. |
| `fivem-defender` | kept, opt-in | Defender exclusion for the FiveM folder. Security trade-off stated; failure is reported, not hidden. |
| `fivem-hang-fix` | retired | Global hung-app timeouts, not FiveM-specific, no evidence. |
| `fivem-network`, `-mmcss`, `-vm`, `-gpu` | retired (already) | See `docs/TWEAK_EVIDENCE.md`. |
| `fivem-auto-opti`, `-disable-update-checks` | retired | Never did anything. |
| `fivem-commandline` | retired | Overwrote the user's `commandline.txt`; arguments unverified. |
| `-streaming-mem`, `-worker-threads`, `-preload-ipl`, `-reduce-draw-distance`, `-disable-crash-reporter`, `-disable-anticheat-upload` | retired | Keys not read by FiveM (see above). |
| `fivem-power-plan`, `fivem-mouse-accel` | moved | Not FiveM-specific; other tabs own them. |

Changes made by the old tab stay restorable (Client view, "Made by the old tab").

## Route and verdict rules (measured)

- Hops come from TTL-limited ICMP echo. Many routers rate-limit or ignore TTL-expired replies. **Loss counts only if it
  persists at every later hop and at the endpoint**; loss at one middle hop that clears further on is ICMP rate limiting and
  is never reported as packet loss.
- A hop's segment is classified by address: private (RFC 1918) hops before the first public address are "your network";
  CGNAT `100.64/10` and the first two public hops are "your ISP"; the rest "transit"; the final hop "server".
- A hop that never answers is shown as hidden, not as a fault.
- The verdict is a fixed list in `lib/fivem/route-verdict.js`; each carries the numbers it was derived from.

## Hitch attribution (measured)

A hitch is a one-second bin whose worst frame is far above the session median. The cause is named only when recorded
telemetry within two seconds supports it (GPU or CPU near saturation, VRAM full, RAM pressure, clock or thermal drop);
otherwise it is "unknown". Network events are listed beside frame hitches and never blamed for them.

## Graphics step ranges (corrected)

Rockstar's command-line list (<https://support.rockstargames.com/articles/2VjbVziQCiTiiVhDbmnexc/full-list-of-command-line-parameters-for-grand-theft-auto-v-on-PC>, **documented**) gives texture and shader 0-2, particle 0-2, reflection and postFX 0-3. A real `gta5_settings.xml` seen on a test PC (**measured**) holds TextureQuality 2, ShaderQuality 2, ParticleQuality 2, ReflectionQuality 3, PostFX 3, ShadowQuality 3, Tessellation 3, MSAA 4. The editor therefore offers texture/shader/particle 0-2 (step 0 is the game's "Normal"), reflection/postFX/shadow/grass 0-3, water 0-1. A value outside these that the file already has is kept and shown as custom, never rewritten. The Quality preset only raises settings, never lowers them. VRAM to texture step is a conservative community estimate (>= 6 GB very high, >= 3 GB high), not a measurement.

## Server info that is hidden

A server can answer every info request with "Nope." (`sv_requestParanoia` 2 or higher, <https://docs.fivem.net/docs/server-manual/server-commands/>, **documented**). When the game port still accepts a TCP connection the tab shows the server as online with "hides its player count" instead of unreachable.

## Probing rules

The route trace and the HTTP probes never start by themselves while FiveM runs, and the session starting stops a running trace; pressing Start trace is an explicit override.

## The tab rework (2026-12-22)

Six views: Overview, Performance, Graphics, Connection, Mods, Repair. What each claim rests on:

| What the tab says or changes | Basis |
|---|---|
| Launch steps and their durations | Milestone lines in CitizenFX logs (`lib/fivem/launches.js`). A missing line means the step is not drawn. Menu time (game ready, no connection yet) is shown but not counted as load time |
| How a run ended | A crash file written at the end of the run, a refusal line, or "no crash recorded". Logs have no quit marker, so a clean exit is never claimed |
| "Your processor / graphics card sets the frame rate" | PresentMon CPU and GPU busy time of a recorded session of at least two minutes, judged by the rules in `lib/session-recorder.js` `advice` |
| Log findings | Line types taken from real logs (`lib/fivem/signatures.js`). Account ids, names, addresses and the Windows user name are scrubbed before anything is stored or shown |
| `str_maxVehicleTextureRes` (1024), `...Rgba` (512), `vid_budgetScale` (0; budget x (1 + v/12)) | citizenfx/fivem source |
| "Lower CPU load" / "lower GPU load" presets | They can only lower a value |
| Power throttling off, windowed-game optimisation | The same Windows changes as the Games tab (`docs/GAMES_EVIDENCE.md`); no FiveM-specific gain was measured |
| Turning a mod off | The file is moved to `JylliTool-disabled` next to `FiveM.app`, never deleted or overwritten; refused while FiveM runs |

Not added, because no gain is proven or the evidence disagrees: `nui_useInProcessGpu` (docs and source give different defaults), an audio limiter, `net_maxMtu`, `SavedBuildNumber`.

## FOV changer

Flawless Widescreen 1.0.15 (Hayden, 2014) runs hidden as the engine; the GTA V script is WSGF's with a Jylli block at the end.
`lib/fivem/fov/limits.js` is the only list of sliders, ranges, defaults, downloads and the consent version. These are changes to
the running game's memory, not to files or Windows, so they are not in the change journal: switching off puts the game's code back.

| What the view says or does | Basis |
|---|---|
| "This changes FiveM while it runs" | The script scans the game's code and writes into it (`GTAV.lua` `Enable_Inject`) |
| "FiveM or a server can ban you for it" | A search result quotes FiveM's ban FAQ as detecting external programs that inject into the client; the page returned 404 on 2026-12-26, so it was not read. No official rule on FOV tools was found either way. Not verified, and stated as a risk, never as safe |
| Third person is separate and off | The team's own guide: most servers ban for it |
| Download | Official portable x64 zip over https, SHA-256 pinned. Its exe and DLLs were byte-identical to an installed 1.0.15 |
| No self-update | Script updates travel over plain http into a program running as administrator: every check is off in `settings.xml`, and no connection was seen in the probe |
| Files | Admin-only folder `%ProgramData%\JylliTool\fov`; every exe, dll, lua and fws is re-hashed before a start |
| Visual C++ 2010 | 64-bit program and 32-bit assembler helper, so both; run only with a valid Microsoft signature |
| Licence | Free to use and redistribute with its notice (`assets/fov/licences`). It is downloaded, not shipped (its `bass.dll` is free for non-commercial use only). **Open:** scripts belong to their authors; permission to ship the modified GTA V script has not been asked |
| Not done, on purpose | No renaming, disguising or Defender exclusion: nothing hides it from anti-cheat |

**In game:** 2026-12-26, one PC (build 3889): set up in the running app, and the player reported that it works. Stand-in
program only for: "not supported", stale-controller switch-off, removal. Not reported one by one: off and quit putting the view
back, third person, black bar removal, a PC without Visual C++ 2010. See `docs/FIVEM_PROBES.md` "FOV changer".

Reported by the player the same day: it cannot be switched on in the middle of a game. The view tells the player to close FiveM first.
