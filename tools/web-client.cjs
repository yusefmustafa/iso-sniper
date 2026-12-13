/**
 * One scripted desktop-web Snipefight client in a real browser (Chromium via Playwright), for
 * cross-platform stress tests: it creates a room or joins one by link or join code, plays, and
 * prints one JSON line per event so another script can follow along.
 *
 *   node tools/web-client.cjs --create [--players 2] [--wins 3] [--name Desk]      # prints {"event":"room","link":..,"code":..}
 *   node tools/web-client.cjs --join "https://snipefight.com/#abcd1234" [--name Desk]
 *   node tools/web-client.cjs --join ABCD-EFGH                                      # types the join code on the menu
 *
 * Options
 *   --base URL        site to open (default https://snipefight.com/; a local build: http://localhost:8080/dev/)
 *   --play human|bot  human (default): goes through the real menus with clicks and typing, then plays with
 *                     mouse + keyboard events (walks at the nearest enemy, hip fires up close, Aims further out).
 *                     bot: the game's own bot brain plays a fully drawn client (`?bot&watch`); menus are automatic.
 *   --players N       --create: start once N players are in the room (default 2; host included)
 *   --addbots K       --create: add K in-game bots before starting
 *   --wins N          --create: Blitz first to N (1-5)
 *   --minutes M       quit after M minutes (default 20)
 *   --viewport WxH    window size (default 1600x900)
 *   --query "a=1&b"   extra URL parameters (e.g. relay=ws://localhost:7777 for a local signaling relay)
 *   --headed          show the browser window
 *   --nodraw          skip WebGL drawing (software GL in CI is slow; the sim, netcode and DOM still run)
 *   --shots DIR       save a screenshot at each phase change
 *
 * Events (stdout, one JSON object per line): room, joined, started, phase, status (every 10 s), desync,
 * error (page console errors and exceptions), done (the Blitz ended), left (back at the menu), exit.
 * The exit code is 1 when the page threw, a desync was seen, or the client never got into a match.
 */
const { chromium } = require('playwright');

/** The front screen's name: the plate's name button opens a dialog (the invite and room screens still have input.name). */
const setMenuName = async (p, name) => { await p.click('.name-btn'); await p.fill('.name-field', name); await p.click('.name-dialog [data-ok]'); };
const fs = require('fs');

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback; };
const flag = (name) => args.includes(`--${name}`);
const base = opt('base', 'https://snipefight.com/').replace(/\/?$/, '/');
const play = opt('play', 'human');
const create = flag('create');
const joinArg = opt('join', null);
const name = opt('name', `Desk${Math.floor(Math.random() * 900 + 100)}`);
const players = Number(opt('players', '2'));
const addbots = Number(opt('addbots', '0'));
const wins = opt('wins', null);
const minutes = Number(opt('minutes', '20'));
const [vw, vh] = opt('viewport', '1600x900').split('x').map(Number);
const extra = opt('query', '');
const shots = opt('shots', null);
if (!create && !joinArg) {
  console.error('Usage: node tools/web-client.cjs --create | --join <link or code> [--base URL] [--play human|bot] (see the top of this file)');
  process.exit(2);
}
if (shots) fs.mkdirSync(shots, { recursive: true });

const emit = (event, data = {}) => console.log(JSON.stringify({ t: new Date().toISOString(), client: name, event, ...data }));
let failed = false;

