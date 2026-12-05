import { describe, expect, it } from 'vitest';
import { BotBrain } from '../src/bot/brain';
import { config } from '../src/config';
import { cloneState, hashState } from '../src/net/snapshot';
import { packState, unpackState } from '../src/net/stateWire';
import { defaultArena, rayToWorld } from '../src/sim/arena';
import { clearSpot, phaseTarget } from '../src/sim/powerups';
import { createGame, resetRound, respawnPoint, step } from '../src/sim/sim';
import { coverFate, riftDist, riftLine, riftSide, riftSlices, TORNADO, tornadoAt, tornArena, warnTicks } from '../src/sim/tornado';
import { emptyCommand, type Command, type GameState, type MatchRules } from '../src/sim/types';

const sec = (s: number) => Math.round(s * 60);
const rules = (extra: Partial<MatchRules> = {}): MatchRules => ({ mode: 'blitz', hp: 1, minutes: 1.25, map: 'west', ...extra });
const west = (players = 2, extra: Partial<MatchRules> = {}, seed = 7) => createGame({ seed, players, rules: rules(extra) });
const idle = (n: number) => Array.from({ length: n }, () => emptyCommand());
/** Step until the warning starts (the tornado is set on the first tick played). */
function toWarning(g: GameState) {
  const cmds = idle(g.players.length);
  while (!g.tornado || g.tick < g.tornado.at) step(g, cmds);
}
/** Every spot a body can stand, flood-filled from `from` on a 0.25 m grid. */
function reach(arena: GameState['arena'], from: { x: number; z: number }, r = 0.4) {
  const st = 0.25, hx = arena.width / 2, hz = arena.depth / 2;
  const nx = Math.floor((2 * hx) / st), nz = Math.floor((2 * hz) / st);
  const seen = new Uint8Array(nx * nz);
  const si = Math.round((from.x + hx) / st), sj = Math.round((from.z + hz) / st);
  const q = [[si, sj]]; seen[si + sj * nx] = 1;
  while (q.length) {
    const [i, j] = q.pop()!;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= nz || seen[a + b * nx] || !clearSpot(arena, -hx + a * st, -hz + b * st, r)) continue;
      seen[a + b * nx] = 1; q.push([a, b]);
    }
  }
  return (p: { x: number; z: number }) => seen[Math.round((p.x + hx) / st) + Math.round((p.z + hz) / st) * nx] === 1;
}

describe('Old West tornado: the tear', () => {
  for (const players of [2, 6]) it(`splits the map corner to corner into two halves nobody can cross (${players} players)`, () => {
    const a = defaultArena(players, 'west');
    const torn = tornArena(a, riftSlices(a).length);
    const r = riftLine(a);
    // Before: one piece. After: the two duel starts can't reach each other, and each reaches its whole half.
    expect(reach(a, a.spawns[0])(a.spawns[1])).toBe(true);
    const from0 = reach(torn, { x: -16.8 * r.s, z: 0 });
    expect(from0({ x: 16.8 * r.s, z: 0 })).toBe(false);
    for (const p of torn.respawns) expect(from0(p), `${p.x},${p.z}`).toBe(riftSide(r, p.x, p.z) === riftSide(r, -16.8 * r.s, 0));
  });

  it('the two halves are the same turned 180 degrees: respawns, cover and a power-up pad each', () => {
    const a = defaultArena(2, 'west');
    const torn = tornArena(a, riftSlices(a).length);
    const r = riftLine(a);
    const side = (p: { x: number; z: number }) => riftSide(r, p.x, p.z);
    expect(side(a.spawns[0])).not.toBe(side(a.spawns[1]));
    const key = (p: { x: number; z: number }) => `${p.x},${p.z}`;
    const turned = (p: { x: number; z: number }) => `${-p.x || 0},${-p.z || 0}`;
    expect(new Set(torn.respawns.map(turned))).toEqual(new Set(torn.respawns.map(key)));
    expect(new Set(torn.boxes.map(turned))).toEqual(new Set(torn.boxes.map(key)));
    for (const s of [1, -1]) {
      expect(torn.respawns.filter((p) => side(p) === s).length).toBeGreaterThanOrEqual(5);
      expect(torn.boxes.filter((b) => side(b) === s).length).toBeGreaterThanOrEqual(6);
      expect(torn.powerPads!.filter((p) => side(p) === s).length).toBe(1);
    }
    // Pads and respawns stand well clear of the rim.
    for (const p of [...torn.respawns, ...torn.powerPads!]) expect(Math.abs(riftDist(r, p.x, p.z))).toBeGreaterThan(r.half + 1);
  });

  it('cover on the path goes with it; what stays is clear of the rim', () => {
    const a = defaultArena(2, 'west');
    const torn = tornArena(a, riftSlices(a).length);
    const gone = a.boxes.filter((b) => coverFate(a, b) >= 0).map((b) => b.kind).sort();
    expect(gone).toEqual(['barrels', 'barrels', 'crate', 'crate', 'stagecoach']);
    for (const b of torn.boxes) for (const h of torn.holes!) {
      const gap = Math.max(Math.abs(b.x - h.x) - (b.w + h.w) / 2, Math.abs(b.z - h.z) - (b.d + h.d) / 2);
      expect(gap, `${b.kind} ${b.x},${b.z}`).toBeGreaterThan(0.3);
    }
  });

  it('shots fly over the chasm', () => {
    const a = defaultArena(2, 'west');
    const torn = tornArena(a, riftSlices(a).length);
    // Straight across, from rim to rim and from start to start (the stagecoach that stood between is gone).
    expect(rayToWorld(torn, -16.8, 0, 1, 0, 33.6)).toBeCloseTo(33.6, 5);
    expect(rayToWorld(a, -16.8, 0, 1, 0, 33.6)).toBeLessThan(20);
  });
});

