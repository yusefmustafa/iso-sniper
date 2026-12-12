/**
 * The bridge between the game page and the desktop app (src/native.ts uses it as window.snipefightDesktop).
 * Only these few calls cross over; the page has no Node access.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('snipefightDesktop', {
  /** Close the game. */
  quit: () => ipcRenderer.send('desktop:quit'),
  /** Fullscreen on/off, or toggle with no argument. */
  setFullscreen: (on) => ipcRenderer.send('desktop:fullscreen', on),
  /** The room this player is in (null in the menu): Steam friends can "Join game" on it. */
  setRoom: (room) => ipcRenderer.send('desktop:room', room ?? null),
  /** { version, platform, steam, flavor, fullscreen } */
  info: () => ipcRenderer.invoke('desktop:info'),
  /** Called with a room code when the app is asked to open one while running (second launch, Steam, link). */
  onJoin: (cb) => ipcRenderer.on('desktop:join', (_e, room) => cb(room)),
});
