#!/usr/bin/env node
/**
 * Screen recordings of the desktop (Steam) app for review: a walkthrough of every screen, then one
 * Blitz series vs bots played to the final results and highlight reel. Used by desktop-record.yml on a
 * Windows machine; also runs on Linux under xvfb (slowly: no GPU).
 *
 * The app must be running with --remote-debugging-port=PORT (dev flavor). This script drives it over
 * CDP (Playwright), screen-records with ffmpeg (gdigrab on Windows, x11grab on Linux), and taps the
 * game's own audio inside the page (every Web Audio context's output is mirrored into a recorder),
 * then muxes sound + picture. The game's sound can't be captured from the machine itself: CI
 * machines have no sound card.
 *
 *   node tools/desktop-ci/record-tour.cjs --port 9222 --out DIR [--only tour|game] [--grab desktop|:99]
 *
 * Shown on screen by this script (not part of the game): an arrow cursor that follows the scripted
 * mouse, and a caption pill naming the screen. The controller is a virtual Xbox pad (navigator.getGamepads).
 * In the Blitz series the bot brain plays your seat (dev `autopilot`), everything else is the real game.
 */
const { chromium } = require('playwright');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const PORT = Number(opt('port', '9222'));
const OUT = path.resolve(opt('out', 'record-out'));
const ONLY = opt('only', '');
const WIN = process.platform === 'win32';
const MAC = process.platform === 'darwin';
const GRAB = opt('grab', WIN ? 'desktop' : MAC ? 'Capture screen 0' : (process.env.DISPLAY || ':99'));
const FPS = Number(opt('fps', '30'));
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ in-page helpers (before the game loads)
function pageSetup() {
  // 1) Sound: mirror every Web Audio context's output into one recorder.
  const mix = new AudioContext();
  const mixDest = mix.createMediaStreamDestination();
  const taps = new WeakMap();
  const tapFor = (ctx) => {
    let d = taps.get(ctx);
    if (!d) {
      d = ctx.createMediaStreamDestination();
      taps.set(ctx, d);
      try { mix.createMediaStreamSource(d.stream).connect(mixDest); } catch (e) { console.log('[rec] tap failed', e.message); }
    }
    return d;
  };
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (target, ...rest) {
    const r = connect.call(this, target, ...rest);
    if (typeof AudioDestinationNode !== 'undefined' && target instanceof AudioDestinationNode && this.context !== mix) {
      try { connect.call(this, tapFor(this.context)); } catch { /* ignore */ }
    }
    return r;
  };
  let rec = null, chunks = [], startedAt = 0;
  window.__rec = {
    start() {
      void mix.resume();
      chunks = [];
      rec = new MediaRecorder(mixDest.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 160000 });
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.start(1000);
      startedAt = Date.now();
      return startedAt;
    },
    async stop() {
      if (!rec) return null;
      await new Promise((r) => { rec.onstop = r; rec.stop(); });
      const buf = new Uint8Array(await new Blob(chunks, { type: 'audio/webm' }).arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return { startedAt, b64: btoa(s) };
    },
  };
  // 2) Virtual Xbox pad (standard mapping), off until the script plugs it in.
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
  const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons };
  window.__pad = { pad, on: false };
  const real = navigator.getGamepads.bind(navigator);
  navigator.getGamepads = () => (window.__pad.on ? [pad, null, null, null] : real());
  // 3) Overlays: a cursor that follows the (scripted) mouse, and a caption.
  addEventListener('DOMContentLoaded', () => {
    const css = document.createElement('style');
    css.textContent = `#rec-cursor{position:fixed;left:0;top:0;width:22px;height:22px;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px);filter:drop-shadow(0 1px 2px #000)}
      #rec-cap{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:2147483646;pointer-events:none;font:600 22px/1.2 system-ui,sans-serif;color:#fff;background:rgba(0,0,0,.72);padding:8px 18px;border-radius:999px;border:1px solid rgba(255,255,255,.25);transition:opacity .3s;opacity:0;white-space:nowrap}`;
    document.head.appendChild(css);
    const cur = document.createElement('div');
    cur.id = 'rec-cursor';
    cur.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M3 2l7 19 2.5-7.5L20 11z" fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"/></svg>';
    document.body.appendChild(cur);
    const cap = document.createElement('div');
    cap.id = 'rec-cap';
    document.body.appendChild(cap);
    addEventListener('mousemove', (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const hidden = !el || getComputedStyle(el).cursor === 'none';
      cur.style.transform = `translate(${e.clientX - 3}px,${e.clientY - 2}px)`;
      cur.style.display = hidden ? 'none' : '';
    }, true);
    window.__caption = (t) => { cap.textContent = t || ''; cap.style.opacity = t ? '1' : '0'; };
  });
}

