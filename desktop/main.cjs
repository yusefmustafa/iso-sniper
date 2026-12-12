/**
 * Snipefight for Windows, Mac and Linux (the Steam build). See docs/desktop.md.
 *
 * The web game runs in Electron's Chromium. The store build loads the live game from snipefight.com (same
 * version as everyone else), with a copy of it inside the app (web/, built by `npm run build:desktop`)
 * for when the site can't be reached; the dev flavor always runs its bundled copy as
 * https://snipefight.com/dev/. Either way the app answers that address itself, so the game has the
 * website's own origin. Its relay credentials (/api/turn) and analytics (/api/e) are then same-origin
 * calls that go out to the real site, and invite links are the website's links, with no special cases
 * in the game and nothing to change in the Cloudflare Workers.
 *
 * Command line (also how Steam's "Join game" and the cross-platform stress tests launch it):
 *   --join=ROOM            open that room (also snipefight://join/ROOM, or a https://snipefight.com/#ROOM link)
 *   --query="a=1&b"        extra page options, e.g. dev test hooks: autojoin=Name&applog&relay=ws://localhost:7777
 *   --bundled / --live     play the copy inside the app / the live site (default: live for the store build)
 *   --windowed             start in a window instead of fullscreen (--width/--height to size it)
 *   --allow-multiple       let several copies run at once (testing); normally a second launch hands its room to the first
 *   --console              print the page's console to stdout (on by default with ?applog)
 *   --steam-appid=N        initialize Steamworks with this App ID (otherwise: SteamAppId from Steam, or steam_appid.txt)
 *   --shot-dir=DIR --shot-every=S   save a PNG of the window every S seconds (CI and stress tests)
 *   --quit-after=S         close by itself after S seconds (CI and stress tests)
 *   --no-mdns              put real local IPs in WebRTC offers (two copies on one test machine)
 */
const { app, BrowserWindow, protocol, net, shell, ipcMain, screen, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const SITE = 'https://snipefight.com';
const WEB_DIR = path.join(__dirname, 'web');
/** Which web build is inside: { base: '/' } for the store game, { base: '/dev/' } for the dev build. */
const FLAVOR = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(WEB_DIR, 'flavor.json'), 'utf8')); } catch { return { base: '/' }; }
})();
const BASE = FLAVOR.base || '/';

// ------------------------------------------------------------------ command line

function argValue(argv, name) {
  const pre = `--${name}=`;
  const hit = argv.find((a) => a.startsWith(pre));
  if (hit) return hit.slice(pre.length);
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null;
}
const hasFlag = (argv, name) => argv.includes(`--${name}`);

