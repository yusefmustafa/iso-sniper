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
    expect(DEV_ONLY_MAPS).not.toContain('venice'); // live 2026-12-05
    expect(MAP_IDS).toContain('venice'); // tests run as a dev build
  });

  it('two water streets cross in the middle: no swimming, four bridges are the only ways over, shots fly across', () => {
    for (const players of [2, 6]) {
      const arena = defaultArena(players, 'venice');
      const s = arena.width / VENICE.width;
      expect(new Set((arena.holes ?? []).map((h) => h.kind))).toEqual(new Set(['canal', 'rio']));
      // Step into the water and you end up on dry ground (the crossing's middle is too far from any bank to reach).
      for (const [x, z] of [[-16, 0.5], [-5, -1], [5, 2], [16, -2], [0.5, -5], [-1, 5.5], [0, 11], [0, -11]]) {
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

  it('the ferry: walk out on a dock, step aboard, stuck on it the whole crossing, step off at the far docks', () => {
    const g = createGame({ seed: 3, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 5, map: 'venice' } });
    g.phase = 'playing';
    const F = VENICE_FERRY;
    const p = g.players[0], q = g.players[1];
    const walk = (n: number, mx: number, mz: number) => { for (let i = 0; i < n; i++) { const c = emptyCommand(); c.moveX = mx; c.moveZ = mz; p.invulnTicks = 999; q.invulnTicks = 999; step(g, [c, emptyCommand()]); } };
    q.x = 18; q.z = 11; // out of the way
    // Wait for it to be docked at the near-left landing, then walk down the dock and aboard (beside the felze).
    while (moverPhase(g.arena.movers![0], g.tick + 1) !== 10) step(g, [emptyCommand(), emptyCommand()]);
    p.x = -F.dock; p.z = VENICE.canal + 1.2;
    walk(70, 0, -1);
    expect(Math.abs(p.z)).toBeLessThan(F.beam / 2); // on the deck
    // Once it has pulled clear of the dock, try to jump ship sideways, back toward the bank. The water holds you aboard.
    while (moverPhase(g.arena.movers![0], g.tick + 1) < F.wait + 80) step(g, [emptyCommand(), emptyCommand()]);
    walk(60, 0, 1);
    expect(p.z).toBeLessThanOrEqual(F.beam / 2 + 1e-6);
    let wet = false;
    while (moverPhase(g.arena.movers![0], g.tick + 1) < F.wait + F.cruise + 10) {
      p.invulnTicks = 999;
      step(g, [emptyCommand(), emptyCommand()]);
      if ((liveHoles(g.arena) ?? []).some((h) => Math.abs(p.x - h.x) < h.w / 2 && Math.abs(p.z - h.z) < h.d / 2)) wet = true;
    }
    expect(wet).toBe(false);
    expect(Math.abs(p.x - F.dock)).toBeLessThan(0.4); // carried to the far landing
    // The open ends hold you aboard too.
    walk(60, 1, 0);
    expect(p.x).toBeLessThanOrEqual(F.dock + F.len / 2 + 1e-6);
    // Back beside the felze and off down the far landing's dock onto the bank.
    walk(60, -1, 0);
    p.x = F.dock;
    walk(60, 0, 1);
    expect(p.z).toBeGreaterThan(VENICE.canal);
  });

  it('new power-ups land on the ferry and ride across with it', () => {
    const g = createGame({ seed: 5, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 5, map: 'venice' } });
    g.phase = 'playing';
    g.players[0].x = -18; g.players[0].z = 12; g.players[1].x = 18; g.players[1].z = -12; // away from it
    let t = 0;
    while (!g.pickups.length && t++ < 60 * 60) { g.players.forEach((p) => { p.invulnTicks = 999; }); step(g, [emptyCommand(), emptyCommand()]); }
    expect(g.pickups.length).toBeGreaterThan(0);
    const k = g.pickups[0], deck = g.arena.rafts![0];
    expect(Math.abs(k.x - deck.x)).toBeLessThan(deck.w / 2);
    expect(Math.abs(k.z - deck.z)).toBeLessThan(deck.d / 2);
    const off = k.x - deck.x;
    for (let i = 0; i < 200 && g.pickups.includes(k); i++) {
      g.players.forEach((p) => { p.invulnTicks = 999; });
      step(g, [emptyCommand(), emptyCommand()]);
      expect(k.x - g.arena.rafts![0].x).toBeCloseTo(off, 6); // it stays on its spot on the deck
    }
  });

  it('the docks stay put: with the ferry away, the end of a dock is the end of the line', () => {
    const arena = defaultArena(2, 'venice');
    const F = VENICE_FERRY;
    // The ferry is moored at -dock: the far landing's docks lead only to water.
    updateMovers(arena, 0);
    for (const sz of [-1, 1]) {
      const p = { x: F.dock, z: sz * (F.beam / 2 - 0.3) }; // step off the dock's end
      resolveCircle(arena, p, R);
      expect(Math.abs(p.z)).toBeGreaterThanOrEqual(F.beam / 2 + R - 1e-6); // pushed back onto it
      expect(wet(arena, p.x, p.z)).toBe(false);
    }
    // Mid-crossing the banks are cut off from it all along.
    updateMovers(arena, F.wait + F.cruise / 2);
    for (const x of [-4, -3, 3, 4]) for (const sz of [-1, 1]) {
      const p = { x, z: sz * (VENICE.canal - 0.1) };
      resolveCircle(arena, p, R);
      expect(Math.abs(p.z)).toBeGreaterThanOrEqual(VENICE.canal + R - 1e-6);
    }
  });

  it('the ferry deck is floor, not cover; its cabin is cover; it never hurts anyone and sounds its horn', () => {
    const arena = defaultArena(2, 'venice');
    const [deck, cabin] = arena.movers!;
    expect(deck.raft && deck.ghost && deck.harmless).toBe(true);
    expect(cabin.harmless).toBe(true);
    expect(deck.wid).toBeLessThan(2 * VENICE.canal - 1); // open water down both sides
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
