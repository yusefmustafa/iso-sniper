import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Snipefight's iOS and Android apps: the web game (built into dist-app by `npm run build:app`)
 * inside a native shell. See docs/mobile-apps.md.
 *
 * appId is the store identity (bundle id / package name): it can't change after the first upload.
 */
const config: CapacitorConfig = {
  appId: 'com.snipefight.app',
  appName: 'Snipefight',
  webDir: 'dist-app',
  backgroundColor: '#0d0d0e',
  ios: {
    contentInset: 'never',
    scrollEnabled: false, // the game is one fixed screen: no rubber-band bounce
    // Lets Safari's Web Inspector attach in debug builds (Develop menu on a Mac).
    webContentsDebuggingEnabled: true,
  },
  android: {
    // Chrome's chrome://inspect can attach in debug builds.
    webContentsDebuggingEnabled: true,
  },
  plugins: {
    // Full screen: no status bar, and on iOS the home indicator fades out.
    SystemBars: { hidden: true, style: 'DARK' },
    SplashScreen: { launchShowDuration: 600, backgroundColor: '#0d0d0e', showSpinner: false },
  },
};

export default config;
