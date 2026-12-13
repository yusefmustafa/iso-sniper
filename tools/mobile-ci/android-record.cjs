/**
 * Screen recordings of the Android app (CI emulator, workflow_dispatch input `record`), for a look at the app
 * before store sign-up. Two videos:
 *   walkthrough: cold start + logo intro, menu, name, character picker, every Settings tab + Privacy policy +
 *     Contact us, Controls, Join with code, Create match (room, Add a bot, Customize), Tutorial, Firing Range,
 *     Play vs bots, the back button (pause menu, leaving, closing the app).
 *   gameplay: a whole Blitz series (first to 3) against a bot hosting $ROOM on the runner, to the final results and
 *     the highlight reel. The app plays as a bot (`?bot&watch=clean`: the bot's brain holds the stick, the screen
 *     is what a player sees) so the fights look like fights.
 * Video: `adb shell screenrecord` in segments (it stops at 3 min), pulled as they finish. Every 3 s the script
 * notes the game's tick, so tools/mobile-ci/recording-cut.py can speed the slow software-drawn emulator
 * (~3 fps, game time runs ~10x slow) back up to game speed. Output: $OUT/rec/<part>/seg-*.mp4 + timeline.json.
 *
 *   node tools/mobile-ci/android-record.cjs   (env: OUT, ROOM, RELAY, PKG, PARTS=walk,game)
 */
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const OUT = process.env.OUT || 'mobile-out';
const PKG = process.env.PKG || 'com.snipefight.app';
const ROOM = process.env.ROOM || '';
const RELAY = process.env.RELAY || 'ws://localhost:7777';
const PARTS = (process.env.PARTS || 'walk,game').split(',');
const GAME_MIN = Number(process.env.GAME_MINUTES || 170);
const REC_SIZE = process.env.REC_SIZE || '1200x540';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (args, opts = {}) => {
  try { return execFileSync('adb', args, { encoding: 'utf8', timeout: 120000, maxBuffer: 64 << 20, ...opts }); } catch (e) { return String(e.stdout || '') + String(e.stderr || ''); }
};
const sh = (cmd) => adb(['shell', cmd]);
const t0 = Date.now();
const log = (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${m}`);
const notes = [];
const note = (m) => { notes.push(m); log(`NOTE ${m}`); };
const launch = () => sh(`am start -W -n ${PKG}/.MainActivity`);
const top = () => (sh('dumpsys activity activities').match(/topResumedActivity[^\n]*/) || [''])[0];
/** The app must stay in front (a link can open another app on top; a hidden web view freezes the game). */
async function ensureFront() {
  for (let k = 0; k < 4 && !top().includes(`${PKG}/.MainActivity`); k++) { log(`not in front: ${top().trim()}`); back(); await sleep(2500); }
  if (!top().includes(`${PKG}/.MainActivity`)) { launch(); await sleep(4000); }
}

// ---------------------------------------------------------------- the web view's DevTools socket (as android-drive.cjs)
let ws = null;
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
      else if (msg.method === 'Runtime.exceptionThrown') log(`[page exception] ${msg.params.exceptionDetails?.exception?.description?.split('\n')[0] ?? msg.params.exceptionDetails?.text}`);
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
async function connect(timeoutMs = 90000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const pid = sh(`pidof ${PKG}`).trim().split(/\s+/)[0];
    const socks = sh('cat /proc/net/unix').match(/webview_devtools_remote_\d+/g) || [];
    const sock = socks.find((s) => pid && s.endsWith(`_${pid}`));
    if (sock) {
      try { ws?.close(); } catch { /* */ }
      ws = null;
      adb(['forward', '--remove-all']);
      adb(['forward', 'tcp:9333', `localabstract:${sock}`]);
      try { await openSocket(); return true; } catch (e) { log(`cdp connect: ${e.message}`); }
    }
    await sleep(2000);
  }
  return false;
}
async function ev(fn, arg) {
  for (let i = 0; i < 3; i++) {
    try {
      if (!ws) await openSocket();
      const r = await cdp('Runtime.evaluate', { expression: `(${fn.toString()})(${JSON.stringify(arg ?? null)})`, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) return { error: r.exceptionDetails.exception?.description ?? r.exceptionDetails.text };
      return r.result.value;
    } catch (e) { await sleep(1500); if (i === 2) return { error: e.message }; }
  }
  return { error: 'unreachable' };
}
async function waitFor(fn, arg, ms, every = 1500) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await ev(fn, arg); if (v && !v.error) return v; await sleep(every); }
  return null;
}
const info = () => {
  const g = window.__iso;
  const s = g?.state;
  return {
    mode: g?.mode, lobby: g?.lobby?.kind, phase: s?.phase, tick: s?.tick ?? null, game: s?.series ? s.series.game : null,
    done: !!s?.series?.done, loading: !!document.querySelector('.loading-screen.on'),
    pause: (() => { const el = document.querySelector('.hud > .pause'); return !!el && el.style.display !== 'none' && !!el.firstElementChild; })(),
    reel: !!document.querySelector('video[src^="blob:"]'), url: location.href, w: innerWidth, h: innerHeight, dpr: devicePixelRatio,
  };
};

// ---------------------------------------------------------------- touch input
let geo = { w: 1, h: 1, dpr: 1, x0: 0 };
const px = (fx, fy) => [Math.round(geo.x0 + fx * geo.w * geo.dpr), Math.round(fy * geo.h * geo.dpr)];
const tap = (fx, fy) => { const [x, y] = px(fx, fy); sh(`input tap ${x} ${y}`); };
const swipe = (fx1, fy1, fx2, fy2, ms) => { const [a, b] = px(fx1, fy1); const [c, d] = px(fx2, fy2); sh(`input swipe ${a} ${b} ${c} ${d} ${ms}`); };
const back = () => sh('input keyevent KEYCODE_BACK');
/** A real tap on the first visible element matching `sel` (and, if given, whose text is `text`). */
async function tapEl(sel, text) {
  const r = await ev(([s, t]) => {
    const el = [...document.querySelectorAll(s)].find((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && (t == null || e.textContent.trim().replace(/\s+/g, ' ') === t); });
    if (!el) return null;
    el.scrollIntoView({ block: 'nearest' });
    const b = el.getBoundingClientRect();
    return { x: (b.left + b.width / 2) / innerWidth, y: (b.top + b.height / 2) / innerHeight };
  }, [sel, text ?? null]);
  if (!r || r.error) { log(`tap: no ${sel}${text ? ` "${text}"` : ''}`); return false; }
  tap(r.x, r.y);
  return true;
}
async function refreshGeo() {
  const i = await ev(info);
  if (!i || i.error) return;
  const phys = sh('wm size').match(/(\d+)x(\d+)/);
  const long = phys ? Math.max(+phys[1], +phys[2]) : 0;
  geo = { w: i.w, h: i.h, dpr: i.dpr, x0: Math.max(0, long - Math.round(i.w * i.dpr)) };
}

// ---------------------------------------------------------------- screen recorder + timeline
class Recorder {
  constructor(part) { this.dir = path.join(OUT, 'rec', part); fs.mkdirSync(this.dir, { recursive: true }); this.segs = []; this.timeline = []; this.stopped = false; this.pulls = []; }
  start() {
    this.loop = (async () => {
      for (let i = 1; !this.stopped; i++) {
        const name = `seg-${String(i).padStart(3, '0')}.mp4`;
        const start = Date.now();
        await new Promise((resolve) => {
          const p = spawn('adb', ['shell', `screenrecord --time-limit 170 --bit-rate 3000000 --size ${REC_SIZE} /sdcard/${name}`], { stdio: 'ignore' });
          this.proc = p;
          p.on('exit', resolve); p.on('error', resolve);
        });
        const end = Date.now();
        this.segs.push({ file: name, start, end });
        // Pull it while the next one records (the emulator's storage would fill up over a long match).
        this.pulls.push((async () => { await sleep(1500); adb(['pull', `/sdcard/${name}`, path.join(this.dir, name)]); sh(`rm -f /sdcard/${name}`); })());
      }
    })();
    this.sampler = setInterval(async () => { const i = await ev(info); if (i && !i.error) this.timeline.push({ t: Date.now(), ...i, url: undefined }); }, 3000);
  }
  mark(label) { this.timeline.push({ t: Date.now(), mark: label }); log(`mark: ${label}`); }
  async stop() {
    this.stopped = true;
    clearInterval(this.sampler);
    sh('pkill -INT screenrecord');
    await this.loop;
    await Promise.all(this.pulls);
    fs.writeFileSync(path.join(this.dir, 'timeline.json'), JSON.stringify({ segs: this.segs, timeline: this.timeline }, null, 1));
    log(`recording ${this.dir}: ${this.segs.length} segments`);
  }
}

/** Waits for a match / practice to be on screen (map loads take minutes on the software-drawn emulator). */
const waitInGame = (ms = 420000) => waitFor(() => { const g = window.__iso; return g?.mode && g.mode !== 'lobby' && !document.querySelector('.loading-screen.on') ? g.mode : null; }, null, ms, 3000);
const waitMenu = (ms = 60000) => waitFor(() => (window.__iso?.mode === 'lobby' && window.__iso.lobby?.kind === 'menu' ? true : null), null, ms);
/** Moves around and shoots with real touches for about `ms`. */
async function play(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const a = Math.random() * Math.PI * 2;
    swipe(0.18, 0.65, 0.18 + Math.cos(a) * 0.08, 0.65 + Math.sin(a) * 0.12, 1800);
    swipe(0.8, 0.82, 0.8 + (Math.random() - 0.5) * 0.1, 0.82 + (Math.random() - 0.5) * 0.1, 500);
    await sleep(400);
  }
}
/** Back -> pause menu, then one of its buttons. */
async function pauseThen(id) {
  back();
  await sleep(2500);
  const ok = await tapEl(`.hud > .pause [data-id="${id}"]`);
  await sleep(3000);
  return ok;
}

async function walkthrough() {
  sh(`am force-stop ${PKG}`);
  const rec = new Recorder('walk');
  rec.start();
  await sleep(1500);
  rec.mark('Cold start');
  launch();
  if (!(await connect())) { note('Walkthrough: could not reach the web view'); await rec.stop(); return; }
  // A first-time player: no name, no tutorial seen (the page reloads once, then the logo intro plays).
  await ev(() => { if (!sessionStorage.getItem('rec-fresh')) { sessionStorage.setItem('rec-fresh', '1'); localStorage.clear(); location.reload(); } });
  await sleep(3000);
  await connect();
  await waitMenu(180000);
  await sleep(4000);
  await refreshGeo();
  rec.mark('Menu');
  await sleep(15000); // the menu with its gameplay clips behind it

  rec.mark('Name');
  await tapEl('.name-btn'); // opens the name dialog, its box focused with the old name selected
  await sleep(2500);
  sh('input text Yusef');
  await sleep(2000);
  back(); // closes the keyboard
  await sleep(1500);
  await tapEl('.name-dialog [data-ok]');
  await sleep(2000);

  rec.mark('Character picker');
  await tapEl('[data-id="colorpanel"]');
  await sleep(4000);
  for (const who of ['Highlander', 'Ghost', 'Trench', 'Santa', 'Fishbot', 'Recon']) { await tapEl('button', who); await sleep(3500); }
  await tapEl('.locker-done');
  await sleep(3000);

  rec.mark('Settings');
  await tapEl('[data-id="settings"]');
  await sleep(3500);
  for (const tab of ['Audio', 'Controls', 'Video', 'Gameplay', 'Accessibility']) { await tapEl('.settings-tabs button', tab); await sleep(4000); }
  await tapEl('.settings-tabs button', 'Audio');
  await sleep(2000);
  rec.mark('Privacy policy');
  await tapEl('.settings-foot a', 'Privacy policy');
  await sleep(9000);
  let i = await ev(info);
  note(`Privacy policy link opened: ${i?.error ? `another app or page (${sh('dumpsys activity activities').match(/topResumedActivity[^\n]*/)?.[0] ?? '?'})` : i.url}`);
  swipe(0.5, 0.8, 0.5, 0.3, 800);
  await sleep(4000);
  back();
  await sleep(5000);
  await ensureFront();
  await connect(30000);
  i = await ev(info);
  if (!i || i.error || i.mode !== 'lobby') { note(`After back from the privacy policy: ${JSON.stringify(i)}; reopening the app`); launch(); await connect(); await waitMenu(120000); }
  await refreshGeo();
  if (!(await ev(() => !!document.querySelector('.settings-panel') && document.querySelector('.settings-panel').getBoundingClientRect().width > 0))) { await tapEl('[data-id="settings"]'); await sleep(3000); }
  // (Contact us is a mailto: link. Not tapped here: on the emulator it opens Gmail's welcome tour inside the app's task.)
  note(`Contact us link: ${JSON.stringify(await ev(() => [...document.querySelectorAll('.settings-foot a')].map((a) => a.getAttribute('href'))))}`);
  await ensureFront();
  await tapEl('.settings-foot .done');
  await sleep(2500);
  await ev(() => document.querySelector('.settings-x')?.click());

  await ensureFront();
  rec.mark('Controls');
  await tapEl('[data-id="controls"]');
  await sleep(14000);
  back();
  await sleep(3000);

  await ensureFront();
  rec.mark('Join with code');
  await tapEl('[data-id="showcode"]');
  await sleep(2500);
  await tapEl('.code-entry input');
  await sleep(2000);
  sh('input text ABCD2345');
  await sleep(2500);
  back(); // keyboard
  await sleep(1500);
  await tapEl('[data-id="joincode"]');
  await sleep(6000);
  back();
  await sleep(3000);
  if ((await ev(info))?.lobby !== 'menu') { back(); await sleep(3000); }

  await ensureFront();
  rec.mark('Tutorial');
  await tapEl('[data-id="tutorial"]');
  await waitInGame();
  await refreshGeo();
  for (let k = 0; k < 4; k++) { await sleep(3000); tap(0.5, 0.5); }
  await play(60000);
  rec.mark('Pause menu (back button)');
  back();
  await sleep(6000);
  await tapEl('.hud > .pause [data-id="resume"]');
  await sleep(3000);
  await pauseThen('skiptutorial');
  await waitMenu(60000);
  if ((await ev(info))?.mode !== 'lobby') await pauseThen('leave');
  await waitMenu(60000);
  await sleep(4000);

  await ensureFront();
  rec.mark('Create match');
  await tapEl('[data-id="create"]');
  await sleep(8000);
  await tapEl('[data-id="addbot"]');
  await sleep(5000);
  await tapEl('[data-id="customize"]');
  await sleep(3000);
  swipe(0.5, 0.8, 0.5, 0.25, 900);
  await sleep(3000);
  await tapEl('[data-id="rule-wins"]', '2');
  await sleep(2500);
  await tapEl('[data-id="rule-wins"]', '3');
  await sleep(2500);
  await tapEl('[data-id="rule-power"]', 'Off');
  await sleep(2500);
  await tapEl('[data-id="rule-power"]', 'On');
  await sleep(2500);
  await tapEl('[data-id="customize"]', 'Done');
  await sleep(3000);
  // (Back does nothing in a room on purpose: leaving takes the Leave button.)
  rec.mark('Leave the room');
  await tapEl('[data-id="cancel"]');
  await sleep(4000);

  await ensureFront();
  rec.mark('Firing Range');
  await tapEl('[data-id="practice"]');
  await waitInGame();
  await sleep(4000);
  await play(75000);
  await pauseThen('leave');
  await waitMenu(60000);
  await sleep(4000);

  await ensureFront();
  rec.mark('Play vs bots');
  await tapEl('[data-id="bots"]');
  await waitInGame();
  await play(90000);
  await pauseThen('leave');
  await waitMenu(60000);
  await sleep(5000);

  rec.mark('Back on the menu closes the app');
  back();
  await sleep(5000);
  rec.mark('Reopen');
  launch();
  await sleep(8000);
  await rec.stop();
}

async function gameplay() {
  if (!ROOM) { note('Gameplay: no ROOM'); return; }
  const rec = new Recorder('game');
  rec.start();
  // `?selfplay&tour=play` (native apps only, main.ts / appTour.ts): an ordinary player whose seat the bot AI drives
  // taps Play vs bots: a whole Blitz series vs a bot with everything a player sees (HUD, map votes, results, reel).
  // GAME_ONLINE=1 instead joins the runner's bot room as a watched bot (real WebRTC).
  if (process.env.GAME_ONLINE) {
    rec.mark('Join the bot\'s room');
    sh(`am start -W -a android.intent.action.VIEW -d 'snipefight://join/${ROOM}?bot=normal&watch=clean&applog&relay=${RELAY}' ${PKG}`);
  } else {
    await connect();
    rec.mark('Play vs bots');
    await ev(() => { location.href = `${location.origin}/?selfplay=hard&tour=play&applog`; });
  }
  await sleep(8000);
  await connect();
  const inGame = await waitFor(() => (window.__iso?.mode && window.__iso.mode !== 'lobby' ? true : null), null, 600000, 3000);
  if (!inGame) note('Gameplay: the app never joined the match');
  const end = Date.now() + GAME_MIN * 60000;
  let last = null, games = new Set(), reelAt = 0;
  while (Date.now() < end) {
    const i = await ev(info);
    if (i && !i.error) {
      if (i.game != null && !games.has(i.game)) { games.add(i.game); rec.mark(`Game ${i.game}`); }
      if (last && last.phase !== i.phase) log(`phase ${i.phase} game ${i.game} tick ${i.tick}`);
      if (i.phase === 'matchEnd' && i.done && !(last?.phase === 'matchEnd' && last.done)) rec.mark('Final results');
      if (i.reel && !reelAt) { reelAt = Date.now(); rec.mark('Highlight reel'); }
      last = i;
    }
    if (!i || i.error) { log(`game: page unreachable (${i?.error}); top ${top().trim()}`); await ensureFront(); await connect(30000); }
    if (reelAt && Date.now() - reelAt > 90000) break;
    if (games.size && last?.mode === 'lobby' && last.lobby === 'menu') { note(`Gameplay: the app is back on the menu (${await ev(() => document.querySelector('.lobby-wrap')?.innerText?.match(/[^\n]*(dropped|lost|left)[^\n]*/i)?.[0] ?? '')})`); await sleep(20000); break; }
    if (!reelAt && last?.phase === 'matchEnd' && last.done && !last.reel && rec.timeline.filter((x) => x.mark === 'Final results').length && Date.now() - rec.timeline.find((x) => x.mark === 'Final results').t > 15 * 60000) { note('Highlight reel did not show within 15 min of the results'); break; }
    await sleep(5000);
  }
  note(`Gameplay: games seen ${[...games].join(',')}, last phase ${last?.phase}, series done ${last?.done}, reel ${!!reelAt}`);
  await sleep(3000);
  await rec.stop();
}

(async () => {
  sh('settings put global hide_error_dialogs 1');
  sh('pm disable-user --user 0 com.google.android.apps.nexuslauncher');
  sh('settings put secure immersive_mode_confirmations confirmed');
  sh('settings put system accelerometer_rotation 0');
  sh('settings put system user_rotation 1');
  sh('settings put system show_touches 1'); // taps show as dots in the video
  if (PARTS.includes('walk')) await walkthrough().catch((e) => note(`Walkthrough stopped: ${e.stack || e.message}`));
  if (PARTS.includes('game')) await gameplay().catch((e) => note(`Gameplay stopped: ${e.stack || e.message}`));
  fs.writeFileSync(path.join(OUT, 'rec', 'notes.txt'), notes.join('\n'));
  try { ws?.close(); } catch { /* */ }
  setTimeout(() => process.exit(0), 500);
})();