/** The room a launch names: --join=ROOM, +connect ROOM, snipefight://join/ROOM, or a snipefight.com/#ROOM link. */
function roomFromArgs(argv) {
  const join = argValue(argv, 'join') ?? (argv.includes('+connect') ? argv[argv.indexOf('+connect') + 1] : null);
  const link = argv.find((a) => /^snipefight:\/\//i.test(a) || /^https:\/\/(www\.)?snipefight\.com\//i.test(a));
  for (const cand of [join, link]) {
    if (!cand) continue;
    let s = String(cand).trim();
    if (/^[a-z]+:\/\//i.test(s)) {
      try {
        const u = new URL(s);
        s = u.hash.slice(1) || u.pathname.split('/').filter(Boolean).pop() || u.host;
      } catch { continue; }
    }
    s = s.replace(/-/g, '').toLowerCase(); // codes read out as ABCD-EFGH
    if (/^[a-z0-9]{4,32}$/.test(s) && s !== 'join' && s !== 'dev') return s;
  }
  return null;
}

const ARGV = process.argv.slice(app.isPackaged ? 1 : 2);
const QUERY = (argValue(ARGV, 'query') ?? '').replace(/^\?/, '');
const LOG_CONSOLE = hasFlag(ARGV, 'console') || /(^|&)applog(=|&|$)/.test(QUERY);

// ------------------------------------------------------------------ single instance

if (!hasFlag(ARGV, 'allow-multiple') && !app.requestSingleInstanceLock()) {
  app.quit(); // the running copy gets our argv through 'second-instance'
  process.exit(0);
}
if (hasFlag(ARGV, 'allow-multiple')) {
  // Each copy needs its own profile (saved name, settings), or they fight over it.
  const tag = argValue(ARGV, 'profile') ?? `p${process.pid}`;
  app.setPath('userData', path.join(app.getPath('userData'), 'profiles', tag));
}

// ------------------------------------------------------------------ Steam

let steam = null;
function steamAppId() {
  const fromArg = argValue(ARGV, 'steam-appid');
  if (fromArg) return Number(fromArg);
  if (process.env.SteamAppId) return Number(process.env.SteamAppId); // set by Steam when it launches us
  for (const f of [path.join(path.dirname(process.execPath), 'steam_appid.txt'), path.join(__dirname, 'steam_appid.txt')]) {
    try { return Number(fs.readFileSync(f, 'utf8').trim()); } catch { /* none */ }
  }
  return 0;
}
(() => {
  const id = steamAppId();
  if (!id) return;
  try {
    const steamworks = require('steamworks.js');
    steam = steamworks.init(id);
    // The overlay (Shift+Tab) draws over the game. The game repaints every frame, so no forced invalidation.
    steamworks.electronEnableSteamOverlay(true);
    console.log(`[steam] ready: app ${id}, player ${steam.localplayer.getName()}`);
  } catch (e) {
    steam = null;
    console.log(`[steam] not available (${e && e.message ? e.message : e}); running without Steam`);
  }
})();

/** Steam friends list: "Playing Snipefight", and "Join game" while in a room (launches us with --join=ROOM). */
function setPresence(room) {
  if (!steam) return;
  try {
    steam.localplayer.setRichPresence('connect', room ? `--join=${room}` : null);
    steam.localplayer.setRichPresence('status', room ? 'In a match room' : 'In the menu');
  } catch { /* ignore */ }
}

// ------------------------------------------------------------------ serving the game

// The page must count as a secure https origin (WebRTC, crypto.subtle, clipboard), which it is: it's the real https scheme.
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.txt': 'text/plain', '.wasm': 'application/wasm',
};

/** A local file for a snipefight.com URL under BASE, or null (then the request goes out to the real site). */
function localFile(u) {
  if (!/^(www\.)?snipefight\.com$/i.test(u.hostname) || !u.pathname.startsWith(BASE)) return null;
  let rel = decodeURIComponent(u.pathname.slice(BASE.length));
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(WEB_DIR, rel));
  if (!file.startsWith(WEB_DIR + path.sep)) return null;
  try { return fs.statSync(file).isFile() ? file : null; } catch { return null; }
}