describe('Old West tornado: the event', () => {
  it('warns 40% into the clock, touches down 5 s later and tears across in about 5 s', () => {
    const g = west();
    toWarning(g);
    expect(Math.abs(g.blitz!.clock - (sec(75) - sec(75 * TORNADO.clockShare)))).toBeLessThanOrEqual(2); // 30 s of a 1:15 clock gone
    const cues: string[] = [];
    const cmds = idle(2);
    let opened = -1, done = -1;
    for (let i = 0; i < sec(14); i++) {
      step(g, cmds);
      for (const e of g.events) if (e.type === 'mover') cues.push(e.what);
      if (opened < 0 && g.arena.rift) opened = g.tick - g.tornado!.at;
      if (done < 0 && g.arena.rift?.stage === riftSlices(g.arena).length) done = g.tick - g.tornado!.at;
    }
    expect(cues).toEqual(['tornadoTouch', 'tornadoLift']); // (the warning cue was on the tick toWarning stopped on)
    expect(opened).toBeGreaterThan(warnTicks());
    expect(opened).toBeLessThan(warnTicks() + sec(1));
    expect(done - opened).toBeGreaterThan(sec(3));
    expect(done - opened).toBeLessThan(sec(5));
    expect(tornadoAt(g).phase).toBe('gone');
  });

  it('sweeps up anyone on its path, protected or not: a map death, -1 in Blitz', () => {
    const g = west();
    toWarning(g);
    const p = g.players[0];
    p.x = 0; p.z = 0; p.invulnTicks = 9999; p.shield = 1;
    const q = g.players[1];
    q.x = 14; q.z = -8; // well off the path
    const cmds = idle(2);
    const deaths: { player: number; cause?: string }[] = [];
    for (let i = 0; i < sec(12); i++) {
      step(g, cmds);
      for (const e of g.events) if (e.type === 'eliminated') deaths.push({ player: e.player, cause: e.cause });
    }
    expect(deaths).toEqual([{ player: 0, cause: 'tornado' }]);
    expect(g.score[0]).toBe(-1);
    expect(g.players[1].hp).toBe(1);
  });

  it('a walk, a roll or a Phase blink never takes you across', () => {
    const g = west();
    toWarning(g);
    const cmds = idle(2);
    for (let i = 0; i < sec(12); i++) step(g, cmds);
    const r = riftLine(g.arena);
    // Walk and roll straight at it from a meter off the rim, for 3 s.
    const p = g.players[0];
    p.x = -6 + r.nx * (r.half + 1); p.z = 0 + r.nz * (r.half + 1);
    p.x = r.nx * (r.half + 1); p.z = r.nz * (r.half + 1);
    p.invulnTicks = 0;
    for (let i = 0; i < sec(3); i++) {
      const c: Command = { ...emptyCommand(), moveX: -r.nx, moveZ: -r.nz, sprint: i < 60, roll: i % 50 < 2 };
      step(g, [c, emptyCommand()]);
      expect(riftSide(r, p.x, p.z), `tick ${i}`).toBe(1);
    }
    // A blink from the rim at the far side, 7 m away: lands short, on this side.
    const to = phaseTarget(g.arena, r.nx * (r.half + 0.5), r.nz * (r.half + 0.5), -r.nx, -r.nz, config.phaseDistance, config.playerRadius);
    expect(riftSide(r, to.x, to.z)).toBe(1);
  });

  it('respawns come back on the right half: a duel keeps its sides, a free-for-all evens them out', () => {
    const g = west(2);
    toWarning(g);
    const cmds = idle(2);
    for (let i = 0; i < sec(12); i++) step(g, cmds);
    const r = riftLine(g.arena);
    for (let k = 0; k < 20; k++) for (const id of [0, 1]) {
      const at = respawnPoint(g, id);
      expect(riftSide(r, at.x, at.z)).toBe(riftSide(r, g.arena.spawns[id].x, g.arena.spawns[id].z));
    }
    // Four in a free-for-all, three standing on one half: the fourth comes back on the other.
    const f = west(4);
    toWarning(f);
    for (let i = 0; i < sec(12); i++) step(f, idle(4));
    const rf = riftLine(f.arena);
    for (const id of [1, 2, 3]) { f.players[id].x = -14 * rf.s; f.players[id].z = 2 * rf.s; f.players[id].hp = 1; }
    const s0 = riftSide(rf, -14 * rf.s, 2 * rf.s);
    for (let k = 0; k < 10; k++) { const at = respawnPoint(f, 0); expect(riftSide(rf, at.x, at.z)).toBe(-s0); }
  });

  it('during the warning nobody respawns on the path', () => {
    const g = west(2);
    toWarning(g);
    const r = riftLine(g.arena);
    for (let k = 0; k < 40; k++) for (const id of [0, 1]) {
      const at = respawnPoint(g, id);
      expect(Math.abs(riftDist(r, at.x, at.z))).toBeGreaterThan(r.half + 1);
    }
  });

  it('every new game starts on whole ground, with a new tornado to come', () => {
    const g = west();
    toWarning(g);
    for (let i = 0; i < sec(12); i++) step(g, idle(2));
    expect(g.arena.rift).toBeTruthy();
    // A new round or game (resetRound: every new Blitz game and HP round goes through it).
    const box0 = g.arena.rift!.boxes.length;
    resetRound(g);
    expect(g.arena.rift).toBeUndefined();
    expect(g.tornado).toBeUndefined();
    expect(g.arena.boxes.length).toBe(box0);
    expect(g.arena.holes).toBeUndefined();
  });
});

