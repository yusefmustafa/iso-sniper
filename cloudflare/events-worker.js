/**
 * Snipefight anonymous events Worker (Cloudflare).
 *
 * Two jobs on one Worker:
 *   1. POST https://snipefight.com/api/e  — the game sends small batches of anonymous gameplay
 *      events (src/analytics.ts). Each one becomes a data point in Workers Analytics Engine.
 *      Nothing personal is stored: no IP address, no cookies, no names, no room codes.
 *   2. GET https://snipefight.com/dev/stats — a simple stats page (last 7 days by default).
 *      It sits under /dev/, so Cloudflare Access (the /dev/ login) guards it.
 *
 * Setup (Cloudflare dashboard, see docs/analytics.md):
 *   - Paste this file as the Worker's code.
 *   - Bindings: an Analytics Engine binding named EVENTS, dataset snipefight_events.
 *   - For the stats page only: variables CF_ACCOUNT_ID (text) and CF_API_TOKEN (secret,
 *     an API token with "Account Analytics: Read").
 *   - Routes: snipefight.com/api/e* and snipefight.com/dev/stats*
 */

// The iOS app is served from capacitor://localhost and the Android app from https://localhost.
const ALLOWED_ORIGINS = ['https://snipefight.com', 'https://www.snipefight.com', 'capacitor://localhost', 'https://localhost'];
const DATASET = 'snipefight_events';
const MAX_BODY = 32 * 1024;
const MAX_EVENTS = 60;

/**
 * Each event's own fields, in the order they are stored: strings go to blob9..blob14 (s1..s6),
 * numbers (true/false as 1/0) to double2..double9 (n1..n8). Shared columns for every event:
 *   blob1 event · blob2 build (prod/dev) · blob3 device · blob4 input · blob5 browser
 *   blob6 session id · blob7 country · blob8 anonymous id · double1 protocol version
 *   index1 anonymous id (keeps one player's events together when Analytics Engine samples).
 * The stats page and docs/analytics.md read the columns by these positions, so only ever add to
 * the end of a list.
 */
const SCHEMA = {
  page_view: { s: ['entry', 'referrer', 'utm_source', 'utm_medium', 'utm_campaign'], n: ['first_visit', 'link_players'] },
  name_set: { s: [], n: ['first', 'has_photo'] },
  room_created: { s: ['mode', 'map', 'room'], n: ['teams', 'minutes'] },
  invite_copied: { s: ['method', 'room'], n: ['players'] },
  room_joined: { s: ['via', 'room'], n: ['players', 'ms'] },
  peer_connected: { s: ['path', 'local', 'remote', 'protocol', 'room'], n: ['ms', 'first', 'turn', 'peers'] },
  peer_failed: { s: ['room'], n: ['turn', 'peers', 'ms'] },
  connect_failed: { s: ['reason', 'role', 'room'], n: ['ms'] },
  match_started: { s: ['mode', 'map', 'room'], n: ['humans', 'bots', 'teams', 'players'] },
  game_finished: { s: ['map', 'outcome', 'room'], n: ['game', 'secs', 'kills', 'deaths', 'shots', 'hits'] },
  match_finished: { s: ['mode', 'outcome', 'room'], n: ['games', 'secs', 'humans', 'kills', 'deaths', 'shots', 'hits'] },
  match_left: { s: ['how', 'phase', 'mode', 'room'], n: ['game', 'secs'] },
  play_again: { s: ['where', 'mode', 'room'], n: [] },
  desync: { s: ['room'], n: ['frame', 'rtt', 'players'] },
  lag_drop: { s: ['who', 'room'], n: ['rtt', 'players', 'frame'] },
  practice_started: { s: ['kind', 'map'], n: [] },
  practice_ended: { s: ['kind', 'map'], n: ['secs', 'shots', 'hits', 'kills'] },
  settings_changed: { s: ['key', 'value'], n: [] },
  js_error: { s: ['kind', 'message', 'file'], n: ['line', 'col'] },
};

const str = (v, max = 64) => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '').slice(0, max);
const num = (v) => {
  const n = typeof v === 'boolean' ? (v ? 1 : 0) : Number(v);
  return Number.isFinite(n) ? Math.max(-1e9, Math.min(1e9, n)) : 0;
};

