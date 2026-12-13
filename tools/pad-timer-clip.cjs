// GIF: each power-up pad runs its own timer (yusef 2026-12-13). A power-up waits on the left pad while
// the right pad's meter fills; the player takes it and the left pad's meter starts at once, on that pad.
// Dev server first (npx vite --port 5173), then: node tools/pad-timer-clip.cjs [map] [out.gif]
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
(async () => {
  const [map = 'range', out = '/tmp/pad-timers.gif'] = process.argv.slice(2);
  const dir = fs.mkdtempSync('/tmp/padtimer-');
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })).newPage();
  await p.goto(process.env.URL || 'http://localhost:5173/');
  await p.waitForTimeout(3000);
  await p.evaluate((m) => window.__snipe.blitzStill(m), map);
  await p.waitForTimeout(3000);
  const W = 30 * 60; // a pad's restock, ticks
  const frames = [];
  const grab = async (n = 1) => { for (let i = 0; i < n; i++) { const f = `${dir}/${String(frames.length).padStart(3, '0')}.png`; await p.screenshot({ path: f }); frames.push(f); } };
  // Pose: pad A holds a power-up (or not), each pad's meter at a given fill. The live sim keeps
  // running in between, so everything is set again for each frame.
  const pose = (o) => p.evaluate(({ W, o }) => {
    const s = window.__snipe.state, pads = s.arena.powerPads;
    s.padWaits = [W, W];
    s.padClocks = [o.a == null ? 0 : Math.max(2, Math.round(W * (1 - o.a))), Math.max(2, Math.round(W * (1 - o.b)))];
    s.pickups = o.a == null ? [{ id: 900, kind: 'railshot', x: pads[0].x, z: pads[0].z, life: 0, pad: false, cooldown: 0 }] : [];
    const me = s.players[0];
    if (o.me) { me.x = o.me[0]; me.z = o.me[1]; }
  }, { W, o });
  const pads = await p.evaluate(() => window.__snipe.state.arena.powerPads);
  const [ax, az] = [pads[0].x, pads[0].z];
  const start = [ax + 4, az + 1.5];
  // Walk in: the power-up waits on pad A, pad B's meter fills.
  for (let k = 0; k <= 8; k++) {
    const t = k / 8;
    await pose({ a: null, b: 0.35 + 0.02 * k, me: [start[0] + (ax - start[0]) * t, start[1] + (az - start[1]) * t] });
    await p.waitForTimeout(40);
    await grab();
  }
  // Taken: pad A's meter starts right away, pad B keeps going.
  for (let k = 0; k <= 22; k++) {
    await pose({ a: k / 22, b: Math.min(0.96, 0.53 + k * 0.02), me: k < 6 ? [ax - 0.4 * k, az + 0.3 * k] : undefined });
    await p.waitForTimeout(40);
    await grab(k === 0 ? 3 : 1);
  }
  await grab(4);
  execFileSync('convert', ['-delay', '18', '-loop', '0', ...frames, '-resize', '960x', '-layers', 'Optimize', out]);
  console.log(out, frames.length, 'frames');
  await b.close();
})();
