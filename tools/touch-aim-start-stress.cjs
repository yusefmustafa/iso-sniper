// Touch Aim start. Run `npm run dev -- --port 5179` first, then: node tools/touch-aim-start-stress.cjs
// Lock onto the dummy with HIPFIRE, then press AIM: the laser must start inside the hip spread but off
// the dummy (not dead on), a plain AIM tap must not be a free perfect shot, and a small drag lines it up.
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
  // Taps on AIM: each shot goes out somewhere in the hip spread, never dead on.
  const errs = [];
  for (let i = 0; i < (process.env.SKIP_TAPS ? 0 : 12); i++) {
    await page.waitForTimeout(1800); // bolt done, the hip lock back on the dummy
    const n0 = await page.evaluate(() => window.__snipe.fireAims.length);
    await down(3, aimb.x, aimb.y); await page.waitForTimeout(20); await up(3);
    await page.waitForTimeout(80);
    const e = await page.evaluate((n) => { const s = window.__snipe.state, me = s.players[0], d = s.players[1]; const a = window.__snipe.fireAims.slice(n); const t = window.__snipe.aimThrough(me.x, me.z, d.x, d.z); return a.map((x) => Math.atan2(Math.sin(x - t), Math.cos(x - t))); }, n0);
    if (e.length !== 1) check(false, `AIM tap ${i} sent one shot (${e.length})`);
    if (e.length) errs.push(deg(e[0]));
  }
  console.log('AIM tap errors (deg):', errs.map((e) => e.toFixed(1)).join(' '));
  if (errs.length) check(errs.every((e) => Math.abs(e) >= 2.5 && Math.abs(e) <= 6.2), 'every AIM tap starts 2.7..6 deg off the dummy (inside the 12 deg hip spread)');
  if (errs.length) check(errs.some((e) => e > 0) && errs.some((e) => e < 0), 'both sides of the dummy');
  // Hold AIM still: the laser sits off the dummy. Then a small drag lines it up.
  await page.waitForTimeout(800);
  const pre = await read();
  check(Math.abs(deg(pre.err)) < 1, `hip lock back on the dummy before the hold (${deg(pre.err).toFixed(1)}°)`);
  await down(3, aimb.x, aimb.y); await page.waitForTimeout(200);
  const held = await read();
  check(held.ads && Math.abs(deg(held.err)) >= 2.5, `holding AIM: laser starts ${deg(held.err).toFixed(1)}° off the dummy`);
  // AIM moves the laser like a cursor: small drags in ANY direction make small, smooth changes
  // (yusef's recording: a small nudge snapped the laser far away).
  let worst = 0, prev = held.err;
  for (let i = 1; i <= 48; i++) { const t = i / 48 * Math.PI * 2, rr = 16 * Math.sin(t / 2); const dx = Math.round(Math.cos(t * 1.5) * rr), dy = Math.round(Math.sin(t * 1.5) * rr); // a wandering thumb, back to the middle
    await move(3, aimb.x + dx, aimb.y + dy); await page.waitForTimeout(60);
    const q = await read();
    worst = Math.max(worst, Math.abs(deg(q.err - prev)));
    if (process.env.VERBOSE) console.log(`  drag ${dx},${dy}: ${deg(q.err).toFixed(2)}°`);
    prev = q.err;
  }
  check(worst < 1.5, `small AIM drags (<=16 px, every direction, 1-3 px steps) move the laser smoothly (biggest step ${worst.toFixed(2)}°)`);
  check(Math.abs(deg(prev - held.err)) < 0.5, `thumb back where it landed: laser back where it started (${deg(prev).toFixed(1)}° vs ${deg(held.err).toFixed(1)}°)`);
  // Line it up: sweep the thumb a few px across, the laser passes over the dummy.
  let best = 99;
  for (let px = -28; px <= 28; px += 2) {
    for (const py of [0]) { await move(3, aimb.x + px, aimb.y + py); await page.waitForTimeout(25); const e = deg((await read()).err); if (process.env.VERBOSE) console.log(`  sweep ${px},${py}: ${e.toFixed(2)}`); best = Math.min(best, Math.abs(e)); }
    for (const py of [-px]) { await move(3, aimb.x + px, aimb.y + py); await page.waitForTimeout(25); const e = deg((await read()).err); if (process.env.VERBOSE) console.log(`  sweep ${px},${py}: ${e.toFixed(2)}`); best = Math.min(best, Math.abs(e)); }
  }
  check(best < 0.8, `a small sweep lines the laser up on the dummy (best ${best.toFixed(2)}°)`);
  // Held at the edge the aim point keeps sliding, so you can still swing far.
  await move(3, aimb.x, aimb.y + 64); await page.waitForTimeout(1500);
  const far = await read();
  check(Math.abs(deg(far.err)) > 20, `AIM held at the edge keeps turning (${deg(far.err).toFixed(0)}° off after 1.5 s)`);
  const s0 = far.shots; await up(3); await page.waitForTimeout(100);
  check((await read()).shots === s0 + 1, 'lifting AIM fires (even near the middle, no cancel)');
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  await b.close();
})();
