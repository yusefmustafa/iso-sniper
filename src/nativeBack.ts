/**
 * The Android back button (system back gesture or the three-button bar) inside the app.
 *
 * Without a listener, Capacitor's default walks the web view's history and then closes the app,
 * which in a one-page game means "quit mid-match". Instead back does what B does on a controller:
 * close the open menu, panel or pause menu; in a match it opens / closes the pause menu; on the
 * front screen (nothing to go back to) the app goes to the background, like most Android games.
 * main.ts supplies `handle`, which returns false when back has nothing to do in the game.
 */
import { isNativeApp, nativePlatform } from './native';

export async function startAndroidBack(handle: () => boolean): Promise<void> {
  if (!isNativeApp() || nativePlatform() !== 'android') return;
  const { App } = await import('@capacitor/app');
  void App.addListener('backButton', () => {
    let used = false;
    try { used = handle(); } catch (e) { console.warn('back button', e); used = true; }
    if (!used) void App.minimizeApp().catch(() => {});
  });
}
