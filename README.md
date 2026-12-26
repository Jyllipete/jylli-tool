<h1 align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset=".github/readme/hero-still-en-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset=".github/readme/hero-still-en-light.webp">
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-en-dark.webp">
    <img src=".github/readme/hero-en-light.webp" width="100%" alt="Jylli Tool. Proof, not promises. Windows tuning for gamers that measures, verifies and undoes. The window cycles through Home, Auto-Optimize, Latency, FiveM and BIOS.">
  </picture>
</h1>

<p align="center">
  <b><a href="https://github.com/Jyllipete/jylli-tool/releases/latest/download/Jylli-Tool-Installer.exe">Download for Windows</a></b>
  &nbsp;·&nbsp; <a href="https://jyllitool.netlify.app/demo/">Try it in your browser</a>
  &nbsp;·&nbsp; <a href="https://discord.gg/jylligraffat">Discord</a>
  &nbsp;·&nbsp; <a href="README.fi.md">Suomeksi</a>
</p>

<p align="center">
  <a href="https://github.com/Jyllipete/jylli-tool/releases/latest"><img src="https://img.shields.io/github/v/release/Jyllipete/jylli-tool?style=flat-square&label=release&color=8B7CF6&labelColor=16141F" alt="Latest release"></a>
  <a href="https://github.com/Jyllipete/jylli-tool/releases"><img src="https://img.shields.io/github/downloads/Jyllipete/jylli-tool/total?style=flat-square&label=downloads&color=8B7CF6&labelColor=16141F" alt="Total downloads"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-8B7CF6?style=flat-square&labelColor=16141F" alt="Windows 10 and 11">
  <img src="https://img.shields.io/badge/languages-EN%20%2B%20FI-8B7CF6?style=flat-square&labelColor=16141F" alt="English and Finnish">
</p>

Jylli Tool looks at your own PC, tells you what it finds, and changes only what you agree to. It reads each setting back to check that Windows really accepted it, and keeps the earlier value so you can put it back.

It makes no promise about how many frames you will gain. That depends on your machine, so the app measures your machine.

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/loop-en-dark.webp">
  <img src=".github/readme/loop-en-light.webp" width="100%" alt="A loop of four steps: measure what the PC is doing, change after seeing the list, verify by reading the setting back, and undo from the change journal. Then measure again.">
</picture>

## Auto-Optimize

One scan, one verdict in plain words, one button. You see every step before it runs, a restore point is made first, and you can test performance before and after.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset=".github/readme/auto-still-en-dark.webp">
  <source media="(prefers-reduced-motion: reduce)" srcset=".github/readme/auto-still-en-light.webp">
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/auto-en-dark.webp">
  <img src=".github/readme/auto-en-light.webp" width="100%" alt="Auto-Optimize: it scans the PC, finds a monitor running at 60 Hz among other things, measures, applies the changes and shows a before and after table.">
</picture>

Auto-Optimize is free. Premium adds live tuning while you play, fitted game settings and Maximum mode.

## Ask your PC a question

### What limits my frame rate?

Pulse reads every frame and says whether the processor or the graphics card is the limit. The GPU tab names what holds the card back.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/q-fps-en-dark.webp">
  <img src=".github/readme/q-fps-en-light.webp" width="100%" alt="Pulse during a game: score, average and 1% low frame rate, a frame-time graph and the limiter reading GPU-bound.">
</picture>

### Which driver causes the stutter?

The Latency tab traces how long each Windows driver holds up the processor, and names the longest one. Record a session, change one thing, compare.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/q-driver-en-dark.webp">
  <img src=".github/readme/q-driver-en-light.webp" width="100%" alt="Latency tab naming the NVIDIA graphics driver as the cause, with its longest stall in milliseconds on a timeline.">
</picture>

### Why did FiveM run badly?

It reads your own FiveM logs and recordings: how long each phase of the last launch took, what limited the frame rate and what to do next.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/q-fivem-en-dark.webp">
  <img src=".github/readme/q-fivem-en-light.webp" width="100%" alt="FiveM overview: the processor sets the frame rate, the last run broken into phases, and an ignored graphics mod to fix.">
</picture>

### What did Windows add that I never asked for?

The Debloater shows what is installed, what nothing on your PC uses, and what it costs in memory, disk and wake-ups.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/q-windows-en-dark.webp">
  <img src=".github/readme/q-windows-en-light.webp" width="100%" alt="Debloater listing removable extras with their memory use, disk use and number of wake-ups in a day.">
</picture>

### Did my BIOS change take effect?

A guided BIOS visit gives you a list, you restart, and the app reads everything again to show what actually changed.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/q-bios-en-dark.webp">
  <img src=".github/readme/q-bios-en-light.webp" width="100%" alt="BIOS tab confirming the changes took effect, with a map of the motherboard, memory slots and firmware details.">
</picture>

### Did that change help or hurt?