/** Video/audio seek with Range requests (the menu reels): answer with the asked-for slice. */
async function serveFile(file, request) {
  const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  const range = request.headers.get('range');
  const size = fs.statSync(file).size;
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (m && (m[1] || m[2])) {
    let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    let end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start > end || start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const buf = Buffer.alloc(end - start + 1);
    const fd = fs.openSync(file, 'r');
    try { fs.readSync(fd, buf, 0, buf.length, start); } finally { fs.closeSync(fd); }
    return new Response(buf, { status: 206, headers: { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': String(buf.length) } });
  }
  const res = await net.fetch(pathToFileURL(file).toString(), { bypassCustomProtocolHandlers: true });
  return new Response(res.body, { status: 200, headers: { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(size) } });
}

/**
 * The store build plays the LIVE game from snipefight.com, like the phone apps, so Steam players are always
 * on the same version as web and phone players (a match needs everyone on the same version). The bundled
 * copy is only the fallback when the site can't be reached. The dev flavor always uses its bundled copy
 * (snipefight.com/dev/ is behind a login). --bundled / --live override.
 */
const LIVE = hasFlag(ARGV, 'live') || (!hasFlag(ARGV, 'bundled') && BASE === '/');

async function fromSite(request) {
  try {
    const res = await net.fetch(request, { bypassCustomProtocolHandlers: true, signal: AbortSignal.timeout(8000) });
    if (res.status < 500 && res.status !== 404) return res;
  } catch { /* offline or slow: use the copy inside the app */ }
  return null;
}

function serveGame() {
  protocol.handle('https', async (request) => {
    const u = new URL(request.url);
    const file = request.method === 'GET' || request.method === 'HEAD' ? localFile(u) : null;
    if (file && LIVE) {
      const res = await fromSite(request.clone());
      if (res) return res;
    }
    if (file) return serveFile(file, request);
    // Everything else (relay credentials, analytics, other sites) goes to the network as usual.
    return net.fetch(request, { bypassCustomProtocolHandlers: true });
  });
}

// ------------------------------------------------------------------ window

const STATE_FILE = () => path.join(app.getPath('userData'), 'window.json');
function loadState() { try { return JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8')); } catch { return {}; } }
function saveState(win) {
  if (win.isDestroyed()) return;
  const s = { fullscreen: win.isFullScreen(), bounds: win.isFullScreen() || win.isMaximized() ? loadState().bounds : win.getBounds(), maximized: win.isMaximized() };
  try { fs.writeFileSync(STATE_FILE(), JSON.stringify(s)); } catch { /* read-only profile */ }
}

function gameUrl(room) {
  return `${SITE}${BASE}${QUERY ? `?${QUERY}` : ''}${room ? `#${room}` : ''}`;
}

let win = null;
function createWindow() {
  const saved = loadState();
  const windowed = hasFlag(ARGV, 'windowed') || saved.fullscreen === false;
  const w = Number(argValue(ARGV, 'width')) || saved.bounds?.width || 1600;
  const h = Number(argValue(ARGV, 'height')) || saved.bounds?.height || 900;
  const area = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    title: 'Snipefight',
    width: Math.min(w, area.width), height: Math.min(h, area.height),
    ...(saved.bounds && !argValue(ARGV, 'width') ? { x: saved.bounds.x, y: saved.bounds.y } : {}),
    minWidth: 960, minHeight: 540,
    fullscreen: !windowed,
    backgroundColor: '#0d0d0e',
    autoHideMenuBar: true,
    show: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      // An online match must keep ticking when the window is behind another one (or the overlay).
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  win.setMenu(null);
  if (saved.maximized && windowed) win.maximize();
  win.once('ready-to-show', () => win.show());

  // Fullscreen: F11 or Alt+Enter. DevTools: Ctrl+Shift+I in the dev flavor only.
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || (input.key === 'Enter' && input.alt)) { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
    else if (BASE !== '/' && input.control && input.shift && input.key.toLowerCase() === 'i') win.webContents.toggleDevTools();
  });
  for (const ev of ['enter-full-screen', 'leave-full-screen', 'resized', 'moved', 'close']) win.on(ev, () => saveState(win));

  // Only the game itself loads in the window; any other link opens in the player's browser.
  const isGame = (url) => { try { const u = new URL(url); return /^(www\.)?snipefight\.com$/i.test(u.hostname) && u.pathname.startsWith(BASE); } catch { return false; } };
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isGame(url)) {
      // The dev "Add a bot" popup and similar: let them open as plain windows.
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, backgroundColor: '#0d0d0e', webPreferences: { backgroundThrottling: false } } };
    }
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!isGame(url)) { e.preventDefault(); if (/^https?:/i.test(url)) void shell.openExternal(url); }
  });

  if (LOG_CONSOLE) {
    win.webContents.on('console-message', (e) => {
      const { message, level } = e;
      process.stdout.write(`[page:${level}] ${message}\n`);
    });
  }
  // The game asks "Leave site?" (beforeunload) when you close it mid-match. Electron shows no box for
  // that and just cancels the close, so the window could not be closed during a match (and --quit-after
  // hung CI). Ask with our own box instead; the in-game Quit and --quit-after leave without asking.
  win.webContents.on('will-prevent-unload', (e) => {
    if (quitting) { e.preventDefault(); return; }
    const pick = dialog.showMessageBoxSync(win, {
      type: 'question', buttons: ['Leave', 'Stay'], defaultId: 1, cancelId: 1, noLink: true,
      title: 'Leave the match?', message: 'Leave the match?', detail: 'You will drop out of everyone\'s match.',
    });
    if (pick === 0) e.preventDefault();
  });
  win.webContents.on('render-process-gone', (_e, d) => console.log(`[desktop] renderer gone: ${d.reason}`));

  void win.loadURL(gameUrl(roomFromArgs(ARGV)));

  // Test hooks: periodic screenshots, timed exit.
  const shotDir = argValue(ARGV, 'shot-dir');
  if (shotDir) {
    fs.mkdirSync(shotDir, { recursive: true });
    let n = 0;
    setInterval(async () => {
      if (win.isDestroyed()) return;
      const img = await win.webContents.capturePage();
      const f = path.join(shotDir, `desktop-${String(++n).padStart(3, '0')}.png`);
      fs.writeFileSync(f, img.toPNG());
      console.log(`[desktop] screenshot ${f}`);
    }, (Number(argValue(ARGV, 'shot-every')) || 10) * 1000);
  }
  const quitAfter = Number(argValue(ARGV, 'quit-after'));
  if (quitAfter > 0) setTimeout(quitNow, quitAfter * 1000);
}

