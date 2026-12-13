/**
 * The iOS or Android app as one platform in a cross-platform stress run (see crossplay.yml).
 * Drives the app on a simulator/emulator from the machine around it: for every round it is in,
 * it (re)starts the app straight into the room as a bot, reads the app's SNIPEFIGHT_APPLOG json
 * lines (src/native.ts, ?applog) from the device log, and records the round like web-player.cjs.
 *
 *   node tools/crossplay/app-player.cjs --os android --id android --label "Android app" --ids ... --start <ms>
 *   node tools/crossplay/app-player.cjs --os ios --udid <sim> --id ios --label "iPhone app" --ids ... --start <ms>
 *   node tools/crossplay/app-player.cjs --os desktop --app electron --id steam --label "Steam" --ids ... --start <ms>
 *
 * Android: the app is opened by deep link (snipefight://join/ROOM?query). iOS: a simctl-opened
 * custom link asks "Open in Snipefight?", so the app's start page is pointed at a small ci.html
 * written into the installed app (capacitor.config.json appStartPath = ci.html, set up by the
 * workflow) that forwards to ./?query#ROOM. Desktop (the Steam build, desktop/): the app is started
 * with --join=ROOM --query=... (see docs/desktop.md) and prints the log lines to stdout; --app is
 * its executable, or "electron" to run desktop/ from source.
 */
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { schedule } = require('./schedule.cjs');
const { plan, gameUrl, emptyResult, addSample } = require('./common.cjs');

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const os = opt('os', 'android');
const id = opt('id', os);
const label = opt('label', id);
const ids = opt('ids', '').split(',').filter(Boolean);
const start = Number(opt('start', String(Date.now() + 5000)));
const slot = Number(opt('slot', '300'));
const cycles = Number(opt('cycles', '1'));
const ffaRounds = Number(opt('ffa', '2'));
const draw = opt('draw', '1') !== '0';
const out = opt('out', path.join('crossplay-out', id));
const extra = opt('query', '');
const turn = opt('turn', '');
const level = opt('level', 'normal');
const udid = opt('udid', 'booted');
const tag = opt('tag', undefined);
const appExe = opt('app', 'electron');
const PKG = 'com.snipefight.app';
if (!ids.includes(id)) { console.error('need --id that is one of --ids'); process.exit(2); }

const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const run = (cmd, a, o = {}) => { try { return execFileSync(cmd, a, { encoding: 'utf8', timeout: 20_000, ...o }); } catch (e) { log(`${cmd} ${a.join(' ')} failed: ${String(e.message).slice(0, 200)}`); return ''; } };

let current = null; // the round being recorded: lines go to it
fs.mkdirSync(out, { recursive: true });
const rawLog = fs.createWriteStream(path.join(out, 'app-console.txt'));

function onLine(line) {
  if (!/SNIPEFIGHT_APPLOG|Error|error|exception/i.test(line)) return;
  rawLog.write(line + '\n');
  const m = /SNIPEFIGHT_APPLOG json (\{.*\})\s*$/.exec(line);
  if (!current) return;
  if (m) {
    try { addSample(current, JSON.parse(m[1]), Date.now()); } catch (e) { current.readErrors++; }
  } else if (/exception|uncaught|TypeError|ReferenceError/i.test(line) && !/SNIPEFIGHT_APPLOG/.test(line) && (os !== 'android' || /Capacitor|chromium|Console/.test(line))) {
    if (current.errors.length < 30) current.errors.push(line.slice(0, 300));
  }
}

function stream(proc) {
  let buf = '';
  const feed = (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i)); buf = buf.slice(i + 1); } };
  proc.stdout.on('data', feed);
  proc.stderr.on('data', feed);
}

// ---- Android
let logcat = null;
function androidOpen(link) {
  run('adb', ['shell', 'am', 'force-stop', PKG]);
  run('adb', ['shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', `'${link}'`, PKG]);
}

// ---- iOS
let iosApp = null;
let iosConsole = null;
function iosOpen(q, code) {
  if (!iosApp) iosApp = run('xcrun', ['simctl', 'get_app_container', udid, PKG, 'app']).trim();
  fs.writeFileSync(path.join(iosApp, 'public', 'ci.html'), `<!doctype html><script>location.replace("./?${q}#${code}")</script>`);
  iosStop();
  iosConsole = spawn('xcrun', ['simctl', 'launch', '--console-pty', udid, PKG]);
  stream(iosConsole);
}

/** Close the app. `simctl terminate` can hang for minutes on a busy CI Mac, and then the next
 *  launch never happens (the app sat out whole rounds), so kill the app's process on the host first
 *  (simulator apps are ordinary Mac processes) and give terminate only a short try after. */
function iosStop() {
  iosConsole?.kill('SIGKILL');
  iosConsole = null;
  if (iosApp) run('pkill', ['-9', '-f', `${iosApp}/App`], { timeout: 5_000 });
  run('xcrun', ['simctl', 'terminate', udid, PKG], { timeout: 8_000 });
}

