/**
 * A mobile web player for cross-platform tests: an emulated phone browser (touch, phone screen, notch)
 * opens a match link, joins through the real invite screen, and plays with real two-thumb touches
 * (move stick + SHOOT / ROLL / AIM) until time is up. Unlike tools/bot.cjs (`?bot`, which draws nothing
 * and plays through the bot brain), this one renders the game and drives the touch controls like a person.
 *
 *   node tools/mobile-web-client.cjs "https://snipefight.com/#abcd1234" [--device iphone|android] [--name "Phone Pat"]
 *        [--minutes 10] [--hide 45] [--shots out/dir] [--query relay=ws://localhost:7777]
 *
 * --device   iphone = Playwright "iPhone 13" (with notch insets), android = "Pixel 7". Default iphone.
 * --hide N   once a minute into each match, pretend the phone was locked for N seconds (tab hidden + page frozen).
 * --shots D  a screenshot every 15 s into folder D.
 * --query    extra URL query, e.g. relay=ws://localhost:7777 for a local relay (npm run relay).
 * Works on any build (prod, /dev/, local): it taps the UI, nothing dev-only.
 * Prints one status line per change; lines starting with !! are problems (exceptions, desyncs, dropped to menu).
 * Exit code 1 if any !! line was printed. Chromium only: real iPhone Safari still needs a device.
 * Software WebGL is slow: about two rendering pages per 4-core machine.
 */
