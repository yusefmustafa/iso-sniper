import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { createGame, secToTicks, step } from '../src/sim/sim';
import { defaultArena } from '../src/sim/arena';
import { clearSpot, padInterval, padSpots, touchesPickup } from '../src/sim/powerups';
import { cloneState, hashState } from '../src/net/snapshot';
import { emptyCommand, MAP_IDS, type GameState } from '../src/sim/types';

const T = (s: number) => secToTicks(s);
const idle = (g: GameState) => g.players.map(() => emptyCommand());

/** A Blitz game on `map`, past the 3-2-1, everyone parked far from the pads. */
function game(map: string, seed = 5): GameState {
  const g = createGame({ seed, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 3, map } });
  while (g.phase !== 'playing') step(g, idle(g));
  return g;
}

describe('power-up pads (2026-12-05)', () => {
  it('every live map but the Haunted Manor has two pads, clear of cover at 2 and 6 players', () => {
    for (const id of MAP_IDS) {
      for (const n of [2, 6]) {
        const a = defaultArena(n, id);
        const pads = padSpots(a, config);
        if (id === 'mansion') { expect(pads).toBeUndefined(); continue; }
        expect(pads, id).toBeDefined();
        expect(pads!.length, id).toBe(2);
        for (const p of pads!) expect(clearSpot(a, p.x, p.z, 1), `${id} ${n}p (${p.x}, ${p.z})`).toBe(true);
      }
    }
  });

  it('the next pad is picked as its wait starts (padWait = the whole wait), and the power-up appears there at zero', () => {
    const g = game('range');
    const pads = padSpots(g.arena, config)!;
    g.pickups = []; g.padNext = -1;
    g.pickupClock = T(config.pickupInterval);
    step(g, idle(g));
    expect(g.padNext).toBeGreaterThanOrEqual(0);
    expect(g.padWait).toBe(T(config.pickupInterval));
    const pad = pads[g.padNext];
    for (let i = 0; i < T(config.pickupInterval) - 2; i++) { step(g, idle(g)); expect(g.pickups.length).toBe(0); }
    step(g, idle(g));
    expect(g.pickups.length).toBe(1);
    expect(g.padNext).toBe(-1);
    expect([g.pickups[0].x, g.pickups[0].z]).toEqual([pad.x, pad.z]);
  });

  it('taking a power-up starts the next wait at once (the meter fills from the pickup), shorter in bigger lobbies', () => {
    expect(padInterval(2, config)).toBe(config.pickupInterval);
    expect(padInterval(4, config)).toBeLessThan(config.pickupInterval);
    expect(padInterval(6, config)).toBeLessThan(padInterval(4, config));
    const g = game('range');
    g.pickups = []; g.padNext = -1; g.pickupClock = 1;
    step(g, idle(g));
    expect(g.pickups.length).toBe(1);
    const k = g.pickups[0];
    for (let i = 0; i < 30; i++) { step(g, idle(g)); expect(g.padNext).toBe(-1); } // waits while it sits there
    g.players[0].x = k.x; g.players[0].z = k.z; // someone takes it
    step(g, idle(g));
    expect(g.pickups.length).toBe(0);
    step(g, idle(g)); // the very next tick
    expect(g.padNext).toBeGreaterThanOrEqual(0); // the next pad's meter starts right away
    expect(g.padWait).toBe(T(padInterval(2, config)));
  });

  it('the two pads are far apart (yusef: one player could grab both): at least 13 m', () => {
    for (const id of MAP_IDS) {
      const pads = padSpots(defaultArena(2, id), config);
      if (!pads || id === 'venice' || id === 'heist' || id === 'highway') continue;
      expect(Math.hypot(pads[0].x - pads[1].x, pads[0].z - pads[1].z), id).toBeGreaterThanOrEqual(13);
    }
  });

  it('no cover hides a pad from the camera (35 degree tilt, from +x +z)', () => {
    const T35 = Math.tan((35 * Math.PI) / 180), D = Math.SQRT1_2;
    const hidden = (a: ReturnType<typeof defaultArena>, x: number, z: number) => {
      for (let s = 0.1; s < 6; s += 0.1) {
        const px = x + D * s, pz = z + D * s, y = s * T35;
        if (a.boxes.some((b) => (b.h ?? 2) > y && Math.abs(px - b.x) <= b.w / 2 && Math.abs(pz - b.z) <= b.d / 2)) return true;
      }
      return false;
    };
    for (const id of MAP_IDS) {
      if (id === 'venice' || id === 'heist' || id === 'highway') continue;
      const a = defaultArena(2, id);
      for (const p of padSpots(a, config) ?? []) expect(hidden(a, p.x, p.z), `${id} (${p.x}, ${p.z})`).toBe(false);
    }
  });

  it('one power-up out at a time, and the pads take turns', () => {
    const g = game('range');
    g.pickups = [];
    g.pickupClock = 1;
    const seen: number[] = [];
    const pads = padSpots(g.arena, config)!;
    for (let n = 0; n < 4; n++) {
      let t = 0;
      while (g.pickups.length === 0 && t < T(30)) { step(g, idle(g)); t++; }
      expect(g.pickups.length).toBe(1);
      const k = g.pickups[0];
      seen.push(pads.findIndex((p) => p.x === k.x && p.z === k.z));
      for (let i = 0; i < T(config.pickupInterval + 5); i++) step(g, idle(g));
      expect(g.pickups.length).toBe(1); // the other pad waits while this one is out
      g.players[0].x = k.x; g.players[0].z = k.z;
      step(g, idle(g));
      g.players[0].x = -15; g.players[0].z = 0;
      expect(g.pickups.length).toBe(0);
    }
    expect(seen).toEqual([seen[0], 1 - seen[0], seen[0], 1 - seen[0]]);
  });

  it('a power-up on a pad never pops; with both pads full the clock waits (F2 Both pads)', () => {
    const was = config.padMax;
    config.padMax = 2;
    try { bothPads(); } finally { config.padMax = was; }
  });
});

