// Pictures of the power-up pads on each map (2026-12-05): an offline Blitz game, a power-up waiting
// on one pad and the countdown ring running on the other. Run the dev server first (npm run dev), then:
// node tools/pad-shots.cjs [out dir] [map ...]
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [out = '/tmp/padshots', ...want] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })).newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(process.env.URL || 'http://localhost:5173/');
  await p.waitForTimeout(3000);
  const ids = want.length ? want : await p.evaluate(() => window.__snipe.mapIds());
  for (const id of ids) {
    await p.evaluate((m) => window.__snipe.blitzStill(m), id);
    await p.waitForTimeout(4000);
    const pads = await p.evaluate(() => {
      const s = window.__snipe.state;
      if (!s.arena.powerPads && !s.arena.powerRaft) return null;
      s.pickupClock = 2; s.padNext = -1; s.pickups = []; // the first one lands now...
      return true;
    });
    if (!pads) { console.log(id, 'no pads'); continue; }
    await p.waitForTimeout(300);
    await p.evaluate(() => { const s = window.__snipe.state; s.pickupClock = 75; }); // ...and the second pad's 3 s ring starts
    await p.waitForTimeout(1500);
    await p.screenshot({ path: `${out}/${id}.png` });
    console.log(id, JSON.stringify(await p.evaluate(() => window.__snipe.state.pickups.map((k) => [k.kind, k.x, k.z]))), await p.evaluate(() => window.__snipe.state.padNext));
  }
  await b.close();
})();
