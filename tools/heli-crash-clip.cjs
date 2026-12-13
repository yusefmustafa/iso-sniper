// Records the Highrise helicopter crash in Practice: the warning, the Launcher-style fireball, the rubble thrown onto the pad.
// Run `npm run dev -- --port 5179` first, then: node tools/heli-crash-clip.cjs [out.mp4] [stills-dir]
// The page clock is faked and stepped one 60 fps frame at a time (true speed even on a slow GPU).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const FPS = 60, FRAME = 1000 / FPS;
const OUT = process.argv[2] || path.join(__dirname, '..', 'raw-clips', 'heli-crash.mp4');
const STILLS = process.argv[3] || path.join(__dirname, '..', 'raw-clips', 'heli-crash-stills');
const TMP = path.join(__dirname, '..', 'raw-clips', 'heli-frames');

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {
    Element.prototype.requestPointerLock = function () { return Promise.resolve(); };
    localStorage.setItem('snipefight:tutorial', 'done'); localStorage.setItem('snipefight:name', 'Tester');
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  await page.clock.install(); await page.clock.pauseAt(Date.now() + 1000);
  fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true }); fs.mkdirSync(STILLS, { recursive: true });
  let n = 0;
  const W = async (ms, rec) => { for (let i = 0; i < Math.round(ms / FRAME); i++) { await page.clock.runFor(FRAME); if (rec) await page.screenshot({ path: path.join(TMP, `${String(n++).padStart(4, '0')}.png`) }); } };
  await page.goto(process.env.URL || 'http://localhost:5179/');
  await W(1500);
  await page.click('[data-id=practice]'); await W(500);
  await page.evaluate(() => window.__snipe.practiceMap('highrise')); await W(2500);
  await page.addStyleTag({ content: '.sandbox { display: none !important; }' });
  // Stand off the pad, looking at it, and wind the round's clock to 4.5 s before the crash.
  const LEAD = Number(process.env.LEAD || 270);
  await page.evaluate((lead) => {
    const s = window.__snipe.state; s.pickups.length = 0;
    s.players.forEach((p, i) => { p.x = i ? 9 : -6.5; p.z = i ? 9 : 7.5; p.hp = 3; });
    const crash = s.arena.movers.find((m) => m.kind === 'heli').keys[2].t;
    s.arena = { ...s.arena, movers: s.arena.movers.map((m) => (m.once ? { ...m, offset: crash - lead - s.tick } : m)) };
  }, LEAD);
  const pad = await page.evaluate(() => window.__snipe.toScreen(0, 0));
  await page.mouse.move(pad.x, pad.y);
  await W(LEAD * FRAME - 400, true);
  await page.screenshot({ path: path.join(STILLS, '1-warning.png') });
  await W(400 + 120, true);
  await page.screenshot({ path: path.join(STILLS, '2-fireball.png') });
  await W(400, true);
  await page.screenshot({ path: path.join(STILLS, '3-burning.png') });
  await W(3000, true);
  await page.screenshot({ path: path.join(STILLS, '4-rubble.png') });
  const boxes = await page.evaluate(() => { const a = window.__snipe.state.arena; return a.boxes.slice(a.moverBase).map((b) => [b.kind, b.x, b.z]); });
  console.log('movers now', JSON.stringify(boxes), 'frames', n);
  await ctx.close(); await b.close();
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', path.join(TMP, '%04d.png'),
    '-vf', 'format=yuv420p', '-r', String(FPS), '-c:v', 'libx264', '-crf', '24', '-preset', 'medium', '-movflags', '+faststart', OUT]);
  console.log('wrote', OUT);
})();
