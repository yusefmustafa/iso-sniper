# Anonymous stats (analytics)

Snipefight counts a few anonymous gameplay events so we can see how many people play, which maps
and modes get played, and above all **whether players manage to connect** (directly, through the
TURN relay, or not at all). That last number decides whether the TURN relay is worth turning on.

Two parts, both on the free Cloudflare plan you already have:

1. **Cloudflare Web Analytics**: visits, referrers, countries, devices, page speed. No code; one
   switch in the dashboard.
2. **Events Worker** ([`cloudflare/events-worker.js`](../cloudflare/events-worker.js)) at
   `snipefight.com/api/e`: the game sends small batches of events
   ([`src/analytics.ts`](../src/analytics.ts)) and the Worker writes them to Workers Analytics Engine.
   The same Worker serves a stats page at **snipefight.com/dev/stats**, behind the /dev/ login.

Until the Worker is deployed nothing changes: the game's first send gets an error back and it
stops sending for that visit.

## Privacy

- No cookies, no names, no photos, no IP addresses, no room codes are sent or stored.
- Each browser gets a random id (`snipefight:aid` in local storage), not tied to anything; each page
  load a random session id. Room codes are turned into a one-way tag so one match's reports line up.
- Country comes from Cloudflare's own lookup at the edge; the IP itself is never written.
- Off for: Do Not Track, Global Privacy Control, the **Settings → Anonymous stats → Off** switch,
  bot tabs, automated browsers (stress tests, clip recorders), and `?analytics=off`.
- The dev build tags its events `build=dev`, so testing never mixes with real numbers.
- With no cookies and no personal data, no consent banner is needed in most places (not legal advice).

## Setup (about 15 minutes, Cloudflare dashboard)

No key or token ever needs to go into chat or the repo.

### 1. Web Analytics (2 min)

1. Cloudflare dashboard (account home) → the **Web Analytics** page (type "Web Analytics" in the
   dashboard's search box if it isn't in the sidebar) → **Add a site**.
2. Pick the hostname `snipefight.com` from the drop-down → **Done**. It uses the automatic setup:
   Cloudflare adds its beacon to the pages itself, no snippet needed.
3. Optional, to keep the dev build out of these numbers: **Manage site** → **Advanced options** →
   **Add rule** → action **Disable**, host `snipefight.com`, path `/dev*` → **Update**.

Numbers show up in **Web Analytics** within a few minutes of the next visit.

### 2. Events Worker (5 min)

0. Turn on Analytics Engine for the account (once; free plan, no payment method needed as far as we
   know). Adding the binding in step 3 otherwise says "No access: You need to enable Analytics Engine".
   The dashboard no longer links the page, so open it directly:
   `https://dash.cloudflare.com/<ACCOUNT_ID>/workers/analytics-engine` (account ID: right side of the
   Workers & Pages overview) → press the enable / **Set up** button.
1. **Workers & Pages** → **Create** → **Start with Hello World!** (older dashboards: **Create Worker**)
   → name `snipefight-events` → **Deploy**.
2. **Edit code** → replace everything with the contents of
   [`cloudflare/events-worker.js`](https://github.com/yusefmustafa/iso-sniper/blob/dev/cloudflare/events-worker.js)
   ("Raw" button, copy all) → **Deploy**.
3. Worker → **Settings** → **Bindings** → **Add binding** → **Analytics Engine**:
   - Variable name: `EVENTS`
   - Dataset: `snipefight_events`
   → **Add binding** (it redeploys). The dataset is created by the first event; nothing else to make.
   (If the dashboard has no Analytics Engine option, the same binding can be set with Wrangler:
   `[[analytics_engine_datasets]]`, `binding = "EVENTS"`, `dataset = "snipefight_events"`.)
4. Worker → **Settings** → **Domains & Routes** → **Add** → **Route**, zone `snipefight.com`:
   - `snipefight.com/api/e*`
   - `snipefight.com/dev/stats*`
   (Optionally the same two with `www.` in front.)
5. Test: open <https://snipefight.com/api/e> in a browser. It should say `method` (it only takes
   POSTs from the game). Then play a Practice round on <https://snipefight.com/dev/>; events show up
   on the stats page (step 3) a minute or two later under **dev**.

### 3. Stats page (5 min)

The page reads the data back through Cloudflare's SQL API, so the Worker needs a read-only token.

