// Always-on hip lock stress test (touch, phone viewport, real multi-touch via CDP).
// Run `npm run dev -- --port 5179` first, then: node tools/touch-hiplock-stress.cjs
// Practice Range: the dummy plus the pop-up targets. Hip fire must always be locked onto one of
// them, the HIPFIRE stick only moves the lock, and a plain tap shoots the locked one.
const { chromium } = require('playwright');
const deg = (r) => r * 180 / Math.PI;
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('snipefight:settings:v4', JSON.stringify({ aimStyle: 'crosshair' })));
  await page.goto('http://localhost:5179/?touch');
  await page.waitForTimeout(1200); await page.tap('[data-id=practice]'); await page.waitForTimeout(2500);
  const cdp = await ctx.newCDPSession(page);
  const btn = await page.evaluate(() => { const r = document.querySelector('.tbtn.fire').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  const MOVE = { x: 150, y: 260 };
  const fingers = {};
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: Object.entries(fingers).map(([id, p]) => ({ x: p.x, y: p.y, id: +id })) });
  const down = async (id, x, y) => { fingers[id] = { x, y }; await send('touchStart'); };
  const move = async (id, x, y) => { fingers[id] = { x, y }; await send('touchMove'); };
  const up = async (id) => { delete fingers[id]; await send('touchEnd'); };
  // Where the aim points vs the locked thing (a player, or a Practice target via lock.pos).
  const read = () => page.evaluate(() => {
    const g = window.__snipe, s = g.state, me = s.players[0], t = g.lock.target;
    const at = t === null ? null : t < s.players.length ? s.players[t] : g.lock.pos;
    const err = at ? (() => { const bb = g.aimThrough(me.x, me.z, at.x, at.z); return Math.atan2(Math.sin(me.aim - bb), Math.cos(me.aim - bb)); })() : null;
    return { t, err, shots: s.stats.shots[0], players: s.players.length };
  });
  let fails = 0;
  const check = (ok, msg) => { if (!ok) fails++; console.log((ok ? 'ok   ' : 'FAIL ') + msg); };

  let q = await read();
  check(q.t === 1 && Math.abs(q.err) < 0.03, `no touch at all: locked onto the dummy (target ${q.t}, ${q.err === null ? '-' : deg(q.err).toFixed(1)}°)`);

  // Walk around without the aim thumb: stays on the dummy.
  await down(1, MOVE.x, MOVE.y);
  let worst = 0, lost = 0;
  for (let k = 0; k < 16; k++) { await move(1, MOVE.x + Math.cos(k * 0.8) * 55, MOVE.y + Math.sin(k * 0.8) * 55); await page.waitForTimeout(120); q = await read(); if (q.t !== 1) lost++; else worst = Math.max(worst, Math.abs(q.err)); }
  await up(1);
  check(lost === 0 && deg(worst) < 4, `walking 16 steps: always on the dummy (${lost} off, worst ${deg(worst).toFixed(1)}°)`);

  // Two full slow swings of the HIPFIRE stick: never free, the lock visits targets and comes back.
  await down(2, btn.x, btn.y);
  const states = [];
  for (let a = 0; a < 720; a += 6) {
    const r = a * Math.PI / 180;
    await move(2, btn.x + Math.cos(r) * 45, btn.y + Math.sin(r) * 45);
    await page.waitForTimeout(35);
    states.push((await read()).t);
  }
  const free = states.filter((t) => t === null).length;
  const seen = new Set(states);
  console.log('   swing states:', states.map((t) => t === null ? '.' : t.toString(36)).join(''));
  check(free === 0, `two full stick swings: never free aim (${free} free samples)`);
  check(seen.has(1) && seen.size >= 3, `the swing moved the lock between ${seen.size} targets (dummy plus pop-ups)`);
  let flips = 0, run = 1, shortest = Infinity;
  for (let k = 1; k < states.length; k++) { if (states[k] !== states[k - 1]) { flips++; shortest = Math.min(shortest, run); run = 1; } else run++; }
  check(shortest >= 2, `no flicker: ${flips} changes over 720°, shortest stretch ${shortest * 6}°`);

  // Small nudge: from the dummy, find the shortest thumb push that moves the lock off it.
  await move(2, btn.x, btn.y); await page.waitForTimeout(30); await up(2); await page.waitForTimeout(100);
  // Point back at the dummy by lifting, then a tap: shoots it.
  q = await read();
  const before = q.shots;
  const start = await page.evaluate(() => window.__snipe.lock.target);
  await down(2, btn.x, btn.y); await page.waitForTimeout(60); await up(2); await page.waitForTimeout(1400);
  q = await read();
  check(q.shots === before + 1 && q.t === start && Math.abs(q.err) < 0.07, `a plain tap shoots the locked target (${start}), aim ${deg(q.err).toFixed(1)}° off`);

  // How far must the thumb go to switch? Push straight up in small steps (the pop-ups are up-screen).
  await page.evaluate(() => { window.__snipe.lock.clear(); });
  await page.waitForTimeout(100);
  q = await read();
  await down(2, btn.x, btn.y);
  let switchedAt = null;
  for (let px = 0; px <= 60 && switchedAt === null; px += 3) {
    for (const a of [-120, -90, -60]) {
      const r = a * Math.PI / 180;
      await move(2, btn.x + Math.cos(r) * px, btn.y + Math.sin(r) * px); await page.waitForTimeout(40);
      const z = await read();
      if (z.t !== null && z.t !== 1) { switchedAt = px; break; }
    }
  }
  await move(2, btn.x, btn.y); await page.waitForTimeout(30); await up(2);
  check(switchedAt !== null && switchedAt <= 30, `nudging the stick up moves the lock off the dummy at a ${switchedAt}px push (stick radius 64px)`);
  q = await read();
  check(q.t !== null && q.t !== 1, `after letting go, the lock stays on the nudged target (${q.t})`);
  await page.screenshot({ path: 'shots/hiplock-nudged.png' });
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  await b.close();
})();
