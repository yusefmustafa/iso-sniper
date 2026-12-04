import { describe, expect, it } from 'vitest';
import { defaultArena, moverAt, rayToWorld, resolveCircle, updateMovers } from '../src/sim/arena';
import { cellIndex, flowTo, navGrid } from '../src/bot/nav';
import { VENICE, VENICE_BRIDGES, VENICE_TAXI } from '../src/sim/maps';
import { DEV_ONLY_MAPS, MAP_IDS, type Arena } from '../src/sim/types';

const R = 0.4;
const wet = (a: Arena, x: number, z: number) => (a.holes ?? []).some((h) => Math.abs(x - h.x) < h.w / 2 - 1e-6 && Math.abs(z - h.z) < h.d / 2 - 1e-6);

// yusef 2026-12-04: a Venice map with the water streets (v2: at least two of them).
describe('Venice', () => {
  it('is a dev-build map for now', () => {
    expect(DEV_ONLY_MAPS).toContain('venice');
    expect(MAP_IDS).toContain('venice'); // tests run as a dev build
  });

  it('two water streets cross in the middle: no swimming, four bridges are the only ways over, shots fly across', () => {
    for (const players of [2, 6]) {
      const arena = defaultArena(players, 'venice');
      const s = arena.width / VENICE.width;
      expect(new Set((arena.holes ?? []).map((h) => h.kind))).toEqual(new Set(['canal', 'rio']));
      // Step into the water and you end up on dry ground (the crossing's middle is too far from any bank to reach).
      for (const [x, z] of [[-16, 0.5], [-5, -1], [5, 2], [16, -2], [0.5, -4], [-1, 4.5], [0, 11], [0, -11]]) {
        const p = { x: x * s, z: z * s };
        resolveCircle(arena, p, R);
        expect(wet(arena, p.x, p.z), `${x},${z} -> ${p.x},${p.z}`).toBe(false);
      }
      // On a bridge you stay put.
      for (const b of VENICE_BRIDGES) {
        const q = { x: b.x * s, z: b.z * s };
        expect(wet(arena, q.x, q.z)).toBe(false);
        resolveCircle(arena, q, R);
        expect(q.x).toBeCloseTo(b.x * s, 5);
        expect(q.z).toBeCloseTo(b.z * s, 5);
      }
      // A shot over the Grand Canal where nothing stands in the way flies across.
      expect(rayToWorld({ ...arena, boxes: arena.boxes.slice(0, arena.moverBase) }, -11 * s, -5 * s, 0, 1, 10 * s)).toBeGreaterThan(9.9 * s);
      // Bots get from every campo to every other.
      const g = navGrid(arena);
      const flow = flowTo(g, null, -10 * s, 8 * s);
      for (const [x, z] of [[10, 8], [10, -8], [-10, -8]]) expect(Number.isFinite(flow[cellIndex(g, x * s, z * s)]), `${x},${z}`).toBe(true);
    }
  });

  it('the water taxi stays on the Grand Canal between its bridges, waits at each landing, and its cabin blocks shots across', () => {
    const arena = defaultArena(2, 'venice');
    const m = arena.movers!.find((v) => v.kind === 'taxi')!;
    expect(m.harmless).toBe(true);
    const b0 = VENICE.bridgeX - VENICE.bridgeHalf;
    let waited = 0, minX = Infinity, maxX = -Infinity;
    for (let t = 0; t < m.period; t++) {
      const at = moverAt(m, t);
      // The whole boat (drawn 1.5x the cabin) stays clear of the bridges and inside the canal.
      expect(Math.abs(at.x) + (m.len * 1.5) / 2).toBeLessThan(b0);
      expect(Math.abs(at.z) + m.wid / 2).toBeLessThan(VENICE.canal);
      if (moverAt(m, t + 1).x === at.x) waited++;
      minX = Math.min(minX, at.x); maxX = Math.max(maxX, at.x);
    }
    expect(minX).toBeCloseTo(-VENICE_TAXI.dock); expect(maxX).toBeCloseTo(VENICE_TAXI.dock);
    expect(waited / m.period).toBeGreaterThan(0.3);
    updateMovers(arena, 0);
    expect(rayToWorld(arena, -VENICE_TAXI.dock, -4, 0, 1, 8)).toBeLessThan(4.5);
    updateMovers(arena, VENICE_TAXI.wait + VENICE_TAXI.cruise + 10);
    expect(rayToWorld(arena, -VENICE_TAXI.dock, -4, 0, 1, 8)).toBeGreaterThan(7.9);
    expect(m.sounds?.filter((c) => c.what === 'boatHorn')).toHaveLength(2);
  });
});