describe('Old West tornado: online', () => {
  /** Bots through a whole game with the tornado; replayed through rollback (every few ticks from an older snapshot) and a full state transfer, hash for hash. */
  for (const [players, team] of [[2, undefined], [4, undefined], [6, undefined], [4, [0, 1, 0, 1]], [6, [0, 1, 2, 0, 1, 2]]] as [number, number[] | undefined][]) {
    it(`rollback and state transfer agree tick for tick (${players} bots${team ? `, ${Math.max(...team) + 1} teams` : ''})`, () => {
      const extra: Partial<MatchRules> = team ? { teams: Math.max(...team) + 1, team } : {};
      const g = west(players, extra, 11 + players);
      const bots = g.players.map((_, i) => new BotBrain(i % 2 ? 'hard' : 'normal'));
      const log: Command[][] = [];
      const hashes: number[] = [];
      const snaps = new Map<number, GameState>();
      let tornadoDeaths = 0, kills = 0, killsAfter = 0;
      for (let t = 0; t < sec(70) && g.phase !== 'matchEnd'; t++) {
        if (t % 9 === 0) snaps.set(t, cloneState(g));
        const cmds = g.players.map((_, i) => bots[i].think(g, i));
        log.push(cmds);
        step(g, cmds);
        hashes.push(hashState(g));
        for (const e of g.events) if (e.type === 'eliminated') {
          if (e.cause === 'tornado') tornadoDeaths++;
          else if (e.by !== e.player) { kills++; if (g.arena.rift) killsAfter++; }
        }
      }
      expect(g.tornado).toBeTruthy();
      expect(g.arena.rift?.stage).toBe(riftSlices(g.arena).length);
      // Replay from every snapshot through the next 9 ticks (a rollback), and once through a full state transfer.
      for (const [t, snap] of snaps) {
        const s = cloneState(snap);
        for (let k = t; k < Math.min(t + 9, log.length); k++) { step(s, log[k]); expect(hashState(s), `from ${t}, tick ${k}`).toBe(hashes[k]); }
      }
      const mid = [...snaps.keys()].find((t) => snaps.get(t)!.arena.rift && snaps.get(t)!.arena.rift!.stage < 40)!;
      expect(mid).toBeDefined();
      const sent = unpackState(packState(snaps.get(mid)!))!;
      for (let k = mid; k < log.length; k++) step(sent, log[k]);
      expect(hashState(sent)).toBe(hashes[log.length - 1]);
      // Bots get off the marked path, and keep fighting over the chasm.
      expect(tornadoDeaths).toBeLessThanOrEqual(Math.ceil(players / 3));
      expect(kills).toBeGreaterThan(0);
      expect(killsAfter).toBeGreaterThan(0);
    }, 60_000);
  }
});

