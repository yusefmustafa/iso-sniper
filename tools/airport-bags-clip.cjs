// Records the Airport's thrown suitcases in Practice: two jams, each lane a random way, one throw catching the dummy.
// Run `npm run dev -- --port 5179` first, then: node tools/airport-bags-clip.cjs [out.mp4] [stills-dir]
// The page clock is faked and stepped one 60 fps frame at a time (true speed even on a slow GPU).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const FPS = 60, FRAME = 1000 / FPS, KEEP = 2; // record every 2nd frame: a 30 fps clip
const OUT = process.argv[2] || path.join(__dirname, '..', 'raw-clips', 'airport-bags.mp4');
const STILLS = process.argv[3] || path.join(__dirname, '..', 'raw-clips', 'airport-bags-stills');
const TMP = path.join(__dirname, '..', 'raw-clips', 'airport-bags-frames');
const THROWS = +(process.env.THROWS || 3);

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
  let n = 0, f = 0;
  const W = async (ms, rec) => { for (let i = 0; i < Math.round(ms / FRAME); i++) { await page.clock.runFor(FRAME); if (rec && f++ % KEEP === 0) await page.screenshot({ path: path.join(TMP, `${String(n++).padStart(4, '0')}.png`) }); } };
  await page.goto(process.env.URL || 'http://localhost:5179/');
  await W(1500);
  await page.click('[data-id=practice]'); await W(500);
  await page.evaluate(() => window.__snipe.practiceMap('airport')); await W(1500);
  await page.addStyleTag({ content: '.sandbox { display: none !important; }' });
  // Wait for the roll, then park the player off to the side and the dummy on the lane of a later throw.
  for (let i = 0; i < 600; i++) { const ok = await page.evaluate(() => !!window.__snipe.state.arena.movers?.[0]?.lanes); if (ok) break; await W(100); }
  const info = await page.evaluate((throws) => {
    const s = window.__snipe.state, m = s.arena.movers[0];
    const phase = (((s.tick + m.offset) % m.period) + m.period) % m.period;
    const next = m.lanes.findIndex((l) => l.at - 150 > phase);
    return { next, wait: m.lanes[next].at - 150 - phase, hit: Math.min(m.lanes.length - 1, next + throws - 1) };
  }, THROWS);
  await W((info.wait / 60) * 1000);
  const place = () => page.evaluate((hit) => {
    const s = window.__snipe.state, m = s.arena.movers[0], l = m.lanes[hit];
    const [p, q] = s.players;
    s.pickups.length = 0;
    q.x = l.from.x + l.dir.x * l.len * 0.55; q.z = l.from.z + l.dir.z * l.len * 0.55; q.hp = 1; q.invulnTicks = 0;
    p.x = -q.x * 0.5 + (q.z > 0 ? 3 : -3); p.z = (q.z > 0 ? 9 : -9); p.invulnTicks = 999;
  }, info.hit);
  await place();
  const T = THROWS * 8000 + 1500;
  for (let t = 0; t < T; t += 1000) { await W(1000, true); if (t < T - 9000) await place(); }
  console.log('frames', n);
  for (const [i, k] of [[0, Math.round(n * 0.08)], [1, Math.round(n * 0.12)], [2, Math.round(n * 0.18)]]) fs.copyFileSync(path.join(TMP, `${String(k).padStart(4, '0')}.png`), path.join(STILLS, `${i + 1}.png`));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS / KEEP), '-i', path.join(TMP, '%04d.png'), '-vf', 'scale=1280:-2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', OUT]);
  console.log('wrote', OUT);
  await b.close();
})();
