// Flick-to-swap check (2026-12-13, yusef: flicking toward a different player doesn't swap the lock).
// Highrise practice, two dummies, lock on one, then flick the right stick at the other: full push for FLICK ms,
// then let go (a real flick). Counts swaps; also a slow partial push held 0.4 s. Then left stick at the edge:
// does it sprint?   Run the dev server first (npx vite --port 5179), then: node tools/pad-swap.cjs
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
  await p.evaluate(() => window.__snipe.practiceMap('highrise'));
  await p.waitForTimeout(3000);
  const r = await p.evaluate(async () => {
    const S = window.__snipe, pad = window.__pad, sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    S.tw.clearTargets();
    const me = S.state.players[0]; me.x = -4; me.z = 2;
    S.tw.addDummy({ x: 6, z: 2 }, 'still'); S.tw.addDummy({ x: -4, z: -8 }, 'still'); S.tw.addDummy({ x: -11, z: 9 }, 'still');
    await sleep(300);
    const pin = () => { me.x = -4; me.z = 2; };
    const ang = (i) => { const T = S.state.players[i]; const a = S.renderer.worldToScreen(me.x, 1, me.z), c = S.renderer.worldToScreen(T.x, 1, T.z); return Math.atan2(c.y - a.y, c.x - a.x); };
    const push = async (a, m, ms) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { pad.axes = [0, 0, Math.cos(a) * m, Math.sin(a) * m]; pin(); await sleep(16); } pad.axes = [0, 0, 0, 0]; await sleep(250); };
    const out = {};
    for (const [label, m, ms] of [['flick 80 ms', 1, 80], ['flick 120 ms', 1, 120], ['half push held 400 ms', 0.6, 400]]) {
      let ok = 0, n = 0;
      for (const [from, to] of [[1, 2], [2, 3], [3, 1], [2, 1], [1, 3], [3, 2]]) {
        await push(ang(from), 1, 300);
        if (S.lock.target !== from) continue;
        await push(ang(to), m, ms); n++;
        if (S.lock.target === to) ok++;
      }
      out[label] = `${ok}/${n}`;
    }
    // Sprint: left stick to the edge for 0.6 s, then 70%.
    const sp = async (m) => { pad.axes = [m, 0, 0, 0]; let s = 0; for (let k = 0; k < 30; k++) { await sleep(16); if (S.state.players[0].stance === 'sprint') s++; } pad.axes = [0, 0, 0, 0]; await sleep(200); return `${Math.round(100 * s / 30)}% of ticks`; };
    out['left stick full: sprinting'] = await sp(1);
    out['left stick 70%: sprinting'] = await sp(0.7);
    return out;
  });
  for (const [k, v] of Object.entries(r)) console.log(k.padEnd(28), v);
  await b.close();
})();
