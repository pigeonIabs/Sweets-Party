# Free private portable online play

The game folder runs the game and its room service from one Windows computer. Rooms are stored locally. Required Node.js and Cloudflare tools are prepared automatically under LocalAppData outside the game folder.

## Build and run

Double click `launch-game.bat` in the extracted Windows game folder. Keep the entire folder together, including `window`. The launcher checks Node.js and Microsoft WebView2, installs missing runtimes and starts the local game in a dedicated window. It tests WebGL 2 and retries once using Windows software rendering if needed. Use `launch-game.bat --software` to request software rendering directly. Graphics diagnostics go to `%LOCALAPPDATA%\Kirby's Sweets Party\graphics.log`.

Use `play-in-browser.bat` or `launch-game.bat --browser` for the original browser mode. Use `--no-open` to run the host only. The game window has its own persistent profile under `%LOCALAPPDATA%\Kirby's Sweets Party\window`. To access previous browser progress, use the original browser profile and local port. The launcher does not import or change browser data.

Select the round table or `Play`, then choose `Multiplayer`. Choose `Host online room` to start immediately with a random 5-character code (or type a custom 3 to 12 character code). Friends anywhere in the world who have the game simply enter that 5-character code under `Multiplayer` and choose `Join room` to connect directly peer-to-peer over encrypted WebRTC.

For friends without the game installed, or on strict networks that block direct peer-to-peer UDP, click `Copy browser link` inside the party lobby. That prepares Cloudflare under LocalAppData, verifies a temporary HTTPS address globally (with automatic HTTP/2 fallback), and copies a secure invite link containing the room's join key. Friends open that link in any browser and join the exact same table alongside peer-to-peer players. Keep the launcher window open for the whole party session.

The host can lock or unlock the lobby at any time and remove unwanted guests before starting. Hidden decks, RNG seeds, and opponents' unconfirmed opening drafts stay redacted on the host, and in-game match cheats stay disabled in online multiplayer rooms.

Online waiting rooms support any valid mix of human and AI players. The host controls the AI seat count and each AI difficulty before starting. A human joining a filled waiting room takes a reserved AI seat automatically.

The room is a persistent party lobby. After a match, the host returns the whole party to the lobby, switches between Classic and Extended, changes seats, and starts another match. Everyone keeps the same room code and player seat. The host can also end an active match and return the party to the lobby from the game header.

Peer-to-peer connections use AES-256-GCM encrypted WebRTC signaling across redundant public Nostr relays, ECDSA P-256 peer identities, Cloudflare and Google STUN servers, and DTLS-encrypted DataChannels. Optional browser invite links use a temporary `trycloudflare.com` HTTPS address that hides the host's IP address and requires no port forwarding. Cloudflare operates the optional HTTPS relay and Quick Tunnels carry no uptime guarantee.

Players only need the invite link and a current browser. The host computer must stay awake and connected until the party session ends. A fresh temporary public address is created when the host first creates an online room. Closing the launcher window shuts down the local host, closes its Cloudflare connector, and releases online room codes. Solo saves and the private session key live under `%LOCALAPPDATA%\Kirby's Sweets Party\state` outside the copied game folder. Browser profile preferences live in browser storage for each site, while the active room synchronizes player names and custom pictures to every player. The `PORT`, `KSP_DATA_FILE`, and `KSP_ALLOWED_ORIGINS` environment variables can change advanced local settings.

For development, `npm.cmd run dev` remains the local solo game with AI rivals and untimed turns. Human multiplayer rooms with timed turns are created from the main menu.

## Host responsibilities

The host owns room persistence, session verification, action validation through the shared game reducer, and multiplayer turn deadlines. Browser clients receive live room snapshots through an event stream and submit only game actions.

## Preparing a Windows copy for offline setup

Target current Windows 10 or 11 with .NET Framework 4.8. The game ships with WebView2 loaders for x86, x64 and ARM64. For a PC without a current WebView2 runtime or internet access, place the matching [Microsoft Evergreen Standalone Installer](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) beside `launch-game.bat` with its original filename, such as `MicrosoftEdgeWebView2RuntimeInstallerX64.exe`. Setup checks the Microsoft signature and rechecks the installed runtime. A managed PC can restrict installation or GPU features.

On a PC with Node.js 20.19.0 or newer, the launcher can use the installed copy. Otherwise it checks the per-user cache, then an optional official Node ZIP beside `game\launch-game.bat`, then the online installer. Copy the appropriate ZIP into the playable folder before sharing it. Keep its original name and leave it compressed.

| Windows processor | Optional offline file |
| --- | --- |
| Intel or AMD 64-bit | [node-v24.24.0-win-x64.zip](https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip) |
| ARM64 | [node-v24.24.0-win-arm64.zip](https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-arm64.zip) |
| 32-bit x86 | [node-v22.24.0-win-x86.zip](https://nodejs.org/dist/v22.24.0/node-v22.24.0-win-x86.zip) |

Setup checks both the ZIP and the extracted executable against the publisher hashes in `install-dependencies.ps1`. When refreshing the offline versions, update both hashes from the matching release's `SHASUMS256.txt`, the version, and the links above. Browser invite links still need internet access.

To prepare or repair just the local runtime without starting the game, run this in Command Prompt from the playable folder.

```bat
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install-dependencies.ps1 -NeedNode -NeedWebView -Diagnose
```

Use `-NeedTunnel` in place of `-NeedNode` to check the optional Cloudflare tool. The latest failure report and activity log are `dependency-error.json` and `dependency-install.log` under `%LOCALAPPDATA%\Kirby's Sweets Party\dependencies`. Review paths for personal details before sharing logs. Saved games live in a separate folder.

## Rebuild the portable folder

The compiled Windows shell and its SDK files ship in `game/window`. After editing `development/windows/GameWindow.cs`, run `tools/build-window.ps1` on Windows with the .NET Framework compiler. The script uses the [WebView2 1.0.3537.50 NuGet package](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3537.50) in the local NuGet cache or the extracted package directory supplied through `-Sdk`.

When starting from `game-source.zip`, extract the archive and open Command Prompt in the folder containing `package.json`. Run these commands with Node.js 20.19.0 or newer and npm on PATH.

```bat
npm.cmd ci
npm.cmd run build:portable
game\launch-game.bat
```

The build creates `game/host.mjs` and `game/web/index.html`. Development dependencies stay outside the game folder. The build includes the 3D cottage, its compressed mesh and the day and night artwork. The [artwork rebuild instructions](development/cottage/README.md) are only needed for changes to those source assets.

The portable host and `npm.cmd run preview` serve the packed scripts, styles and WebAssembly at their normal URLs. Keep the host and web directory together when copying the game. The build keeps superseded files for open tabs in `output/.sweets-web/` outside the portable folder. Later builds clear retired files after 24 hours. Only the current files in `game/` are needed on another computer.
