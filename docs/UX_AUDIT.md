# UX audit: using Jylli Tool as Sam

Audited 2026-12-23, v1.6.6 (branch `redesign`, 4df1fd6). Phase 1 of the Sam work; the plan is in `UX_PLAN.md`.

## How this was done

- **Real app**, run from source with a separate test profile, without administrator rights unless a section says otherwise. Real mouse and keyboard events, a screenshot of every screen (`preview-out/ux-audit/`, not committed).
- **Preview** (`tools/ui-preview`) for states that could not be reached safely on this PC. Those rows say *preview*.
- Nothing that applies, cleans, removes, repairs, restarts, sends or buys was clicked. Those are marked **NE** (not executed) and judged from the screen and the code.
- Honest limit: I had read parts of `js/tours.js`, `js/routes.js` and the UI inventory while planning, so Sam's guesses are written from the screen but not by someone who has never seen the code.

**Confident?** Yes / Guide (needs guidance) / Stuck (scared or stuck). **Sev.** B = Blocker, M = Major, m = Minor.

## Totals

139 items (plus 4 notes for administrator rights). Sam would act confidently on 9, need guidance on 70, and be scared or stuck on 57. Severity: 14 blockers, 74 major, 42 minor.

## 1. First launch (real app)

| # | Item | Sam thinks | Actually | Conf. | What causes the problem | If wrong / undo | Sev. |
|---|---|---|---|---|---|---|---|
| F1 | Language picker | Pick Suomi or English | Same | Yes | None | Change later in Settings | – |
| F2 | Loading screen "Reading your PC" | The computer is being examined | Hardware and OS scan | Guide | CPU name shows scrambled letters mid-animation; GPU, VRAM, BIOS, NVMe, threads | Nothing to get wrong | m |
| F3 | "This PC is slow to answer… Continue now" | Something is broken | The scan is still running | Stuck | "slow to answer", no word on what Continue skips | Harmless | M |
| F4 | "May we restart as administrator?" | The app wants power over my computer | Relaunches elevated through a Windows prompt | Stuck | "administrator" unexplained, no reason given ("Your answers are kept." only); Restart, Continue with limited access, Begin and Later compete | Declining leaves half the app refusing changes, which Sam is not told | B |
| F5 | "Quiet chimes" | A bell setting? | Onboarding sound | Guide | "chimes" | Harmless | m |
| F6 | Q1 What do you use this PC for | Easy | Sets profile | Yes | None | Changeable | – |
| F7 | Q2 Games | Nothing to pick, is it broken? | Game scan still running | Guide | "Still checking, about a minute." with empty grid and Continue enabled | Games missed from setup | M |
| F8 | Side rail "Preparing your suite" | Things failed | Progress of background checks | Stuck | "Needs a look", "Skipped", "Needs administrator access", "Restore point Skipped" in the margin of a question page | Nothing Sam can do there | M |
| F9 | Q3 priorities | Pick what matters | Sets goals | Guide | "Low latency" | Changeable | m |
| F10 | Q4 Safe / Balanced / Expert | Which am I? | Sets how bold suggestions are | Guide | No "recommended" mark; preselection is hard to see | Expert gives riskier suggestions; changeable in Settings | M |
| F11 | "Your PC" summary | A verdict on my computer | Hardware tier and state | Guide | "Considerations", "High-end hardware", "Still checking" | None | m |
| F12 | Suggested first moves | If I press Keep, do these happen now? | Saves a to-do list, applies nothing | Stuck | "Keep these 3 as my first moves"; "Run Auto-Optimize", "Apply the essentials", "Tune your games", "Quiet the startup", "at boot" | Nothing applied (says so in small text) | M |
| F13 | Ready screen | Done, but something is wrong | Summary | Guide | "Needs administrator access" listed as a result | None | m |
| F14 | Home tour, step 1 "Everything in five places" | Five places (lists four) | Navigation intro | Guide | Lists 4 sections; "Ctrl K", "tweak" | Skippable | M |
| F15 | Home tour, step 3 score | Some grade | Health score | Guide | "Health, Tuned or Protected" unexplained; no "why should I care" | – | m |
| F16 | First launch as administrator makes a restore point without asking (NE; code) | – | Creates a Windows restore point | Guide | No announcement | Harmless to the PC, but Sam was not told | m |
| F17 | Discord sign-in | See D1 | Required to use the app | Stuck | See D1 | – | B |

## 2. Window frame, on every screen

