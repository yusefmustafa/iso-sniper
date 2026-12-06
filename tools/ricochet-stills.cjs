// Ricochet bounce rules side by side (2026-12-06): the same Aimed shot on the Firing Range under each F2 'Ricochet bounce' rule.
// Run `npx vite --port 5179` first, then: node tools/ricochet-stills.cjs (writes /tmp/rr/<scene>-<rule>.png)
const { chromium } = require('playwright');
const RULES = ['mirror', 'screen', 'right', 'straight', 'snap45', 'bend'];
const SCENES = { shallow: { me: [-5, 6.7], aim: [1, 8.4], dummy: [-17, -10] }, diag: { me: [-5, 2.4], aim: [1, 8.4], dummy: [-17, -10] }, steep: { me: [-2, 1], aim: [0, 8.4], dummy: [-17, -10] } };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => { Element.prototype.requestPointerLock = function () { return Promise.resolve(); }; localStorage.setItem('snipefight:tutorial', 'done'); localStorage.setItem('snipefight:name', 'Tester'); });
  const page = await ctx.newPage(); page.on('pageerror', (e) => console.log('ERR', e.message));
  await page.goto('http://localhost:5179/'); await page.waitForTimeout(3000);
  await page.click('[data-id=practice]'); await page.waitForTimeout(800);
  await page.evaluate(() => window.__snipe.practiceMap('range')); await page.waitForTimeout(2500);
  await page.addStyleTag({ content: '.sandbox, .powerup-hud, .hud-bottom, .nametag { display: none !important; }' });
  for (const [name, sc] of Object.entries(SCENES)) {
    for (const rule of RULES) {
      await page.evaluate(({ sc, rule }) => {
        const S = window.__snipe; S.settings.ricochetRule = rule;
        const s = S.state; s.pickups.length = 0; const [p, q] = s.players;
        p.x = sc.me[0]; p.z = sc.me[1]; p.vx = p.vz = 0; q.x = sc.dummy[0]; q.z = sc.dummy[1]; q.hp = 3;
        p.ricochetShots = 3; p.hp = 3;
      }, { sc, rule });
      await page.waitForTimeout(400);
      const pt = await page.evaluate((a) => window.__snipe.renderer.worldToScreen(a[0], 1.38, a[1]), sc.aim);
      await page.mouse.move(pt.x, pt.y); await page.waitForTimeout(200);
      await page.mouse.down({ button: 'right' }); await page.waitForTimeout(700);
      for (let i = 0; i < 8; i++) { const pt2 = await page.evaluate((a) => window.__snipe.renderer.worldToScreen(a[0], 1.38, a[1]), sc.aim); await page.mouse.move(pt2.x + (i % 2), pt2.y); await page.waitForTimeout(200); }
      const c = await page.evaluate((a) => window.__snipe.renderer.worldToScreen(a[0], 1.38, a[1]), sc.aim);
      const cx = Math.max(0, Math.min(1280 - 760, c.x - 380)), cy = Math.max(0, Math.min(720 - 440, c.y - 260));
      await page.screenshot({ path: `/tmp/rr/${name}-${rule}.png`, clip: { x: cx, y: cy, width: 760, height: 440 } });
      const info = await page.evaluate(() => { const s = window.__snipe.state; const p = s.players[0]; return [p.aim.toFixed(3), p.x.toFixed(2), p.z.toFixed(2)]; });
      console.log(name, rule, info.join(' '), 'want', Math.atan2(sc.aim[1]-sc.me[1], sc.aim[0]-sc.me[0]).toFixed(3));
      await page.mouse.up({ button: 'right' }); await page.waitForTimeout(300);
    }
  }
  await b.close();
})();
