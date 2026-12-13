// The sound effects for an ad cut made from tools/ad-clip.cjs footage: the game's own synthesized sounds, rendered
// off-line at the times they land in the edit (the same trick as the highlight reel, src/replay/reel.ts).
// Run `npx vite --port 5179` first, then:
//   node tools/ad-audio.cjs <cues.json> <out.wav> <seconds>
// cues.json: [{ t: seconds in the edit, events: SimEvent[], view: { me, seriesDone, pos, mine, places } }] (the
// `sounds` entries of ad-clip's log.json, with `t` set by the editor).
const { chromium } = require('playwright');
const fs = require('fs');

(async () => {
  const [cuesFile, out, secs] = process.argv.slice(2);
  const cues = JSON.parse(fs.readFileSync(cuesFile, 'utf8'));
  const b = await chromium.launch();
  const page = await b.newPage();
  await page.goto(process.env.URL || 'http://localhost:5179/duelsprite.html');
  const wav = await page.evaluate(async ({ cues, seconds }) => {
    const { Sfx } = await import('/src/render/audio.ts');
    const rate = 48000, len = Math.ceil(seconds * rate);
    const off = new OfflineAudioContext(2, len, rate);
    let now = 0;
    const ctxProxy = new Proxy(off, { get(t, k) { if (k === 'currentTime') return now; const v = Reflect.get(t, k, t); return typeof v === 'function' ? v.bind(t) : v; } });
    const sfx = new Sfx();
    sfx.attach(ctxProxy); // the game's own mix chain: limiter and soft clip
    for (const c of cues) {
      now = c.t;
      const v = c.view;
      const view = { me: v.me, seriesDone: v.seriesDone, pos: (i) => v.pos[i] ?? null, mine: (i) => !!v.mine[i], place: (x, z) => v.places[`${x},${z}`] ?? { pan: 0, near: 1, offscreen: false } };
      try { sfx.play(c.events, view); } catch (e) { console.log('skip', e.message); }
    }
    const buf = await off.startRendering();
    // 16-bit WAV
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    const data = new DataView(new ArrayBuffer(44 + len * 4));
    const w = (o, s) => [...s].forEach((ch, i) => data.setUint8(o + i, ch.charCodeAt(0)));
    w(0, 'RIFF'); data.setUint32(4, 36 + len * 4, true); w(8, 'WAVEfmt '); data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, 2, true);
    data.setUint32(24, rate, true); data.setUint32(28, rate * 4, true); data.setUint16(32, 4, true); data.setUint16(34, 16, true); w(36, 'data'); data.setUint32(40, len * 4, true);
    for (let i = 0; i < len; i++) { data.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true); data.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true); }
    let s = ''; const u8 = new Uint8Array(data.buffer);
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return btoa(s);
  }, { cues, seconds: Number(secs) });
  fs.writeFileSync(out, Buffer.from(wav, 'base64'));
  console.log('wrote', out);
  await b.close();
})();