1. Find your **Account ID**: Workers & Pages overview, right-hand side (or any zone's Overview page).
2. Profile icon → **My Profile** → **API Tokens** → **Create Token** → **Create Custom Token**:
   - Name: `snipefight stats (read)`
   - Permissions: **Account** · **Account Analytics** · **Read**
   - Account resources: your account → **Continue** → **Create Token**. Copy it (shown once).
3. Worker `snipefight-events` → **Settings** → **Variables and Secrets** → **Add**:
   - `CF_ACCOUNT_ID` = the Account ID (type Text)
   - `CF_API_TOKEN` = the token (type **Secret**)
   → **Deploy**.
4. Open <https://snipefight.com/dev/stats>. It asks for the /dev/ login first, then shows the last
   7 days (switch to 24 h / 30 / 90 days, prod or dev, at the top). The page refuses to work unless
   the /dev/ login (Cloudflare Access, `docs/cloudflare-setup.md` stage 5) is in front of it.

## What gets counted

Every event carries: event name, build (prod/dev), device (phone/tablet/desktop), input (kbm, pad,
touch), browser family, session id, country, anonymous id, protocol version.

| Event | When | Own fields |
|---|---|---|
| `page_view` | Page loads | entry (home/invite), referrer domain, utm source/medium/campaign, first visit, players in the link's preview |
| `name_set` | A new or changed name is saved | first time, has photo |
| `room_created` | Host creates a match | mode, map, room tag, teams, minutes |
| `invite_copied` | Share/copy link pressed | method (share sheet/copy), room tag, players |
| `room_joined` | Guest reaches the host's room | via (link/code), room tag, players, ms to get in |
| `peer_connected` | Each WebRTC link comes up | **path (direct/relay)**, local and remote candidate types, protocol, room tag, ms since joining, first link, TURN offered, peers |
| `peer_failed` | One pair of browsers could not link | room tag, TURN offered, peers already linked, ms |
| `connect_failed` | A player gave up or was turned away | reason (no_route, gave_up, full, playing, version, host_left), role, room tag, ms |
| `match_started` | First FIGHT of an online match | mode, map, room tag, humans, bots, teams, players |
| `game_finished` | Each Blitz game ends | map, outcome, room tag, game number, secs, own kills/deaths/shots/hits |
| `match_finished` | Final results | mode, outcome, room tag, games, secs, humans, own kills/deaths/shots/hits |
| `match_left` | Left mid-match (Leave or closing the tab) | how, phase, mode, room tag, game, secs |
| `play_again` | Play again pressed | where (online/practice), mode, room tag |
| `desync` / `lag_drop` | Desync, or a player dropped for lag | room tag, frame, ping, players (lag_drop: who, self or other) |
| `practice_started` / `practice_ended` | Solo Practice | kind, map (ended: secs, shots, hits, kills) |
| `settings_changed` | A setting button is pressed | setting name, new value |
| `js_error` | Uncaught error, WebGL context lost | kind, message (160 chars), file name, line, col |

In `peer_connected`, `ms` for a guest's first link is how long connecting took; for the host it's
how long the room had been open when that guest arrived.

### Columns in Analytics Engine

Dataset `snipefight_events`. Shared: `blob1` event · `blob2` build · `blob3` device · `blob4` input ·
`blob5` browser · `blob6` session · `blob7` country · `blob8` anonymous id · `double1` protocol ·
`index1` anonymous id. Each event's own strings follow from `blob9` and numbers from `double2`, in the
order listed in `SCHEMA` at the top of the Worker. New fields only ever go at the end of a list.

Example (connection outcomes, last 7 days, run by the stats page):

```sql
SELECT blob9 AS path, SUM(_sample_interval) AS links
FROM snipefight_events
WHERE timestamp > NOW() - INTERVAL '7' DAY AND blob2 = 'prod' AND blob1 = 'peer_connected'
GROUP BY path
```

Analytics Engine keeps data for 3 months. The free plan takes 100,000 events a day; a match makes
roughly 10 per player.

## Deciding on TURN

After two weeks, look at **Connections** on the stats page. If `peer could not link` plus
`connect_failed` with reason `no_route` is more than a few percent of `peer_connected`, turn on the
TURN relay (`docs/cloudflare-setup.md` stage 4). Once it's on, `path = relay` shows how much it's used.

## Testing locally

`?analytics=<url>` sends events to any endpoint, e.g. a local collector; `?analytics=off` stops
them. Without either, only snipefight.com sends. Automated browsers send nothing unless
`navigator.webdriver` is masked.