| # | Item | Sam thinks | Actually | Conf. | What causes the problem | If wrong / undo | Sev. |
|---|---|---|---|---|---|---|---|
| S1 | "NOT ADMIN" badge | I did something wrong | Running without elevation | Stuck | Warning triangle, amber, jargon, permanent | Sam may click and restart without knowing why | M |
| S2 | "Search or jump to… Ctrl K" | A search box | Command palette | Guide | "jump to", "Ctrl K" | Harmless | m |
| S3 | "Idle" pill | The app is asleep | No task running | Guide | "Idle" | Harmless | m |
| S4 | "⋯" menu | More stuff | What's New, Report Bug, Activity log | Guide | Help and support hidden behind dots | Harmless | M |
| S5 | Red or amber dot on Home, and a dot in the top-right corner | Something is urgently wrong | The Home dot means the score is below 70; the corner dot shows admin state | Stuck | Unlabelled dots; a brand-new PC gets a red one | – | M |
| S6 | Sidebar Home / Optimize / Gaming / Clean / System | Mostly clear | 5 sections, 22 tabs | Guide | "Optimize", "System" do not say what Sam gets | Harmless | m |
| S7 | Status bar "CPU 13% RAM 37% GPU 10%" | Scores? | Live load | Guide | CPU, RAM, GPU | Harmless | m |
| S8 | "Activity log" | A diary? | Raw output log, opens with "✗ NOT running as Administrator … will fail" | Stuck | Raw text, red cross, "registry" | Read-only | M |
| S9 | Circled "?" at page top | Help | Replays the tour | Guide | No label; this is the only visible way to replay | Harmless | m |
| S10 | "Collapse" | Close the app? | Narrows the sidebar | Guide | "Collapse" | Reversible | m |

## 3. Home (real app)

| # | Item | Sam thinks | Actually | Conf. | What causes the problem | If wrong / undo | Sev. |
|---|---|---|---|---|---|---|---|
| H1 | "You are not protected yet", 15/100 in red, zeros | My new computer is in danger or broken | No restore point, no checkup run yet | Stuck | Alarm wording and red on a healthy new PC | Sam gives up or presses anything | B |
| H2 | "6 things can be better" (first launch said 4 things) | Which number is right? | Different counts from different sources | Guide | Numbers disagree | – | m |
| H3 | "Why this number" drawer | Explanation | Score breakdown | Guide | "Vitals checkup not measured", "Tweaks in place", "Changed back by Windows" | Read-only | M |
| H4 | "Needs you" list | Which do I press? | Four separate actions | Stuck | "Run Auto-Optimize", "Restart as admin", "Apply", "Open", "tweaks", "Protected pillar" | NE. Undo exists for tweaks but is not mentioned at the button | B |
| H5 | "Do this one" | Do what? | Runs the top suggestion (NE) | Guide | Button does not name its action | – | M |
| H6 | "Create RP" header button | ? | Creates a restore point (NE) | Stuck | "RP" | Harmless, but unknown to Sam | M |
| H7 | Restore point row "Needs administrator rights" | Blocked | Same | Guide | No next step in plain words | – | m |
| H8 | Play cards "No sessions recorded / FPS not measured yet" | Something is missing | No play history yet | Guide | "sessions", "FPS", no way to start stated | Harmless | M |
| H9 | Trophy icon on a play card | Achievements? | Competitive Mode for that game (NE) | Stuck | Unlabelled icon | Changes game settings; undo not visible | M |
| H10 | Dock: Create restore point, Clean RAM, Flush DNS, Clear temp files, Refresh specs, Restart as admin | Mystery buttons; Flush DNS has a bin icon so it deletes something | Quick actions that run at once (NE) | Stuck | RAM, DNS, "temp", bin icon on DNS | Clear temp files deletes files with no undo | B |
| H11 | "Right now" CPU / GPU / RAM / FPS | Numbers | Live readings | Guide | Abbreviations, no good/bad | Harmless | m |

## 4. Optimize (real app, overview of each tab)

| # | Item | Sam thinks | Actually | Conf. | What causes the problem | If wrong / undo | Sev. |
|---|---|---|---|---|---|---|---|
| O1 | Windows: "8 changes are worth making", "Review 8 changes" | One clear button | Opens a review, then applies (NE) | Guide | 6 goal cards list technical names: "Disable Game DVR / Xbox Game Bar", "StickyKeys Guard (Disable accidentally)", "Capability Ruleset (App Permissions Lock)", "Nudge Blocker", "Mouse Pointer Speed 6/11 (1:1)", "Disable USB Selective Suspend", "P2P Sharing" | Undo exists (History); Sam does not know | M |
| O2 | Lock / half / circle status icons | ? | State of each switch | Stuck | No legend | – | M |
| O3 | "Save…" / "Load…" / "Run check" | Save what? | Profile export/import, health check | Guide | No object | Load applies someone else's choices (NE) | M |
| O4 | CPU & Memory: "Running without administrator rights — Boot limits cannot be read and changes will be refused." | Refused! | Same | Stuck | "Boot limits", "refused" | – | M |
| O5 | CPU & Memory: core tiles, "Parked", "L3", "MT/s", "Page file", "Virtualization security" | Nothing to me | Hardware detail | Stuck | Jargon everywhere; verdict "Nothing is holding your CPU or memory back" is good | Harmless to read | M |
| O6 | CPU & Memory: "Run quietly" per program | Mute it? | Lowers that program's priority (NE) | Stuck | "quietly"; lists chrome, nvcontainer, powershell | Program slower; undo not visible | M |
| O7 | GPU: "Nothing is holding this card back", "Run a speed check" | Good; press to test | Benchmark (NE) | Guide | PCIe, Resizable BAR, Hardware scheduling, "Background recording" | Harmless | M |
| O8 | Power: "Your power setup looks right" | Good | Same | Guide | "sensor bridge is not running", plan "FSOS AMD Gaming", "Modern Standby", "SSD TRIM", "Fast Startup" | – | M |
| O9 | Power: Windows power mode tiles | Looks like information | One click changes the power mode (NE) | Guide | No confirm, looks like status | Click again to change back | m |
| O10 | Network: "Where is your lag coming from?" two identical "Run checkup" buttons | Which one? | Same checkup | Guide | Duplicate button; "1 Gbps", IP address, ISP, DNS, resolvers, 1.1.1.1 | Read-only | M |

