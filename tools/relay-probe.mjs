/**
 * Checks the public Nostr relays that online matches use to find each other (signaling).
 *
 * Trystero picks the same 5 relays for every player from the app id, so if those 5 are slow,
 * rate limited or refuse our events, nobody can join a room. For every relay this does exactly
 * what a player does: connect, subscribe to a room topic, publish one signed ephemeral event,
 * and wait for the relay to accept it and echo it back.
 *
 *   node tools/relay-probe.mjs            # the 5 in use + the rest of Trystero's list
 *   node tools/relay-probe.mjs wss://a wss://b
 *
 * Needs Node 22+ (global WebSocket). Writes relay-probe.json and prints a table.
 */
import fs from 'node:fs';
import { getRelays } from '@trystero-p2p/core';
import { defaultRelayUrls } from '@trystero-p2p/nostr';
import { createEvent, createSigner, topicToKind } from '../node_modules/@trystero-p2p/nostr/dist/protocol.mjs';

const APP_ID = 'snipefight.v1'; // keep in step with src/net/webrtc.ts
const inUse = getRelays({ appId: APP_ID }, defaultRelayUrls, 5, true);
const urls = process.argv.slice(2).length ? process.argv.slice(2) : [...inUse, ...defaultRelayUrls.filter((u) => !inUse.includes(u))];
const TIMEOUT = 10_000;

function probe(url) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const r = { url, inUse: inUse.includes(url), connectMs: null, okMs: null, echoMs: null, accepted: null, note: '' };
    let ws;
    const done = (note) => { if (note && !r.note) r.note = note; clearTimeout(timer); try { ws?.close(); } catch {} resolve(r); };
    const timer = setTimeout(() => done(r.connectMs === null ? 'connect timeout' : r.echoMs === null ? 'no echo' : ''), TIMEOUT);
    const topic = `probe-${Math.random().toString(36).slice(2)}`;
    try { ws = new WebSocket(url); } catch (e) { done(`throw ${e.message}`); return; }
    ws.onerror = () => done('socket error');
    ws.onclose = (e) => done(`closed ${e.code} ${e.reason || ''}`.trim());
    ws.onopen = async () => {
      r.connectMs = Date.now() - t0;
      ws.send(JSON.stringify(['REQ', 'p', { kinds: [topicToKind(topic)], '#x': [topic], since: Math.floor(Date.now() / 1000) - 60 }]));
      const signer = createSigner();
      ws.send(await createEvent(topic, JSON.stringify({ probe: true }), signer));
    };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(String(e.data)); } catch { return; }
      if (m[0] === 'OK') { r.okMs = Date.now() - t0; r.accepted = !!m[2]; if (!m[2]) { r.note = `rejected: ${m[3] ?? ''}`; done(); } }
      else if (m[0] === 'EVENT' && m[1] === 'p') { r.echoMs = Date.now() - t0; done(); }
      else if (m[0] === 'NOTICE' || m[0] === 'CLOSED' || m[0] === 'AUTH') { r.note = `${m[0]} ${String(m[m.length - 1]).slice(0, 80)}`; if (m[0] !== 'NOTICE') done(); }
    };
  });
}

const results = await Promise.all(urls.map(probe));
fs.writeFileSync('relay-probe.json', JSON.stringify({ at: new Date().toISOString(), inUse, results }, null, 2));
const ok = (r) => r.echoMs !== null;
const lines = ['| relay | used by game | works | connect ms | echo ms | note |', '|---|---|---|---|---|---|'];
for (const r of results) lines.push(`| ${r.url} | ${r.inUse ? 'yes' : ''} | ${ok(r) ? 'yes' : '**NO**'} | ${r.connectMs ?? ''} | ${r.echoMs ?? ''} | ${r.note} |`);
const usedOk = results.filter((r) => r.inUse && ok(r)).length;
lines.push('', `Relays the game uses that work: **${usedOk} of ${inUse.length}**. Whole list: ${results.filter(ok).length} of ${results.length}.`);
console.log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Nostr relays\n\n${lines.join('\n')}\n`);
