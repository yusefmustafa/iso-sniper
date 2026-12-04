import { describe, expect, it } from 'vitest';
import { defaultArena, liveHoles, moverAt, moverPhase, rayToWorld, resolveCircle, updateMovers } from '../src/sim/arena';
import { createGame, step } from '../src/sim/sim';
import { cellIndex, flowTo, navGrid } from '../src/bot/nav';
import { VENICE, VENICE_BRIDGES, VENICE_FERRY } from '../src/sim/maps';
import { DEV_ONLY_MAPS, emptyCommand, MAP_IDS, type Arena } from '../src/sim/types';

const R = 0.4;
/** In the water right now (a raft's deck over it is dry). */
const wet = (a: Arena, x: number, z: number) => (liveHoles(a) ?? []).some((h) => Math.abs(x - h.x) < h.w / 2 - 1e-6 && Math.abs(z - h.z) < h.d / 2 - 1e-6);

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

  it('the ferry: step on from a bank, ride it through the crossing, step off on the far side', () => {
    const g = createGame({ seed: 3, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 5, map: 'venice' } });
    g.phase = 'playing';
    const F = VENICE_FERRY;
    // Wait for it to be docked at the near-left landing, then walk on from the south bank.
    const p = g.players[0], q = g.players[1];
    q.x = 18; q.z = 11; // out of the way
    while (moverPhase(g.arena.movers![0], g.tick + 1) !== 10) step(g, [emptyCommand(), emptyCommand()]);
    p.x = -F.dock + 2; p.z = VENICE.canal + 1.2; // on the bank beside it
    for (let i = 0; i < 40; i++) { const c = emptyCommand(); c.moveZ = -1; p.invulnTicks = 999; step(g, [c, emptyCommand()]); }
    expect(Math.abs(p.z)).toBeLessThan(VENICE.canal); // on the deck, over the water
    const z0 = p.z;
    // Stand still: it carries you all the way across.
    let wet = false;
    for (let t = 0; t < F.cruise + F.wait; t++) {
      p.invulnTicks = 999;
      step(g, [emptyCommand(), emptyCommand()]);
      if ((liveHoles(g.arena) ?? []).some((h) => Math.abs(p.x - h.x) < h.w / 2 && Math.abs(p.z - h.z) < h.d / 2)) wet = true;
    }
    expect(wet).toBe(false);
    expect(Math.abs(p.x - (F.dock + 2))).toBeLessThan(0.3);
    expect(Math.abs(p.z - z0)).toBeLessThan(0.3); // it carries you straight along (you only slide to a stop)
    // You can't walk off its open end into the water: it holds you on the deck.
    for (let i = 0; i < 60; i++) { const c = emptyCommand(); c.moveX = 1; p.invulnTicks = 999; step(g, [c, emptyCommand()]); }
    expect(p.x).toBeLessThanOrEqual(F.dock + F.len / 2 + 1e-6);
    // Step off onto the north bank.
    for (let i = 0; i < 60; i++) { const c = emptyCommand(); c.moveZ = -1; p.invulnTicks = 999; step(g, [c, emptyCommand()]); }
    expect(p.z).toBeLessThan(-VENICE.canal);
  });

  it('the ferry deck is floor, not cover; its cabin is cover; it never hurts anyone and sounds its horn', () => {
    const arena = defaultArena(2, 'venice');
    const [deck, cabin] = arena.movers!;
    expect(deck.raft && deck.ghost && deck.harmless).toBe(true);
    expect(cabin.harmless).toBe(true);
    expect(deck.wid).toBeCloseTo(2 * VENICE.canal); // its sides touch both banks
    for (let t = 0; t < deck.period; t++) {
      const at = moverAt(deck, t);
      expect(Math.abs(at.x) + deck.len / 2).toBeLessThan(VENICE.bridgeX - VENICE.bridgeHalf); // short of the bridges
      expect(moverAt(cabin, t).x).toBe(at.x);
    }
    updateMovers(arena, 0);
    // Docked at -7: a shot across through the cabin stops; one across the open deck flies on.
    expect(rayToWorld(arena, -VENICE_FERRY.dock, -4, 0, 1, 8)).toBeLessThan(4.5);
    expect(rayToWorld(arena, -VENICE_FERRY.dock - 2, -4, 0, 1, 8)).toBeGreaterThan(7.9);
    expect(deck.sounds?.filter((c) => c.what === 'boatHorn')).toHaveLength(2);
  });
});