## 5. Gaming (real app)

| # | Item | Sam thinks | Actually | Conf. | What causes the problem | If wrong / undo | Sev. |
|---|---|---|---|---|---|---|---|
| G1 | Gaming opens on Pulse | Where are my games? | Live monitor | Stuck | "Pulse score", "1% low", "0.1% low", "99th pct", "Limiter", "river", "Rules on 0/4", "Open cockpit", "HUD", "Mark moment", "Pre-flight", "nvidia-smi" | – | B |
| G2 | "Reset interrupt routing" link | Something dangerous | Resets interrupt affinity (NE) | Stuck | "interrupt routing" | Changes system setting | M |
| G3 | Disabled "Choose a game" | Broken | Pick a game in the grid lower down | Guide | Disabled button above the thing to click | – | M |
| G4 | Replay empty state | Nothing here | Recorded sessions | Guide | "game watcher"; title repeated twice | Harmless | M |
| G5 | Latency "Showing driver time only", "kernel trace", "DPC/ISR", "Interrupt time", "Timer resolution 0.50 ms", CPU0-15 | I broke something | Driver delay measurement | Stuck | All of it; primary "Retry" does nothing useful without admin | Harmless | M |
| G6 | Games: "4 games can still be tuned", "Tune 4 games" | Make my games better | Applies per-game settings (NE) | Guide | "tuned"; "0 of 6 are tuned" but 4 can be; good sentence "can be undone" | Undo in History sub-view | M |
| G7 | Games: Play, Competitive Mode, folder icon, crossed-eye icon | Play is clear; the rest? | Launch / preset / open folder / hide | Guide | Unlabelled icons, "Competitive Mode" | Hidden game: is it gone? | M |
| G8 | Games tune switches ("High CPU priority", "Never throttle for power", "Disable fullscreen optimisations"), "Unknown", "Program file …exe found" | Technical | Per-game settings (NE) | Stuck | "process", "throttle", "efficiency cores", "hybrid processors", "exe" | Undoable | M |
| G9 | Games status "Could not be read" | Error | State needs admin | Guide | No next step | – | m |
| G10 | Apps: "Your background programs are heavy", "Apply 4 recommended" | Something bad; press to fix | Changes program settings (NE) | Stuck | Does not say what will happen to Chrome, Discord etc. | Sam may fear programs get deleted | M |
| G11 | Apps: "Game time" switch, CPU/Memory/Video memory bars | A timer? | Calms programs while gaming | Guide | "Game time", "VRAM", "backstage" in tour | Reversible | M |
| G12 | FiveM: "No frame rate recorded yet", "Did not get in game", "cfx.re/join link or IP:port", "Not elevated" | Only for people who know FiveM | FiveM helper | Guide | "IP:port", "Not elevated", "cache", tab is irrelevant to a non-FiveM user | Mostly read-only | M |

## 6. Clean (real app)

| # | Item | Sam thinks | Actually | Conf. | What causes the problem | If wrong / undo | Sev. |
|---|---|---|---|---|---|---|---|
| C1 | "838 MB is safe to clear", "Clean 838 MB" | Frees space, safely | Deletes caches and old temp files (NE) | Guide | Good screen. "caches", "MB", "Files kept 7260" | Deleted caches rebuild | m |
| C2 | "Worth a look": WinSxS, event logs, NuGet, DXCache, shader caches | No idea | Optional deletes (NE) | Stuck | All names | Some not undoable | M |
| C3 | "Permanent: Browser history and cookies — Hold to confirm" | Scary, clearly marked | Deletes history and cookies (NE) | Guide | "cookies"; does not say you get signed out of websites | Cannot be undone (says so) | M |
| C4 | "Autopilot: Off / Weekly / Over 2 GB" | Self-driving? | Scheduled safe clean | Guide | "lane", "Over 2 GB" | Reversible | m |
| C5 | Debloater tab name | ? | Removes Windows extras | Stuck | "Debloater" | – | M |
| C6 | Debloater: "Remove 2" (hold) | Removes something | Removes items (NE) | Stuck | "Wallet Service", "SysMain (Superfetch)", "services", "Guard", "Wake-ups"; no undo stated at the button | History sub-view can put some back | M |
| C7 | Debloater: "3 removable" but "Remove 2" | Which? | 1 item not ticked | Guide | Two counts | – | m |
| C8 | Startup: "4 of your 14 startup programs can go", "Switch off 4 programs" | Delete 4 programs? | Stops them auto-starting (NE) | Guide | "can go" sounds like uninstall; the next sentence clarifies | Undo exists | M |
| C9 | Startup: "Some entries are read-only", "Your Run key", "Logon task", "Boot impact" | ? | Permissions and registry source | Stuck | "entries", "Run key", "Logon task", "boot" | – | M |
| C10 | Startup lists "Jylli Tool Startup — File missing" | The app is broken | The real logon task points at a deleted temporary build (a problem on this PC, not in the UI) | – | – | – | – |

