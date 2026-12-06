// ROG Ally style check (2026-12-06): a touch screen AND a built-in controller. Pushing the left stick alone must
// move the player and hide the touch controls; a tap on the screen brings them back.
// Run the dev server first (npm run dev), then: node tools/handheld-pad-check.cjs
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true, deviceScaleFactor: 1 });
  // A standard-mapping XInput pad, like the Ally's built-in controls in Gamepad mode.
  await ctx.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
    const pad = { id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons };
    window.__pad = pad;
    navigator.getGamepads = () => [pad, null, null, null];
    try { localStorage.setItem('snipefight:tutorialSeen', '1'); } catch {}
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto((process.env.URL || 'http://localhost:5173/') + '?touch&attract=off');
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.__snipe.practiceMap('yard'));
  await p.waitForTimeout(5000);
  const look = () => p.evaluate(() => {
    const me = window.__snipe.state.players[0];
    return { x: +me.x.toFixed(2), z: +me.z.toFixed(2), touchShown: document.querySelector('.touch')?.classList.contains('on') ?? false };
  });
  const a = await look();
  console.log('start            ', JSON.stringify(a));
  await p.evaluate(() => { window.__pad.axes = [1, 0, 0, 0]; }); // left stick right, no button pressed
  await p.waitForTimeout(1000);
  const bb = await look();
  console.log('stick right 1 s  ', JSON.stringify(bb), 'moved', Math.hypot(bb.x - a.x, bb.z - a.z).toFixed(2), 'm');
  await p.evaluate(() => { window.__pad.axes = [0, 0, 0, 0]; });
  await p.waitForTimeout(300);
  await p.touchscreen.tap(300, 400);
  await p.waitForTimeout(300);
  const c = await look();
  console.log('after a tap      ', JSON.stringify(c));
  const ok = a.touchShown && Math.hypot(bb.x - a.x, bb.z - a.z) > 1 && !bb.touchShown && c.touchShown;
  console.log(ok ? 'PASS' : 'FAIL');
  await b.close();
  process.exit(ok ? 0 : 1);
})();