/** A room handed to us after start (second launch, Steam join, snipefight:// link): open it in the menu. */
function openRoom(room) {
  if (!room || !win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
  win.webContents.send('desktop:join', room);
}

// ------------------------------------------------------------------ app

/** Set when the player chose to quit (in-game Quit) or a test's time is up: closing skips the "Leave the match?" box. */
let quitting = false;
function quitNow() { quitting = true; app.quit(); }

// The intro and menu music start without a click, like the website after a visit.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Keep the game at full speed when it isn't the focused window.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
// Integrated/older GPUs that Chromium blocklists (Steam Deck included) still get hardware WebGL.
app.commandLine.appendSwitch('ignore-gpu-blocklist');
// Steam's Linux runtime container (Steam Deck included) blocks Chromium's sandbox helper: without
// this the game wouldn't start there. Only when Steam launched us.
if (process.platform === 'linux' && process.env.SteamAppId) app.commandLine.appendSwitch('no-sandbox');
if (hasFlag(ARGV, 'no-mdns')) app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');

app.setName('Snipefight');
if (!hasFlag(ARGV, 'allow-multiple')) {
  try {
    if (process.defaultApp && process.argv[1]) app.setAsDefaultProtocolClient('snipefight', process.execPath, [path.resolve(process.argv[1])]);
    else app.setAsDefaultProtocolClient('snipefight');
  } catch { /* not allowed (sandboxed Linux): links just won't open the app */ }
}

app.on('second-instance', (_e, argv) => openRoom(roomFromArgs(argv)));
app.on('open-url', (e, url) => { e.preventDefault(); const r = roomFromArgs([url]); if (win) openRoom(r); else ARGV.push(`--join=${r}`); });

ipcMain.on('desktop:quit', quitNow);
ipcMain.on('desktop:fullscreen', (_e, on) => { if (win) win.setFullScreen(on === undefined ? !win.isFullScreen() : !!on); });
ipcMain.on('desktop:room', (_e, room) => setPresence(typeof room === 'string' && /^[a-z0-9]{4,32}$/.test(room) ? room : null));
ipcMain.handle('desktop:info', () => ({
  version: app.getVersion(), platform: process.platform, steam: !!steam, flavor: BASE === '/' ? 'prod' : 'dev', live: LIVE,
  fullscreen: win ? win.isFullScreen() : false,
}));

app.whenReady().then(() => {
  serveGame();
  createWindow();
  setPresence(null);
});
app.on('window-all-closed', () => app.quit());