## 7. System (real app)

| # | Item | Sam thinks | Actually | Conf. | What causes the problem | If wrong / undo | Sev. |
|---|---|---|---|---|---|---|---|
| Y1 | Diagnostics: "Run checkup" Quick/Deep | Clear | Read-only checkup | Yes | Icon ring unlabelled; "Deep" unexplained | Harmless | m |
| Y2 | Fixes: 15 "Run" buttons | Which one? Run what? | Each changes Windows at once or after confirm (NE) | Stuck | "bthserv is disabled", "Spooler", "Winsock and TCP/IP", "HVCI", "Control Flow Guard", "Phantom HID"; orange "Looks needed" pushes Sam to run them | Most have no one-click undo | B |
| Y3 | Fixes: "Windows Defender Reset — a policy turns Defender off" | My protection is off | Re-enables Defender (NE) | Stuck | True and important, but buried among 15 rows | – | M |
| Y4 | Processes: list with "Freeze" and "End" on ~60 rows | Buttons that stop things | Suspend or kill a process (NE) | Stuck | Names like dllhost, csrss, PID; destructive buttons on every row | Unsaved work lost; no undo | B |
| Y5 | Devices: "10 devices found", "Test polling rate" | A list; test what? | Device inventory | Guide | "polling rate", "EDID", unexplained coloured dots | Read-only | M |
| Y6 | BIOS: "2 things to check: Secure Boot, BIOS start time", "Plan the BIOS visit" | Very technical | Reads firmware; guides a restart into BIOS (NE) | Stuck | Entire page; "XMP/EXPO", "AGESA", "IOMMU", "CPPC" | A wrong BIOS change can stop the PC starting | M |
| Y7 | Scheduler: "Put upkeep on autopilot", templates | Automatic cleaning | Creates Windows tasks (NE) | Guide | "DNS", "shader cache", "routine"; warns changes need admin | Removable | M |
| Y8 | Restore points: "Administrator rights needed", empty shimmer box, "Windows would not list the points" | Broken | Needs admin | Stuck | Three separate failure messages and a box that looks like it is loading forever; "restore point" is explained only in the side card | – | M |
| Y9 | History: "Nothing recorded yet", "Older tweak log" | Empty | Undo list | Guide | "tweak log", "batch", "export" | Harmless | m |

## 8. Settings (real app)

| # | Item | Sam thinks | Actually | Conf. | What causes the problem | If wrong / undo | Sev. |
|---|---|---|---|---|---|---|---|
| T1 | Animation Speed: Snappy/Default/Smooth/Reduced | Motion | Same | Yes | None | Reversible | – |
| T2 | Guided tours, Reset tours, Run the welcome again | Help | Same | Yes | "Reset tours" could say "Show tours again" | Reversible | m |
| T3 | Silent Mode, Low Resource Mode, ThermalGuard, "Enable ARIA Advisor", FPS Overlay | Unknown | Game-time behaviour | Stuck | "ARIA Advisor … anomaly detection, and causal tweak attribution", "sampler", "tray", "FPS" | Reversible | M |
| T4 | "These rules are managed here — in Pulse. When a Game is Detected" | Here or in Pulse? | Link to Pulse rules | Guide | Sentence contradicts itself | – | m |
| T5 | Sensors 11/15 | Four things are broken | Which readings exist | Guide | "LibreHardwareMonitor via JylliSensor · 4/s", "nvidia-smi", empty boxes look like faults | Read-only | M |
| T6 | Discord Rich Presence | ? | Shows activity on Discord profile | Guide | "Rich Presence", "tray" | Reversible | m |
| T7 | Settings tour step 2 "Accent colour … how much 3D" | Looks for a colour picker | Neither setting exists | Stuck | Tour describes removed settings | – | M |

## 9. Views inside each tab (real app)

