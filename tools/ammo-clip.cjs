// Records each F2 'Ammo look' (2026-12-18; CANCEL=1 also shoots mid-reload): two hip shots, then three more empty the magazine, a roll holds the
// reload back, the reload finishes and the widget fades. Cropped 2x around the player, one take per look, joined.
// Run `npm run dev -- --port 5179` first, then: node tools/ammo-clip.cjs [out.mp4]   (LOOKS=ring,shells,bar,halo)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const FPS = 60, FRAME = 1000 / FPS;
const OUT = process.argv[2] || path.join(__dirname, '..', 'raw-clips', 'ammo-looks.mp4');
const LOOKS = (process.env.LOOKS || 'ring,shells,bar,halo').split(',');
const NAMES = { ring: 'Ring', shells: 'Shells', bar: 'Bar', halo: 'Halo' };

async function take(look, dir) {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript((look) => {
    Element.prototype.requestPointerLock = function () { return Promise.resolve(); };
    localStorage.setItem('snipefight:tutorial', 'done'); localStorage.setItem('snipefight:name', 'Tester');
    localStorage.setItem('snipefight:settings:v16', JSON.stringify({ hipV: 2, ammoLook: look }));
  }, look);
  const page = await ctx.newPage();
  await page.clock.install(); await page.clock.pauseAt(Date.now() + 1000);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  let n = 0;
  const W = async (ms, rec = true) => { for (let i = 0; i < Math.round(ms / FRAME); i++) { await page.clock.runFor(FRAME); if (rec) await page.screenshot({ path: path.join(dir, `${String(n++).padStart(4, '0')}.png`) }); } };
  await page.goto(process.env.URL || 'http://localhost:5179/');
  await W(1500, false);
  await page.click('[data-id=practice]'); await W(500, false);
  await page.evaluate(() => window.__snipe.practiceMap('range')); await W(2500, false);
  await page.addStyleTag({ content: '.sandbox { display: none !important; }' });
  await page.evaluate(() => { const s = window.__snipe.state; s.pickups.length = 0; const [p, q] = s.players; p.x = -2; p.z = 3; q.x = 10; q.z = -6; p.hp = 3; p.invulnTicks = 0; });
  await W(900, false);
  const me = await page.evaluate(() => { const r = document.querySelectorAll('.nametag')[0].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height + 55 }; });
  await page.mouse.move(me.x + 220, me.y + 60); await W(300);
  const shot = async () => { await page.mouse.down(); await W(33); await page.mouse.up(); await W(870); };
  await shot(); await shot(); await W(700);
  await shot(); await shot(); await shot();
  // Rounds load one at a time: wait for two, then shoot (cancels the reload, keeps the rounds).
  if (process.env.CANCEL) { await W(500); await shot(); await shot(); await W(700); }
  await page.keyboard.down('Space'); await W(60); await page.keyboard.up('Space'); await W(900);
  await W(2600);
  await ctx.close(); await b.close();
  return me;
}

(async () => {
  const parts = [];
  for (const look of LOOKS) {
    const dir = path.join(__dirname, '..', 'raw-clips', `ammo-${look}`);
    const me = await take(look, dir);
    const cx = Math.max(0, Math.min(1280 - 640, Math.round(me.x - 320))), cy = Math.max(0, Math.min(720 - 360, Math.round(me.y - 200)));
    const out = path.join(dir, 'take.mp4');
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', path.join(dir, '%04d.png'),
      '-vf', `${process.env.FULL ? '' : `crop=640:360:${cx}:${cy},scale=1280:720:flags=lanczos,`}drawbox=x=0:y=0:w=260:h=64:color=black@0.6:t=fill,drawtext=text='${NAMES[look]}':x=24:y=14:fontsize=40:fontcolor=white,format=yuv420p`,
      '-r', String(FPS), '-c:v', 'libx264', '-crf', '22', '-preset', 'medium', out]);
    parts.push(out); console.log('take', look);
  }
  const list = path.join(__dirname, '..', 'raw-clips', 'ammo-list.txt');
  fs.writeFileSync(list, parts.map((p) => `file '${p}'`).join('\n'));
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', OUT]);
  console.log('wrote', OUT);
})();
