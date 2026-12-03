// The Locker's skin cards: node tools/skin-thumbs.cjs [poselab url]  (needs `npx vite` running) -> public/skins/<id>.webp
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const url = process.argv[2] || 'http://localhost:5173/poselab.html';
const skins = ['raptor', 'cowboy', 'ape', 'hobo', 'santa', 'wizard', 'fishbowl', 'farmer'];
(async () => {
  fs.mkdirSync('public/skins', { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const pg = await b.newPage({ viewport: { width: 320, height: 400 } });
  pg.on('pageerror', (e) => console.log('ERR', e.message));
  await pg.goto(url);
  await pg.waitForFunction(() => window.labReady, null, { timeout: 120000 });
  for (const s of skins) {
    // Three-quarter front, rifle held across, the whole body in frame.
    await pg.evaluate((s) => { lab.thumb(); lab.char.wear(s); lab.reset(0, 0, -1.0); lab.aimCam([4.6, 2.3, -2.2], [0.05, 1.22, 0.05], 17); lab.run(40, {}); }, s);
    const png = `/tmp/skin-${s}.png`;
    await pg.screenshot({ path: png, omitBackground: true });
    execFileSync('python3', ['-c', `from PIL import Image; Image.open('${png}').resize((160, 200), Image.LANCZOS).save('public/skins/${s}.webp', 'WEBP', quality=82, method=6)`]);
    console.log(s);
  }
  await b.close();
})();
