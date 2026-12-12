/**
 * One browser platform in a cross-platform stress run (see crossplay.yml): a Snipefight bot in a
 * real browser engine (Chromium, Firefox or WebKit, optionally as a phone) that plays every round
 * of the schedule it is in, over the real internet, and records what it sees.
 *
 *   node tools/crossplay/web-player.cjs --id chrome --label Chrome --browser chromium \
 *     --ids chrome,firefox,... --start <epoch ms> [--device "iPhone 15 landscape"] [--slot 300]
 *
 * --base     the build to play (default http://localhost:4173/)
 * --query    extra URL params for the game (e.g. relay=ws://localhost:7777 for a local test)
 * --turn     TURN credentials URL (?turn=), empty = the game's default
 * --draw 0   don't draw the game (the bot plays blind; for slow machines)
 * --headed 1 run the browser in a window (Linux CI: under xvfb-run)
 * --out      folder for round-*.json (default crossplay-out/<id>)
 * Writes one JSON file per round it plays; see report.cjs for the fields.
 */
const fs = require('fs');
const path = require('path');
const pw = require('playwright');
const { schedule } = require('./schedule.cjs');
const { plan, gameUrl, emptyResult, addSample } = require('./common.cjs');

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const id = opt('id');
const label = opt('label', id);
const browserName = opt('browser', 'chromium');
const device = opt('device', '');
const ids = opt('ids', '').split(',').filter(Boolean);
const start = Number(opt('start', String(Date.now() + 5000)));
const slot = Number(opt('slot', '300'));
const cycles = Number(opt('cycles', '1'));
const ffaRounds = Number(opt('ffa', '2'));
const base = opt('base', 'http://localhost:4173/');
const draw = opt('draw', '1') !== '0';
const out = opt('out', path.join('crossplay-out', id || 'x'));
const extra = opt('query', '');
const turn = opt('turn', '');
const level = opt('level', 'normal');
const tag = opt('tag', undefined);
const headless = opt('headed', '0') !== '1'; // --headed 1: a real window (under xvfb-run on Linux CI: Firefox only gets WebGL there)
if (!id || !ids.includes(id)) { console.error('need --id that is one of --ids'); process.exit(2); }

const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function launch() {
  const chromiumArgs = ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required',
    // Real local addresses in WebRTC offers (not mDNS .local names): CI machines (and the Android emulator) can't resolve those.
    '--disable-features=WebRtcHideLocalIpsWithMdns'];
  if (browserName === 'chromium') return pw.chromium.launch({ headless, args: chromiumArgs });
  if (browserName === 'firefox') {
    return pw.firefox.launch({
      headless,
      firefoxUserPrefs: {
        'media.autoplay.default': 0, 'dom.min_background_timeout_value': 4, 'dom.timeout.enable_budget_timer_throttling': false,
        'media.peerconnection.ice.obfuscate_host_addresses': false,
        // CI machines have no GPU and Firefox blocklists their software GL; the game needs WebGL to start.
        // Run 4: Playwright's Firefox gathered no ICE candidates at all on GitHub's Linux machines.
        'media.peerconnection.ice.no_host': false, 'media.peerconnection.ice.default_address_only': false,
        'media.peerconnection.ice.proxy_only': false, 'media.peerconnection.ice.relay_only': false, 'media.peerconnection.ice.loopback': true,
        'media.peerconnection.enabled': true,
        'webgl.force-enabled': true, 'webgl.disabled': false, 'webgl.enable-webgl2': true,
      },
    });
  }
  return pw.webkit.launch({ headless });
}

function contextOptions() {
  if (device) {
    const d = pw.devices[device];
    if (!d) throw new Error(`unknown device ${device}`);
    const { defaultBrowserType, ...rest } = d;
    // Firefox has no isMobile; keep touch + size.
    if (browserName === 'firefox') delete rest.isMobile;
    return rest;
  }
  return { viewport: { width: 960, height: 540 } };
}

/** What the page shows right now (the same fields the app prints in its SNIPEFIGHT_APPLOG json line). */
const read = (page) => page.evaluate(() => {
  const g = window.__iso, s = g?.session;
  if (!g) return null;
  const w = window;
  w.__xpSent ??= -1;
  const hashes = [];
  if (s) for (const [f, h] of s.hashes.local) if (f > w.__xpSent) { hashes.push([f, h]); w.__xpSent = Math.max(w.__xpSent, f); }
  return {
    mode: g.mode, lobby: g.lobby.kind, message: g.lobby.message ?? null, peers: g.mesh?.peers().length ?? 0,
    names: g.names, score: g.state?.score, round: g.state?.round, fps: null, turn: null,
    net: s ? { frame: s.frame, local: s.local, owners: s.owners, ...s.stats, peers: s.peerStats() } : null,
    hashes,
  };
}).catch((e) => ({ error: String(e).slice(0, 200) }));

