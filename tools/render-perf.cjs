// Render cost per map: draw calls and triangles in the shadow pass and the main pass, the character
// body's triangle and mesh counts, and frame time, with 6 players in Practice (you + 5 bots).
// Run the dev server first (npx vite --port 5181), then: node tools/render-perf.cjs [map ...]
// Env: URL, FRAMES (default 120), BOTS (default 5), OUT=file.json, QUALITY=n (force the auto quality step).
// Frame time is software rendered (SwiftShader, CPU), so compare runs on the same machine only.
const { chromium } = require('playwright');
const fs = require('fs');

const URL = process.env.URL || 'http://localhost:5181/';
const FRAMES = +(process.env.FRAMES || 120);
const BOTS = +(process.env.BOTS || 5);

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })).newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(URL);
  await p.waitForTimeout(3000);
  await p.evaluate(() => { const R = window.__snipe.renderer; if ('qualityStep' in R) R.qualityStep = null; });
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['range', 'barn', 'forest', 'highrise', 'mansion'];
  const out = {};
  for (const id of ids) {
    await p.evaluate(({ id, bots }) => { const S = window.__snipe; S.practiceMap(id); S.spawnBots(bots); }, { id, bots: BOTS });
    await p.waitForTimeout(7000); // loading screen, bots spread out
    if (process.env.QUALITY) await p.evaluate((q) => { for (let i = 0; i < q; i++) window.__snipe.renderer.stepQualityDown?.(); }, +process.env.QUALITY);
    await p.evaluate(() => { const R = window.__snipe.renderer; if ('qualityStep' in R) R.qualityStep = null; }); // hold the quality still (SwiftShader is slow enough to trip the auto drop)
    const r = await p.evaluate(async (frames) => {
      const R = window.__snipe.renderer, gl = R.renderer, info = gl.info;
      const sm = gl.shadowMap, ctx = gl.getContext();
      const origShadow = sm.render, origRender = gl.render;
      let sc = 0, st = 0, sh = 0, mainT = 0, calls = 0, tris = 0, n = 0;
      sm.render = function (...a) {
        const c0 = info.render.calls, t0 = info.render.triangles;
        ctx.finish(); const s = performance.now();
        origShadow.apply(this, a);
        ctx.finish(); sh += performance.now() - s;
        sc += info.render.calls - c0; st += info.render.triangles - t0;
      };
      let other = 0;
      gl.render = function (...a) {
        if (a[0] !== R.scene) { other++; return origRender.apply(this, a); }
        ctx.finish(); const s = performance.now();
        origRender.apply(this, a);
        ctx.finish(); mainT += performance.now() - s;
        calls += info.render.calls; tris += info.render.triangles; n++;
      };
      // Frame interval without the finishes, too.
      await new Promise((res) => setTimeout(res, 300));
      const n0 = n;
      const t0 = performance.now();
      while (n - n0 < frames) await new Promise((res) => requestAnimationFrame(res));
      const wall = (performance.now() - t0) / frames;
      sm.render = origShadow; gl.render = origRender;
      // Body: your character, visible meshes only.
      let bodyTris = 0, bodyMeshes = 0, bodyCasters = 0, casterTris = 0;
      for (const view of R.views.slice(0, 1)) { // you (bots may wear a hot-streak copy of the body)
        let t = 0, m = 0, c = 0, ct = 0;
        const walk = (o) => {
          if (!o.visible) return;
          if (o.isMesh) {
            const g = o.geometry, k = (g.index ? g.index.count : g.attributes.position.count) / 3;
            t += k; m++; if (o.castShadow) { c++; ct += k; }
          }
          o.children.forEach(walk);
        };
        // Skip the root's own visibility (a hidden or dead player still has a body to count).
        view.char.root.children.forEach(walk);
        if (t > bodyTris) { bodyTris = t; bodyMeshes = m; bodyCasters = c; casterTris = ct; }
      }
      return { frames: n, calls: calls / n, tris: Math.round(tris / n), shadowCalls: sc / n, shadowTris: Math.round(st / n),
        shadowMs: +(sh / n).toFixed(2), renderMs: +(mainT / n).toFixed(2), frameMs: +wall.toFixed(1), players: R.views.length,
        bodyTris, bodyMeshes, bodyCasters, casterTris, otherRenders: other / n };
    }, FRAMES);
    out[id] = r;
    console.log(id, JSON.stringify(r));
  }
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out, null, 2));
  await b.close();
})();
