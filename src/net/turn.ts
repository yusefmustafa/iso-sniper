/**
 * TURN relay credentials for WebRTC.
 *
 * Most players connect directly (STUN is enough), but strict NATs and some
 * firewalls need a relay. Cloudflare's TURN credentials are minted by our
 * Worker at /api/turn (cloudflare/turn-worker.js), which keeps the API token
 * secret. We fetch them as the page loads so joining a room doesn't wait, and
 * if the Worker is missing or slow we just go without a relay.
 */

import { SITE_ORIGIN, isNativeApp } from '../native';

export type IceServer = { urls: string | string[]; username?: string; credential?: string };

const FETCH_TIMEOUT_MS = 2500;
const REFRESH_MARGIN_MS = 10 * 60 * 1000;

/** Where to ask for credentials: `?turn=<url>` overrides; otherwise only on the real site. */
export function turnEndpoint(loc: { hostname: string; search: string; origin: string }): string | null {
  const override = new URLSearchParams(loc.search).get('turn');
  if (override === 'off') return null;
  if (override) return override;
  if (isNativeApp()) return `${SITE_ORIGIN}/api/turn`; // the app is served from localhost: ask the real site
  return /(^|\.)snipefight\.com$/.test(loc.hostname) ? `${loc.origin}/api/turn` : null;
}

/**
 * Cleans the Worker's answer into iceServers entries. Drops port 53 URLs (browsers block that
 * port, and Firefox stalls ICE gathering waiting on them) and anything malformed.
 */
export function parseTurnResponse(body: unknown): IceServer[] {
  const raw = (body as { iceServers?: unknown } | null)?.iceServers;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const out: IceServer[] = [];
  for (const s of list) {
    if (!s || typeof s !== 'object') continue;
    const { urls, username, credential } = s as Record<string, unknown>;
    const all = (Array.isArray(urls) ? urls : [urls]).filter((u): u is string => typeof u === 'string');
    const kept = all.filter((u) => /^turns?:/i.test(u) && !/:53(\?|$)/.test(u));
    if (!kept.length) continue; // STUN entries are covered by the defaults
    if (typeof username !== 'string' || typeof credential !== 'string') continue;
    out.push({ urls: kept, username, credential });
  }
  return out;
}

let cached: { servers: IceServer[]; expires: number } | null = null;
let pending: Promise<IceServer[]> | null = null;

async function fetchTurn(url: string): Promise<IceServer[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) return [];
    const body = (await res.json()) as { ttl?: number };
    const servers = parseTurnResponse(body);
    const ttlMs = (typeof body.ttl === 'number' ? body.ttl : 3600) * 1000;
    if (servers.length) cached = { servers, expires: Date.now() + ttlMs - REFRESH_MARGIN_MS };
    return servers;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/** TURN servers to add to every RTCPeerConnection; [] when there is no relay. Never throws. */
export function getTurnServers(): Promise<IceServer[]> {
  if (cached && Date.now() < cached.expires) return Promise.resolve(cached.servers);
  if (pending) return pending;
  const url = typeof location === 'undefined' ? null : turnEndpoint(location);
  if (!url) return Promise.resolve([]);
  pending = fetchTurn(url).finally(() => { pending = null; });
  return pending;
}
