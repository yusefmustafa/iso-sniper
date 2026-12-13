// Records the kill "+1" and kill punch (F2 'Kill +1', 'Kill punch'): a rifle kill on the Firing Range dummy,
// before (both off) and after (both on), then the after take at quarter speed.
// Run `npm run dev -- --port 5179` first, then: node tools/kill-pop-clip.cjs [out.mp4]
// Env TAKES=after,before (default), DEATH=pop|ragdoll|explode, EXTRA=n (n more kills 0.5 s apart: +1 -> +(n+1); DOUBLE=1 = EXTRA=1).
// The page clock is faked and stepped one 60 fps frame at a time (true speed even with slow WebGL).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const FPS = 60, FRAME = 1000 / FPS;
const OUT = process.argv[2] || path.join(__dirname, '..', 'raw-clips', 'kill-pop.mp4');
const TMP = path.join(__dirname, '..', 'raw-clips', 'kill-pop');
const MARKERS = ['execute', 'cod', 'titan'];
const FLAIRS = ['pillar', 'halo', 'fountain', 'ripple'];
const LOOKS = ['skull', 'shatter', 'medal', 'glitch', 'chevrons', 'lock', 'snap', 'reticle', 'hitmarker', 'ring', 'plus'];
const LABEL = { pillar: 'Killer flair: Pillar', halo: 'Killer flair: Halo', fountain: 'Killer flair: Fountain', ripple: 'Killer flair: Ripple', execute: 'Hitmarker: Execute', cod: 'Hitmarker: CoD', titan: 'Hitmarker: Titanfall',  after: 'Kill +1 and Kill punch', before: 'Before (ragdoll only)', skull: 'Skull', shatter: 'Shatter', medal: 'Medal', glitch: 'Glitch', chevrons: 'Chevrons', lock: 'Lock (no number)', snap: 'Snap (no number)', reticle: 'Reticle (smaller)', hitmarker: 'Hitmarker', ring: 'Ring', plus: '+1 (old)' };

async function record(b, take, setup) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript((s) => {
    Element.prototype.requestPointerLock = function () { return Promise.resolve(); };
    localStorage.setItem('snipefight:tutorial', 'done'); localStorage.setItem('snipefight:name', 'Tester');
    localStorage.setItem('snipefight:settings:v16', JSON.stringify(s));
  }, { deathStyle: process.env.DEATH || 'pop', killPop: take === 'before' ? 'off' : 'all', killPunch: take === 'before' ? 'off' : 'on', ...(LOOKS.includes(take) ? { killPopStyle: take, killMarker: 'off' } : {}), ...(MARKERS.includes(take) ? { killMarker: take, killPopStyle: 'off', killerFlair: 'off' } : {}), ...(FLAIRS.includes(take) ? { killerFlair: take, killMarker: 'execute', killPopStyle: 'off' } : {}), hipV: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.clock.install(); await page.clock.pauseAt(Date.now() + 1000);
  const dir = path.join(TMP, take); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  let n = 0, crop = null;
  // CSS animations run on the real clock, not the faked one: hold each one and step it a frame at a time too.
  const stepCss = () => page.evaluate((f) => { for (const a of document.getAnimations()) { if (!a.__stepped) { a.__stepped = true; a.pause(); a.currentTime = 0; } else a.currentTime = (a.currentTime ?? 0) + f; } }, FRAME);
  const W = async (ms, rec) => { for (let i = 0; i < Math.round(ms / FRAME); i++) { await page.clock.runFor(FRAME); await stepCss(); if (rec) await page.screenshot({ path: path.join(dir, `${String(n++).padStart(4, '0')}.png`), clip: crop }); } };
  await page.goto(process.env.URL || 'http://localhost:5179/');
  await W(1500);
  await page.click('[data-id=practice]'); await W(500);
  await page.evaluate(() => window.__snipe.practiceMap('range')); await W(2500);
  await page.addStyleTag({ content: '.nametag .pips, .sandbox { display: none !important; }' });
  await page.evaluate((s) => { const st = window.__snipe.state; st.pickups.length = 0; const [p, q] = st.players; p.x = s.px; p.z = s.pz; q.x = s.qx; q.z = s.qz; p.hp = 3; q.hp = 1; p.invulnTicks = q.invulnTicks = 0; }, setup);
  await W(800);
  const body = (i) => page.evaluate((i) => { const r = document.querySelectorAll('.nametag')[i].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height + 55 }; }, i);
  const me = await body(0), d = await body(1);
  const cx = (me.x + d.x) / 2, cy = (me.y + d.y) / 2 - 40; // both players and the +1 over the shooter
  crop = { x: Math.round(Math.min(Math.max(cx - 400, 0), 1280 - 800)), y: Math.round(Math.min(Math.max(cy - 225, 0), 720 - 450)), width: 800, height: 450 };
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
  await page.mouse.down(); await W(33, true); await page.mouse.up();
  // DOUBLE=1: a second kill counted 0.5 s later (the count bumped directly) shows the +1 stacking to +2.
  // EXTRA=n: n more kills counted 0.5 s apart (the count bumped directly), so it stacks to +(n+1).
  const extra = Number(process.env.EXTRA ?? (process.env.DOUBLE ? 1 : 0));
  if (extra && take !== 'before') { for (let k = 0; k < extra; k++) { await W(500, true); await page.evaluate(() => { window.__snipe.state.stats.kills[0]++; }); } await W(1500, true); }
  else await W(1900, true);
  const k1 = await page.evaluate(() => window.__snipe.state.stats.kills[0]);
  await ctx.close();
  console.log(take, 'kills', k1 - k0, 'frames', n);
  return { dir, take, frames: n };
}

(async () => {
  const takes = (process.env.TAKES || 'after,before').split(',');
  const setup = { px: Number(process.env.PX ?? -6), pz: Number(process.env.PZ ?? 1), qx: Number(process.env.QX ?? -1), qz: Number(process.env.QZ ?? -3) };
  const b = await chromium.launch();
  const recs = [];
  for (const t of takes) recs.push(await record(b, t, setup));
  await b.close();
  const font = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
  const txt = (t) => `drawtext=fontfile=${font}:text='${t}':x=16:y=14:fontsize=24:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=8`;
  const args = ['-loglevel', 'error', '-y'];
  recs.forEach((r) => args.push('-framerate', String(FPS), '-i', path.join(r.dir, '%04d.png')));
  // Each take at real speed, then the default take again at quarter speed.
  const parts = recs.map((r, i) => `[${i}:v]${txt(LABEL[r.take])},setsar=1[v${i}]`);
  const slow = `[${recs.length}:v]${txt(LABEL[recs[0].take] + ' - quarter speed')},setpts=4*PTS,setsar=1[vs]`;
  args.push('-framerate', String(FPS), '-i', path.join(recs[0].dir, '%04d.png'));
  const fc = [...parts, slow, `${recs.map((_, i) => `[v${i}]`).join('')}[vs]concat=n=${recs.length + 1}:v=1:a=0,format=yuv420p[out]`].join(';');
  execFileSync('ffmpeg', [...args, '-filter_complex', fc, '-map', '[out]', '-r', String(FPS), '-c:v', 'libx264', '-crf', '24', '-preset', 'slow', '-movflags', '+faststart', OUT]);
  console.log('wrote', OUT);
})();
