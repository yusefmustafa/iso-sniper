import { joinRoom } from 'trystero';
import { getTurnServers } from './turn';
import type { NetMessage } from './channel';
import { Handlers, type Mesh } from './mesh';
import { packFast, unpackFast } from './wire';
import { MAX_PLAYERS } from '../sim/types';
import { track } from '../analytics';

/**
 * Online transport: direct WebRTC connections between every pair of browsers
 * in a room (a full mesh, up to six).
 *
 * Trystero finds the other players through public Nostr relays (free, no
 * server of our own) and sets up each RTCPeerConnection. Its own data channel
 * is reliable and ordered, which we use for the lobby. For the 60 Hz input
 * stream we open a second, unordered channel per peer with no retransmits, so
 * one lost packet never holds up the ones behind it (rollback inputs are redundant).
 *
 * Strict networks get through via a Cloudflare TURN relay (see turn.ts). We wait
 * briefly for its credentials before joining; without them we join with STUN only.
 *
 * Peers are addressed by an id each browser picks for itself and announces
 * first thing, so every peer names every other one the same way.
 */

const APP_ID = 'snipefight.v1';
const FAST_CHANNEL_ID = 7;
/**
 * Seats per room. The lobby (net/lobby.ts) turns away a seventh player itself. Trystero isn't given
 * a maxUsers any more: at 4 it turned the 5th and 6th away, and with one set its admission holds a
 * slot for every half-made connection and defers the handshake (2026-12-02 stress tests: with
 * maxUsers 6 the host sat alone while the guests linked up with each other).
 */
export const MAX_ROOM = MAX_PLAYERS;

/** After a failed connection, how long to keep trying before telling the player nobody can be reached. */
const FAIL_GRACE_MS = 20_000;

export type OnlineStatus = 'searching' | 'full' | 'failed';

type Wire = NetMessage | { t: 'id'; id: string };

