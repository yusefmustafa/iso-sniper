import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { loopbackMesh } from '../src/net/mesh';
import { RollbackSession, type RollbackOptions } from '../src/net/rollback';
import { hashState } from '../src/net/snapshot';
import { packState, unpackState } from '../src/net/stateWire';
import { createGame, step } from '../src/sim/sim';
import { emptyCommand, type Command, type GameState, type MatchRules } from '../src/sim/types';

/** Deterministic pseudo-random input for player `p` on frame `f`. */
function scripted(p: number, f: number, s: GameState): Command {
  const c = emptyCommand();
  const phase = Math.floor(f / 23) + p * 7;
  const me = s.players[p], other = s.players[(p + 1) % s.players.length];
  c.moveX = [1, 0, -1, 0.5, 0][phase % 5];
  c.moveZ = [0, 1, 0.3, -1, 0][(phase * 3) % 5];
  c.aimActive = true;
  c.aim = Math.atan2(other.z - me.z, other.x - me.x) + ((f % 17) - 8) * 0.01;
  c.ads = phase % 3 !== 0;
  c.fire = f % 41 < 3;
  c.roll = f % 97 < 2;
  c.sprint = phase % 4 === 1;
  c.start = f % 300 < 2;
  return c;
}
const lcg = (seed: number) => { let r = seed; return () => ((r = (r * 16807) % 2147483647) / 2147483647); };
const BLITZ: MatchRules = { mode: 'blitz', hp: 3, minutes: 2 };

/**
 * `players` peers in a match plus `spare` idle peers on the same mesh (for rejoins). Peer 0 hosts.
 * Like main.ts, every session hears about a peer leaving and calls peerGone.
 */
function setup(players: number, spare: number, opts: RollbackOptions = {}, bots: boolean[] = []) {
  const net = loopbackMesh(players + spare, { latencyMs: 40, jitterMs: 10, loss: 0.02, random: lcg(3) });
  const clock = () => net.now;
  const owners = net.ids.slice(0, players).map((id, i) => (bots[i] ? net.ids[0] : id));
  const game = () => createGame({ seed: 11, players, rules: BLITZ });
  const sessions: (RollbackSession | null)[] = net.meshes.map((m, i) => (i < players && !bots[i]
    ? new RollbackSession(game(), { self: m.selfId, host: net.ids[0], owners, local: i, bots }, m, config, { clock, ...opts })
    : null));
  net.meshes.forEach((m, i) => m.onPeerLeave((id) => sessions[i]?.peerGone(id)));
  const bot = (slot: number, s: GameState) => scripted(slot, s.tick, s);
  const run = (frames: number, skip: Set<number> = new Set()) => {
    for (let i = 0; i < frames; i++) {
      sessions.forEach((s, k) => { if (s && !skip.has(k)) s.tick(scripted(s.local, s.frame, s.state), (slot) => bot(slot, s.state)); });
      net.advance(1000 / 60);
    }
  };
  return { net, sessions, run, owners, bots, clock };
}

/** Hash frames every listed session computed, and how many of them agree. */
function agreement(list: RollbackSession[]) {
  const [a, ...rest] = list;
  let common = 0, differ = 0;
  for (const [f, h] of a.hashes.local) {
    if (!rest.every((b) => b.hashes.local.has(f))) continue;
    if (rest.every((b) => b.hashes.local.get(f) === h)) common++; else differ++;
  }
  return { common, differ };
}

describe('state transfer', () => {
  it('a packed state comes back exactly and keeps simulating identically', () => {
    const g = createGame({ seed: 5, players: 4, rules: BLITZ });
    for (let f = 0; f < 900; f++) step(g, g.players.map((_, p) => scripted(p, f, g)), config);
    g.players[0].vx = -0; // plain JSON would turn this into 0 and change the hash
    const copy = unpackState(packState(g))!;
    expect(hashState(copy)).toBe(hashState(g));
    expect(Object.is(copy.players[0].vx, -0)).toBe(true);
    for (let f = 900; f < 1800; f++) {
      step(g, g.players.map((_, p) => scripted(p, f, g)), config);
      step(copy, copy.players.map((_, p) => scripted(p, f, copy)), config);
    }
    expect(hashState(copy)).toBe(hashState(g));
    expect(packState(g).length).toBeLessThan(200_000);
    expect(unpackState('{"tick":1}')).toBeNull();
    expect(unpackState('nope')).toBeNull();
  });
});

describe('desync repair', () => {
  it('a guest whose sim drifted gets the host state and agrees again', () => {
    const { sessions, run } = setup(3, 0);
    run(600);
    // Something broke on peer 2 (a determinism bug): its present and every saved past differ.
    const b = sessions[2]!;
    const bump = (s: GameState) => { s.players[1].x += 0.37; };
    bump(b.state);
    for (const st of (b as unknown as { snapshots: Map<number, GameState> }).snapshots.values()) bump(st);
    run(240);
    expect(sessions[0]!.stats.resyncs).toBeGreaterThanOrEqual(1);
    expect(b.stats.resyncs).toBeGreaterThanOrEqual(1);
    run(600);
    const list = sessions as RollbackSession[];
    for (const s of list) expect(s.stats.desyncFrame).toBeNull();
    const late = list.map((s) => new Map([...s.hashes.local].filter(([f]) => f > 1200)));
    const frames = [...late[0].keys()].filter((f) => late.every((m) => m.has(f)));
    expect(frames.length).toBeGreaterThanOrEqual(3);
    for (const f of frames) expect(new Set(late.map((m) => m.get(f))).size).toBe(1);
  });
});

