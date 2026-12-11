// Records the Launcher in Practice: rifle out, hold Aim (kneel, tube over the shoulder, the path), fire, the blast.
// Run `npm run dev -- --port 5179` first, then: node tools/rocket-clip.cjs [out.mp4] [stills-dir]
// The page clock is faked and stepped one 60 fps frame at a time (true speed even on a slow GPU).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const FPS = 60, FRAME = 1000 / FPS;
const OUT = process.argv[2] || path.join(__dirname, '..', 'raw-clips', 'rocket.mp4');
const STILLS = process.argv[3] || path.join(__dirname, '..', 'raw-clips', 'rocket-stills');
const TMP = path.join(__dirname, '..', 'raw-clips', 'rocket-frames');

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await ctx.addInitScript((look) => {
    if (look) localStorage.setItem('snipefight:settings:v16', JSON.stringify({ blastStyle: look }));
    Element.prototype.requestPointerLock = function () { return Promise.resolve(); };
    localStorage.setItem('snipefight:tutorial', 'done'); localStorage.setItem('snipefight:name', 'Tester');
  }, process.env.LOOK || ''); // LOOK=toon|pixel|smooth: the Launcher blast look
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  await page.clock.install(); await page.clock.pauseAt(Date.now() + 1000);
  fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true }); fs.mkdirSync(STILLS, { recursive: true });
  let n = 0, crop = null;
  const W = async (ms, rec) => { for (let i = 0; i < Math.round(ms / FRAME); i++) { await page.clock.runFor(FRAME); if (rec) await page.screenshot({ path: path.join(TMP, `${String(n++).padStart(4, '0')}.png`), clip: crop }); } };
  await page.goto(process.env.URL || 'http://localhost:5179/');
  await W(1500);
  await page.click('[data-id=practice]'); await W(500);
  const MAP = process.env.MAP || 'range';
  await page.evaluate((m) => window.__snipe.practiceMap(m), MAP); await W(2500);
  await page.addStyleTag({ content: '.sandbox { display: none !important; }' });
  // COVER=1: stand 8 m from a breakable piece of cover with the dummy just behind it, and blow it up.
  await page.evaluate((cover) => {
    const s = window.__snipe.state; s.pickups.length = 0; const [p, q] = s.players;
    p.x = -7; p.z = 2; q.x = 2; q.z = -2.5;
    if (cover) {
      const a = s.arena, n = a.moverBase ?? a.boxes.length;
      const ok = (x, z) => Math.abs(x) < a.width / 2 - 1.5 && Math.abs(z) < a.depth / 2 - 1.5 && !a.boxes.some((b) => Math.abs(x - b.x) < b.w / 2 + 0.7 && Math.abs(z - b.z) < b.d / 2 + 0.7);
      const built = ['tank', 'pillar', 'column', 'torii', 'bell', 'container', 'claim', 'deposit', 'trailer'];
      let best = null;
      for (let i = 0; i < n; i++) {
        const b = a.boxes[i];
        if (built.includes(b.kind) || b.w * b.d > 5) continue;
        const sx = b.x - 8, ex = b.x + b.w / 2 + 1.2;
        if (!ok(sx, b.z) || !ok(ex, b.z)) continue;
        const d = Math.hypot(b.x, b.z);
        if (!best || d < best.d) best = { b, d, sx, ex };
      }
      if (best) { p.x = best.sx; p.z = best.b.z; q.x = best.ex; q.z = best.b.z; }
    }
    p.hp = 3; q.hp = 3; p.invulnTicks = q.invulnTicks = 0; p.rocketShots = 1;
  }, !!process.env.COVER);
  await W(800);
  const body = (i) => page.evaluate((i) => { const r = document.querySelectorAll('.nametag')[i].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height + 60 }; }, i);
  const me = await body(0), d = await body(1);
  const c = { x: (me.x + d.x) / 2, y: (me.y + d.y) / 2 };
  crop = { x: Math.round(Math.min(Math.max(c.x - 480, 0), 320)), y: Math.round(Math.min(Math.max(c.y - 270, 0), 180)), width: 960, height: 540 };
  if (process.env.COVER) { await page.evaluate(() => { const s = window.__snipe.state; const [p, q] = s.players; window.__aim = window.__snipe.aimThrough(p.x, p.z, q.x, q.z); }); }
  const feet = await page.evaluate(() => { const q = window.__snipe.state.players[1]; return window.__snipe.toScreen(q.x, q.z); });
  await page.mouse.move(feet.x, feet.y - Number(process.env.AIMY || 30)); await W(300);
  await W(300, true);
  await page.screenshot({ path: path.join(STILLS, 'rifle-carried.png'), clip: { x: me.x - 160, y: me.y - 200, width: 320, height: 260 } });
  await page.mouse.down({ button: 'right' }); await W(150, true);
  await page.screenshot({ path: path.join(STILLS, 'shouldering.png'), clip: crop });
  await W(450, true);
  await page.screenshot({ path: path.join(STILLS, 'kneel-path.png'), clip: crop });
  await page.screenshot({ path: path.join(STILLS, 'kneel-shoulder.png'), clip: { x: me.x - 160, y: me.y - 200, width: 320, height: 260 } });
  await page.mouse.down(); await W(33, true); await page.mouse.up();
  await W(150, true); await page.mouse.up({ button: 'right' });
  await W(400, true);
  const at = await page.evaluate(() => { const s = window.__snipe.state; return JSON.stringify({ r: s.rockets, p: s.players.map((q) => [q.x, q.z, q.aim, q.hp, q.dummy]) }); });
  await W(1900, true);
  const s = await page.evaluate(() => { const s = window.__snipe.state; return { dummyHp: s.players[1].hp, kills: s.stats.kills[0] }; });
  console.log('rockets in flight mid-clip', at, s, 'frames', n);
  await ctx.close(); await b.close();
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', path.join(TMP, '%04d.png'),
    '-filter_complex', '[0:v]split[x][y];[y]trim=start=1.0:end=2.1,setpts=PTS-STARTPTS,setpts=3*PTS[slow];[x][slow]concat=n=2:v=1:a=0,format=yuv420p[out]',
    '-map', '[out]', '-r', String(FPS), '-c:v', 'libx264', '-crf', '23', '-preset', 'medium', '-movflags', '+faststart', OUT]);
  console.log('wrote', OUT, '(real speed, then the blast at third speed)');
})();
