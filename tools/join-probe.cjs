/**
 * Measures joining a room on the live site over the real internet: how long a guest takes to
 * reach the host, whether it gets there at all, and which way WebRTC connected (direct or not).
 * No game is played. The "Join probe" workflow runs a host on one GitHub machine and guests on
 * others (different networks), plus same-machine pairs that test only the Nostr signaling.
 *
 *   node tools/join-probe.cjs --role host  --room abc123 [--seats 4] [--stay 240]
 *   node tools/join-probe.cjs --role guest --room abc123 [--timeout 90]
 *   node tools/join-probe.cjs --role pair  [--tries 5]       # host + guest in one machine, N rooms
 *
 * --query adds URL params (relay=ws://localhost:7777 with `npm run relay` for a local test).
 * --base defaults to https://snipefight.com/. Writes join-probe.json; exits 1 if a guest failed.
 */
const fs = require('fs');
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const role = opt('role', 'pair');
const base = opt('base', 'https://snipefight.com/');
const label = opt('label', role);
const timeoutS = Number(opt('timeout', '90'));
const extra = opt('query', ''); // e.g. relay=ws://localhost:7777 for a local test
const q = (s) => (extra ? `${s}&${extra}` : s);

// Records every RTCPeerConnection's ICE states and gathered candidate types, page-side.
const INSTRUMENT = () => {
  const log = (window.__probe = { pcs: [] });
  const Orig = window.RTCPeerConnection;
  window.RTCPeerConnection = function (...a) {
    const pc = new Orig(...a);
    const rec = { created: performance.now(), states: [], local: {}, remote: {}, servers: (a[0]?.iceServers || []).map((s) => [].concat(s.urls).join(' ')) };
    log.pcs.push(rec);
    pc.addEventListener('icecandidate', (e) => { if (e.candidate?.type) rec.local[e.candidate.type] = (rec.local[e.candidate.type] || 0) + 1; });
    const add = pc.addIceCandidate.bind(pc);
    pc.addIceCandidate = (c, ...rest) => { const t = / typ (\w+)/.exec(c?.candidate || '')?.[1]; if (t) rec.remote[t] = (rec.remote[t] || 0) + 1; return add(c, ...rest); };
    pc.addEventListener('icegatheringstatechange', () => rec.states.push(`gather-${pc.iceGatheringState}@${Math.round(performance.now() - rec.created)}`));
    pc.addEventListener('iceconnectionstatechange', () => rec.states.push(`${pc.iceConnectionState}@${Math.round(performance.now() - rec.created)}`));
    rec.pc = pc;
    return pc;
  };
  window.RTCPeerConnection.prototype = Orig.prototype;
};

/** Which candidate types the connected pair uses, for each live connection. */
const paths = (page) => page.evaluate(async () => {
  const out = [];
  for (const rec of window.__probe?.pcs ?? []) {
    let pair = null;
    try {
      const stats = await rec.pc.getStats();
      stats.forEach((r) => { if (r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated || r.selected)) pair ??= r; });
      if (pair) pair = `${stats.get(pair.localCandidateId)?.candidateType}->${stats.get(pair.remoteCandidateId)?.candidateType}`;
    } catch {}
    out.push({ states: rec.states.join(' '), local: rec.local, remote: rec.remote, pair, servers: rec.servers.length });
  }
  return out;
}).catch(() => []);

async function open(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: 480, height: 270 } });
  await ctx.addInitScript(INSTRUMENT);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  return { ctx, page, errors };
}

const lobbyOf = (page) => page.evaluate(() => {
  const g = window.__iso;
  return { mode: g.mode, kind: g.lobby.kind, status: g.lobby.status ?? null, message: g.lobby.message ?? null, hostFound: !!g.room?.state.hostFound, peers: g.mesh?.peers().length ?? 0 };
}).catch(() => null);

/** Guest: open the link, wait until the host is found (or the game gives up), report. */
async function guest(browser, room) {
  const t0 = Date.now();
  const g = await open(browser, `${base}?${q(`bot&name=${encodeURIComponent(label)}`)}#${room}`);
  let s = null, ms = null;
  while (Date.now() - t0 < timeoutS * 1000) {
    await g.page.waitForTimeout(250);
    s = await lobbyOf(g.page);
    if (s?.hostFound) { ms = Date.now() - t0; break; }
    if (s && s.kind !== 'connecting' && s.kind !== 'room' && s.kind !== 'invite') break; // the game ended the attempt
  }
  const result = { label, room, ok: ms !== null, ms, last: s, rtc: await paths(g.page), errors: g.errors.slice(0, 5) };
  await g.ctx.close();
  return result;
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required'] });
  const results = [];
  if (role === 'host') {
    const room = opt('room');
    const h = await open(browser, `${base}?${q(`bot&host=${opt('seats', '4')}&name=Probe%20Host`)}#${room}`);
    const stay = Number(opt('stay', '240')) * 1000, t0 = Date.now();
    while (Date.now() - t0 < stay) { await h.page.waitForTimeout(15000); console.log(JSON.stringify(await lobbyOf(h.page))); }
    results.push({ label, room, host: true, rtc: await paths(h.page), errors: h.errors.slice(0, 5) });
  } else if (role === 'guest') {
    results.push(await guest(browser, opt('room')));
  } else {
    const tries = Number(opt('tries', '5'));
    for (let i = 0; i < tries; i++) {
      const room = `probe${Date.now().toString(36)}${i}`;
      const h = await open(browser, `${base}?${q('bot&host=2&name=Probe%20Host')}#${room}`);
      await h.page.waitForTimeout(1500);
      const r = await guest(browser, room);
      r.hostRtc = await paths(h.page);
      await h.ctx.close();
      results.push(r);
      console.log(`try ${i + 1}: ${r.ok ? `joined in ${r.ms} ms` : `FAILED (${r.last?.status || r.last?.message || r.last?.kind})`}`);
    }
  }
  await browser.close();
  fs.writeFileSync('join-probe.json', JSON.stringify(results, null, 1));
  for (const r of results) for (const p of [...r.rtc, ...(r.hostRtc ?? [])]) console.log(`rtc ${r.label}: pair ${p.pair} | local ${JSON.stringify(p.local)} remote ${JSON.stringify(p.remote)} | ${p.states}`);
  const lines = results.filter((r) => !r.host).map((r) => `| ${r.label} | ${r.room} | ${r.ok ? `yes, ${(r.ms / 1000).toFixed(1)} s` : '**NO**'} | ${r.rtc.map((p) => p.pair || p.states || '-').join(', ')} | ${r.ok ? '' : (r.last?.message || r.last?.status || r.last?.kind || '')} |`);
  if (lines.length) {
    const table = ['| who | room | joined | ICE pair / states | what the game said |', '|---|---|---|---|---|', ...lines].join('\n');
    console.log(table);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Join probe: ${label}\n\n${table}\n`);
  } else console.log(JSON.stringify(results, null, 1));
  process.exit(results.some((r) => !r.host && !r.ok) ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
