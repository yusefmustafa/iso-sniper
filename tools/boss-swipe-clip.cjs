// Records the Experiment's claw swipe up close (render/maps/lab.ts slash()): an offline 4-bot Blitz game on
// the Experiment map, the creature let out, then made to swipe over and over with the camera held on it.
// Run `npx vite --port 5179` first, then: node tools/boss-swipe-clip.cjs [outDir]. Env: W, H, FPS, ZOOM, SWIPES.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const FPS = Number(process.env.FPS || 30), FRAME = 1000 / FPS;
const OUT = process.argv[2] || path.join(__dirname, '..', 'raw-clips', 'boss-swipe');
const TMP = path.join(OUT, 'frames');
(async () => {
  fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: Number(process.env.W || 1280), height: Number(process.env.H || 720) }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { localStorage.setItem('snipefight:tutorial', 'done'); });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.clock.install(); await page.clock.pauseAt(Date.now() + 1000);
  let n = 0;
  const W = async (ms, rec) => {
    for (let i = 0; i < Math.round(ms / FRAME); i++) {
      await page.clock.runFor(FRAME);
      // CSS animations run on the real clock: hold each and step it with the fake one.
      await page.evaluate((f) => { for (const a of document.getAnimations()) { if (!a.__held) { a.__held = 1; a.pause(); a.currentTime = 0; } else a.currentTime = (a.currentTime ?? 0) + f; } }, FRAME);
      // Keep it swiping, and no one dying to it (the bots stay out of the shot's way).
      await page.evaluate(() => {
        const s = window.__snipe.state, bb = s.beast; if (!bb || bb.phase !== 2) return;
        bb.hp = bb.hpMax; bb.x = 4; bb.z = 5; bb.facing = Math.PI / 4 + 0.5; // in the open, half facing the camera
        if (bb.act !== 8 && bb.act !== 4) { bb.act = 8; bb.actTicks = Math.round(0.4 * 60); }
        if (bb.act === 4 && bb.actTicks > 27) {} // let the recovery play out
      });
      if (rec) await page.screenshot({ path: path.join(TMP, `${String(n++).padStart(5, '0')}.jpg`), quality: 90 });
    }
  };
  await page.goto(process.env.URL || 'http://localhost:5179/');
  await W(1500);
  await page.evaluate(() => window.__snipe.blitzBots('lab', 2, 1, 7));
  await W(4500);
  await page.evaluate(() => { const s = window.__snipe.state; s.beast.t = Math.max(s.beast.t, Math.round(s.rules.minutes * 3600 / 2) - 30); });
  for (let k = 0; k < 400; k++) { await W(100); if (await page.evaluate(() => window.__snipe.state.beast?.phase) === 2) break; }
  await page.evaluate((z) => { window.__snipe.renderer.devCam = { zoom: z, dx: -1.2, dz: -1.2 }; window.__snipe.state.beast.hp = window.__snipe.state.beast.hpMax; }, Number(process.env.ZOOM || 10));
  await W(5000); // the banner goes
  await W(Number(process.env.SWIPES || 4) * 850, true);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(TMP, '%05d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-movflags', '+faststart', path.join(OUT, 'swipe.mp4')]);
  console.log('frames', n);
  await b.close();
})();