/** base + query (+ #room), keeping `?a&b` flags bare. */
function url(q, room) {
  const u = new URL(base);
  for (const [k, v] of new URLSearchParams(q)) u.searchParams.set(k, v);
  return u.toString().replace(/=(?=&|#|$)/g, '') + (room ? `#${room}` : '');
}
/** A link or a code (any case, spaces or dashes) to the room id in the link's hash. */
const roomOf = (s) => (/#/.test(s) ? s.split('#').pop() : s.replace(/[\s-]/g, '').toLowerCase());

(async () => {
  const browser = await chromium.launch({
    headless: !flag('headed'),
    args: ['--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
  });
  const ctx = await browser.newContext({ viewport: { width: vw, height: vh } });
  // Skip the first-time tutorial (it runs before your first match) and the logo intro.
  await ctx.addInitScript(() => { try { localStorage.setItem('snipefight:tutorial', 'skipped'); } catch { /* */ } });
  if (play === 'human') {
    // Headless pointer lock turns mouse moves into odd relative deltas: keep the plain cursor.
    await ctx.addInitScript(() => { Element.prototype.requestPointerLock = function () { return Promise.resolve(); }; });
  }
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') emit('error', { kind: 'console', text: m.text().slice(0, 500) }); });
  page.on('pageerror', (e) => { failed = true; emit('error', { kind: 'exception', text: e.message, stack: (e.stack || '').split('\n').slice(0, 5).join(' | ') }); });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { emit('exit', { ok: !failed, stopped: sig }); browser.close().finally(() => process.exit(failed ? 1 : 0)); });
  const deadline = Date.now() + minutes * 60_000;
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${Date.now()}-${n}.png` }).catch(() => {}); };

  if (play === 'bot') {
    const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // src/net/roomCode.ts
    const room = create ? Array.from({ length: 8 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('') : roomOf(joinArg);
    const q = `${extra}&bot=normal&watch&name=${encodeURIComponent(name)}${create ? `&host=${players}${addbots ? '&fill' : ''}` : ''}`;
    if (create) emit('room', { link: url('', room), code: room.toUpperCase(), room });
    await page.goto(url(q, room));
  } else {
    await page.goto(url(`${extra}&attract=off`));
    await page.waitForSelector('.name-btn', { timeout: 60_000 });
    await page.waitForTimeout(800);
    if (create) {
      await setMenuName(page, name);
      await page.click('button[data-id=create]');
      await page.waitForSelector('input.link-url', { timeout: 60_000 });
      const shown = (await page.textContent('.join-code'))?.trim();
      const room = await page.evaluate(() => location.hash.slice(1));
      emit('room', { link: url('', room), code: shown, room });
      await shot('room');
      if (wins) {
        await page.click('button[data-id=customize]');
        await page.click(`button[data-id=rule-wins][data-slot="${wins}"]`).catch(() => emit('error', { kind: 'harness', text: `no First to ${wins} choice` }));
        await page.click('button[data-id=customize]').catch(() => {});
      }
      for (let i = 0; i < addbots; i++) { await page.click('button[data-id=addbot]').catch(() => {}); await page.waitForTimeout(400); }
      // Wait for the room to fill, then start.
      while (Date.now() < deadline) {
        const r = await page.evaluate(() => { const l = window.__iso.lobby; return { filled: (l.slots ?? []).filter((s) => s && s.name).length, canStart: !!l.canStart }; });
        if (r.filled >= players && r.canStart) break;
        await page.waitForTimeout(1000);
      }
      await page.click('button[data-id=start]');
    } else if (/#/.test(joinArg)) {
      await page.goto(url(`${extra}&attract=off`, roomOf(joinArg)));
      await page.waitForSelector('button[data-id=join]', { timeout: 60_000 });
      await page.fill('input.name', name);
      await page.click('button[data-id=join]');
    } else {
      await setMenuName(page, name);
      await page.fill('input.code', joinArg);
      await page.click('button[data-id=joincode]');
    }
  }

  // Follow the match.
  let last = '', lastStatus = 0, started = false, joined = false, menuSince = 0;
  const local = () => page.evaluate(() => window.__iso.session?.local ?? 0);
  if (flag('nodraw')) await page.waitForFunction(() => window.__iso?.renderer, null, { timeout: 60_000 }).then(() => page.evaluate(() => {
    const g = window.__iso.renderer.renderer; g.render = (sc, cam) => { sc.updateMatrixWorld(); cam.updateMatrixWorld(); };
  })).catch(() => {});
  while (Date.now() < deadline) {
    const s = await page.evaluate(() => {
      const g = window.__iso, st = g.state, sr = st?.series, ss = g.session, l = g.lobby;
      return {
        mode: g.mode, lobby: l.kind, slots: (l.slots ?? []).filter((x) => x && x.name).length, phase: st?.phase, game: sr?.game ?? null, map: sr?.maps?.[sr.game] ?? st?.rules?.map ?? null,
        wins: sr?.wins ?? null, score: st?.score ?? null, done: !!document.querySelector('.results button[data-id=again]'),
        rtt: ss ? Math.round(ss.stats.rttMs) : null, rollbacks: ss?.stats.rollbacks ?? null, desync: ss?.stats.desyncFrame ?? null, frame: ss?.frame ?? null, peers: g.mesh ? g.mesh.peers().length : 0,
        message: l.message ?? l.status ?? null,
      };
    }).catch(() => null);
    if (!s) { await page.waitForTimeout(1000); continue; }
    if (!joined && s.lobby === 'room') { joined = true; emit('joined', { players: s.slots }); }
    if (!started && s.mode === 'online') { started = true; emit('started'); await page.evaluate(() => document.activeElement?.blur?.()); }
    const key = `${s.mode}|${s.lobby}|${s.phase}|${s.game}|${s.map}`;
    if (key !== last) { last = key; emit('phase', s); await shot(`${s.mode}-${s.phase ?? s.lobby}-${s.map ?? ''}`); }
    if (Date.now() - lastStatus > 10_000) { lastStatus = Date.now(); emit('status', s); }
    if (s.desync !== null) { failed = true; emit('desync', { frame: s.desync }); }
    if (s.done) { emit('done', { wins: s.wins, score: s.score }); await page.waitForTimeout(3000); await shot('final'); break; }
    if (started && s.mode === 'lobby' && s.lobby === 'menu') {
      menuSince ||= Date.now();
      if (Date.now() - menuSince > 5000) { emit('left', { message: s.message }); break; }
    } else menuSince = 0;
    // Mouse + keyboard: vote a random map tile, walk at the nearest enemy, shoot.
    if (play === 'human' && s.mode === 'online') {
      if (s.phase === 'vote') {
        const tiles = await page.$$('.results .vote-tile[aria-pressed="false"]');
        if (tiles.length && !(await page.$('.results .vote-tile[aria-pressed="true"]'))) await tiles[Math.floor(Math.random() * tiles.length)].click().catch(() => {});
      } else if (s.phase === 'playing') await humanStep(page, await local());
    }
    await page.waitForTimeout(play === 'human' && s.phase === 'playing' ? 50 : 1000);
  }
  if (!started) failed = true;
  emit('exit', { ok: !failed });
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { emit('exit', { ok: false, error: e.message }); process.exit(1); });

/** One beat of scripted mouse + keyboard play: walk toward the nearest enemy (screen direction), shoot. */
async function humanStep(page, me) {
  const a = await page.evaluate((me) => {
    const g = window.__iso, s = g.state, p = s.players[me];
    if (!p || p.hp <= 0) return null;
    let best = null, bd = Infinity;
    s.players.forEach((q, i) => { if (i !== me && q && q.hp > 0) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = q; } } });
    if (!best) return null;
    const r = g.renderer;
    return { t: r.project(best.x, 1.1, best.z), me: r.project(p.x, 1.1, p.z), d: bd };
  }, me).catch(() => null);
  if (!a) return;
  await page.mouse.move(a.t.x, a.t.y);
  const vx = a.t.x - a.me.x, vy = a.t.y - a.me.y, L = Math.hypot(vx, vy) || 1, keys = [];
  if (a.d > 8) { if (vx / L > 0.38) keys.push('KeyD'); if (vx / L < -0.38) keys.push('KeyA'); if (vy / L > 0.38) keys.push('KeyS'); if (vy / L < -0.38) keys.push('KeyW'); }
  else keys.push(['KeyW', 'KeyA', 'KeyS', 'KeyD'][Math.floor(Math.random() * 4)]);
  for (const k of keys) await page.keyboard.down(k);
  if (a.d < 7) { await page.mouse.down(); await page.waitForTimeout(50); await page.mouse.up(); await page.waitForTimeout(150); }
  else { await page.mouse.down({ button: 'right' }); await page.waitForTimeout(500); await page.mouse.down(); await page.waitForTimeout(50); await page.mouse.up(); await page.mouse.up({ button: 'right' }); }
  for (const k of keys) await page.keyboard.up(k);
  if (Math.random() < 0.05) await page.keyboard.press('Space');
}
