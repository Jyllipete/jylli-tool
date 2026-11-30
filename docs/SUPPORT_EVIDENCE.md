# Support bundle: evidence

Settings > Privacy > Support bundle (2026-11-30). One text file for a Discord ticket, previewed first, then saved or sent. It replaces the old "Export report", which wrote a thin file to the Desktop without asking.

## What is in it
`lib/support/bundle.js` is the only place that decides. Keep this list in step.
- App version, language, date.
- Windows build, CPU, memory, GPU, system drive type, laptop, Wi-Fi, FiveM installed, uptime, administrator.
- Premium or free, signed in or not.
- The last Diagnostics checkup (score, grades, findings), fixes run, fix checks, frozen programs.
- The last 200 change journal entries with values.
- Exportable settings only (the same list as a settings backup).
- The last 400 activity log lines (`jt_activity.log`, new in this change) and the last 60 sign-in and plan lines.

## What is left out
Discord name and id, PC name, Windows user name (also in paths), IP, MAC, DHCP and adapter ids, DNS suffix, Wi-Fi names, e-mail addresses, Windows account ids, sign-in tokens. Public DNS addresses stay.

Redaction is `lib/privacy.js` `redact()`. It is pattern based: free text the app did not expect (a custom game name, a folder the user named after themselves) can still say something personal. The sheet says so and shows the exact text.

## Sending
`POST /v2/support-bundle` on jylli-bot with the app's session. The bot takes the Discord user from the token only, allows 3 per user per 10 minutes, posts into that user's own open ticket and stores nothing. The public ticket transcript names the file and does not link it (also a saved bundle uploaded by hand). The ticket message shows the sender and a six-line summary.

## Checked
- Unit tests in both repos.
- On DESKTOP-DBONSL1, a bundle built from this PC's real `ipconfig`, `getmac` and `netsh` output, journal and settings: user name, PC name, both IP addresses, both MAC addresses and the Wi-Fi name were absent. The check found the Wi-Fi name under "Profile" and the DNS suffix surviving; both were fixed.
- Bot deployed 2026-11-30; the live route answers 401 without a session.
- Live send 2026-11-30 (app from source, not elevated): "no open ticket" first, then posted into a real ticket. After closing it, the transcript showed the message, the summary and the file name marked "ei mukana transkriptissa", not linked (seen in a screenshot).

## Not verified
- The packaged, elevated app.

Back to [[Home]]
