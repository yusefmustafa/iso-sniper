/**
 * Aim race: a desktop (mouse) client against an iPhone-sized touch client in a real online match
 * (WebRTC through the local relay). Measures how fast each one's Aim laser swings onto the other
 * player and how well it stays on them while they move.
 *
 *   npx vite --port 5179              # terminal 1 (dev build: window.__snipe)
 *   node tools/nostr-relay.cjs        # terminal 2
 *   node tools/aim-race.cjs           # terminal 3
 *
 * Env: TOGGLES='{"touchAimSpeed":"fast"}' (F2 settings for the phone), MOUSE_PX_S, THUMB_PX_S, REACH, OUT=file.json
 *
 * Both hands are the same simple "human", run inside each page (Playwright round trips are far too
 * slow with two software-rendered games): move the input toward the target at a capped speed and
 * slow down on arrival (closing K = 12 of the gap per second, about a human's correction speed). Mouse: cursor speed cap MOUSE_PX_S (default 2500 px/s). Thumb: speed cap
 * THUMB_PX_S (default 700 px/s), and it can only reach REACH px (default 170) from where it landed
 * on AIM, on screen: a lift fires, so it can't pick up and go again. Events go through the game's
 * real input code (mousemove on window, pointer events on the AIM button). JITTER=px shakes the
 * thumb (a slow 10 Hz wobble) by up to that much around where it means to be (the mouse by MOUSE_JITTER of that, 0.5).
 */
const { chromium } = require('playwright');

