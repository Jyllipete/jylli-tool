# GPU tab: evidence

What the GPU tab may show or change, and why. The same rule as the other rebuilt tabs: unverified = not shipped, and a value nobody measured prints "–", never 0.
Code: `lib/gpu/` (engine), `js/gpu/` (page), `css/gpu.css`, LANG group `gpu2`. Tests: `test/gpu-*.test.js`. Preview: `npm run preview -- --gpu [--gp-state nvidia|hybrid|hot|amd|first|fail|norec|crashes] [--gp-full]`.

The page answers three questions: what holds the card back, what to change, and did it help. Six views: Overview, Switches, Speed & power, Per game, Monitors, History.

## What can hold it back (`lib/gpu/limits.js` is the only list)

A row is `clear` only when the value was read. Without the reading it is `unknown`.

| row | read from |
|---|---|
| driver | driver date (`driver-old` at 180 days), Microsoft Basic Display |
| crashes | System log, provider `Display`, event 4101 ("display driver stopped responding and has recovered"), last 30 days |
| heat, power, PCIe link | live frames with load >= 60 %, otherwise the last speed check. These only show while the card works |
| video memory | live memory counters |
| Resizable BAR | NVIDIA only, BAR1 against framebuffer size |
| hardware scheduling | the running state from Windows (below) |
| refresh rate | monitor modes from Windows; not judged in a remote session |
| right card for games | two-chip PCs only: each game's Windows graphics preference |
| recording | NVENC / video encode engine busy, or background recording switched on (reported as a choice) |
| idle clocks | under 15 % load, clock at or above 70 % of maximum in 80 % of those frames |

## In your games
`lib/session-recorder.js` `advice()` on recorded sessions says per game whether the card, the processor or a frame cap set the frame rate. No recordings = an empty state, never a guess.

## Switches (`lib/gpu/catalog.js` is the only list)

| id | read back from | why it is here |
|---|---|---|
| gpu-hwsch / gpu-hags-off | `HKLM\...\GraphicsDrivers\HwSchMode` 2 / 1, shown as one row: Default, On, Off | Documented Windows setting (WDDM 2.7). Frame generation needs it. "Off" is Premium, as before. |
| msi-mode | `MSISupported = 1` on every display-class PCI device | Documented interrupt property; only graphics adapters are touched. Needs a restart. |
| disable-mpo | `Dwm\OverlayTestMode = 5` | Known workaround for multi-monitor flicker; Windows 11 24H2 also needs `OverlayMinFPS = 0` (set by the tweak). |
| vrr-borderless | `DirectXUserGlobalSettings` contains `VRROptimizeEnable=1` and `SwapEffectUpgradeEnable=1` | Windows "Optimizations for windowed games" / VRR. Merged into the existing string, never overwritten. |
| gpu-per-app-preference | state is per program; see Per game | Windows per-app GPU setting `GpuPreference`. |
| tdr-delay | `TdrDelay >= 10` | Documented TDR registry value. |
| 9 retired NVIDIA / AMD / HDCP ids | not probed | Retired in `RETIRED_TWEAKS` (see `TWEAK_EVIDENCE.md`). Listed only when applied, so they can be put back. |

Whether scheduling is running comes from `D3DKMTQueryAdapterInfo` type 70 (`KMTQAITYPE_WDDM_2_7_CAPS` in `d3dkmthk.h`): supported, enabled, enabled by default. Read-only. A difference between the registry value and the running state reads as "waiting for a restart".

## NVIDIA driver settings (`lib/gpu/nvdrs.js` is the only list)

NVAPI's profile store (DRS), the store NVIDIA Control Panel edits. Function ids, struct layouts, setting ids and values come from NVIDIA's public MIT-licensed headers (github.com/NVIDIA/nvapi). Only these ids and values can be written.

| key | setting id | scope | values offered |
|---|---|---|---|
| shaderCache | `0x00AC8497` | all games | default, 10 GB, 100 GB, unlimited |
| powerMode | `0x1057EB71` | all games (caution), one game | default, optimal, adaptive, maximum performance |
| textureQuality | `0x00CE2691` | all games | default, high quality, quality, performance, high performance |
| frameCap | `0x10835002` | one game | default, off, 30 to 1000 FPS |
| dlssModel | `0x10E41DF3` with `0x10E41E01 = 1` | one game | default, latest |