describe('host handoff', () => {
  it('the host leaving hands the match to the next player; the rest play on in sync', () => {
    const bots = [false, false, false, true];
    const { net, sessions, run } = setup(4, 0, { dropLaggers: true }, bots);
    run(600);
    net.kill(0, 200); // the host closes the tab
    run(900, new Set([0]));
    const alive = [sessions[1]!, sessions[2]!];
    for (const s of alive) {
      expect(s.host).toBe(net.ids[1]);
      expect(s.drops.map(([slot]) => slot)).toEqual([0]); // the old host's player became a bot
      expect(s.isBot(0)).toBe(true);
      expect(s.isBot(3)).toBe(true);
      expect(s.frame).toBeGreaterThan(1300);
      expect(s.stats.desyncFrame).toBeNull();
    }
    expect(alive[0].ownedSlots().sort()).toEqual([0, 1, 3]); // the new host plays both bots
    for (let i = 0; i < 90; i++) { alive.forEach((s) => s.tick(emptyCommand(), () => emptyCommand())); net.advance(1000 / 60); }
    const { common, differ } = agreement(alive);
    expect(differ).toBe(0);
    expect(common).toBeGreaterThan(5);
  });

  it('a duel survives the host leaving: the guest hosts and a bot plays the empty seat', () => {
    const { net, sessions, run } = setup(2, 0);
    run(400);
    net.kill(0, 100);
    run(600, new Set([0]));
    const b = sessions[1]!;
    expect(b.isHost).toBe(true);
    expect(b.isBot(0)).toBe(true);
    expect(b.frame).toBeGreaterThan(900);
    expect(b.stats.stalled).toBe(false);
  });
});

describe('rejoin', () => {
  it('a player who left comes back into their seat and plays on in sync', () => {
    const { net, sessions, run, owners, bots, clock } = setup(3, 1);
    run(600);
    net.kill(2, 100); // slot 2's tab reloads
    run(300, new Set([2]));
    const host = sessions[0]!;
    expect(host.isBot(2)).toBe(true);
    // The reloaded tab (a new peer) says hello; the host offers it seat 2.
    const back = net.ids[3];
    const offer = host.admit(back, 2)!;
    expect(offer).not.toBeNull();
    expect(host.admit(back, 1)).toBeNull(); // a seat a player holds isn't free
    run(3, new Set([2, 3])); // the offer is on its way
    const r = new RollbackSession(unpackState(offer.state)!, { self: back, host: host.self, owners, local: 2, bots }, net.meshes[3], config, { clock, resume: { takeovers: offer.takeovers } });
    sessions[3] = r;
    run(600, new Set([2]));
    const alive = [sessions[0]!, sessions[1]!, r];
    for (const s of alive) {
      expect(s.isBot(2)).toBe(false);
      expect(s.ownerAt(2, s.frame)).toBe(back);
      expect(s.stats.desyncFrame).toBeNull();
    }
    expect(r.stats.droppedSelf).toBe(false);
    expect(Math.abs(r.frame - host.frame)).toBeLessThan(15); // caught up
    for (let i = 0; i < 90; i++) { alive.forEach((s) => s.tick(emptyCommand(), () => emptyCommand())); net.advance(1000 / 60); }
    const { common, differ } = agreement(alive);
    expect(differ).toBe(0);
    expect(common).toBeGreaterThan(5);
  });
});

describe('pauses and silence', () => {
  it('a player whose page stops for 3 s in a 3+ match is waited for, not dropped', () => {
    const { sessions, run } = setup(3, 0, { dropLaggers: true, dropAfterSilence: 5 });
    run(700); // past the start grace
    run(180, new Set([2])); // slot 2's page is frozen (a phone locking, a long block)
    run(400);
    const [host, , frozen] = sessions as RollbackSession[];
    expect(host.drops).toEqual([]);
    expect(frozen.stats.droppedSelf).toBe(false);
    expect(frozen.lastFreeze?.ms).toBeGreaterThan(2900);
    expect(frozen.stats.desyncFrame).toBeNull();
    expect(Math.abs(frozen.frame - host.frame)).toBeLessThan(15);
  });

  it('one silent past the limit is dropped and finds out; one who said it went to the background gets longer', () => {
    const { net, sessions, run } = setup(4, 0, { dropLaggers: true, dropAfterSilence: 5, dropAfterAway: 10 });
    run(700);
    net.meshes[3].sendReliable(net.ids[0], { t: 'away', on: true });
    run(420, new Set([2, 3])); // both stop for 7 s
    const host = sessions[0]!;
    expect(host.isAway(net.ids[3])).toBe(true);
    expect(host.droppedSlots()).toEqual([2]);
    run(60);
    expect(sessions[2]!.stats.droppedSelf).toBe(true); // it hears the seat list and can rejoin
    expect(sessions[3]!.stats.droppedSelf).toBe(false);
  });

  it('nobody is dropped while drops are held (the results are up)', () => {
    const { sessions, run } = setup(3, 0, { dropLaggers: true, dropAfterSilence: 5 });
    run(700);
    sessions[0]!.holdDrops = true;
    run(600, new Set([2]));
    expect(sessions[0]!.drops).toEqual([]);
  });

  it('a duel host can drop a silent guest; the guest hears it when it wakes', () => {
    const { sessions, run } = setup(2, 0);
    run(400);
    run(30, new Set([1]));
    sessions[0]!.dropSilent(sessions[1]!.self);
    expect(sessions[0]!.isBot(1)).toBe(true);
    run(60);
    expect(sessions[1]!.stats.droppedSelf).toBe(true);
  });
});