async function playRound(browser, round, room) {
  const r = emptyResult({ id, label, platform: label, round, room, slot, start });
  const url = gameUrl({ base, room, label, level, draw, turn, extra, me: id });
  r.url = url;
  const ctx = await browser.newContext(contextOptions());
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => { errors.push(e.message.slice(0, 300)); });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 300)}`); });
  // Every WebRTC connection's states and candidate types (why a join failed).
  await page.addInitScript(() => {
    const Orig = window.RTCPeerConnection;
    if (!Orig) return;
    const log = (window.__xpPcs = []);
    window.RTCPeerConnection = function (...a) {
      const pc = new Orig(...a);
      const rec = { t: Date.now(), states: [], local: {}, remote: {} };
      log.push(rec);
      pc.addEventListener('icecandidate', (e) => { const t = e.candidate?.type || / typ (\w+)/.exec(e.candidate?.candidate || '')?.[1]; if (t) rec.local[t] = (rec.local[t] || 0) + 1; });
      const add = pc.addIceCandidate.bind(pc);
      pc.addIceCandidate = (c, ...rest) => { const t = / typ (\w+)/.exec(c?.candidate || '')?.[1]; if (t) rec.remote[t] = (rec.remote[t] || 0) + 1; return add(c, ...rest); };
      pc.addEventListener('iceconnectionstatechange', () => rec.states.push(`${pc.iceConnectionState}@${Date.now() - rec.t}`));
      return pc;
    };
    window.RTCPeerConnection.prototype = Orig.prototype;
  });
  // FPS in the page, like the app's log line.
  await page.addInitScript(() => {
    let n = 0, t = performance.now();
    window.__xpFps = 0;
    const tick = () => { n++; const now = performance.now(); if (now - t >= 4000) { window.__xpFps = (n * 1000) / (now - t); n = 0; t = now; } requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  const t0 = Date.now();
  r.openedAt = t0;
  await page.goto(url, { timeout: 60_000 }).catch((e) => { r.error = `load: ${e.message.slice(0, 200)}`; });
  const roundEnd = room.t0 + slot * 1000 - 25_000;
  let reloaded = false;
  while (Date.now() < roundEnd) {
    await sleep(3000);
    const s = await read(page);
    if (!s || s.error) { if (s?.error) r.readErrors++; continue; }
    s.fps = await page.evaluate(() => Math.round(window.__xpFps * 10) / 10).catch(() => null);
    addSample(r, s, Date.now());
    // The planned reload: this platform leaves mid-match and opens the link again (rejoin test).
    if (room.rejoin === id && !reloaded && r.startedAt && Date.now() - r.startedAt > 45_000) {
      reloaded = true;
      r.reloadAt = Date.now();
      log(`${room.id}: reloading the page mid-match (rejoin test)`);
      await page.goto('about:blank').catch(() => {});
      await page.goto(url, { timeout: 60_000 }).catch((e) => { r.error = `reload: ${e.message.slice(0, 200)}`; });
    }
  }
  const s = await read(page);
  if (s && !s.error) addSample(r, s, Date.now(), true);
  r.rtc = await page.evaluate(() => (window.__xpPcs || []).map((p) => ({ states: p.states.join(' '), local: p.local, remote: p.remote }))).catch(() => null);
  r.errors = [...new Set(errors)].slice(0, 30);
  await Promise.race([ctx.close().catch(() => {}), sleep(15_000)]);
  return r;
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const rounds = plan(schedule(ids, cycles, { ffaRounds, rejoinAll: opt('rejoin', '') === 'all' }), start, slot, tag);
  // Never outlive the schedule (a hung browser or simulator call would hold the whole machine's job).
  setTimeout(() => { log('schedule deadline passed: exiting'); process.exit(0); }, Math.max(60_000, start + rounds.length * slot * 1000 + 120_000 - Date.now())).unref();
  const mine = rounds.flatMap((rd, i) => rd.rooms.filter((m) => m.players.includes(id)).map((m) => ({ i, room: m })));
  log(`${label} (${browserName}${device ? `, ${device}` : ''}): ${mine.length} rounds, first at ${new Date(mine[0]?.room.t0 ?? 0).toISOString()}`);
  const browser = await launch();
  log('browser', browser.version());
  for (const { i, room } of mine) {
    if (Date.now() > room.t0 + 90_000) { log(`${room.id}: too late to join (missed)`); fs.writeFileSync(path.join(out, `round-${room.id}.json`), JSON.stringify({ ...emptyResult({ id, label, platform: label, round: i, room, slot, start }), error: 'missed: player not ready in time' })); continue; }
    await sleep(room.t0 - Date.now() + (room.host === id ? 0 : 5000)); // the host opens the room first
    log(`${room.id}: ${room.players.join(' v ')} (host ${room.host}) room ${room.code}`);
    const r = await playRound(browser, i, room);
    fs.writeFileSync(path.join(out, `round-${room.id}.json`), JSON.stringify(r));
    log(`${room.id}: joined ${r.joinedAt ? `${((r.joinedAt - r.openedAt) / 1000).toFixed(1)} s` : 'NO'}, started ${r.startedAt ? 'yes' : 'NO'}, frames ${r.final?.frame ?? '-'}, desync ${r.final?.desyncFrame ?? 'none'}, resyncs ${r.final?.resyncs ?? 0}, drops ${r.final?.drops ?? 0}${r.reloadAt ? `, rejoined ${r.rejoinedAt ? `in ${((r.rejoinedAt - r.reloadAt) / 1000).toFixed(1)} s` : 'NO'}` : ''}${r.error ? `, error ${r.error}` : ''}`);
    if (!r.startedAt) log(`${room.id}: last ${r.lastMode}/${r.lastLobby} ${JSON.stringify(r.messages.slice(-2))} errors ${JSON.stringify(r.errors.slice(0, 3))} rtc ${JSON.stringify(r.rtc)}`);
  }
  await Promise.race([browser.close(), sleep(15_000)]);
  log('schedule done');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
