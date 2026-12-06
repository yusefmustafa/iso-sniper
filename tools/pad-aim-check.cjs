// Controller Aim check in the real game (2026-12-06): Firing Range, emulated pad. Lock a dummy with the right
// stick, let go, hold LT, then:
//  1. nudge: push the stick halfway toward the dummy on screen for 0.3 s (a "small correction" that should
//     keep the laser on it): how far off the dummy the laser ends up.
//  2. sweep: full push sideways for 0.5 s: how fast the laser turns.
//  3. rest: thumb off the stick 1 s: how much the laser moves.
// Runs both F2 'Pad Aim style' values (point = the old way, speed = new) at 50% and 100% sensitivity.
// Run the dev server first (npm run dev -- --port 5179), then: node tools/pad-aim-check.cjs
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:5179/';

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
  await p.evaluate(() => {
    const g = window.__snipe.renderer.renderer;
    g.render = (sc, cam) => { sc.updateMatrixWorld(); cam.updateMatrixWorld(); };
  });
  await p.evaluate(() => window.__snipe.practiceMap('yard'));
  await p.waitForTimeout(3000);
  for (const style of ['point', 'speed']) for (const sens of [0.5, 1]) {
    const r = await p.evaluate(async ({ style, sens }) => {
      const S = window.__snipe, pad = window.__pad, sleep = (ms) => new Promise((res) => setTimeout(res, ms));
      S.settings.padAimStyle = style; S.setSens(sens);
      S.tw.clearTargets();
      const me = S.state.players[0];
      me.x = -10; me.z = 4;
      S.tw.addDummy({ x: 2, z: 4 }, 'still'); // 12 m to your right in world terms
      await sleep(300);
      const T = S.state.players[1];
      const bearing = () => Math.atan2(T.z - me.z, T.x - me.x);
      const off = () => { const d = me.aim - bearing(); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180 / Math.PI; };
      const screenAng = () => { const a = S.renderer.worldToScreen(me.x, 1, me.z), c = S.renderer.worldToScreen(T.x, 1, T.z); return Math.atan2(c.y - a.y, c.x - a.x); };
      const set = (ang, m) => { pad.axes = [0, 0, Math.cos(ang) * m, Math.sin(ang) * m]; };
      const lt = (on) => { pad.buttons[6] = { pressed: on, touched: on, value: on ? 1 : 0 }; };
      // Lock the dummy (hip), let go.
      set(screenAng(), 1); await sleep(200); pad.axes = [0, 0, 0, 0]; await sleep(200);
      const locked = S.lock.target === 1, hipOff = off();
      lt(true); await sleep(250);
      const startOff = off();
      // 1. nudge toward the dummy on screen
      set(screenAng(), 0.5); let worst = 0; for (let i = 0; i < 18; i++) { await sleep(16); worst = Math.max(worst, off()); }
      pad.axes = [0, 0, 0, 0]; await sleep(150);
      const nudgeEnd = off();
      // 3. rest
      const a0 = me.aim; await sleep(1000); const rest = Math.abs(me.aim - a0) * 180 / Math.PI;
      // 2. sweep: full push 90 deg (on screen) from the dummy
      const s0 = me.aim, t0 = performance.now();
      set(screenAng() - Math.PI / 2, 1); await sleep(500);
      const dt = (performance.now() - t0) / 1000, swept = Math.abs(Math.atan2(Math.sin(me.aim - s0), Math.cos(me.aim - s0))) * 180 / Math.PI;
      pad.axes = [0, 0, 0, 0]; lt(false); await sleep(200);
      return { locked, hipOff: +hipOff.toFixed(1), aimStartOff: +startOff.toFixed(1), nudgeWorst: +worst.toFixed(1), nudgeEnd: +nudgeEnd.toFixed(1), restMove: +rest.toFixed(2), sweepDegPerSec: Math.round(swept / dt) };
    }, { style, sens });
    console.log(`${style.padEnd(5)} ${Math.round(sens * 100)}%: hip lock ${r.locked ? 'on' : 'MISSED'} (${r.hipOff} deg off) | Aim starts ${r.aimStartOff} deg off | half push toward the dummy: worst ${r.nudgeWorst} deg off, ends ${r.nudgeEnd} deg off | thumb off 1 s: moves ${r.restMove} deg | full push sideways: ${r.sweepDegPerSec} deg/s`);
  }
  console.log('(the dummy is 12 m away: it is hit within about 2.1 deg)');
  await b.close();
})();