export function connectMesh(roomId: string, onStatus: (s: OnlineStatus) => void, relayUrls?: string[], forceRelay = false): Mesh {
  const selfId = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');
  const h = new Handlers();
  const byTransport = new Map<string, string>(); // trystero peer id -> our id
  const byId = new Map<string, { tid: string; fast: RTCDataChannel | null }>();
  let closed = false;
  let failTimer: ReturnType<typeof setTimeout> | null = null;
  let room: ReturnType<typeof joinRoom> | null = null;
  let send: ((msg: Wire, tid: string) => Promise<unknown>) | null = null;
  // Connection numbers for the anonymous stats (analytics.ts): the reason they exist is to learn
  // how many players connect directly, how many need the TURN relay, and how many can't connect.
  let joinedAt = 0;
  let hasTurn = false;
  let connectedOnce = false;

  const sendTo = (tid: string, msg: Wire) => { void send?.(msg, tid).catch(() => {}); };

  const start = (turnConfig: Awaited<ReturnType<typeof getTurnServers>>) => {
    joinedAt = performance.now();
    hasTurn = turnConfig.length > 0;
    room = joinRoom({
      appId: APP_ID,
      ...(relayUrls ? { relayConfig: { urls: relayUrls } } : {}),
      ...(turnConfig.length ? { turnConfig } : {}),
      // `?forcerelay` tests the TURN relay: only relayed candidates are used.
      ...(forceRelay ? { rtcConfig: { iceTransportPolicy: 'relay' as const } } : {}),
    }, roomId);
    const r = room;
    const action = r.makeAction<Wire>('m');
    send = (msg, tid) => action.send(msg, { target: tid });

    action.onMessage((data, ctx) => {
      const m = data as Wire;
      if (m.t === 'id') {
        if (typeof m.id !== 'string' || byTransport.has(ctx.peerId) || byId.has(m.id)) return;
        byTransport.set(ctx.peerId, m.id);
        const pc = r.getPeers()[ctx.peerId]?.connection;
        let fast: RTCDataChannel | null = null;
        if (pc) {
          try {
            // Both sides create the same pre-negotiated channel; no extra signaling needed.
            fast = pc.createDataChannel('fast', { negotiated: true, id: FAST_CHANNEL_ID, ordered: false, maxRetransmits: 0 });
            fast.binaryType = 'arraybuffer'; // inputs arrive as compact binary (wire.ts)
            fast.onmessage = (e) => { const msg = unpackFast(e.data); if (msg) h.deliver(m.id, msg); };
          } catch { fast = null; } // fall back to the reliable channel
        }
        byId.set(m.id, { tid: ctx.peerId, fast });
        if (pc) reportPath(pc, Math.round(performance.now() - joinedAt), !connectedOnce, hasTurn, byId.size);
        connectedOnce = true;
        h.join.forEach((c) => c(m.id));
        return;
      }
      const id = byTransport.get(ctx.peerId);
      if (id) h.deliver(id, m);
    });

    r.onPeerJoin(({ peerId }) => sendTo(peerId, { t: 'id', id: selfId }));

    r.onPeerLeave(({ peerId }) => {
      const id = byTransport.get(peerId);
      byTransport.delete(peerId);
      if (!id) return;
      byId.delete(id);
      if (!closed) h.leave.forEach((c) => c(id));
    });

    r.onError((e) => {
      if (e.code === 'room-full') onStatus('full');
      // One peer we can't reach isn't the end: with six in a room, others may still be connecting
      // (2026-12-02 stress test: the host quit on one early failure while four guests were linking up).
      // Give up only if we still reach nobody a while later.
      if (e.code === 'peer-connect-failed') track('peer_failed', { turn: e.turnConfigured, peers: byId.size, ms: Math.round(performance.now() - joinedAt) });
      if (e.code === 'peer-connect-failed' && !failTimer) {
        failTimer = setTimeout(() => { failTimer = null; if (!closed && byId.size === 0) onStatus('failed'); }, FAIL_GRACE_MS);
      }
    });

  };

  onStatus('searching');
  void getTurnServers().then((turn) => { if (!closed) start(turn); });
  return {
    selfId,
    peers: () => [...byId.keys()],
    sendReliable: (to, msg) => { const p = byId.get(to); if (p) sendTo(p.tid, msg); },
    sendFast: (to, msg) => {
      const p = byId.get(to);
      if (!p) return;
      if (p.fast?.readyState === 'open') { const d = packFast(msg); if (typeof d === 'string') p.fast.send(d); else p.fast.send(d); }
      else sendTo(p.tid, msg);
    },
    onMessage: (cb) => h.onMessage(cb),
    onPeerJoin: (cb) => { h.join.push(cb); },
    onPeerLeave: (cb) => { h.leave.push(cb); },
    close: () => { closed = true; if (failTimer) clearTimeout(failTimer); void room?.leave(); },
  };
}

/**
 * Which way a new link goes, read from WebRTC's own stats: 'direct' (host or STUN candidates) or
 * 'relay' (through TURN). Reported once per peer as `peer_connected`.
 */
function reportPath(pc: RTCPeerConnection, ms: number, first: boolean, turn: boolean, peers: number, tries = 0) {
  void pc.getStats().then((stats) => {
    let pair: RTCIceCandidatePairStats | undefined;
    stats.forEach((r) => {
      if (r.type === 'transport' && r.selectedCandidatePairId) pair = stats.get(r.selectedCandidatePairId) as RTCIceCandidatePairStats;
    });
    // Firefox has no transport stats: its chosen pair is the one marked selected (or nominated and succeeded).
    if (!pair) stats.forEach((r) => { if (r.type === 'candidate-pair' && ((r as { selected?: boolean }).selected || (r.nominated && r.state === 'succeeded'))) pair ??= r as RTCIceCandidatePairStats; });
    if (!pair && tries < 3) { setTimeout(() => reportPath(pc, ms, first, turn, peers, tries + 1), 1000); return; }
    const local = pair ? stats.get(pair.localCandidateId) as { candidateType?: string; protocol?: string; relayProtocol?: string } | undefined : undefined;
    const remote = pair ? stats.get(pair.remoteCandidateId) as { candidateType?: string } | undefined : undefined;
    const l = local?.candidateType ?? 'unknown', r = remote?.candidateType ?? 'unknown';
    track('peer_connected', {
      path: !pair ? 'unknown' : l === 'relay' || r === 'relay' ? 'relay' : 'direct',
      local: l, remote: r, protocol: local?.relayProtocol ?? local?.protocol ?? '', ms, first, turn, peers,
    });
  }, () => track('peer_connected', { path: 'unknown', ms, first, turn, peers }));
}