/** One event as an Analytics Engine data point, or null if it isn't one we know. */
function toDataPoint(ctx, ev, country) {
  const schema = ev && typeof ev.e === 'string' ? SCHEMA[ev.e] : undefined;
  if (!schema) return null;
  const p = ev.p && typeof ev.p === 'object' ? ev.p : {};
  const aid = /^[0-9a-f]{16}$/.test(ctx.aid) ? ctx.aid : 'unknown';
  return {
    indexes: [aid],
    blobs: [
      ev.e, ctx.build === 'dev' ? 'dev' : 'prod', str(ctx.device, 12), str(ev.i, 8), str(ctx.browser, 12),
      /^[0-9a-f]{16}$/.test(ctx.sid) ? ctx.sid : '', str(country, 4), aid,
      ...schema.s.map((k) => str(p[k], k === 'message' ? 160 : 64)),
    ],
    doubles: [num(ctx.proto), ...schema.n.map((k) => num(p[k]))],
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/dev/stats')) return statsPage(request, env, url);
    return ingest(request, env);
  },
};

async function ingest(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = origin && ALLOWED_ORIGINS.includes(origin);
  const cors = { 'Access-Control-Allow-Origin': allowed ? origin : ALLOWED_ORIGINS[0], 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' };
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return text('method', 405, cors);
  const referer = request.headers.get('Referer') || '';
  if (!allowed && !ALLOWED_ORIGINS.some((o) => referer.startsWith(o + '/'))) return text('origin', 403, cors);
  if (!env.EVENTS) return text('not configured', 503, cors);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return text('too big', 413, cors);
  let body;
  try { body = JSON.parse(raw); } catch { return text('bad json', 400, cors); }
  const ctx = body && typeof body.c === 'object' && body.c ? body.c : {};
  const events = Array.isArray(body?.ev) ? body.ev.slice(0, MAX_EVENTS) : [];
  // Country only (Cloudflare's own lookup); the IP address itself is never stored.
  const country = request.cf?.country || '';
  for (const ev of events) {
    const point = toDataPoint(ctx, ev, country);
    if (point) env.EVENTS.writeDataPoint(point);
  }
  return new Response(null, { status: 204, headers: cors });
}

// ---------------------------------------------------------------- stats page (behind the /dev/ login)

async function sql(env, query) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/analytics_engine/sql`, {
    method: 'POST', headers: { Authorization: `Bearer ${env.CF_API_TOKEN}` }, body: query,
  });
  if (!res.ok) throw new Error(`SQL API ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).data ?? [];
}

/** The page's queries. `W` is the time and build filter. */
function statsQueries(days, build) {
  const W = `timestamp > NOW() - INTERVAL '${days}' DAY AND blob2 = '${build}'`;
  const N = 'SUM(_sample_interval)';
  return [
    ['Events', `SELECT blob1 AS event, ${N} AS count, COUNT(DISTINCT blob8) AS players FROM ${DATASET} WHERE ${W} GROUP BY event ORDER BY count DESC`],
    ['Connections (decides the TURN relay)', `SELECT blob1 AS event, if(blob1 = 'peer_connected', blob9, if(blob1 = 'connect_failed', blob9, 'peer could not link')) AS how, ${N} AS count, round(AVG(if(blob1 = 'peer_failed', double4, double2))) AS avg_ms FROM ${DATASET} WHERE ${W} AND (blob1 = 'peer_connected' OR blob1 = 'peer_failed' OR blob1 = 'connect_failed') GROUP BY event, how ORDER BY count DESC`],
    ['Connection paths in detail', `SELECT blob9 AS path, blob10 AS local, blob11 AS remote, blob12 AS protocol, ${N} AS links FROM ${DATASET} WHERE ${W} AND blob1 = 'peer_connected' GROUP BY path, local, remote, protocol ORDER BY links DESC`],
    ['Funnel', `SELECT blob1 AS step, COUNT(DISTINCT blob8) AS players FROM ${DATASET} WHERE ${W} AND (blob1 = 'page_view' OR blob1 = 'name_set' OR blob1 = 'room_created' OR blob1 = 'invite_copied' OR blob1 = 'room_joined' OR blob1 = 'match_started' OR blob1 = 'match_finished' OR blob1 = 'play_again' OR blob1 = 'practice_started') GROUP BY step ORDER BY players DESC`],
    ['Visits by entry and referrer', `SELECT blob9 AS entry, blob10 AS referrer, blob3 AS device, ${N} AS visits FROM ${DATASET} WHERE ${W} AND blob1 = 'page_view' GROUP BY entry, referrer, device ORDER BY visits DESC LIMIT 25`],
    ['Matches by mode and size', `SELECT blob9 AS mode, double2 AS humans, double3 AS bots, ${N} AS matches FROM ${DATASET} WHERE ${W} AND blob1 = 'match_started' GROUP BY mode, humans, bots ORDER BY matches DESC`],
    ['Maps (Blitz games finished)', `SELECT blob9 AS map, ${N} AS games, round(AVG(double3)) AS avg_secs FROM ${DATASET} WHERE ${W} AND blob1 = 'game_finished' GROUP BY map ORDER BY games DESC`],
    ['Matches finished vs left', `SELECT blob1 AS event, blob9 AS detail, ${N} AS count FROM ${DATASET} WHERE ${W} AND (blob1 = 'match_finished' OR blob1 = 'match_left') GROUP BY event, detail ORDER BY count DESC`],
    ['Netcode trouble', `SELECT blob1 AS event, blob9 AS who, ${N} AS count, round(AVG(if(blob1 = 'desync', double3, double2))) AS avg_rtt_ms FROM ${DATASET} WHERE ${W} AND (blob1 = 'desync' OR blob1 = 'lag_drop') GROUP BY event, who ORDER BY count DESC`],
    ['Devices and input', `SELECT blob3 AS device, blob4 AS input, blob5 AS browser, COUNT(DISTINCT blob8) AS players FROM ${DATASET} WHERE ${W} GROUP BY device, input, browser ORDER BY players DESC LIMIT 25`],
    ['Countries', `SELECT blob7 AS country, COUNT(DISTINCT blob8) AS players FROM ${DATASET} WHERE ${W} GROUP BY country ORDER BY players DESC LIMIT 20`],
    ['Errors', `SELECT blob9 AS kind, blob10 AS message, blob11 AS file, ${N} AS count FROM ${DATASET} WHERE ${W} AND blob1 = 'js_error' GROUP BY kind, message, file ORDER BY count DESC LIMIT 25`],
  ];
}

