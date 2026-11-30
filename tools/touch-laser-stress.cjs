// Laser never locks (touch). Run `npm run dev -- --port 5179` first, then: node tools/touch-laser-stress.cjs
// The laser never locks: lock with HIPFIRE, then hold AIM pointed off the dummy; the laser must follow the thumb.
const { chromium } = require('playwright');
const deg = (r) => r * 180 / Math.PI;
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('snipefight:settings:v4', JSON.stringify({ aimStyle: 'crosshair' })));
  await page.goto('http://localhost:5179/?touch');
  await page.waitForTimeout(1200); await page.tap('[data-id=practice]'); await page.waitForTimeout(2200);
  const cdp = await ctx.newCDPSession(page);
  const fingers = {};
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: Object.entries(fingers).map(([id, p]) => ({ x: p.x, y: p.y, id: +id })) });
  const down = async (id, x, y) => { fingers[id] = { x, y }; await send('touchStart'); };
  const move = async (id, x, y) => { fingers[id] = { x, y }; await send('touchMove'); };
  const up = async (id) => { delete fingers[id]; await send('touchEnd'); };
  const c = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
  const fire = await c('.tbtn.fire'), aimb = await c('.tbtn.ads');
  const read = () => page.evaluate(() => { const s = window.__snipe.state, me = s.players[0], d = s.players[1]; const t = window.__snipe.aimThrough(me.x, me.z, d.x, d.z); return { err: Math.atan2(Math.sin(me.aim - t), Math.cos(me.aim - t)), ads: me.ads, lock: window.__snipe.lock.target, shots: s.stats.shots[0] }; });
  let fails = 0; const check = (ok, m) => { if (!ok) fails++; console.log((ok ? 'ok   ' : 'FAIL ') + m); };
  // lock with HIPFIRE
  await down(2, fire.x, fire.y);
  let thumb = null;
  for (let a = 0; a < 360; a += 5) { const r = a * Math.PI / 180; await move(2, fire.x + Math.cos(r) * 40, fire.y + Math.sin(r) * 40); await page.waitForTimeout(40); if (Math.abs((await read()).err) < 0.03) { thumb = a; break; } }
  await move(2, fire.x, fire.y); await page.waitForTimeout(30); await up(2);
  check(thumb !== null, `hip lock grabbed the dummy at thumb ${thumb}°`);
  // hold AIM, drag 120° past where the lock was grabbed (well past the nudge zone, see touch-aim-start-stress)
  await down(3, aimb.x, aimb.y);
  const r = (thumb + 120) * Math.PI / 180;
  await move(3, aimb.x + Math.cos(r) * 40, aimb.y + Math.sin(r) * 40);
  await page.waitForTimeout(400);
  const q = await read();
  check(q.ads && Math.abs(deg(q.err)) > 10, `laser up, thumb 120° off: the laser follows the thumb (${deg(q.err).toFixed(1)}° off the dummy), lock waiting on ${q.lock}`);
  const s0 = q.shots;
  await up(3); await page.waitForTimeout(150);
  const z = await read();
  check(z.shots === s0 + 1, `lifting AIM fires once, along the hand aim (${deg(z.err).toFixed(1)}° off the dummy)`);
  await page.waitForTimeout(1500);
  const h = await read();
  check(Math.abs(deg(h.err)) < 2, `laser down: hip lock picks the dummy back up (${deg(h.err).toFixed(1)}°)`);
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  await b.close();
})();
