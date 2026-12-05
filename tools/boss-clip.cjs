// Records the Experiment boss fight (sim/beast.ts) from an offline 4-bot Blitz game on the Experiment map:
// the glass cracking + banner, the break-out, some fighting, then a jump cut (its health set to 4 shots left, so
// the clip stays short where WebGL renders a few frames a second) to its death and the power-ups. Also saves stills of the banner and the health bar.
// Run `npm run dev -- --port 5179` first, then: node tools/boss-clip.cjs [outDir]
// The page clock is faked and stepped a frame at a time, so the clip plays at true speed.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const FPS = Number(process.env.FPS || 24), FRAME = 1000 / FPS;
const OUT = process.argv[2] || path.join(__dirname, '..', 'raw-clips', 'boss');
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
  await page.clock.install(); await page.clock.pauseAt(Date.now() + 1000);
  let n = 0;
  const W = async (ms, rec) => {
    for (let i = 0; i < Math.round(ms / FRAME); i++) {
      await page.clock.runFor(FRAME);
      if (rec) await page.screenshot({ path: path.join(TMP, `${String(n++).padStart(5, '0')}.jpg`), quality: 90 });
    }
  };
  const st = (f) => page.evaluate(f);
  await page.goto(process.env.URL || 'http://localhost:5179/');
  await W(1500);
  await st(() => window.__snipe.blitzBots('lab', 4, 1, Number(new URLSearchParams(location.search).get('seed') || 7)));
  await W(4500); // the 3-2-1, a few seconds of play
  // Skip the wait in the tank (nothing but the duel): crack the glass in 2 s.
  await st(() => { const s = window.__snipe.state; if (s.beast) s.beast.t = Math.max(s.beast.t, Math.round(s.rules.minutes * 60 * 60 / 2) - 120); });
  await W(1000, true); // the last of the duel
  await W(1300, true); // the crack: banner slides in
  await page.screenshot({ path: path.join(OUT, 'banner.png') });
  await W(5500, true); // out, the fight starts
  await page.screenshot({ path: path.join(OUT, 'health-bar.png') });
  await W(3000, true);
  // Jump cut: 4 shots left.
  await st(() => { const b = window.__snipe.state.beast; if (b && b.phase === 2) b.hp = Math.min(b.hp, 4); });
  await W(300);
  await page.screenshot({ path: path.join(OUT, 'health-bar-low.png') });
  const t0 = Date.now();
  await W(6000, true);
  console.log('frames', n, 'beast', await st(() => JSON.stringify({ phase: window.__snipe.state.beast?.phase, hp: window.__snipe.state.beast?.hp })), (Date.now() - t0) / 1000);
  await b.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(TMP, '%05d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-movflags', '+faststart', path.join(OUT, 'boss-fight.mp4')]);
  console.log('wrote', path.join(OUT, 'boss-fight.mp4'));
})();