const { chromium, devices } = require('playwright');
const fs = require('fs');

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const link = args.find((a) => /^https?:\/\//.test(a));
if (!link || !/#[a-z0-9]{4,32}$/i.test(link)) {
  console.error('Usage: node tools/mobile-web-client.cjs "<match link ending in #room>" [--device iphone|android] [--name N] [--minutes 10] [--hide 45] [--shots dir] [--query k=v]');
  process.exit(2);
}
const kind = opt('device', 'iphone');
const deviceName = kind === 'android' ? 'Pixel 7' : 'iPhone 13';
const name = opt('name', kind === 'android' ? 'Droid Dana' : 'Phone Pat');
const minutes = Number(opt('minutes', '10'));
const hideSec = Number(opt('hide', '0'));
const shots = opt('shots', '');
const u = new URL(link);
for (const [k, v] of new URLSearchParams(opt('query', ''))) u.searchParams.set(k, v);
const url = u.toString().replace(/=(?=&|#|$)/g, '');
if (shots) fs.mkdirSync(shots, { recursive: true });

let problems = 0;
const t0 = Date.now();
const log = (m) => console.log(`${new Date().toISOString().slice(11, 19)} [${deviceName}] ${m}`);
const bad = (m) => { problems++; log(`!! ${m}`); };

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
  const ctx = await browser.newContext({ ...devices[`${deviceName} landscape`] });
  // A returning player: skip the first-time tutorial so Create/Join go straight on (joining never shows it anyway).
  await ctx.addInitScript(() => { try { localStorage.setItem('snipefight:tutorial', 'done'); } catch { /* storage blocked */ } });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  if (kind !== 'android') await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 47, right: 47, top: 0, bottom: 21 } }).catch(() => {});
  const seen = new Set();
  page.on('pageerror', (e) => { if (!seen.has(e.message)) { seen.add(e.message); bad(`page exception: ${e.message}`); } });

  // Fingers by id. Lifting one finger of several = touchEnd listing only that finger.
  const pts = new Map();
  const touch = (type, list) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: list.map(([id, p]) => ({ x: p.x, y: p.y, id })) });
  const T = {
    down: async (id, x, y) => { pts.set(id, { x, y }); await touch('touchStart', [...pts.entries()]); },
    move: async (id, x, y) => { pts.set(id, { x, y }); await touch('touchMove', [...pts.entries()]); },
    up: async (id) => { const p = pts.get(id); if (!p) return; pts.delete(id); await touch('touchEnd', [[id, p]]); },
    all: async () => { const l = [...pts.entries()]; pts.clear(); if (l.length) await touch('touchEnd', l); },
  };
  const wait = (ms) => page.waitForTimeout(ms);
  const center = (sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e || !e.offsetParent) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
  const tap = async (sel, id = 9) => { const c = await center(sel); if (!c) return false; await T.down(id, c.x, c.y); await wait(60); await T.up(id); return true; };
  const status = () => page.evaluate(() => {
    const g = window.__iso; const s = g.state; const me = g.session?.local ?? -1;
    return { mode: g.mode, lobby: g.lobby.kind, phase: s.phase, me, score: s.score.join('-'), desync: g.session?.stats.desyncFrame ?? null, rtt: g.session ? Math.round(g.session.stats.rttMs) : null,
      players: s.players.length, nameTaken: !!g.lobby.nameTaken, again: !![...document.querySelectorAll('button[data-id=again]')].find((b) => b.offsetParent) };
  }).catch(() => null);

  const join = async () => {
    log(`opening ${url}`);
    await page.goto(url);
    await page.waitForSelector('input.name', { state: 'visible', timeout: 90000 });
    await page.fill('input.name', name);
    await wait(300);
    if (!(await tap('button[data-id=join]'))) await page.click('button[data-id=join]');
  };
  await join();

  const W = page.viewportSize().width, H = page.viewportSize().height;
  let last = '', lastShot = 0, stick = null, menuSince = 0, matchSince = 0, hidden = false, renamed = 0;
  while (Date.now() - t0 < minutes * 60000) {
    const s = await status();
    if (!s) { await wait(1000); continue; }
    const line = `${s.mode === 'online' ? 'in match' : `lobby/${s.lobby}`} ${s.phase} players ${s.players} score ${s.score}`;
    if (line !== last) { log(`${line}${s.rtt !== null ? ` (rtt ${s.rtt} ms)` : ''}`); last = line; }
    if (s.desync !== null) bad(`DESYNC at frame ${s.desync}`);
    if (shots && Date.now() - lastShot > 15000) { lastShot = Date.now(); await page.screenshot({ path: `${shots}/${kind}-${String(Math.round((Date.now() - t0) / 1000)).padStart(5, '0')}.png` }).catch(() => {}); }

    if (s.mode === 'lobby' && s.lobby === 'room' && s.nameTaken && renamed < 5) { renamed++; await page.fill('input.name', `${name} ${renamed + 1}`); await tap('button[data-id=rename]'); }
    if (s.mode === 'lobby' && s.lobby === 'menu') {
      menuSince ||= Date.now();
      if (Date.now() - menuSince > 8000) { bad('back at the menu (match closed or dropped): rejoining'); menuSince = 0; await T.all(); stick = null; await join(); }
    } else menuSince = 0;

    if (s.mode === 'online' && s.phase === 'playing') {
      matchSince ||= Date.now();
      if (hideSec > 0 && !hidden && Date.now() - matchSince > 60000) {
        hidden = true; await T.all(); stick = null;
        log(`locking the phone for ${hideSec} s`);
        await page.evaluate(() => { for (const [k, v] of [['hidden', true], ['visibilityState', 'hidden']]) Object.defineProperty(document, k, { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); });
        await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
        await new Promise((r) => setTimeout(r, hideSec * 1000));
        await cdp.send('Page.setWebLifecycleState', { state: 'active' });
        await page.evaluate(() => { delete document.hidden; delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
        log('unlocked');
        continue;
      }
      const fire = await center('.tbtn.fire');
      if (fire) {
        const a = Math.random() * Math.PI * 2;
        if (!stick) { stick = { x: W * 0.18, y: H * 0.7 }; await T.down(1, stick.x, stick.y); }
        await T.move(1, stick.x + Math.cos(a) * 45, stick.y + Math.sin(a) * 45);
        const r = Math.random();
        if (r < 0.5) { await T.down(2, fire.x, fire.y); await wait(70); await T.up(2); } // hip fire (locked on)
        else if (r < 0.65) { const c = await center('.tbtn.roll'); if (c) { await T.down(3, c.x, c.y); await wait(60); await T.up(3); } }
        else if (r < 0.8) { const c = await center('.tbtn.ads'); if (c) { await T.down(4, c.x, c.y); await wait(450); await T.move(4, c.x - 30, c.y - 12); await wait(450); await T.up(4); } } // Aim, then lift to shoot
      }
    } else {
      matchSince = 0;
      if (s.phase !== 'playing') hidden = false; // lock once per game
      if (stick || pts.size) { await T.all(); stick = null; }
    }
    await wait(500);
  }
  log(`time is up${problems ? `, ${problems} problem(s)` : ', no problems'}`);
  await browser.close();
  process.exit(problems ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
