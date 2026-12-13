// Records real back-to-back kills on 5 Firing Range dummies, as fast as the reload allows, to show the
// kill +1 stacking (+1 -> +5). Run `npm run dev -- --port 5179` first, then:
// node tools/kill-streak-clip.cjs [out.mp4]   (env N=5 kills, R=6 m away)
// Practice holds 3 dummies, so after the third kill the first two are brought back (sandbox respawn,
// shield off) at spots 4 and 5 of the arc. Every kill is a real shot.
// The page clock is faked and stepped one 60 fps frame at a time; CSS animations are stepped with it.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const FPS = 60, FRAME = 1000 / FPS;
const OUT = process.argv[2] || path.join(__dirname, '..', 'raw-clips', 'kill-streak.mp4');
const DIR = path.join(__dirname, '..', 'raw-clips', 'kill-streak');
const N = Number(process.env.N ?? 5), R = Number(process.env.R ?? 6);

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => {
    Element.prototype.requestPointerLock = function () { return Promise.resolve(); };
    localStorage.setItem('snipefight:tutorial', 'done'); localStorage.setItem('snipefight:name', 'Tester');
    localStorage.setItem('snipefight:settings:v16', JSON.stringify({ killPop: 'all', hipV: 2 }));
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.clock.install(); await page.clock.pauseAt(Date.now() + 1000);
  fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(DIR, { recursive: true });
  let n = 0, crop = null, rec = false;
  const stepCss = () => page.evaluate((f) => { for (const a of document.getAnimations()) { if (!a.__stepped) { a.__stepped = true; a.pause(); a.currentTime = 0; } else a.currentTime = (a.currentTime ?? 0) + f; } }, FRAME);
  const frame = async () => { await page.clock.runFor(FRAME); await stepCss(); if (rec) await page.screenshot({ path: path.join(DIR, `${String(n++).padStart(4, '0')}.png`), clip: crop }); };
  const W = async (ms) => { for (let i = 0; i < Math.round(ms / FRAME); i++) await frame(); };
  await page.goto(process.env.URL || 'http://localhost:5179/');
  await W(1500);
  await page.click('[data-id=practice]'); await W(500);
  await page.evaluate(() => window.__snipe.practiceMap('range')); await W(2500);
  await page.addStyleTag({ content: '.nametag .pips, .sandbox { display: none !important; }' });
  // More dummies (key 1 drops one at the cursor), then an arc of them in front of you.
  for (let k = 1; k < 20 && await page.evaluate(() => window.__snipe.state.players.length) < 4; k++) { await page.mouse.move(700 + k * 40, 300); await W(50); await page.keyboard.press('Digit1'); await W(150); }
  const px = -6, pz = 1;
  const spot = (k) => { const a = -1.05 + (k / (N - 1)) * 1.5; return { x: px + Math.cos(a) * R, z: pz + Math.sin(a) * R }; };
  const place = (slot, at) => page.evaluate(({ slot, at }) => { const q = window.__snipe.state.players[slot]; q.x = at.x; q.z = at.z; q.hp = 1; q.invulnTicks = 0; }, { slot, at });
  await page.evaluate(({ px, pz }) => { const s = window.__snipe.state; s.pickups.length = 0; const p = s.players[0]; p.x = px; p.z = pz; p.hp = 3; p.invulnTicks = 0; }, { px, pz });
  for (let k = 0; k < 3; k++) await place(k + 1, spot(k));
  await W(600);
  const tag = (i) => page.evaluate((i) => { const r = document.querySelectorAll('.nametag')[i].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height + 55 }; }, i);
  const me = await tag(0);
  crop = { x: Math.round(Math.min(Math.max(me.x - 180, 0), 1280 - 800)), y: Math.round(Math.min(Math.max(me.y - 300, 0), 720 - 450)), width: 800, height: 450 };
  const aimAt = async (i) => {
    let d = await tag(i);
    await page.mouse.move(d.x, d.y); await frame();
    for (let k = 0; k < 60; k++) {
      const err = await page.evaluate((i) => { const s = window.__snipe.state, p = s.players[0], q = s.players[i]; const t = window.__snipe.aimThrough(p.x, p.z, q.x, q.z); return Math.atan2(Math.sin(p.aim - t), Math.cos(p.aim - t)); }, i);
      if (Math.abs(err) < 0.01) return;
      const vx = d.x - me.x, vy = d.y - me.y, r = -err * 0.8;
      d = { x: me.x + vx * Math.cos(r) - vy * Math.sin(r), y: me.y + vx * Math.sin(r) + vy * Math.cos(r) };
      await page.mouse.move(d.x, d.y); await frame();
    }
  };
  await aimAt(1);
  await page.mouse.down({ button: 'right' }); await W(400);
  rec = true; await W(300);
  const t0 = n, times = [];
  for (let i = 1; i <= N; i++) {
    const slot = ((i - 1) % 3) + 1;
    if (i === 4) {
      // Bring dummies 1 and 2 back now, so they're standing at spots 4 and 5 well before they're aimed at.
      await page.evaluate(() => { const sb = window.__snipe.state.sandbox; sb.respawnTicks[1] = sb.respawnTicks[2] = 1; });
      await frame(); await frame();
      await place(1, spot(3)); await place(2, spot(4));
    }
    await aimAt(slot);
    while (await page.evaluate(() => window.__snipe.state.players[0].boltTicks > 0)) await frame();
    await aimAt(slot); // the kill freeze can hold the aim still while it was being lined up
    await page.mouse.down(); await frame(); await page.mouse.up();
    for (let k = 0; k < 30 && await page.evaluate((i) => window.__snipe.state.players[i].hp > 0, slot); k++) await frame();
    times.push(((n - t0) / FPS).toFixed(2));
    if (process.env.DEBUG) console.log(i, slot, await page.evaluate((sl) => { const s = window.__snipe.state, p = s.players[0], q = s.players[sl]; return JSON.stringify({ hp: q.hp, x: q.x.toFixed(1), z: q.z.toFixed(1), inv: q.invulnTicks, ads: p.ads, bolt: p.boltTicks, kills: s.stats.kills[0], shots: s.stats.shots[0] }); }, slot));
  }
  await W(1600);
  const kills = await page.evaluate(() => window.__snipe.state.stats.kills[0]);
  await b.close();
  console.log('kills', kills, 'kill times (s)', times.join(' '));
  const font = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
  const txt = (t) => `drawtext=fontfile=${font}:text='${t}':x=16:y=14:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=8`;
  const fc = `[0:v]${txt(`${N} real kills, fastest reload`)},setsar=1[a];[1:v]${txt('quarter speed')},setpts=4*PTS,setsar=1[b];[a][b]concat=n=2:v=1:a=0,format=yuv420p[out]`;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', path.join(DIR, '%04d.png'), '-framerate', String(FPS), '-i', path.join(DIR, '%04d.png'), '-filter_complex', fc, '-map', '[out]', '-r', String(FPS), '-c:v', 'libx264', '-crf', '24', '-preset', 'slow', '-movflags', '+faststart', OUT]);
  console.log('wrote', OUT);
})();
