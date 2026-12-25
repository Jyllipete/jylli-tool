# Art: pictures of games and programs

Every picture Jylli shows for a game or program, and where it came from. The only list the app reads is `lib/art/catalog.js`; pages draw through `js/ui/art.js`.

## Rights
Covers and logos belong to their publishers. Steam's store art is official and SteamGridDB art is fan-made; **no licence to redistribute any of it was found**. To drop or swap one, replace the file and edit `lib/art/catalog.js`. All downloaded 2026-12-25 and converted to WebP / SVG.

## Three levels
1. Shipped art (this file) for 20 games and 33 programs.
2. From this PC: Steam's library cache (`library_600x900` / `library_capsule`, `header`), an Xbox game's `MicrosoftGame.config` logos, the largest icon inside a program's own file (`lib/art/exe-icon.js`). Nothing is downloaded by the app.
3. A tile with the icon at no more than its real size, tinted from its own colour; with no icon, a monogram.

## Checked (2026-12-25)
- Every shipped file exists with the right shape (`test/art.test.js`) and loads in Electron from `file://` under the app's CSP (93 files).
- Real handlers in a hidden Electron window on a real PC: Steam covers from the real cache, icons of real programs, network and missing paths refused. 39 running programs: 21 had an icon, median 0.5 ms, max 2.4 ms, so there is an in-memory cache only, no disk cache.
- Screens by eye in the preview on a synthetic PC, EN and FI, dark and (some) light.

- Full app from source on that PC (2026-12-25, copy of the data folder, not admin): Home, Games, Automation, Startup, Processes, Debloater programs (56 of 194 had a picture, the rest a monogram).

## Not verified
Xbox logo files on a real Xbox game, the Auto-Optimize tuner rows on screen, the packaged build.

## Games
### fivem
- tall: SteamGridDB grids 127071 / 127070 by GabrielXZLIVE
- wide: SteamGridDB grids 127071 / 127070 by GabrielXZLIVE
- icon: crop of the tall cover

