// Touch aim stress test. Run `npm run dev -- --port 5179` first, then: node tools/touch-aim-stress.cjs
// Touch stress test on a phone viewport: taps anywhere on HIPFIRE, slow sweeps past the dummy, push in/out,
// quick flicks. Logs the aim and the crosshair's world point every step and flags stalls and jumps.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.addInitScript(() => localStorage.setItem('snipefight:settings:v4', JSON.stringify({ aimStyle: 'crosshair' })));
  await page.goto('http://localhost:5179/?touch');
  await page.waitForTimeout(1200); await page.tap('[data-id=practice]'); await page.waitForTimeout(2200);
  const cdp = await ctx.newCDPSession(page);
  const t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const btn = await page.evaluate(() => { const r = document.querySelector('.tbtn.fire').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  const read = () => page.evaluate(() => {
    const s = window.__snipe.state, p = s.players[0], d = window.__snipe.cursor.reachS[0];
    return { aim: p.aim * 180 / Math.PI, cx: p.x + Math.cos(p.aim) * d, cz: p.z + Math.sin(p.aim) * d, d, shots: s.stats.shots[0] };
  });
  let fails = 0;
  const check = (ok, msg) => { if (!ok) fails++; console.log((ok ? 'ok   ' : 'FAIL ') + msg); };

  // 1) Taps anywhere on the button: no aim change.
  for (const [dx, dy] of [[0, 0], [22, 0], [0, 25], [-25, -10], [15, 20], [-30, 25]]) {
    const a = await read();
    await t('touchStart', btn.x + dx, btn.y + dy); await page.waitForTimeout(70); await t('touchEnd');
    await page.waitForTimeout(1400); // let the bolt cycle
    const z = await read();
    check(Math.abs(z.aim - a.aim) < 0.01 && z.shots === a.shots + 1, `tap at (${dx},${dy}) on HIPFIRE: aim ${a.aim.toFixed(1)} -> ${z.aim.toFixed(1)}, shot fired: ${z.shots - a.shots}`);
  }

  // 2) Slow sweeps at three pushes, held. Every thumb step must move the crosshair (no stall), and by a
  //    similar amount each step (no snap). Measured in world meters.
  for (const R of [30, 45, 64]) {
    await t('touchStart', btn.x, btn.y);
    let prev = null, steps = [];
    for (let deg = -180; deg <= 180; deg += 4) {
      const r = deg * Math.PI / 180;
      await t('touchMove', btn.x + Math.cos(r) * R, btn.y + Math.sin(r) * R);
      await page.waitForTimeout(45);
      const q = await read();
      if (prev) steps.push(Math.hypot(q.cx - prev.cx, q.cz - prev.cz));
      prev = q;
    }
    await t('touchMove', btn.x, btn.y); await page.waitForTimeout(30); await t('touchEnd'); // cancel, no shot
    const s = steps.slice(2);
    const min = Math.min(...s), max = Math.max(...s), mean = s.reduce((a, b) => a + b) / s.length;
    check(min > 0.02 && max < mean * 3.5, `sweep at ${R}px push (crosshair ~${prev.d.toFixed(1)} m): step min ${min.toFixed(2)} m, mean ${mean.toFixed(2)}, max ${max.toFixed(2)}`);
  }

  // 3) Push in and out along one direction: distance follows the thumb, monotonic.
  await t('touchStart', btn.x, btn.y);
  let last = -1, mono = true, ds = [];
  for (let R = 20; R <= 64; R += 4) { await t('touchMove', btn.x - R, btn.y - R * 0.3); await page.waitForTimeout(140); const q = await read(); ds.push(q.d.toFixed(1)); if (q.d < last - 0.01) mono = false; last = q.d; }
  check(mono, `push out: distance ${ds.join(' ')}`);
  // 4) Lift after a far push: the crosshair stays where it was.
  const before = await read();
  await t('touchEnd'); await page.waitForTimeout(300);
  const after = await read();
  check(Math.abs(after.d - before.d) < 0.15 && Math.abs(after.aim - before.aim) < 0.01, `lift: distance ${before.d.toFixed(2)} -> ${after.d.toFixed(2)}, aim ${before.aim.toFixed(1)} -> ${after.aim.toFixed(1)}`);

  // 5) Quick flicks: drag and lift within 80 ms in 8 directions. The shot goes the flicked way.
  for (let k = 0; k < 8; k++) {
    await page.waitForTimeout(1300);
    const r = k * Math.PI / 4;
    await t('touchStart', btn.x, btn.y);
    await t('touchMove', btn.x + Math.cos(r) * 25, btn.y + Math.sin(r) * 25);
    await t('touchMove', btn.x + Math.cos(r) * 50, btn.y + Math.sin(r) * 50);
    await page.waitForTimeout(50);
    const a = (await read()).aim;
    await t('touchEnd'); await page.waitForTimeout(80);
    const z = await read();
    check(Math.abs(z.aim - a) < 0.01, `flick ${k * 45}°: aim held at ${z.aim.toFixed(1)}, shots ${z.shots}`);
  }
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  await b.close();
})();