// ---- Desktop (Steam build)
let desk = null;
function deskOpen(query, code) {
  desk?.kill('SIGKILL');
  const cmd = appExe === 'electron' ? 'desktop/node_modules/.bin/electron' : appExe;
  const a = [...(appExe === 'electron' ? ['desktop'] : []), `--join=${code}`, `--query=${query}`, '--windowed', '--width=960', '--height=540', '--allow-multiple', '--no-mdns', `--quit-after=${slot}`];
  if (process.platform === 'linux') a.push('--no-sandbox');
  desk = spawn(cmd, a, { env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
  stream(desk);
}

function open(room) {
  const { query, room: code } = gameUrl({ base: 'app', room, label, level, draw, turn, extra: `applog${extra ? `&${extra}` : ''}`, me: id });
  current.url = `${os}:${query}#${code}`;
  if (os === 'android') androidOpen(`snipefight://join/${code}?${query}`);
  else if (os === 'desktop') deskOpen(query, code);
  else iosOpen(query, code);
}

(async () => {
  if (os === 'android') {
    run('adb', ['logcat', '-c']);
    logcat = spawn('adb', ['logcat', '-v', 'time']);
    stream(logcat);
  }
  const rounds = plan(schedule(ids, cycles, { ffaRounds, rejoinAll: opt('rejoin', '') === 'all' }), start, slot, tag);
  // Never outlive the schedule (a hung browser or simulator call would hold the whole machine's job).
  setTimeout(() => { log('schedule deadline passed: exiting'); process.exit(0); }, Math.max(60_000, start + rounds.length * slot * 1000 + 120_000 - Date.now())).unref();
  const mine = rounds.flatMap((rd, i) => rd.rooms.filter((m) => m.players.includes(id)).map((m) => ({ i, room: m })));
  log(`${label} (${os}): ${mine.length} rounds, first at ${new Date(mine[0]?.room.t0 ?? 0).toISOString()}`);
  for (const { i, room } of mine) {
    const file = path.join(out, `round-${room.id}.json`);
    if (Date.now() > room.t0 + 90_000) { log(`${room.id}: too late to join (missed)`); fs.writeFileSync(file, JSON.stringify({ ...emptyResult({ id, label, platform: label, round: i, room, slot, start }), error: 'missed: player not ready in time' })); continue; }
    await sleep(room.t0 - Date.now() + (room.host === id ? 0 : 5000));
    log(`${room.id}: ${room.players.join(' v ')} (host ${room.host}) room ${room.code}`);
    current = emptyResult({ id, label, platform: label, round: i, room, slot, start });
    current.openedAt = Date.now();
    open(room);
    const end = room.t0 + slot * 1000 - 25_000;
    let reloaded = false;
    while (Date.now() < end) {
      await sleep(2000);
      if (room.rejoin === id && !reloaded && current.startedAt && Date.now() - current.startedAt > 45_000) {
        reloaded = true;
        current.reloadAt = Date.now();
        log(`${room.id}: closing and reopening the app mid-match (rejoin test)`);
        open(room);
      }
    }
    const r = current;
    current = null;
    // The app keeps playing into the next slot otherwise.
    if (os === 'android') run('adb', ['shell', 'am', 'force-stop', PKG]);
    else if (os === 'desktop') { desk?.kill('SIGKILL'); desk = null; } else iosStop();
    fs.writeFileSync(file, JSON.stringify(r));
    if (!r.startedAt || (r.reloadAt && !r.rejoinedAt)) log(`${room.id}: last ${r.lastMode}/${r.lastLobby} ${JSON.stringify(r.messages.slice(-3))} errors ${JSON.stringify(r.errors.slice(0, 3))} samples after open/reload: ${JSON.stringify(r.samples.filter((x) => !r.reloadAt || x.t * 1000 + r.t0 > r.reloadAt).slice(0, 8).map((x) => [x.t, x.mode, x.lobby, x.peers]))}`);
    log(`${room.id}: joined ${r.joinedAt ? `${((r.joinedAt - r.openedAt) / 1000).toFixed(1)} s` : 'NO'}, started ${r.startedAt ? 'yes' : 'NO'}, frames ${r.final?.frame ?? '-'}, desync ${r.final?.desyncFrame ?? 'none'}, resyncs ${r.final?.resyncs ?? 0}, drops ${r.final?.drops ?? 0}, fps ${r.samples.filter((s) => s.mode === 'online' && s.fps).map((s) => s.fps).slice(-3).join('/')}${r.reloadAt ? `, rejoined ${r.rejoinedAt ? `in ${((r.rejoinedAt - r.reloadAt) / 1000).toFixed(1)} s` : 'NO'}` : ''}`);
  }
  logcat?.kill();
  iosConsole?.kill();
  rawLog.end();
  log('schedule done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
