# Roadmap

Built from the evidence docs. Rule: unverified = not shipped.

## Next
- Run the real-PC list for the tuner, delay readings and the "got slower" warning before any release. See [[TUNER_EVIDENCE]].
- Run the real-PC list for the GPU tab before any release: apply and undo every NVIDIA driver setting with NVIDIA Control Panel open, speed check noise floor, one power finder run. See [[GPU_EVIDENCE]].
- NVIDIA V-Sync and G-SYNC per game (in the public NVAPI header, not offered yet). Low-latency mode, Smooth Motion and per-game ReBAR are not in the header. See [[COMPETITOR_LUMIN]].
- Rebuild the BIOS Instruments (Hyper-V, C-states, Intel power, RAM stress, LHM sensors, boot chronicle, stability check) inside the workstation. Their handlers still live in `main.js`. See [[BIOS_EVIDENCE]].

## Blocked / needs verification
- **BIOS setting names:** aliases and option labels are verified only on the HP ProBook 440 G8. Other boards need real dumps, and the brand menu hints are worded "usually". See [[BIOS_EVIDENCE]].
- **Native NVMe driver (`nvmedisk.sys`):** sources conflict on whether the workaround still works, and a wrong guess can leave Windows unbootable. Verify on a machine with a restore point first. See [[TWEAK_EVIDENCE]].
- **amd-\* registry tweaks:** the `KMD_*` keys are unverified, so they stay out. See [[TWEAK_EVIDENCE]].
- **Memory Integrity auto-enable (13 Oct 2026):** wording updated in audit 2 (14 Nov 2026); re-measure on a real PC when post-rollout benchmarks exist. See [[TWEAK_EVIDENCE]].

## Parked (no credible evidence)
- CPU Curve Optimizer: a real gain, but it needs a kernel driver, per-CPU support and stability testing. See [[COMPETITOR_LUMIN]].
- Defender game-folder exclusions (removed for security in commit 2f50738)
- Win32PrioritySeparation variants, HPET bcdedit, NetworkThrottlingIndex, Dev Drive for games
- `fivem-commandline` stays retired (it overwrote the user's `commandline.txt`). See [[FIVEM_EVIDENCE]].

## Ideas
- 

Back to [[Home]]
