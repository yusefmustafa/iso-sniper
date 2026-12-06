// Aim + shoot right after a sprint, on a phone (real CDP touches) and an emulated controller.
// Run `npm run dev -- --port 5179` first, then: node tools/touch-sprint-aim-stress.cjs
// Design review 2026-12-05 item 3: a click with Aim held inside the gun raise after a sprint fired an unaimed
// hip shot. Now it waits for the laser. On a phone the AIM lift is the shot, so a lift before the laser is
// ready keeps Aim held until it is. Checks: one shot per tap (nothing eaten, nothing doubled), aimed, how
// many ticks it waits, where it goes (the locked dummy), and that SHOOT taps stay instant hip shots.
const { chromium } = require('playwright');
const URL = process.env.SNIPE_URL || 'http://localhost:5179/';
const deg = (r) => (r * 180) / Math.PI;
let fails = 0;
const check = (ok, m) => { if (!ok) fails++; console.log((ok ? 'ok   ' : 'FAIL ') + m); };

async function phone(b) {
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
  const c = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
  const aimb = await c('.tbtn.ads'), fire = await c('.tbtn.fire');
  const tick = () => page.evaluate(() => window.__snipe.state.tick);
  const me = () => page.evaluate(() => { const s = window.__snipe.state, p = s.players[0]; return { stance: p.stance, raise: p.gunRaiseTicks, ads: p.ads, tick: s.tick, x: p.x, z: p.z }; });
  const shotsSince = (n) => page.evaluate((n) => {
    const s = window.__snipe, st = s.state, m = st.players[0], d = st.players.find((q, i) => i > 0 && q.hp > 0) ?? st.players[1];
    return s.shots.slice(n).map((x) => { const t = s.aimThrough(m.x, m.z, d.x, d.z); return { tick: x.tick, aimed: x.aimed, err: Math.atan2(Math.sin(x.aim - t), Math.cos(x.aim - t)) }; });
  }, n);
  const nShots = () => page.evaluate(() => window.__snipe.shots.length);
  // Put the player back near their start and face the dummy (a hip lock).
  const reset = () => page.evaluate(() => { const st = window.__snipe.state, p = st.players[0]; p.x = -6; p.z = 3; p.vx = p.vz = 0; });
  // Sprint: drag the move stick far (left half of the screen), hold, then lift.
  async function sprint(ms) {
    const sx = 140, sy = 260;
    await down(1, sx, sy);
    for (let i = 1; i <= 6; i++) { await move(1, sx + i * 14, sy - i * 2); await page.waitForTimeout(16); }
    await page.waitForTimeout(ms);
    const s = await me();
    await up(1);
    return s.stance;
  }
  return { b, page, down, up, move, aimb, fire, tick, me, shotsSince, nShots, reset, sprint };
}

