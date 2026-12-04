import { describe, expect, it } from 'vitest';
import { BIG_SCALE, MAP_ORDER, defaultArena, rayToWorld } from '../src/sim/arena';
import { createGame, respawnPoint } from '../src/sim/sim';
import type { Arena } from '../src/sim/types';

const sees = (a: Arena, p: { x: number; z: number }, q: { x: number; z: number }) => {
  const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
  return rayToWorld(a, p.x, p.z, dx / d, dz / d, d) >= d - 0.45;
};

describe('start corners', () => {
  // Too open for four hidden corners: the best set has one or two pairs in sight.
  const OPEN = ['ring', 'train', 'temple', 'pool'];
  for (const m of MAP_ORDER) {
    it(`${m.id}: the four-player corners ${OPEN.includes(m.id) ? 'mostly ' : ''}can't see each other at the start`, () => {
      const full = defaultArena(4, m.id);
      // The Garden Maze's first maze is already up at the start, so its hedges count.
      const a = { ...full, boxes: full.boxes.filter((b, i) => i < (full.moverBase ?? full.boxes.length) || (b.kind === 'hedge' && Math.abs(b.z) < full.depth)) };
      let seen = 0;
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) if (sees(a, m.corners[i], m.corners[j])) seen++;
      expect(seen).toBeLessThanOrEqual(OPEN.includes(m.id) ? 2 : 0);
    });
  }
});

describe('Blitz respawns', () => {
  it('come back out of the living players\' sight when a point is hidden', () => {
    const g = createGame({ seed: 5, players: 2, rules: { mode: 'blitz', hp: 1, minutes: 1, map: 'range' } });
    // A wall at x = 0; the other player stands left of it. The open point is farther, the hidden one isn't.
    g.arena = { ...g.arena, boxes: [{ x: 0, z: 0, w: 1, d: 20, h: 1.6 }], movers: undefined, moverBase: undefined,
      respawns: [{ x: -18, z: 11 }, { x: 10, z: 0 }] };
    Object.assign(g.players[1], { x: -6, z: 0, hp: 1 });
    for (let i = 0; i < 20; i++) expect(respawnPoint(g, 0)).toEqual({ x: 10, z: 0 });
  });

  it('fall back to the farthest points on an open floor', () => {
    const g = createGame({ seed: 5, players: 2, rules: { mode: 'blitz', hp: 1, minutes: 1, map: 'range' } });
    g.arena = { ...g.arena, boxes: [], movers: undefined, moverBase: undefined,
      respawns: [{ x: -15, z: 0 }, { x: 15, z: 0 }, { x: 14, z: 5 }, { x: 14, z: -5 }, { x: -14, z: 5 }] };
    Object.assign(g.players[1], { x: -15, z: 0, hp: 1 });
    for (let i = 0; i < 20; i++) expect(respawnPoint(g, 0).x).toBeGreaterThan(0);
  });
});

describe('map size by player count', () => {
  it('keeps every map at its own size up to four players and grows it with five or six', () => {
    for (const m of MAP_ORDER) {
      for (const n of [2, 3, 4]) expect(defaultArena(n, m.id).width).toBe(m.width);
      const s = m.big ?? BIG_SCALE;
      const big = defaultArena(6, m.id);
      expect(big.width).toBeCloseTo(m.width * s, 1);
      expect(big.depth).toBeCloseTo(m.depth * s, 1);
      expect(big.boxes.length).toBe(defaultArena(4, m.id).boxes.length);
    }
    expect(defaultArena(6, 'ring').width).toBeCloseTo(36 * 1.35, 1);
    expect(defaultArena(6, 'slums').width).toBeCloseTo(42 * 1.15, 1);
  });
});
