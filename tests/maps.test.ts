import { describe, expect, it } from 'vitest';
import { blocksShots, defaultArena, LOW_COVER, MAP_ORDER, rayToWorld, TALL_COVER, moverAt, pickMap, resolveCircle, updateMovers } from '../src/sim/arena';
import { createGame, step } from '../src/sim/sim';
import { createSandbox } from '../src/sim/sandbox';
import { clearSpot } from '../src/sim/powerups';
import { hashState, cloneState } from '../src/net/snapshot';
import { emptyCommand, MAP_IDS, cleanRules, type Arena } from '../src/sim/types';

const R = 0.4;

/** Every spot a player can stand reachable from `from`, on a 0.25 m grid (movers left out). */
function reach(arena: Arena, from: { x: number; z: number }) {
  const step = 0.25, hx = arena.width / 2, hz = arena.depth / 2;
  const nx = Math.floor((2 * hx) / step), nz = Math.floor((2 * hz) / step);
  const ok = (i: number, j: number) => clearSpot(arena, -hx + i * step, -hz + j * step, R);
  const seen = new Uint8Array(nx * nz);
  const si = Math.round((from.x + hx) / step), sj = Math.round((from.z + hz) / step);
  const q = [[si, sj]]; seen[si + sj * nx] = 1;
  while (q.length) {
    const [i, j] = q.pop()!;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= nz || seen[a + b * nx] || !ok(a, b)) continue;
      seen[a + b * nx] = 1; q.push([a, b]);
    }
  }
  return (p: { x: number; z: number }) => seen[Math.round((p.x + hx) / step) + Math.round((p.z + hz) / step) * nx] === 1;
}

const staticArena = (id: string) => { const a = defaultArena(4, id); a.boxes = a.boxes.slice(0, a.moverBase ?? a.boxes.length); return a; };

