// "Spazzy" check (2026-12-12, yusef's Chrome video): a thumb playing around on the right stick in a 1v1 at 10 m.
// Hip: random stick wiggles (mostly toward the enemy, some quick swipes elsewhere) for 6 s: share of time the aim
// is on the enemy (within hit width) and how often the lock changes.
// Aim (LT): thumb holds the stick toward the enemy with a 4 deg wobble for 3 s: average laser wobble, and the
// share of time the laser would hit.
// Compares what yusef played (F2 Pad hip lock: On point, Pad Aim style: Direct) with the new defaults.
// Run the dev server first (npx vite --port 5179), then: node tools/pad-wiggle.cjs
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling'] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
    const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons };
    window.__pad = pad; navigator.getGamepads = () => [pad, null, null, null];
    try { localStorage.setItem('snipefight:tutorialSeen', '1'); } catch {}
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto((process.env.URL || 'http://localhost:5179/') + '?attract=off');
  await p.waitForFunction(() => window.__snipe?.renderer, null, { timeout: 60000 });
  await p.evaluate(() => { const g = window.__snipe.renderer.renderer; g.render = (sc, cam) => { sc.updateMatrixWorld(); cam.updateMatrixWorld(); }; });
  await p.evaluate((m) => window.__snipe.practiceMap(m), process.env.MAP || 'yard');
  await p.waitForTimeout(3000);
  for (const [label, cfg] of [['what you played (On point + Direct)', { padLock: 'point', padAimStyle: 'direct' }], ['new defaults (Always + Speed 150)', { padLock: 'always', padAimStyle: 'speed' }]]) {
    const r = await p.evaluate(async (cfg) => {
      const S = window.__snipe, pad = window.__pad, sleep = (ms) => new Promise((res) => setTimeout(res, ms));
      Object.assign(S.settings, cfg); S.setSens(1);
      let seed = 9; const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
      const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
      S.tw.clearTargets();
      const me = S.state.players[0]; me.x = -6; me.z = 4;
      S.tw.addDummy({ x: 4, z: 4 }, 'still');
      await sleep(300);
      const T = S.state.players[1];
      const screenAng = () => { const a = S.renderer.worldToScreen(me.x, 1, me.z), c = S.renderer.worldToScreen(T.x, 1, T.z); return Math.atan2(c.y - a.y, c.x - a.x); };
      const off = () => { const d = me.aim - Math.atan2(T.z - me.z, T.x - me.x); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180 / Math.PI; };
      const hitDeg = Math.atan(0.45 / 10) * 180 / Math.PI;
      const set = (ang, m) => { pad.axes = [0, 0, Math.cos(ang) * m, Math.sin(ang) * m]; };
      // lock on first
      set(screenAng(), 1); await sleep(150); pad.axes = [0, 0, 0, 0]; await sleep(150);
      let on = 0, n = 0, changes = 0, last = S.lock.target;
      for (let k = 0; k < 360; k++) {
        if (k % 6 === 0) {
          const swipe = rnd() < 0.15;
          if (rnd() < 0.2) pad.axes = [0, 0, 0, 0];
          else set(swipe ? rnd() * Math.PI * 2 : screenAng() + (rnd() - 0.5) * 1.4, 0.5 + rnd() * 0.5);
        }
        await sleep(16);
        n++; if (off() <= hitDeg) on++;
        if (S.lock.target !== last) { changes++; last = S.lock.target; }
      }
      pad.axes = [0, 0, 0, 0]; await sleep(200);
      // Aim
      pad.buttons[6] = { pressed: true, touched: true, value: 1 }; await sleep(200);
      let sum = 0, aon = 0, an = 0;
      for (let k = 0; k < 180; k++) {
        set(screenAng() + gauss() * 4 * Math.PI / 180, 0.9);
        await sleep(16);
        if (k > 30) { an++; sum += off(); if (off() <= hitDeg) aon++; }
      }
      pad.axes = [0, 0, 0, 0]; pad.buttons[6] = { pressed: false, touched: false, value: 0 }; await sleep(200);
      return { hipOn: Math.round(100 * on / n), changes, aimWobble: +(sum / an).toFixed(1), aimOn: Math.round(100 * aon / an), hitDeg: +hitDeg.toFixed(1) };
    }, cfg);
    console.log(`${label}: hip wiggle: aim on the enemy ${r.hipOn}% of the time, lock changed ${r.changes}x | Aim, thumb wobbling 4 deg: laser ${r.aimWobble} deg off on average, on target ${r.aimOn}% (hit within ${r.hitDeg} deg)`);
  }
  await b.close();
})();
