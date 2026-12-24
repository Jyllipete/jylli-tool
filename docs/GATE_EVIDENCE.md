# Sign-in screen ("Machined lock"): what was checked

2026-12-24, on the gaming desktop (RTX 5070). Not released.

## How
The real app ran off screen and muted with its own throwaway profile, against the real `jylli-bot` server code on 127.0.0.1 with a
stand-in Discord (token exchange, user and member lookups replaced; temporary signing keys). The browser step was made by requesting
the bot's callback, which follows the real loopback redirect to the result page.

## Real app, scripted
| Case | Result |
|---|---|
| Cancelled in Discord | own text, try again offered |
| Not in the server | "not in the Jylli Tool server", join + check again |
| Banned | own text, no retry button (saved-session link only) |
| Bot restarted while waiting | "sign-in link expired" at once, no 2 minute wait |
| Bot unreachable while waiting, then back | "Connection lost, still trying", then signed in |
| Session ended while the app was open | gate returns, sign-in works again |
| Bot unreachable at start | offline text |
| Too many attempts | rate limit text |
| Approval | window brought forward 1.35 s after it; screen gone after 3.3-3.4 s (old screen, same rig: 3.7 s) |
| WebGL2 refused | flat dial through the whole flow, approval to gone 2.65 s |

## Looks, speed, sound
- Previews: 1060x660, 1280x820, 1920x1080, narrow, EN and FI, all 8 themes, light mode (the screen stays black), reduced motion.
- A first sign-in shows the default accent: the app applies a saved theme only after sign-in.
- Idle at 1920x1080: median frame 5.0 ms, p95 10.1 ms.
- Sound rendered offline: peak -11.7 dBFS (-9.4 in a full recorded run), no step over 0.021, 0.08 % of the energy under 100 Hz.
- Browser page: every outcome at desktop and 375 px, without scripts, Jylli Mods variant, served with the server's content policy.

## Not checked
- A real Discord sign-in (needs the owner's account).
- The sound has not been judged by ear.
- Taking focus from another app on a real desktop: the calls were observed, not Windows' answer.
- The test VM run was stopped in favour of this PC.
