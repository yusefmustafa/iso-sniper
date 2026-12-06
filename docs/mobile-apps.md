# iOS and Android apps

The apps are the web game inside a native shell ([Capacitor](https://capacitorjs.com) 9). The whole
game, menus included, runs in the phone's own web view (WKWebView on iOS, Android System WebView),
served from files inside the app, so it starts offline-fast and needs no server beyond what the
website already uses (Nostr relays for signaling, the TURN Worker, analytics).

| Piece | Where |
| --- | --- |
| Shell config (app id `com.snipefight.app`, name, splash) | `capacitor.config.ts` |
| Android Studio project | `android/` |
| Xcode project (Swift Package Manager, no CocoaPods) | `ios/App/App.xcodeproj` |
| In-app code (deep links, share sheet, `?applog`) | `src/native.ts` |
| Icon + splash sources (`node tools/app-icons.cjs tools/app-icon.svg assets`) | `assets/` |
| CI: build + emulator/simulator test run | `.github/workflows/mobile.yml`, `tools/mobile-ci/` |

## What differs from the website

- **Links.** The app is served from `capacitor://localhost` (iOS) / `https://localhost` (Android), so
  share links, `/api/turn` and `/api/e` point at the real site instead (`SITE_URL`: snipefight.com for the
  store build, snipefight.com/dev/ for the dev build). The two Workers allow those two origins
  (`cloudflare/*-worker.js`): **paste the updated Worker code into Cloudflare**, or the app plays without
  the TURN relay and sends no analytics.
- **Deep links.** `snipefight://join/ROOM` opens a match. Opening https://snipefight.com links in the app
  (Universal Links / App Links) needs the Apple Team ID and the Android signing key fingerprint, then
  `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` on the site.
- **Native touches.** Landscape only, full screen (no status/navigation bars), screen stays awake,
  edge swipes go to the game first on iOS, native share sheet for invites.

## Build it yourself

Node 24 (the Capacitor CLI needs it). Then:

```sh
npm ci
npm run build:app:dev        # or build:app for the production game
npx cap sync                 # copies dist-app into both native projects
npx cap open ios             # Xcode: pick a simulator or your iPhone, Run
npx cap open android         # Android Studio: Run
```

On a real iPhone, Xcode needs your Apple ID under Signing & Capabilities (a free account works for
your own phone for 7 days; TestFlight and the App Store need the $99/yr Developer Program). Debug
builds can be inspected from Safari's Develop menu (iOS) or chrome://inspect (Android).

## CI test run

The **Mobile apps** workflow (Actions tab, or any PR touching the shell) builds both apps and runs them
on GitHub's machines: an Android emulator (software GPU, so its frame rate is far below a phone's) and
an iPhone simulator (Apple Silicon Mac). Each run screenshots the menu, then opens
`snipefight://join/<room>?autojoin=Tester&applog`, which joins a room hosted by a headless bot on the
same runner and logs `SNIPEFIGHT_APPLOG fps=… peers=… rttMs=…` every 5 s. Screenshots, logs and the
installable debug APK are the run's artifacts. `?autojoin` only works in dev builds.
