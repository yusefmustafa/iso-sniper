/**
 * Anonymous gameplay events (2026-12-02): how many people play, which maps, and above all whether
 * players manage to connect to each other (direct, through the TURN relay, or not at all).
 *
 * Privacy: no cookies, no names, no photos, no IP addresses, no room codes. Each browser gets a
 * random id kept in this site's storage (not tied to anything), each page load a random session
 * id, and room codes are hashed so one match's reports can be joined without revealing the code.
 * Do Not Track, Global Privacy Control, the "Anonymous stats" setting, bot tabs and automated
 * browsers all turn it off.
 *
 * Events go in small batches to our own Cloudflare Worker at /api/e (cloudflare/events-worker.js),
 * which writes them to Workers Analytics Engine. Until that Worker is deployed the first send gets
 * an error back and tracking switches itself off for the page, so nothing else changes.
 */
import { DEV_TOOLS } from './devTools';
import { PROTOCOL_VERSION } from './net/channel';
import { SITE_ORIGIN, isDesktopApp, isNativeApp, nativePlatform } from './native';

export type Props = Record<string, string | number | boolean | null | undefined>;
interface Queued { e: string; t: number; i: string; p: Props }

const AID_KEY = 'snipefight:aid';
export const OPT_OUT_KEY = 'snipefight:nostats';
const FLUSH_MS = 15_000;
const MAX_QUEUE = 40;
const MAX_ERRORS = 5;

/** Where events go: `?analytics=off` turns them off, `?analytics=<url>` sends elsewhere (testing); otherwise only on the real site. */
export function analyticsEndpoint(loc: { hostname: string; search: string; origin: string }): string | null {
  const override = new URLSearchParams(loc.search).get('analytics');
  if (override === 'off') return null;
  if (override) return override;
  if (isNativeApp()) return `${SITE_ORIGIN}/api/e`; // the app is served from localhost: send to the real site
  return /(^|\.)snipefight\.com$/.test(loc.hostname) ? `${loc.origin}/api/e` : null;
}

export function deviceClass(ua: string, touch: boolean, width: number): 'phone' | 'tablet' | 'desktop' {
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'tablet';
  if (/Mobi|iPhone|Android/i.test(ua)) return 'phone';
  if (touch && /Macintosh/i.test(ua)) return 'tablet'; // iPadOS reports itself as a Mac
  return touch && width < 600 ? 'phone' : 'desktop';
}