| # | Item | Sam thinks | Actually | Conf. | What causes the problem | If wrong / undo | Sev. |
|---|---|---|---|---|---|---|---|
| V1 | Windows > All switches (56) | A wall of settings | Each switch changes Windows at once (NE) | Stuck | Names as in O1, "Partly set", "Caution", registry paths in details; several turn features or services off | History undo, not mentioned at the switch | B |
| V2 | CPU & Memory > Switches > Security trade-offs | Speed switches | Turn Windows protections off (NE) | Stuck | "Spectre/Meltdown", "HVCI", "VBS"; same look as harmless switches apart from small tags | PC less protected; undo plus restart | B |
| V3 | CPU & Memory > Speed check, Per game | Test; type a name | Benchmark; per-program settings (NE) | Stuck | "game.exe", "CPU or GPU bound?", "PresentMon", "CL, tRCD, tRP, tRAS" | Harmless to read | M |
| V4 | GPU > Switches, Per game | Settings of my graphics card | NVIDIA driver and Windows values (NE) | Stuck | "Shader cache", "MSI Interrupt Mode", "MPO", "TDR", "Frame cap" | A wrong driver value can cause black screens; undo in History | M |
| V5 | GPU > Speed & power, "Power limit" slider | A volume-like slider | Card power limit (NE) | Stuck | "power limit", watts, "Power finder" | Resets on close by default (says so) | M |
| V6 | GPU > Monitors: refresh rate buttons | Pick a number | One press changes the refresh rate (NE; confirm step unchecked) | Guide | "Hz", "Generic PnP Monitor" instead of the monitor's name | A wrong rate can blank the screen | M |
| V7 | Power > Plans "Use this plan", "Tidy 1 plan", "Compare" | Buy a plan? | Switches power plan, removes a plan (NE) | Stuck | "plan", "FSOS AMD Gaming", "PCIe links", "CPU state range" | Undo in History | M |
| V8 | Power > Sleep & wake, Energy, Tune | Technical | Wake devices, energy log, 4 switches | Stuck | "HID Keyboard Device (003)", "Wake timers", "Price per kWh", "PCIe Link State", "TRIM" | Switching off a keyboard's wake is confusing | M |
| V9 | Network > Tune: DNS cards | Pick a company? | One press changes DNS (NE; confirm step unchecked) | Stuck | "DNS resolver", IP numbers | Internet can stop working; reselect Automatic | M |
| V10 | Network > Tune: switches and Repair "Run" | Technical | Adapter and protocol changes, Winsock reset (NE) | Stuck | "NIC", "RSS", "NetBIOS", "LLMNR", "WPAD", "Winsock" | Internet can stop working | M |
| V11 | Network > Measure | Speed test | Tests; uses a few hundred MB | Guide | "bufferbloat", "Live trace 1.1.1.1" | Harmless | m |
| V12 | Latency > Recordings | Record what? | Driver-stall recording | Stuck | "stalls", "drivers" | Harmless | m |
| V13 | Games: Competitive Mode bar above the library | A second way to pick a game | Competitive preset (NE) | Guide | Pushes the library down; "Browse", "Create shortcut", "Show options" | – | M |
| V14 | Games > Automation, Pulse > Rules (same screen twice) | Robots | Watcher, Update Guard, Auto-Pulse, Game Shield | Stuck | "Game Watcher", "Update Guard", "Game Shield" closes programs, "Keep alive", ".exe", RAM percentages | Game Shield closes programs; unsaved work can be lost | M |
| V15 | Apps > Game time: Off / Calm / Quiet per program | Volume levels? | Priority while gaming | Guide | "Calm", "Quiet", "steps back" | Restored after the game | M |
| V16 | FiveM > Performance: "Exclude FiveM from Defender scans" | A speed switch | Adds a Defender exclusion (NE) | Stuck | Security weakening sits beside speed switches (orange text warns) | Undo exists; risk if forgotten | M |
| V17 | FiveM > Graphics: presets and ~40 lists | Game options | Writes GTA settings (NE) | Guide | "MSAA", "Tessellation", "Anisotropic" | Backup exists | m |
| V18 | FiveM > Connection, Mods, Repair | Expert pages | Route test, mod on/off, log reading, ini editor | Stuck | "ICMP", "MTU", ".rpf", "DLL", "CitizenFX.ini", "SavedBuildNumber" | "Clear cache" and ini changes; ini is backed up | M |
| V19 | Cleanup > Space Map | A map | Disk usage | Guide | Three loading texts print on top of each other (display bug) | Read-only | M |
| V20 | Debloater > Ad map | Loading | Measures Windows ads | Guide | "Measuring what Windows added" | Read-only | m |
| V21 | Debloater > Services: a list per service | Dropdowns | Sets service start type (NE) | Stuck | "service", "Disabled", "Manual", internal names | Can break Windows features; History undo | M |
| V22 | Debloater > Programs: 192 rows with tickboxes | Delete programs | Uninstalls (NE) | Stuck | Drivers and chipset software in the same list | Uninstall has no undo | B |
| V23 | Debloater > Extras: "Ghost devices", all pre-ticked, "Remove selected"; "Context menu entries" | Remove ghosts! | Removes device records and right-click entries (NE) | Stuck | "Ghost devices", "volume shadow copy", "orphaned", pre-ticked | Devices come back when replugged (says so) | M |
| V24 | Startup > Boot | Times | Boot log and three shortcuts | Guide | "boot", "Explorer startup delay", "Edge startup boost" | One switch changes a setting | m |
| V25 | Diagnostics > Timeline, Drivers, Benchmarks, Report | Empty | Needs a checkup first | Guide | "drivers", "11th-generation Core i5", "Needs two checkups" on 11 cards | Harmless | m |
| V26 | BIOS > BIOS visit (5 steps), "Make my list" | Instructions | Guided restart into BIOS (NE) | Stuck | "BIOS", "Secure Boot", "anti-cheat" | A wrong BIOS change can stop the PC starting | M |
| V27 | BIOS > All settings: "Import your SCEWIN folder" | Error | Needs vendor tool | Stuck | "SCEWIN", "AMI", "firmware" | – | m |
| V28 | BIOS > Memory check "Start the check" | A test | Memory stress test (NE) | Guide | "passes", "threads" | Harmless | m |
| V29 | Pulse > Sessions, Pre-flight | Empty; a checklist | History; readiness read | Guide | "Pre-flight", "hitches"; Pre-flight itself reads well | Harmless | m |
| V30 | Every History view | Empty | Undo list per tab | Yes | "No changes yet… with undo" is clear | – | – |

