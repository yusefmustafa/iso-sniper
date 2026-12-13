/**
 * A throwaway TURN relay for one test machine (yusef 2026-12-12: OK on the Mac test machine; NOT the
 * game's Cloudflare relay). Safari and the iPhone web view offer WebRTC no local addresses without a
 * camera permission, only the machine's public one, so two WebKit players on the same machine (or
 * on the same home network, if the router doesn't loop traffic back) can only meet through a relay.
 * Real players get the game's relay; this stands in for it on the test machine.
 *
 *   node tools/crossplay/local-turn.cjs [turnPort 3478] [httpPort 4181]
 * Players open the game with ?turn=http://localhost:4181/ (the same JSON shape as /api/turn), or the
 * same JSON as a data: URL (mac-run.sh does that: the iOS app can't fetch plain http).
 * Needs `npm install --no-save node-turn`.
 */
const http = require('http');
const Turn = require('node-turn');
const turnPort = Number(process.argv[2] || 3478);
const httpPort = Number(process.argv[3] || 4181);
const user = 'crossplay', pass = 'crossplay';
new Turn({ listeningPort: turnPort, listeningIps: ['127.0.0.1'], relayIps: ['127.0.0.1'], authMech: 'long-term', credentials: { [user]: pass }, debugLevel: 'WARN' }).start();
http.createServer((req, res) => {
  res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ iceServers: [{ urls: [`turn:127.0.0.1:${turnPort}?transport=udp`], username: user, credential: pass }], ttl: 86400 }));
}).listen(httpPort, () => console.log(`local TURN on 127.0.0.1:${turnPort}, credentials at http://localhost:${httpPort}/`));
