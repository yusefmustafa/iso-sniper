// A GIF of one pad look's countdown, cropped round the pad (2026-12-05 jam). Dev server first, then:
// node tools/pad-gif.cjs <look> <map> <out.gif>
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
(async () => {
  const [look = 'clock', map = 'range', out = '/tmp/pad.gif'] = process.argv.slice(2);
  const dir = fs.mkdtempSync('/tmp/padgif-');
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })).newPage();
  await p.goto(process.env.URL || 'http://localhost:5173/');
  await p.waitForTimeout(3000);
  await p.evaluate((m) => window.__snipe.blitzStill(m), map);
  await p.waitForTimeout(3000);
  await p.evaluate(([l, gl]) => window.__snipe.padJam(l, false, gl), [look, process.env.GLOW || '']);
  const frames = [];
  // Empty pad first, then the 3 s countdown, then the power-up on it.
  const at = await p.evaluate(() => { const s = window.__snipe.state; s.pickups = []; s.padNext = -1; s.padLast = 0; s.pickupClock = 99999; const q = s.arena.powerPads[1]; return window.__snipe.toScreen(q.x, q.z); });
  const grab = async () => { const at = await p.evaluate(() => { const q = window.__snipe.state.arena.powerPads[1]; return window.__snipe.toScreen(q.x, q.z); }); const f = `${dir}/${String(frames.length).padStart(3, '0')}.png`; await p.screenshot({ path: f, clip: { x: Math.round(at.x - 150), y: Math.round(at.y - 190), width: 300, height: 270 } }); frames.push(f); };
  for (let i = 0; i < 6; i++) { await grab(); await p.waitForTimeout(100); }
  // The wait, posed a step at a time (the software renderer is too slow to film it live): WAIT s
  // (default the 14 s between power-ups), shown sped up.
  const total = Math.round(Number(process.env.WAIT || 14) * 60);
  for (let k = 0; k <= 20; k++) {
    await p.evaluate(([c, w]) => { const s = window.__snipe.state; s.pickups = []; s.padNext = 1; s.padLast = 0; s.padWait = w; s.pickupClock = c; }, [Math.max(2, Math.round(total * (1 - k / 20))), total]);
    await p.waitForTimeout(30);
    await grab();
  }
  await p.evaluate(() => { const s = window.__snipe.state; s.pickupClock = 1; });
  await p.waitForTimeout(60);
  await p.evaluate(() => { window.__snipe.state.pickupClock = 99999; }); // just the one
  for (let i = 0; i < 6; i++) { await p.waitForTimeout(120); await grab(); }
  execFileSync('convert', ['-delay', '20', '-loop', '0', ...frames, '-layers', 'Optimize', out]);
  console.log(out, frames.length, 'frames');
  await b.close();
})();