## 10. Sign-in, menus, dialogs, loading and errors

*Preview* rows use the repo's fake PC.

| # | Item | Sam thinks | Actually | Conf. | What causes the problem | If wrong / undo | Sev. |
|---|---|---|---|---|---|---|---|
| D1 | Sign-in screen (*preview*) | Clear button, but what is Discord? | The app cannot be used without a Discord account that is a member of the Jylli Tool server | Stuck | "Discord server", "Link your Discord"; no "I don't have Discord" path | Sam never gets in | B |
| D2 | Sign-in screen claim "Every change can be undone with a restore point" | Nothing can go wrong | Not true: cleanup, uninstall and history/cookie removal cannot be undone | – | Wrong promise | Sam clears things believing it can be undone | M |
| D3 | Sign-in error "The server key could not be verified. Update Jylli Tool or try again." (*preview*) | ? | Server verification failed | Stuck | "server key"; Sam cannot update from this screen | – | M |
| D4 | Search palette (Ctrl+K), "No results for …" | Search | Finds pages, switches and actions | Guide | "tweaks"; empty result offers nothing | Some actions run from here (NE) | m |
| D5 | "⋯" menu | Three items | Same | Guide | Stays open on top of the dialog or log it opened | – | m |
| D6 | "What's New" dialog | News | 30 versions of release notes | Guide | Developer language; Escape did not close it in two tries | Close button works | m |
| D7 | "Report a Bug" | Tell them what broke | Sends to the team with OS, CPU, GPU | Guide | "Steps to reproduce"; Discord-only reply not stated | Sending is NE | m |
| D8 | Activity log | Something failed | Raw log | Stuck | See S8 | – | M |
| D9 | Shortcut sheet (Ctrl+/) | – | Lists shortcuts; only reachable if you know the key | Guide | Not discoverable (opened from code, not by key) | – | m |
| D10 | Collapsed sidebar | Where did the words go? | Icons only | Guide | No labels; same button expands | Reversible | m |
| D11 | Catch up progress (*preview*) | It is working | Steps run one by one, with Stop | Yes | Good pattern | – | – |
| D12 | Auto-Optimize scan (*preview*) | It is looking | 14 read-only checks | Yes | "Nothing changes during the scan" is good | Close | – |
| D13 | Auto-Optimize verdict, "Boost my PC" (*preview*) | Sounds good | Applies 15 steps, may change refresh rate, needs restart | Guide | "Hz", "Hardware-accelerated GPU scheduling", "Ethernet power saving"; "Known to help" unexplained | Undo exists; "needs a restart" is small | M |
| D14 | "Apply recommended changes (14)" (*preview*) | A list to approve | Applies after confirm; makes a restore point | Guide | Good structure; names are technical | Undo, stated | M |
| D15 | "End FiveM_GTAProcess?" (*preview*) | Close a program | Kills it | Guide | "process"; good: says unsaved work is lost | No undo | m |
| D16 | Fixes "Run" (*preview*) | Press to see | 10 of 15 repairs run at once with no confirmation, including Defender reset and the two Valorant security fixes | Stuck | No "what will happen" step | No one-click undo | B |
| D17 | Restore point detail, "Restart and restore" (*preview*) | Serious, explained | Rolls Windows back | Guide | Good: consequences and a tick box. Still "Registry, drivers, system files"; "Delete point" sits beside Cancel | Delete cannot be undone | M |
| D18 | Home dock: Clear temp files, Clean RAM, Flush DNS (code) | See H10 | All three run at once, no confirmation; temp files are deleted for good | Stuck | As H10 | No undo | B |
| D19 | DNS card, per-switch confirm (code) | – | Only the highest-risk switches ask you to type a word; most apply at once | – | – | History undo | – |
| D20 | Monitor refresh rate (code) | – | Asks to keep or revert with a countdown | Yes | Good pattern, reuse it | Reverts by itself | – |
| D21 | Tray menu (code, NE) | Icon by the clock | Show/Hide, Quit, "Pulse: inactive", "Start Pulse (auto-detect)", Game Bundles | Guide | "Pulse", "auto-detect"; no hint the app keeps running when closed | Start Pulse changes the PC | M |
| D22 | Premium badges and pitch, "10 €" (*preview*, free account) | Do I have to pay? | Pulse, Latency, FiveM and some switches are paid | Guide | "Premium" appears on 3 of 6 Gaming tabs; the pitch does say what stays free | Opens store in browser | M |
| D23 | Home with admin and a past history (*preview*) | Score fell | -17 in 7 days, 9 things | Stuck | Falling red-style numbers | – | M |

## 11. With administrator rights (real app)

| # | Item | What changes | Conf. | Problem |
|---|---|---|---|---|
| A1 | Title bar | "ADMIN" in green | Guide | Still jargon |
| A2 | Home | 50/100, "Health needs attention", "Tuned –" | Stuck | Same fresh-PC alarm, different number than without rights (15) |
| A3 | Restore points | Works: "You are covered", list, "System Protection", storage limit slider | Guide | The best plain-language screen; "System Protection" switch can turn the safety net off |
| A4 | Fixes, CPU & Memory, Latency | Banners go away, more readings | Stuck | Same jargon, more of it |

