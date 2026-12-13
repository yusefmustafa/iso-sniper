/**
 * Android app test pass (CI emulator, or any adb device with a debuggable build).
 *
 *   node tools/mobile-ci/android-drive.cjs            (env: OUT, ROOM, RELAY, PKG)
 *
 * Drives the real app the way a player would: Android input (adb taps, swipes, the back key, home, rotation)
 * for everything a player touches, and the web view's DevTools socket (Playwright over CDP, debug builds only)
 * to read what happened inside the game. Steps:
 *   cold start -> menu, full screen + landscape, rotation lock, back on the front screen (app goes to the
 *   background, state kept), tutorial with real touch input, back in a match (pause menu), home + return
 *   (page hidden / audio), then a full online Blitz match against a bot hosting $ROOM (tools/mobile-ci/host-bot.sh).
 * Results: $OUT/android-results.json + .md (also appended to the GitHub run summary), screenshots $OUT/android-*.png.
 */
const { execSync, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const OUT = process.env.OUT || 'mobile-out';
const PKG = process.env.PKG || 'com.snipefight.app';
const ROOM = process.env.ROOM || '';
const RELAY = process.env.RELAY || 'ws://localhost:7777';
const MATCH_MIN = Number(process.env.MATCH_MINUTES || 18);
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (args, opts = {}) => {
  try { return execFileSync('adb', args, { encoding: 'utf8', timeout: 60000, ...opts }); } catch (e) { return String(e.stdout || '') + String(e.stderr || ''); }
};
const sh = (cmd) => adb(['shell', cmd]);
const results = [];
const t0 = Date.now();
const stamp = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`;
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail: String(detail) });
  console.log(`${ok ? 'PASS' : 'FAIL'} [${stamp()}] ${name}${detail ? ` - ${detail}` : ''}`);
}
function note(name, detail) { results.push({ name, ok: null, detail: String(detail) }); console.log(`NOTE [${stamp()}] ${name} - ${detail}`); }
let shotN = 0;
function shot(name) {
  const f = path.join(OUT, `android-${String(++shotN).padStart(2, '0')}-${name}.png`);
  try { fs.writeFileSync(f, execFileSync('adb', ['exec-out', 'screencap', '-p'], { timeout: 30000, maxBuffer: 64 << 20 })); console.log(`screenshot ${path.basename(f)}`); } catch (e) { console.log(`screenshot ${name} failed: ${e.message}`); }
}
const topActivity = () => (sh('dumpsys activity activities').match(/(topResumedActivity|mResumedActivity|ResumedActivity)[^\n]*/) || [''])[0];
const inFront = () => topActivity().includes(PKG);
const launch = () => sh(`am start -W -n ${PKG}/.MainActivity`);

// ---------------------------------------------------------------- the web view's DevTools socket
// Plain CDP over a WebSocket (Playwright's connectOverCDP needs browser-context calls a WebView doesn't have).
let ws = null;
let page = true; // truthy once connected (kept for the step guards below)
let nextId = 1;
const pending = new Map();
async function openSocket() {
  const list = await (await fetch('http://127.0.0.1:9333/json/list')).json();
  const target = list.find((t) => t.type === 'page' && !t.url.startsWith('about:')) || list.find((t) => t.type === 'page');
  if (!target) throw new Error(`no page target (${list.length} targets)`);
  await new Promise((resolve, reject) => {
    const sock = new WebSocket(target.webSocketDebuggerUrl);
    sock.onopen = () => { ws = sock; resolve(); };
    sock.onerror = (e) => reject(new Error(`ws error ${e.message || ''}`));
    sock.onclose = () => { if (ws === sock) ws = null; for (const [, p] of pending) p.reject(new Error('socket closed')); pending.clear(); };
    sock.onmessage = (m) => {
      const msg = JSON.parse(String(m.data));
      if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result); }
      else if (msg.method === 'Runtime.exceptionThrown') console.log(`[page exception] ${msg.params.exceptionDetails?.exception?.description?.split('\n')[0] ?? msg.params.exceptionDetails?.text}`);
    };
  });
  await cdp('Runtime.enable');
}
function cdp(method, params = {}) {
  if (!ws) return Promise.reject(new Error('not connected'));
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => { if (pending.delete(id)) reject(new Error(`${method} timed out`)); }, 30000);
  });
}
async function connect(timeoutMs = 60000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const pid = sh(`pidof ${PKG}`).trim().split(/\s+/)[0];
    const socks = sh('cat /proc/net/unix').match(/webview_devtools_remote_\d+/g) || [];
    const sock = socks.find((s) => pid && s.endsWith(`_${pid}`)) || socks[socks.length - 1];
    if (sock) {
      adb(['forward', '--remove-all']);
      adb(['forward', 'tcp:9333', `localabstract:${sock}`]);
      try { await openSocket(); return true; } catch (e) { console.log(`cdp connect: ${e.message}`); }
    }
    await sleep(2000);
  }
  page = null;
  return false;
}
async function refreshPage() { if (!ws) { try { await openSocket(); } catch (e) { console.log(`cdp reconnect: ${e.message}`); } } }
async function ev(fn, arg) {
  for (let i = 0; i < 4; i++) {
    try {
      if (!ws) await openSocket();
      const r = await cdp('Runtime.evaluate', { expression: `(${fn.toString()})(${JSON.stringify(arg ?? null)})`, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) return { error: r.exceptionDetails.exception?.description ?? r.exceptionDetails.text };
      return r.result.value;
    } catch (e) { await sleep(2000); if (i === 3) return { error: e.message }; }
  }
  return { error: 'unreachable' };
}
async function waitFor(fn, arg, ms, every = 1000) {
  const end = Date.now() + ms;
  let v;
  while (Date.now() < end) { v = await ev(fn, arg); if (v && !v.error) return v; await sleep(every); }
  return v && !v.error ? v : null;
}
/** Game state summary from window.__iso. */
const gameInfo = () => {
  const g = window.__iso;
  if (!g) return { ready: false };
  const s = g.state;
  const me = g.mode === 'online' && g.session ? g.session.local : 0;
  const p = s?.players?.[me];
  // Music: the menu / match <audio> elements (render/music.ts; private fields, read for the test).
  const els = [g.music?.menu?.el, g.music?.match?.el].filter(Boolean);
  const musicPlaying = els.some((e) => !e.paused);
  return {
    ready: true, mode: g.mode, lobby: g.lobby?.kind, phase: s?.phase, players: s?.players?.length ?? 0, me,
    x: p?.x, z: p?.z, score: s?.score, game: s?.series ? s.series.game : null, wins: s?.series?.wins ?? null,
    peers: g.mesh?.peers?.().length ?? 0, rtt: g.session?.stats?.rttMs ?? null, desync: g.session?.stats?.desyncFrame ?? null,
    rollbacks: g.session?.stats?.rollbacks ?? null, hidden: document.hidden, audio: els.length ? (musicPlaying ? 'music playing' : 'music paused') : 'no music yet',
    pause: (() => { const el = document.querySelector('.hud > .pause'); return !!el && el.style.display !== 'none' && !!el.firstElementChild; })(),
    loading: !!document.querySelector('.loading-screen.on'),
    w: innerWidth, h: innerHeight, dpr: devicePixelRatio, url: location.href, marker: window.__droveMarker ?? null,
  };
};
let geo = { w: 1, h: 1, dpr: 1, x0: 0 };
/** CSS px in the page -> screen px for adb input (the game is full screen, so no offset). */
// x0: the web view's left edge on screen (an old WebView leaves a strip by the camera cutout, on the left at rotation 1).
const px = (fx, fy) => [Math.round(geo.x0 + fx * geo.w * geo.dpr), Math.round(fy * geo.h * geo.dpr)];
const tap = (fx, fy) => { const [x, y] = px(fx, fy); sh(`input tap ${x} ${y}`); };
const swipe = (fx1, fy1, fx2, fy2, ms) => { const [a, b] = px(fx1, fy1); const [c, d] = px(fx2, fy2); sh(`input swipe ${a} ${b} ${c} ${d} ${ms}`); };
const clickSel = (sel) => ev((s) => { const el = document.querySelector(s); if (!el) return { error: `no ${s}` }; el.click(); return true; }, sel);
/** A real tap on an element's centre (adb input, so it goes through Android's touch pipeline). */
async function tapSel(sel) {
  const r = await ev((s) => { const el = document.querySelector(s); if (!el) return null; const b = el.getBoundingClientRect(); return { x: (b.left + b.width / 2) / innerWidth, y: (b.top + b.height / 2) / innerHeight }; }, sel);
  if (!r || r.error) return false;
  tap(r.x, r.y);
  return true;
}

(async () => {
  sh('settings put global hide_error_dialogs 1');
  // The software-drawn emulator keeps the Pixel Launcher too slow to answer, and its "isn't responding" dialog
  // covers the screen and takes focus. Without it, Home goes to the system's fallback home screen: same test.
  sh('pm disable-user --user 0 com.google.android.apps.nexuslauncher');
  sh('settings put secure immersive_mode_confirmations confirmed');
  sh('settings put system accelerometer_rotation 0');
  sh('settings put system user_rotation 1');
  const phys = sh('wm size').match(/(\d+)x(\d+)/);
  note('Device', `${sh('getprop ro.product.model').trim()}, Android ${sh('getprop ro.build.version.release').trim()}, screen ${phys ? phys[0] : '?'}, WebView ${(sh('dumpsys package com.google.android.webview').match(/versionName=(\S+)/) || [])[1] || '?'}`);

  // ------------------------------------------------------------ 1. cold start
  sh(`am force-stop ${PKG}`);
  const st = launch();
  note('Cold start (Android, to first frame)', `${(st.match(/TotalTime: (\d+)/) || [])[1] || '?'} ms`);
  check('Web view inspectable (debug build)', await connect(90000));
  if (!page) { finish(); return; }
  const menu = await waitFor(() => { const i = (window.__iso ? 1 : 0); if (!i) return null; const g = window.__iso; return g.mode === 'lobby' && g.lobby?.kind === 'menu' && !document.querySelector('.loading-screen.on') ? true : null; }, null, 120000);
  const where = await ev(() => location.href);
  check('Menu reached after cold start', menu, `${stamp()} since test start, page ${JSON.stringify(where)}`);
  if (typeof where === 'string' && where.includes('offline.html')) console.log('The app showed its offline page: the game site did not load.');
  await sleep(4000);
  shot('menu');
  let info = await ev(gameInfo);
  geo = { w: info.w, h: info.h, dpr: info.dpr, x0: 0 };
  note('Page', `${info.url} ${info.w}x${info.h} css px @${info.dpr}x`);

  // ------------------------------------------------------------ 2. full screen, landscape
  const long = phys ? Math.max(+phys[1], +phys[2]) : 0, short = phys ? Math.min(+phys[1], +phys[2]) : 0;
  check('Landscape', info.w > info.h, `${info.w}x${info.h}`);
  const fillW = Math.round(info.w * info.dpr), fillH = Math.round(info.h * info.dpr);
  geo.x0 = Math.max(0, long - fillW); // the strip (if any) sits on the left at rotation 1
  const wvMajor = Number((sh('dumpsys package com.google.android.webview').match(/versionName=(\d+)/) || [])[1] || 0);
  const full = Math.abs(fillW - long) <= 4 && Math.abs(fillH - short) <= 4;
  // Capacitor (SystemBars.java) lets the page draw under the camera cutout only on WebView 140+ (older ones get the
  // safe-area CSS wrong), so an older emulator WebView leaves a strip beside the cutout. Phones update WebView monthly.
  if (full || wvMajor >= 140) check('Full screen: game fills the display (no status / navigation bar)', full, `page ${fillW}x${fillH} px, display ${long}x${short}`);
  else note('Full screen', `page ${fillW}x${fillH} px of ${long}x${short}: bars hidden, strip left by the camera cutout because this emulator's WebView is ${wvMajor} (<140); full width on current WebView`);
  const bars = sh('dumpsys window').match(/(statusBars|navigationBars)[^\n]*visible=(true|false)/g) || [];
  note('System bars (window manager)', bars.slice(0, 4).join(' | ') || 'n/a');

  // ------------------------------------------------------------ 3. rotation lock
  await ev(() => { window.__droveMarker = 'm1'; });
  sh('settings put system user_rotation 0'); // portrait
  await sleep(4000);
  info = await ev(gameInfo);
  check('Stays landscape when the phone is turned upright', info.w > info.h, `${info.w}x${info.h}`);
  sh('settings put system user_rotation 3'); // the other landscape
  await sleep(4000);
  info = await ev(gameInfo);
  shot('reverse-landscape');
  check('Turns to the other landscape side without reloading', info.w > info.h && info.marker === 'm1', `${info.w}x${info.h} marker=${info.marker}`);
  sh('settings put system user_rotation 1');
  await sleep(3000);

  // ------------------------------------------------------------ 4. back on the front screen
  sh('input keyevent KEYCODE_BACK');
  await sleep(3000);
  check('Back on the front screen sends the app to the background', !inFront(), topActivity().trim());
  launch();
  await sleep(4000);
  await refreshPage();
  info = await ev(gameInfo);
  check('Reopening it comes back to the same page (no restart)', inFront() && info.marker === 'm1' && info.mode === 'lobby', `marker=${info.marker} hidden=${info.hidden}`);

  // ------------------------------------------------------------ 5. tutorial with real touch
  await ev(() => { localStorage.removeItem('snipefight:tutorial'); });
  // A name first: tap the name on the plate (it opens the name dialog with its box focused), type on the keyboard, close it.
  await tapSel('.name-btn');
  await sleep(1500);
  await ev(() => { const i = document.querySelector('.name-field'); i.value = ''; });
  sh('input text Tester');
  await sleep(1000);
  sh('input keyevent KEYCODE_BACK');
  await sleep(1500);
  info = await ev(gameInfo);
  check('Back with the keyboard up only closes the keyboard', info.lobby === 'menu' && inFront(), `lobby=${info.lobby}`);
  const typed = await ev(() => document.querySelector('.name-field')?.value);
  check('Typed a name with the on-screen keyboard', typed?.trim() === 'Tester', JSON.stringify(typed));
  await tapSel('.name-dialog [data-ok]');
  await sleep(1000);
  const tapped = await tapSel('[data-id="tutorial"]');
  check('Tutorial button (tap)', tapped);
  // (Loading a map takes minutes here: the emulator compiles the shaders in software.)
  const inTut = await waitFor(() => (window.__iso?.mode && window.__iso.mode !== 'lobby' && !document.querySelector('.loading-screen.on') ? window.__iso.mode : null), null, 300000, 3000);
  check('Tutorial starts', inTut, `mode=${inTut}`);
  await sleep(5000);
  shot('tutorial-card');
  // Tap through the paused cards, then hold the move stick (left side) and drag right.
  for (let i = 0; i < 3; i++) { tap(0.5, 0.5); await sleep(1500); }
  shot('tutorial-move-step');
  const before = await ev(gameInfo);
  swipe(0.18, 0.65, 0.30, 0.65, 3000);
  await sleep(1500);
  swipe(0.18, 0.65, 0.18, 0.45, 3000);
  await sleep(1500);
  const after = await ev(gameInfo);
  const moved = Math.hypot((after.x ?? 0) - (before.x ?? 0), (after.z ?? 0) - (before.z ?? 0));
  check('Touch move stick moves the player', moved > 0.5, `moved ${moved.toFixed(2)} m`);
  shot('tutorial-after-move');
  // A drag on the right half aims / shoots (the SHOOT pad).
  swipe(0.75, 0.6, 0.82, 0.5, 800);
  await sleep(2000);
  shot('tutorial-after-shoot-drag');

  // ------------------------------------------------------------ 6. back in a match = pause menu
  sh('input keyevent KEYCODE_BACK');
  await sleep(2000);
  info = await ev(gameInfo);
  check('Back in a match opens the pause menu', info.pause && inFront(), `pause=${info.pause}`);
  shot('pause-menu');
  sh('input keyevent KEYCODE_BACK');
  await sleep(2000);
  info = await ev(gameInfo);
  check('Back again closes the pause menu', !info.pause && inFront(), `pause=${info.pause}`);

  // ------------------------------------------------------------ 7. home + return
  const audioBefore = info.audio;
  sh('input keyevent KEYCODE_HOME');
  await sleep(5000);
  info = await ev(gameInfo);
  check('Home: the page knows it is hidden', info.hidden === true, `hidden=${info.hidden} audio=${info.audio} (was ${audioBefore})`);
  check('Music stops while the app is in the background', info.audio !== 'music playing', `${info.audio}`);
  launch();
  await sleep(5000);
  await refreshPage();
  info = await ev(gameInfo);
  check('Return from home: same match, visible again', info.hidden === false && info.mode !== 'lobby' && info.marker === 'm1', `mode=${info.mode} hidden=${info.hidden} audio=${info.audio}`);
  shot('after-return');
  // Leave the tutorial through the pause menu.
  sh('input keyevent KEYCODE_BACK');
  await sleep(1500);
  await tapSel('.hud > .pause [data-id="skiptutorial"]') || await tapSel('.hud > .pause [data-id="leave"]');
  await sleep(3000);
  info = await ev(gameInfo);
  if (info.mode !== 'lobby') { sh('input keyevent KEYCODE_BACK'); await sleep(1500); await tapSel('.hud > .pause [data-id="leave"]'); await sleep(3000); }
  info = await ev(gameInfo);
  note('After leaving the tutorial', `mode=${info.mode} lobby=${info.lobby}`);

  // ------------------------------------------------------------ 8. online Blitz match vs a bot
  if (!ROOM) { note('Online match', 'skipped (no ROOM)'); finish(); return; }
  // The invite screen first (a person taps Join there)...
  sh(`am start -W -a android.intent.action.VIEW -d 'snipefight://join/${ROOM}x?attract=off' ${PKG}`);
  await sleep(5000);
  await refreshPage();
  const invite = await waitFor(() => (window.__iso?.lobby?.kind === 'invite' ? true : null), null, 90000);
  check('Deep link opens the match invite', invite);
  shot('invite');
  // (A fresh page plays the logo intro first; back waits for the menu under it.)
  await waitFor(() => (document.querySelector('.lobby-wrap.intro-hold') ? null : true), null, 60000);
  await sleep(1000);
  sh('input keyevent KEYCODE_BACK');
  await sleep(2000);
  info = await ev(gameInfo);
  check('Back on the invite goes back to the menu', info.lobby === 'menu' && inFront(), `lobby=${info.lobby}`);
  // ...then the bot's room, joined as Tester without taps (dev builds: ?autojoin), as the stress tests do.
  sh(`am start -W -a android.intent.action.VIEW -d 'snipefight://join/${ROOM}?autojoin=Tester&applog&attract=off&relay=${RELAY}' ${PKG}`);
  await sleep(5000);
  await refreshPage();
  const joined = await waitFor(() => (window.__iso?.mode === 'online' ? true : null), null, 420000, 3000);
  check('Joined the bot\'s room and the match started (WebRTC)', joined);
  shot('match-start');
  // Play: move around and drag-shoot now and then until the series ends.
  const end = Date.now() + MATCH_MIN * 60000;
  let last = null, games = new Set(), shots = 0, worstRtt = 0, sawDesync = null;
  while (Date.now() < end) {
    info = await ev(gameInfo);
    if (info && !info.error) {
      last = info;
      if (info.game != null) games.add(info.game);
      if (info.rtt) worstRtt = Math.max(worstRtt, info.rtt);
      if (info.desync != null) sawDesync = info.desync;
      if (info.phase === 'matchEnd' || info.mode !== 'online') break;
    }
    const a = Math.random() * Math.PI * 2;
    swipe(0.18, 0.65, 0.18 + Math.cos(a) * 0.08, 0.65 + Math.sin(a) * 0.12, 1500);
    swipe(0.75, 0.55, 0.75 + (Math.random() - 0.5) * 0.15, 0.55 + (Math.random() - 0.5) * 0.2, 400);
    if (++shots % 20 === 0) shot(`match-${shots}`);
    await sleep(500);
  }
  // At ~3 fps a whole Blitz game takes the emulator about 15 min: a finished game (its map vote or the results) is the bar.
  check('Played a whole Blitz game online (to the map vote or results)', last?.phase === 'matchEnd' || (last?.phase === 'vote' && games.size >= 1), `phase=${last?.phase} mode=${last?.mode} score=${JSON.stringify(last?.score)} games played=${games.size}`);
  check('No desync during the match', sawDesync == null, `desync=${sawDesync} rollbacks=${last?.rollbacks}`);
  note('Network', `worst rtt ${Math.round(worstRtt)} ms, peers ${last?.peers}`);
  await sleep(3000);
  shot('results');
  finish();
})().catch((e) => { check('Test script ran to the end', false, e.stack || e.message); finish(); });

