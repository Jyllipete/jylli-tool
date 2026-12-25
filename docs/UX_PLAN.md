# UX plan: Jylli Tool for Sam

Phase 2. Findings are in `UX_AUDIT.md` (IDs below point there). Nothing is built yet.

## 1. What Sam wants to do

| Sam says | Shortest path in Simple mode | Today |
|---|---|---|
| "Is my new computer OK?" | Open the app → Home says it in one sentence → **Check my PC** | Home says "not protected", 15/100 in red, four competing buttons |
| "Don't let me break it" | Home → **Make a safety copy** (one Windows prompt, explained first) → **Undo** is on Home | "Create RP"; needs admin, explained nowhere |
| "Make my game run better" | Games → pick the game → **Make it run better** → **Play** | Gaming opens on a frame-time monitor |
| "Free up space / it feels slow to start" | Clean up → **Free up 838 MB**; below it, **Stop programs opening by themselves** | Clean → three tabs, "Debloater", 192 programs with tickboxes |
| "Something stopped working" (sound, Wi-Fi, Bluetooth, printer) | Fix a problem → pick what is wrong → read what happens → **Fix it** | System → Fixes, 15 technical names, 10 run without asking |

## 2. How the two modes work

**Simple (default for new users).** Sidebar: **Home · Speed up · Games · Clean up · Fix a problem · Settings**. No tabs inside tabs.

**Added 2026-12-24 after the first build:** every tab has a plain-words page, opened as a card with a Back button: Speed up (Make my PC faster, Windows, Processor and memory, Graphics card, Power, Internet), Games (Game boost, FiveM, Programs while you play, How did my game run?), Clean up (Remove extras, Clean by itself), Fix a problem (Something is stuck, My devices, BIOS, Go back in time). Each ends with "More options in Advanced". The page list is `VIEWS` in `js/mode.js`.

