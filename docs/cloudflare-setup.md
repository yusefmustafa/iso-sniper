# Cloudflare setup for snipefight.com

Two things live on Cloudflare (free plan):

1. **TURN relay** so players behind strict networks can still connect. A small Worker at
   `snipefight.com/api/turn` hands browsers short-lived relay credentials. The code is
   [`cloudflare/turn-worker.js`](../cloudflare/turn-worker.js); the game calls it automatically
   (`src/net/turn.ts`) and plays without a relay if it isn't there.
2. **Login on the dev build** (`snipefight.com/dev/`) with Cloudflare Access: email one-time PIN,
   only allowed emails get in.

The site itself stays on GitHub Pages. Cloudflare just sits in front of it.
No key or token ever needs to be pasted into chat or into the repo.

---

## Stage 1. Create the account and add the site (5 min)

1. Sign up at <https://dash.cloudflare.com/sign-up>.
2. **Add a domain** → `snipefight.com` → "Quick scan for DNS records" → pick the **Free** plan.
3. Check the imported DNS records match this table (add any that are missing, delete Squarespace
   website records like `ext-cust.squarespace.com` if present, keep any MX/email or
   `_github-pages-challenge` TXT records):

   | Type  | Name  | Content                  | Proxy status |
   |-------|-------|--------------------------|--------------|
   | A     | `@`   | `185.199.108.153`        | Proxied (orange) |
   | A     | `@`   | `185.199.109.153`        | Proxied |
   | A     | `@`   | `185.199.110.153`        | Proxied |
   | A     | `@`   | `185.199.111.153`        | Proxied |
   | AAAA  | `@`   | `2606:50c0:8000::153`    | Proxied |
   | AAAA  | `@`   | `2606:50c0:8001::153`    | Proxied |
   | AAAA  | `@`   | `2606:50c0:8002::153`    | Proxied |
   | AAAA  | `@`   | `2606:50c0:8003::153`    | Proxied |
   | CNAME | `www` | `yusefmustafa.github.io` | Proxied |

4. Cloudflare then shows **two nameservers** (like `xxx.ns.cloudflare.com`). Keep that tab open.

## Stage 2. Point the domain at Cloudflare (Squarespace, 2 min, then wait)

1. Squarespace → **Domains** → `snipefight.com` → **DNS** → if **DNSSEC** is on, turn it off first.
2. **Nameservers** → "Use custom nameservers" → enter the two Cloudflare nameservers → Save.
3. Wait for Cloudflare's email "snipefight.com is now active" (usually under an hour, up to 24 h).
   The site keeps working the whole time.

## Stage 3. SSL settings (1 min, once active)

1. Cloudflare → snipefight.com → **SSL/TLS** → **Overview** → **Configure** → **Full** (not
   "Full (strict)", not "Flexible"). Full keeps working even if GitHub's own certificate lapses
   behind the proxy; Flexible would cause a redirect loop.
2. Leave GitHub Pages' "Enforce HTTPS" on.
3. Check <https://snipefight.com> still loads.

## Stage 4. TURN relay (5 min)

1. Cloudflare dashboard (account home) → **Realtime** → **TURN Server** → **Create** → name it
   `snipefight`. It shows a **Turn Token ID** and an **API Token**. Keep the page open; don't send
   them anywhere.
2. **Workers & Pages** → **Create** (**Create application**) → **Start with Hello World!** (older dashboards: **Create Worker**) → name `snipefight-turn` → **Deploy**
   (the hello-world code is fine for a second).
3. **Edit code** → replace everything with the contents of
   [`cloudflare/turn-worker.js`](https://github.com/yusefmustafa/iso-sniper/blob/main/cloudflare/turn-worker.js)
   (use the "Raw" button, copy all) → **Deploy**.
4. Worker → **Settings** → **Variables and Secrets** → **Add**:
   - `TURN_KEY_ID` = the Turn Token ID (type Text is fine)
   - `TURN_KEY_API_TOKEN` = the API Token (type **Secret**)
   → Deploy.
5. Worker → **Settings** → **Domains & Routes** → **Add** → **Route** → zone `snipefight.com`,
   route `snipefight.com/api/turn*` → Add. (Optionally a second route `www.snipefight.com/api/turn*`.)
6. Test: open <https://snipefight.com/api/turn> in the browser. It should say `{"error":"origin"}`
   (the abuse guard). That only proves the Worker and route are live: the guard runs before the keys
   are read. To check the keys, ask as the game does:
   `curl -H "Origin: https://snipefight.com" https://snipefight.com/api/turn` should return
   `iceServers` with `turn:` URLs (`not configured` = variables missing, `upstream` = wrong ID/token).
   To test a real relayed match,
   open a match link with `?forcerelay` added before the `#` on both devices, e.g.
   `https://snipefight.com/?forcerelay#abc123` (both players use the same room code); that forces every
   connection through the relay. Or run the **Join probe** workflow (Actions tab): its cross-machine
   guests fail without a relay and should connect once it is on.

## Stage 5. Login on /dev/ (5 min)

1. Cloudflare dashboard → **Zero Trust**. Pick a team name (anything, e.g. `snipefight`) and the
   **Free** plan (it may ask for a card; Free is $0 for up to 50 users).
2. **Access** → **Applications** → **Add an application** → **Self-hosted**:
   - Application name: `Snipefight dev`
   - Session duration: `1 month` (so you aren't asked often)
   - Public hostname: domain `snipefight.com`, path `dev*`
3. Policy: name `Allowed people`, action **Allow**, rule **Include** → **Emails** → your email
   (add anyone else you want to let in).
4. Login methods: new Zero Trust teams only list **Cloudflare** (sign in with your Cloudflare
   account), which is enough if only you use /dev/. To let other people in by email code, first add
   One-time PIN: **Zero Trust** → **Integrations** → **Identity providers** → **Add new identity
   provider** → **One-time PIN**, then tick it on the application. Save.
5. Test in a private window: <https://snipefight.com/dev/> should ask for your email, send a code,
   then show the dev build. <https://snipefight.com> stays open to everyone.

---

### Anonymous stats

Web Analytics and the events Worker (`/api/e`, stats page at `/dev/stats`) have their own guide:
[analytics.md](analytics.md).

### Notes

- Free TURN usage is generous (1,000 GB/month on Cloudflare's free tier); only players who can't
  connect directly use it.
- Locally (`npm run dev`) the game skips TURN. `?turn=<url>` points it at another credentials
  endpoint, `?turn=off` disables it.