describe('Old West tornado + rockets blowing up cover', () => {
  it('cover broken before or after the tear stays broken, the tear stays torn, and a new game brings both back', async () => {
    const { breakCover, coverInBlast, pristine, restoreCover } = await import('../src/sim/cover');
    const g = west();
    const base = g.arena;
    const all = riftSlices(base).length;
    const fixed = base.moverBase ?? base.boxes.length;
    // A box the tornado keeps and one it takes.
    const keep = base.boxes.findIndex((b, i) => i < fixed && coverFate(base, b) < 0 && !['tank', 'pillar', 'column', 'container', 'trailer'].includes(b.kind ?? ''));
    const taken = base.boxes.findIndex((b, i) => i < fixed && coverFate(base, b) >= 0);
    expect(keep).toBeGreaterThanOrEqual(0);
    expect(taken).toBeGreaterThanOrEqual(0);
    // Break `keep` before the tear, then tear all the way.
    breakCover(g, [keep]);
    g.arena = tornArena(g.arena, all);
    expect(g.arena.boxes).not.toContain(base.boxes[keep]);
    expect(pristine(g.arena)).toBe(base);
    // The torn-away box can't be blown up again; breaking more keeps the tear.
    const tb = base.boxes[taken];
    expect(coverInBlast(g, tb.x, tb.z, 0.5)).not.toContain(taken);
    const other = base.boxes.findIndex((b, i) => i < fixed && i !== keep && coverFate(base, b) < 0 && !['tank', 'pillar', 'column', 'container', 'trailer'].includes(b.kind ?? ''));
    breakCover(g, [other]);
    expect(g.arena.rift?.stage).toBe(all);
    expect(g.arena.holes?.some((h) => h.kind === 'chasm')).toBe(true);
    expect(g.arena.boxes).not.toContain(base.boxes[other]);
    expect(g.arena.boxes).not.toContain(tb);
    // Practice-style restore keeps the tear; a new game is whole.
    restoreCover(g);
    expect(g.arena.rift?.stage).toBe(all);
    expect(g.arena.boxes).toContain(base.boxes[keep]);
    expect(g.arena.boxes).not.toContain(tb);
    breakCover(g, [keep]);
    resetRound(g);
    expect(g.arena.boxes).toEqual(base.boxes);
    expect(g.arena.rift).toBeUndefined();
    expect(g.broken).toBeUndefined();
  });
});