describe('maps', () => {
  it('every pickable map exists, in the rules list', () => {
    expect(MAP_ORDER.map((m) => m.id)).toEqual([...MAP_IDS]);
    expect(cleanRules({ map: 'barn' }).map).toBe('barn');
    expect(cleanRules({ map: 'nope' }).map).toBe('yard');
    expect(cleanRules({ map: 'random' }).map).toBe('random');
    expect(MAP_IDS).toContain(pickMap('random', 123));
    expect(pickMap('table', 1)).toBe('yard');
  });

  for (const map of MAP_ORDER) {
    describe(map.name, () => {
      const arena = staticArena(map.id);
      const points = [...map.duel, ...map.corners, ...map.respawns, ...(map.powerSpots ?? [])];

      it('spawns, respawns and power-up spots stand in the clear, and all are reachable', () => {
        const can = reach(arena, map.duel[0]);
        for (const p of points) {
          expect(clearSpot(arena, p.x, p.z, R + 0.05), `${map.id} ${p.x},${p.z} blocked`).toBe(true);
          expect(can(p), `${map.id} ${p.x},${p.z} unreachable`).toBe(true);
        }
      });

      it('cover stays inside the arena and never overlaps', () => {
        const bs = arena.boxes;
        for (const b of bs) {
          expect(Math.abs(b.x) + b.w / 2 <= map.width / 2 + 1e-6 && Math.abs(b.z) + b.d / 2 <= map.depth / 2 + 1e-6, `${map.id} box ${b.kind} out`).toBe(true);
        }
        for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
          const a = bs[i], b = bs[j];
          const ox = Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 1e-6, oz = Math.abs(a.z - b.z) < (a.d + b.d) / 2 - 1e-6;
          expect(ox && oz, `${map.id}: ${a.kind}@${a.x},${a.z} overlaps ${b.kind}@${b.x},${b.z}`).toBe(false);
        }
      });

      it('moving cover never drives through a spawn or a power-up spot, or into cover', () => {
        const a = defaultArena(4, map.id);
        if (!a.movers) return;
        const fixed = a.boxes.slice(0, a.moverBase);
        for (let t = 0; t < 1400; t += 3) {
          updateMovers(a, t);
          for (const b of a.boxes.slice(a.moverBase)) {
            for (const p of points) {
              const cx = Math.max(b.x - b.w / 2, Math.min(p.x, b.x + b.w / 2)), cz = Math.max(b.z - b.d / 2, Math.min(p.z, b.z + b.d / 2));
              expect(Math.hypot(p.x - cx, p.z - cz) > R + 0.3, `${map.id} mover over ${p.x},${p.z} at ${t}`).toBe(true);
            }
            for (const f of fixed) {
              const hit = Math.abs(f.x - b.x) < (f.w + b.w) / 2 + 0.9 && Math.abs(f.z - b.z) < (f.d + b.d) / 2 + 0.9;
              expect(hit, `${map.id} mover near ${f.kind} at ${t}`).toBe(false);
            }
          }
        }
      });

      it('is fair: the second duel spawn sees the map the first one does', () => {
        // Turned (or mirrored) copies of every box exist.
        type Q = { x: number; z: number };
        const f = map.symmetry === 'mirrorZ' ? (b: Q) => ({ x: b.x, z: -b.z }) : map.symmetry === 'mirrorX' ? (b: Q) => ({ x: -b.x, z: b.z }) : (b: Q) => ({ x: -b.x, z: -b.z });
        for (const b of arena.boxes) {
          const q = f(b);
          expect(arena.boxes.some((o) => Math.abs(o.x - q.x) < 1e-6 && Math.abs(o.z - q.z) < 1e-6 && o.w === b.w && o.d === b.d), `${map.id} ${b.kind} has no partner`).toBe(true);
        }
        const d0 = map.duel[0], d1 = map.duel[1];
        expect(f(d0).x).toBeCloseTo(d1.x); expect(f(d0).z).toBeCloseTo(d1.z);
      });

      // yusef, 2026-11-30: low cover you can shoot over is fine; low cover that looks like you can
      // shoot over it but stops the bullet is not. So every box is either low enough that shots pass
      // over it, or chest high and blocking. Nothing in the in-between height you can't read.
      it('cover reads right: low enough to shoot over, or chest high and blocking', () => {
        for (const b of map.boxes) {
          const ok = b.h <= LOW_COVER || b.h >= TALL_COVER;
          expect(ok, `${map.id} ${b.kind} at ${b.x},${b.z} is ${b.h} m`).toBe(true);
        }
        for (const m of map.movers ?? []) expect(m.h, `${map.id} ${m.kind}`).toBeGreaterThanOrEqual(TALL_COVER);
      });

      it('practice sets up there with every pad in the clear', () => {
        const s = createSandbox(1, undefined, true, map.id);
        expect(s.arena.map).toBe(map.id);
        for (const k of s.pickups) expect(clearSpot(s.arena, k.x, k.z, 0.6), `${map.id} pad ${k.kind}`).toBe(true);
        for (const p of s.players) expect(clearSpot(s.arena, p.x, p.z, R)).toBe(true);
      });
    });
  }

  it('shots fly over low cover and stop at tall cover', () => {
    const arena = defaultArena(2, 'ring');
    const table = arena.boxes.find((b) => b.kind === 'table')!;
    const ladder = arena.boxes.find((b) => b.kind === 'ladder')!;
    expect(blocksShots(table)).toBe(false);
    expect(blocksShots(ladder)).toBe(true);
    // Shoot along z straight across each one from 3 m away.
    expect(rayToWorld({ ...arena, boxes: [table] }, table.x, table.z - 3, 0, 1, 5)).toBe(5);
    expect(rayToWorld({ ...arena, boxes: [ladder] }, ladder.x, ladder.z - 3, 0, 1, 5)).toBeCloseTo(3 - ladder.d / 2);
  });

  it('moving cover is a pure function of the tick, so rollback replays it exactly', () => {
    for (const id of ['highway', 'airport']) {
      const g = createGame({ seed: 7, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 1, map: id } });
      expect(g.arena.map).toBe(id);
      const cmds = [emptyCommand(), emptyCommand()];
      for (let i = 0; i < 300; i++) step(g, cmds);
      const snap = cloneState(g);
      const boxesAt = JSON.stringify(g.arena.boxes);
      for (let i = 0; i < 200; i++) step(g, cmds);
      const h = hashState(g);
      // Rewind (the arena is shared, like rollback) and replay.
      const again = cloneState(snap);
      for (let i = 0; i < 200; i++) step(again, cmds);
      expect(hashState(again)).toBe(h);
      updateMovers(again.arena, 300);
      expect(JSON.stringify(again.arena.boxes)).toBe(boxesAt);
    }
  });

  it('a car kills a player it hits, and in Blitz that costs them a point', () => {
    const g = createGame({ seed: 7, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 1, map: 'highway' } });
    g.phase = 'playing';
    const m = g.arena.movers![0];
    const p = g.players[0];
    const at = moverAt(m, 100);
    p.x = at.x - 3; p.z = at.z; // in the lane, just ahead of a car driving toward -x
    p.invulnTicks = 0;
    let died = false;
    for (let t = 0; t < 40 && !died; t++) {
      if (g.tick < 100) t--;
      p.invulnTicks = 0;
      step(g, [emptyCommand(), emptyCommand()]);
      if (g.events.some((e) => e.type === 'eliminated' && e.player === 0 && e.by === 0)) died = true;
    }
    expect(died).toBe(true);
    expect(p.hp).toBe(0);
    expect(g.score[0]).toBe(-1);
    expect(g.stats.kills[0]).toBe(0);
  });

  it('respawn protection saves you from a car (it only shoves)', () => {
    const g = createGame({ seed: 7, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 1, map: 'highway' } });
    g.phase = 'playing';
    const m = g.arena.movers![0];
    const p = g.players[0];
    const at = moverAt(m, 100);
    p.x = at.x - 3; p.z = at.z;
    let bumped = false;
    for (let t = 0; t < 40; t++) { if (g.tick < 100) t--; p.invulnTicks = 99; step(g, [emptyCommand(), emptyCommand()]); if (g.events.some((e) => e.type === 'bumped')) bumped = true; }
    expect(bumped).toBe(true);
    expect(p.hp).toBeGreaterThan(0);
    expect(g.score[0]).toBe(0);
  });

  it('players never end up inside a drop', () => {
    const a = defaultArena(2, 'train');
    const p = { x: 0, z: 0.2 };
    resolveCircle(a, p, R);
    expect(clearSpot(a, p.x, p.z, R - 0.01)).toBe(true);
    const q = { x: 5, z: 0.3 }; // the gap between the trains, no plank
    resolveCircle(a, q, R);
    expect(clearSpot(a, q.x, q.z, R - 0.01)).toBe(true);
  });
});
