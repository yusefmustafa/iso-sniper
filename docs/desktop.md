# Windows, Mac and Linux app (Steam)

The desktop app is the web game inside [Electron](https://www.electronjs.org) (Chromium). The whole
game ships in the app (`desktop/web`); nothing loads from snipefight.com except what the website also
calls (Nostr relays for finding players, the TURN relay credentials, analytics).

| Piece | Where |
| --- | --- |
| App (window, fullscreen, links, Steam) | `desktop/main.cjs` |
| Bridge to the page (`window.snipefightDesktop`) | `desktop/preload.cjs` |
| Packaging config (electron-builder) | `desktop/package.json` → `build` |
| Game side (Quit button, Steam room presence, `?applog`) | `src/native.ts` (`startDesktopShell`) |
| CI: build all three + play a match | `.github/workflows/desktop.yml`, `tools/desktop-ci/run.sh` |

## How it serves the game

The app answers `https://snipefight.com/` itself from its own files (`/dev/` for the dev flavor). The
page therefore has the website's own origin: `/api/turn` and `/api/e` are same-origin calls that go out
to the real site, invite links are normal snipefight.com links, and the Cloudflare Workers need **no
change**. Any URL that isn't one of the bundled files goes to the network as usual. Saves (name,
settings, stats) live in the app's own profile, separate from any browser.

## What it adds over the website

- Starts **fullscreen**; F11 or Alt+Enter toggles a window. Window size/fullscreen are remembered.
- **Quit** button on the main menu.
- **Controllers** work as in Chrome (Gamepad API). Under Steam, Steam Input shows pads as an Xbox pad.
- **Joining**: "Join with code" also takes a whole pasted invite link. The app opens rooms from
  `--join=ROOM`, `snipefight://join/ROOM` links, or a second launch (handed to the running copy).
- **Steam** (when Steam starts it, or `steam_appid.txt` sits next to the exe): friends list shows the
  game, and while you're in a room friends get **Join game**, which launches Snipefight with
  `--join=ROOM`. Shift+Tab overlay. Without Steam it runs normally.
  Not yet: joining a friend from the Steam friends list while *your* game is already running (needs a
  Steam callback that the steamworks.js version used here doesn't expose), achievements, Steam
  accounts.
- The game never sleeps when the window is in the background (matches keep ticking).

## Build it yourself

Node 22. From the repo root:

```sh
npm ci
npm run build:desktop        # store game into desktop/web  (build:desktop:dev = dev build with test hooks)
cd desktop
npm ci
npm start                    # run it from source
npx electron-builder --win   # or --mac / --linux: zipped app in desktop/dist
```

Windows builds should be made on Windows (CI does all three). Builds are **unsigned** for now: Steam
doesn't need Windows signing, and Mac apps installed through Steam don't get the "downloaded from the
internet" block, but a signed + notarized Mac build (Apple Developer Program) is safer before launch.

## Command line (tests and the cross-platform stress run)

```
Snipefight --join=ROOM --query="autojoin=Name&applog&relay=ws://host:7777" --windowed --width=1280 --height=720 \
           --allow-multiple --no-mdns --shot-dir=DIR --shot-every=15 --quit-after=120 --console
```

`autojoin` only works in the dev flavor. `--allow-multiple` gives each copy its own profile
(`--profile=NAME` to reuse one). `--console` (or `applog`) prints the page console to stdout, with
`SNIPEFIGHT_APPLOG ... fps= peers= rttMs= rollbacks= desync=` every 5 s. `tools/desktop-ci/run.sh`
is the full "bot hosts, app joins" test (`APP=electron` runs from source).

## Steam upload

Upload the unpacked folders (`desktop/dist/win-unpacked`, `mac-universal/Snipefight.app`,
`linux-unpacked`) from a **prod** flavor build (Actions → Desktop app → Run workflow → flavor prod) as
three depots with SteamPipe. Launch options: `Snipefight.exe` (Windows), `Snipefight.app` (Mac),
`Snipefight` (Linux / Steam Deck). Put the App ID in `steam_appid.txt` next to the exe only for local
testing; Steam sets it itself when it launches the game.
