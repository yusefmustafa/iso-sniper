// Controller flick-to-target stress test (2026-12-06, yusef on the ROG handheld: "flicking the right stick
// should 100% know which one you want to target").
//
// Practice on the Firing Range with an emulated standard pad. For each layout of still dummies (and the
// range's own sliding pop-up targets) a scripted thumb flicks the right stick toward where a target is ON
// SCREEN (what a person does), with a little thumb error, from no lock and from a lock on every other
// target. It records whether the lock lands on the intended target, how long it takes, and whether it stayed
// on the old target or picked a neighbour.
//
// Run the dev server first (npm run dev -- --port 5179), then: node tools/pad-flick-stress.cjs
//   NOISE=4    thumb error, degrees (sd)        TILT=0.5  how far a "small tilt" pushes the stick
//   REPS=3     noisy flicks per pair            JSON=out.json  dump every trial
const { chromium } = require('playwright');
const fs = require('fs');

const URL = process.env.URL || 'http://localhost:5179/';
const NOISE = +(process.env.NOISE ?? 4);
const TILT = +(process.env.TILT ?? 0.5);
const REPS = +(process.env.REPS ?? 2);

const deg = Math.PI / 180;
/** Layouts: player spot and dummies as [range m, world bearing deg]. */
// (The range's six sliding pop-up targets are always there too, and lockable, like in the real Firing Range.)
const LAYOUTS = [
  { name: '3 dummies 15 deg apart at 10 m', me: { x: -6, z: 6 }, dummies: [[10, 120], [10, 135], [10, 150]] },
  { name: '3 dummies 8 deg apart at 14 m', me: { x: 4, z: 8 }, dummies: [[14, 172], [14, 180], [14, 188]] },
  { name: '3 dummies all around you, 6-15 m', me: { x: -2, z: 2 }, dummies: [[6, 20], [10, 140], [15, 260]] },
  { name: 'Firing Range pop-ups + dummy (from start)', me: null, range: true },
];

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
    const pad = { id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons };
    window.__pad = pad;
    navigator.getGamepads = () => [pad, null, null, null];
    try { localStorage.setItem('snipefight:tutorialSeen', '1'); } catch {}
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(URL + '?attract=off');
  await p.waitForFunction(() => window.__snipe?.renderer, null, { timeout: 60000 });
  // Software GL is slow: skip the draw (camera matrices still update, so screen projection is exact).
  await p.evaluate(() => {
    const g = window.__snipe.renderer.renderer;
    const real = g.render.bind(g);
    g.render = (sc, cam) => { if (window.__draw) return real(sc, cam); sc.updateMatrixWorld(); cam.updateMatrixWorld(); };
  });
  await p.evaluate(() => window.__snipe.practiceMap('yard'));
  await p.waitForTimeout(3000);
  // Make the pad the active device.
  await p.evaluate(async () => { window.__pad.axes = [0, 0, 0.9, 0]; await new Promise((r) => setTimeout(r, 100)); window.__pad.axes = [0, 0, 0, 0]; });
  await p.waitForTimeout(300);

  const all = [];
  for (const L of LAYOUTS) {
    const res = await p.evaluate(async ({ L, NOISE, TILT, REPS, deg }) => {
      const S = window.__snipe, pad = window.__pad;
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      let seed = 12345;
      const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
      const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
      if (L.range) { S.practiceMap('yard'); await sleep(1500); }
      else S.tw.clearTargets();
      const me = S.state.players[0];
      const pin = L.me ?? { x: me.x, z: me.z };
      const place = () => { me.x = pin.x; me.z = pin.z; };
      place();
      if (!L.range) for (const [r, bdeg] of L.dummies) S.tw.addDummy({ x: pin.x + r * Math.cos(bdeg * deg), z: pin.z + r * Math.sin(bdeg * deg) }, 'still');
      await sleep(400);
      // Lock slots: players, then pop-up targets (main.ts lockHook order).
      const slots = () => {
        const out = [];
        S.state.players.forEach((q, i) => { if (i !== 0 && q.hp > 0) out.push({ slot: i, get x() { return S.state.players[i].x; }, get z() { return S.state.players[i].z; } }); });
        const n = S.state.players.length;
        (S.state.sandbox?.targets ?? []).forEach((t, k) => out.push({ slot: n + k, get x() { const u = 0.5 - 0.5 * Math.cos(((S.state.tick + t.offset) / t.period) * Math.PI * 2); return t.ax + (t.bx - t.ax) * u; }, get z() { return t.z; } }));
        return out;
      };
      const targets = slots();
      /** Where target T is on screen from the player, as a stick direction (x right, y down). */
      const screenDir = (T) => {
        const a = S.renderer.worldToScreen(me.x, 1.0, me.z), c = S.renderer.worldToScreen(T.x, 1.0, T.z);
        return Math.atan2(c.y - a.y, c.x - a.x);
      };
      const lockNow = () => S.lock.target;
      const flick = async (T, mag, noise) => {
        const ang = screenDir(T) + noise * deg;
        const steps = [mag * 0.4, mag * 0.8, mag, mag, mag, mag, mag, mag * 0.5, 0];
        const seen = [];
        const t0 = performance.now();
        let first = null;
        for (const m of steps) {
          pad.axes = [0, 0, Math.cos(ang) * m, Math.sin(ang) * m];
          place();
          await sleep(16);
          const l = lockNow();
          if (seen[seen.length - 1] !== l) seen.push(l);
          if (first === null && l === T.slot) first = performance.now() - t0;
        }
        for (let i = 0; i < 8; i++) { place(); await sleep(16); const l = lockNow(); if (seen[seen.length - 1] !== l) seen.push(l); }
        return { first, seen };
      };
      const trials = [];
      for (const B of targets) {
        const starts = [null, ...targets.filter((A) => A !== B)];
        for (const A of starts) {
          for (const kind of ['flick', 'tilt']) {
            const reps = kind === 'flick' ? REPS : 1;
            for (let r = 0; r < reps; r++) {
              // Start state: nothing locked, or locked on A (a clean, exact flick at A).
              S.lock.clear();
              pad.axes = [0, 0, 0, 0]; await sleep(50);
              let pre = null;
              if (A) { await flick(A, 1, 0); pre = lockNow(); }
              const noise = r === 0 && kind === 'flick' ? 0 : gauss() * NOISE;
              const { first, seen } = await flick(B, kind === 'tilt' ? TILT : 1, noise);
              const final = lockNow();
              trials.push({ from: A?.slot ?? null, preOk: A ? pre === A.slot : true, to: B.slot, kind, noise: +noise.toFixed(1), final, ok: final === B.slot, stuck: A ? final === A.slot : false, first, flips: Math.max(0, seen.filter((v, i) => i > 0).length - 1) });
            }
          }
        }
      }
      return { n: targets.length, trials };
    }, { L, NOISE, TILT, REPS, deg });
    const t = res.trials;
    const pct = (f, set = t) => set.length ? `${Math.round((100 * set.filter(f).length) / set.length)}%` : '-';
    const fl = t.filter((x) => x.kind === 'flick'), ti = t.filter((x) => x.kind === 'tilt');
    const clean = fl.filter((x) => x.noise === 0), noisy = fl.filter((x) => x.noise !== 0);
    const switches = fl.filter((x) => x.from !== null);
    const times = fl.filter((x) => x.ok && x.first !== null).map((x) => x.first).sort((a, b) => a - b);
    console.log(`\n${L.name}: ${res.n} lockable targets in all, ${t.length} trials`);
    console.log(`  exact flick hits intended   ${pct((x) => x.ok, clean)}   (thumb dead on, on screen)`);
    console.log(`  noisy flick hits intended   ${pct((x) => x.ok, noisy)}   (thumb error sd ${NOISE} deg)`);
    console.log(`  switch from another lock    ${pct((x) => x.ok, switches)} ok, ${pct((x) => x.stuck, switches)} stuck on old, ${pct((x) => !x.ok && !x.stuck && x.final !== null, switches)} neighbour`);
    console.log(`  small tilt (${TILT}) hits         ${pct((x) => x.ok, ti)}   stuck ${pct((x) => x.stuck, ti.filter((x) => x.from !== null))}`);
    console.log(`  time to lock (median/p90)   ${times.length ? Math.round(times[times.length >> 1]) : '-'} / ${times.length ? Math.round(times[Math.floor(times.length * 0.9)]) : '-'} ms`);
    console.log(`  lock flapped mid-flick      ${pct((x) => x.flips > 0)}`);
    all.push({ layout: L.name, trials: t });
  }
  if (process.env.JSON) fs.writeFileSync(process.env.JSON, JSON.stringify(all, null, 1));
  await b.close();
})();
