// Records the Super Railshot clip frame by frame on a virtual clock (smooth even without a GPU):
// the pickup, a blast through cover, then a target sprinting into the lingering trail.
// Run `npx vite --port 5179` first, then: node tools/record-rail-trail.cjs <outdir>
// Writes <outdir>/f00000.png ... at 30 fps plus marks.json (frame numbers of each shot). Targets keep 3 HP: the beam kills anyway.
const { chromium } = require('playwright');
const fs = require('fs');
const FPS = 30;
(async () => {
  const out = process.argv[2] || 'raw';
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => {
    Element.prototype.requestPointerLock = function () { return Promise.resolve(); };
    // A virtual clock: time only moves when the recorder says so.
    let t = 1000; const q = [];
    performance.now = () => t;
    window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    window.__advance = (ms) => { t += ms; const cbs = q.splice(0); for (const cb of cbs) cb(t); };
  });
  const page = await ctx.newPage();
  await page.goto('http://localhost:5179/');
  const step = (n = 1) => page.evaluate(([n, ms]) => { for (let i = 0; i < n; i++) window.__advance(ms); }, [n, 1000 / FPS]);
  let frame = 0, recording = false;
  const shot = async () => { if (recording) await page.screenshot({ path: `${out}/f${String(frame++).padStart(5, '0')}.png` }); };
  const W = async (ms) => { for (let i = 0; i < Math.round(ms / (1000 / FPS)); i++) { await step(); await shot(); } };
  await step(30);
  await page.click('[data-id=practice]'); await step(30);
  await page.keyboard.press('KeyH'); await step(5);
  const place = (me, d) => page.evaluate(([me, d]) => {
    const s = window.__snipe.state; s.pickups.length = 0;
    const [p, q] = s.players; p.x = me[0]; p.z = me[1]; q.x = d[0]; q.z = d[1]; p.hp = 3; q.hp = 3; p.invulnTicks = q.invulnTicks = 0; p.aim = 0;
    window.__snipe.targetCmds[1] = undefined;
  }, [me, d]);
  const body = (i) => page.evaluate((i) => { const r = document.querySelectorAll('.nametag')[i].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height + 55 }; }, i);
  const mouse = page.mouse;
  // Turn the mouse around the player until the aim points through world point (tx, tz).
  const aimAtPoint = async (tx, tz) => {
    const me = await body(0);
    let m = { x: me.x + 200, y: me.y + 120 };
    await mouse.move(m.x, m.y); await W(34);
    for (let k = 0; k < 12; k++) {
      const err = await page.evaluate(([tx, tz]) => { const s = window.__snipe.state, p = s.players[0]; const b = window.__snipe.aimThrough(p.x, p.z, tx, tz); return Math.atan2(Math.sin(p.aim - b), Math.cos(p.aim - b)); }, [tx, tz]);
      if (Math.abs(err) < 0.005) break;
      const vx = m.x - me.x, vy = m.y - me.y, r = -err * 0.8;
      m = { x: me.x + vx * Math.cos(r) - vy * Math.sin(r), y: me.y + vx * Math.sin(r) + vy * Math.cos(r) };
      await mouse.move(m.x, m.y); await W(34);
    }
  };
  // One small mouse correction toward the aim point (the camera drifts while things move).
  let held = null;
  const nudge = async (tx, tz) => {
    const me = await body(0);
    if (!held) held = { x: me.x + 200, y: me.y + 120 };
    const err = await page.evaluate(([tx, tz]) => { const s = window.__snipe.state, p = s.players[0]; const b = window.__snipe.aimThrough(p.x, p.z, tx, tz); return Math.atan2(Math.sin(p.aim - b), Math.cos(p.aim - b)); }, [tx, tz]);
    const vx = held.x - me.x, vy = held.y - me.y, r = -err * 0.8;
    held = { x: me.x + vx * Math.cos(r) - vy * Math.sin(r), y: me.y + vx * Math.sin(r) + vy * Math.cos(r) };
    await mouse.move(held.x, held.y);
    return err;
  };
  const state = () => page.evaluate(() => { const s = window.__snipe.state, [p, d] = s.players; return `${p.stance} ads=${p.ads} me=${p.x.toFixed(2)},${p.z.toFixed(2)} d=${d.x.toFixed(2)},${d.z.toFixed(2)} dhp=${d.hp} rails=${s.rails.length} rs=${p.railshotShots} kills=${s.stats.kills[0]}`; });
  const aim = async (tx, tz) => { await mouse.down({ button: 'right' }); await aimAtPoint(tx, tz); await W(250); await aimAtPoint(tx, tz); console.log('aimed', await state()); };
  // The Rail Shot: roll toward +X into Aim and keep holding roll, so the kneel charges.
  const charge = async (tx, tz) => {
    await aimAtPoint(tx, tz);
    await page.keyboard.down('KeyD'); await page.keyboard.down('KeyS'); await W(66);
    await page.keyboard.down('Space'); await W(34);
    await mouse.down({ button: 'right' });
    await page.keyboard.up('KeyD'); await page.keyboard.up('KeyS');
    await W(450); await aimAtPoint(tx, tz); await W(350);
    console.log('charged?', await state());
  };
  const release = async () => { await mouse.up({ button: 'right' }); await page.keyboard.up('Space'); };
  const fire = async () => { await mouse.down(); await step(); await shot(); await mouse.up(); };
  const give = () => page.evaluate(() => { window.__snipe.state.players[0].railshotShots = 3; });
  const marks = {};

  // 0) The power-up on its Practice pad: walk onto it.
  await place([-19.3, -2.8], [6, 0]);
  await page.evaluate(() => { window.__snipe.state.pickups = []; });
  await step(4);
  await page.keyboard.press('Digit0'); await step(30); // sandbox reset: the pads come back
  await page.evaluate(() => { const s = window.__snipe.state; s.players[0].x = -19.3; s.players[0].z = -2.8; s.players[1].x = 6; s.players[1].z = 0; });
  await mouse.move(1000, 420); await step(30);
  recording = true;
  marks.pickup = frame;
  await page.keyboard.down('KeyD'); await page.keyboard.down('KeyS'); await W(600); await page.keyboard.up('KeyD'); await page.keyboard.up('KeyS'); await W(1300);
  console.log('after pickup', await state(), await page.evaluate(() => window.__snipe.state.players[0].railshotShots));
  recording = false;

  // 1) Plain Aim stays a normal shot (the wall stops it); the Rail Shot goes straight through the wall into the target.
  await place([-19, 0], [5, 0]); await give(); await mouse.move(900, 360); await step(45);
  recording = true;
  marks.normal = frame;
  await aim(5, 0);
  await fire(); await W(200); await release(); await W(1100);
  console.log('after normal', await state());
  marks.blastStart = frame;
  await charge(5, 0);
  marks.blast = frame;
  await fire(); await W(250); await release(); await W(1450);
  console.log('after blast', await state());
  marks.blastEnd = frame;
  recording = false;

  // 2) Miss on purpose: the target sprints toward the line and runs into it while it still burns.
  await place([-19, 0], [4, -6]); await give(); await mouse.move(900, 360); await step(60);
  recording = true;
  marks.trailStart = frame;
  await charge(4, 0);
  await page.evaluate(() => { window.__snipe.targetCmds[1] = { moveZ: 1, sprint: true }; });
  held = null;
  for (let k = 0; k < 300; k++) { if (await page.evaluate((z) => window.__snipe.state.players[1].z >= z, -2.2)) break; await nudge(4, 0); await step(); await shot(); }
  for (let k = 0; k < 3; k++) await nudge(4, 0);
  console.log('err', await nudge(4, 0));
  console.log('fire at', await state());
  marks.trail = frame;
  await fire();
  for (let k = 0; k < 30; k++) { await step(); await shot(); if (k % 3 === 0) console.log(k, await state()); }
  await page.evaluate(() => { window.__snipe.targetCmds[1] = undefined; });
  await release(); await W(1300);
  marks.trailEnd = frame;
  console.log('after trail', await state());
  fs.writeFileSync(`${out}/marks.json`, JSON.stringify(marks, null, 1));
  await b.close();
})();
