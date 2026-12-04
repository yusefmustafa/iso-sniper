import { describe, expect, it } from 'vitest';
import { defaultArena, moverAt, rayToWorld, resolveCircle, updateMovers } from '../src/sim/arena';
import { cellIndex, flowTo, navGrid } from '../src/bot/nav';
import { VENICE, VENICE_TAXI } from '../src/sim/maps';
import { DEV_ONLY_MAPS, MAP_IDS } from '../src/sim/types';

const R = 0.4;

// yusef 2026-12-04: a Venice map with the water streets.
describe('Venice', () => {
  it('is a dev-build map for now', () => {
    expect(DEV_ONLY_MAPS).toContain('venice');
    expect(MAP_IDS).toContain('venice'); // tests run as a dev build
  });

  it('no swimming the Grand Canal: the two bridges are the only way over, shots fly across, bots path over', () => {
    for (const players of [2, 6]) {
      const arena = defaultArena(players, 'venice');
      const s = arena.width / VENICE.width;
      // Step into the water and you end up back on a bank (or the bridge, if that's nearer).
      const dry = (x: number, z: number) => Math.abs(z) >= VENICE.canal * s - 1e-6 || Math.abs(Math.abs(x) - VENICE.bridgeX * s) <= VENICE.bridgeHalf * s + 1e-6;
      for (const x of [-16, -5, 0, 5, 16]) for (const z of [-2.5, 0.5, 2.5]) {
        const p = { x: x * s, z: z * s };
        resolveCircle(arena, p, R);
        expect(dry(p.x, p.z), `${x},${z} -> ${p.x},${p.z}`).toBe(true);
      }
      // On a bridge you stay put.
      for (const bx of [-VENICE.bridgeX, VENICE.bridgeX]) {
        const q = { x: bx * s, z: 0 };
        resolveCircle(arena, q, R);
        expect(q.x).toBeCloseTo(bx * s, 5);
        expect(q.z).toBeCloseTo(0, 5);
      }
      // A shot across the canal where nothing stands in the way flies over the water.
      expect(rayToWorld({ ...arena, boxes: arena.boxes.slice(0, arena.moverBase) }, -14 * s, -5 * s, 0, 1, 10 * s)).toBeGreaterThan(9.9 * s);
      // Bots reach the other bank.
      const g = navGrid(arena);
      const flow = flowTo(g, null, arena.spawns[0].x, arena.spawns[0].z);
      expect(Number.isFinite(flow[cellIndex(g, arena.spawns[1].x, arena.spawns[1].z)])).toBe(true);
    }
  });

  it('the water taxi stays on the water between the bridges, waits at each landing, and its cabin blocks shots across', () => {
    const arena = defaultArena(2, 'venice');
    const m = arena.movers!.find((v) => v.kind === 'taxi')!;
    expect(m.harmless).toBe(true);
    const b0 = VENICE.bridgeX - VENICE.bridgeHalf;
    let waited = 0, minX = Infinity, maxX = -Infinity;
    for (let t = 0; t < m.period; t++) {
      const at = moverAt(m, t);
      // The whole boat (drawn 1.62x the cabin) stays clear of the bridges and inside the canal.
      expect(Math.abs(at.x) + (m.len * 1.62) / 2).toBeLessThan(b0);
      expect(Math.abs(at.z) + m.wid / 2).toBeLessThan(VENICE.canal);
      if (moverAt(m, t + 1).x === at.x) waited++;
      minX = Math.min(minX, at.x); maxX = Math.max(maxX, at.x);
    }
    expect(minX).toBeCloseTo(-VENICE_TAXI.dock); expect(maxX).toBeCloseTo(VENICE_TAXI.dock);
    expect(waited / m.period).toBeGreaterThan(0.3);
    // Docked at -6: a shot straight across through it stops at the cabin; at the other landing it's clear.
    updateMovers(arena, 0);
    expect(rayToWorld(arena, -VENICE_TAXI.dock, -4, 0, 1, 8)).toBeLessThan(4.5);
    updateMovers(arena, VENICE_TAXI.wait + VENICE_TAXI.cruise + 10);
    expect(rayToWorld(arena, -VENICE_TAXI.dock, -4, 0, 1, 8)).toBeGreaterThan(7.9);
    // It sounds its horn as it leaves each landing.
    expect(m.sounds?.filter((c) => c.what === 'boatHorn')).toHaveLength(2);
  });
});
