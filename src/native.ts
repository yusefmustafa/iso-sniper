/**
 * The iOS and Android apps (Capacitor, see capacitor.config.ts and docs/mobile-apps.md).
 *
 * The apps run this same web build inside the phone's web view, served from the app itself
 * (capacitor://localhost on iOS, https://localhost on Android). So anything that used the
 * page's own address has to point at the real site instead: share links, the TURN relay
 * credentials and analytics. Native extras (share sheet, deep links, splash) load only
 * inside the app, as a separate chunk the website never downloads.
 */

import { DEV_TOOLS } from './devTools';

type CapacitorGlobal = { isNativePlatform?: () => boolean; getPlatform?: () => string };

/** True inside the iOS or Android app. */
export function isNativeApp(): boolean {
  const cap = (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;
  return !!cap?.isNativePlatform?.();
}

/** 'ios', 'android', 'desktop' (the Windows/Mac/Linux Steam app) or 'web'. */
export function nativePlatform(): string {
  const cap = (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;
  if (isDesktopApp()) return 'desktop';
  return isNativeApp() ? cap?.getPlatform?.() ?? 'web' : 'web';
}

/**
 * The Windows / Mac / Linux app (Electron, desktop/ in the repo, shipped on Steam). It serves this same
 * build as https://snipefight.com/ from its own files, so links, the relay and analytics need no
 * special case (isNativeApp() stays false); it only adds a Quit button, Steam presence and rooms
 * opened from outside (Steam "Join game", a second launch with --join=ROOM, snipefight:// links).
 */
type DesktopBridge = {
  quit(): void;
  setFullscreen(on?: boolean): void;
  setRoom(room: string | null): void;
  onJoin(cb: (room: string) => void): void;
};
const desktop = (): DesktopBridge | undefined => (globalThis as { snipefightDesktop?: DesktopBridge }).snipefightDesktop;

/** True inside the desktop (Steam) app. */
export function isDesktopApp(): boolean {
  return !!desktop();
}

/** Closes the desktop app (does nothing on the website). */
export function desktopQuit() {
  desktop()?.quit();
}

/** Inside the desktop app: rooms opened from outside, and telling Steam which room we're in. `room()` = the current room or null. */
export function startDesktopShell(room: () => string | null) {
  const d = desktop();
  if (!d) return;
  document.body.classList.add('desktop-app');
  d.onJoin((r) => { if (location.hash !== `#${r}`) location.hash = r; });
  let last: string | null | undefined;
  setInterval(() => {
    const r = room();
    if (r !== last) d.setRoom((last = r));
  }, 1000);
  if (new URLSearchParams(location.search).has('applog')) startAppLog();
}

/**
 * The website this app belongs to, ending in '/': https://snipefight.com/ for the store app,
 * https://snipefight.com/dev/ for the dev app (VITE_SITE_URL at build time). Share links and
 * the relay/analytics Workers live there.
 */
export const SITE_URL: string = (() => {
  // The apps normally show the live site itself (capacitor.config.ts server.url): then the page's own address is the
  // site (snipefight.com, or /dev/ for a dev app). Only a bundled copy (served from localhost) needs the build-time one.
  if (typeof location !== 'undefined' && location.protocol === 'https:' && location.hostname !== 'localhost') {
    return new URL('.', location.href).href;
  }
  const raw = (import.meta.env.VITE_SITE_URL as string | undefined) || 'https://snipefight.com/';
  return raw.endsWith('/') ? raw : `${raw}/`;
})();

/** Where the site's Workers answer (always the domain root: /api/turn, /api/e). */
export const SITE_ORIGIN: string = new URL(SITE_URL).origin;

/**
 * Turns an opened link into the room code and test options it carries:
 *   snipefight://join/ROOM, snipefight://ROOM, https://snipefight.com/#ROOM, https://snipefight.com/dev/#ROOM
 * plus any ?query (testing knobs such as ?autojoin=Name&applog). Null if it names no room.
 */
export function roomFromAppLink(link: string): { room: string; query: string } | null {
  let u: URL;
  try { u = new URL(link); } catch { return null; }
  const candidates = [u.hash.slice(1), u.pathname.split('/').filter(Boolean).pop() ?? '', u.host];
  const room = candidates.find((c) => /^[a-z0-9]{4,32}$/i.test(c) && c.toLowerCase() !== 'join' && c.toLowerCase() !== 'dev');
  if (!room) return null;
  return { room: room.toLowerCase(), query: u.search };
}

/** Opens a room link inside the app: a plain link just sets the #room (the menu reacts); test knobs reload with them. */
function openAppLink(link: string) {
  const r = roomFromAppLink(link);
  if (!r) return;
  if (r.query && r.query !== location.search) location.replace(`./${r.query}#${r.room}`);
  else if (location.hash !== `#${r.room}`) location.hash = r.room;
}

let started = false;

/** Inside the app: deep links, share sheet, status bar, splash. Does nothing on the website. */
export async function startNativeShell(): Promise<void> {
  if (started || !isNativeApp()) return;
  started = true;
  if (await switchToNewerSite()) return;
  document.body.classList.add('native-app', `native-${nativePlatform()}`);
  // (The native side hides the status and navigation bars and keeps the screen awake.)
  const [{ App }, { SplashScreen }] = await Promise.all([import('@capacitor/app'), import('@capacitor/splash-screen')]);
  void SplashScreen.hide().catch(() => {});
  void App.addListener('appUrlOpen', (e) => openAppLink(e.url));
  // Home button / app switcher / lock: the page also gets visibilitychange (music, controls and the
  // match's 'away' note hang off that). Coming back, iOS leaves Web Audio suspended or "interrupted"
  // until something resumes it: the resume hooks do that without waiting for a tap.
  void App.addListener('pause', () => { if (appLog) console.log('SNIPEFIGHT_APPLOG app pause'); });
  void App.addListener('resume', () => {
    if (appLog) console.log('SNIPEFIGHT_APPLOG app resume');
    for (const fn of resumeHooks) { try { fn(); } catch { /* keep going */ } }
  });
  const launch = await App.getLaunchUrl().catch(() => undefined);
  if (launch?.url) openAppLink(launch.url);
  if (appLog) startAppLog();
}

const appLog = typeof location !== 'undefined' && new URLSearchParams(location.search).has('applog');
const resumeHooks: (() => void)[] = [];

/** Runs `fn` each time the app comes back from the background (iOS and Android apps only). */
export function onAppResume(fn: () => void) { resumeHooks.push(fn); }

/**
 * The iPhone app ships a copy of the game (served from the app itself). On launch it asks the
 * live site which build it runs (version.json, written by every build, see vite.config.ts); if
 * that is a newer build, the app switches to the live site so it always plays the same version
 * as everyone on the web. Offline, slow (over 2.5 s) or any error: the copy in the app plays.
 * The live page has the native bridge too (capacitor.config.ts server.allowNavigation).
 * `?updatesite=URL` (dev builds, CI) checks another site instead.
 */
export async function switchToNewerSite(): Promise<boolean> {
  // Only the copy in the app checks (capacitor://localhost, or https://localhost on Android); a real site, or a test server with a port, never does.
  if (!(location.protocol === 'capacitor:' || (location.hostname === 'localhost' && !location.port && location.protocol === 'https:'))) return false;
  const q = new URLSearchParams(location.search);
  if (q.has('noupdate')) return false;
  const site = (DEV_TOOLS && q.get('updatesite')) || SITE_URL;
  const why: string[] = [];
  const live = await liveVersion(site, why);
  const mine = Number(import.meta.env.VITE_BUILT || 0);
  const go = !!live && live.build !== import.meta.env.VITE_BUILD_ID && live.built > mine;
  if (q.has('applog')) console.log(`SNIPEFIGHT_APPLOG update site=${site} live=${live ? `${live.build} protocol ${live.protocol}` : `unreachable (${why.join(' ') || '?'})`} mine=${import.meta.env.VITE_BUILD_ID} -> ${go ? 'switching to the live site' : 'staying on the copy in the app'}`);
  if (!go) return false;
  q.delete('updatesite');
  const query = q.toString();
  location.replace(`${site}${query ? `?${query.replace(/=(?=&|$)/g, '')}` : ''}${location.hash}`);
  return true;
}

async function liveVersion(site: string, why: string[] = []): Promise<{ protocol: number; build: string; built: number } | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 2500);
  try {
    const res = await fetch(`${site}version.json?t=${Date.now()}`, { cache: 'no-store', signal: ctl.signal });
    if (!res.ok) { why.push(`HTTP ${res.status}`); return null; }
    const v = await res.json() as { protocol?: unknown; build?: unknown; built?: unknown };
    if (typeof v.build === 'string' && typeof v.built === 'number') return { protocol: Number(v.protocol), build: v.build, built: v.built };
    why.push('bad version.json'); return null;
  } catch (e) { why.push(String(e)); return null; } finally { clearTimeout(timer); }
}