(async () => {
  const b = await chromium.launch();
  const P = await phone(b);
  const { page } = P;
  const ticks = (s) => Math.round(s * 60);
  // The page runs ~7 sim ticks a frame headless, so CDP round trips can't land inside the 0.2 s gun raise.
  // This part sends the same pointer events from inside the page, timed on the sim's own tick counter:
  // AIM goes down on the frame the sprint thumb lifts, and comes up `hold` ticks later.
  console.log('--- phone: sprint, let go + AIM down together, lift AIM early (laser not ready) ---');
  const seq = (hold) => page.evaluate(async (hold) => {
    const S = window.__snipe, st = () => S.state, me = () => S.state.players[0];
    const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
    const untilTick = async (t) => { while (st().tick < t) await frame(); };
    const zone = document.querySelector('.tzone.left'), aimEl = document.querySelector('.tbtn.ads');
    const ev = (el, type, id, x, y) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true, isPrimary: id === 11 }));
    const r = aimEl.getBoundingClientRect(), ax = r.x + r.width / 2, ay = r.y + r.height / 2;
    const p = me(); p.x = -6; p.z = 3; p.vx = p.vz = 0;
    await untilTick(st().tick + 70); // bolt back, lock on
    ev(zone, 'pointerdown', 11, 140, 260);
    for (let i = 1; i <= 6; i++) { ev(zone, 'pointermove', 11, 140 + i * 14, 258 - i * 2); }
    await untilTick(st().tick + 30);
    const sprinting = me().stance;
    const n0 = S.shots.length;
    ev(zone, 'pointerup', 11, 224, 246);
    ev(aimEl, 'pointerdown', 12, ax, ay);
    const t0 = st().tick; // the next tick polled has AIM down and no move
    await untilTick(t0 + 1);
    const raising = me().gunRaiseTicks;
    await untilTick(t0 + hold);
    const lifted = st().tick - t0, readyAtLift = me().ads && me().gunRaiseTicks === 0;
    ev(aimEl, 'pointerup', 12, ax, ay);
    await untilTick(st().tick + 50);
    const shots = S.shots.slice(n0).map((x) => ({ at: x.tick - t0, aimed: x.aimed, lockErr: x.lockErr === null ? null : (x.lockErr * 180) / Math.PI }));
    return { sprinting, raising, lifted, readyAtLift, shots, holdLeft: me().ads };
  }, hold);
  for (const hold of [1, 4, 8, 14, 20, 30]) {
    for (let k = 0; k < 2; k++) {
      const r = await seq(hold);
      const s = r.shots;
      console.log(`  AIM lifted ${r.lifted} ticks after the press (was ${r.sprinting}, gun raise left ${r.raising} ticks, laser ready at lift: ${r.readyAtLift}): shots ${s.length}, ${s.map((x) => `${x.aimed ? 'aimed' : 'HIP'} at +${x.at} ticks, ${x.lockErr === null ? '?' : x.lockErr.toFixed(2) + '°'} off the lock`).join('; ')}; Aim still up after: ${r.holdLeft}`);
      check(r.sprinting === 'sprint' && r.raising > 0, `lift ${hold}: really inside the post-sprint gun raise`);
      check(s.length === 1, `lift ${hold}: exactly one shot (nothing eaten or doubled)`);
      check(s.length === 1 && s[0].aimed, `lift ${hold}: aimed, not a wild hip shot`);
      check(s.length === 1 && s[0].at >= Math.min(r.lifted, ticks(0.4) - 1) && s[0].at <= Math.max(r.lifted + 1, ticks(0.2 + 0.2) + 2), `lift ${hold}: goes when the laser is ready (or at the lift if it already was), no later (+${s[0]?.at} ticks)`);
      check(!r.holdLeft, `lift ${hold}: Aim lets go after the shot`);
    }
  }
  console.log('--- phone: quick AIM taps standing (no sprint) ---');
  for (let k = 0; k < 4; k++) {
    await P.reset(); await page.waitForTimeout(1200);
    const n0 = await P.nShots();
    await P.down(3, P.aimb.x, P.aimb.y); const t0 = await P.tick();
    await page.waitForTimeout(20); await P.up(3);
    await page.waitForTimeout(700);
    const s = await P.shotsSince(n0);
    const le = await page.evaluate((n) => window.__snipe.shots.slice(n).map((x) => x.lockErr), n0);
    console.log(`  tap: shots ${s.length}, aimed ${s.map((x) => x.aimed)}, ~${s.length ? s[0].tick - t0 : '-'} ticks after the press (headless frames run ~7 ticks), ${le.map((x) => x === null ? '?' : deg(x).toFixed(2) + '°').join(' ')} off the lock`);
    check(s.length === 1 && s[0].aimed && s[0].tick - t0 <= ticks(0.2) + 3, 'quick AIM tap: one aimed shot within the 0.2 s settle');
  }
  console.log('--- phone: SHOOT tap right after a sprint (hip fire stays instant) ---');
  for (let k = 0; k < 3; k++) {
    await P.reset(); await page.waitForTimeout(1200);
    await P.sprint(500);
    const n0 = await P.nShots();
    await P.down(4, P.fire.x, P.fire.y); await page.waitForTimeout(20); await P.up(4); const tUp = await P.tick();
    await page.waitForTimeout(500);
    const s = await P.shotsSince(n0);
    console.log(`  SHOOT tap: shots ${s.length}, aimed ${s.map((x) => x.aimed)}, ${s.length ? s[0].tick - tUp : '-'} ticks after the lift`);
    check(s.length === 1 && !s[0].aimed && s[0].tick - tUp <= 2, 'SHOOT tap after sprint: one instant hip shot');
  }
  await P.page.context().close();

  console.log('--- controller (emulated): sprint (LB), let go, hold LT and pull RT at once ---');
  const ctx = await b.newContext({ viewport: { width: 960, height: 540 } });
  const page2 = await ctx.newPage();
  await page2.addInitScript(() => {
    localStorage.setItem('snipefight:tutorial', 'done'); localStorage.setItem('snipefight:name', 'Tester');
    const pad = { id: 'Emulated pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
    window.__pad = pad;
    navigator.getGamepads = () => [pad, null, null, null];
    window.__press = (i, v) => { pad.buttons[i] = { pressed: v > 0.5, touched: v > 0, value: v }; pad.timestamp++; };
  });
  await page2.goto(URL);
  await page2.waitForTimeout(1500);
  await page2.click('[data-id=practice]');
  await page2.waitForTimeout(2500);
  const g = (fn, a) => page2.evaluate(fn, a);
  for (const delay of [0, 80, 200]) {
    await g(() => { const p = window.__snipe.state.players[0]; p.x = -6; p.z = 3; p.vx = p.vz = 0; });
    await page2.waitForTimeout(1200);
    await g(() => { window.__pad.axes[0] = 1; window.__press(4, 1); }); // stick right + LB sprint
    await page2.waitForTimeout(600);
    const st = await g(() => window.__snipe.state.players[0].stance);
    const n0 = await g(() => window.__snipe.shots.length);
    await g(() => { window.__press(4, 0); window.__press(6, 1); }); // let go of sprint, LT Aim
    const t0 = await g(() => window.__snipe.state.tick);
    await page2.waitForTimeout(delay);
    await g(() => window.__press(7, 1)); await page2.waitForTimeout(60); await g(() => window.__press(7, 0));
    await page2.waitForTimeout(800);
    await g(() => { window.__press(6, 0); window.__pad.axes[0] = 0; });
    const s = await g((n) => window.__snipe.shots.slice(n), n0);
    console.log(`  RT ${delay} ms after LT (was ${st}): shots ${s.length}, aimed ${s.map((x) => x.aimed)}, ${s.length ? s[0].tick - t0 : '-'} ticks after LT`);
    check(st === 'sprint', 'controller was sprinting');
    check(s.length === 1 && s[0].aimed, `controller RT ${delay} ms after LT: one aimed shot`);
  }
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  await b.close();
})();
