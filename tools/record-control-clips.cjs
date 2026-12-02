// Records the controls-help clips (public/controls/*.mp4). Run `npm run dev -- --port 5179` first, then:
//   node tools/record-control-clips.cjs            (all clips)
//   node tools/record-control-clips.cjs aim shoot  (just these)
//
// Plays a practice session on the Firing Range, the map every Blitz starts on. The page's clock is
// faked and stepped one 30 fps frame at a time with a screenshot after each, so the clips come out
// smooth even where WebGL renders at a few frames a second (a headless cloud box). Each clip is cropped
// 800x450 around the action and scaled to 480x270 H.264.
//
// The practice sandbox counts 3 HP; the clips should look like Blitz (one shot kills, no HP pips over
// heads), so the pips and the sandbox panel are hidden and the dummy has 1 HP.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const OUT = path.join(__dirname, '..', 'public', 'controls');
const TMP = path.join(__dirname, '..', 'raw-clips');
const FPS = 30, FRAME = 1000 / FPS;
const only = process.argv.slice(2);

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => { Element.prototype.requestPointerLock = function () { return Promise.resolve(); }; });
  const page = await ctx.newPage();
  await page.clock.install(); await page.clock.pauseAt(Date.now() + 1000); // paused: time moves only in W()
  const mouse = page.mouse, kb = page.keyboard;

  // Time only moves when we say so. `rec` holds the clip being recorded (crop + frame count), if any.
  let rec = null, carry = 0;
  const shot = async () => {
    await page.screenshot({ path: path.join(TMP, rec.name, `${String(rec.n++).padStart(4, '0')}.png`), clip: rec.crop });
  };
  /** Let `ms` of game time pass; while recording, one frame (and screenshot) per 1/30 s. `each(f)` runs before each frame. */
  const W = async (ms, each) => {
    if (!rec) { await page.clock.runFor(ms); return; }
    carry += ms;
    const frames = Math.floor(carry / FRAME + 1e-6); carry -= frames * FRAME;
    for (let f = 0; f < frames; f++) { if (each) await each((f + 1) / frames); await page.clock.runFor(FRAME); await shot(); }
  };
  /** Move the mouse to (x, y) over `ms`, a frame at a time. */
  const glide = async (x, y, ms) => {
    const from = { ...cursor };
    await W(ms, async (t) => { cursor.x = from.x + (x - from.x) * t; cursor.y = from.y + (y - from.y) * t; await mouse.move(cursor.x, cursor.y); });
  };
  const cursor = { x: 640, y: 360 };
  const moveTo = async (x, y) => { cursor.x = x; cursor.y = y; await mouse.move(x, y); };

  await page.goto(process.env.URL || 'http://localhost:5179/');
  await W(1500);
  await page.click('[data-id=practice]'); await W(500);
  await page.evaluate(() => window.__snipe.practiceMap('range')); await W(2500);
  await page.addStyleTag({ content: '.nametag .pips, .sandbox { display: none !important; }' });

  const place = (me, d) => page.evaluate(([me, d]) => {
    const s = window.__snipe.state; s.pickups.length = 0;
    const [p, q] = s.players; p.x = me[0]; p.z = me[1]; q.x = d[0]; q.z = d[1]; p.hp = 3; q.hp = 1; p.invulnTicks = q.invulnTicks = 0;
  }, [me, d]);
  // screen point of a player's body, from its nametag
  const body = (i) => page.evaluate((i) => { const r = document.querySelectorAll('.nametag')[i].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height + 55 }; }, i);
  const crop = (c) => ({ x: Math.round(Math.min(Math.max(c.x - 400, 0), 480)), y: Math.round(Math.min(Math.max(c.y - 225, 0), 270)), width: 800, height: 450 });

  /** Record one clip. `both`: frame the dummy too (centered between the two). */
  const clip = async (name, fn, both = false) => {
    if (only.length && !only.includes(name)) return;
    const me = await body(0), d = await body(1);
    const c = both ? { x: (me.x + d.x) / 2, y: (me.y + d.y) / 2 } : me;
    fs.rmSync(path.join(TMP, name), { recursive: true, force: true }); fs.mkdirSync(path.join(TMP, name), { recursive: true });
    rec = { name, n: 0, crop: crop(c) }; carry = 0;
    await shot();
    await fn();
    const frames = rec.n; rec = null;
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', path.join(TMP, name, '%04d.png'),
      '-vf', 'scale=480:270:flags=lanczos', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '28', '-preset', 'slow',
      '-movflags', '+faststart', path.join(OUT, `${name}.mp4`)]);
    console.log(name, `${(frames / FPS).toFixed(2)} s`);
  };

  /** Nudge the cursor around your body until the aim points at the dummy's middle (the cursor is a projection). */
  const aimAt = async () => {
    const me = await body(0); let m = await body(1);
    for (let k = 0; k < 6; k++) {
      const err = await page.evaluate(() => { const s = window.__snipe.state, p = s.players[0], d = s.players[1]; const b = window.__snipe.aimThrough(p.x, p.z, d.x, d.z); return Math.atan2(Math.sin(p.aim - b), Math.cos(p.aim - b)); });
      if (Math.abs(err) < 0.01) break;
      const vx = m.x - me.x, vy = m.y - me.y, r = -err * 0.8;
      m = { x: me.x + vx * Math.cos(r) - vy * Math.sin(r), y: me.y + vx * Math.sin(r) + vy * Math.cos(r) };
      await glide(m.x, m.y, 66);
    }
  };
  const ME = [-7, 1], DUMMY = [-1, -5];
  const reset = async () => { await place(ME, DUMMY); await moveTo(900, 420); await W(1200); };

  await reset();
  await clip('move', async () => {
    for (const k of ['KeyD', 'KeyS', 'KeyA', 'KeyW']) { await kb.down(k); await W(650); await kb.up(k); }
    await W(250);
  });
  await reset();
  await clip('look', async () => {
    const c = await body(0);
    await moveTo(c.x + 220, c.y);
    await W(2600, async (t) => { const a = t * 2 * Math.PI; await moveTo(c.x + Math.cos(a) * 220, c.y + Math.sin(a) * 160); });
    await W(200);
  });
  await reset();
  await clip('aim', async () => {
    const d = await body(1);
    await glide(d.x - 60, d.y - 80, 300);
    await mouse.down({ button: 'right' }); await W(400);
    await glide(d.x - 30, d.y - 40, 150); await glide(d.x, d.y, 150);
    await kb.down('KeyW'); await W(500); await kb.up('KeyW');
    await W(600); await mouse.up({ button: 'right' }); await W(300);
  }, true);
  await reset();
  await clip('shoot', async () => {
    const d = await body(1);
    await glide(d.x, d.y, 300); await W(200);
    await mouse.down({ button: 'right' }); await W(600);
    await aimAt(); await W(150);
    await mouse.down(); await W(66); await mouse.up();
    await W(1400); await mouse.up({ button: 'right' }); await W(200);
  }, true);
  await reset();
  await clip('sprint', async () => {
    await kb.down('Shift'); await kb.down('KeyD'); await W(800);
    await kb.up('KeyD'); await kb.down('KeyS'); await W(500); await kb.up('KeyS');
    await kb.down('KeyA'); await W(800); await kb.up('KeyA'); await kb.up('Shift'); await W(300);
  });
  await reset();
  await clip('roll', async () => {
    await kb.down('KeyD'); await W(300);
    await kb.press('Space'); await W(900);
    await kb.up('KeyD'); await kb.down('KeyA'); await W(200);
    await kb.press('Space'); await W(900); await kb.up('KeyA'); await W(300);
  });
  await b.close();
  fs.rmSync(TMP, { recursive: true, force: true });
})();
