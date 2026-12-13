// Plays the whole tutorial at phone size with real touch events: node tools/tutorial/touchrun.cjs
// Needs `npx vite --port 5179`. Prints each step; a line starting with !! is a failure. Screenshots land in the current folder.
// Positions are set directly (walking is tested on the Move steps); every press that matters is a real touch.
const { open, bank } = require('./lib.cjs');
(async () => {
  const { b, page, T, tapEl, st, wait, center, leave, guard } = await open('touch');
  const log = async (m) => { const s = await st(); console.log(m.padEnd(22), '|', s.step, s.frozen ? '[CARD]' : '', 'hp', s.hp, 'streak', s.streak, 'kills', s.kills); return s; };
  let shot = 0; const snap = (n) => page.screenshot({ path: `touch-${String(++shot).padStart(2, '0')}-${n}.png` });
  const tp = (fn, arg) => page.evaluate(fn, arg);
  // A card: it must be up, ROLL and SHOOT must not close it, a tap on it must.
  const card = async (name) => {
    let s = await st(); if (!s.frozen) { console.log('  !! expected a card at', s.step); return; }
    await snap(name); const before = s.step; await guard();
    await tapEl('.tbtn.roll', 7); await wait(200); await tapEl('.tbtn.fire', 7); await wait(300);
    s = await st(); if (s.step !== before || !s.frozen) console.log('  !! card closed by ROLL/SHOOT', before);
    await page.tap('.tut-card.big [data-tut=next]'); await wait(300);
    s = await st(); if (s.step === before && s.frozen) console.log('  !! card did not close', before);
  };
  const closeTo = (d = 2.5) => tp((d) => { const s = window.__snipe.state, me = s.players[0]; const t = s.players.find((p) => p.id > 0 && p.hp > 0); if (t) { me.x = t.x - d; me.z = t.z; } }, d);

  await page.tap('[data-id=tutorial]'); await wait(3000);
  const f = await center('.tbtn.fire'), a = await center('.tbtn.ads'); // (once the controls are on screen)
  await log('start'); await snap('move');
  await T.down(1, 200, 250); await T.move(1, 230, 250); await leave('Move'); await log('sprint'); await snap('sprint');
  await T.move(1, 290, 250); await leave('Sprint'); await T.up(1);
  await log('roll'); for (let i = 0; i < 5 && (await st()).step.includes('Roll'); i++) { await tapEl('.tbtn.roll', 2); await wait(1500); } await leave('Roll');
  await log('shooting card'); await card('shooting-card');
  await log('switch'); await snap('switch');
  for (let i = 0; i < 6 && (await st()).step.includes('Switch'); i++) { // drag SHOOT toward the dummy that isn't locked, then slide back so it doesn't fire
    const d = await tp(() => { const s = window.__snipe, me = s.state.players[0]; const o = s.state.players.find((p) => p.id > 0 && p.id !== s.lock.target) ?? s.state.players[1];
      const a = s.renderer.worldToScreen(me.x, 1.1, me.z), c = s.renderer.worldToScreen(o.x, 1.1, o.z), m = Math.hypot(c.x - a.x, c.y - a.y); return [(c.x - a.x) / m, (c.y - a.y) / m]; });
    await T.down(3, f.x, f.y); await T.move(3, f.x + d[0] * 55, f.y + d[1] * 55); await wait(900); if (i === 0) await snap('switch-drag'); await T.move(3, f.x, f.y); await wait(200); await T.up(3); await wait(400);
  }
  await leave('Switch'); await log('shoot'); await snap('shoot');
  for (let i = 0; i < 10 && (await st()).step.includes('Shoot a dummy'); i++) { await closeTo(); await wait(200); await tapEl('.tbtn.fire', 3); await wait(1800); }
  await leave('Shoot a dummy'); await log('aim'); await snap('aim');
  for (let i = 0; i < 25 && (await st()).step.includes('Aim'); i++) { // hold AIM, drag the laser onto the dummy, lift
    await closeTo(3); await wait(100);
    const th = { x: a.x, y: a.y }; await T.down(4, th.x, th.y); await wait(500);
    for (let k = 0; k < 8; k++) {
      const q = await tp(() => { const s = window.__snipe, me = s.state.players[0], t = s.state.players[1]; const r = Math.hypot(t.x - me.x, t.z - me.z), W = (x, z) => s.renderer.worldToScreen(x, 1.1, z); return { to: W(t.x, t.z), at: W(me.x + Math.cos(me.aim) * r, me.z + Math.sin(me.aim) * r) }; });
      th.x += (q.to.x - q.at.x) * 0.6; th.y += (q.to.y - q.at.y) * 0.6; await T.move(4, th.x, th.y); await wait(70);
    }
    await T.up(4); await wait(1800);
  }
  await leave('Aim'); await log('get hot'); await card('gethot-card'); await snap('streak-task');
  const confirm = async () => { await guard(); await page.tap('.tut-card.big [data-tut=next]'); await wait(300); };
  const fight = async () => {
    for (let i = 0; i < 200; i++) {
      const s = await st();
      if (s.frozen) { if (!s.step.includes('kills in a row')) return; await log('  you died card'); await snap('died'); await confirm(); continue; }
      if (!s.step.includes('kills in a row')) return;
      if (s.hp > 0) { await closeTo(); await wait(120); await tapEl('.tbtn.fire', 3); }
      await wait(1200);
    }
    console.log('  !! fight timed out');
  };
  for (const k of [3, 6, 9]) { await fight(); await leave('kills in a row'); await log('after ' + k); await card(`tier-${k}-card`); }
  await log('lightning'); await snap('lightning-task');
  for (let i = 0; i < 60; i++) {
    const s = await st(); if (!s.step.includes('lightning')) break;
    if (s.frozen) { await confirm(); continue; }
    await closeTo(4); await T.down(1, 200, 250); await T.move(1, 150, 250); await wait(100); await tapEl('.tbtn.roll', 2); await wait(300); if (i === 0) await snap('lightning-dash'); await T.up(1); await wait(1500);
  }
  await leave('lightning'); await log('power-ups'); await card('powerups-card');
  const grab = async () => { // step onto the pickup with the move stick
    for (let i = 0; i < 30 && !(await st()).pick; i++) await wait(150);
    await tp(() => { const s = window.__snipe.state; const k = s.pickups[0]; if (k) { s.players[0].x = k.x - 1.2; s.players[0].z = k.z; } });
    const d = await tp(() => { const s = window.__snipe, me = s.state.players[0]; const o = s.renderer.worldToScreen(me.x, 0, me.z), c = s.renderer.worldToScreen(me.x + 1, 0, me.z); const m = Math.hypot(c.x - o.x, c.y - o.y); return [(c.x - o.x) / m, (c.y - o.y) / m]; });
    await T.down(1, 200, 250); await T.move(1, 200 + d[0] * 40, 250 + d[1] * 40); await wait(1500); await T.up(1); await wait(300);
  };
  await log('grab shield'); await snap('grab-shield'); await grab(); await leave('Grab the Shield', 10000); await log('shield card'); await card('shield-card');
  await log('take the hit'); await snap('take-hit'); await leave('Take the hit', 90000); await log('after hit');
  for (const [name, field] of [['Railgun', 'rail'], ['Grenades', 'gren'], ['Launcher', 'rocket'], ['Ricochet', 'rico'], ['Tripwire', 'trip']]) {
    await log('grab ' + name); await snap('grab-' + name); await grab(); await leave('Grab the', 10000); await card('card-' + name);
    await log('use ' + name); await snap('use-' + name);
    for (let i = 0; i < 14; i++) {
      const s = await st(); if (!s.step.includes('Kill the dummy')) break;
      if (s.pick && s[field] === 0) { await grab(); continue; }
      if (name === 'Railgun' || name === 'Launcher') { await closeTo(6); await T.down(4, a.x, a.y); await wait(3500); await T.up(4); await wait(2500); }
      else if (name === 'Ricochet') { // a straight tap first (must not count), then hold AIM, drag the laser onto the wall beside the dummy, let go
        if (i === 0) { await closeTo(3); await wait(200); await tapEl('.tbtn.fire', 3); await wait(2500); const c = await page.evaluate(() => document.querySelector('.tut-card').innerText); console.log(c.includes('Direct hits') && (await st()).step.includes('bounce') ? '  ok: a straight hit did not count' : '  !! straight hit: ' + c.replace(/\n+/g, ' | ')); continue; }
        await wait(200); { const q0 = await bank(page); console.log('  bank from where you stand:', q0.found ? q0.window.toFixed(1) + ' deg window' : '!! NONE'); if (!q0.alive) { await wait(800); continue; } }
        const th = { x: a.x, y: a.y }; await T.down(4, th.x, th.y); await wait(500);
        for (let k = 0; k < 25; k++) { const q = await bank(page); if (Math.abs(q.err) < 0.006) break; th.x += (q.to.x - q.at.x) * 0.5; th.y += (q.to.y - q.at.y) * 0.5; await T.move(4, th.x, th.y); await wait(90); }
        await snap('ricochet-dots'); await T.up(4); await wait(2600);
      } else if (name === 'Tripwire') { // stand off to the side of its line and shoot straight ahead: across its path, not at it
        await tp(() => { const s = window.__snipe.state, me = s.players[0], h = s.arena.spawns[1]; me.x = h.x - 7; me.z = h.z; });
        // Aimed shots only (2026-12-13): hold AIM, then lift.
        await wait(300); await T.down(4, a.x, a.y); await wait(900); await T.up(4); await wait(4000);
      } else { await closeTo(6); await wait(150); await tapEl('.tbtn.fire', 3); await wait(3000); }
    }
    await leave('Kill the dummy', 15000);
  }
  await log('end'); await card('ready-card'); await wait(800);
  const s = await st(); console.log(s.step === 'gone' ? 'ok: tutorial finished,' : '!! tutorial still up,', 'saved as', await tp(() => localStorage.getItem('snipefight:tutorial')));
  await b.close();
})();
