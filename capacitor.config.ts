import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Snipefight's iOS and Android apps: a native shell that shows the LIVE game site (yusef 2026-12-12: app and
 * website players must always run the same version, and every site ship reaches the apps at once).
 * See docs/mobile-apps.md.
 *
 * - server.url: the site the app opens. CAP_SERVER_URL at `cap sync` time: https://snipefight.com/ for the
 *   store apps (default), https://snipefight.com/dev/ for a dev app, a local server for CI test runs.
 *   CAP_SERVER_URL=none: no server.url, the app carries its own copy of the game (dist-app/, `npm run build:app`).
 * - webDir (app-shell/, written by tools/app-shell.cjs) holds only the page shown when the site can't load.
 *
 * appId is the store identity (bundle id / package name): it can't change after the first upload.
 */
const SERVER_URL = process.env.CAP_SERVER_URL || 'https://snipefight.com/';
const BUNDLED = SERVER_URL === 'none';

const config: CapacitorConfig = {
  appId: 'com.snipefight.app',
  appName: 'Snipefight',
  webDir: BUNDLED ? 'dist-app' : 'app-shell',
  // A bundled copy may hand over to the live site inside the web view (iOS: when the site is newer).
  server: BUNDLED ? { allowNavigation: ['snipefight.com'] } : {
    url: SERVER_URL,
    cleartext: SERVER_URL.startsWith('http:'), // CI test runs only
    errorPath: 'offline.html',
  },
  backgroundColor: '#0d0d0e',
  ios: {
    contentInset: 'never',
    scrollEnabled: false, // the game is one fixed screen: no rubber-band bounce
    // Lets Safari's Web Inspector attach in debug builds (Develop menu on a Mac).
    webContentsDebuggingEnabled: true,
  },
  // Android: chrome://inspect can attach to debug builds only (Capacitor's default when this is left unset);
  // release builds for Play must not be inspectable.
  plugins: {
    // Full screen: no status bar, and on iOS the home indicator fades out.
    SystemBars: { hidden: true, style: 'DARK' },
    SplashScreen: { launchShowDuration: 600, backgroundColor: '#0d0d0e', showSpinner: false },
  },
};

export default config;
