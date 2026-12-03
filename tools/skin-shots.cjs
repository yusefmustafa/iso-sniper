// Close-ups of each Locker skin from the pose lab: node tools/skin-shots.cjs [url] [outDir] [cam] [zoom] [skins...]
const { chromium } = require('playwright');
const url = process.argv[2] || 'http://localhost:5179/poselab.html';
const out = process.argv[3] || 'shots/skins';
const cam = process.argv[4] || 'hero';
const zoom = Number(process.argv[5] || 0.75);
const skins = process.argv.slice(6).length ? process.argv.slice(6) : ['raptor', 'cowboy', 'ape', 'hobo', 'santa', 'wizard', 'fishbowl', 'farmer'];
(async () => {
  require('fs').mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const pg = await b.newPage({ viewport: { width: 520, height: 640 } });
  pg.on('pageerror', (e) => console.log('ERR', e.message));
  await pg.goto(url + (url.includes('?') ? '&' : '?') + 'lite');
  await pg.waitForFunction(() => window.labReady, null, { timeout: 120000 });
  for (const s of skins) {
    await pg.evaluate(([s, cam, zoom]) => { lab.char.wear(s); lab.reset(0, 0, 0); lab.setCam(cam, zoom); lab.run(40, {}); }, [s, cam, zoom]);
    await pg.screenshot({ path: `${out}/${s}.png`, timeout: 120000 });
    console.log(s, JSON.stringify(await pg.evaluate(() => labInfo())));
  }
  await b.close();
})();
