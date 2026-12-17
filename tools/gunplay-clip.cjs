// Records the gunplay juice (2026-12-17): three hip shots counting up the payoff pips, then a held (steady) Aim shot
// that is the 4th (payoff) bullet and a 20 m longshot kill on the Firing Range dummy, with the kill cam.
// Run `npm run dev -- --port 5179` first, then: node tools/gunplay-clip.cjs [out.mp4]   (SETTINGS='{"shotFeel":"old"}' to compare)
// The page clock is faked and stepped one 60 fps frame at a time with a screenshot after each (true speed in the clip).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const FPS = 60, FRAME = 1000 / FPS;
const OUT = process.argv[2] || path.join(__dirname, '..', 'raw-clips', 'gunplay.mp4');
const TMP = path.join(__dirname, '..', 'raw-clips', 'gunplay');
const EXTRA = JSON.parse(process.env.SETTINGS || '{}');

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript((extra) => {
    Element.prototype.requestPointerLock = function () { return Promise.resolve(); };
    localStorage.setItem('snipefight:tutorial', 'done'); localStorage.setItem('snipefight:name', 'Tester');
    localStorage.setItem('snipefight:settings:v16', JSON.stringify({ hipV: 2, ...extra }));
  }, EXTRA);
  const page = await ctx.newPage();
  await page.clock.install(); await page.clock.pauseAt(Date.now() + 1000);
  fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });
  let n = 0;
  const W = async (ms, rec) => { for (let i = 0; i < Math.round(ms / FRAME); i++) { await page.clock.runFor(FRAME); if (rec) await page.screenshot({ path: path.join(TMP, `${String(n++).padStart(4, '0')}.png`) }); } };
  await page.goto(process.env.URL || 'http://localhost:5179/');
  await W(1500);
  await page.click('[data-id=practice]'); await W(500);
  await page.evaluate(() => window.__snipe.practiceMap('range')); await W(2500);
  await page.addStyleTag({ content: '.sandbox { display: none !important; }' });
  const place = () => page.evaluate(() => { const s = window.__snipe.state; s.pickups.length = 0; const [p, q] = s.players; p.x = -10; p.z = 3; q.x = 10; q.z = 3; p.hp = 3; q.hp = 1; p.invulnTicks = q.invulnTicks = 0; });
  await place(); await W(900);
  const body = (i) => page.evaluate((i) => { const r = document.querySelectorAll('.nametag')[i].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height + 55 }; }, i);
  const me = await body(0);
  // Three hip shots at the floor/wall off to the side (pips count up).
  for (let k = 0; k < 3; k++) {
    await page.mouse.move(me.x - 120, me.y + 160 - k * 60); await W(120, true);
    await page.mouse.down(); await W(33, true); await page.mouse.up();
    await W(900, true);
  }
  await place();
  const d = await body(1);
  await page.mouse.move(d.x, d.y); await W(150, true);
  for (let k = 0; k < 6; k++) {
    const err = await page.evaluate(() => { const s = window.__snipe.state, p = s.players[0], q = s.players[1]; const t = window.__snipe.aimThrough(p.x, p.z, q.x, q.z); return Math.atan2(Math.sin(p.aim - t), Math.cos(p.aim - t)); });
    if (Math.abs(err) < 0.005) break;
    const vx = d.x - me.x, vy = d.y - me.y, r = -err * 0.8;
    d.x = me.x + vx * Math.cos(r) - vy * Math.sin(r); d.y = me.y + vx * Math.sin(r) + vy * Math.cos(r);
    await page.mouse.move(d.x, d.y); await W(50, true);
  }
  await page.mouse.down({ button: 'right' }); await W(1350, true); // hold Aim until it is steady
  const k0 = await page.evaluate(() => window.__snipe.state.stats.kills[0]);
  await page.mouse.down(); await W(33, true); await page.mouse.up();
  await W(1800, true);
  const k1 = await page.evaluate(() => window.__snipe.state.stats.kills[0]);
  await ctx.close(); await b.close();
  console.log('kills', k1 - k0, 'frames', n);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', path.join(TMP, '%04d.png'),
    '-vf', 'format=yuv420p', '-r', String(FPS), '-c:v', 'libx264', '-crf', '23', '-preset', 'medium', '-movflags', '+faststart', OUT]);
  console.log('wrote', OUT);
})();