/** The front screen's name: the plate's name button opens a dialog (the invite and room screens still have input.name). */
const setMenuName = async (p, name) => { await p.click('.name-btn'); await p.fill('.name-field', name); await p.click('.name-dialog [data-ok]'); };
const BASE = process.env.URL || 'http://localhost:5179/';
const OPTS = { mousePxS: +(process.env.MOUSE_PX_S || 2500), thumbPxS: +(process.env.THUMB_PX_S || 700), reach: +(process.env.REACH || 170), k: +(process.env.K || 12), jitter: +(process.env.JITTER || 0), mouseJitter: +(process.env.MOUSE_JITTER || 0.5) };
const TOGGLES = JSON.parse(process.env.TOGGLES || '{}');
const log = (m) => { if (process.env.VERBOSE) console.log(new Date().toISOString().slice(11, 19), m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Installed in both pages.
function raceLib(opts) {
  const deg = (r) => (r * 180) / Math.PI;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const probe = () => {
    const S = window.__snipe, I = window.__iso, st = S.state, me = I.session ? I.session.local : 0;
    const p = st.players[me], o = st.players[1 - me], R = S.renderer;
    const dist = Math.hypot(o.x - p.x, o.z - p.z);
    const want = S.aimThrough(p.x, p.z, o.x, o.z);
    const err = Math.atan2(Math.sin(p.aim - want), Math.cos(p.aim - want));
    return { me, p, o, dist, want, err, on: Math.abs(Math.sin(err)) * dist < 0.4 && Math.abs(err) < Math.PI / 2,
      chest: R.worldToScreen(o.x, 1.2, o.z), foot: R.worldToScreen(o.x, 0, o.z),
      aimPt: R.worldToScreen(p.x + Math.cos(p.aim) * dist, 0, p.z + Math.sin(p.aim) * dist),
      pointAt: (ang, d, y) => R.worldToScreen(p.x + Math.cos(ang) * d, y, p.z + Math.sin(ang) * d),
      gain: I.touch ? I.touch.aimGain * I.settings.aimSensitivity : 1 };
  };
  const isTouch = !!document.querySelector('.touch.on');
  const btnEl = () => document.querySelector('.tbtn.ads');
  const canvas = () => document.querySelector('canvas');
  const ptr = (el, type, id, x, y) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: id === 33 }));
  let mouse = { x: innerWidth / 2, y: innerHeight / 2 };
  const mmove = (x, y) => { mouse = { x, y }; window.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y, bubbles: true })); };
  const rdown = () => canvas().dispatchEvent(new MouseEvent('mousedown', { button: 2, buttons: 2, clientX: mouse.x, clientY: mouse.y, bubbles: true, cancelable: true }));
  const rup = () => window.dispatchEvent(new MouseEvent('mouseup', { button: 2, buttons: 0, bubbles: true }));
  let thumb = null, home = null;
  const aimDown = () => { const r = btnEl().getBoundingClientRect(); home = { x: r.x + r.width / 2, y: r.y + r.height / 2 }; thumb = { ...home }; ptr(btnEl(), 'pointerdown', 33, thumb.x, thumb.y); };
  const thumbTo = (x, y) => { thumb = { x, y }; ptr(btnEl(), 'pointermove', 33, x, y); };
  const aimCancel = () => ptr(btnEl(), 'pointercancel', 33, thumb.x, thumb.y);
  const hold = async () => { if (isTouch) aimDown(); else rdown(); await wait(300); };
  const release = () => { if (isTouch) aimCancel(); else rup(); };

  // Hand shake: a slow wobble (new random offset every 100 ms, eased into), like a real thumb's tremor.
  const shake = { x: 0, y: 0, tx: 0, ty: 0, t: 0 };
  const wobble = (now, j) => {
    if (now - shake.t > 100) { shake.t = now; shake.tx = (Math.random() * 2 - 1) * j; shake.ty = (Math.random() * 2 - 1) * j; }
    shake.x += (shake.tx - shake.x) * 0.2; shake.y += (shake.ty - shake.y) * 0.2;
    return shake;
  };
  let sentAt = 0;
  /** Move the input toward the target for `ms`; stop early once on target if `stop`. */
  async function hand(ms, stop) {
    const t0 = performance.now(); let last = t0, travel = 0, blocked = false, n = 0, onN = 0, errSum = 0;
    while (performance.now() - t0 < ms) {
      const s = probe();
      const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
      n++; if (s.on) onN++; errSum += Math.abs(deg(s.err));
      if (stop && s.on) return { ms: Math.round(now - t0), travel: Math.round(travel), blocked, n };
      if (!isTouch) {
        const dx = s.chest.x - mouse.x, dy = s.chest.y - mouse.y, d = Math.hypot(dx, dy);
        const step = Math.min(opts.mousePxS * dt, d * Math.min(1, dt * opts.k));
        if (d > 0.5) { travel += step; mouse = { x: mouse.x + (dx / d) * step, y: mouse.y + (dy / d) * step }; }
        const w = wobble(now, opts.jitter * opts.mouseJitter);
        window.dispatchEvent(new MouseEvent('mousemove', { clientX: mouse.x + w.x, clientY: mouse.y + w.y, bubbles: true }));
      } else {
        // The thumb moves the laser's aim point by about `gain` px per px; head for the target.
        const dx = s.foot.x - s.aimPt.x, dy = s.foot.y - s.aimPt.y, d = Math.hypot(dx, dy);
        const g = Math.max(0.3, s.gain);
        const step = Math.min(opts.thumbPxS * dt, (d / g) * Math.min(1, dt * opts.k));
        if (d > 0.5) {
          let nx = thumb.x + (dx / d) * step, ny = thumb.y + (dy / d) * step;
          const ox = nx - home.x, oy = ny - home.y, r = Math.hypot(ox, oy);
          if (r > opts.reach) { nx = home.x + (ox / r) * opts.reach; ny = home.y + (oy / r) * opts.reach; blocked = true; }
          const cx = Math.min(innerWidth - 6, Math.max(6, nx)), cy = Math.min(innerHeight - 6, Math.max(6, ny));
          if (cx !== nx || cy !== ny) blocked = true;
          nx = cx; ny = cy;
          travel += Math.hypot(nx - thumb.x, ny - thumb.y);
          thumb = { x: nx, y: ny };
        }
        // Touch screens report moves at 60 Hz.
        if (now - sentAt >= 16) { sentAt = now; const w = wobble(now, opts.jitter); ptr(btnEl(), 'pointermove', 33, thumb.x + w.x, thumb.y + w.y); }
      }
      await wait(4);
    }
    return { ms: null, travel: Math.round(travel), blocked, n, on: onN / n, mean: errSum / n };
  }

  window.__race = {
    isTouch,
    info: () => { const s = probe(); return { me: s.me, dist: +s.dist.toFixed(1), gain: s.gain, fps: window.__race.fps }; },
    fps: 0,
    /** Laser `off` degrees to the side of the target (Aim held), then swing back onto it. */
    async flick(off) {
      let s = probe();
      if (!isTouch) { const q = s.pointAt(s.want + (off * Math.PI) / 180, s.dist, 1.2); mmove(q.x, q.y); await wait(100); await hold(); }
      else {
        await hold();
        for (let i = 0; i < 400 && Math.abs(deg(probe().err)) < off; i++) {
          s = probe(); const q = s.pointAt(s.want + (off * Math.PI) / 180, s.dist, 0);
          const dx = q.x - s.aimPt.x, dy = q.y - s.aimPt.y, d = Math.hypot(dx, dy) || 1;
          thumbTo(thumb.x + (dx / d) * 4, thumb.y + (dy / d) * 4); await wait(10);
        }
        // The swing back starts from wherever the thumb now is: give it its reach from here.
        home = { ...thumb };
        await wait(200);
      }
      const start = probe();
      const r = await hand(3000, true);
      release(); await wait(500);
      return { off: +deg(start.err).toFixed(1), dist: +start.dist.toFixed(1), ...r };
    },
    /** Keep the laser on the target for `ms` while it moves. */
    async track(ms) {
      if (!isTouch) { const s = probe(); mmove(s.chest.x, s.chest.y); }
      await hold();
      const r = await hand(ms, false);
      release(); await wait(400);
      return r;
    },
    /** Strafe side to side across the line to the other player (sprinting unless `walk`). */
    async strafe(ms, walk) {
      const t0 = performance.now();
      if (!isTouch) {
        const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
        if (!walk) key('keydown', 'ShiftLeft');
        while (performance.now() - t0 < ms) for (const k of ['KeyW', 'KeyS']) { key('keydown', k); await wait(650); key('keyup', k); }
        key('keyup', 'ShiftLeft');
      } else {
        const z = document.querySelector('.tzone.left'), L = { x: 150, y: 250 };
        ptr(z, 'pointerdown', 34, L.x, L.y);
        while (performance.now() - t0 < ms) for (const dy of [-70, 70]) { ptr(z, 'pointermove', 34, L.x, L.y + (walk ? dy * 0.6 : dy)); await wait(650); }
        ptr(z, 'pointerup', 34, L.x, L.y);
      }
    },
  };
  let frames = 0, ft = performance.now();
  const tick = () => { frames++; const now = performance.now(); if (now - ft > 1000) { window.__race.fps = Math.round((frames * 1000) / (now - ft)); frames = 0; ft = now; } requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
  const desk = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const phoneCtx = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
  await phoneCtx.addInitScript((t) => {
    const k = 'snipefight:settings:v15'; let s = {}; try { s = JSON.parse(localStorage.getItem(k) || '{}'); } catch { /* none */ }
    localStorage.setItem(k, JSON.stringify({ ...s, ...t }));
  }, TOGGLES);
  for (const c of [desk, phoneCtx]) await c.addInitScript(() => {
    Element.prototype.requestPointerLock = function () {};
    // Software WebGL draws two games at 2 fps here, which would make every number about the test
    // machine. Skip the GL draw (camera matrices still update, so screen projection and aim picks
    // are exact); the game loop, input code and netcode run as usual. window.__draw = true draws.
    const iv = setInterval(() => {
      const g = window.__snipe?.renderer?.renderer; if (!g) return; clearInterval(iv);
      const real = g.render.bind(g);
      g.render = (sc, cam) => { if (window.__draw) return real(sc, cam); sc.updateMatrixWorld(); cam.updateMatrixWorld(); };
    }, 50);
  });
  const a = await desk.newPage(), b = await phoneCtx.newPage();
  await a.goto(BASE + '?relay=ws://localhost:7777&debug');
  await setMenuName(a, 'Desk');
  await a.click('button[data-id=create]');
  await a.waitForFunction(() => location.hash.length > 2, null, { timeout: 15000 });
  const roomId = await a.evaluate(() => location.hash.slice(1));
  log('await b.goto('); await b.goto(`${BASE}?relay=ws://localhost:7777&debug&touch#${roomId}`);
  await b.fill('input.name', 'Phone');
  await b.click('button[data-id=join]');
  await a.waitForFunction(() => !document.querySelector('button[data-id=start]').disabled, null, { timeout: 15000 });
  log("await a.click('button[data-id="); await a.click('button[data-id=start]');
  await a.waitForFunction(() => window.__iso.mode === 'online', null, { timeout: 60000 });
  await b.waitForFunction(() => window.__iso.mode === 'online', null, { timeout: 60000 });
  log('await sleep(4500); // countdow'); await sleep(4500); // countdown
  for (const p of [a, b]) await p.evaluate(`(${raceLib})(${JSON.stringify(OPTS)})`);
  await sleep(1500);
  const ia = await a.evaluate(() => window.__race.info()), ib = await b.evaluate(() => window.__race.info());
  console.log(`desk ${JSON.stringify(ia)}  phone ${JSON.stringify(ib)}  toggles ${JSON.stringify(TOGGLES)}  ${JSON.stringify(OPTS)}`);
  if (process.env.SHOTS) { for (const p of [a, b]) await p.evaluate(() => { window.__draw = true; }); await sleep(1500); await a.screenshot({ path: `${process.env.SHOTS}/desk.png` }); await b.screenshot({ path: `${process.env.SHOTS}/phone.png` }); for (const p of [a, b]) await p.evaluate(() => { window.__draw = false; }); }

  const out = { toggles: TOGGLES, opts: OPTS, flick: [], track: {} };
  const row = (r) => `${r.ms === null ? 'NEVER in 3 s' : `${r.ms} ms`}, travel ${r.travel} px${r.blocked ? ', THUMB OUT OF REACH' : ''}`;
  for (const off of (process.env.OFFS || '10,25,45,80').split(',').map(Number)) {
    const m = await a.evaluate((o) => window.__race.flick(o), off);
    const t = await b.evaluate((o) => window.__race.flick(o), off);
    out.flick.push({ off, mouse: m, touch: t });
    console.log(`flick ${off}° (start ${m.off}°/${t.off}°, ${m.dist} m):  mouse ${row(m)}  |  touch ${row(t)}`);
  }
  const trackRow = (r) => `on target ${(r.on * 100).toFixed(0)}%, mean off ${r.mean.toFixed(1)}°, travel ${r.travel} px${r.blocked ? ', THUMB OUT OF REACH' : ''}`;
  // Each tracks the other sprinting side to side.
  let [mt] = await Promise.all([a.evaluate(() => window.__race.track(4000)), b.evaluate(() => window.__race.strafe(4500))]);
  let [, tt] = await Promise.all([a.evaluate(() => window.__race.strafe(4500)), b.evaluate(() => window.__race.track(4000))]);
  out.track.sprint = { mouse: mt, touch: tt };
  console.log(`track sprinting target:  mouse ${trackRow(mt)}  |  touch ${trackRow(tt)}`);
  // Both stand still and hold the laser on each other (precision: does a shaky thumb stay on?).
  [mt, tt] = await Promise.all([a.evaluate(() => window.__race.track(3000)), b.evaluate(() => window.__race.track(3000))]);
  out.track.hold = { mouse: mt, touch: tt };
  console.log(`hold still on a still target:  mouse ${trackRow(mt)}  |  touch ${trackRow(tt)}`);
  // Aim vs Aim: both hold Aim, both walk side to side, both track.
  const duel = (p) => p.evaluate(() => Promise.all([window.__race.track(5000), window.__race.strafe(5000, true)]).then((x) => x[0]));
  [mt, tt] = await Promise.all([duel(a), duel(b)]);
  out.track.aimVsAim = { mouse: mt, touch: tt };
  console.log(`Aim vs Aim (both walking):  mouse ${trackRow(mt)}  |  touch ${trackRow(tt)}`);
  const fa = await a.evaluate(() => window.__race.fps), fb = await b.evaluate(() => window.__race.fps);
  console.log(`fps desk ${fa} phone ${fb}`);
  if (process.env.OUT) require('fs').writeFileSync(process.env.OUT, JSON.stringify(out, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
