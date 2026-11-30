// Lock-on stress test (real multi-touch). Run `npm run dev -- --port 5179` first, then: node tools/touch-lock-stress.cjs
// Lock-on stress test, phone viewport, real multi-touch: walk with the left thumb while the right
// thumb holds the HIPFIRE stick, against a still and a strafing dummy. Checks the aim against the
// live game every step.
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
  const btn = await page.evaluate(() => { const r = document.querySelector('.tbtn.fire').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  const MOVE = { x: 150, y: 260 };
  // Fingers: 1 = left (move), 2 = right (HIPFIRE). Every event lists all fingers that are down.
  const fingers = {};
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: Object.entries(fingers).map(([id, p]) => ({ x: p.x, y: p.y, id: +id })) });
  const down = async (id, x, y) => { fingers[id] = { x, y }; await send('touchStart'); };
  const move = async (id, x, y) => { fingers[id] = { x, y }; await send('touchMove'); };
  const up = async (id) => { delete fingers[id]; await send('touchEnd'); };
  const read = () => page.evaluate(() => {
    const s = window.__snipe.state, me = s.players[0], d = s.players[1];
    const bear = window.__snipe.aimThrough(me.x, me.z, d.x, d.z); // the aim whose shot line runs through their center
    const err = Math.atan2(Math.sin(me.aim - bear), Math.cos(me.aim - bear));
    const reach = window.__snipe.cursor.reachS[0], dist = Math.hypot(d.x - me.x, d.z - me.z);
    return { err, miss: Math.abs(Math.sin(err)) * Math.hypot(d.x - me.x, d.z - me.z), reach, dist, x: me.x, z: me.z, shots: s.stats.shots[0], aim: me.aim, bear };
  });
  let fails = 0;
  const check = (ok, msg) => { if (!ok) fails++; console.log((ok ? 'ok   ' : 'FAIL ') + msg); };

  // Point the HIPFIRE stick roughly (20° off) toward the dummy: it should lock.
  const r0 = await read();
  // Screen direction toward the dummy: use the game's own projection.
  const dir = await page.evaluate(() => {
    const s = window.__snipe.state, me = s.players[0], d = s.players[1];
    const v = (x, z) => { const e = document.createElement('div'); return null; };
    return null;
  });
  await down(2, btn.x, btn.y);
  // sweep the thumb slowly until locked
  let lockedAt = null;
  for (let a = 0; a < 360; a += 5) {
    const r = a * Math.PI / 180;
    await move(2, btn.x + Math.cos(r) * 40, btn.y + Math.sin(r) * 40);
    await page.waitForTimeout(40);
    const q = await read();
    if (Math.abs(q.err) < 2 * Math.PI / 180) { lockedAt = a; break; }
  }
  check(lockedAt !== null, `sweeping the HIPFIRE stick locks onto the dummy (thumb at ${lockedAt}°)`);
  // Hold the right thumb still. Walk with the left thumb in 8 directions, 0.6 s each.
  await down(1, MOVE.x, MOVE.y);
  let worst = 0, worstReach = 0, n = 0;
  for (let k = 0; k < 16; k++) {
    const r = k * Math.PI / 4;
    await move(1, MOVE.x + Math.cos(r) * 50, MOVE.y + Math.sin(r) * 50);
    for (let s = 0; s < 6; s++) {
      await page.waitForTimeout(100);
      const q = await read();
      worst = Math.max(worst, q.miss); n++;
      if (process.env.SNAP && s === 5 && k % 2 === 0) await page.screenshot({ path: `shots/lk${String(k).padStart(2, '0')}.png` });
      worstReach = Math.max(worstReach, Math.abs(q.reach - q.dist));
    }
  }
  await up(1);
  check(worst < 0.25, `walking 16 directions with the aim thumb held still: the shot line stayed on the dummy (${n} samples, worst ${worst.toFixed(2)} m from their center; body radius 0.4 m)`);
  check(worstReach < 1.0, `crosshair stayed on the dummy's distance (worst ${worstReach.toFixed(2)} m off while walking)`);
  // Lift the aim thumb (no shot: drag back to center first), keep walking: still locked.
  await move(2, btn.x, btn.y); await page.waitForTimeout(30); await up(2);
  await down(1, MOVE.x, MOVE.y);
  worst = 0;
  for (let k = 0; k < 8; k++) { await move(1, MOVE.x + Math.cos(k) * 55, MOVE.y + Math.sin(k) * 55); await page.waitForTimeout(250); worst = Math.max(worst, Math.abs((await read()).err)); }
  await up(1);
  check(deg(worst) < 4, `after letting go of the aim stick, walking around: still on the dummy (worst ${deg(worst).toFixed(1)}°)`);
  // Taps anywhere on HIPFIRE shoot at the dummy.
  for (const [dx, dy] of [[0, 0], [25, 10], [-20, 25]]) {
    const a = await read();
    await down(2, btn.x + dx, btn.y + dy); await page.waitForTimeout(60); await up(2);
    await page.waitForTimeout(1400);
    const z = await read();
    check(z.shots === a.shots + 1 && deg(Math.abs(z.err)) < 4, `tap at (${dx},${dy}) shoots, still aimed at the dummy (${deg(z.err).toFixed(1)}°)`);
  }
  // Make the dummy strafe; walk; lock should follow.
  await page.evaluate(() => document.querySelector('[data-a=collapse]').click());
  await page.waitForTimeout(200);
  await page.evaluate(() => document.querySelector('button.mode').click()); // Stands still -> Strafes
  await page.waitForTimeout(200);
  await page.evaluate(() => document.querySelector('[data-a=collapse]').click());
  await page.waitForTimeout(300);
  await down(1, MOVE.x, MOVE.y);
  worst = 0; let moved = 0, last = null;
  for (let k = 0; k < 20; k++) {
    await move(1, MOVE.x + Math.cos(k * 0.7) * 55, MOVE.y + Math.sin(k * 0.7) * 55);
    await page.waitForTimeout(150);
    const q = await read(); worst = Math.max(worst, q.miss);
    if (Math.abs(q.err) > 0.1) console.log('   detail: off', deg(q.err).toFixed(1), 'dist', q.dist.toFixed(2), 'lock', await page.evaluate(() => window.__snipe.lock.target));
    const dpos = await page.evaluate(() => { const d = window.__snipe.state.players[1]; return { x: d.x, z: d.z }; });
    if (last) moved += Math.hypot(dpos.x - last.x, dpos.z - last.z); last = dpos;
  }
  await up(1);
  check(worst < 0.3, `strafing dummy (moved ${moved.toFixed(1)} m) while I walk: shot line worst ${worst.toFixed(2)} m from their center`);
  // Swing the aim stick slowly through a full circle twice: pointing away must let go, and
  // pointing back at the dummy must grab them again.
  await down(2, btn.x, btn.y);
  const states = [];
  for (let a = 0; a < 720; a += 6) {
    const r = a * Math.PI / 180;
    await move(2, btn.x + Math.cos(r) * 45, btn.y + Math.sin(r) * 45);
    await page.waitForTimeout(35);
    states.push(await page.evaluate(() => window.__snipe.lock.target));
  }
  await move(2, btn.x, btn.y); await page.waitForTimeout(30); await up(2);
  const free = states.filter((t) => t === null).length, on = states.length - free;
  let flips = 0, run = 1, shortest = Infinity;
  for (let k = 1; k < states.length; k++) { if (states[k] !== states[k - 1]) { flips++; shortest = Math.min(shortest, run); run = 1; } else run++; }
  console.log('   swing states:', states.map((t) => t === null ? '.' : t).join(''));
  check(free > 30 && on > 20 && flips <= 6 && shortest >= 3, `two full stick swings: locked for ${on * 6}° of thumb travel, free for ${free * 6}°, ${flips} changes, shortest stretch ${shortest * 6}° (no flicker)`);
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  await b.close();
})();
