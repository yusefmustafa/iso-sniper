// Records the menu background clips (public/reel/<map>.mp4 + public/reel/poster.jpg): bots playing Blitz on each map.
// Run `npx vite --port 5181` first, then:
//   node tools/record-menu-reel.cjs              (every map)
//   node tools/record-menu-reel.cjs range barn   (just these)
// For each map it plays a few seeded games unseen (dev page reel.html), picks the 8 s with the most action
// (kills first, then power-ups, blasts, phases, rolls, shots), replays exactly that stretch and screenshots it at
// 30 fps one frame at a time (smooth even where WebGL runs at a few fps). ffmpeg bakes in the dim and a light blur;
// the menu crossfades from one clip to the next (render/attract.ts). Raw frames stay in $TMPDIR/sf-reel/<map>;
// `ENCODE_ONLY=1` re-encodes them without recording again.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const URL = process.env.URL || 'http://localhost:5181/reel.html';
const OUT = path.join(__dirname, '..', 'public', 'reel');
const TMP = path.join(require('os').tmpdir(), 'sf-reel');
const MAPS = ['range', 'barn', 'forest', 'highway', 'highrise', 'concert', 'ring', 'airport', 'diner', 'slums', 'train', 'skyjack', 'pool'];
const FFA = new Set(['concert', 'airport', 'slums']); // a few four-way free-for-alls among the duels
const FPS = 30, CLIP = 8, SEEDS = 5, SCOUT = 45, W = 960, H = 540;
const WEIGHT = { kill: 10, pickup: 3, blast: 3, phase: 2, shieldBreak: 3, tripped: 3, railWindup: 2, roll: 0.6, shot: 1 };
const only = process.argv.slice(2);

/** The frames in `dir` to public/reel/<map>.mp4 (and the poster, from the Firing Range). */
function encode(map, dir) {
  const vf = 'eq=brightness=-0.04:saturation=0.9,gblur=sigma=1.1,format=yuv420p';
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(dir, '%04d.png'), '-vf', vf,
    '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.0', '-preset', 'slow', '-crf', '28', '-movflags', '+faststart', '-an', path.join(OUT, `${map}.mp4`)]);
  if (map === 'range') { // the still shown at once: the clip's first frame, so the clip takes over seamlessly
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', path.join(dir, '0000.png'), '-vf', 'eq=brightness=-0.04:saturation=0.9,gblur=sigma=1.1', '-q:v', '5', path.join(OUT, 'poster.jpg')]);
  }
  console.log(' wrote', `${map}.mp4`, Math.round(fs.statSync(path.join(OUT, `${map}.mp4`)).size / 1024), 'KB');
}

(async () => {
  if (process.env.ENCODE_ONLY) { for (const m of MAPS.filter((x) => !only.length || only.includes(x))) if (fs.existsSync(path.join(TMP, m))) encode(m, path.join(TMP, m)); return; }
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await page.goto(URL);
  await page.waitForFunction(() => '__reel' in window);
  for (const map of MAPS.filter((m) => !only.length || only.includes(m))) {
    const players = FFA.has(map) ? 4 : 2;
    let best = null;
    for (let s = 0; s < SEEDS; s++) {
      const seed = 1000 + s * 7919 + map.length * 31;
      const { moments, tickRate } = await page.evaluate(([m, sd, n, secs]) => window.__reel.scout(m, sd, n, secs), [map, seed, players, SCOUT]);
      const len = CLIP * tickRate, first = 4.5 * tickRate; // after the countdown, and a moment to get going
      for (let from = first; from + len < SCOUT * tickRate; from += tickRate / 2) {
        let score = 0, kills = 0;
        for (const e of moments) {
          if (e.tick < from || e.tick >= from + len) continue;
          // A kill in the last second gets cut off by the fade, and one in the first second is over before you see it.
          if (e.type === 'eliminated') { if (!e.kill) continue; const t = (e.tick - from) / tickRate; score += t > 1 && t < CLIP - 1.2 ? WEIGHT.kill : 2; kills++; }
          else score += WEIGHT[e.type] ?? 0;
        }
        if (kills && (!best || score > best.score)) best = { score, seed, from, kills, tickRate };
      }
    }
    if (!best) { console.log(map, 'no kills found, skipped'); continue; }
    console.log(map, `seed ${best.seed} from ${(best.from / best.tickRate).toFixed(1)}s, ${best.kills} kills, score ${best.score.toFixed(1)}`);
    await page.evaluate(([m, sd, n]) => window.__reel.scout(m, sd, n, 45), [map, best.seed, players]); // keep its commands
    const lead = 1.5 * best.tickRate; // let the camera settle before the clip starts
    await page.evaluate(([m, sd, n, from]) => window.__reel.start(m, sd, n, from), [map, best.seed, players, best.from - lead]);
    const dir = path.join(TMP, map);
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const per = best.tickRate / FPS;
    for (let f = 0; f < lead / per; f++) await page.evaluate((k) => window.__reel.frame(k), per);
    for (let f = 0; f < CLIP * FPS; f++) {
      await page.evaluate((k) => window.__reel.frame(k), per);
      await page.screenshot({ path: path.join(dir, `${String(f).padStart(4, '0')}.png`) });
    }
    encode(map, dir);
  }
  await b.close();
})();
