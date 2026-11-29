// Records the controls-help clips (public/controls/*.mp4). Run `npm run dev -- --port 5179` first, then: node tools/record-control-clips.cjs
// Writes raw/*.webm + marks.json; each clip is cropped 800x450 around the player and scaled to 480x270 H.264 with ffmpeg.
// Records one webm with a timeline of clips. Output: video path + marks.json
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: 'raw', size: { width: 1280, height: 720 } } });
  await ctx.addInitScript(() => { Element.prototype.requestPointerLock = function () { return Promise.resolve(); }; });
  const page = await ctx.newPage();
  const t0 = Date.now();
  const now = () => (Date.now() - t0) / 1000;
  const marks = [];
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:5179/');
  await W(1500);
  await page.click('[data-id=practice]'); await W(1500);
  await page.keyboard.press('KeyH');
  const place = (me, d) => page.evaluate(([me, d]) => {
    const s = window.__snipe.state; s.pickups.length = 0;
    const [p, q] = s.players; p.x = me[0]; p.z = me[1]; q.x = d[0]; q.z = d[1]; p.hp = q.hp = 3; p.invulnTicks = q.invulnTicks = 0;
  }, [me, d]);
  // screen point of a player's body, from its nametag
  const body = (i) => page.evaluate((i) => { const r = document.querySelectorAll('.nametag')[i].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height + 55 }; }, i);
  const mouse = page.mouse;
  const glide = async (x, y, ms) => mouse.move(x, y, { steps: Math.max(1, Math.round(ms / 16)) });
  const clip = async (name, fn) => {
    const c = await body(0); const start = now();
    await fn(); const end = now();
    const st = await page.evaluate(() => JSON.stringify(window.__snipe.state.stats));
    marks.push({ name, start, end, cx: c.x, cy: c.y, st });
    console.log(name, start.toFixed(2), end.toFixed(2), c, st);
  };

  const aimAt = async () => {
    let m = await body(1); const me = await body(0);
    await mouse.move(m.x, m.y); await W(120);
    for (let k = 0; k < 6; k++) {
      const err = await page.evaluate(() => { const s = window.__snipe.state, p = s.players[0], d = s.players[1]; const b = window.__snipe.aimThrough(p.x, p.z, d.x, d.z); return Math.atan2(Math.sin(p.aim - b), Math.cos(p.aim - b)); });
      if (Math.abs(err) < 0.01) break;
      const vx = m.x - me.x, vy = m.y - me.y, r = -err * 0.8;
      m = { x: me.x + vx * Math.cos(r) - vy * Math.sin(r), y: me.y + vx * Math.sin(r) + vy * Math.cos(r) };
      await mouse.move(m.x, m.y); await W(90);
    }
  };
  const stance = () => page.evaluate(() => { const s = window.__snipe.state, p = s.players[0], d = s.players[1]; const b = window.__snipe.aimThrough(p.x, p.z, d.x, d.z); return p.stance + ' ads=' + p.ads + ' adsT=' + p.adsTicks + ' err=' + Math.atan2(Math.sin(p.aim - b), Math.cos(p.aim - b)).toFixed(3) + ' me=' + p.x.toFixed(2)+','+p.z.toFixed(2) + ' d=' + d.x.toFixed(2)+','+d.z.toFixed(2)+' dhp='+d.hp; });
  const ME = [-7, 1], DUMMY = [-1, -5];
  const reset = async () => { await place(ME, DUMMY); await mouse.move(900, 420); await W(900); };

  await reset();
  await clip('move', async () => {
    for (const k of ['KeyD', 'KeyS', 'KeyA', 'KeyW']) { await page.keyboard.down(k); await W(650); await page.keyboard.up(k); }
    await W(200);
  });
  await reset();
  await clip('look', async () => {
    const c = await body(0);
    for (let a = 0; a <= 360; a += 15) { await mouse.move(c.x + Math.cos(a * Math.PI / 180) * 220, c.y + Math.sin(a * Math.PI / 180) * 160); }
  });
  await reset();
  await clip('aim', async () => {
    const d = await body(1);
    await mouse.move(d.x - 60, d.y - 80); await W(300);
    await mouse.down({ button: 'right' }); await W(400);
    await mouse.move(d.x - 30, d.y - 40); await W(150); await mouse.move(d.x, d.y);
    await page.keyboard.down('KeyW'); await W(500); await page.keyboard.up('KeyW');
    await W(600); await mouse.up({ button: 'right' }); await W(300);
  });
  await reset();
  await clip('shoot', async () => {
    let d = await body(1);
    await mouse.move(d.x, d.y); await W(500);
    await mouse.down({ button: 'right' }); await W(700);
    await aimAt(); await W(150);
    await mouse.down(); await W(80); await mouse.up();
    await W(1300); await mouse.up({ button: 'right' }); await W(200);
  });
  await reset();
  await clip('sprint', async () => {
    await page.keyboard.down('Shift'); await page.keyboard.down('KeyD'); await W(800);
    await page.keyboard.up('KeyD'); await page.keyboard.down('KeyS'); await W(500); await page.keyboard.up('KeyS');
    await page.keyboard.down('KeyA'); await W(800); await page.keyboard.up('KeyA'); await page.keyboard.up('Shift'); await W(300);
  });
  await reset();
  await clip('roll', async () => {
    await page.keyboard.down('KeyD'); await W(300);
    await page.keyboard.press('Space'); await W(900);
    await page.keyboard.up('KeyD'); await page.keyboard.down('KeyA'); await W(200);
    await page.keyboard.press('Space'); await W(900); await page.keyboard.up('KeyA'); await W(300);
  });
  await place([-10, 4], DUMMY); await mouse.move(900, 420); await W(2400);
  await clip('rail', async () => {
    let d = await body(1);
    await mouse.move(d.x, d.y); await W(300);
    await page.keyboard.down('KeyD'); await W(150);
    await page.keyboard.down('Space'); await W(120); await page.keyboard.up('KeyD');
    await mouse.down({ button: 'right' }); await W(900);
    console.log('rail stance', await stance());
    await aimAt(); await W(200); console.log('rail stance', await stance());
    await mouse.down(); await W(80); await mouse.up(); await W(100); console.log('after', await stance());
    await W(1100); await mouse.up({ button: 'right' }); await page.keyboard.up('Space'); await W(200);
  });
  fs.writeFileSync('marks.json', JSON.stringify(marks, null, 1));
  const v = page.video(); await ctx.close(); console.log(await v.path());
  await b.close();
})();
