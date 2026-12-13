// Plays the whole tutorial with mouse + keyboard (default) or a controller: node tools/tutorial/deskrun.cjs [kbm|pad]
// Needs `npx vite --port 5179`. Prints each step; a line starting with !! is a failure. Screenshots land in the current folder.
const { chromium } = require('playwright');
const DEV = process.argv[2] || 'kbm';
const { bank } = require('./lib.cjs');
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 960, height: 540 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  if (DEV === 'pad') await page.addInitScript(() => {
    const pad = { id: 'Fake pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
    window.__pad = pad; navigator.getGamepads = () => [pad, null, null, null];
    window.__btn = (i, on) => { pad.buttons[i] = { pressed: on, touched: on, value: on ? 1 : 0 }; pad.timestamp = performance.now(); };
  });
  await page.addInitScript(() => { Element.prototype.requestPointerLock = function () { return Promise.resolve(); }; });
  await page.goto('http://localhost:5179/'); await page.waitForTimeout(1500);
  const wait = (ms) => page.waitForTimeout(ms);
  const guard = async () => { for (let i = 0; i < 100; i++) { if (await page.evaluate(() => (window.__snipe.tutorial?.cardT ?? 9) >= 0.9)) return; await wait(100); } };
  const leave = async (name, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const s = await st(); if (!s.step.includes(name)) return true; await wait(100); } console.log('  !! stuck on', name); return false; };
  const st = () => page.evaluate(() => { const s = window.__snipe, p = s.state.players[0], t = s.tutorial; return { step: t ? t.stepId : null, frozen: t ? t.frozen : null, hp: p.hp, streak: p.streak, kills: s.state.stats.kills[0], gren: p.grenadeShots, rail: p.railshotShots, rico: p.ricochetShots, rocket: p.rocketShots, trip: p.tripwireShots, pick: s.state.pickups.length, scheme: document.querySelector('.tut-go span')?.textContent ?? '' }; });
  const log = async (m) => { const s = await st(); console.log(m.padEnd(22), '|', s.step, s.frozen ? '[CARD] ' + s.scheme : '', 'hp', s.hp, 'streak', s.streak, 'kills', s.kills); return s; };
  let n = 0; const snap = (name) => page.screenshot({ path: `${DEV}-${String(++n).padStart(2, '0')}-${name}.png` });
  const tp = (fn, arg) => page.evaluate(fn, arg);
  const btn = async (i, ms = 90) => { await tp(([i]) => window.__btn(i, true), [i]); await wait(ms); await tp(([i]) => window.__btn(i, false), [i]); };
  const axes = (a) => tp((a) => { window.__pad.axes = a; window.__pad.timestamp = performance.now(); }, a);
  const scr = (slot) => tp((slot) => { const s = window.__snipe, t = s.state.players[slot]; const v = s.renderer.worldToScreen(t.x, 1.1, t.z); return v; }, slot);
  const target = () => tp(() => { const s = window.__snipe.state; const t = s.players.find((p) => p.id > 0 && p.hp > 0); return t ? t.id : -1; });
  const closeTo = (d = 2.5) => tp((d) => { const s = window.__snipe.state, me = s.players[0]; const t = s.players.find((p) => p.id > 0 && p.hp > 0); if (t) { me.x = t.x - d; me.z = t.z; } }, d);
  const pointAt = async (slot) => { if (DEV === 'kbm') { const v = await scr(slot); await page.mouse.move(v.x, v.y); await wait(50); } else { // right stick toward target on screen
      const d = await tp((slot) => { const s = window.__snipe, me = s.state.players[0], t = s.state.players[slot]; const a = s.renderer.worldToScreen(me.x, 1.1, me.z), c = s.renderer.worldToScreen(t.x, 1.1, t.z); const dx = c.x - a.x, dy = c.y - a.y, m = Math.hypot(dx, dy) || 1; return [dx / m, dy / m]; }, slot);
      await axes([0, 0, d[0], d[1]]); await wait(120); } };
  const M = { x: 480, y: 270 };
  const fire = async () => { if (DEV === 'kbm') { await page.mouse.down(); await wait(60); await page.mouse.up(); } else await btn(7); };
  const roll = async () => { if (DEV === 'kbm') { await page.keyboard.down('Space'); await wait(60); await page.keyboard.up('Space'); } else await btn(0); };
  const card = async (name) => {
    let s = await st(); if (!s.frozen) { console.log('  !! expected a card at', s.step); return; }
    await snap(name); const before = s.step; await guard();
    // wrong inputs first
    if (DEV === 'kbm') { await roll(); await wait(150); await page.keyboard.press('KeyW'); } else { await btn(7); await wait(150); await btn(4); }
    await wait(250); s = await st(); if (s.step !== before || !s.frozen) console.log('  !! card closed by a non-confirm input', before);
    if (DEV === 'kbm') { if (n % 2) { await page.mouse.move(40, 500); await fire(); } else await page.keyboard.press('Enter'); } else await btn(0);
    await wait(300); s = await st(); if (s.step === before && s.frozen) console.log('  !! card did not close', before);
  };
  await page.click('[data-id=tutorial]'); await wait(3000);
  if (DEV === 'pad') { await btn(4); await wait(300); }
  if (DEV === 'kbm') { await page.mouse.move(480, 270); await page.mouse.down(); await page.mouse.up(); await wait(300); }
  await log('start'); await snap('move');
  if (DEV === 'kbm') { await page.keyboard.down('KeyD'); await leave('Move'); await log('moved'); await snap('sprint'); await page.keyboard.down('ShiftLeft'); await leave('Sprint'); await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyD'); }
  else { await axes([0.6, 0, 0, 0]); await leave('Move'); await log('moved'); await snap('sprint'); await axes([1, 0, 0, 0]); await tp(() => window.__btn(10, true)); await leave('Sprint'); await tp(() => window.__btn(10, false)); await axes([0, 0, 0, 0]); }
  await wait(300); await log('roll step'); await snap('roll'); for (let i = 0; i < 5 && (await st()).step.includes('Roll'); i++) { await roll(); await wait(1500); } await leave('Roll');
  await log('shoot'); await snap('shoot');
  for (let i = 0; i < 12; i++) { if (!(await st()).step.includes('Shoot a dummy')) break; await closeTo(); await wait(150); const t = await target(); if (t < 0) { await wait(500); continue; } await pointAt(t); await fire(); await wait(1400); }
  await leave('Shoot a dummy', 20000); await log('aim'); if ((await st()).step.includes('Shoot a')) { await snap('STUCK'); process.exit(1); } await snap('aim');
  for (let i = 0; i < 30; i++) {
    if (!(await st()).step.includes('Aim')) break;
    await closeTo(3);
    if (DEV === 'kbm') { await pointAt(1); await page.mouse.down({ button: 'right' }); for (let k = 0; k < 6; k++) { await wait(80); await pointAt(1); } await page.mouse.down(); await wait(50); await page.mouse.up(); await wait(100); await page.mouse.up({ button: 'right' }); }
    else { await tp(() => window.__btn(6, true)); for (let k = 0; k < 8; k++) { await pointAt(1); } await btn(7); await wait(100); await tp(() => window.__btn(6, false)); }
    await wait(1300);
  }
  await leave('Aim', 20000); await log('get hot'); await card('gethot');
  await snap('streak');
  const fight = async () => { for (let i = 0; i < 150; i++) { const s = await st(); if (s.frozen) { if (s.step.includes('in a row') && !s.step.includes('kills')) return; await log('  interrupt'); await snap('died'); await guard(); if (DEV === 'kbm') await page.keyboard.press('Enter'); else await btn(0); await wait(300); continue; } if (!s.step.includes('kills in a row')) return; if (s.hp > 0) { await closeTo(); await wait(100); const t = await target(); if (t > 0) { await pointAt(t); await fire(); } } await wait(1100); } console.log('  !! fight timed out'); };
  for (const k of [3, 6, 9]) { await fight(); await wait(2500); await log('after ' + k); await card('tier' + k); }
  await log('lightning'); await snap('lightning');
  for (let i = 0; i < 40; i++) { const s = await st(); if (!s.step.includes('lightning')) break; if (s.frozen) { await guard(); if (DEV === 'kbm') await page.keyboard.press('Enter'); else await btn(0); await wait(300); continue; } await closeTo(4);
    if (DEV === 'kbm') { await page.keyboard.down('KeyA'); await wait(80); await roll(); await wait(200); await page.keyboard.up('KeyA'); } else { await axes([-1, 0, 0, 0]); await wait(80); await roll(); await wait(200); await axes([0, 0, 0, 0]); }
    await wait(1200); }
  await leave('lightning', 8000); await log('after lightning'); await card('powerups');
  const grab = async () => { for (let i = 0; i < 20 && !(await st()).pick; i++) await wait(150); await tp(() => { const s = window.__snipe.state; const k = s.pickups[0]; if (k) { s.players[0].x = k.x - 1.5; s.players[0].z = k.z; } });
    const d = await tp(() => { const s = window.__snipe, me = s.state.players[0]; const a = s.renderer.worldToScreen(me.x, 0, me.z), c = s.renderer.worldToScreen(me.x + 1, 0, me.z); return [c.x - a.x, c.y - a.y]; });
    if (DEV === 'kbm') { const keys = [d[0] > 0 ? 'KeyD' : 'KeyA', d[1] > 0 ? 'KeyS' : 'KeyW']; for (const k of keys) await page.keyboard.down(k); await wait(900); for (const k of keys) await page.keyboard.up(k); }
    else { const m = Math.hypot(d[0], d[1]); await axes([d[0] / m * 0.7, d[1] / m * 0.7, 0, 0]); await wait(900); await axes([0, 0, 0, 0]); }
    await wait(600); };
  await log('grab shield'); await snap('grab-shield'); await grab(); await leave('Grab', 8000); await log('grabbed'); await card('shield');
  await log('take hit'); await leave('Take the hit', 60000); await log('after hit');
  for (const kind of ['rail', 'gren', 'rocket', 'rico', 'trip']) {
    await wait(300); await log('grab ' + kind); await grab(); await leave('Grab', 8000); await log('grabbed'); await card('card-' + kind); await log('use ' + kind); await snap('use-' + kind);
    for (let i = 0; i < 10; i++) { const s = await st(); if (!s.step.includes('Kill the dummy')) break; if (s.pick && s[kind] === 0) { await grab(); continue; }
      if (kind === 'rico') { // Aim at the wall beside the dummy so the shot comes off it
        await wait(200); let q = await bank(page); console.log('  bank from where you stand:', q.found ? q.window.toFixed(1) + ' deg window' : '!! NONE'); if (!q.alive) { await wait(800); continue; }
        if (DEV === 'kbm') { const m = { x: q.to.x, y: q.to.y }; await page.mouse.move(m.x, m.y); await page.mouse.down({ button: 'right' }); await wait(900);
          for (let k = 0; k < 25; k++) { q = await bank(page); if (Math.abs(q.err) < 0.006) break; m.x += (q.to.x - q.at.x) * 0.6; m.y += (q.to.y - q.at.y) * 0.6; await page.mouse.move(m.x, m.y); await wait(90); } // (steer by the laser, as a player does by the dots)
          await snap('ricochet-dots'); await fire(); await wait(150); await page.mouse.up({ button: 'right' }); }
        else { await tp(() => window.__btn(6, true)); let ang = Math.atan2(q.to.y - q.me.y, q.to.x - q.me.x);
          for (let k = 0; k < 30; k++) { await axes([0, 0, Math.cos(ang), Math.sin(ang)]); await wait(120); q = await bank(page); if (Math.abs(q.err) < 0.006) break; const cur = Math.atan2(q.at.y - q.me.y, q.at.x - q.me.x), want = Math.atan2(q.to.y - q.me.y, q.to.x - q.me.x); let d = want - cur; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; ang += d * 0.7; }
          await snap('ricochet-dots'); await btn(7); await wait(150); await tp(() => window.__btn(6, false)); await axes([0, 0, 0, 0]); }
        await wait(2600); continue; }
      if (kind === 'trip') { await tp(() => { const s = window.__snipe.state, me = s.players[0], h = s.arena.spawns[1]; me.x = h.x - 7; me.z = h.z; }); await wait(300);
        if (DEV === 'kbm') { const v = await tp(() => { const s = window.__snipe, me = s.state.players[0]; return s.renderer.worldToScreen(me.x + 8, 1.1, me.z); }); await page.mouse.move(v.x, v.y); await wait(100); } else { const d = await tp(() => { const s = window.__snipe, me = s.state.players[0]; const o = s.renderer.worldToScreen(me.x, 1.1, me.z), c = s.renderer.worldToScreen(me.x + 8, 1.1, me.z); const m = Math.hypot(c.x - o.x, c.y - o.y); return [(c.x - o.x) / m, (c.y - o.y) / m]; }); await axes([0, 0, d[0], d[1]]); await wait(150); }
        // Tripwire strings its wire only from an aimed shot (2026-12-13): hold Aim, then shoot.
        if (DEV === 'kbm') { await page.mouse.down({ button: 'right' }); await wait(800); await fire(); await wait(150); await page.mouse.up({ button: 'right' }); }
        else { await tp(() => window.__btn(6, true)); await wait(800); await btn(7); await wait(150); await tp(() => window.__btn(6, false)); }
        await wait(4000); continue; }
      await closeTo(kind === 'gren' ? 6 : 3); await wait(150); await pointAt(1);
      if (kind === 'rail' || kind === 'rocket') { if (DEV === 'kbm') { await page.mouse.down({ button: 'right' }); await wait(1700); await pointAt(1); await page.mouse.down(); await wait(60); await page.mouse.up(); await wait(100); await page.mouse.up({ button: 'right' }); } else { await tp(() => window.__btn(6, true)); await wait(1700); await pointAt(1); await btn(7); await wait(100); await tp(() => window.__btn(6, false)); } await wait(1500); }
      else { await fire(); await wait(2600); } }
    await leave('Kill the dummy', 8000);
  }
  await log('end'); await card('ready'); await wait(800);
  console.log('tutorial gone:', await tp(() => !window.__snipe.tutorial), 'seen:', await tp(() => localStorage.getItem('snipefight:tutorial')));
  await b.close();
})();
