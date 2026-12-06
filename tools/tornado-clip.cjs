// Records the Old West tornado (sim/tornado.ts) from an offline bot Blitz game on Old West: a before still,
// the warning (sky darkening, red path, banner), the funnel tearing across, the chasm after, and stills.
// Run `npm run dev -- --port 5179` first, then: node tools/tornado-clip.cjs [outDir]
// N: players (default 2). W/H: the window size. The page clock is faked and stepped a frame at a time, so the clip plays at true speed.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const FPS = Number(process.env.FPS || 24), FRAME = 1000 / FPS;
const OUT = process.argv[2] || path.join(__dirname, '..', 'raw-clips', 'tornado');
const TMP = path.join(OUT, 'frames');

(async () => {
  fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: Number(process.env.W || 960), height: Number(process.env.H || 540) }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {
    Element.prototype.requestPointerLock = function () { return Promise.resolve(); };
    localStorage.setItem('snipefight:tutorial', 'done'); localStorage.setItem('snipefight:name', 'Yusef');
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()); });
  await page.clock.install(); await page.clock.pauseAt(Date.now() + 1000);
  let n = 0;
  const W = async (ms, rec) => {
    for (let i = 0; i < Math.round(ms / FRAME); i++) {
      await page.clock.runFor(FRAME);
      if (rec) await page.screenshot({ path: path.join(TMP, `${String(n++).padStart(5, '0')}.jpg`), quality: 88 });
    }
  };
  const st = (f, a) => page.evaluate(f, a);
  await page.goto(process.env.URL || 'http://localhost:5179/');
  await W(1500);
  await st((np) => window.__snipe.blitzBots('west', np, 1.25, Number(new URLSearchParams(location.search).get('seed') || 7)), Number(process.env.N || 2));
  await W(4500); // the 3-2-1, a few seconds of play
  await page.screenshot({ path: path.join(OUT, '1-before.png') });
  // Skip the first 30 s of the game: the warning starts in 1.5 s.
  await st(() => { const s = window.__snipe.state; s.tornado = { at: s.tick + 90 }; });
  await W(1500, true);
  await W(2600, true);
  await page.screenshot({ path: path.join(OUT, '2-warning.png') });
  await W(3200, true);
  await page.screenshot({ path: path.join(OUT, '3-touchdown.png') });
  await W(2300, true);
  await page.screenshot({ path: path.join(OUT, '4-tearing.png') });
  await W(4200, true);
  await page.screenshot({ path: path.join(OUT, '5-after.png') });
  await W(6000, true); // shooting over the chasm
  await page.screenshot({ path: path.join(OUT, '6-after-fight.png') });
  console.log('frames', n, JSON.stringify(await st(() => ({ stage: window.__snipe.state.arena.rift?.stage, score: window.__snipe.state.score }))));
  await b.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(TMP, '%05d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-movflags', '+faststart', path.join(OUT, 'tornado.mp4')]);
  console.log('wrote', path.join(OUT, 'tornado.mp4'));
})();
