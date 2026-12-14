// Records the F2 'Kill banner' looks ("KILLED <name>" at the top for the killer, yusef 2026-12-13): a real Blitz kill
// on a bot that stands still, then two more kills 0.5 s apart (each replaces the line at once) (fed straight to the banner), per look.
// Run `npm run dev -- --port 5179` first, then: node tools/kill-banner-clip.cjs [out.mp4]
// Env TAKES=mark,stamp,callout,slab,reticle (default; also tape, bracket), SPOT=side|top (default side), SLOW=stamp (a quarter-speed replay of that take; SLOW= for none),
// REUSE=reticle,slab (use those takes' frames from the last run; each take takes ~2 min to record).
// The page clock is faked and stepped one frame at a time; CSS animations are stepped with it.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const FPS = 60, FRAME = 1000 / FPS;
const OUT = process.argv[2] || path.join(__dirname, '..', 'raw-clips', 'kill-banner.mp4');
const TMP = path.join(__dirname, '..', 'raw-clips', 'kill-banner');
const SPOT = process.env.SPOT || 'side';
const LABEL = Object.fromEntries(Object.entries({ reticle: 'Reticle', slab: 'Slab', stamp: 'Stamp', tape: 'Tape', bracket: 'Bracket', callout: 'Callout', mark: 'Reticle + name', strike: 'Strike', slash: 'Slash', cross: 'Cross', split: 'Split', scope: 'Scope', impact: 'Impact', drop: 'Drop', stampplus: 'Stamp +1 (default)', stampname: 'Stamp +1, no KILLED' }).map(([k, v]) => [k, SPOT === 'side' ? `Beside you - ${v}` : v]));

async function record(b, take) {
  const kept = path.join(TMP, take);
  if ((process.env.REUSE || '').split(',').includes(take) && fs.existsSync(kept) && fs.readdirSync(kept).length) return { dir: kept, take }; // frames from an earlier run
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript((s) => {
    Element.prototype.requestPointerLock = function () { return Promise.resolve(); };
    localStorage.setItem('snipefight:tutorial', 'done'); localStorage.setItem('snipefight:name', 'Tester');
    localStorage.setItem('snipefight:settings:v16', JSON.stringify(s));
  }, { killStampLook: take, killBannerSpot: process.env.SPOT || 'side', hipV: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.clock.install(); await page.clock.pauseAt(Date.now() + 1000);
  const dir = path.join(TMP, take); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  let n = 0;
  const stepCss = () => page.evaluate((f) => { for (const a of document.getAnimations()) { if (!a.__stepped) { a.__stepped = true; a.pause(); a.currentTime = 0; } else a.currentTime = (a.currentTime ?? 0) + f; } }, FRAME);
  const W = async (ms, rec) => { for (let i = 0; i < Math.round(ms / FRAME); i++) { await page.clock.runFor(FRAME); await stepCss(); if (rec) await page.screenshot({ path: path.join(dir, `${String(n++).padStart(4, '0')}.png`) }); } };
  await page.goto(process.env.URL || 'http://localhost:5179/');
  await W(1500);
  await page.evaluate(() => window.__snipe.blitzStill('range')); await W(1500);
  await page.evaluate(() => { const st = window.__snipe.state; st.pickups.length = 0; const [p, q] = st.players; p.x = -3; p.z = -6; q.x = 1; q.z = -6; p.hp = 3; q.hp = 1; p.invulnTicks = q.invulnTicks = 0; });
  await W(600);
  const body = (i) => page.evaluate((i) => { const r = document.querySelectorAll('.nametag')[i].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height + 55 }; }, i);
  const me = await body(0), d = await body(1);
  await page.mouse.move(d.x, d.y); await W(200);
  for (let k = 0; k < 6; k++) {
    const err = await page.evaluate(() => { const s = window.__snipe.state, p = s.players[0], q = s.players[1]; const t = window.__snipe.aimThrough(p.x, p.z, q.x, q.z); return Math.atan2(Math.sin(p.aim - t), Math.cos(p.aim - t)); });
    if (Math.abs(err) < 0.01) break;
    const vx = d.x - me.x, vy = d.y - me.y, r = -err * 0.8;
    d.x = me.x + vx * Math.cos(r) - vy * Math.sin(r); d.y = me.y + vx * Math.sin(r) + vy * Math.cos(r);
    await page.mouse.move(d.x, d.y); await W(50);
  }
  await page.mouse.down({ button: 'right' }); await W(400);
  await W(300, true);
  const k0 = await page.evaluate(() => window.__snipe.state.stats.kills[0]);
  await page.mouse.down(); await W(33, true); await page.mouse.up(); await page.mouse.up({ button: 'right' });
  // Walk off right then down after the kill, so Beside you shows it following.
  await page.keyboard.down('d');
  // Two more kills close behind (as in a 4-player game), straight to the banner, to show the swap.
  for (const [nm, c] of [['Mara', '#3d8bff'], ['Dex', '#2fbf71']]) { await W(500, true); await page.evaluate(([nm, c]) => window.__snipe.hud.kills.killed(nm === 'Mara' ? 7 : 8, nm, c), [nm, c]); }
  await W(1000, true); await page.keyboard.up('d'); await page.keyboard.down('s'); await W(1300, true); await page.keyboard.up('s'); await W(1800, true);
  const k1 = await page.evaluate(() => window.__snipe.state.stats.kills[0]);
  await ctx.close();
  console.log(take, 'real kills', k1 - k0, 'frames', n);
  return { dir, take, frames: n };
}

(async () => {
  const takes = (process.env.TAKES || 'stampplus,stampname').split(',');
  const slowTake = process.env.SLOW ?? 'stampplus';
  const b = await chromium.launch();
  const recs = [];
  for (const t of takes) recs.push(await record(b, t));
  await b.close();
  const font = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
  const txt = (t) => `drawtext=fontfile=${font}:text='${t}':x=16:y=h-50:fontsize=26:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=8`;
  const args = ['-loglevel', 'error', '-y'];
  recs.forEach((r) => args.push('-framerate', String(FPS), '-i', path.join(r.dir, '%04d.png')));
  const parts = recs.map((r, i) => `[${i}:v]${txt(LABEL[r.take])},setsar=1[v${i}]`);
  const slow = recs.find((r) => r.take === slowTake);
  const labels = recs.map((_, i) => `[v${i}]`);
  if (slow) { args.push('-framerate', String(FPS), '-i', path.join(slow.dir, '%04d.png')); parts.push(`[${recs.length}:v]${txt(LABEL[slow.take] + ' - quarter speed')},trim=end=1.6,setpts=4*PTS,setsar=1[vs]`); labels.push('[vs]'); }
  const fc = [...parts, `${labels.join('')}concat=n=${labels.length}:v=1:a=0,format=yuv420p[out]`].join(';');
  execFileSync('ffmpeg', [...args, '-filter_complex', fc, '-map', '[out]', '-r', String(FPS), '-c:v', 'libx264', '-crf', '24', '-preset', 'slow', '-movflags', '+faststart', OUT]);
  console.log('wrote', OUT);
})();