async function statsPage(request, env, url) {
  // Cloudflare Access puts this header on every request it let through; without it, the /dev/ login isn't in front.
  if (!request.headers.get('Cf-Access-Jwt-Assertion')) return text('This page needs the /dev/ login (Cloudflare Access) in front of it.', 403);
  if (!env.CF_ACCOUNT_ID || !env.CF_API_TOKEN) return text('Stats page not configured: add CF_ACCOUNT_ID and CF_API_TOKEN (see docs/analytics.md).', 503);
  const days = Math.max(1, Math.min(90, Number(url.searchParams.get('days')) || 7));
  const build = url.searchParams.get('build') === 'dev' ? 'dev' : 'prod';
  const sections = await Promise.all(statsQueries(days, build).map(async ([title, q]) => {
    try { return [title, await sql(env, q)]; } catch (e) { return [title, String(e.message || e)]; }
  }));
  const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const table = (rows) => {
    if (typeof rows === 'string') return `<p class="err">${esc(rows)}</p>`;
    if (!rows.length) return '<p class="none">No data yet.</p>';
    const cols = Object.keys(rows[0]);
    return `<table><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${cols.map((c) => `<td>${esc(r[c])}</td>`).join('')}</tr>`).join('')}</table>`;
  };
  const link = (d, b, label) => `<a class="${d === days && b === build ? 'on' : ''}" href="?days=${d}&build=${b}">${label}</a>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Snipefight stats</title><style>
body{margin:0;padding:16px;background:#0d0d0e;color:#eee;font:14px/1.4 system-ui,sans-serif}h1{font:600 20px 'JetBrains Mono',monospace;letter-spacing:.08em}
h2{font-size:15px;margin:28px 0 8px;color:#ff3b3b}table{border-collapse:collapse;width:100%;max-width:900px;display:block;overflow-x:auto}
th,td{text-align:left;padding:4px 10px 4px 0;border-bottom:1px solid #2a2a2e;white-space:nowrap}th{color:#999;font-weight:500}
nav a{color:#bbb;margin-right:12px;text-decoration:none}nav a.on{color:#fff;font-weight:600;border-bottom:2px solid #ff3b3b}.none{color:#777}.err{color:#ff7b7b}
p.note{color:#888;max-width:900px}</style></head><body><h1>SNIPEFIGHT STATS</h1>
<nav>${link(1, build, '24 h')}${link(7, build, '7 days')}${link(30, build, '30 days')}${link(90, build, '90 days')} · ${link(days, 'prod', 'prod')}${link(days, 'dev', 'dev')}</nav>
<p class="note">Counts are anonymous. "players" means distinct browsers. Connections: path "relay" went through TURN; "peer could not link" is one pair of browsers that never connected; connect_failed is a player who gave up or was turned away.</p>
${sections.map(([t, rows]) => `<h2>${esc(t)}</h2>${table(rows)}`).join('')}
</body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

function text(msg, status, headers = {}) {
  return new Response(msg, { status, headers: { ...headers, 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
}