- Each screen has one main button. Recommended choices are marked.
- **Home:** one status sentence, one main button (today's Catch up, in plain words), **Undo my changes**, and **Safety copy**. No score in red on a new PC: the number moves into "Details".
- **Games:** covers, **Play** and **Make it run better**. Only the safe, recommended per-game switches, named by what Sam gets.
- **Clean up:** the safe lane of Cleanup, and the "worth switching off" startup programs. Nothing permanent.
- **Fix a problem:** symptom cards ("No sound", "No internet", "Bluetooth will not connect"). Each opens *what will happen, how long, can it be undone*, then **Fix it**. Plus **Check my PC**.
- Before anything changes: what will happen and whether it can be undone. Errors say what happened and what to do next.
- Administrator: asked only when a step needs it: "Windows needs your permission to change this. Press Yes on the next window."

**Advanced.** Today's app, all 22 tabs, unchanged in what it can do, with the wording and safety fixes below.

**The switch.** "Simple | Advanced" at the bottom of the sidebar, always visible, remembered. Switching changes only what is shown. No setting is written, reset or re-applied.

**When advanced settings are on,** Simple Home shows: "4 expert settings are on. They stay on. **Show me**" (switches to Advanced, History).

**A link, search result or notification that leads to an Advanced page** asks "This is in Advanced mode. Switch?" and then goes there. No dead ends.

**Build notes.** A new setting key (not the old `advancedMode` / `uiMode`), filtering through `visibleTabs()` in `js/shell.js`, reusing Catch up (`lib/home/queue.js`) and the journal's undo. No new dependencies. English and Finnish together. `Decisions.md` records that this replaces the 2026-12-08 "show everything" decision.

## 3. Verdict for every audit item

Keep = as is. Reword = same thing, plain words (both modes). Merge = folds into another item. Advanced = hidden in Simple. Remove = goes away.

### First launch and frame

Replaced 2026-12-25 by the one-shot first launch ([[ARRIVAL_EVIDENCE]]); the table below is the audit it answered.

| ID | Verdict | Why |
|---|---|---|
| F1 | Keep | Clear |
| F2 | Reword | "Looking at your computer", no scrambled letters or part names |
| F3 | Reword | "Still looking. You can carry on." |
| F4 | Remove | No admin question at first launch; ask when a step needs it |
| F5 | Remove | Sounds stay a Settings choice |
| F6 | Keep | Clear |
| F7 | Reword | Show "Looking for your games…" and fill in later |
| F8 | Remove | Background progress and "Skipped" alarm Sam |
| F9 | Advanced | Priorities are a tuning choice; Simple uses safe defaults |
| F10 | Merge | Becomes "Simple or Advanced?" with Simple recommended |
| F11 | Merge | One sentence on the final screen |
| F12 | Remove | A saved to-do list that applies nothing confuses; Home does this |
| F13 | Reword | "You're ready", no failures listed |
| F14 | Reword | New Simple welcome tour |
| F15 | Reword | Explains why, no pillar names |
| F16 | Reword | Say "First I'll make a safety copy" before doing it |
| F17 | Merge | See D1 |
| S1 | Advanced | Simple explains permission at the step that needs it |
| S2 | Reword | "Search" |
| S3 | Advanced | Show in Simple only while something runs |
| S4 | Reword | "Help" with a label |
| S5 | Remove | Unlabelled alarm dot (kept in Advanced with a tooltip) |
| S6 | Reword | Simple has its own four places |
| S7 | Advanced | Live load means nothing to Sam |
| S8 | Advanced | Raw log; Simple shows plain results |
| S9 | Reword | "Show me around" button with a label |
| S10 | Reword | "Make menu smaller" |

### Home

| ID | Verdict | Why |
|---|---|---|
| H1 | Reword | Calm sentence, no red on a fresh PC |
| H2 | Reword | One count from one source |
| H3 | Advanced | Score breakdown |
| H4 | Merge | Into the one main button; the rest under "More you can do" |
| H5 | Reword | Button names its action |
| H6 | Reword | "Make a safety copy" |
| H7 | Reword | Says what to press |
| H8 | Reword | "Play a game and results appear here" |
| H9 | Reword | Labelled button; Advanced only on Home cards |
| H10 | Advanced | Jargon tiles; add a confirm to Clear temp files in both modes (D18) |
| H11 | Advanced | Raw readings |

### Optimize (all Advanced: Sam gets these through Home's main button)

| ID | Verdict | Why |
|---|---|---|
| O1 | Advanced | Goal names are good; switch names get plain subtitles |
| O2 | Reword | Add a legend |
| O3 | Reword | "Save my choices to a file", "Load choices…" with a confirm |
| O4 | Reword | Say what to do, not "will be refused" |
| O5 | Advanced | Hardware detail; explain terms in place |
| O6 | Reword | "Lower priority", with undo stated |
| O7 | Advanced | GPU detail |
| O8 | Advanced | Power detail |
| O9 | Reword | Look like buttons, say what changes |
| O10 | Merge | One Run checkup button |

### Gaming

| ID | Verdict | Why |
|---|---|---|
| G1 | Advanced | Gaming opens on Games for everyone |
| G2 | Reword | Say what it resets and confirm; Advanced |
| G3 | Merge | The disabled button becomes the game picker |
| G4 | Advanced | Say how to get a first recording |
| G5 | Advanced | Latency; hide the dead Retry without admin |
| G6 | Reword | "Make 4 games run better" |
| G7 | Reword | Label the icons; Simple shows Play and Make it run better |
| G8 | Advanced | Simple applies the recommended set; terms explained in Advanced |
| G9 | Reword | Says it needs permission |
| G10 | Advanced | Say nothing is deleted |
| G11 | Advanced | Program calming |
| G12 | Advanced | FiveM players only; Simple offers it as a game |

### Clean

| ID | Verdict | Why |
|---|---|---|
| C1 | Keep | The best screen; drop "Files kept" in Simple |
| C2 | Advanced | Expert items |
| C3 | Advanced | Permanent; add "you will be signed out of websites" |
| C4 | Reword | "Clean automatically" |
| C5 | Reword | "Remove extras"; Advanced |
| C6 | Advanced | State undo at the button |
| C7 | Reword | One count |
| C8 | Reword | "Stop 4 programs opening by themselves. Nothing is removed." |
| C9 | Advanced | Registry detail; Simple lists only what Sam can change |
| C10 | Keep | True finding (see audit section 15) |

### System and Settings

| ID | Verdict | Why |
|---|---|---|
| Y1 | Merge | Into "Check my PC" |
| Y2 | Reword | Symptom cards in Simple; a confirm for every repair in both modes |
| Y3 | Merge | A Home warning: "Your virus protection is off. Turn it on" |
| Y4 | Advanced | Destructive buttons |
| Y5 | Advanced | Label the dots |
| Y6 | Advanced | Add a risk warning |
| Y7 | Advanced | Simple has "Clean automatically" |
| Y8 | Merge | One message and one button; the safety copy lives on Home |
| Y9 | Merge | "Undo my changes" on Home; Advanced keeps History |
| T1 | Advanced | Motion detail |
| T2 | Reword | "Show the tours again" |
| T3 | Advanced | Reword ARIA and Silent Mode in plain words |
| T4 | Reword | One clear sentence |
| T5 | Advanced | Say empty boxes are normal |
| T6 | Advanced | Privacy stays reachable |
| T7 | Reword | Remove the settings that do not exist |

### Views inside tabs (all of these stay, in Advanced)

| ID | Verdict | Why |
|---|---|---|
| V1 | Advanced | Say undo exists at the top; plain subtitles |
| V2 | Advanced | Separate, clearly marked "Lowers protection", with a confirm |
| V3, V4, V5 | Advanced | Explain terms in place |
| V6 | Advanced | Confirm already exists (D20) |
| V7, V8 | Advanced | Power detail |
| V9, V10 | Advanced | Confirm before changing DNS or adapter; say how to go back |
| V11, V12 | Advanced | Measuring tools |
| V13 | Merge | Competitive Mode moves into the game's own panel |
| V14 | Merge | One Automation screen, linked from both places |
| V15 | Advanced | Explain Calm and Quiet |
| V16 | Advanced | Move into "Lowers protection" |
| V17, V18 | Advanced | FiveM expert pages |
| V19 | Reword | Fix the overlapping loading texts |
| V20, V21 | Advanced | Windows extras |
| V22 | Advanced | Hide drivers and system parts by default; confirm names what goes |
| V23 | Advanced | Nothing pre-ticked |
| V24, V25 | Advanced | Detail views |
| V26, V27, V28 | Advanced | BIOS |
| V29 | Advanced | Pulse detail |
| V30 | Keep | Clear |

### Sign-in, menus, dialogs, admin

| ID | Verdict | Why |
|---|---|---|
| D1 | Reword | "Discord is a free chat app. No account yet? Make one here", step by step (decision 1) |
| D2 | Reword | Only promise what is true |
| D3 | Reword | "Jylli Tool could not reach its sign-in service safely. Get the newest version" + button |
| D4 | Reword | No "tweaks"; suggest something when empty |
| D5 | Reword | Menu closes when it opens something |
| D6 | Reword | Escape closes; short plain summary on top |
| D7 | Reword | "What did you do?"; say where the answer comes |
| D8, D9, D10 | Advanced | Expert aids |
| D11, D12, D20 | Keep | Good patterns to reuse |
| D13 | Reword | Plain names; restart stated on the button |
| D14 | Keep | Good structure; plain subtitles |
| D15 | Reword | "Close program" |
| D16 | Reword | Every repair says what it does and asks first |
| D17 | Reword | Move Delete away from Cancel |
| D18 | Reword | Clear temp files asks first |
| D19 | Reword | Ask before changes that can cut the internet |
| D21 | Reword | Simple tray: Open, Quit; Pulse items in Advanced |
| D22 | Advanced | No pitches in Simple (decision 3) |
| D23 | Reword | "Some things changed since last time" |
| A1 | Advanced | Hidden in Simple |
| A2 | Reword | Same as H1 |
| A3 | Advanced | Warn before turning protection off |
| A4 | Advanced | Terms explained in place |

## 4. Tours

Rules: offered, never forced; skippable; replay from a labelled **Show me around** button; one idea per step; each step says why; Sam does the action where it is safe. Tours no longer start by themselves on every tab.

### Simple mode

**Welcome (offered at first launch, 5 steps)**
1. "This is your PC's check-up page. The sentence here tells you if anything needs you."
2. "Press **Check my PC**. It only looks." *(Sam presses it)*
3. "Before changing anything, keep a safety copy, so you can go back."
4. "Changed your mind? **Undo** puts it back." *(Sam opens Undo)*
5. "Want every switch? **Advanced** is here. You can always come back." *(Sam switches and switches back)*

**Games (3):** 1. "Your games are here." 2. "Pick one." *(Sam picks)* 3. "**Make it run better** shows what changes before it does anything."

**Clean up (2):** 1. "This is space you can get back without losing anything of yours." 2. "These programs open on their own and slow the start. Switching one off does not delete it."

**Fix a problem (2):** 1. "Something not working? Pick what you see." *(Sam opens a card)* 2. "Read what will happen, then decide." *(Sam closes it)*

### Advanced mode

One **Welcome to Advanced (3):** where the sections are; every change has History and Undo *(Sam opens History)*; search finds any switch *(Sam searches)*. Per-tab tours then run only from **Show me around**:

| Tour | New outline |
|---|---|
| home | 1 The score: why it moves. 2 Catch up: see the list first. 3 Undo |
| windows | 1 Pick a goal and review *(open a review, cancel)*. 2 All switches, and History to undo. The missing-button step goes |
| cpumem | 1 "Is something holding the processor back?" 2 Open a finding. 3 Measure before and after |
| gpu | 1 "Is something holding the graphics card back?" 2 Measure before and after |
| power | 1 How much power it uses and which plan. 2 Changing plan is undoable |
| network | 1 "Where the delay is." 2 Run the checkup *(safe)* |
| fixes | 1 Search by what you see. 2 Run a repair only for a problem you have. No SFC or DISM |
| pulse | 1 Pick a game. 2 Start, and End puts everything back. 3 The line that says what limits you |
| replay | 1 Play once with Pulse on, then look here |
| latency | 1 What a stall is and when to care. 2 Record, change one thing, compare |
| games | 1 Tune a game and undo it. 2 Add a game that is missing |
| apps | 1 What runs while you play. 2 Game time, and that it puts things back |
| fivem | 1 Your last run. 2 Every change is backed up |
| cleanup | 1 Safe, Worth a look, Permanent. 2 Press and hold for permanent ones |
| debloat | 1 What "In use, kept" protects. 2 Chips for what the PC is for *(toggle one)* |
| startup | 1 Switch one off and on again *(do it, undo)*. 2 Delay |
| diagnostics | 1 Run a quick checkup *(do it)*. 2 Open a finding, shown only when there is one |
| processes | 1 Protected programs. 2 End loses unsaved work; Freeze pauses |
| bios | 1 Reading changes nothing. 2 A wrong change can stop the PC starting: make the list, photograph the old values |
| scheduler | 1 Why run cleaning while you sleep, and how to remove it |
| restore | 1 Make one before big changes. 2 What going back does |
| history | 1 Undo one, a batch or all |
| settings | 1 The mode switch and language. 2 Search. No accent colour or 3D |
| prolock | 1 What Premium adds and what stays free |
| devices (new) | 1 Green, orange, red dots. 2 Test the mouse |

## 5. Decisions for you

1. **Discord sign-in.** Recommended: keep it required, add the "no account yet?" steps. Making it optional changes how the app is shared.
2. **People who already use the app.** Recommended: they start in **Advanced**, with a one-time note about Simple. New installs start in Simple.
3. **Premium in Simple mode.** Recommended: no badges or pitches; one quiet line in Settings. Buyers get everything in Advanced.
4. **Simple mode reverses the 2026-12-08 "show everything" choice** for Simple users. Approving this plan accepts that.

## 6. Build order (Phase 3)

1. Safety and truth fixes that help both modes: confirms (D16, D18), false promise (D2), wrong tour texts (T7, fixes tour), overlapping text (V19).
2. Mode setting and switch. 3. First launch and Simple Home. 4. Games, Clean up, Fix a problem. 5. Advanced wording. 6. Tours. Tests with each step; then Phase 4 reruns the whole audit.
