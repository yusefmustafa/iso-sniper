// The move stick must survive ROLL taps, on a phone (real CDP multi-touch).
// Run `npm run dev -- --port 5179` first, then: node tools/touch-roll-move-stress.cjs
// yusef 2026-12-08 (iPhone): "sometimes after rolling, the left touch pad disappears, preventing me from moving".
// His recording shows the pad vanish ~0.5 s after a ROLL tap while his left thumb was still dragging, with no
// other button pressed, and it stayed gone. Part 1 taps ROLL many ways while the left thumb keeps dragging and
// checks the pad never drops. Part 2 makes the game let go of the move stick while the thumb is still down
// (what a lost/odd browser event does: window blur, a stray "all fingers up", an extra pointercancel-free
// release) and checks the pad comes back as soon as that same thumb moves again, with no lift needed.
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
  await page.goto(URL + '?touch');
  await page.waitForTimeout(1500);
  await page.tap('[data-id=practice]');
  await page.waitForTimeout(2500);
  const cdp = await ctx.newCDPSession(page);
  const pts = new Map();
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...pts.entries()].map(([id, p]) => ({ x: p.x, y: p.y, id })) });
  const down = async (id, x, y) => { pts.set(id, { x, y }); await send('touchStart'); };
  const move = async (id, x, y) => { pts.set(id, { x, y }); await send('touchMove'); };
  const up = async (id) => { pts.delete(id); await send(pts.size ? 'touchMove' : 'touchEnd'); };
  const roll = await page.evaluate(() => { const r = document.querySelector('.tbtn.roll').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  const padOn = () => page.evaluate(() => document.querySelector('.tstick.move').classList.contains('on'));
  const pos = () => page.evaluate(() => { const p = window.__snipe.state.players[0]; return { x: p.x, z: p.z, rolls: p.rollTicks ?? 0 }; });
  const home = () => page.evaluate(() => { const p = window.__snipe.state.players[0]; p.x = -4; p.z = 0; p.vx = p.vz = 0; });
  // The left thumb circles around its spot so it is always moving (like a real thumb steering).
  let ang = 0;
  const steer = async (cx, cy) => { ang += 0.35; await move(1, cx + Math.cos(ang) * 50, cy + Math.sin(ang) * 40); };
  const moving = async (cx, cy, ms) => { const t = Date.now(); while (Date.now() - t < ms) { await steer(cx, cy); await page.waitForTimeout(16); } };

  console.log('--- part 1: ROLL taps while the move thumb keeps dragging ---');
  let drops = 0, stuck = 0;
  const holds = [20, 60, 120, 250, 450];
  for (let i = 0; i < 40; i++) {
    await home();
    const cx = 150 + (i % 4) * 20, cy = 250 - (i % 3) * 25;
    await down(1, cx, cy);
    await moving(cx, cy, 150);
    // ROLL lands, maybe slides a little on the button, lifts; the move thumb never stops.
    const rx = roll.x + ((i * 7) % 21) - 10, ry = roll.y + ((i * 5) % 17) - 8;
    await down(2, rx, ry);
    const hold = holds[i % holds.length], t = Date.now();
    while (Date.now() - t < hold) { await steer(cx, cy); if (i % 2) await move(2, rx + 6, ry - 4); await page.waitForTimeout(16); }
    // Every few: the two thumbs lift in the same frame order flipped (roll lifts with the move thumb mid-drag).
    await up(2);
    let lost = false;
    const t2 = Date.now();
    while (Date.now() - t2 < 900) { await steer(cx, cy); if (!(await padOn())) lost = true; await page.waitForTimeout(16); }
    const a = await pos(); await moving(cx, cy, 300); const z = await pos();
    if (lost) drops++;
    if (Math.hypot(z.x - a.x, z.z - a.z) < 0.3) stuck++;
    await up(1);
    await page.waitForTimeout(120);
  }
  check(drops === 0, `pad stayed up through 40 ROLL taps while steering (dropped ${drops})`);
  check(stuck === 0, `player kept moving after every roll (stuck ${stuck})`);

  console.log('--- part 2: the game lets go of the move stick while the thumb is still down ---');
  const losses = {
    'window blur': () => page.evaluate(() => window.dispatchEvent(new Event('blur'))),
    'stray all-fingers-up': () => page.evaluate(() => { window.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [] })); return new Promise((r) => setTimeout(r, 150)); }),
    'page hidden then shown': () => page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; }),
  };
  for (const [name, lose] of Object.entries(losses)) {
    await home();
    const cx = 170, cy = 240;
    await down(1, cx, cy);
    await moving(cx, cy, 200);
    await lose();
    const gone = !(await padOn());
    await moving(cx, cy, 120);
    const back = await padOn();
    const a = await pos(); await moving(cx, cy, 300); const z = await pos();
    check(back && Math.hypot(z.x - a.x, z.z - a.z) > 0.3, `${name}: pad ${gone ? 'dropped, then' : 'never dropped,'} ${back ? 'back on the next drag' : 'STILL GONE'}, moved ${Math.hypot(z.x - a.x, z.z - a.z).toFixed(2)} m`);
    await up(1);
    await page.waitForTimeout(150);
  }

  console.log('--- part 3: a lifted thumb does not bring the pad back ---');
  await home();
  await down(1, 170, 240); await moving(170, 240, 150); await up(1);
  await page.waitForTimeout(200);
  check(!(await padOn()), 'pad gone after a real lift');
  // ROLL alone: the right thumb never drives the move stick.
  await down(2, roll.x, roll.y); await move(2, roll.x - 30, roll.y - 10); await page.waitForTimeout(100); await up(2);
  check(!(await padOn()), 'ROLL drag does not show the move pad');

  await b.close();
  console.log(fails ? `${fails} FAILED` : 'all passed');
  process.exit(fails ? 1 : 0);
})();
