// Aim sensitivity on touch. Run `npm run dev -- --port 5179` first, then: node tools/touch-sens-stress.cjs
// Turns the AIM (laser) and HIPFIRE (hip) sticks through the same thumb arc at 100% and at the phone
// default, and checks the aim turned 85% as far. Also checks the Settings slider.
const { chromium } = require('playwright');
const deg = (r) => r * 180 / Math.PI;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
async function run(b, saved) {
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.addInitScript((s) => localStorage.setItem('snipefight:settings:v4', JSON.stringify(s)), saved);
  await page.goto('http://localhost:5179/?touch');
  await page.waitForTimeout(1200); await page.tap('[data-id=practice]'); await page.waitForTimeout(2200);
  const cdp = await ctx.newCDPSession(page);
  const fingers = {};
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: Object.entries(fingers).map(([id, p]) => ({ x: p.x, y: p.y, id: +id })) });
  const down = async (id, x, y) => { fingers[id] = { x, y }; await send('touchStart'); };
  const move = async (id, x, y) => { fingers[id] = { x, y }; await send('touchMove'); };
  const up = async (id) => { delete fingers[id]; await send('touchEnd'); };
  const c = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
  const aim = () => page.evaluate(() => window.__snipe.state.players[0].aim);
  const out = {};
  for (const [name, sel, id] of [['laser', '.tbtn.ads', 3], ['hip', '.tbtn.fire', 4]]) {
    const p = await c(sel);
    await down(id, p.x, p.y);
    const at = (a) => move(id, p.x + Math.cos(a * Math.PI / 180) * 50, p.y + Math.sin(a * Math.PI / 180) * 50);
    await at(200); await page.waitForTimeout(200);
    const a0 = await aim();
    for (let a = 200; a <= 240; a += 2) { await at(a); await page.waitForTimeout(25); }
    await page.waitForTimeout(200);
    const a1 = await aim();
    // drag back to the middle to cancel the shot, then lift
    await move(id, p.x, p.y); await page.waitForTimeout(60); await up(id); await page.waitForTimeout(300);
    out[name] = deg(wrap(a1 - a0));
  }
  await page.keyboard.press('F2'); await page.waitForTimeout(200);
  out.slider = await page.evaluate(() => document.querySelector('.settings-panel .slider output')?.textContent);
  await page.screenshot({ path: `/tmp/sens-${saved.aimSensitivity ?? 'default'}.png` });
  await ctx.close();
  return out;
}
(async () => {
  const b = await chromium.launch();
  let fails = 0; const check = (ok, m) => { if (!ok) fails++; console.log((ok ? 'ok   ' : 'FAIL ') + m); };
  const full = await run(b, { lockOn: 'off', aimSensitivity: 1 });
  const phone = await run(b, { lockOn: 'off' });
  for (const k of ['laser', 'hip']) {
    const r = phone[k] / full[k];
    check(Math.abs(full[k]) > 20 && Math.abs(r - 0.85) < 0.03, `${k}: 40° thumb turn moves the aim ${full[k].toFixed(1)}° at 100%, ${phone[k].toFixed(1)}° at the phone default (x${r.toFixed(3)})`);
  }
  check(full.slider === '100%' && phone.slider === '85%', `slider shows ${full.slider} when saved at 100%, ${phone.slider} on a phone by default`);
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  await b.close();
})();
