// Design jam pictures of the power-up pad looks (render/padLooks.ts), 2026-12-05. Dev server first, then:
// node tools/pad-jam.cjs [out dir] [map ...]   (default maps: range west)
// For each look and map: the full frame, plus close-ups of a pad with a power-up on it, an empty pad, and a pad
// at 0.33 / 0.66 / 0.95 of its countdown.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const LOOKS = process.env.LOOKS ? process.env.LOOKS.split(',') : ['scope', 'hex', 'pips', 'chevrons', 'fill', 'count', 'mystery'];
(async () => {
  const [out = '/tmp/padjam', ...maps] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })).newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(process.env.URL || 'http://localhost:5173/');
  await p.waitForTimeout(3000);
  for (const map of maps.length ? maps : ['range', 'west']) {
    await p.evaluate((m) => window.__snipe.blitzStill(m), map);
    await p.waitForTimeout(3500);
    for (const look of LOOKS) {
      await p.evaluate((l) => window.__snipe.padJam(l), look);
      const crops = [];
      for (const t of [0.33, 0.66, 0.95]) {
        const at = await p.evaluate((t) => {
          const s = window.__snipe.state;
          const pads = s.arena.powerPads;
          s.pickups = [{ id: 900, kind: 'railshot', x: pads[0].x, z: pads[0].z, life: 0, pad: false, cooldown: 0 }];
          s.padNext = 1; s.padLast = 0;
          s.pickupClock = Math.round((1 - t) * 3 * 60) + 1;
          return { held: window.__snipe.toScreen(pads[0].x, pads[0].z), next: window.__snipe.toScreen(pads[1].x, pads[1].z) };
        }, t);
        await p.waitForTimeout(40);
        const f = `${out}/${map}-${look}-${Math.round(t * 100)}.png`;
        await p.screenshot({ path: f });
        crops.push({ f, at });
      }
      // An empty pad, waiting.
      const idleAt = await p.evaluate(() => { const s = window.__snipe.state; s.pickups = []; s.padNext = -1; s.pickupClock = 99999; const q = s.arena.powerPads[1]; return window.__snipe.toScreen(q.x, q.z); });
      await p.waitForTimeout(60);
      const idleF = `${out}/${map}-${look}-idle.png`;
      await p.screenshot({ path: idleF });
      // A strip: the held pad, the empty pad, then the countdown at three points.
      const tiles = [];
      const cut = (f, c, name) => { const o = `${out}/_${name}.png`; execFileSync('convert', [f, '-crop', `220x150+${Math.round(c.x - 110)}+${Math.round(c.y - 85)}`, '+repage', '-resize', '200%', o]); return o; };
      tiles.push(cut(crops[2].f, crops[2].at.held, 'h'));
      tiles.push(cut(idleF, idleAt, 'i'));
      crops.forEach((c, i) => tiles.push(cut(c.f, c.at.next, `n${i}`)));
      execFileSync('convert', [...tiles, '+append', `${out}/strip-${map}-${look}.png`]);
      fs.copyFileSync(crops[1].f, `${out}/full-${map}-${look}.png`);
      crops.forEach((c) => fs.unlinkSync(c.f)); fs.unlinkSync(idleF);
      console.log(map, look);
    }
  }
  await b.close();
})();
