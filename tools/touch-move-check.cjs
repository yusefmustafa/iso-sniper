// Touch move stick check (real CDP touches on an emulated landscape phone). yusef 2026-12-19 (iPhone, dev):
// "lots of weird joystick issues ... I run into walls sometimes". Measures, for thumb pushes in 16 directions,
// the angle between where the thumb points and where the player actually goes ON SCREEN, plus stick behaviour:
// planted ring, edge push = sprint, lift = stop, second finger (ROLL/SHOOT taps) never changes the direction.
// Run `npm run dev -- --port 5179` first, then: node tools/touch-move-check.cjs
const { chromium } = require('playwright');
const URL = process.env.SNIPE_URL || 'http://localhost:5179/';
let fails = 0;
const check = (ok, m) => { if (!ok) fails++; console.log((ok ? 'ok   ' : 'FAIL ') + m); };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.addInitScript(() => { localStorage.setItem('snipefight:tutorial', 'done'); localStorage.setItem('snipefight:name', 'Tester'); });
  await page.goto(URL + '?touch'); await page.waitForTimeout(4000);
  await page.tap('[data-id=practice]'); await page.waitForTimeout(4000);
  const cdp = await ctx.newCDPSession(page);
  const pts = new Map();
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...pts.entries()].map(([id, p]) => ({ x: p.x, y: p.y, id })) });
  const down = async (id, x, y) => { pts.set(id, { x, y }); await send('touchStart'); };
  const move = async (id, x, y) => { pts.set(id, { x, y }); await send('touchMove'); };
  const up = async (id) => { pts.delete(id); await send(pts.size ? 'touchMove' : 'touchEnd'); };
  const scr = () => page.evaluate(() => { const s = window.__snipe, p = s.state.players[0]; const c = s.renderer.worldToScreen(p.x, 0, p.z); return { x: c.x, y: c.y, wx: p.x, wz: p.z, sprint: p.stance === 'sprint' }; });
  const home = () => page.evaluate(() => { const p = window.__snipe.state.players[0]; p.x = -7; p.z = -2; p.vx = p.vz = 0; });
  // Clear the middle of the map so nothing blocks the walk.
  const cx = 160, cy = 250;
  let worst = 0, sum = 0;
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    await home(); await page.waitForTimeout(100);
    await down(1, cx, cy);
    const r = 50; // ~0.8 push: walk, no sprint
    for (let k = 1; k <= 5; k++) { await move(1, cx + Math.cos(ang) * r * k / 5, cy - Math.sin(ang) * r * k / 5); await page.waitForTimeout(16); }
    await page.waitForTimeout(150);
    const a = await scr(); await page.waitForTimeout(350); const z = await scr();
    await up(1); await page.waitForTimeout(150);
    const got = Math.atan2(-(z.y - a.y), z.x - a.x);
    let err = Math.abs(((got - ang) * 180 / Math.PI + 540) % 360 - 180);
    if (Math.hypot(z.x - a.x, z.y - a.y) < 3) err = 999;
    worst = Math.max(worst, err); sum += err;
    console.log(`thumb ${(ang * 180 / Math.PI).toFixed(0).padStart(3)} deg -> on screen ${(got * 180 / Math.PI).toFixed(1)} deg (off ${err.toFixed(1)})`);
  }
  check(worst < 3, `player goes where the thumb points on screen: worst ${worst.toFixed(1)} deg off, mean ${(sum / 16).toFixed(1)}`);
  // Planted ring, edge = sprint, lift = stop.
  await home();
  const ring = () => page.evaluate(() => { const r = document.querySelector('.tstick.move').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await down(1, cx, cy); await page.waitForTimeout(30); const r0 = await ring();
  for (let k = 1; k <= 12; k++) { await move(1, cx + k * 15, cy); await page.waitForTimeout(16); }
  await page.waitForTimeout(300);
  const r1 = await ring(); const sp = await scr();
  check(Math.hypot(r1[0] - r0[0], r1[1] - r0[1]) < 1, `ring stays planted (moved ${Math.hypot(r1[0] - r0[0], r1[1] - r0[1]).toFixed(0)} px)`);
  check(sp.sprint, 'thumb past the edge sprints');
  // Second finger taps (ROLL, SHOOT) while steering: direction holds.
  const btn = (sel) => page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
  for (const sel of ['.tbtn.roll', '.tbtn.fire']) {
    const p = await btn(sel); await home(); await page.waitForTimeout(300);
    await down(2, p.x, p.y); await page.waitForTimeout(60); await up(2);
    await page.waitForTimeout(700);
    const a = await scr(); await page.waitForTimeout(250); const z = await scr();
    const got = Math.atan2(-(z.y - a.y), z.x - a.x) * 180 / Math.PI;
    check(Math.abs(got) < 5 && Math.hypot(z.x - a.x, z.y - a.y) > 3, `after a ${sel} tap the thumb still steers right (${got.toFixed(1)} deg)`);
  }
  await up(1); await page.waitForTimeout(200);
  const s1 = await scr(); await page.waitForTimeout(300); const s2 = await scr();
  check(Math.hypot(s2.wx - s1.wx, s2.wz - s1.wz) < 0.05, 'lifting the thumb stops the player');
  // A swipe in from the left edge (iOS back swipe / grip) never starts the stick.
  await home(); await down(3, 4, 200); for (let k = 1; k <= 6; k++) { await move(3, 4 + k * 20, 200); await page.waitForTimeout(16); }
  const e1 = await scr(); await page.waitForTimeout(300); const e2 = await scr();
  check(Math.hypot(e2.wx - e1.wx, e2.wz - e1.wz) < 0.05, 'a swipe from the very left edge does not move you');
  await up(3);
  // A thumb near the bottom (but not on the edge) still works.
  await home(); await down(4, 120, 340); for (let k = 1; k <= 5; k++) { await move(4, 120 + k * 12, 340); await page.waitForTimeout(16); }
  await page.waitForTimeout(150); const n1 = await scr(); await page.waitForTimeout(250); const n2 = await scr();
  check(Math.hypot(n2.wx - n1.wx, n2.wz - n1.wz) > 0.3, 'a thumb low on the screen (50 px up) still moves you');
  await up(4);
  console.log(fails ? `${fails} FAILED` : 'all ok');
  await b.close(); process.exit(fails ? 1 : 0);
})();
