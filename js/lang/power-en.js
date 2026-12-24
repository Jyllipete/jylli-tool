'use strict'
// Power tab "Current" (js/power/*). Group `power2`; anything missing here falls back to the shared `net2` strings (receipt, sheets, row details, history, chips).
// Switch names and descriptions stay in tweakNames / tweakDescs. Finding texts are fT_/fS_<id with _>. Never translated: CPU, GPU, PCIe, NVMe, USB, TRIM, Windows, W, Wh, kWh.
LANG.en.power2 = {
  seg_overview: 'Overview', seg_plans: 'Plans', seg_sleep: 'Sleep & wake', seg_energy: 'Energy', seg_tune: 'Tune', seg_history: 'History',
  chips: 'Filter switches', search: 'Find a switch', yes: 'Yes', no: 'No', close: 'Close', cancel: 'Cancel', rescan: 'Rescan',
  // stage
  eyeScan: 'Reading your power setup', vScan: 'Reading this PC', leadScan: 'One read-only scan of your power plans, battery, sleep and wake settings. Nothing is changed.',
  eyeRun: 'Applying', vRun: 'Applying changes', leadRun: '{name} · step {step} of {total}', leadRunRp: 'Creating a restore point first…', working: 'Working…',
  eyeLive: 'Live · updates every second', eyePaused: 'Live view paused', eyeStatic: 'Static reading', eyeNever: 'Not read yet',
  vUnread: 'Could not read this PC', vUnreadS: 'The scan did not finish. Retry, or restart Jylli if it keeps failing.',
  vDrift: 'Windows put {n} setting(s) back', vDriftS: 'Windows reverted switches Jylli set earlier, usually after a Windows update. Put them back in one step.',
  vOpen: '{n} safe change(s) are open', vOpenS: 'These are recommended for this PC and need no restart. Review them first, then apply them in one step.',
  vPaused: 'Live view paused', vPausedS: 'A game is running. Jylli is not sampling power until it closes.',
  vClean: 'Your power setup looks right', vCleanS: 'Nothing needs your attention. Open Energy to see what this PC draws.',
  ctaApply: 'Apply {n} recommended', ctaPutBack: 'Put {n} back',
  bnUnreadT: 'Could not read this PC', bnUnreadS: 'Showing what Jylli remembers. Nothing was changed by this scan.', bnStaleT: 'Showing the reading from {when}', bnStaleS: 'The new scan did not finish, so these states may be out of date.',
  bnDriftT: 'Windows put {n} setting(s) back', bnDriftS: 'Usually after an update. You can put them back below.', bnRestartT: '{n} change(s) wait for a restart', bnRestartS: 'They are saved but only take effect after Windows restarts.', restartNow: 'Restart now',
  // flow (stage instrument)
  govK: 'Active plan', cpuK: 'CPU', gpuK: 'GPU', batFlowK: 'Battery',
  srcWallK: 'Power source', srcBatteryK: 'Battery', srcWallV: 'Wall power', srcDesktop: 'Desktop PC: always on the wall', srcLaptopWall: 'Laptop on the charger', srcPlugged: 'Plugged in', srcFull: 'Full and plugged in',
  srcDischarge: 'Drawing {w} W', srcLeft: '{t} left', srcCharge: 'Charging at {w} W', srcToFull: '{t} to full', srcOnBattery: 'On battery', srcCharging: 'Charging', srcSensor: 'Measured by the sensor bridge',
  cpuClock: 'Running at {pct}% of base clock', gpuLoadSub: 'Load {pct}%', cpuNoSensor: 'No sensor reading: the sensor bridge is not running', gpuNoReading: 'No reading: this needs an NVIDIA card or the sensor bridge', flowNoLive: 'Live view is off', flowUnread: 'Not read yet',
  flowTotal: 'CPU + GPU draw {w} W', flowTotalNote: 'Measured parts only. Not what the wall socket delivers.',
  char_unread: 'Plan settings not read', char_saver: 'Holds the CPU back to save power', char_balanced: 'Balanced between speed and power', char_performance: 'Built for speed',
  flag_pinned: 'CPU never idles down', flag_capped: 'CPU capped', flag_noBoost: 'Boost off', flag_boosting: 'Boost on', flag_linksAwake: 'PCIe links stay awake', flag_allCores: 'All cores active',
  src_sensor: 'sensor bridge', 'src_nvidia-smi': 'nvidia-smi', src_wmi: 'battery driver',
  // findings card
  findTitle: 'What Jylli found', findSub: 'From the last scan', findSubLive: 'From the scan and the live readings', findNoneT: 'Nothing needs attention', findNoneS: 'Every check came back clean.',
  actOpen_plans: 'Open Plans', actOpen_sleep: 'Open Sleep & wake', actReveal: 'Show the switch', actSwitchPlan: 'Switch plan', actTidy: 'Tidy plans', actMode: 'Switch mode',
  // overview cards
  factsT: 'What this PC does', factsS: 'Read from Windows, for the active plan', unreadFact: 'This could not be read on this PC.',
  factDisplay: 'Screen off after', factSleep: 'Sleep after', factMode: 'Power mode', factFast: 'Fast Startup', factHibernate: 'Hibernation', factModern: 'Modern Standby', factTrim: 'SSD TRIM', trimOn: 'On', trimOff: 'Off',
  batT: 'Battery', batS: 'Health and charge', batNone: 'This PC has no battery. It always runs from the wall.', batUnread: 'Windows did not report the battery\'s design and full capacity, so its health cannot be worked out.',
  batHealth: 'of original capacity', batDesign: 'Built for', batFull: 'Holds now', batNow: 'Charge now', wear_ok: 'Healthy', wear_warn: 'Worn', wear_bad: 'Worn out',
  modeT: 'Windows power mode', modeS: 'How Windows balances speed and power right now Press one to change it; press another to change back.', modeEfficiency: 'Best power efficiency', modeBalanced: 'Balanced', modePerformance: 'Best performance', modeMax: 'Maximum performance', modeOther: 'Custom',
  modeDoneT: 'Power mode changed', modeDoneS: 'History can put the old mode back.',
  drvT: 'Drives', drvS: 'What Windows reports', drvNone: 'Windows did not list any drive.',
  // plans
  plansT: 'Power plans', plansS: 'Every plan on this PC. The active one decides how Windows balances speed, heat and power.', plansNone: 'Windows listed no power plan.',
  planActive: 'Active', planBuiltin: 'Windows', planOwn: 'Made by Jylli', planUse: 'Use this plan', planCompare: 'Compare', planTidy: 'Tidy {n} plan(s)',
  stCpuMax: 'CPU max', stBoost: 'Boost', stAspm: 'PCIe links',
  cmpT: '{a} vs {b}', cmpS: 'Only settings Windows reports for both plans. Changed rows are highlighted.', sideAc: 'Plugged in', sideDc: 'On battery',
  grp_cpu: 'Processor', grp_links: 'Links and devices', grp_timeouts: 'Screen and sleep',
  an_cpuMin: 'CPU minimum state', an_cpuMax: 'CPU maximum state', an_boost: 'Boost mode', an_epp: 'Energy preference', an_parking: 'Cores kept awake', an_aspm: 'PCIe link power saving', an_usb: 'USB selective suspend', an_disk: 'Turn off the disk after', an_display: 'Screen off after', an_sleep: 'Sleep after', an_hibernate: 'Hibernate after',
  d_never: 'Never', d_sec: '{n} s', d_min: '{n} min', d_hour: '{n} h', d_pct: '{n}%', d_on: 'On', d_off: 'Off', d_num: '{n}', d_other: 'Other ({n})',
  d_aspmOff: 'Off', d_aspmModerate: 'Moderate', d_aspmMax: 'Maximum',
  d_boostOff: 'Off', d_boostEnabled: 'Enabled', d_boostAggressive: 'Aggressive', d_boostEfficientEnabled: 'Efficient enabled', d_boostEfficientAggressive: 'Efficient aggressive', d_boostAggressiveGuaranteed: 'Aggressive, guaranteed', d_boostEfficientGuaranteed: 'Efficient, guaranteed',
  toT: 'Screen and sleep · {plan}', toS: 'For the active plan', toNote: 'A change is written to the active plan, read back, and can be undone in History.',
  planSetT: '{name} is now active', planSetS: 'History can switch back.', toSetT: 'Timeout changed', toSetS: 'Read back from Windows.',
  mismatchGenT: 'Windows did not keep the change', changeFailT: 'The change failed', changeFailS: 'Nothing was changed.',
  err_busy: 'Another change is running. Try again in a moment.', err_invalid: 'That value is not allowed.', 'err_unknown-plan': 'That plan no longer exists. Rescan.', 'err_unknown-device': 'That device is no longer listed. Rescan.', err_unread: 'The setup could not be read. Rescan first.',
  err_refused: 'Windows refused the change.', err_unsupported: 'This PC does not support that.', 'err_nothing-to-do': 'Nothing to remove.',
  tidyT: 'Tidy power plans', tidyS: 'Pick the plans to remove. Each one is saved to a file first, so Undo in History brings it back. The active plan and Windows\' own plans are never offered.', tidyDupe: 'duplicate name', tidyGo: 'Remove {n} plan(s)',
  tidyDoneT: 'Removed {n} plan(s)', tidyDoneS: 'Each was saved first. History can bring it back.', tidyDoneBad: '{n} could not be removed.',
  // sleep and wake
  awakeT: 'Keeping the PC awake', awakeS: 'What has asked Windows not to sleep, right now', awakeUnread: 'Windows only lists this to an administrator, or it could not be read. Rescan.', awakeNoneT: 'Nothing is keeping it awake', awakeNoneS: 'Windows is free to sleep on its normal timer.',
  awakeNote: 'A program asking this is often fine (a video, a download). If none should be, close it and rescan.', rq_system: 'System', rq_awaymode: 'Away mode', rq_execution: 'Running',
  lastT: 'What woke it last', lastS: 'From the Windows wake history', lastUnread: 'The wake history could not be read.', lastNone: 'No wake is recorded since the last start.', lastCount: 'The PC woke {n} time(s). As Windows prints it:',
  devT: 'Devices allowed to wake the PC', devS: 'Switch off the ones that should not', devUnread: 'The device list could not be read.', devNone: 'No device is allowed to wake this PC.', devHid: 'Keyboards and mice are usually meant to wake the PC',
  wakeConfT: 'Stop {name} waking the PC?', wakeConfS: 'It will no longer be able to wake the PC from sleep. You can allow it again from History.', wakeConfOk: 'Stop it waking the PC', wakeDoneT: '{name} cannot wake the PC now', wakeDoneS: 'History can allow it again.',
  timersT: 'Wake timers', timersS: 'Programs that scheduled a wake-up', timersUnread: 'The timers could not be read.', timersNone: 'No program has scheduled a wake-up.',
  histWakeOff: '{name} stopped from waking the PC', histWakeOn: '{name} allowed to wake the PC', histMode: 'Windows power mode', histPlan: 'Power plan switched', histTidy: 'Removed plan "{name}"', histTimeout: '{what} ({side}): {from} to {to}',
  // energy
  meterT: 'What it draws', meterS: 'Live, once a second. Only what was measured.', meterNote: 'These are the parts that were measured. The wall socket delivers more (fans, drives, memory, the power supply\'s own losses).',
  batFlowNone: 'The battery driver reports no rate',
  sessT: 'Energy session', sessS: 'Watt-hours and cost between start and stop', sessIntro: 'Start a session, play or work as usual, then stop it to see how much energy the CPU and GPU used. Keep this tab open; leaving it ends the session. If a game starts, only the GPU and sensor readings continue.',
  priceK: 'Price per kWh', currencyK: 'Currency', sessStart: 'Start session', sessStop: 'Stop and save', sessNeedLive: 'The live view must be running to start a session.', sessSoFar: 'so far', sessTime: 'Time', sessCost: 'Cost', sessAvg: 'Average draw', sessGame: 'Game: {game}',
  sessSavedT: 'Session saved: {wh}', sessShortT: 'Session too short to keep', sessShortS: 'Sessions under 10 seconds are not saved.', sessFailT: 'Could not start the session', sessFailS: 'Try again in a moment.',
  priceBadT: 'That price is not valid', priceBadS: 'Use a number from 0 to 10 per kWh.', sessClear: 'Clear', sessClearT: 'Clear all sessions?', sessClearS: 'The saved energy sessions will be removed. This does not change any setting.',
  histT2: 'Earlier sessions', histS2: 'The last 20', sessNone: 'No session saved yet.', sessUnnamed: 'Session',
  // lanes and rows
  lane_plan: 'Plans', laneSub_plan: 'A plan built for your CPU', lane_links: 'Links', laneSub_links: 'Keeping the GPU and drives awake', lane_storage: 'Storage', laneSub_storage: 'Keeping the SSD fast', lane_startup: 'Startup', laneSub_startup: 'What happens when the PC starts',
  lane_retired: 'No longer offered', laneSub_retired: 'Earlier changes you can still put back',
  tagPremium: 'Premium', st_locked: 'Premium', unreadN: '{n} switch(es) could not be read on this PC', clearFilters: 'Clear filters',
  scanFailT: 'The scan failed', scanFailS: 'Nothing was changed. Try Rescan.', runFailT: 'The change failed', premiumT: 'Premium switch', premiumS: 'This switch needs Premium. The rest are free.', unlock: 'Unlock with Premium',
  histApply: 'Applied', histRestore: 'Restored',
  // findings
  fT_saver_on_desktop: 'Windows is on the Power saver plan', fS_saver_on_desktop: '{plan} caps how fast the CPU may run. On a desktop, Balanced is the normal plan.',
  fT_efficiency_mode_on_ac: 'Best power efficiency is on while plugged in', fS_efficiency_mode_on_ac: 'Windows is holding performance back to save power even though this laptop is on the charger. Balanced is the normal mode.',
  fT_aspm_on_desktop: 'PCIe links may sleep between bursts', fS_aspm_on_desktop: 'The active plan lets the GPU and NVMe links power down when idle. Waking them back up can cause small latency spikes. The switch in Tune turns it off.',
  fT_plan_clutter: '{n} duplicate power plan(s)', fS_plan_clutter: 'Several plans are named "{name}". They are harmless, but they make it hard to see which one is yours. Tidy them in Plans: each is saved first, so Undo brings it back.',
  fT_battery_worn: 'The battery holds {pct}% of its original charge', fS_battery_worn: 'Batteries lose capacity with age. Below 80% the runtime is clearly shorter; below 60% it is worn out for daily use. No setting changes this; a replacement does.',
  fT_sleep_never_on_battery: 'This laptop never sleeps on battery', fS_sleep_never_on_battery: 'Sleep after is set to Never for battery use, so a forgotten laptop can drain flat. Set a time in Plans.',
  fT_sleep_blocked: '{n} thing(s) are keeping the PC awake', fS_sleep_blocked: '{name} asked Windows not to sleep. That is normal while it works; if you did not expect it, look in Sleep & wake.',
  fT_wake_armed_many: '{n} devices can wake the PC', fS_wake_armed_many: 'Network cards and USB hubs are the usual cause of a PC that wakes by itself. Keyboards and mice are not counted. Choose which may wake it in Sleep & wake.',
  fT_wake_timers: '{n} wake timer(s) are set', fS_wake_timers: '{name} scheduled a wake-up. If the PC wakes at night, this is a likely cause.',
  fT_modern_standby: 'This PC uses Modern Standby', fS_modern_standby: 'Sleep here is a low-power idle state, not classic S3. Some wake and battery behaviour differs. This is how the hardware is built; no setting changes it.',
  fT_gpu_idle_draw_high: 'The GPU draws {w} W while idle', fS_gpu_idle_draw_high: 'A card that sits this high with no load usually cannot lower its memory clock, often because of several monitors or a high refresh rate. Fewer or slower displays bring it down.',
  fT_battery_drain_high: 'The battery drains {w} W at idle', fS_battery_drain_high: 'The CPU is nearly idle but the battery still loses {w} W. Something else is using power: screen brightness, a background program or a wake lock (see Sleep & wake).',
}

