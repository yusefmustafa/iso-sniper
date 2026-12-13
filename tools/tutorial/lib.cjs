// Shared by the tutorial playthrough scripts: a phone-size page with real (CDP) touches and a state reader.
const { chromium } = require('playwright');
const URL = process.env.SNIPE_URL || 'http://localhost:5179/';

exports.open = async (kind) => {
  const b = await chromium.launch();
  const touch = kind === 'touch';
  const ctx = await b.newContext(touch ? { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true } : { viewport: { width: 960, height: 540 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(URL + (touch ? '?touch' : ''));
  await page.waitForTimeout(1500);
  const cdp = await ctx.newCDPSession(page);
  // Fingers by id. To lift one finger of several, send touchEnd with only that finger: CDP ends the points listed.
  // (A touchMove that leaves the finger out does NOT lift it: the page never hears the release.)
  const pts = new Map();
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...pts.entries()].map(([id, p]) => ({ x: p.x, y: p.y, id })) });
  const T = {
    down: async (id, x, y) => { pts.set(id, { x, y }); await send('touchStart'); },
    move: async (id, x, y) => { pts.set(id, { x, y }); await send('touchMove'); },
    up: async (id) => { const p = pts.get(id); pts.delete(id); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: p ? [{ x: p.x, y: p.y, id }] : [] }); },
  };
  const wait = (ms) => page.waitForTimeout(ms);
  const center = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
  const tapEl = async (sel, id = 5, ms = 70) => { const c = await center(sel); await T.down(id, c.x, c.y); await wait(ms); await T.up(id); };
  const st = () => page.evaluate(() => {
    const s = window.__snipe, p = s.state.players[0], t = s.tutorial;
    return { step: t ? t.stepId : 'gone', frozen: t ? t.frozen : false, cardT: t ? t.cardT : 9, x: p.x, z: p.z, hp: p.hp, streak: p.streak, gren: p.grenadeShots, rail: p.railshotShots, rico: p.ricochetShots, rocket: p.rocketShots, trip: p.tripwireShots, shield: p.shield,
      kills: s.state.stats.kills[0], shots: s.state.stats.shots[0], lock: s.lock.target, n: s.state.players.length, pick: s.state.pickups.length };
  });
  /** Wait (on the game's own clock, which runs slow headless) until the step's name no longer contains `name`. */
  const leave = async (name, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (!(await st()).step.includes(name)) return true; await wait(100); } console.log('  !! stuck on', name); return false; };
  /** Wait until a card can be closed (its guard time has passed). */
  const guard = async () => { for (let i = 0; i < 100; i++) { if ((await st()).cardT >= 0.9) return; await wait(100); } };
  return { b, page, T, center, tapEl, st, wait, leave, guard };
};

/**
 * Ricochet: where to aim so the shot comes off a wall into the dummy by the game's real bounce rule (the
 * middle of the widest run of aim angles whose bounced shot hits it, swept through the sim's shotPath),
 * and how far off the aim is now.
 */
exports.bank = (page) => page.evaluate(() => {
  const s = window.__snipe, st = s.state, me = st.players[0], d = st.players[1];
  const N = 3600, good = [];
  for (let i = 0; i < N; i++) {
    const a = -Math.PI + (2 * Math.PI * i) / N;
    const o = s.shotOrigin(me.x, me.z, a), p = s.shotPath(st, me.id, o.x, o.z, Math.cos(a), Math.sin(a), 0, s.config, false, false, true);
    good.push(p.bounces.length > 0 && p.hits.some((h) => h.id === d.id));
  }
  let best = -1, bestLen = 0;
  for (let i = 0; i < N; i++) {
    if (!good[i] || good[(i + N - 1) % N]) continue;
    let n = 0; while (n < N && good[(i + n) % N]) n++;
    if (n > bestLen) { bestLen = n; best = i; }
  }
  const want = best < 0 ? me.aim : -Math.PI + (2 * Math.PI * (best + (bestLen - 1) / 2)) / N;
  let err = want - me.aim; while (err > Math.PI) err -= 2 * Math.PI; while (err < -Math.PI) err += 2 * Math.PI;
  const r = 6, W = (x, z) => s.renderer.worldToScreen(x, 1.1, z);
  return { err, window: (bestLen * 360) / N, to: W(me.x + Math.cos(want) * r, me.z + Math.sin(want) * r), at: W(me.x + Math.cos(me.aim) * r, me.z + Math.sin(me.aim) * r), me: W(me.x, me.z), alive: d.hp > 0, found: best >= 0 };
});
