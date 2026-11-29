# Decisions

Format: `YYYY-MM-DD: decision. Why.` Link the evidence doc it relates to.

- 2026-11-12: Home rebuilt as "Helm". The 3D rig stays the centerpiece; the AI advisor, weekly report and Quick Health fold into the Next Best Move and the Proof Ledger. The Jylli Index needs a measured Health pillar. Why: Home had 16 cards with competing calls to action and a slow, shallow score; the new one only shows recorded or measured things. See [[HOME_EVIDENCE]].
- 2026-11-12: CPU & Memory rebuilt as "Silicon" on the Windows/Network pattern. It owns every CPU and memory switch (moved from the Windows, Power and GPU tabs), opens free for everyone and locks only the formerly Premium switches and the Lab inline. Live numbers come from performance counters through one poller that runs only while the tab is visible. Core plans are per-game, previewed on the die map, never a global tweak. Why: the tab held one dangerous switch, a static hero and a regex-based pin; the real CPU/RAM switches were scattered across four tabs. See [[CPUMEM_EVIDENCE]].
- 2026-11-12: `lib/cpu-arch.js` read Intel mobile 1000-series models (i5-1135G7) as 1st gen, which recommended the Spectre and Memory Integrity trade-offs on a 11th gen laptop. Fixed with a regression test.
- 2026-11-29: Settings rebuilt as "Switchboard" with one schema (`lib/settings/schema.js`) and one writer table in the page. Backup, reset and the command palette all come from that schema; consent is never imported. Silent Mode moved to main. Why: the old page had switches that did nothing or the opposite, and updates never reached the user. See [[SETTINGS_EVIDENCE]].
- 2026-11-29: Latency rebuilt as "Cadence". It measures the longest single DPC and ISR routine per driver with a private kernel trace instead of the average share of CPU time, records games in the background and compares recordings. It changes nothing on the PC and links each driver to the tab that holds its settings. Why: the old tab could not name a driver (its tour said it did), restarted PowerShell every two seconds and forgot everything on reload. See [[LATENCY_EVIDENCE]].

Back to [[Home]]
