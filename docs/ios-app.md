# iPhone app

The iPhone app is the Capacitor shell in `ios/` with the game **bundled inside** (built by
`npm run build:app`, copied by `CAP_SERVER_URL=none npx cap sync ios`). General shell notes:
[mobile-apps.md](mobile-apps.md).

## Staying in sync with the website

Apple reviews the copy inside the app. On every launch the app reads the live site's
`version.json` (every build writes `{ protocol, build, built }`, see `vite.config.ts`). If the site
is a newer build, the app switches to https://snipefight.com/ inside the same web view, native
bridge included (`server.allowNavigation`), so iPhone players always run the same version as the
web. Offline, slow (over 2.5 s) or any error: the bundled copy plays. Code: `switchToNewerSite()`
in `src/native.ts`. `?noupdate` turns it off; `?updatesite=URL` (dev builds) checks another site.

## Workflow: "iPhone app" (`.github/workflows/ios.yml`)

| Task | What it does |
| --- | --- |
| `test` (after merges: pushes to `dev`/`main` touching the app, or by hand; not on PRs) | Full simulator run with real taps (an XCUITest touch driver, `tools/ios-touch`): menu, tutorial, settings, photo picker, rotation, home button, online match vs a bot with real thumbs, home button mid-match, a whole Blitz series, the live-site switch. PASS/FAIL table on the run page. |
| `screens` | iPhone 17 Pro Max, iPad Pro 13", iPhone 16e: menu, Firing Range, match. Full-size copies (App Store screenshot candidates) in the `store-*` artifacts. |
| `join` | Puts the app in a room over the real internet for N minutes (cross-platform stress test seat). |
| `release` | Release archive for real iPhones; signed + uploaded to TestFlight when the secrets below exist. |

Screenshots are also printed into the job log (`SHOT name part` lines): rebuild them with
`node tools/mobile-ci/shots-from-log.cjs job.log out/`.

### Putting the iPhone app into a room (stress test)

```sh
gh api -X POST repos/yusefmustafa/iso-sniper/actions/workflows/ios.yml/dispatches -f ref=dev \
  -f 'inputs[task]=join' -f 'inputs[room]=abcd1234' -f 'inputs[role]=bot' \
  -f 'inputs[name]=iPhone' -f 'inputs[minutes]=15'
```

- `role`: `bot` (the app joins and plays itself, default), `idle` (joins as a player who stands
  still; dev flavor only), `host` (the app creates the room as a bot and starts once `players` are in).
- `relay`: empty = the game's public Nostr relays (what real players use).
- `flavor`: `dev` (default) or `prod`.
- The log prints `SNIPEFIGHT_APPLOG platform=ios mode=… peers=… rttMs=… rollbacks=… desync=…
  phase=… game=… wins=…` every 5 s and a screenshot every minute (`SHOT ios-join-NNN`).
- The simulator build is made in the run's first job (~6 min), so the app enters the room ~10 min
  after dispatch. Several join runs can run at once.

Locally on a Mac with Xcode: `OUT=out APP_PATH=<App.app> ROOM=abcd1234 bash tools/mobile-ci/ios-join.sh`.

## What needs yusef (Apple account)

1. **Apple Developer Program** ($99/yr) and the **Team ID** (developer.apple.com > Membership).
2. **Bundle id** `com.snipefight.app`: confirm (permanent after the first upload).
3. **App Store Connect app record**: My Apps > + > New App, iOS, name "Snipefight", bundle id above, SKU anything.
4. **API key** for CI uploads: App Store Connect > Users and Access > Integrations > App Store Connect API >
   Team Keys, role **Admin** (needed for cloud signing). Then repo secrets (Settings > Secrets and
   variables > Actions): `APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` (the .p8 file's text).
   After that, run the workflow with task `release` and the build lands in TestFlight.
5. **Store listing**: privacy policy URL, support URL, description, age rating questionnaire,
   App Privacy answers, screenshots (6.9" iPhone + 13" iPad, from the `screens` task).
6. **TURN Worker**: paste `cloudflare/turn-worker.js` and `cloudflare/events-worker.js` into Cloudflare
   (the bundled copy calls them from `capacitor://localhost`; without it, players on strict networks
   can't connect from the app until it switches to the live site).
