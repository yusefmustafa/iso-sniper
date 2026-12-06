// The Locker's skin cards, one per skin per color: node tools/skin-thumbs.cjs [poselab url] [first color index]  (needs `npx vite` running)
// -> public/skins/<id>-<color index>.webp
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const url = process.argv[2] || 'http://localhost:5173/poselab.html';
const skins = process.argv.slice(4).length ? process.argv.slice(4) : ['raptor', 'static', 'bramble', 'hollow', 'trench', 'cowboy', 'santa', 'wizard', 'fishbowl', 'farmer', 'dino', 'alien', 'ratking'];
const colors = [0xe8202a, 0x2fb4e0, 0x5cb848, 0xe05cbc, 0xe8c040, 0x9278e8, 0x26c49c, 0xd8dce4, 0xe8782f]; // src/colors.ts PALETTE hex
const first = Number(process.argv[3] || 0);
(async () => {
  fs.mkdirSync('public/skins', { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const pg = await b.newPage({ viewport: { width: 320, height: 400 } });
  pg.on('pageerror', (e) => console.log('ERR', e.message));
  await pg.goto(url);
  await pg.waitForFunction(() => window.labReady, null, { timeout: 120000 });
  const pngs = [];
  for (const s of skins) for (const [ci, c] of colors.entries()) {
    if (ci < first) continue;
    // Three-quarter front, rifle held across, head to knees.
    await pg.evaluate(([s, c]) => { lab.thumb(); lab.char.recolor(c); lab.char.wear(s); lab.reset(0, 0, -1.0); lab.aimCam([4.6, 2.3, -2.2], [0.05, 1.22, 0.05], 17); lab.run(30, {}); }, [s, c]);
    const png = `/tmp/skin-${s}-${ci}.png`;
    await pg.screenshot({ path: png, omitBackground: true });
    pngs.push([png, `public/skins/${s}-${ci}.webp`]);
  }
  await b.close();
  execFileSync('python3', ['-c', `import json,sys\nfrom PIL import Image\nfor a,b in json.loads(sys.argv[1]): Image.open(a).resize((160, 200), Image.LANCZOS).save(b, 'WEBP', quality=80, method=6)`, JSON.stringify(pngs)]);
  console.log(pngs.length, 'cards');
})();
