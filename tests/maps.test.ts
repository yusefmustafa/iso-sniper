import { describe, expect, it } from 'vitest';
import { blocksShots, concealed, defaultArena, MAP_ORDER, MAPS, PRACTICE_MAPS, rayToWorld, TALL_COVER, moverAt, moverMoving, pickMap, resolveCircle, updateMovers } from '../src/sim/arena';
import { createGame, resetRound, step } from '../src/sim/sim';
import { createSandbox } from '../src/sim/sandbox';
import { clearSpot } from '../src/sim/powerups';
import { BAGS, CAROUSEL, CREEK, HELI, HELI_RUBBLE, POOL_HALL } from '../src/sim/maps';
import { POOL_BREAK, POOL_RACK, breakOk, playScript, poolBalls, poolSlotTick, shotOk } from '../src/sim/poolShots';
import { POOL_SCRIPT } from '../src/sim/poolScript';
import { cellIndex, flowTo, navGrid } from '../src/bot/nav';
import { hashState, cloneState } from '../src/net/snapshot';
import { emptyCommand, MAP_IDS, cleanRules, type Arena, type MoverDef } from '../src/sim/types';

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
    expect(cleanRules({ map: 'west' }).map).toBe('west');
    expect(cleanRules({ map: 'barn' }).map).not.toBe('barn'); // removed from play (yusef 2026-12-04)
    expect(cleanRules({ map: 'nope' }).map).toBe('range');
    expect(cleanRules({ map: 'random' }).map).toBe('random');
    expect(MAP_IDS).toContain(pickMap('random', 123));
    expect(pickMap('table', 1)).toBe('yard');
  });

  // yusef, 2026-11-30: the plain Arena (the old Yard) is the Practice map now, not an online one.
  it('the Arena is Practice only: a room can\'t pick it, and Random never lands on it', () => {
    expect(MAPS.yard.name).toBe('Firing Range');
    // Only one Firing Range in the Practice picker.
    expect(PRACTICE_MAPS.filter((m) => m.name === 'Firing Range')).toHaveLength(1);
    expect(MAP_IDS).not.toContain('yard');
    expect(cleanRules({ map: 'yard' }).map).toBe('range');
    for (let seed = 0; seed < 500; seed++) expect(pickMap('random', seed)).not.toBe('yard');
    expect(PRACTICE_MAPS[0].id).toBe('yard');
    expect(createSandbox(1, undefined, true).arena.map).toBe('yard');
  });

  for (const map of PRACTICE_MAPS) {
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
        const until = Math.max(1400, ...a.movers.map((m) => (m.once ? 3000 : m.period))); // a once-a-round mover is at rest long before its period ends
        for (let t = 0; t < until; t += 3) {
          updateMovers(a, t);
          // (Checked first, asserted only on a miss: the Garden Maze has ~70 hedges.)
          for (const b of a.boxes.slice(a.moverBase)) {
            for (const p of points) {
              const cx = Math.max(b.x - b.w / 2, Math.min(p.x, b.x + b.w / 2)), cz = Math.max(b.z - b.d / 2, Math.min(p.z, b.z + b.d / 2));
              if (Math.hypot(p.x - cx, p.z - cz) <= R + 0.3) expect.fail(`${map.id} mover over ${p.x},${p.z} at ${t}`);
            }
            // A rolling pool ball (8 Ball) kills on touch, so it never shoves anyone into cover: it only has to miss it.
            const gap = b.kind === 'ball' || b.kind === 'cueball' || b.kind === 'eightball' ? 0.1 : 0.9;
            for (const f of fixed) {
              const hit = Math.abs(f.x - b.x) < (f.w + b.w) / 2 + gap && Math.abs(f.z - b.z) < (f.d + b.d) / 2 + gap;
              if (hit) expect.fail(`${map.id} mover near ${f.kind} at ${t}`);
            }
          }
        }
      });

      // The Practice Range is laid out for practice (a target gallery on one side), not for duels.
      it.skipIf(map.id === 'yard')('is fair: the second duel spawn sees the map the first one does', () => {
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

      // yusef, 2026-12-01: anything that blocks your movement blocks your shots too, so every box
      // stops bullets and stands at least chest high, so it reads as a wall. (The Practice Range's
      // layout is being reworked on its own, so it's left out until then.)
      if (map.id !== 'yard') it('every piece of cover blocks shots and stands chest high', () => {
        for (const b of map.boxes) {
          expect(blocksShots(b)).toBe(true);
          expect(b.h, `${map.id} ${b.kind} at ${b.x},${b.z} is ${b.h} m`).toBeGreaterThanOrEqual(TALL_COVER);
        }
        for (const m of (map.movers ?? []).filter((m) => !m.ghost)) expect(m.h, `${map.id} ${m.kind}`).toBeGreaterThanOrEqual(TALL_COVER);
      });

      it('practice sets up there with every pad in the clear', () => {
        const s = createSandbox(1, undefined, true, map.id);
        expect(s.arena.map).toBe(map.id);
        for (const k of s.pickups) expect(clearSpot(s.arena, k.x, k.z, 0.6), `${map.id} pad ${k.kind}`).toBe(true);
        for (const p of s.players) expect(clearSpot(s.arena, p.x, p.z, R)).toBe(true);
      });
    });
  }

  it('no shoot-over cover: a shot stops at a table just like at the ladder', () => {
    const arena = defaultArena(2, 'ring');
    for (const kind of ['table', 'ladder', 'steps']) {
      const b = arena.boxes.find((q) => q.kind === kind)!;
      // Shoot along z straight across it from 3 m away.
      expect(rayToWorld({ ...arena, boxes: [b] }, b.x, b.z - 3, 0, 1, 5), kind).toBeCloseTo(3 - b.d / 2);
    }
  });

  it('brush hides a player standing in it, unless they just fired', () => {
    const a = defaultArena(2, 'forest');
    const b = a.brush![0];
    const p = { x: b.x, z: b.z, hp: 3, boltTicks: 0 };
    expect(concealed(a, p)).toBe(true);
    expect(concealed(a, { ...p, boltTicks: 10 })).toBe(false); // the shot gives them away
    expect(concealed(a, { ...p, x: b.x + b.w })).toBe(false);
    expect(concealed(defaultArena(2, 'barn'), p)).toBe(false);
  });

  it('Highrise: no crane; the helicopter crashes on the pad each round, and its wreck is cover', () => {
    const arena = defaultArena(2, 'highrise');
    expect(arena.decks).toBeUndefined();
    expect(arena.powerFirst).toBeUndefined();
    const g = createGame({ seed: 3, rules: { mode: 'hp', hp: 3, minutes: 1, map: 'highrise' } });
    const idle = () => g.players.map(() => emptyCommand());
    const park = () => { g.players[0].x = -14; g.players[0].z = 0; g.players[1].x = 0; g.players[1].z = 0.4; g.players[1].invulnTicks = 0; };
    // Until the crash a shot crosses the middle.
    while (g.tick < HELI.crash - 2) { park(); step(g, idle()); }
    expect(rayToWorld(g.arena, -6, 0, 1, 0, 12)).toBe(12);
    expect(g.players[1].hp).toBe(3);
    // It lands on whoever is on the pad,
    while (g.tick < HELI.crash + 2) { if (g.tick < HELI.crash - 1) park(); step(g, idle()); }
    expect(g.players[1].hp).toBeLessThan(3);
    // skids to a stop in the middle, and stays: a shot through the middle now stops on it.
    while (g.tick < HELI.crash + HELI.skid + 120) step(g, idle());
    const w = g.arena.boxes[g.arena.moverBase!];
    expect([w.x, w.z]).toEqual([0, 0]);
    expect(rayToWorld(g.arena, -6, 0, 1, 0, 12)).toBeCloseTo(6 - HELI.size / 2);
    expect(moverMoving(g.arena.movers![0], g.tick)).toBe(false);
    // A new round starts with a clear pad, and it comes down again HELI.crash ticks in.
    resetRound(g);
    const t0 = g.tick;
    step(g, idle());
    expect(rayToWorld(g.arena, -6, 0, 1, 0, 12)).toBe(12);
    while (g.tick < t0 + HELI.crash + HELI.skid + 5) step(g, idle());
    expect(rayToWorld(g.arena, -6, 0, 1, 0, 12)).toBeCloseTo(6 - HELI.size / 2);
  });

  it('Highrise: the crash kills the whole helipad, and nobody respawns or finds a power-up pad on it', () => {
    const map = MAPS.highrise;
    expect(map.movers![0].zone).toEqual({ x: 0, z: 0, r: HELI.pad });
    for (const q of [...map.respawns, ...map.powerPads!]) expect(Math.hypot(q.x, q.z), `${q.x},${q.z}`).toBeGreaterThan(HELI.pad + 1);
    for (const [x, z, dies] of [[0, 7.4, true], [-5.2, -5.2, true], [5.3, 0, true], [0, -8.3, false], [6.2, 6.2, false]] as const) {
      const g = createGame({ seed: 3, rules: { mode: 'hp', hp: 3, minutes: 1, map: 'highrise' } });
      const idle = () => g.players.map(() => emptyCommand());
      const park = () => { g.players[0].x = -16; g.players[0].z = 0; g.players[1].x = x; g.players[1].z = z; g.players[1].invulnTicks = 0; };
      // Nobody on the pad dies before it lands,
      while (g.tick < HELI.crash - 1) { park(); step(g, idle()); }
      expect(g.players[1].hp).toBe(3);
      while (g.tick < HELI.crash + 2) { if (g.tick < HELI.crash - 1) park(); step(g, idle()); }
      expect(g.players[1].hp < 3, `${x},${z}`).toBe(dies); // then anywhere on it does
    }
  });

  it('Highrise: the crash throws rubble onto the pad that stays as cover, fair to both sides, and never kills', () => {
    const map = MAPS.highrise;
    expect(HELI_RUBBLE).toHaveLength(4);
    for (const p of HELI_RUBBLE) {
      // Its partner, turned 180 degrees, is the same piece.
      expect(HELI_RUBBLE.some((q) => q.x === -p.x && q.z === -p.z && q.len === p.len && q.wid === p.wid)).toBe(true);
      // On the pad (7.6 m), clear of the wreck (a walkway round it) and of power-ups and respawns.
      expect(Math.hypot(Math.abs(p.x) + p.len / 2, Math.abs(p.z) + p.wid / 2)).toBeLessThan(7.6);
      expect(Math.max(Math.abs(p.x) - p.len / 2, Math.abs(p.z) - p.wid / 2) - HELI.size / 2).toBeGreaterThan(1.2);
      const gap = (q: { x: number; z: number }) => Math.hypot(Math.max(0, Math.abs(q.x - p.x) - p.len / 2), Math.max(0, Math.abs(q.z - p.z) - p.wid / 2));
      for (const q of [...map.powerPads!, ...map.powerSpots!, ...map.respawns]) expect(gap(q)).toBeGreaterThan(1.2);
      for (const b of map.boxes) expect(Math.max(Math.abs(b.x - p.x) - (b.w + p.len) / 2, Math.abs(b.z - p.z) - (b.d + p.wid) / 2)).toBeGreaterThan(0.9);
    }
    const g = createGame({ seed: 3, rules: { mode: 'hp', hp: 3, minutes: 1, map: 'highrise' } });
    const idle = () => g.players.map(() => emptyCommand());
    const p0 = HELI_RUBBLE[0];
    const ray = () => rayToWorld(g.arena, p0.x - 4, p0.z, 1, 0, 8);
    // Before the crash a shot crosses where it will land; someone stands right there.
    const park = () => { g.players[0].x = -14; g.players[0].z = 0; g.players[1].x = p0.x; g.players[1].z = p0.z; g.players[1].invulnTicks = 600; }; // (the crash's own kill zone reaches here)
    while (g.tick < HELI.crash) { park(); step(g, idle()); }
    expect(ray()).toBe(8);
    while (g.tick < HELI.crash + 40) step(g, idle());
    // Now it's cover (shots stop on it), and the player it landed on is shoved clear. It never shoves or kills.
    for (const m of g.arena.movers!.filter((k) => k.kind === 'heliBit')) { expect(m.bump).toBe(0); expect(m.harmless).toBe(true); }
    expect(ray()).toBeCloseTo(4 - p0.len / 2);
    expect(g.players[1].hp).toBe(3);
    const pl = g.players[1];
    expect(Math.abs(pl.x - p0.x) >= p0.len / 2 || Math.abs(pl.z - p0.z) >= p0.wid / 2).toBe(true);
    // A new round starts with it gone.
    resetRound(g);
    step(g, idle());
    expect(ray()).toBe(8);
  });

  it('Forest creek: no wading, the log bridges are the only way over, and bots can path across them', () => {
    for (const players of [2, 6]) {
      const a = staticArena('forest');
      const arena = players === 2 ? a : defaultArena(players, 'forest');
      const s = arena.width / 42;
      // Standing in the water (away from a bridge) puts you back on a bank.
      const p = { x: -11 * s, z: CREEK.z(-11 * s, s) };
      resolveCircle(arena, p, R);
      expect(Math.abs(p.z - CREEK.z(p.x, s))).toBeGreaterThan(CREEK.holeHalf * s);
      // On a bridge you stay put.
      for (const bx of CREEK.bridges) {
        const q = { x: bx * s, z: CREEK.z(bx * s, s) };
        resolveCircle(arena, q, R);
        expect(q.x).toBeCloseTo(bx * s, 5);
        expect(q.z).toBeCloseTo(CREEK.z(bx * s, s), 5);
      }
      // Shots fly over the water.
      expect(rayToWorld(arena, -13 * s, -5 * s, 0, 1, 6 * s)).toBeGreaterThan(5.9 * s);
      // Bots: the walk grid reaches the other bank, over a bridge.
      const g = navGrid(arena);
      const flow = flowTo(g, null, arena.spawns[0].x, arena.spawns[0].z);
      const far = arena.spawns[1];
      expect(Number.isFinite(flow[cellIndex(g, far.x, far.z)])).toBe(true);
      // Nothing (cover, brush, spawns, respawns, power-ups) sits in the water.
      const wet = (x: number, z: number, m = 0) => { for (let t = -arena.width / 2; t <= arena.width / 2; t += 0.1) if (Math.hypot(x - t, z - CREEK.z(t, s)) < CREEK.half * s + m) return true; return false; };
      for (const b of [...arena.boxes.filter((b) => b.kind !== 'giant'), ...(arena.brush ?? [])])
        for (const [u, v] of [[-1, -1], [-1, 1], [1, -1], [1, 1], [0, 0]]) expect(wet(b.x + (u * b.w) / 2, b.z + (v * b.d) / 2), `${b.kind} ${b.x},${b.z}`).toBe(false);
      for (const q of [...arena.spawns, ...arena.respawns, ...(arena.powerSpots ?? [])]) expect(wet(q.x, q.z, 0.5), `${q.x},${q.z}`).toBe(false);
    }
  });

  it('moving cover is a pure function of the tick, so rollback replays it exactly', () => {
    for (const id of ['highway', 'pool']) {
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

  /** A tick (from 100 on) when the map's first mover is well inside the arena. */
  function onMap(arena: Arena) {
    const m = arena.movers![0];
    for (let t = 100; ; t++) {
      const at = moverAt(m, t);
      if (Math.abs(at.x) < arena.width / 2 - 6 && Math.abs(at.z) < arena.depth / 2 - 2) return { m, t, at };
    }
  }

  /** Stand a player 1.5 m in front of the map's first mover; run until it reaches them. */
  function standInFront(id: string, invuln: number) {
    const g = createGame({ seed: 7, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 1, map: id } });
    g.phase = 'playing';
    const { t, at } = onMap(g.arena);
    const p = g.players[0];
    const q = g.players[1];
    q.x = -at.x * 0.3 + 30; q.z = -at.z; // keep the other player out of the way
    let bumped = false, died = false;
    while (g.tick < t + 40) {
      if (g.tick < t) { p.x = at.x + at.hx * 1.5; p.z = at.z + at.hz * 1.5; }
      p.invulnTicks = invuln;
      step(g, [emptyCommand(), emptyCommand()]);
      if (g.events.some((e) => e.type === 'bumped' && e.player === 0)) bumped = true;
      if (g.events.some((e) => e.type === 'eliminated' && e.player === 0 && e.by === 0)) died = true;
      if (died) break;
    }
    return { g, p, bumped, died };
  }

  // yusef, 2026-11-30: every moving thing kills (cars, horses, terminal carts, The Bull).
  for (const id of ['highway', 'barn', 'ring']) {
    it(`on ${id}, what moves kills a player it hits, and in Blitz that costs them a point`, () => {
      const { g, p, died } = standInFront(id, 0);
      expect(died).toBe(true);
      expect(p.hp).toBe(0);
      expect(g.score[0]).toBe(-1);
      expect(g.stats.kills[0]).toBe(0);
    });
  }

  it('respawn protection saves you from a car (it only shoves)', () => {
    const { g, p, bumped } = standInFront('highway', 99);
    expect(bumped).toBe(true);
    expect(p.hp).toBeGreaterThan(0);
    expect(g.score[0]).toBe(0);
  });

  // yusef 2026-12-04: a grand carousel (a drop) round a steel island (cover). 2026-12-13: the thrown suitcases are back.
  it('Airport: shots fly over the belt and a flying suitcase but not through the island, and nobody walks on the belt', () => {
    for (const players of [2, 6]) {
      const a = defaultArena(players, 'airport');
      const s = a.width / 46;
      expect(a.movers!.every((m) => m.kind === 'bag' && m.ghost && !m.lanes)).toBe(true); // parked until the first tick played
      expect(rayToWorld(a, -2.8 * s, 4 * s, 0, -1, 8 * s)).toBeLessThan(4 * s);
      expect(rayToWorld(a, -(CAROUSEL.island.w / 2 + 0.8) * s, 4 * s, 0, -1, 8 * s)).toBeGreaterThan(7.9 * s);
      const p = { x: -5 * s, z: 1.2 * s };
      resolveCircle(a, p, 0.4);
      expect(Math.abs(p.x) > CAROUSEL.hw * s || Math.abs(p.z) > CAROUSEL.hd * s).toBe(true);
    }
  });

  // yusef 2026-12-13: "Bring it back and introduce randomness in the directions."
  it('Airport: a suitcase pair is thrown every 8 s, each throw down a random lane the RNG picks, clear of spawns, respawns and pads', () => {
    const lanesOf = (seed: number, players = 2) => {
      const g = createGame({ seed, players, rules: { mode: 'blitz', hp: 3, minutes: 1, map: 'airport' } });
      const cmds = g.players.map(() => emptyCommand());
      while (g.phase !== 'playing') step(g, cmds);
      step(g, cmds);
      return g;
    };
    for (const players of [2, 4, 6]) {
      const g = lanesOf(7, players);
      const a = g.arena, s = a.width / 46;
      const [m0, m1] = a.movers!;
      expect(m0.lanes!.length).toBe(BAGS.throws);
      // Many different directions, never the same lane twice running; the twin is the lane turned 180 degrees.
      const dirs = new Set(m0.lanes!.map((l) => `${l.dir.x.toFixed(2)},${l.dir.z.toFixed(2)}`));
      expect(dirs.size).toBeGreaterThanOrEqual(8);
      for (let i = 1; i < m0.lanes!.length; i++) expect(m0.lanes![i].from === m0.lanes![i - 1].from && m0.lanes![i].dir === m0.lanes![i - 1].dir).toBe(false);
      m0.lanes!.forEach((l, i) => { expect(m1.lanes![i].from.x).toBeCloseTo(-l.from.x, 6); expect(m1.lanes![i].dir.z).toBeCloseTo(-l.dir.z, 6); });
      // Throws land every BAGS.every ticks, two at a time.
      const onFloor = (t: number) => a.movers!.filter((m) => moverMoving(m, t) && Math.abs(moverAt(m, t).x) < a.width / 2).length;
      const starts: number[] = [];
      for (let t = g.tick; t < g.tick + 4 * BAGS.every + BAGS.first; t++) if (onFloor(t) && !onFloor(t - 1)) starts.push(t);
      expect(starts.length).toBeGreaterThanOrEqual(4);
      for (let i = 1; i < starts.length; i++) expect(starts[i] - starts[i - 1]).toBe(BAGS.every);
      for (const t of starts) expect(onFloor(t + 2)).toBe(2);
      // Every lane it can ever pick keeps clear of spawns, respawns, start corners and power-up pads.
      const pts = [...a.spawns, ...a.respawns, ...(a.powerPads ?? [])];
      for (const l of [...m0.lanes!, ...m1.lanes!]) {
        expect(l.len).toBeGreaterThanOrEqual(BAGS.minLen * s - 1e-6);
        for (const p of pts) {
          const u = Math.max(0, Math.min(l.len, (p.x - l.from.x) * l.dir.x + (p.z - l.from.z) * l.dir.z));
          expect(Math.hypot(p.x - l.from.x - l.dir.x * u, p.z - l.from.z - l.dir.z * u), `${p.x},${p.z}`).toBeGreaterThan(BAGS.clear * s - 1e-6);
        }
      }
      // A flying suitcase isn't cover: its box waits off the map.
      updateMovers(a, starts[0] + 10);
      const at = moverAt(m0, starts[0] + 10);
      expect(a.boxes.some((b) => Math.abs(b.x - at.x) < b.w / 2 && Math.abs(b.z - at.z) < b.d / 2)).toBe(false);
      expect(a.boxes[a.moverBase!].x).toBeGreaterThan(a.width);
    }
    // Another seed throws other lanes; the same seed the same ones (every peer agrees).
    const key = (g: ReturnType<typeof lanesOf>) => JSON.stringify(g.arena.movers![0].lanes);
    expect(key(lanesOf(7))).toBe(key(lanesOf(7)));
    expect(key(lanesOf(7))).not.toBe(key(lanesOf(8)));
  });

  it('Airport: a flying suitcase kills (-1 in Blitz, cause bag), and rollback replays the throws exactly', () => {
    const g = createGame({ seed: 3, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 1, map: 'airport' } });
    const cmds = [emptyCommand(), emptyCommand()];
    while (g.phase !== 'playing') step(g, cmds);
    step(g, cmds);
    const snap = cloneState(g);
    const m = g.arena.movers![0], l = m.lanes![0];
    const t0 = g.tick - 1 + BAGS.first; // the roll was on the tick before
    const p = g.players[0], q = g.players[1];
    let died = false;
    while (g.tick < t0 + l.ticks) {
      p.x = l.from.x + l.dir.x * l.len * 0.6; p.z = l.from.z + l.dir.z * l.len * 0.6; p.invulnTicks = 0;
      q.x = -p.x; q.z = -p.z + 50; // the twin's lane is the other way round: keep the other player off it
      step(g, cmds);
      if (g.events.some((e) => e.type === 'eliminated' && e.player === 0 && e.by === 0 && e.cause === 'bag')) { died = true; break; }
    }
    expect(died).toBe(true);
    expect(g.score[0]).toBe(-1);
    // Replay from before, no one in the way: same throws, same hash.
    const a = cloneState(snap), b = cloneState(snap);
    for (let i = 0; i < 900; i++) { step(a, cmds); step(b, cmds); }
    expect(hashState(a)).toBe(hashState(b));
    expect(a.arena.movers![0].lanes).toBe(snap.arena.movers![0].lanes);
  });


  it('a wrestler comes through the ropes every 15 s, the lanes and directions taking turns', () => {
    const a = defaultArena(2, 'ring');
    const ms = a.movers!.filter((m) => m.kind === 'bull');
    const onMat = (m: MoverDef, t: number) => Math.abs(moverAt(m, t).x) < a.width / 2;
    const acts: { t: number; z: number; n: number }[] = [];
    for (let t = 1; t < 4 * 3600; t++) {
      const entering = ms.filter((m) => onMat(m, t) && !onMat(m, t - 1));
      if (!entering.length) continue;
      const at = moverAt(entering[0], t);
      acts.push({ t, z: at.z, n: entering.length });
    }
    expect(acts.length).toBe(16); // 4 min: 15.1 acts (was 23 runs every 10 s for one wrestler, two of them)
    expect(acts[0].t).toBeGreaterThanOrEqual(180 + 600); // 10 s into play, not during the countdown
    expect(acts[0].t).toBeLessThan(180 + 620);
    acts.forEach((r, i) => {
      if (i) expect(r.t - acts[i - 1].t).toBe(900);
      expect(r.n).toBe(i % 3 === 2 ? 2 : 1); // every third act is a fight: both come in at once
    });
    // Over a cycle each lane is used as often, each way.
    const lanes = acts.slice(0, 6).map((r) => Math.sign(r.z));
    expect(lanes.filter((z) => z > 0).length).toBe(3);
  });

  it('in a fight they collide in the middle, and the winner throws the other out down the lane', async () => {
    const { RING_SHOW, FIGHT } = await import('../src/sim/maps');
    const a = defaultArena(2, 'ring');
    const ms = a.movers!.filter((m) => m.kind === 'bull');
    const f = RING_SHOW.find((x) => x.fight)!;
    const win = ms[f.who], lose = ms[1 - f.who];
    // They meet in the middle of the lane,
    const w = moverAt(win, f.t + FIGHT.meet), l = moverAt(lose, f.t + FIGHT.meet);
    expect(Math.abs(w.x - l.x)).toBeCloseTo(1.5, 1);
    expect(Math.abs(w.x + l.x) / 2).toBeLessThan(0.1);
    // stand there locked up (no harm in that),
    expect(moverMoving(win, f.t + FIGHT.meet + 10)).toBe(false);
    // and the loser flies out past the ropes on the winner's side of travel.
    const out = moverAt(lose, f.t + FIGHT.fly - 1);
    expect(out.x * f.d).toBeGreaterThan(a.width / 2);
    expect(moverMoving(lose, f.t + FIGHT.lift + 10)).toBe(false); // held up overhead
    expect(moverMoving(lose, f.t + FIGHT.hold + 10)).toBe(true); // thrown
    // The winner flexes, then runs back out the way he came.
    expect(moverMoving(win, f.t + FIGHT.hold + 20)).toBe(false);
    expect(moverAt(win, f.t + FIGHT.out - 1).x * f.d).toBeLessThan(-a.width / 2 + 3);
  });

  it('the Concert lighting rig drops onto the field mid-round, kills whoever is under it, and stays as cover', async () => {
    const { RIG } = await import('../src/sim/maps');
    const g = createGame({ seed: 5, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 1, map: 'concert' } });
    g.phase = 'playing';
    const rig = g.arena.movers!.find((m) => m.kind === 'truss')!;
    const land = rig.keys![2];
    expect(land.t).toBe(RIG.fall);
    const p = g.players[0];
    g.players[1].x = 15; g.players[1].z = 8;
    let died = false;
    while (g.tick - (rig.offset ? -rig.offset : 0) < RIG.fall + 5 && !died) {
      p.x = land.x; p.z = land.z + 0.1; p.invulnTicks = 0;
      step(g, [emptyCommand(), emptyCommand()]);
      if (g.events.some((e) => e.type === 'eliminated' && e.player === 0)) died = true;
    }
    expect(died).toBe(true);
    // Afterwards it just sits there.
    expect(moverMoving(rig, RIG.fall + 60)).toBe(false);
    expect(moverAt(rig, RIG.fall + 3000).x).toBeCloseTo(land.x);
  });

  it('the wrestler show starts over each round', () => {
    const g = createGame({ seed: 3, players: 2, rules: { mode: 'hp', hp: 3, minutes: 1, map: 'ring' } });
    expect(g.arena.movers!.every((m) => m.once)).toBe(true);
  });

  describe('8 Ball', () => {
    const a = defaultArena(2, 'pool');
    const ms = a.movers!;
    const whites = ms.filter((m) => m.kind === 'cueball');
    const racked = ms.filter((m, i) => POOL_RACK.some((r) => r.n === m.variant && moverAt(ms[i], 0).x === r.x && moverAt(ms[i], 0).z === r.z) && m.kind !== 'eightball');
    const lastRoll = Math.max(...ms.map((m) => m.keys![m.keys!.length - 2].t));

    it('two whites, a rack of nine in the middle with the 8 at its heart, all replayed from the start of each round', () => {
      expect(whites).toHaveLength(2);
      expect(racked).toHaveLength(8);
      const eight = ms.find((m) => m.kind === 'eightball')!;
      expect(moverAt(eight, 0)).toMatchObject({ x: 0, z: 0 });
      expect(ms.every((m) => m.once)).toBe(true);
    });

    it('the script is still good: every shot and the break pass the checks the tool used', () => {
      let shots = 0;
      playScript(POOL_SCRIPT, (k, balls) => {
        const { rackIdx, eight } = poolBalls(POOL_SCRIPT.starts);
        if (k === POOL_HALL.breakSlot) { expect(breakOk(balls, rackIdx, eight, POOL_SCRIPT.brk), 'the break').toBe(true); return; }
        const s = POOL_SCRIPT.shots[k];
        expect(s, `shot ${k + 1}`).toBeTruthy();
        expect(shotOk(balls, s!), `shot ${k + 1}`).toBe(true);
        shots++;
      });
      expect(shots).toBe(POOL_HALL.slots - 1);
    });

    it('still until the first shot; then the whites go, and the balls they hit right after', () => {
      for (const m of ms) { expect(moverAt(m, 0).x).toBe(moverAt(m, POOL_HALL.first).x); expect(moverAt(m, 0).z).toBe(moverAt(m, POOL_HALL.first).z); }
      const moving = (t: number) => ms.filter((m) => moverMoving(m, t)).map((m) => m.kind);
      expect(moving(POOL_HALL.first - 1)).toEqual([]);
      expect(moving(POOL_HALL.first + 3)).toEqual(['cueball', 'cueball']);
      // Everything has stopped before the next shot's warning.
      for (let k = 0; k < POOL_HALL.slots; k++) expect(moving(poolSlotTick(k) + POOL_HALL.every - POOL_HALL.breakWarn - 1), `after shot ${k + 1}`).toEqual([]);
    });

    it('the rack holds until the break, then every racked ball flies', () => {
      for (const m of racked) {
        expect(moverAt(m, POOL_BREAK)).toMatchObject(moverAt(m, 0));
        const end = moverAt(m, POOL_BREAK + POOL_HALL.every - 1);
        expect(Math.hypot(end.x - moverAt(m, 0).x, end.z - moverAt(m, 0).z)).toBeGreaterThan(4);
      }
    });

    it('no two balls ever overlap, none goes over a pocket, through cover or off the felt', () => {
      for (const players of [2, 6]) {
        const b = defaultArena(players, 'pool'), bs = b.movers!;
        const k = b.width / POOL_HALL.width, r = POOL_HALL.ball * k;
        const cover = b.boxes.slice(0, b.moverBase), pockets = b.holes!;
        const toRect = (p: { x: number; z: number }, q: { x: number; z: number; w: number; d: number }) => Math.hypot(Math.max(0, Math.abs(p.x - q.x) - q.w / 2), Math.max(0, Math.abs(p.z - q.z) - q.d / 2));
        for (let t = 0; t <= lastRoll + 2; t++) {
          const ps = bs.map((m) => moverAt(m, t));
          const live = t === 0 ? bs.map(() => true) : bs.map((m, i) => ps[i].x !== moverAt(m, t - 1).x || ps[i].z !== moverAt(m, t - 1).z);
          if (!live.some(Boolean)) continue;
          for (let i = 0; i < ps.length; i++) {
            for (let j = i + 1; j < ps.length; j++) if (live[i] || live[j]) expect(Math.hypot(ps[i].x - ps[j].x, ps[i].z - ps[j].z), `balls ${bs[i].variant} and ${bs[j].variant} at ${t}`).toBeGreaterThan(2 * r - 0.02);
            if (!live[i]) continue;
            expect(Math.abs(ps[i].x)).toBeLessThanOrEqual(b.width / 2 - r + 1e-6);
            expect(Math.abs(ps[i].z)).toBeLessThanOrEqual(b.depth / 2 - r + 1e-6);
            for (const c of cover) expect(toRect(ps[i], c), `ball ${bs[i].variant} into ${c.kind} at ${t}`).toBeGreaterThan(r);
            for (const q of pockets) expect(toRect(ps[i], q), `ball ${bs[i].variant} over a pocket at ${t}`).toBeGreaterThan(r);
          }
        }
      }
    }, 20000); // ~1.5 s locally, 3.5-5.1 s on a busy CI runner (timed out at the 5 s default on PR #660)

    it('a white runs over a player standing on its route (-1 in Blitz); a ball at rest is only cover', () => {
      const g = createGame({ seed: 3, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 2, map: 'pool' } });
      g.phase = 'playing';
      const p = g.players[0], q = g.players[1];
      q.x = -16; q.z = 0;
      const w = whites[0], from = moverAt(w, 0), to = moverAt(w, POOL_HALL.first + 120);
      // Up against a resting ball until the first shot: nothing happens.
      let died = false;
      while (g.tick < POOL_HALL.first - 30) {
        p.x = from.x + POOL_HALL.ball + 0.42; p.z = from.z; p.invulnTicks = 0;
        step(g, [emptyCommand(), emptyCommand()]);
        if (g.events.some((e) => e.type === 'eliminated' && e.player === 0)) died = true;
      }
      expect(died).toBe(false);
      // Then halfway along the white's run, until it comes through.
      while (g.tick < POOL_HALL.first + 120 && !died) {
        p.x = (from.x + to.x) / 2; p.z = (from.z + to.z) / 2; p.invulnTicks = 0;
        step(g, [emptyCommand(), emptyCommand()]);
        if (g.events.some((e) => e.type === 'eliminated' && e.player === 0 && e.by === 0)) died = true;
      }
      expect(died).toBe(true);
      expect(g.score[0]).toBe(-1);
    });

    it('thrown into a pocket you fall in (the thrower\'s kill); walking into one only stops you at the rim', () => {
      const g = createGame({ seed: 3, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 2, map: 'pool' } });
      g.phase = 'playing';
      const p = g.players[0], q = g.players[1];
      q.x = 16; q.z = 0; q.invulnTicks = 0; p.invulnTicks = 0;
      const pocket = g.arena.holes!.find((h) => h.kind === 'pocket' && h.x < 0 && h.z < 0 && h.w === h.d)!; // the near corner
      // Walking into it: stopped at the rim, alive.
      p.x = pocket.x + 3; p.z = pocket.z + 3;
      const walk = { ...emptyCommand(), moveX: -0.7071, moveZ: -0.7071 };
      for (let i = 0; i < 90; i++) step(g, [walk, emptyCommand()]);
      expect(p.hp).toBeGreaterThan(0);
      // Blown into it by player 1's rocket.
      p.x = pocket.x + 2; p.z = pocket.z + 2;
      p.knockX = -3 / 0.2; p.knockZ = -3 / 0.2; p.knockTicks = 12; p.shovedBy = 1; p.shovedTicks = 60;
      let fell = false;
      for (let i = 0; i < 20 && !fell; i++) {
        step(g, [emptyCommand(), emptyCommand()]);
        fell = g.events.some((e) => e.type === 'eliminated' && e.player === 0);
      }
      expect(fell).toBe(true);
      expect(g.score[1]).toBe(1);
    });

    it('the clacks and the cushions are heard on every peer', () => {
      const g = createGame({ seed: 3, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 2, map: 'pool' } });
      g.phase = 'playing';
      g.players[0].x = -16; g.players[0].z = 0; g.players[1].x = 16; g.players[1].z = 0;
      const heard: string[] = [];
      while (g.tick < poolSlotTick(2) - 1) {
        step(g, [emptyCommand(), emptyCommand()]);
        for (const e of g.events) if (e.type === 'clack' || e.type === 'cushion') heard.push(`${e.type}@${g.tick}`);
      }
      expect(heard.filter((h) => h.startsWith('clack')), heard.join(' ')).toHaveLength(8); // 2 shots: the cue on each white, each white on its ball
    });
  });

  it('the Bullet Train\'s oncoming train stays off the roofs, flies by fast and sounds its horn once a pass', () => {
    for (const players of [2, 6]) {
      const a = defaultArena(players, 'train');
      const m = a.movers!.find((v) => v.kind === 'passtrain')!;
      expect(m.harmless).toBe(true);
      let horns = 0, fastest = 0;
      for (let t = 0; t < m.period; t++) {
        const at = moverAt(m, t), was = moverAt(m, t - 1);
        expect(Math.abs(at.z) - at.d / 2).toBeGreaterThan(a.depth / 2); // beyond the far train, never on the play floor
        if (Math.abs(at.x - was.x) < 50) fastest = Math.max(fastest, Math.abs(at.x - was.x) * 60);
      }
      const g = createGame({ seed: 3, players, rules: { mode: 'hp', hp: 3, minutes: 5, map: 'train' } });
      for (let i = 0; i < 2 * m.period; i++) { step(g, [...Array(players)].map(() => emptyCommand())); horns += g.events.filter((e) => e.type === 'mover' && e.what === 'trainPass').length; }
      expect(horns).toBeGreaterThanOrEqual(1); // none while the countdown holds play
      expect(fastest).toBeGreaterThan(100); // m/s
    }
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

