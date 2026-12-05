// Records the kill freeze (Config.killHitstopFrames) side by side: old 4 frames vs new 8.
// Run `npm run dev -- --port 5179` first, then: node tools/kill-freeze-clip.cjs [out.mp4]
// The page clock is faked and stepped one 60 fps frame at a time with a screenshot after each, so the
// clip plays at true speed even where WebGL renders a few frames a second.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const FPS = 60, FRAME = 1000 / FPS;
const OUT = process.argv[2] || path.join(__dirname, '..', 'raw-clips', 'kill-freeze.mp4');
const TMP = path.join(__dirname, '..', 'raw-clips', 'kill-freeze');

async function record(b, frames, label) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript((f) => {
    Element.prototype.requestPointerLock = function () { return Promise.resolve(); };
    localStorage.setItem('snipefight:tutorial', 'done'); localStorage.setItem('snipefight:name', 'Tester');
    localStorage.setItem('snipefight:settings:v16', JSON.stringify({ killHitstop: String(f), hipV: 2 }));
  }, frames);
  const page = await ctx.newPage();
  await page.clock.install(); await page.clock.pauseAt(Date.now() + 1000);
  const dir = path.join(TMP, label); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  let n = 0, crop = null;
  const W = async (ms, rec) => { for (let i = 0; i < Math.round(ms / FRAME); i++) { await page.clock.runFor(FRAME); if (rec) await page.screenshot({ path: path.join(dir, `${String(n++).padStart(4, '0')}.png`), clip: crop }); } };
  await page.goto(process.env.URL || 'http://localhost:5179/');
  await W(1500);
  await page.click('[data-id=practice]'); await W(500);
  await page.evaluate(() => window.__snipe.practiceMap('range')); await W(2500);
  await page.addStyleTag({ content: '.nametag .pips, .sandbox { display: none !important; }' });
  await page.evaluate(() => { const s = window.__snipe.state; s.pickups.length = 0; const [p, q] = s.players; p.x = -6; p.z = 1; q.x = -1; q.z = -3; p.hp = 3; q.hp = 1; p.invulnTicks = q.invulnTicks = 0; });
  await W(800);
  const body = (i) => page.evaluate((i) => { const r = document.querySelectorAll('.nametag')[i].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height + 55 }; }, i);
  const me = await body(0), d = await body(1);
  const c = { x: (me.x + d.x) / 2, y: (me.y + d.y) / 2 };
  crop = { x: Math.round(Math.min(Math.max(c.x - 320, 0), 640)), y: Math.round(Math.min(Math.max(c.y - 180, 0), 360)), width: 640, height: 360 };
  // Aim at the dummy, hold Aim until the laser has settled, then click.
  await page.mouse.move(d.x, d.y); await W(200);
  for (let k = 0; k < 6; k++) {
    const err = await page.evaluate(() => { const s = window.__snipe.state, p = s.players[0], q = s.players[1]; const t = window.__snipe.aimThrough(p.x, p.z, q.x, q.z); return Math.atan2(Math.sin(p.aim - t), Math.cos(p.aim - t)); });
    if (Math.abs(err) < 0.01) break;
    const vx = d.x - me.x, vy = d.y - me.y, r = -err * 0.8;
    d.x = me.x + vx * Math.cos(r) - vy * Math.sin(r); d.y = me.y + vx * Math.sin(r) + vy * Math.cos(r);
    await page.mouse.move(d.x, d.y); await W(50);
  }
  await page.mouse.down({ button: 'right' }); await W(400);
  await W(250, true);
  const k0 = await page.evaluate(() => window.__snipe.state.stats.kills[0]);
  await page.mouse.down(); await W(33, true); await page.mouse.up();
  await W(1100, true);
  const k1 = await page.evaluate(() => window.__snipe.state.stats.kills[0]);
  await ctx.close();
  console.log(label, 'kills', k1 - k0, 'frames', n);
  return { dir, label };
}

(async () => {
  const b = await chromium.launch();
  const a = await record(b, 4, 'old-4');
  const z = await record(b, 8, 'new-8');
  await b.close();
  const font = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
  const txt = (t) => `drawtext=fontfile=${font}:text='${t}':x=16:y=14:fontsize=26:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=8`;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', path.join(a.dir, '%04d.png'), '-framerate', String(FPS), '-i', path.join(z.dir, '%04d.png'),
    '-filter_complex', `[0:v]${txt('Before - kill freeze 4 frames')}[l];[1:v]${txt('Now - kill freeze 8 frames')}[r];[l][r]hstack=inputs=2,split[x][y];[y]setpts=4*PTS[slow];[x][slow]concat=n=2:v=1:a=0,format=yuv420p[out]`,
    '-map', '[out]', '-r', String(FPS), '-c:v', 'libx264', '-crf', '24', '-preset', 'slow', '-movflags', '+faststart', OUT]);
  console.log('wrote', OUT, '(real speed, then the same at quarter speed)');
})();