### fortnite
- tall: https://cdn2.steamgriddb.com/grid/9b5ea3a1e699867647cebf423299f526.png
- wide: cropped from the tall cover
- icon: the icon the app already shipped (assets/games/*.ico until 2026-12-25)

### gtav
- tall: https://shared.steamstatic.com/store_item_assets/steam/apps/271590/library_600x900_2x.jpg
- wide: https://shared.steamstatic.com/store_item_assets/steam/apps/271590/capsule_616x353.jpg
- icon: the icon the app already shipped (assets/games/*.ico until 2026-12-25)

### valorant
- tall: https://cdn2.steamgriddb.com/grid/b46469c5851be7facec604ceeef9aaaf.jpg
- wide: composed: https://cdn2.steamgriddb.com/hero/fb6c84779f12283a81d739d8f088fc12.jpg + the white wordmark from https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/valorant.png
- icon: the icon the app already shipped (assets/games/*.ico until 2026-12-25)

### arma-reforger
- tall: https://shared.steamstatic.com/store_item_assets/steam/apps/1874880/library_600x900_2x.jpg
- wide: https://shared.steamstatic.com/store_item_assets/steam/apps/1874880/capsule_616x353.jpg
- icon: the icon the app already shipped (assets/games/*.ico until 2026-12-25)

### minecraft
- tall: https://cdn2.steamgriddb.com/grid/0ed5055450adbd836945761a6fa43ee0.jpg
- wide: https://cdn2.steamgriddb.com/grid/6a482b51565ccaf7fdf9d0c9293d06a1.png
- icon: the icon the app already shipped (assets/games/*.ico until 2026-12-25)

### cs2
- tall: https://shared.steamstatic.com/store_item_assets/steam/apps/730/library_600x900_2x.jpg
- wide: https://shared.steamstatic.com/store_item_assets/steam/apps/730/capsule_616x353.jpg
- icon: the icon the app already shipped (assets/games/*.ico until 2026-12-25)

### apex
- tall: https://shared.steamstatic.com/store_item_assets/steam/apps/1172470/b727d513ccbd272e35095089837d386176c59a97/library_capsule_2x.jpg
- wide: https://shared.steamstatic.com/store_item_assets/steam/apps/1172470/c8ea539414b719b955aa29f848b0fc4bba4dc867/capsule_616x353.jpg
- icon: the icon the app already shipped (assets/games/*.ico until 2026-12-25)

### warzone
- tall: composed: https://shared.steamstatic.com/store_item_assets/steam/apps/1962663/library_hero.jpg + the CALL OF DUTY / WARZONE part of https://shared.steamstatic.com/store_item_assets/steam/apps/1962663/logo.png
- wide: https://shared.steamstatic.com/store_item_assets/steam/apps/1962663/capsule_616x353.jpg
- icon: the icon the app already shipped (assets/games/*.ico until 2026-12-25)

### rust
- tall: https://shared.steamstatic.com/store_item_assets/steam/apps/252490/library_600x900_2x.jpg
- wide: https://shared.steamstatic.com/store_item_assets/steam/apps/252490/capsule_616x353.jpg
- icon: the icon the app already shipped (assets/games/*.ico until 2026-12-25)

### the-finals
- tall: https://shared.steamstatic.com/store_item_assets/steam/apps/2073850/library_600x900_2x.jpg
- wide: https://shared.steamstatic.com/store_item_assets/steam/apps/2073850/capsule_616x353.jpg
- icon: the icon the app already shipped (assets/games/*.ico until 2026-12-25)

### r6siege
- tall: https://shared.steamstatic.com/store_item_assets/steam/apps/359550/library_600x900_2x.jpg
- wide: https://shared.steamstatic.com/store_item_assets/steam/apps/359550/capsule_616x353.jpg
- icon: the icon the app already shipped (assets/games/*.ico until 2026-12-25)

### overwatch2
- tall: https://shared.steamstatic.com/store_item_assets/steam/apps/2357570/library_600x900_2x.jpg
- wide: https://shared.steamstatic.com/store_item_assets/steam/apps/2357570/capsule_616x353.jpg
- icon: the icon the app already shipped (assets/games/*.ico until 2026-12-25)

### tarkov
- tall: https://shared.steamstatic.com/store_item_assets/steam/apps/3932890/d3ff274de21621dfe881c18dcaae94ff2c5be2d7/library_capsule_2x.jpg
- wide: https://shared.steamstatic.com/store_item_assets/steam/apps/3932890/4e93057a6c2143d5bd566ee7de79924ccb794d0c/capsule_616x353.jpg
- icon: https://cdn2.steamgriddb.com/icon/9134cb9c70e4852de2dac5266c8df7c0.png

### squad
- tall: https://shared.steamstatic.com/store_item_assets/steam/apps/393380/library_600x900_2x.jpg
- wide: composed: https://shared.steamstatic.com/store_item_assets/steam/apps/393380/library_hero.jpg + https://shared.steamstatic.com/store_item_assets/steam/apps/393380/logo.png
- icon: https://cdn2.steamgriddb.com/icon/1290f8ddaed5370bff8171a2c4ddd0db/32/256x256.png

### dayz
- tall: https://shared.steamstatic.com/store_item_assets/steam/apps/221100/library_600x900_2x.jpg
- wide: https://shared.steamstatic.com/store_item_assets/steam/apps/221100/capsule_616x353.jpg
- icon: the icon the app already shipped (assets/games/*.ico until 2026-12-25)

### cyberpunk
- tall: https://shared.steamstatic.com/store_item_assets/steam/apps/1091500/library_600x900_2x.jpg
- wide: https://shared.steamstatic.com/store_item_assets/steam/apps/1091500/capsule_616x353.jpg
- icon: the icon the app already shipped (assets/games/*.ico until 2026-12-25)

### rdr2
- tall: https://shared.steamstatic.com/store_item_assets/steam/apps/1174180/library_600x900_2x.jpg
- wide: https://shared.steamstatic.com/store_item_assets/steam/apps/1174180/capsule_616x353.jpg
- icon: the icon the app already shipped (assets/games/*.ico until 2026-12-25)

### pubg
- tall: https://shared.steamstatic.com/store_item_assets/steam/apps/578080/library_600x900_2x.jpg
- wide: https://shared.steamstatic.com/store_item_assets/steam/apps/578080/capsule_616x353.jpg
- icon: the icon the app already shipped (assets/games/*.ico until 2026-12-25)

### rocketleague
- tall: https://shared.steamstatic.com/store_item_assets/steam/apps/252950/library_600x900_2x.jpg
- wide: https://shared.steamstatic.com/store_item_assets/steam/apps/252950/capsule_616x353.jpg
- icon: https://cdn2.steamgriddb.com/icon/f1e513f02d2dbe70b939178cb7d4fbac/32/1024x1024.png

## Programs
| File | Source |
|---|---|
| armoury.svg | https://cdn.jsdelivr.net/npm/simple-icons/icons/republicofgamers.svg |
| battlenet.svg | https://cdn.jsdelivr.net/npm/simple-icons/icons/battledotnet.svg |
| brave.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/brave.svg |
| chrome.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/google-chrome.svg |
| discord.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/discord.svg |
| dropbox.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/dropbox.svg |
| ea.svg | https://cdn.jsdelivr.net/npm/simple-icons/icons/ea.svg |
| edge.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/microsoft-edge.svg |
| epic.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/epic-games-light.svg |
| firefox.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/firefox.svg |
| gdrive.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/google-drive.svg |
| ghub.svg | https://cdn.jsdelivr.net/npm/simple-icons/icons/logitechg.svg |
| gog.svg | https://cdn.jsdelivr.net/npm/simple-icons/icons/gogdotcom.svg |
| icue.svg | https://cdn.jsdelivr.net/npm/simple-icons/icons/corsair.svg |
| medal.webp | https://medal.tv/medal-pages/brand/medal-logo.png (the mark, recoloured white) |
| nvidia.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/nvidia.svg |
| obs.svg | https://svgl.app/library/obs.svg |
| onedrive.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/microsoft-onedrive.svg |
| opera.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/opera.svg |
| overwolf.svg | https://www.overwolf.com/.content/assets/svg/branding2021/sprite.svg (symbol ow-symbol, coloured) |
| playnite.svg | https://raw.githubusercontent.com/JosefNemec/Playnite/master/media/playnite-logo-default.svg |
| riot.svg | https://cdn.jsdelivr.net/npm/simple-icons/icons/riotgames.svg |
| slack.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/slack.svg |
| spotify.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/spotify.svg |
| steam.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/steam.svg |
| synapse.svg | https://cdn.jsdelivr.net/npm/simple-icons/icons/razer.svg |
| teams.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/microsoft-teams.svg |
| ubisoft.svg | https://cdn.jsdelivr.net/npm/simple-icons/icons/ubisoft.svg |
| vscode.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/vscode.svg |
| wallpaper.webp | https://cdn2.steamgriddb.com/icon/3bc3ad544fbb6f2782a31d39757ffa66/32/512x512.png |
| whatsapp.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/whatsapp.svg |
| xbox.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/xbox.svg |
| zoom.svg | https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/zoom.svg |