Replay keeps your game sessions and warns when a game gets noticeably slower, saying what changed in between.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/q-replay-en-dark.webp">
  <img src=".github/readme/q-replay-en-light.webp" width="100%" alt="Replay warning that Counter-Strike 2 got slower after a graphics driver change, and noting that FiveM got faster.">
</picture>

<sub>Pictures show the real interface running on made-up sample PCs. Your numbers will be your own.</sub>

## The whole app

Five sections plus Premium, Personalize and Settings, 27 pages. **Free** pages work in full. **Free+** pages work for free and have extra Premium tools. **Premium** pages need Premium.

<details>
<summary><b>See all 27 pages</b></summary>

| Section | Page | Plan | What it does |
|---|---|---|---|
| Home | Home | Free | Health, tuned and protected score, and the next thing worth doing |
| Premium | Premium | Free | Every Premium feature, its state and a button to the place it lives |
| Optimize | Windows | Free | Windows switches by goal, with what changed outside the app |
| Optimize | CPU & Memory | Free+ | What can hold the PC back, speed check. Premium: per game, core power |
| Optimize | GPU | Free+ | Card limits, NVIDIA driver settings. Premium: power finder, per game |
| Optimize | Power | Free+ | Plans, sleep, battery, live draw. Premium: performance plan, PCIe |
| Optimize | Network | Free | Route check, adapter and DNS switches |
| Gaming | Competitive Mode | Free+ | One game: graphics levels put back after, stutter guard, changes measured on your PC |
| Gaming | Pulse | Premium | Frame-by-frame view and a boost that reverts when the game closes |
| Gaming | Replay | Free | Recorded sessions and slower-game warnings |
| Gaming | Latency | Premium | Which driver stalls the PC |
| Gaming | Games | Free+ | Your library of installed games. Premium: per-game changes |
| Gaming | Apps | Free+ | What background programs cost while you play |
| Gaming | FiveM | Premium | Launch analysis, graphics, connection, mods, repair |
| Clean | Cleanup | Free+ | Safe-first cleanup. Premium: autopilot and space explorers |
| Clean | Debloater | Free+ | Remove unused extras. Premium: watches for their return |
| Clean | Startup | Free+ | What starts with Windows and what it costs at boot |
| Personalize | Personalize | Free+ | Windows glass, colours and wallpaper. Premium: your own themes |
| System | Diagnostics | Free | Checkup, incident timeline, likely cause |
| System | Fixes | Free | One-off repairs with a check of whether you need them |
| System | Processes | Free+ | End and resume programs. Premium: freeze |
| System | Devices | Free | Mice, keyboards, screens and polling rate |
| System | BIOS | Free+ | Board map and settings. Premium: guided visit, memory check |
| System | Scheduler | Premium | Maintenance routines that skip game time |
| System | Restore points | Free | What each restore point covers |
| System | History | Free | Every change, with undo |
| Settings | Settings | Free | Search, backup, 9 themes in dark and light |

</details>

## Trust

**What it changes.** Windows settings, services, startup entries, power plans, driver profile settings and game config files, each only when you choose it. It also removes files and apps when you ask it to.