/** The native share sheet (the web view's own navigator.share is missing on Android). */
export async function nativeShare(opts: { title: string; text: string; url: string }): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    const { Share } = await import('@capacitor/share');
    await Share.share({ ...opts, dialogTitle: 'Invite to Snipefight' });
  } catch { /* cancelled */ }
  return true;
}

/**
 * `?applog` (CI simulator runs): every 5 s, one console line with the frame rate and the match's
 * network numbers. Capacitor copies console lines to the device log (logcat / the simulator log),
 * which the mobile workflow reads.
 */
function startAppLog() {
  // What the netcode needs from the web view, once at start.
  void selfTest();
  console.log(`SNIPEFIGHT_APPLOG env secure=${isSecureContext} rtc=${typeof RTCPeerConnection !== 'undefined'} subtle=${!!globalThis.crypto?.subtle} ws=${typeof WebSocket !== 'undefined'} origin=${location.origin} ua=${navigator.userAgent}`);
  let frames = 0;
  let last = performance.now();
  let worst = 0;
  let prev = last;
  const tick = (t: number) => {
    frames++;
    worst = Math.max(worst, t - prev);
    prev = t;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  setInterval(() => {
    const now = performance.now();
    const fps = (frames * 1000) / (now - last);
    const g = (window as unknown as { __iso?: AppLogView }).__iso;
    const s = g?.session?.stats;
    const st = g?.state;
    const sr = st?.series;
    const parts = [
      `SNIPEFIGHT_APPLOG platform=${nativePlatform()}`,
      `mode=${g?.mode ?? '?'}`, `lobby=${g?.lobby?.kind ?? '?'}`,
      `fps=${fps.toFixed(1)}`, `worstFrameMs=${worst.toFixed(0)}`,
      `peers=${g?.mesh?.peers().length ?? 0}`,
    ];
    parts.push(`hidden=${document.hidden}`, `audio=${g?.sfx?.context?.state ?? 'locked'}`);
    if (s) parts.push(`rttMs=${Math.round(s.rttMs)}`, `rollbacks=${s.rollbacks}`, `desync=${s.desyncFrame ?? 'none'}`);
    if (st && g?.mode !== 'lobby') {
      parts.push(`phase=${st.phase}`, `map=${st.arena?.map ?? '?'}`, `kills=${st.stats?.kills.join(',') ?? '?'}`);
      if (sr) parts.push(`game=${sr.game + 1}`, `wins=${sr.wins.join(',')}`, `seriesDone=${sr.done}`);
    }
    const reel = (window as unknown as { __reelStage?: () => string }).__reelStage?.();
    if (reel && reel !== 'idle') parts.push(`reel=${reel.replace(/ /g, '_')}`);
    console.log(parts.join(' '));
    // The cross-platform stress test (tools/crossplay) reads this one: the same numbers its browser
    // players read from the page, plus the state hashes computed since the last line.
    console.log(`SNIPEFIGHT_APPLOG json ${JSON.stringify(crossplaySample(fps))}`);
    frames = 0; worst = 0; last = now;
  }, 5000);
}

let sentHashFrame = -1;
let turnCount: number | null = null;

/** One sample of the match as tools/crossplay/web-player.cjs records it from a browser page. */
function crossplaySample(fps: number) {
  type Sess = { frame: number; local: number; owners: string[]; stats: Record<string, unknown>; peerStats(): unknown[]; hashes: { local: Map<number, number> } };
  type Iso = { mode?: string; lobby?: { kind?: string; message?: string | null }; names?: string[]; state?: { score?: number[]; round?: number }; session?: Sess | null; mesh?: { peers(): unknown[] } | null };
  const g = (window as unknown as { __iso?: Iso }).__iso;
  const s = g?.session;
  if (turnCount === null) { turnCount = -1; void import('./net/turn').then((m) => m.getTurnServers()).then((t) => { turnCount = t.length; }); }
  const hashes: [number, number][] = [];
  if (s) for (const [f, h] of s.hashes.local) if (f > sentHashFrame) { hashes.push([f, h]); sentHashFrame = Math.max(sentHashFrame, f); }
  return {
    mode: g?.mode, lobby: g?.lobby?.kind, message: g?.lobby?.message ?? null, peers: g?.mesh?.peers().length ?? 0,
    names: g?.names, score: g?.state?.score, round: g?.state?.round, fps: Math.round(fps * 10) / 10, turn: turnCount,
    net: s ? { frame: s.frame, local: s.local, owners: s.owners, ...s.stats, peers: s.peerStats() } : null,
    hashes,
  };
}

/** What the app log reads from the game's debug handle (window.__iso, main.ts). */
type AppLogView = {
  mode?: string; lobby?: { kind?: string };
  session?: { stats: { rttMs: number; rollbacks: number; desyncFrame: number | null } } | null;
  mesh?: { peers(): unknown[] } | null;
  sfx?: { context: AudioContext | null };
  state?: { phase: string; arena?: { map?: string }; stats?: { kills: number[] }; series?: { game: number; wins: number[]; done: boolean } };
};

/** `?applog` checks, each reported as one line: the signaling relay answers, and two WebRTC peers
 *  inside this web view can open a data channel to each other (no network involved). */
async function selfTest() {
  const log = (m: string) => console.log(`SNIPEFIGHT_APPLOG check ${m}`);
  for (const url of new URLSearchParams(location.search).get('relay')?.split(',') ?? []) {
    const t0 = performance.now();
    const res = await new Promise<string>((done) => {
      try {
        const ws = new WebSocket(url);
        const timer = setTimeout(() => { done('timeout'); ws.close(); }, 8000);
        ws.onopen = () => { clearTimeout(timer); done('open'); ws.close(); };
        ws.onerror = () => { clearTimeout(timer); done('error'); };
      } catch (e) { done(`throws ${String(e)}`); }
    });
    log(`relay ${url} ${res} ${Math.round(performance.now() - t0)}ms`);
  }
  try {
    const t0 = performance.now();
    const a = new RTCPeerConnection();
    const b = new RTCPeerConnection();
    a.onicecandidate = (e) => { if (e.candidate) void b.addIceCandidate(e.candidate); };
    b.onicecandidate = (e) => { if (e.candidate) void a.addIceCandidate(e.candidate); };
    const opened = new Promise<string>((done) => {
      b.ondatachannel = (e) => { e.channel.onmessage = (m) => done(`ok echo=${String(m.data)}`); };
      setTimeout(() => done('timeout'), 10000);
    });
    const ch = a.createDataChannel('t');
    ch.onopen = () => ch.send('hi');
    await a.setLocalDescription(await a.createOffer());
    await b.setRemoteDescription(a.localDescription!);
    await b.setLocalDescription(await b.createAnswer());
    await a.setRemoteDescription(b.localDescription!);
    log(`webrtc-loopback ${await opened} ${Math.round(performance.now() - t0)}ms`);
    a.close(); b.close();
  } catch (e) { log(`webrtc-loopback throws ${String(e)}`); }
}
