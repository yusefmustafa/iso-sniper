// Pictures for the power-up reach (2026-12-07): a player standing where the floating badge looks touched
// on screen, with the old round reach (not taken) and the new one (taken). Dev server first.
// node tools/reach-shots.cjs <out.png>
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
(async () => {
  const out = process.argv[2] || '/tmp/reach.png';
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })).newPage();
  await p.goto(process.env.URL || 'http://localhost:5173/');
  await p.waitForTimeout(3000);
  await p.evaluate(() => window.__snipe.blitzStill('range'));
  await p.waitForTimeout(2500);
  const shots = [];
  // The pickup sphere drawn in (SPHERE=1): badge-sized, at badge height.
  if (process.env.SPHERE) await p.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js');
    const S = window.__snipe, q = S.state.arena.powerPads[1], R = S.config.pickupReach;
    const g = new T.Group();
    g.add(new T.Mesh(new T.SphereGeometry(R, 24, 16), new T.MeshBasicMaterial({ color: 0x66ccff, transparent: true, opacity: 0.18, depthWrite: false })));
    g.add(new T.Mesh(new T.SphereGeometry(R, 16, 10), new T.MeshBasicMaterial({ color: 0x66ccff, wireframe: true, transparent: true, opacity: 0.6 })));
    g.position.set(q.x, 1.05, q.z);
    S.renderer.scene.add(g);
  });
  // [label, across, along] offsets of the player from the power-up (along + = toward the camera)
  const spots = process.env.SPHERE ? [[0, 1.0], [0, 1.45], [1.3, 0]] : [[0, 1.45], [0, -1.4], [1.05, 0]];
  const modes = process.env.SPHERE ? [1] : [0, 1];
  for (const [i, [across, along]] of spots.entries()) {
    for (const mode of modes) {
      const r = await p.evaluate(([across, along, mode]) => {
        const S = window.__snipe, s = S.state, q = s.arena.powerPads[1];
        S.config.pickupScreen = mode;
        s.pickupClock = 99999; s.padNext = -1;
        s.pickups = [{ id: 900, kind: 'railshot', x: q.x, z: q.z, life: 0, pad: false, cooldown: 0 }];
        const R = Math.SQRT1_2, pl = s.players[0]; pl.railshotShots = 0;
        pl.x = q.x + (across + along) * R; pl.z = q.z + (along - across) * R;
        s.players[1].x = -q.x; s.players[1].z = -q.z;
        return S.toScreen(q.x, q.z);
      }, [across, along, mode]);
      await p.waitForTimeout(250);
      const taken = await p.evaluate(() => window.__snipe.state.pickups.length === 0);
      const f = `/tmp/reach-${i}-${mode}.png`;
      await p.screenshot({ path: f, clip: { x: Math.round(r.x - 140), y: Math.round(r.y - 170), width: 280, height: 260 } });
      execFileSync('convert', [f, '-background', '#2a2d33', '-fill', taken ? '#7dff8a' : '#ff8a7d', '-pointsize', process.env.SPHERE ? '16' : '20', '-gravity', 'north', '-splice', '0x34', '-annotate', '+0+6', process.env.SPHERE ? `${[`Touching the sphere`, `Overlaps on screen only`, `Beside it`][i]}: ${taken ? 'TAKEN' : 'not taken'}` : `${mode ? 'New reach' : 'Old reach'}: ${taken ? 'TAKEN' : 'missed'}`, f]);
      shots.push(f);
    }
  }
  if (process.env.SPHERE) execFileSync('convert', [...shots, '+append', out]);
  else {
    const rows = [0, 1, 2].map((i) => { const f = `/tmp/reach-row-${i}.png`; execFileSync('convert', [shots[i * 2], shots[i * 2 + 1], '+append', f]); return f; });
    execFileSync('convert', [...rows, '-append', out]);
  }
  console.log(out);
  await b.close();
})();
