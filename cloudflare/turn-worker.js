/**
 * Snipefight TURN credentials Worker (Cloudflare).
 *
 * The game's WebRTC connections need a TURN relay for players behind strict
 * networks. Cloudflare's TURN credentials are short-lived and must be minted
 * with a secret API token, so the browser can't do it itself: it asks this
 * Worker, which holds the token, at https://snipefight.com/api/turn.
 *
 * Setup (Cloudflare dashboard, see docs/cloudflare-setup.md):
 *   - Paste this file as the Worker's code.
 *   - Variables and Secrets: TURN_KEY_ID (text) and TURN_KEY_API_TOKEN (secret),
 *     both from Realtime > TURN Server.
 *   - Route: snipefight.com/api/turn*
 */

// The iOS app is served from capacitor://localhost and the Android app from https://localhost.
const ALLOWED_ORIGINS = ['https://snipefight.com', 'https://www.snipefight.com', 'capacitor://localhost', 'https://localhost'];
const TTL_SECONDS = 4 * 60 * 60; // a match never lasts longer; the browser re-fetches before expiry

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const allowed = origin && ALLOWED_ORIGINS.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': allowed ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return json({ error: 'method' }, 405, cors);
    // Same-origin GETs may omit Origin; fall back to the Referer to keep other sites from using our relay.
    const referer = request.headers.get('Referer') || '';
    if (!allowed && !ALLOWED_ORIGINS.some((o) => referer.startsWith(o + '/'))) return json({ error: 'origin' }, 403, cors);
    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return json({ error: 'not configured' }, 503, cors);

    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TTL_SECONDS }),
    });
    if (!res.ok) return json({ error: 'upstream', status: res.status }, 502, cors);
    const body = await res.json();
    return json({ iceServers: body.iceServers, ttl: TTL_SECONDS }, 200, cors);
  },
};

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