## 12. Finnish pass (real app, every tab)

Text is translated on all tabs and no cut-off labels were seen. The problems above are wording and structure, so they are the same in Finnish. "Auto-Optimize", "Pulse" and "Vitals" stay in English.

## 13. Tours

All tours were walked to the end in the real app. Devices has none. The Premium tour did not start in the preview. Shared problem: they name parts of the screen instead of saying why Sam would care, and nearly every tab starts one by itself, so Sam reads about 70 steps.

| Tour (stops) | Confusing, wrong or pointing at the wrong thing | Sev. |
|---|---|---|
| Home (4) | 1 names four places but says five, "Ctrl K", "tweak". 3 "Health, Tuned or Protected". No "why" | M |
| Windows (3) | 3rd stop points at an undo button that does not exist on a new PC; counter says "of 3" and ends at 2 | M |
| CPU & Memory (4) | "performance counters", "parked", "priority" | M |
| GPU (3) | "clock", "ceiling", "slot" | M |
| Power (3) | "watt-hours", lists views | m |
| Network (3) | "node", "ISP", "latency", "trace", "DNS resolver" | M |
| Fixes (2) | 2 talks about "SFC and DISM" repairs, which are not in the list on screen | M |
| Pulse (3) | "timers and cores", "river", "Limiter", "FPS" | B |
| Replay (2) | Only stop 1 shows when empty; counter says "1 of 2" | m |
| Latency (3) | "needle", "driver routine", "stall" | M |
| Games (4) | Long; 4 only lists view names | m |
| Apps (3) | "backstage", "processes", "VRAM" colours | M |
| FiveM (3) | Assumes Sam plays FiveM | m |
| Cleanup (2) | 2 "Three lanes"; spotlight covers the whole window | M |
| Debloater (3) | 3rd spotlight is a 16 px switch; "hold the button" is not practised | m |
| Startup (3) | 3rd spotlight covers the left half of the window, not a switch | m |
| Diagnostics (3) | 2 spotlights a 16 px strip with no findings; 3 points at a view name | M |
| Processes (3) | "PID"; promises Freeze "wakes up when your game closes" | M |
| BIOS (2) | "firmware"; no warning about risk | M |
| Scheduler (2) | Fine but no reason why | m |
| Restore points (2) | Step 1 is the clearest in the app; without admin it points at an error card | m |
| History (2) | 2 "older log" is noise | m |
| Settings (3) | 2 describes "Accent colour" and "3D", which do not exist | M |
| Premium (2) | From code only | – |
| Devices | No tour; "?" does nothing useful | m |

## 14. Completeness and what was not covered

- Checked against `js/routes.js` (5 sections, 22 tabs, Settings), `js/tours.js` (25 tours), the dialogs in `index.html` and the tray menu in `main.js`.
- Not opened: Pulse cockpit, in-game HUD and FiveM overlay windows, the update banner, toasts from real actions, game-running states, file pickers, the Discord sign-in flow itself, Scheduler and Bundle editors, per-row detail drawers beyond those shown. These need a game, an update or a real change.
- Nothing that changes this PC was executed. Those rows rest on the screen, the preview's fake PC and the code.
- Severity is my judgement as Sam, not a test with a real beginner.

## 15. Found on this PC (not a UI problem, nothing changed)

The "Jylli Tool Startup" logon task points at a temporary build under `AppData\Local\Temp\claude\…\pack\win-unpacked`. It will stop working when temp is cleaned. It was already like this before the audit and is unchanged.

## Retest after the build (2026-12-24)

**Seen in the real app (test profile, without administrator rights):** first launch in Simple; Home, Games, Clean up, Fix a problem and Settings in Simple; the "take care of them", safety copy and no-sound dialogs (opened and cancelled); Home and CPU & Memory in Advanced; Home and Fix a problem in Finnish; switching views left every other setting identical.

**Seen only in the preview (made-up PC):** the sign-in screen, the short Simple tours, the "This is in Advanced mode" dialog. Tours started on their first step in the preview; not every Advanced tour was stepped to its last stop.

**Advanced rewording (same day, second pass).** The open wording verdicts in [[UX_PLAN]] were applied in English and Finnish, with a few layout changes: a visible "Help" label, names on the trophy, folder and hide buttons, a legend and undo note on Windows switches, a BIOS risk line, confirmations before protection-lowering switches and network changes that can cut the internet, "Choose a game" opening the Pulse list, restart stated next to Boost, and no scrambled letters while loading.

This pass also found a bug from the build itself: the Simple screens used the CSS class `sm`, the same one as the small buttons, which broke small buttons across the app in both views. Renamed to `jsm`, with a test.

**Looked at again in the preview (Advanced):** Home with its game cards, Games, Windows switches, Processes, BIOS overview, Pulse; Simple Home after the class rename.

**Third pass (same day).** Seen in the preview: the network confirmation, the Debloater undo line, Latency without administrator rights (no Retry), the Auto-Optimize restart note, What's New; in Finnish also Home, Windows switches, Processes, Debloater, Games, Latency, Devices, BIOS risk line, Settings, the network confirmation and What's New. Real app from source without administrator rights: Windows switches, Processes, Debloater, Games, Latency, Devices, with no script errors; the test profile and sign-in copy were deleted.

