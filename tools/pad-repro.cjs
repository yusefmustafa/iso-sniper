// Virtual Xbox controller on the dev build (2026-12-12, yusef: "ADS + Shoot use bumpers", "ADS should have full 360").
// MAPPING=standard (Chrome/Edge, most Firefox) or MAPPING=raw (an Xbox pad over Bluetooth seen raw: A0 B1 X3 Y4 LB6 RB7 L3 13,
// sticks on axes 0,1 / 2,5, triggers on axes 3,4 resting at -1).
// Run the dev server first (npx vite --port 5179), then: node tools/pad-repro.cjs
const { chromium } = require('playwright');
const MAPPING = process.env.MAPPING || 'standard';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript((MAPPING) => {
    const raw = MAPPING === 'raw';
    const buttons = Array.from({ length: raw ? 15 : 17 }, () => ({ pressed: false, touched: false, value: 0 }));
    const pad = { id: raw ? '045e-02e0-Xbox Wireless Controller' : 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', index: 0, connected: true, mapping: raw ? '' : 'standard', timestamp: 0, axes: raw ? [0, 0, 0, -1, -1, 0] : [0, 0, 0, 0], buttons };
    window.__pad = pad; window.__raw = raw;
    navigator.getGamepads = () => [pad, null, null, null];
    try { localStorage.setItem('snipefight:tutorialSeen', '1'); } catch {}
  }, MAPPING);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto((process.env.URL || 'http://localhost:5179/') + '?attract=off');
  await p.waitForFunction(() => window.__snipe?.renderer, null, { timeout: 60000 });
  await p.evaluate(() => { const g = window.__snipe.renderer.renderer; g.render = (sc, cam) => { sc.updateMatrixWorld(); cam.updateMatrixWorld(); }; });
  await p.evaluate(() => window.__snipe.practiceMap('yard'));
  await p.waitForTimeout(3000);
  const out = await p.evaluate(async () => {
    const S = window.__snipe, pad = window.__pad, raw = window.__raw, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const btn = (i, on) => { pad.buttons[i] = { pressed: on, touched: on, value: on ? 1 : 0 }; };
    const B = raw ? { A: 0, LB: 6, RB: 7, L3: 13 } : { A: 0, LB: 4, RB: 5, LT: 6, RT: 7, L3: 10 };
    const trig = (which, on) => { if (raw) pad.axes[which === 'LT' ? 3 : 4] = on ? 1 : -1; else btn(B[which], on); };
    const rs = (x, y) => { if (raw) { pad.axes[2] = x; pad.axes[5] = y; } else { pad.axes[2] = x; pad.axes[3] = y; } };
    btn(0, true); await sleep(60); btn(0, false); await sleep(400);
    const me = () => S.state.players[0], deg = (a) => Math.round(a * 180 / Math.PI);
    const lines = [`active device: ${S.input.active.id}`];
    const cmd = async (label, f) => { await f(true); await sleep(250); const m = me(); lines.push(`${label}: ads=${m.ads ?? m.stance} aim=${deg(m.aim)}`); await f(false); await sleep(250); };
    await cmd('hold LT', (on) => trig('LT', on));
    await cmd('hold LB', (on) => btn(B.LB, on));
    // 360 Aim test: hold LT, point the right stick at 8 screen directions, 0.3 s each.
    trig('LT', true); await sleep(200);
    const rows = [];
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      rs(Math.cos(a), Math.sin(a)); await sleep(300);
      const m = me(), c = S.renderer.worldToScreen(m.x, 1.4, m.z), t = S.renderer.worldToScreen(m.x + Math.cos(m.aim) * 5, 1.4, m.z + Math.sin(m.aim) * 5);
      const onScreen = Math.round((Math.atan2(t.y - c.y, t.x - c.x) * 180) / Math.PI);
      rows.push(`stick ${String(k * 45).padStart(3)} deg on screen -> laser ${String(onScreen).padStart(4)} deg on screen`);
    }
    rs(0, 0); trig('LT', false);
    return lines.concat(rows);
  });
  console.log(`mapping ${MAPPING}\n` + out.join('\n'));
  await b.close();
})();