**What it does to games.** It does not inject into game processes, hook them or read their memory. Frame times come from [PresentMon](https://github.com/GameTechDev/PresentMon), which reads Windows' own event tracing. No anti-cheat vendor has reviewed or approved Jylli Tool.

**Life of a change:**

```mermaid
flowchart LR
  A[You pick a change] --> B{Risky?}
  B -- yes --> C[Restore point<br/>required]
  B -- no --> D[Old value saved<br/>to the journal]
  C -- created --> D
  C -- failed --> X[Nothing changes]
  D --> E[Apply]
  E --> F[Read back<br/>from Windows]
  F --> G[History: undo]
```

- **Restore points.** A riskier change needs a restore point no older than 6 hours (30 minutes if it lowers a Windows protection). If one cannot be made, nothing changes. Auto-Optimize makes one before it starts.
- **Undo has limits.** Deleted files, removed programs and some one-off repairs cannot be reversed. The app says so before you confirm.
- **Administrator rights.** The app asks for them because Windows only lets administrators change these settings.
- **Privacy.** Anonymous usage statistics are **off** unless you turn them on. Signing in tells our server your Discord identity and plan. Bug reports and support bundles leave your PC only when you send them. Discord Rich Presence is on by default and can be turned off in Settings.
- **Unsigned installer.** The installer is not code-signed, so Windows SmartScreen may warn you. Choose **More info**, then **Run anyway**, only if you downloaded it from this repository.

**Evidence.** Each area has a file saying why it does what it does, what was checked on a real PC, and what was **not**:

[Tweaks](docs/TWEAK_EVIDENCE.md) · [Auto-Optimize](docs/AUTO_OPTI_EVIDENCE.md) · [Tuner](docs/TUNER_EVIDENCE.md) · [Pulse](docs/PULSE_EVIDENCE.md) · [Latency](docs/LATENCY_EVIDENCE.md) · [GPU](docs/GPU_EVIDENCE.md) · [CPU & Memory](docs/CPUMEM_EVIDENCE.md) · [BIOS](docs/BIOS_EVIDENCE.md) · [FiveM](docs/FIVEM_EVIDENCE.md) · [Debloater](docs/DEBLOAT_EVIDENCE.md) · [Network](docs/NETWORK_EVIDENCE.md) · [Restore](docs/RESTORE_EVIDENCE.md) · [all docs](docs/Home.md)

## Free and Premium

| | Free | Premium, 10 € once |
|---|:---:|:---:|
| Auto-Optimize (safe mode) | ✓ | ✓ |
| Windows, Network, Replay, Diagnostics, Fixes, Restore points, History | ✓ | ✓ |
| Cleanup, Debloater, Startup, CPU & Memory, GPU, Power, BIOS overview | ✓ | ✓ |
| Pulse with 13 game presets, Latency, FiveM, Scheduler | | ✓ |
| Maximum mode, live tuning, per-game settings, guided BIOS visit | | ✓ |

Every Premium feature has its own mark in the app, and the Premium page lists them all with their state.

A one-time payment with lifetime updates, by PayPal or Paysafecard. The licence is sent to you on Discord within 24 hours. **[Get Premium](https://jyllitool.netlify.app/buy.html)**

## Install

1. **[Download the installer](https://github.com/Jyllipete/jylli-tool/releases/latest/download/Jylli-Tool-Installer.exe)** and run it. ([Plain setup program](https://github.com/Jyllipete/jylli-tool/releases/latest/download/Jylli-Tool-Setup.exe), if you prefer.)
2. If SmartScreen appears, see **Unsigned installer** above.
3. Open Jylli Tool and allow administrator rights.
4. **Sign in with Discord.** You need to be a member of the [Jylli Discord server](https://discord.gg/jylligraffat), also for the free plan. You sign in on discord.com; the app never sees your password.

**Needs:** 64-bit Windows 10 (21H2 or newer) or Windows 11.
**Updates:** the app tells you when a new version is out and you choose when to download it.
**Uninstall:** from Windows Settings > Apps. Uninstalling does **not** reverse changes made to Windows, so undo those first in **System > History**.

## FAQ

<details>
<summary><b>Will it get me banned?</b></summary>
<br>
It changes Windows and game settings files and does not inject into games. No anti-cheat vendor has approved it, and every game sets its own rules. FiveM servers in particular may have rules of their own about mods.
</details>

<details>
<summary><b>How much FPS will I gain?</b></summary>
<br>
We do not know in advance. A PC held back by a 60 Hz setting or a full drive can change a lot; a well set-up one may barely change. Use the before and after test.
</details>

<details>
<summary><b>My antivirus warns about it.</b></summary>
<br>
The app is unsigned, runs as administrator and reads hardware sensors, which some antivirus tools treat with suspicion. Download only from this repository's releases, and do not ignore a warning on a file from anywhere else.
</details>

<details>
<summary><b>Does it work offline?</b></summary>
<br>
You need a connection to sign in. After that a valid session keeps the app usable if the network is down.
</details>

<details>
<summary><b>Something broke. What now?</b></summary>
<br>
Open <b>System > History</b> and undo the change, or return to a restore point in <b>System > Restore points</b>. Then open a ticket in Discord; <b>Settings > Privacy > Support bundle</b> gathers what is needed and shows it to you before it is sent.
</details>

## Under the hood

An Electron app. The interface has no direct access to the system: it asks the main process, which calls small engines that each own one area.

```mermaid
flowchart LR
  UI[Interface<br/>js, css] <-- preload bridge --> M[Main process<br/>main.js]
  M --> E[Engines<br/>lib/area]
  E --> W[Windows<br/>PowerShell, APIs]
  E --> P[PresentMon,<br/>sensor helper]
  E --> J[(Change journal)]
```

| Path | What is there |
|---|---|
| `lib/` | Engines: one folder per area, with its catalog of allowed changes |
| `js/`, `css/` | Interface, English and Finnish strings in `js/lang/` |
| `test/` | Tests, run with Node's test runner |
| `docs/` | Evidence files and decisions |
| `tools/` | Preview harness, installer, release and README tooling |

```powershell
npm install
```
```powershell
npm test
```
```powershell
npm run check
```
```powershell
npm run preview -- --home
```

`npm run preview` draws the real pages on a sample PC without touching your system. `npm run readme` rebuilds the pictures on this page.

## Support and licence

Questions and bug reports: [Discord](https://discord.gg/jylligraffat) or [issues](https://github.com/Jyllipete/jylli-tool/issues).

The source is public so it can be read. This repository has no open-source licence: **all rights reserved**. Jylli Tool is not affiliated with or endorsed by Microsoft, NVIDIA, AMD, Intel, Rockstar Games, Cfx.re or Discord.

<p align="center"><sub>Made in Finland.</sub></p>
