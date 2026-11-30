// Makes the small map pictures the Blitz "Next map" button and map list show (public/maps/<id>.jpg).
// Run the dev server first (npm run dev), then: node tools/map-thumbs.cjs [id ...]
// Each map is shot in Practice with nothing on it, centered on the middle, then shrunk to 320 x 180.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'public', 'maps');
const URL = process.env.URL || 'http://localhost:5173/';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })).newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(URL);
  await p.waitForTimeout(2500);
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : await p.evaluate(() => window.__snipe.mapIds());
  // No HUD, panel or cursor in the picture.
  await p.addStyleTag({ content: 'body > *:not(canvas):not(#game) { visibility: hidden !important; } #game > *:not(canvas) { visibility: hidden !important; }' });
  for (const id of ids) {
    await p.evaluate((m) => window.__snipe.mapThumbSetup(m), id);
    await p.waitForTimeout(6000); // the player's knock-out smoke clears
    const raw = path.join(OUT, `${id}.png`);
    await p.screenshot({ path: raw });
    execFileSync('convert', [raw, '-resize', '320x180', '-quality', '82', path.join(OUT, `${id}.jpg`)]);
    fs.unlinkSync(raw);
    console.log('made', id);
  }
  await b.close();
})();