export function browserFamily(ua: string): string {
  if (/Edg\//.test(ua)) return 'edge';
  if (/OPR\/|Opera/.test(ua)) return 'opera';
  if (/SamsungBrowser/.test(ua)) return 'samsung';
  if (/Firefox\/|FxiOS/.test(ua)) return 'firefox';
  if (/CriOS|Chrome\//.test(ua)) return 'chrome';
  if (/Safari\//.test(ua)) return 'safari';
  return 'other';
}

/** The referring site's domain only (never the full address), or '' for direct visits and our own pages. */
export function referrerDomain(ref: string, ownHost: string): string {
  try {
    const h = new URL(ref).hostname.replace(/^www\./, '');
    return h && h !== ownHost.replace(/^www\./, '') ? h.slice(0, 60) : '';
  } catch { return ''; }
}

/** A short one-way tag for a room code, the same on every player's browser, so one match's reports line up. */
export function roomTag(room: string): string {
  // Two FNV-1a passes with different seeds, 16 hex characters. Room codes are random and short-lived.
  const pass = (seed: number) => {
    let h = seed >>> 0;
    for (const c of `snipefight:${room}`) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(16).padStart(8, '0');
  };
  return pass(2166136261) + pass(0x9e3779b9);
}

const rid = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');

class Analytics {
  private url: string | null = null;
  private queue: Queued[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private off = true;
  private confirmed = false; // the Worker answered OK once: page-hide sends can go as beacons
  private errors = 0;
  private ctx: Record<string, string | number> = {};
  private room = '';
  private inputOf: () => string = () => '';
  readonly sessionStart = Date.now();

  /** Call once at startup. `bot`: a bot tab (never tracked). */
  init(opts: { bot: boolean; touch: boolean; input: () => string }) {
    this.inputOf = opts.input;
    if (typeof window === 'undefined' || opts.bot) return;
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (nav.webdriver || nav.doNotTrack === '1' || nav.globalPrivacyControl) return; // stress tests, recorders and people who asked not to be tracked
    if (!statsAllowed()) return;
    try { if (sessionStorage.getItem('snipefight:stats-down')) return; } catch { /* fine */ }
    this.url = analyticsEndpoint(location);
    if (!this.url) return;
    let aid = '';
    let first = false;
    try { aid = localStorage.getItem(AID_KEY) ?? ''; if (!/^[0-9a-f]{16}$/.test(aid)) { aid = rid(8); first = true; localStorage.setItem(AID_KEY, aid); } } catch { aid = rid(8); first = true; }
    this.ctx = {
      aid, sid: rid(8), build: DEV_TOOLS ? 'dev' : 'prod', proto: PROTOCOL_VERSION,
      device: deviceClass(navigator.userAgent, opts.touch, Math.min(screen.width, screen.height)), browser: isNativeApp() || isDesktopApp() ? `app-${nativePlatform()}` : browserFamily(navigator.userAgent),
    };
    this.off = false;
    addEventListener('pagehide', () => this.flush(true));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.flush(true); });
    addEventListener('error', (e) => this.error('error', e.message, e.filename, e.lineno, e.colno));
    addEventListener('unhandledrejection', (e) => this.error('promise', String((e.reason as Error)?.message ?? e.reason ?? '')));
    const q = new URLSearchParams(location.search);
    const n = /\/(\d)\/$/.exec(location.pathname)?.[1];
    this.track('page_view', {
      entry: /^#[a-z0-9]{4,32}$/.test(location.hash) ? 'invite' : 'home',
      referrer: referrerDomain(document.referrer, location.hostname),
      utm_source: q.get('utm_source')?.slice(0, 40), utm_medium: q.get('utm_medium')?.slice(0, 40), utm_campaign: q.get('utm_campaign')?.slice(0, 40),
      first_visit: first, link_players: n ? Number(n) : undefined,
    });
  }

  get enabled() { return !this.off; }

  /** The room the next events belong to (null when out of a room). */
  setRoom(room: string | null) { this.room = room ? roomTag(room) : ''; }

  track(e: string, p: Props = {}) {
    if (this.off) return;
    const props: Props = this.room && !('room' in p) ? { ...p, room: this.room } : p;
    this.queue.push({ e, t: Date.now(), i: this.inputOf(), p: props });
    if (this.queue.length >= MAX_QUEUE) this.flush(false);
    else if (!this.timer) this.timer = setTimeout(() => this.flush(false), FLUSH_MS);
  }

  /** Send what's queued right away (the tab is closing). */
  flushNow() { this.flush(true); }

  /** The player turned "Anonymous stats" off: stop now, drop anything not yet sent. */
  disable() { this.off = true; this.queue = []; if (this.timer) clearTimeout(this.timer); this.timer = null; }

  /** Send now (failures, results): the player may close the tab next. */
  soon() { if (this.timer) clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(false), 1000); }

  private error(kind: string, message: string, file = '', line = 0, col = 0) {
    if (this.errors >= MAX_ERRORS || !message) return;
    this.errors++;
    // The file's name only (the bundle), never a full address.
    this.track('js_error', { kind, message: message.slice(0, 160), file: file.split('/').pop()?.split('?')[0]?.slice(0, 60) ?? '', line, col });
  }

  private flush(leaving: boolean) {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.off || !this.url || !this.queue.length) return;
    const body = JSON.stringify({ c: this.ctx, ev: this.queue.splice(0) });
    if (leaving && this.confirmed && navigator.sendBeacon) { navigator.sendBeacon(this.url, body); return; }
    // text/plain keeps it a "simple" request: no CORS preflight.
    fetch(this.url, { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).then((r) => {
      if (r.ok) { this.confirmed = true; return; }
      this.shutDown(); // no Worker yet (the site answers 404/405) or it isn't set up: stop for this visit
    }, () => { /* offline or blocked: drop this batch, keep going */ });
  }

  private shutDown() {
    this.off = true;
    this.queue = [];
    try { sessionStorage.setItem('snipefight:stats-down', '1'); } catch { /* fine */ }
  }
}

/** The player's "Anonymous stats" setting (on unless they turned it off). */
export function statsAllowed(): boolean {
  try { return localStorage.getItem(OPT_OUT_KEY) !== '1'; } catch { return true; }
}
export function setStatsAllowed(on: boolean) {
  try { if (on) localStorage.removeItem(OPT_OUT_KEY); else localStorage.setItem(OPT_OUT_KEY, '1'); } catch { /* fine */ }
}

export const analytics = new Analytics();
export const track = (e: string, p?: Props) => analytics.track(e, p);