// ------------------------------------------------------------------ screen recorder
function startGrab(file) {
  const input = WIN ? ['-f', 'gdigrab', '-framerate', String(FPS), '-draw_mouse', '0', '-i', GRAB]
    : MAC ? ['-f', 'avfoundation', '-capture_cursor', '0', '-framerate', String(FPS), '-pixel_format', 'uyvy422', '-i', `${GRAB}:none`]
    : ['-f', 'x11grab', '-framerate', String(FPS), '-draw_mouse', '0', '-i', GRAB];
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'warning', '-y', ...input, '-copyts',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', '-pix_fmt', 'yuv420p', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  const wall = Date.now();
  log('ffmpeg recording', file);
  return {
    wall,
    stop: () => new Promise((r) => { ff.on('exit', r); ff.stdin.write('q'); setTimeout(() => ff.kill(), 15000); }),
  };
}

/** Mux the screen recording with the page's audio, lined up by wall clock. */
function finish(video, audio, out, videoWall) {
  let vStart = videoWall / 1000;
  try {
    // gdigrab/x11grab stamp frames with the wall clock; with -copyts the file keeps it.
    const st = Number(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=start_time', '-of', 'csv=p=0', video]).toString().trim());
    if (st > 1e9) vStart = st;
  } catch { /* fall back to when ffmpeg was started */ }
  const vf = 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
  const a = [];
  if (audio) {
    const offset = audio.startedAt / 1000 - vStart; // >0: sound started after the picture
    log(`audio offset ${offset.toFixed(3)} s`);
    a.push('-itsoffset', String(offset), '-i', audio.file);
  }
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'warning', '-y', '-i', video, ...a,
    '-map', '0:v', ...(audio ? ['-map', '1:a', '-c:a', 'aac', '-b:a', '160k', '-af', 'apad', '-shortest'] : []),
    '-vf', vf, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '27', '-r', String(FPS), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: 'inherit' });
  log('wrote', out, `${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
}

// ------------------------------------------------------------------ driving the app
(async () => {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const ctx = browser.contexts()[0];
  let page = ctx.pages().find((p) => p.url().includes('snipefight.com'));
  for (let i = 0; !page && i < 30; i++) { await sleep(1000); page = ctx.pages().find((p) => p.url().includes('snipefight.com')); }
  if (!page) throw new Error('no game page');
  page.on('console', (m) => { const t = m.text(); if (/^\[rec\]|error/i.test(t)) log('[page]', t.slice(0, 200)); });
  page.on('pageerror', (e) => log('[page exception]', e.message));
  await ctx.addInitScript(pageSetup);
  const vp = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  log('viewport', vp);
  const W = vp.w, H = vp.h;
  let mx = W / 2, my = H / 2;

  const cap = (t) => page.evaluate((t) => window.__caption?.(t), t).catch(() => {});
  const glide = async (x, y, ms = 450) => {
    const steps = Math.max(8, Math.round(ms / 16));
    for (let i = 1; i <= steps; i++) {
      const k = i / steps, e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      await page.mouse.move(mx + (x - mx) * e, my + (y - my) * e);
      await sleep(ms / steps);
    }
    mx = x; my = y;
  };
  let misses = 0;
  const visible = (sel) => page.locator(sel).filter({ visible: true }).first();
  const click = async (sel, { wait = 900, optional = false } = {}) => {
    const el = visible(sel);
    await el.evaluate((e) => e.scrollIntoView({ block: 'center' }), null, { timeout: optional ? 1500 : 8000 }).catch(() => {});
    await sleep(250);
    const box = await el.boundingBox({ timeout: optional ? 1500 : 8000 }).catch(() => null);
    if (!box) { log(optional ? 'skip (not shown):' : 'MISSING:', sel); await shot(`miss-${++misses}`); return false; }
    await glide(box.x + box.width / 2, box.y + box.height / 2);
    await sleep(150);
    await page.mouse.down(); await sleep(70); await page.mouse.up();
    await sleep(wait);
    return true;
  };
  const key = async (k, hold = 80) => {
    // A real Esc also releases the captured mouse (the browser does that itself); keys sent over CDP don't.
    if (k === 'Escape') await page.evaluate(() => document.exitPointerLock?.()).catch(() => {});
    await page.keyboard.down(k); await sleep(hold); await page.keyboard.up(k);
  };
  const pad = {
    on: (on) => page.evaluate((on) => { window.__pad.on = on; }, on),
    btn: (i, on) => page.evaluate(([i, on]) => { window.__pad.pad.buttons[i] = { pressed: on, touched: on, value: on ? 1 : 0 }; window.__pad.pad.timestamp = performance.now(); }, [i, on]),
    axes: (a) => page.evaluate((a) => { a.forEach((v, i) => { if (v !== null) window.__pad.pad.axes[i] = v; }); window.__pad.pad.timestamp = performance.now(); }, a),
    tap: async (i, hold = 90) => { await pad.btn(i, true); await sleep(hold); await pad.btn(i, false); await sleep(250); },
  };
  const P = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
  /** Frames per second right now (2 s sample), for the log. */
  const fps = async (tag) => {
    const f = await page.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const tick = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else r(n / ((performance.now() - t0) / 1000)); }; requestAnimationFrame(tick); })).catch(() => 0);
    log(`fps ${tag}: ${f.toFixed(1)}`);
  };
  /** Until the menu is usable: CI machines have no GPU, so the dev build shows its hardware-acceleration card first. */
  const menuReady = async () => {
    for (let i = 0; i < 90; i++) {
      const st = await page.evaluate(() => ({ hw: !!document.querySelector('.hwaccel-skip'), menu: !!document.querySelector('[data-id="create"]')?.offsetParent && !document.querySelector('.join')?.closest('[inert]') })).catch(() => ({}));
      if (st.hw) { await page.evaluate(() => document.querySelector('.hwaccel-skip')?.click()); log('dismissed the hardware-acceleration card'); notes.push('CI machine has no GPU: the dev build showed its hardware-acceleration card (dismissed)'); }
      else if (st.menu) return true;
      await sleep(1000);
    }
    await shot('menu-not-ready');
    return false;
  };
  const iso = (f) => page.evaluate(f).catch(() => null);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) }).catch(() => {});
  /** Windows: a real key press to the foreground window (native dialogs, Alt+F4). */
  const osKeys = (what) => {
    try {
      if (WIN) execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${what === 'close' ? '%{F4}' : '{ENTER}'}')`], { timeout: 15000 });
      else if (MAC) execFileSync('osascript', ['-e', `tell application "System Events" to ${what === 'close' ? 'keystroke "w" using command down' : 'key code 36'}`], { timeout: 15000 });
      else return false;
      return true;
    } catch (e) { log('os keys failed', String(e.message).slice(0, 200)); return false; }
  };

  // A clean start: first-run state (no name, tutorial not seen), then reload so the page helpers load first.
  await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch {} });
  const notes = [];

  // ================================================================ 1) walkthrough
  if (ONLY !== 'game') {
    await page.goto(page.url().replace(/#.*$/, ''), { waitUntil: 'commit' });
    await page.waitForFunction(() => !!window.__rec, null, { timeout: 30000 });
    await page.evaluate(() => window.__rec.start());
    const grab = startGrab(path.join(OUT, 'tour-raw.mkv'));
    await sleep(1500);
    await cap('Launch: logo intro');
    await sleep(3000);
    if (!(await menuReady())) notes.push('menu never became usable');
    await sleep(3000);
    await fps('menu');
    await cap('Main menu');
    await sleep(2500);
    // Hover the Controls rows (each plays a clip).
    for (const label of ['Move', 'Aim', 'Shoot', 'Roll']) {
      const row = page.locator('.controls, .ctl, [class*="control"]').getByText(label, { exact: true }).first();
      const box = await row.boundingBox({ timeout: 1500 }).catch(() => null);
      if (box) { await cap(`Controls: ${label}`); await glide(box.x + box.width / 2, box.y + box.height / 2); await sleep(2200); }
    }
    await click('button:has-text("Controller")', { optional: true, wait: 2500 });
    await click('button:has-text("Mouse & keyboard")', { optional: true, wait: 800 });
    await shot('01-menu');

    await cap('Your name');
    if (await click('input[placeholder="Type a name"]', { optional: true, wait: 200 })) {
      await page.keyboard.type('Yusef', { delay: 110 });
      await sleep(800);
    }
    await cap('Character + colour');
    if (await click('[data-id="colorpanel"]', { wait: 1800 })) {
      await shot('02-characters');
      // Try a couple of characters, then a colour.
      const tiles = page.locator('.colorpanel button, .skin-pick button, [data-skin]').filter({ visible: true });
      const n = await tiles.count().catch(() => 0);
      for (const i of [1, 2, 0]) {
        if (i >= n) continue;
        const b = await tiles.nth(i).boundingBox().catch(() => null);
        if (b) { await glide(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.click(mx, my); await sleep(1500); }
      }
      if (!n) notes.push('character tiles not found by the script');
      if (!(await click('button:has-text("Done")', { optional: true, wait: 900 }))) { await key('Escape'); await sleep(800); }
    }

    await cap('Settings');
    if (await click('[data-id="settings"]', { wait: 1500 })) {
      await shot('03-settings');
      // Each tab of the panel.
      const tabs = await page.evaluate(() => {
        const skip = /mouse & keyboard|^controller$|^dev$/i;
        return [...document.querySelectorAll('[role=tab], .tabs button, .settings-tabs button')].filter((e) => e.offsetParent && !skip.test(e.textContent.trim()))
          .map((e, i) => { e.setAttribute('data-rec-tab', String(i)); return e.textContent.trim(); });
      });
      log('settings tabs', tabs.join(', '));
      for (const t of tabs) {
        await cap(`Settings: ${t}`);
        await page.evaluate((t) => { for (const e of document.querySelectorAll('[role=tab], .tabs button, .settings-tabs button')) { if (e.offsetParent && e.textContent.trim() === t) e.setAttribute('data-rec-tab', 'cur'); else e.removeAttribute('data-rec-tab'); } }, t);
        await click('[data-rec-tab="cur"]', { optional: true, wait: 2200 });
      }
      if (!tabs.length) notes.push('settings tabs not found by the script');
      if (!(await click('button:has-text("Done")', { optional: true, wait: 900 }))) { await key('Escape'); await sleep(900); }
    }

    await cap('Tutorial');
    if (await click('[data-id="tutorial"]', { wait: 4000 })) {
      await shot('04-tutorial');
      // Do what the first cards ask (move, look, aim, shoot, sprint, roll), then skip the rest.
      const walk = async (k, ms) => { await page.keyboard.down(k); await sleep(ms); await page.keyboard.up(k); };
      await walk('d', 900); await walk('w', 700); await walk('a', 600); await sleep(1200);
      for (const [x, y] of [[0.65, 0.4], [0.45, 0.6], [0.6, 0.45]]) { await glide(W * x, H * y, 500); await sleep(400); }
      await sleep(1000);
      await page.mouse.down({ button: 'right' }); await sleep(1200); await page.mouse.down(); await sleep(70); await page.mouse.up(); await sleep(400); await page.mouse.up({ button: 'right' });
      await sleep(1500);
      await page.mouse.down(); await sleep(70); await page.mouse.up(); await sleep(1500);
      await page.keyboard.down('Shift'); await page.keyboard.down('d'); await sleep(1400); await page.keyboard.up('d'); await page.keyboard.up('Shift'); await sleep(1200);
      await page.keyboard.down('s'); await key('Space'); await sleep(600); await page.keyboard.up('s'); await sleep(1500);
      await shot('05-tutorial-later');
      await cap('Tutorial: Skip tutorial');
      await key('Escape'); await sleep(1200);
      if (!(await click('.tut-skip', { optional: true, wait: 2500 }))) {
        await click('[data-id="skiptutorial"]', { optional: true, wait: 2000 });
      }
      await sleep(2500);
    }
    // Skipping the tutorial carries on into the Firing Range; otherwise open it from the menu.
    const inRange = (await iso(() => window.__iso.mode)) === 'practice';
    await cap('Firing Range: mouse + keyboard');
    if (inRange || await click('[data-id="practice"]', { wait: 5000 })) {
      await page.mouse.click(W * 0.6, H * 0.5); await sleep(500); // into the game (the dev panel on the left has the mouse otherwise)
      await shot('06-firing-range');
      await fps('firing range');
      // Walk, aim, shoot around the range.
      const walk = async (k, ms) => { await page.keyboard.down(k); await sleep(ms); await page.keyboard.up(k); };
      await walk('d', 700); await walk('w', 600);
      for (const [x, y] of [[0.62, 0.4], [0.5, 0.35], [0.4, 0.45]]) {
        await glide(W * x, H * y, 400);
        await page.mouse.down(); await sleep(70); await page.mouse.up(); await sleep(900);
      }
      await cap('Firing Range: Aim (hold right click) + shoot');
      await page.mouse.down({ button: 'right' }); await sleep(600);
      await glide(W * 0.55, H * 0.38, 700);
      await page.mouse.down(); await sleep(70); await page.mouse.up(); await sleep(500);
      await page.mouse.up({ button: 'right' }); await sleep(600);
      await cap('Firing Range: sprint + roll');
      await page.keyboard.down('Shift'); await page.keyboard.down('a'); await sleep(1100); await key('Space'); await sleep(700); await page.keyboard.up('a'); await page.keyboard.up('Shift');
      await sleep(800);

      await cap('Firing Range: Xbox controller');
      await pad.on(true); await sleep(400);
      await pad.axes([0.9, 0, null, null]); await sleep(900); await pad.axes([0, -0.8, null, null]); await sleep(700); await pad.axes([0, 0, null, null]);
      for (let i = 0; i < 3; i++) { await pad.axes([null, null, 0.8 - i * 0.6, -0.3]); await sleep(500); await pad.tap(P.RT); await sleep(700); }
      await pad.axes([null, null, 0, 0]);
      await cap('Controller: Aim (LT) + shoot (RT)');
      await pad.btn(P.LT, true); await sleep(500); await pad.axes([null, null, 0.6, 0.2]); await sleep(800); await pad.tap(P.RT); await sleep(300); await pad.btn(P.LT, false);
      await pad.axes([null, null, 0, 0]); await sleep(500);
      await cap('Controller: sprint (L3) + roll (A)');
      await pad.axes([-0.95, 0.2, null, null]); await pad.tap(P.L3); await sleep(900); await pad.tap(P.A); await sleep(800); await pad.axes([0, 0, null, null]);
      await sleep(600);
      await cap('Pause menu (Start)');
      await pad.tap(P.START); await sleep(1800);
      await shot('07-pause');
      await pad.on(false); await sleep(300);
      await page.evaluate(() => document.exitPointerLock?.()).catch(() => {});
      await click('[data-id="leave"]', { optional: true, wait: 2500 });
    }
    // Back to the menu whatever happened.
    for (let i = 0; i < 4 && !(await visible('[data-id="create"]').isVisible().catch(() => false)); i++) {
      await pad.on(true); await pad.tap(P.START); await pad.on(false); await sleep(1500);
      await page.evaluate(() => document.exitPointerLock?.()).catch(() => {});
      await click('[data-id="leave"]', { optional: true, wait: 2500 });
    }
    if (!(await visible('[data-id="create"]').isVisible().catch(() => false))) notes.push('could not get back to the menu after the Firing Range');

    await cap('Create match: room lobby');
    if (await click('[data-id="create"]', { wait: 3500 })) {
      await shot('08-room');
      await cap('Room: Customize');
      if (await click('[data-id="customize"]', { optional: true, wait: 2000 })) {
        await shot('09-customize');
        await cap('Room: rules (first to 1-5, time, power-ups)');
        await click('[data-id="rule-wins"] >> nth=3', { optional: true, wait: 1200 });
        await click('[data-id="rule-wins"] >> nth=2', { optional: true, wait: 1200 });
        if (!(await click('button:has-text("Done")', { optional: true, wait: 1000 }))) { await key('Escape'); await sleep(1000); }
      } else notes.push('Customize button not found');
      await cap('Room: add a bot');
      await click('[data-id="addbot"]', { optional: true, wait: 2500 });
      await click('[data-id="removebot"]', { optional: true, wait: 1500 });
      await cap('Room: copy the invite link');
      await click('[data-id="copy"]', { optional: true, wait: 2000 });
      await cap('Leave the room');
      if (!(await click('[data-id="leave"]', { optional: true, wait: 2500 }))) await click('[data-id="cancel"]', { optional: true, wait: 2500 });
    }

    await cap('Join with code');
    if (await click('[data-id="showcode"]', { wait: 1200 })) {
      await click('input.code', { wait: 200 });
      await page.keyboard.type('NOPE', { delay: 140 });
      await click('[data-id="joincode"]', { wait: 2000 });
      await shot('11-invalid-code');
      await page.locator('input.code').fill('').catch(() => {});
      await cap('Join with code: a pasted invite link works too');
      await page.keyboard.type('https://snipefight.com/#ABCDEFGH', { delay: 25 });
      await sleep(1500);
      await page.locator('input.code').fill('').catch(() => {});
      await click('[data-id="showcode"]', { optional: true, wait: 800 });
    }

    // Off by default: the native "Leave the match?" box freezes the app (and CDP) and CI can't press its buttons.
    if ((WIN || MAC) && process.env.REC_CLOSE) {
      await cap(`Closing the window mid-match (${WIN ? 'Alt+F4' : 'Cmd+W'})`);
      if (await click('[data-id="bots"]', { wait: 9000 }) && (await iso(() => window.__iso.mode)) === 'online') {
        await page.mouse.click(W / 2, H / 2); // the "Leave site?" guard needs a click in the page first
        await sleep(3000);
        await cap('Cmd/Alt close -> "Leave the match?" box -> Stay');
        await sleep(1200);
        if (osKeys('close')) {
          // The box is a native modal: the app (and CDP) is frozen until it closes, so no page calls here.
          await sleep(4000);
          osKeys('esc'); await sleep(2500);
          const alive = await Promise.race([page.evaluate(() => 1).catch(() => 0), sleep(8000).then(() => 0)]);
          if (!alive) { log('page frozen after the box, pressing Return again'); osKeys('esc'); await sleep(3000); }
          if (page.isClosed()) throw new Error('the window closed instead of asking');
        } else notes.push('could not send the close shortcut on this machine (no accessibility permission), so the "Leave the match?" box is not in the video');
        await key('Escape'); await sleep(1200);
        await click('[data-id="leave"]', { optional: true, wait: 2500 });
      }
    }
    await cap('');
    await sleep(1500);
    await grab.stop();
    const a = await page.evaluate(() => window.__rec.stop());
    let audio = null;
    if (a) { audio = { file: path.join(OUT, 'tour-audio.webm'), startedAt: a.startedAt }; fs.writeFileSync(audio.file, Buffer.from(a.b64, 'base64')); }
    finish(path.join(OUT, 'tour-raw.mkv'), audio, path.join(OUT, 'snipefight-desktop-walkthrough.mp4'), grab.wall);
  }

  // ================================================================ 2) a full Blitz series vs bots
  if (ONLY !== 'tour') {
    await page.goto(page.url().replace(/#.*$/, ''), { waitUntil: 'commit' });
    await page.waitForFunction(() => !!window.__rec && !!window.__iso, null, { timeout: 30000 });
    await page.evaluate(() => { try { localStorage.setItem('snipefight:tutorial', 'done'); } catch {} });
    await menuReady();
    await page.evaluate(() => window.__rec.start());
    const grab = startGrab(path.join(OUT, 'game-raw.mkv'));
    await sleep(1500);
    await cap('Play vs bots: a full Blitz series (first to 3)');
    await click('[data-id="bots"]', { wait: 1000 });
    await page.evaluate(() => { window.__iso.autopilot = true; });
    await sleep(4000);
    await cap('');
    await sleep(20000);
    await fps('blitz');
    const t0 = Date.now();
    let lastPhase = '', done = false;
    while (Date.now() - t0 < 16 * 60_000) {
      const s = await iso(() => { const g = window.__iso; const st = g.session?.state; return st ? { phase: st.phase, series: st.series ? { done: st.series.done, wins: st.series.wins } : null, mode: g.mode } : { phase: 'none', mode: g.mode }; });
      const ph = JSON.stringify(s);
      if (ph !== lastPhase) { log('state', ph); lastPhase = ph; }
      if (s?.series?.done && s.phase === 'matchEnd') { done = true; break; }
      await sleep(1000);
    }
    if (!done) notes.push('series did not finish in 16 min');
    await page.evaluate(() => { window.__iso.autopilot = false; });
    await cap('Final results + highlight reel');
    await sleep(4000);
    await shot('20-results');
    await sleep(24000);
    await shot('21-highlights');
    await cap('Back to the menu');
    if (!(await click('[data-id="leave"]', { optional: true, wait: 3000 }))) { await key('Escape'); await sleep(1000); await click('[data-id="leave"]', { optional: true, wait: 3000 }); }
    await cap('Quit');
    await sleep(1500);
    const a = await page.evaluate(() => window.__rec.stop());
    let audio = null;
    if (a) { audio = { file: path.join(OUT, 'game-audio.webm'), startedAt: a.startedAt }; fs.writeFileSync(audio.file, Buffer.from(a.b64, 'base64')); }
    // Quit last: the window closes, which ends the picture too.
    const quitShown = await click('[data-id="quit"]', { optional: true, wait: 2500 });
    if (!quitShown) notes.push('Quit button not found on the menu');
    await grab.stop();
    finish(path.join(OUT, 'game-raw.mkv'), audio, path.join(OUT, 'snipefight-desktop-blitz.mp4'), grab.wall);
  }
  fs.writeFileSync(path.join(OUT, 'notes.txt'), notes.join('\n'));
  log('notes:', notes.length ? notes.join(' | ') : 'none');
  await browser.close().catch(() => {});
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