The "Lowers protection" confirmation added in the second pass was removed: those four switches already ask to type CONFIRM, so it could never show.

**Fourth pass (same day).** Fixed the three faults seen above: the Debloater button now says it counts the ticked items; version 1.6.6 has Finnish release notes (and Finnish tags are coloured); a device that Windows marks broken without an error code no longer says "problem code null". The Replay tour's second step pointed at an empty panel and was merged into the first. Every tour was run to its last stop in the preview, in both views and both languages, with no script errors. The package was built (not started).

The three fixes were not looked at on screen; tests and checks pass.

**Fifth pass (same day, at the PC).** Administrator run from source and the packaged app: Home, Windows, Processes, Debloater, Latency, Devices, BIOS, Games, History and What's New, no script errors; in the packaged app also Finnish release notes and Simple Home in Finnish. The "Jylli Tool Startup" task was backed up, rewritten by the packaged app as expected and restored; the test profile was deleted. One fault found and fixed: a cut-off Finnish line on Home's game cards (not looked at again).

**Not executed (would change this PC):** apply, clean, remove, repair, restore, restore point, launch, Pulse, tray menu.

## Before and after (2026-12-24)

Audit rows before: 139, with 14 Blockers, 74 Major and 42 Minor. Sam was confident on 9.

| Area | Before | After, in Simple mode |
|---|---|---|
| Navigation | 5 sections, 22 tabs | Home, Games, Clean up, Fix a problem, Settings |
| First launch | Admin question, priorities, to-do list | Pick Simple (recommended) or Advanced |
| Sign-in | No path without a Discord account | "Make an account, then come back" |
| Home | Score, red alarm, jargon tiles | One main button, safety copy, undo; virus warning when the last check says so |
| Games | Pulse figures, unlabelled icons | Play, Make it run better |
| Fixing | 15 technical "Run" buttons | Symptom cards, each says what will happen |
| Settings | Every setting | Language, start with Windows, look, sounds, tours, account, updates |

The expert rows are not reworked away: they are hidden in Simple and stay in Advanced, reworded and with warnings.

**Sixth pass.** All Simple screens and the sign-in screen were shot again in the preview. Fixed: Settings showed animation speed, build details and "applied tweaks" in Simple; two headings both said "Theme"; the tours text described the old behaviour; the planned virus warning on Home was missing.

**Limit of this retest.** It is by screen, not a fresh Sam verdict for each of the 139 rows, and it was judged by the same person who built the changes. A real beginner has not tried the app. Actions that change the PC were never clicked for real.

## Every tab in Simple (2026-12-24)

Twenty plain-words pages were added. Checked in the preview (made-up PC) in English, Finnish and the free tier, with buttons pressed including run and undo, and every new page opened and scanned in the real app without administrator rights. No script errors.

Fixed while testing: the header crashed on the new pages; DNS stayed "Off" after turning it on; a goal with nothing left to do offered "Turn on"; "Something is stuck" read 0 % processor on the first look; technical safety-copy names, game advice and stutter findings were replaced with plain words.

Still technical: names of single changes in "Go back in time" and in some "what will change" lists (they are the app's own switch names). Later the same day every new page was also opened and scanned as administrator, from source and in the packaged app (look only, no script errors). Not checked: any real change to this PC, a real beginner.

## Full pass on the new pages (2026-12-24, preview only)

Every button pressed (EN, FI, free), engines forced to fail, mode round trips, every screen read. Fixed:

- "Quiet" for programs never showed as chosen when some program could not be quiet.
- Go back in time froze when the change list failed to load; How did my game run called a failed read "no games".
- With a game running, Windows and FiveM said to restart the PC instead of closing the game.
- Technical names in the speed-up list, the "what will change" lists and Go back in time now read as plain words.
- History (Advanced too) showed raw ids such as "Cs2": the word lookup read an empty `window.LANG`.
- A switch that cannot be read on this PC is no longer shown; the running programs list says to leave unknown names alone.

Later the same day, on DESKTOP-2QHVPTT as administrator: a snappier desktop, the power mode and the address lookup were applied from the Simple pages, seen in Windows, and undone from Go back in time; registry, power mode and DNS matched the start afterwards (DNS back on automatic). Every page then scanned clean from source and in the built app.

Make my PC faster was then run for real twice and undone from Go back in time; settings and `gta5_settings.xml` matched the start. It found: the PCI Express power step used a subgroup id that does not exist (`...9ac1-df54c6bf3fc2`, correct `...9fd1-a8218c268e20`), so it never applied and was still counted as done; and the run's FiveM and start-up entries had technical names in Go back in time. Both fixed; the power switch was then applied and undone for real.

That failure was also why it stayed hidden after Undo: it was marked applied with nothing recorded. Rejected registry, power and boot writes now count as failed, the false mark is cleared once at start-up, and three power settings that do not exist here (`SCHEDPOL`, `IDLETIME`, `CPPCENABLED`) are no longer written. Run again for real: 9 listed, 9 applied and recorded, undone exactly, 9 listed again.

Still open: a PowerShell script that fails for a reason other than permission can still count as done; what takes effect only after a restart is not checked; a real beginner ([[BEGINNER_TEST]]).