function bothPads() {
  {
    const g = game('highrise');
    g.pickups = [];
    g.pickupClock = 1;
    for (let i = 0; i < T(config.pickupInterval) + 2; i++) step(g, idle(g));
    expect(g.pickups.length).toBe(2);
    const pads = padSpots(g.arena, config)!;
    expect(new Set(g.pickups.map((k) => `${k.x},${k.z}`))).toEqual(new Set(pads.map((p) => `${p.x},${p.z}`)));
    for (let i = 0; i < T(config.pickupLifetime + 20); i++) step(g, idle(g));
    expect(g.pickups.length).toBe(2);
    expect(g.pickupClock).toBe(T(config.pickupInterval));
    expect(g.padNext).toBe(-1);
    // Take one: the next comes to that pad a full interval later.
    const k = g.pickups[0];
    g.players[0].x = k.x; g.players[0].z = k.z;
    step(g, idle(g));
    expect(g.pickups.length).toBe(1);
    g.players[0].x = -15; g.players[0].z = 0;
    let t = 0;
    while (g.pickups.length < 2 && t < T(30)) { step(g, idle(g)); t++; }
    expect(Math.abs(t - T(config.pickupInterval))).toBeLessThanOrEqual(2);
    expect([g.pickups[1].x, g.pickups[1].z]).toEqual([k.x, k.z]);
  }
}

describe('power-up pads, more', () => {
  it('Venice: the pads are the two ends of the ferry deck, and the power-up rides it', () => {
    const g = game('venice');
    g.pickups = [];
    g.pickupClock = 1;
    for (let i = 0; i < 3; i++) step(g, idle(g));
    expect(g.pickups.length).toBe(1);
    const raft0 = { ...g.arena.rafts![0] };
    for (let i = 0; i < T(4); i++) step(g, idle(g));
    const raft1 = g.arena.rafts![0];
    expect(Math.hypot(raft1.x - raft0.x, raft1.z - raft0.z)).toBeGreaterThan(0.5); // the ferry moved...
    expect(Math.abs(Math.abs(g.pickups[0].x - raft1.x) - (raft1.w / 2 - 1))).toBeLessThan(0.06);
    expect(Math.abs(g.pickups[0].z - raft1.z)).toBeLessThan(0.06); // ...and the power-up is still on its deck end
  });

  it('the Haunted Manor keeps zombie drops only', () => {
    const g = game('mansion');
    g.pickupClock = 1;
    for (let i = 0; i < T(3); i++) step(g, idle(g));
    expect(g.padNext).toBe(-1);
  });

  it('pads are in the rollback hash and a snapshot copy runs the same', () => {
    const g = game('lab', 9);
    g.pickups = []; g.pickupClock = T(config.padWarnTime) + 2;
    for (let i = 0; i < 4; i++) step(g, idle(g));
    expect(g.padNext).toBeGreaterThanOrEqual(0);
    const c = cloneState(g);
    expect(hashState(c)).toBe(hashState(g));
    c.padNext = 1 - c.padNext;
    expect(hashState(c)).not.toBe(hashState(g));
    const d = cloneState(g);
    for (let i = 0; i < T(5); i++) { step(g, idle(g)); step(d, idle(d)); }
    expect(hashState(d)).toBe(hashState(g));
  });

  it('F2 Power-up pads Off goes back to random spots', () => {
    const was = config.powerPads;
    config.powerPads = 0;
    try { expect(padSpots(defaultArena(2, 'range'), config)).toBeUndefined(); } finally { config.powerPads = was; }
  });
});

describe('power-up reach (yusef 2026-12-07: looks touched on screen = taken)', () => {
  const S = Math.SQRT1_2;
  it('reaches further along the camera line than across it, and covers the badge', () => {
    const at = (across: number, along: number) => touchesPickup((across + along) * S, (along - across) * S, config);
    expect(at(1.1, 0)).toBe(true); // across the screen: badge radius + body
    expect(at(1.25, 0)).toBe(false);
    expect(at(0, 1.5)).toBe(true); // up/down the screen, toward or away from the camera
    expect(at(0, -1.5)).toBe(true);
    expect(at(0, 1.7)).toBe(false);
    expect(at(0.9, 0.9)).toBe(true);
    expect(touchesPickup(0.96, 0, { ...config, pickupScreen: 0 })).toBe(false); // the old round 0.95 m
    expect(touchesPickup(0.9, 0, { ...config, pickupScreen: 0 })).toBe(true);
  });
});
