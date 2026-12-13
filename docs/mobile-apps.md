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

## Live site or bundled copy (yusef 2026-12-12)

- **Android loads the live site.** `capacitor.config.ts` sets `server.url` to https://snipefight.com/, so the
  app always runs the same version as the website (every ship reaches it at once; app and web players never
  split on the network version). It carries only `app-shell/offline.html` (from `tools/app-shell.html`), shown
  when the site can't load; it retries by itself when the connection comes back. `CAP_SERVER_URL` at sync time
  picks another site (`https://snipefight.com/dev/` for a dev app: it shows the Cloudflare Access login once).
- **iOS carries its own copy** (`CAP_SERVER_URL=none`: no server.url, webDir `dist-app`) and hands over to the
  live site when it is newer (Apple rejects apps that are only a website).

## What differs from the website

- **Links.** A bundled app is served from `capacitor://localhost` (iOS) / `https://localhost` (Android), so
  share links, `/api/turn` and `/api/e` point at the real site instead (`SITE_URL`: snipefight.com for the
  store build, snipefight.com/dev/ for the dev build). The two Workers allow those two origins
  (`cloudflare/*-worker.js`): **paste the updated Worker code into Cloudflare**, or the app plays without
  the TURN relay and sends no analytics.
- **Deep links.** `snipefight://join/ROOM` opens a match. Opening https://snipefight.com links in the app
  (Universal Links / App Links) needs the Apple Team ID and the Android signing key fingerprint, then
  `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` on the site.
- **Native touches.** Landscape only, full screen (no status/navigation bars), screen stays awake,
  edge swipes go to the game first on iOS, native share sheet for invites.
- **Android back button** (`src/nativeBack.ts`): does what B does on a controller (closes the open panel or
  menu); in a match it opens / closes the pause menu; on the front screen the app goes to the background.

## Android release (Google Play)

The **Mobile apps** workflow builds the store app on every run: `snipefight-1.0.<run>.aab` (upload this to
Play) and `snipefight-release.apk` (install on a phone to try it), versionCode = the run number.

**Upload key, once.** Play re-signs the app with its own key (Play App Signing); you sign uploads with an
*upload key* (it can be reset through Play support if lost, unlike the old app signing key). Make it:

```sh
keytool -genkeypair -v -keystore snipefight-upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
```

then add four repository secrets (Settings > Secrets and variables > Actions): `ANDROID_UPLOAD_KEYSTORE_B64`
(`base64 -w0 snipefight-upload.jks`), `ANDROID_UPLOAD_KEYSTORE_PASSWORD`, `ANDROID_UPLOAD_KEY_ALIAS` (`upload`),
`ANDROID_UPLOAD_KEY_PASSWORD`. Without them the release build is signed with the debug key (installs on a
phone, refused by Play). Locally: `SNIPEFIGHT_KEYSTORE=path SNIPEFIGHT_KEYSTORE_PASSWORD=... ./gradlew bundleRelease`.

Release builds aren't debuggable (no chrome://inspect); debug builds are.

## Android test pass (CI)

`tools/mobile-ci/android-run.sh` on the emulator: (1) the store build installs, starts, isn't debuggable and
shows the live site; (2) a debug build whose web view loads this commit's game from the runner goes through
`tools/mobile-ci/android-drive.cjs`: cold start, landscape + full screen, rotation lock, back on the front screen,
tutorial with real touch (adb swipes), back = pause menu, home + return (music pauses), keyboard + back, then a
whole online Blitz series against a bot. Android input comes from adb; what happened inside the game is read over
the web view's DevTools socket (Playwright `connectOverCDP`). The pass/fail table is on the run's summary page.

## Send the Android app into a room (stress tests)

- **Any adb device or emulator:** `tools/mobile-ci/android-join.sh ROOM [--bot normal] [--relay ws://...]`
  (deep link `snipefight://join/ROOM?applog...`; `--bot` = the app plays by itself). Logcat gets
  `SNIPEFIGHT_APPLOG fps=.. peers=.. rttMs=..` every 5 s.
- **GitHub:** run **Mobile apps** by hand with `join_room` (and `join_minutes`, `app_url`): the Android job skips
  its tests, and the store app joins that room on the live site as a bot, screenshotting every minute.

## Build it yourself

Node 24 (the Capacitor CLI needs it). Then:

```sh
npm ci
npm run cap:sync -- android  # Android: shell that opens snipefight.com (CAP_SERVER_URL to change)
npm run build:app && CAP_SERVER_URL=none npx cap sync ios   # iOS: bundles dist-app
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
