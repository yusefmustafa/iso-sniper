// Records vertical (9:16) gameplay for an ad: an offline Blitz game on one map where your slot is played by a
// scripted "hero" (perfect aim, sprints, rolls, Aim shots at range) against BotBrain opponents whose shots are
// thrown wide on purpose, so the hero can run a long kill streak. Recording only: the config tweaks below are
// applied to this page and never saved.
// Run `npx vite --port 5179` first, then:
//   node tools/ad-clip.cjs <outDir>   env: MAP=highrise SEED=7 N=6 SECS=30 ZOOM=13 W=540 H=960 DPR=2 EVERY=1 TWEAKS='{"boltTime":0.45}'
// Writes <outDir>/frames/NNNNN.png (60 fps), <outDir>/log.json (per-frame hero stats + every sound event, for
// tools/ad-audio.cjs). The page clock is faked and stepped one 60 fps frame at a time.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const FPS = 60, FRAME = 1000 / FPS;
const OUT = process.argv[2] || path.join(__dirname, '..', 'raw-clips', 'ad');
const MAP = process.env.MAP || 'highrise', SEED = Number(process.env.SEED || 7), N = Number(process.env.N || 6);
const SECS = Number(process.env.SECS || 30), ZOOM = Number(process.env.ZOOM || 15);
const VW = Number(process.env.W || 540), VH = Number(process.env.H || 960), DPR = Number(process.env.DPR || 2);
const GIVE = JSON.parse(process.env.GIVE || '{}'); // { frame: 'railshot' | 'rocket' }: hand the hero that power-up then
const NOPICKUPS = !!process.env.NOPICKUPS; // clear every power-up off the floor
const EVERY = Number(process.env.EVERY || 1); // screenshot every this many frames (a quick look: 30)
// Footage-only tweaks (the game's defaults are untouched): quicker reload, hipfire without spread that keeps the
// sprint going, streak tiers sooner, foes back quicker, the storm striking more often.
const TWEAKS = {
  boltTime: 0.45, sprintHipfire: 1, hipSpreadDeg: 0, hipMinWidth: 0, hipRange: 0, hipHitTrim: 0,
  hotKills1: 2, hotKills2: 4, hotKills3: 6, stormFirst: 0.6, stormInterval: 1.1, stormJitter: 0.8,
  respawnTime: 0.9, respawnInvulnTime: 0.4, aimInTime: 0.15,
  ...JSON.parse(process.env.TWEAKS || '{}'),
};

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DPR });
  await ctx.addInitScript((st) => {
    Element.prototype.requestPointerLock = function () { return Promise.resolve(); };
    localStorage.setItem('snipefight:tutorial', 'done'); localStorage.setItem('snipefight:name', 'You');
    if (st) localStorage.setItem('snipefight:settings:v16', st); // F2 picks for the footage (SETTINGS='{"killMarker":"off"}')
  }, process.env.SETTINGS || '');
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('console', (m) => { if (m.text().startsWith('AD ')) console.log(m.text()); });
  await page.clock.install(); await page.clock.pauseAt(Date.now() + 1000);
  const FR = path.join(OUT, 'frames');
  fs.rmSync(FR, { recursive: true, force: true }); fs.mkdirSync(FR, { recursive: true });
  let n = 0, f = 0;
  const stepCss = () => page.evaluate((fr) => { for (const a of document.getAnimations()) { if (!a.__stepped) { a.__stepped = true; a.pause(); a.currentTime = 0; } else a.currentTime = (a.currentTime ?? 0) + fr; } }, FRAME);
  const W = async (ms) => { for (let i = 0; i < Math.round(ms / FRAME); i++) { await page.clock.runFor(FRAME); await stepCss(); } };
  await page.goto(process.env.URL || 'http://localhost:5179/');
  await W(1500);
  await page.evaluate(async ({ MAP, SEED, N, TWEAKS, ZOOM, NOPICKUPS }) => {
    const S = window.__snipe;
    const { BotBrain } = await import('/src/bot/brain.ts');
    const { rayToWorld } = await import('/src/sim/arena.ts');
    const { Sfx } = await import('/src/render/audio.ts');
    S.blitzBots(MAP, N, 3, SEED);
    const cfg = S.config;
    window.__adTweak = () => Object.assign(cfg, TWEAKS);
    window.__adTweak();
    // Every sound the game plays, with the frame it played on and where it was placed for the ear.
    const log = window.__adLog = { frames: [], sounds: [] };
    window.__adFrame = 0;
    const play = Sfx.prototype.play;
    Sfx.prototype.play = function (events, view) {
      if (events.length && view) {
        const places = {};
        const v = { me: view.me, seriesDone: view.seriesDone, pos: {}, mine: {}, places };
        S.state.players.forEach((_, i) => { v.pos[i] = view.pos(i); v.mine[i] = view.mine(i); });
        const wrapped = { ...view, place: (x, z) => (places[`${x},${z}`] = view.place(x, z)) };
        log.sounds.push({ f: window.__adFrame, events: JSON.parse(JSON.stringify(events)), view: v });
        // Fill `places` the way play() would ask for it.
        for (const e of events) { const w = Sfx.where ? Sfx.where(e, wrapped) : null; if (w) wrapped.place(w.x, w.z); }
      }
      return play.call(this, events, view);
    };
    // The opponents: ordinary bots, but every shot is thrown wide (a near miss) so the hero survives.
    const foes = new Map();
    const miss = (i) => (i % 2 ? 1 : -1) * (0.22 + 0.04 * i);
    // The hero.
    const H = { strafe: 1, flipAt: 0, rollAt: 0, adsFrom: -1, prevFire: false, prevRoll: false, tgt: -1, vel: {}, last: {}, hold: 0, camX: 0, camZ: 0, camZoom: 16 };
    const clear = (s, p, q) => {
      const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
      return rayToWorld(s.arena, p.x, p.z, dx / d, dz / d, d) >= d - 0.5;
    };
    const hero = () => {
      const s = S.state, p = s.players[0], c = { moveX: 0, moveZ: 0, aim: p.aim, aimActive: true, sprint: false, ads: false, fire: false, roll: false, aimDist: 8 };
      window.__adTweak();
      if (p.hp <= 0 || s.phase !== 'playing') { H.prevFire = H.prevRoll = false; return c; }
      const live = s.players.filter((q) => q.id !== 0 && q.hp > 0);
      if (!live.length) return c;
      const dist = (q) => Math.hypot(q.x - p.x, q.z - p.z);
      const ok = (q) => q.invulnTicks === 0 && q.stance !== 'roll' && clear(s, p, q);
      // Keep a target while it's alive; otherwise the nearest shootable one, else the nearest.
      // A portrait screen is narrow: foes above or below you on screen are cheaper than ones off to the side.
      const a0 = S.toScreen(0, 0), ax = S.toScreen(1, 0), az = S.toScreen(0, 1);
      const hx = ax.x - a0.x, hz = az.x - a0.x, hn = Math.hypot(hx, hz) || 1;
      const cost = (o) => dist(o) + 1.6 * Math.abs(((o.x - p.x) * hx + (o.z - p.z) * hz) / hn);
      let q = s.players[H.tgt];
      if (!q || q.hp <= 0 || q.id === 0) { q = live.filter(ok).sort((a, b) => cost(a) - cost(b))[0] ?? live.sort((a, b) => cost(a) - cost(b))[0]; H.tgt = q.id; }
      const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
      const t = s.tick;
      for (const o of s.players) { const l = H.last[o.id]; if (l) H.vel[o.id] = { x: (o.x - l.x) * 60, z: (o.z - l.z) * 60 }; H.last[o.id] = { x: o.x, z: o.z }; }
      if (t >= H.flipAt) { H.strafe = -H.strafe; H.flipAt = t + 50 + ((t * 7) % 40); }
      // Close in fast when far, circle at mid range, back off when close.
      let mx, mz, sprint = false;
      if (d > 7.5 || !clear(s, p, q)) { mx = ux + -uz * H.strafe * 0.35; mz = uz + ux * H.strafe * 0.35; sprint = true; }
      else if (d < 3.5) { mx = -ux * 0.6 - uz * H.strafe; mz = -uz * 0.6 + ux * H.strafe; }
      else { mx = -uz * H.strafe + ux * 0.25; mz = ux * H.strafe + uz * 0.25; sprint = d > 5.5; }
      // Don't run into the arena's edge: turn back toward the middle.
      const lim = 0.5 * Math.min(s.arena.width, s.arena.depth) - 3;
      if (Math.abs(p.x) > lim || Math.abs(p.z) > lim) { mx += -p.x * 0.3; mz += -p.z * 0.3; }
      const m = Math.hypot(mx, mz) || 1;
      c.moveX = mx / m; c.moveZ = mz / m; c.sprint = sprint;
      c.aim = S.aimThrough(p.x, p.z, q.x, q.z);
      c.aimDist = Math.min(25, d);
      // A power-up given for the footage (GIVE): kneel and fire it at whoever has the most foes around them.
      if (p.railshotShots > 0 || p.rocketShots > 0) {
        const rail = p.railshotShots > 0;
        const crowd = (a) => live.filter((o) => Math.hypot(o.x - a.x, o.z - a.z) < (rail ? 2.5 : 3.5)).length;
        const best = live.filter((o) => rail || clear(s, p, o)).sort((a, b) => crowd(b) - crowd(a) || dist(a) - dist(b))[0] ?? q;
        if (H.adsFrom < 0) H.adsFrom = t;
        c.moveX = c.moveZ = 0; c.sprint = false; c.ads = true;
        H.tgt = best.id;
        const v = H.vel[best.id] ?? { x: 0, z: 0 }, lead = rail ? 0.3 : 0.12 + dist(best) / 32;
        c.aim = S.aimThrough(p.x, p.z, best.x + v.x * lead, best.z + v.z * lead); c.aimDist = Math.min(25, dist(best));
        c.fire = t - H.adsFrom > (rail ? 50 : 40) && (t - H.adsFrom) % 8 === 0;
        if (c.fire) H.hold = 50;
        H.prevFire = c.fire; H.prevRoll = false;
        return c;
      }
      const shootable = ok(q) && p.boltTicks === 0 && p.stance !== 'roll';
      // Long shots: Aim (the laser) first, then fire. Short ones: hipfire on the move.
      if (d > 7.5 && shootable) {
        if (H.adsFrom < 0) H.adsFrom = t;
        c.ads = true; c.sprint = false;
        c.fire = t - H.adsFrom > 13 && !H.prevFire;
      } else {
        H.adsFrom = -1;
        c.fire = shootable && d <= 7.5 && !H.prevFire;
      }
      if (c.fire) H.adsFrom = -1;
      // Once the streak earns Phase dashes (hot tier 2), the hero dashes far more often.
      const dashing = cfg.hotStreak > 0 && cfg.hotDash > 0 && (p.streak ?? 0) >= cfg.hotKills2;
      // A roll every so often, across the line of fire, never while lining up an Aim shot.
      if (!c.ads && t >= H.rollAt && p.stance !== 'roll' && !c.fire && d > 4) { c.roll = !H.prevRoll; if (c.roll) H.rollAt = t + (dashing ? 28 + ((t * 7) % 20) : 70 + ((t * 13) % 50)); }
      H.prevFire = c.fire; H.prevRoll = c.roll;
      return c;
    };
    Object.defineProperty(S.targetCmds, 0, { get: hero, configurable: true, enumerable: true });
    for (let i = 1; i < N; i++) {
      foes.set(i, new BotBrain('hard'));
      Object.defineProperty(S.targetCmds, i, {
        configurable: true, enumerable: true,
        get: () => { const c = foes.get(i).think(S.state, i, cfg); c.aim += miss(i); return c; },
      });
    }
    window.__adCam = (zoom) => {
      const s = S.state, p = s.players[0], q = s.players[H.tgt];
      let x = p.x, z = p.z, want = zoom;
      if (q && q.hp > 0 && Math.hypot(q.x - p.x, q.z - p.z) < 16) {
        // Both in the shot: the middle of the two, zoomed out as far as it takes (within limits).
        x = (p.x + q.x) / 2; z = (p.z + q.z) / 2;
        const A = S.toScreen(p.x, p.z), B = S.toScreen(q.x, q.z), cur = S.renderer.zoom || zoom;
        want = Math.max(zoom, cur * Math.max(Math.abs(A.x - B.x) / (0.7 * innerWidth), Math.abs(A.y - B.y) / (0.55 * innerHeight)));
      }
      if (H.hold > 0) { H.hold--; x = H.camX; z = H.camZ; want = Math.max(want, H.camZoom); } // stay on a blast for a moment
      else { H.camX = x; H.camZ = z; H.camZoom = want; }
      S.renderer.adCam = { x, z, zoom: Math.min(24, want) };
      if (NOPICKUPS) s.pickups.length = 0; // footage without power-ups
      const pl = s.players[0];
      log.frames.push({ tick: s.tick, kills: s.stats.kills[0], streak: pl.streak ?? 0, hp: pl.hp, hitstop: s.hitstop, phase: s.phase });
    };
  }, { MAP, SEED, N, TWEAKS, ZOOM, NOPICKUPS });
  await page.addStyleTag({ content: '.sandbox, .score, .feed, .vol-widget, #hud .nametag ~ .nametag .who-row { display: none !important; }' });
  await W(200);
  const total = Math.round(SECS * FPS);
  for (; f < total; f++) {
    const give = GIVE[f];
    await page.evaluate(({ f, ZOOM, give }) => {
      window.__adFrame = f; window.__adCam(ZOOM);
      if (give) { const p = window.__snipe.state.players[0]; if (give === 'railshot') p.railshotShots = 1; else p.rocketShots = 1; console.log('AD gave ' + give + ' at ' + f); }
    }, { f, ZOOM, give });
    await page.clock.runFor(FRAME); await stepCss();
    if (f % EVERY === 0) await page.screenshot({ path: path.join(FR, `${String(n++).padStart(5, '0')}.png`) });
    if (f % 300 === 0) console.log('frame', f, await page.evaluate(() => JSON.stringify(window.__adLog.frames.at(-1))));
  }
  const log = await page.evaluate(() => window.__adLog);
  fs.writeFileSync(path.join(OUT, 'log.json'), JSON.stringify({ fps: FPS, every: EVERY, map: MAP, seed: SEED, tweaks: TWEAKS, ...log }));
  console.log('kills', log.frames.at(-1)?.kills, 'frames', n);
  await b.close();
})();