- Per-game writes are Premium. Writes for all games are free.
- A write is: read, write, save, read back in a new session. A value that does not read back is reported as not verified.
- Journal kind `nvidia-drs`: undo puts the old value back, or removes the setting if there was none. A game profile is removed only if Jylli created it and it is empty.
- A program is used only when `lib/games` picked, learned or knows the executable. No guessing.
- Not offered: low latency mode, Smooth Motion and per-game Resizable BAR are not in the public header. No overclocking, fan curves or voltage.
- AMD and Intel: no driver settings; the page says why. Everything else works.

## Per game (`lib/gpu/games.js`)
Card choice writes `HKCU\Software\Microsoft\DirectX\UserGpuPreferences`, one value per program: only the `GpuPreference` part is set or removed, other options stay. Offered only when the PC has two graphics chips. Journaled and read back.

## Speed check (`lib/gpu/speedtest.js`, result version 2)

About 40 s of shader load on a canvas in the page: calibrate 2.5 s, burst 5 s, hold 14 s, then three repeats of 6 s. It is not a game benchmark and its numbers mean nothing against another PC.
- **Speed**: median of the three repeats. Noise floor 2 %, or the run's own spread when larger (`lib/auto-opti/bench.js`).
- **Held speed**: settled speed as a share of the first seconds. Floor 3 points.
- Stops at core 87 °C or hotspot 100 °C, when the tab is hidden, when a game starts or on Cancel. A stopped run saves nothing.
- Only results of the same test version on the same card are compared. The last 10 are kept and any can be the baseline.

## Power finder (`lib/gpu/sweep.js`, Premium, desktop NVIDIA)

The speed check's load (burst 2 s, hold 6 s, repeats 5 s) at five limits from the driver's minimum to its default, default first and repeated last, so six steps and about 3 minutes.
- Never above the default. Nothing is journaled: every limit is temporary.
- Its own marker file (`jt_gpu_sweep.json`) is written before the first change and removed only once the old limit reads back. The next start restores it after a crash, also when "keep my power limit" is on.
- Result `drift`: the two default runs differ by more than 4 %. Nothing is suggested.
- Result `not-reached`: the test never drew 92 % of the default and was not power limited, so a lower limit could still cost speed in a game. Nothing is suggested.
- Result `keep-default`: every lower limit cost more than the noise.
- Result `save`: the lowest limit, going down from the default without a gap, whose speed is within noise.
- Stops on heat, a game starting, a hidden tab, a lost page or Cancel, and restores the limit it found.

## Live readings

| reading | source | ceiling |
|---|---|---|
| load | NVIDIA `utilization.gpu`; every vendor: the `GPU Engine` 3D / compute counters of the chosen adapter | 100 % |
| clock | `nvidia-smi clocks.gr` | `clocks.max.gr` |
| power | `power.draw` or the sensor bridge | `enforced.power.limit` |
| temperature | `temperature.gpu` or the sensor bridge | driver's "GPU Slowdown Temp" |
| video memory | `nvidia-smi memory.used`, else `GPU Adapter Memory` | `memory.total` or the reported size |

Adapters are matched by LUID, so two chips never mix readings. The poller stops without a heartbeat (45 s), while the tab is hidden and while a game runs.
What limited the card each second comes from NVML clock-event reason bits (`lib/gpu/limiter.js`). Without them (AMD, Intel, old drivers) it is "unknown" unless the card is fully used or hot.

## Findings (`lib/gpu/findings.js` is the only list)

Every threshold is a named constant there. New in this rebuild: `driver-resets`, `record-background`, `recording-now`, `idle-clocks`. Left out on purpose: a static "PCIe width too low" (width drops at idle) and anything about overclocking.

## Display refresh

Only modes Windows lists for the monitor at the current resolution are offered. Test, apply for the session, ask, then persist and journal (`gpu2:display:<device>`, kind `display-mode`) or put the old rate back. No answer for 15 seconds = back. Refused in a remote session.

## Power limit
Unchanged: `lib/gpu-power-limit.js` (desktop NVIDIA only, integer watts inside the driver's range, above default needs a confirmation, read back after the write, thermal guard, restored on quit unless "keep", crash recovery).

## Open: not verified on real hardware (2026-12-22)
Checked with unit tests and the browser preview (made-up PC, fake driver, no graphics load). Read-only NVAPI and Windows reads were tried on one RTX 5070, driver 621.24.
- No driver setting has been written on a real card. Each one must be applied, seen in NVIDIA Control Panel and undone before release; one that cannot be confirmed is removed.
- `dlssModel` does not show in NVIDIA Control Panel (NVIDIA App has it). Confirm it another way or remove it.
- The speed check's run-to-run noise on real hardware, and a full power finder run, cancel and crash recovery.
- AMD, Intel and laptops with two graphics chips.
- The effect of any setting inside a game.