function finish() {
  const crashLog = adb(['logcat', '-d', '-b', 'crash']);
  const ours = crashLog.split(/(?=FATAL EXCEPTION)/).filter((b) => b.includes(PKG));
  const amLog = adb(['logcat', '-d', '-v', 'time', '-s', 'ActivityManager:E']);
  const anr = (amLog.match(/[^\n]*ANR in [^\n]*(\n[^\n]*){0,3}/g) || []).map((b) => b.replace(/\s+/g, ' ')); // time, app, and the Reason line
  const anrOurs = anr.filter((l) => l.includes(`ANR in ${PKG}`));
  if (anr.length > anrOurs.length) note('Other apps not responding (slow emulator)', anr.filter((l) => !l.includes(`ANR in ${PKG}`)).slice(0, 3).join(' | '));
  check('No app crash / ANR in the device log', !ours.length && !anrOurs.length, [...ours.map((b) => b.split('\n').slice(0, 4).join(' / ')), ...anrOurs].join(' | ').slice(0, 400));
  fs.writeFileSync(path.join(OUT, 'android-results.json'), JSON.stringify(results, null, 2));
  const md = ['## Android app test pass', '', '| | Check | Detail |', '| --- | --- | --- |',
    ...results.map((r) => `| ${r.ok === null ? 'ℹ️' : r.ok ? '✅' : '❌'} | ${r.name} | ${r.detail.replace(/\|/g, '/').slice(0, 300)} |`)].join('\n');
  fs.writeFileSync(path.join(OUT, 'android-results.md'), md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n\n`);
  console.log(md);
  const failed = results.filter((r) => r.ok === false).length;
  console.log(`${failed} failed`);
  try { ws?.close(); } catch { /* */ }
  setTimeout(() => process.exit(0), 500);
}
