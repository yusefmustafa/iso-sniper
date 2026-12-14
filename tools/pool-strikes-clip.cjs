// Records 8 Ball in real time: the first two shots and the break, with bots playing.
// Run `npm run dev -- --port 5179` first, then: node tools/pool-strikes-clip.cjs [out.mp4] [stills-dir]
// The page clock is faked and stepped one 60 fps frame at a time (true speed even on a slow GPU).
// The game is moved SHIFT ticks into the match first (default 9000, like a game later in a Blitz
// series): the balls are timed from when the round began, and the drawing must follow that.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const FPS = 60, FRAME = 1000 / FPS, KEEP = 2;
const OUT = process.argv[2] || path.join(__dirname, '..', 'raw-clips', 'pool-strikes.mp4');
const STILLS = process.argv[3] || path.join(__dirname, '..', 'raw-clips', 'pool-strikes-stills');
const TMP = path.join(__dirname, '..', 'raw-clips', 'pool-strikes-frames');
const SHIFT = +(process.env.SHIFT ?? 9000);
const PARTS = (process.env.PARTS || '1,2,3').split(',').map(Number); // 1, 2: the first two shots, 3: the break
const W_ = +(process.env.W || 1280), H_ = +(process.env.H || 720);

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: W_, height: H_ }, deviceScaleFactor: 1, hasTouch: !!process.env.TOUCH, isMobile: !!process.env.TOUCH });
  await ctx.addInitScript(() => {
    Element.prototype.requestPointerLock = function () { return Promise.resolve(); };
    localStorage.setItem('snipefight:tutorial', 'done'); localStorage.setItem('snipefight:name', 'Tester');
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  await page.clock.install(); await page.clock.pauseAt(Date.now() + 1000);
  fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true }); fs.mkdirSync(STILLS, { recursive: true });
  let n = 0, f = 0;
  const W = async (ms, rec) => { for (let i = 0; i < Math.round(ms / FRAME); i++) { await page.clock.runFor(FRAME); if (rec && f++ % KEEP === 0) await page.screenshot({ path: path.join(TMP, `${String(n++).padStart(4, '0')}.png`) }); } };
  await page.goto(process.env.URL || 'http://localhost:5179/');
  await W(1500);
  await page.evaluate((shift) => {
    window.__snipe.blitzBots('pool', 2, 3, 3);
    const s = window.__snipe.state;
    s.tick += shift;
    s.arena = { ...s.arena, movers: s.arena.movers.map((m) => (m.once ? { ...m, offset: m.offset - shift } : m)) };
  }, SHIFT);
  // Ticks into the round: the movers' phase.
  const phase = () => page.evaluate(() => { const s = window.__snipe.state, m = s.arena.movers[0]; return s.tick + m.offset; });
  const until = async (t, rec) => { for (;;) { const p = await phase(); if (p >= t) return; await W(Math.min(1000, ((t - p) / 60) * 1000 + 17), rec); } };
  const marks = [];
  if (PARTS.includes(1)) { await until(4.5 * 60); await W(7000, true); marks.push(n - 1); } // up to 11.5 s: the first shot (7 s) plays out
  if (PARTS.includes(2)) { await until(15 * 60); await W(6500, true); marks.push(n - 1); } // the second shot (17 s)
  if (PARTS.includes(3)) { await until(34 * 60); await W(9000, true); marks.push(n - 1); } // the break (37 s)
  console.log('frames', n, 'marks', marks);
  const pick = [Math.round(n * 0.12), Math.round(n * 0.18), Math.round(n * 0.72), Math.round(n * 0.78)];
  pick.forEach((k, i) => fs.copyFileSync(path.join(TMP, `${String(k).padStart(4, '0')}.png`), path.join(STILLS, `${i + 1}.png`)));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS / KEEP), '-i', path.join(TMP, '%04d.png'), '-vf', `scale=${W_}:-2`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', OUT]);
  console.log('wrote', OUT);
  await b.close();
})();
