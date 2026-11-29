// Records the Rail Shot clip frame by frame on a virtual clock (smooth even without a GPU):
// a direct blast, then a target sprinting into the lingering trail.
// Run `npx vite --port 5179` first, then: node tools/record-rail-trail.cjs <outdir>
// Writes <outdir>/f00000.png ... at 30 fps plus marks.json (frame numbers of each shot). Targets get 1 HP, like Blitz.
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
    const [p, q] = s.players; p.x = me[0]; p.z = me[1]; q.x = d[0]; q.z = d[1]; p.hp = 3; q.hp = 1; p.invulnTicks = q.invulnTicks = 0; p.aim = 0;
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
  const state = () => page.evaluate(() => { const s = window.__snipe.state, [p, d] = s.players; return `${p.stance} ads=${p.ads} me=${p.x.toFixed(2)},${p.z.toFixed(2)} d=${d.x.toFixed(2)},${d.z.toFixed(2)} dhp=${d.hp} rails=${s.rails.length} charged=${s.stats.charged[0]}`; });
  // Aim at the point, roll toward it and keep holding roll: the kneel charges the Rail Shot.
  const charge = async (tx, tz) => {
    await aimAtPoint(tx, tz);
    await page.keyboard.down('KeyD'); await page.keyboard.down('KeyS'); await W(66);
    await page.keyboard.down('Space'); await W(34);
    await mouse.down({ button: 'right' });
    await page.keyboard.up('KeyD'); await page.keyboard.up('KeyS');
    await W(500);
    await aimAtPoint(tx, tz);
    await W(400);
    console.log('charged?', await state());
  };
  const release = async () => { await mouse.up({ button: 'right' }); await page.keyboard.up('Space'); };
  const fire = async () => { await mouse.down(); await step(); await shot(); await mouse.up(); };
  const LANE = 2.5;
  const marks = {};

  // 1) A direct blast down an open lane.
  await place([-15, LANE], [6, LANE]); await mouse.move(900, 360); await step(45);
  recording = true;
  await charge(6, LANE);
  marks.blastStart = 0; marks.blast = frame;
  await fire(); await W(1600); await release();
  console.log('after blast', await state());
  marks.blastEnd = frame;
  recording = false;

  // 2) Miss on purpose: the target sprints toward the lane and runs into the line while it still burns.
  await place([-15, LANE], [3, LANE - 6]); await mouse.move(900, 360); await step(60);
  recording = true;
  marks.trailStart = frame;
  await charge(3, LANE);
  await page.evaluate(() => { window.__snipe.targetCmds[1] = { moveZ: 1, sprint: true }; });
  for (let k = 0; k < 300; k++) { if (await page.evaluate((z) => window.__snipe.state.players[1].z >= z, LANE - 2.2)) break; await step(); await shot(); }
  console.log('fire at', await state());
  marks.trail = frame;
  await fire();
  for (let k = 0; k < 30; k++) { await step(); await shot(); const s = await state(); if (k % 3 === 0) console.log(k, s); }
  await page.evaluate(() => { window.__snipe.targetCmds[1] = undefined; });
  await W(1200); await release(); await W(300);
  marks.trailEnd = frame;
  console.log('after trail', await state());
  fs.writeFileSync(`${out}/marks.json`, JSON.stringify(marks, null, 1));
  await b.close();
})();