// Switches that only Auto-Optimize used before: the names and descriptions the rows show.
for (const [k, v] of Object.entries({"trim-enable":"Turn SSD TRIM back on","fast-startup-off":"Turn off Fast Startup"})) if (!LANG.en.tweakNames[k]) LANG.en.tweakNames[k] = v
for (const [k, v] of Object.entries({"trim-enable":"TRIM tells the SSD which blocks are free, so writes stay fast over time. Windows has it on by default; this only turns it back on if something switched it off.","fast-startup-off":"Makes Shut down a real shutdown instead of a hibernate-style start. Drivers and the kernel load fresh, which clears odd problems after updates, at the cost of a slightly slower start."})) if (!LANG.en.tweakDescs[k]) LANG.en.tweakDescs[k] = v

// Second pass: the stage meter, plan hero, plural forms ("{n}" = 1 uses the *_1 key) and the extra labels.
Object.assign(LANG.en.power2, {
 "meterHeroK": "CPU + GPU draw",
 "liveOn": "Live",
 "liveOff": "Live view off",
 "livePaused": "Paused",
 "flowAria": "Where the power goes: source, active plan, CPU and GPU",
 "meterNoneLive": "Waiting for a reading. Nothing is made up.",
 "meterCostHr": "About {c} per hour at this draw",
 "modeEfficiencyS": "Quietest, longest battery",
 "modeBalancedS": "The normal choice",
 "modePerformanceS": "Fastest, uses more power",
 "trim": "SSD TRIM",
 "stCpuRange": "CPU state range",
 "planInUse": "In use",
 "planSwitching": "Switching…",
 "othersT": "Other plans",
 "othersS": "{n} more on this PC. Switching is read back and can be undone.",
 "othersNone": "No other plan on this PC.",
 "cmpDiff": "{n} settings differ. Changed rows are highlighted.",
 "cmpSame": "These plans set everything Windows reports the same way.",
 "devWoke": "Woke the PC last time",
 "devOther": "Can wake the PC from sleep",
 "devAllow": "Allow {name} to wake the PC",
 "sessRecording": "recording",
 "cmpDiff_1": "1 setting differs. The changed row is highlighted.",
 "planTidy_1": "Tidy 1 plan",
 "tidyGo_1": "Remove 1 plan",
 "tidyDoneT_1": "Removed 1 plan",
 "tidyDoneBad_1": "1 could not be removed.",
 "histRestoreAll_1": "Put back 1 change",
 "fT_plan_clutter_1": "1 duplicate power plan",
 "fT_sleep_blocked_1": "Something is keeping the PC awake",
 "fT_wake_timers_1": "A wake timer is set",
 "vOpen_1": "A safe change is open",
 "vDrift_1": "Windows put 1 setting back",
 "bnDriftT_1": "Windows put 1 setting back",
 "bnRestartT_1": "1 change waits for a restart",
 "ctaApply_1": "Apply the recommended change",
 "ctaPutBack_1": "Put it back",
 "planTidy": "Tidy {n} plans",
 "tidyGo": "Remove {n} plans",
 "tidyDoneT": "Removed {n} plans",
 "tidyDoneBad": "{n} could not be removed.",
 "vOpen": "{n} safe changes are open",
 "vDrift": "Windows put {n} settings back",
 "bnDriftT": "Windows put {n} settings back",
 "bnRestartT": "{n} changes wait for a restart",
 "ctaApply": "Apply {n} recommended",
 "ctaPutBack": "Put {n} back",
 "fT_plan_clutter": "{n} duplicate power plans",
 "fT_sleep_blocked": "{n} things are keeping the PC awake",
 "fT_wake_timers": "{n} wake timers are set",
 "histRestoreAll": "Put back {n} changes"
})

Object.assign(LANG.en.power2, { meterHeroGpu: "GPU draw", meterHeroCpu: "CPU draw" })

Object.assign(LANG.en.power2, {"vCleanNotesS":"Nothing needs your attention. {n} notes below are worth a look.","vCleanNotesS_1":"Nothing needs your attention. One note below is worth a look."})

Object.assign(LANG.en.power2, {"lastCount":"The PC woke {n} times. As Windows prints it:","lastCount_1":"The PC woke once. As Windows prints it:","unreadN":"{n} switches could not be read on this PC","unreadN_1":"1 switch could not be read on this PC"})

// Retired switches: still listed on a PC where an older version applied them.
Object.assign(LANG.en.tweakDescs, {
  'directstorage-nvme': 'Raises the NVMe driver queue depth from 32 to 64 commands so the DirectStorage pipeline can run more reads in parallel. Also sets the DirectStorageEnabled and GDeflateEnabled hints on Windows 11. GDeflate hardware decompression works on NVIDIA 30 series and newer and on AMD RDNA3 and newer.',
  'nvme-latency': 'Turns off the performance counter and BusyPauseTime in the StorPort driver. Reduces random read latency.',
})
