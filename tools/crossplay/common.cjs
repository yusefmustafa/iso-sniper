/** Shared pieces of the cross-platform stress run: round timing, game links, result records. */

/** Rounds with their wall-clock start (t0) and a room code every machine derives the same way. */
function plan(rounds, start, slot, tag) {
  tag ??= Math.floor(start / 1000).toString(36);
  return rounds.map((rd, i) => ({
    ...rd,
    rooms: rd.rooms.map((m) => ({ ...m, t0: start + i * slot * 1000, code: `xp${tag}${m.id}`.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 32) })),
  }));
}

/** The link a platform opens for a room: a bot that plays (and, on the host, creates the room). */
function gameUrl({ base, room, label, level = 'normal', draw = true, turn = '', extra = '', me, applog = false }) {
  const q = new URLSearchParams();
  q.set('bot', level);
  q.set('name', label);
  if (draw) q.set('watch', '');
  if (room.host === me) { q.set('host', String(room.players.length)); q.set('wait', '100'); }
  q.set('attract', 'off');
  if (turn) q.set('turn', turn);
  if (applog) q.set('applog', '');
  for (const [k, v] of new URLSearchParams(extra)) q.set(k, v);
  const query = q.toString().replace(/=(?=&|$)/g, '');
  return base === 'app' ? { query, room: room.code } : `${base}?${query}#${room.code}`;
}

function emptyResult({ id, label, platform, round, room, slot, start }) {
  return {
    id, label, platform, runner: process.env.CROSSPLAY_RUNNER || null, round, room: room.id, code: room.code, players: room.players, host: room.host, rejoinPlanned: room.rejoin === id,
    kind: room.players.length > 2 ? 'ffa' : '1v1', t0: room.t0, slot, start,
    openedAt: null, joinedAt: null, startedAt: null, reloadAt: null, rejoinedAt: null,
    names: null, samples: [], hashes: {}, final: null, sessions: [], lastMode: null, lastLobby: null, messages: [], errors: [], readErrors: 0, error: null,
  };
}

/** Folds one reading of the page (web-player read() or the app's json log line) into the record. */
function addSample(r, s, now, isFinal = false) {
  const net = s.net;
  const online = s.mode === 'online';
  const amHost = r.host === r.id;
  if (!r.joinedAt && (online || (s.lobby === 'room' && (!amHost || s.peers > 0)))) r.joinedAt = now;
  if (online && !r.startedAt) r.startedAt = now;
  // The reloaded page is back in the running match (the first reading after a reload comes from the new page).
  if (online && r.reloadAt && !r.rejoinedAt && now > r.reloadAt + 500) r.rejoinedAt = now;
  if (online && s.names) r.names = s.names;
  for (const [f, h] of s.hashes ?? []) r.hashes[f] = h;
  if (s.message && r.messages.at(-1) !== s.message) r.messages.push(s.message);
  r.lastMode = s.mode; r.lastLobby = s.lobby;
  if (net) {
    // One entry per page session (a reload starts the netcode's counters again).
    const sess = r.sessions.at(-1);
    if (!sess || net.frame < sess.frame - 5) r.sessions.push({ local: net.local, owners: net.owners, frame: net.frame, stats: net });
    else Object.assign(sess, { frame: net.frame, stats: net, owners: net.owners });
    r.final = net;
  }
  r.samples.push({
    t: Math.round((now - r.t0) / 1000), mode: s.mode, lobby: s.lobby, peers: s.peers, fps: s.fps ?? null, turn: s.turn ?? null,
    frame: net?.frame ?? null, rtt: net ? net.peers.map((p) => Math.round(p.rttMs)) : null, rb: net?.rollbacks ?? null, stalls: net?.stalls ?? null,
    delay: net?.inputDelay ?? null, desync: net?.desyncFrame ?? null, resyncs: net?.resyncs ?? null, drops: net?.drops ?? null, score: s.score ?? null, final: isFinal || undefined,
  });
}

module.exports = { plan, gameUrl, emptyResult, addSample };
