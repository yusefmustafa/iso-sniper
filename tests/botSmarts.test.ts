import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { BotBrain } from '../src/bot/brain';
import { flowTo, navGrid, steerAlong } from '../src/bot/nav';
import { createGame, secToTicks, step } from '../src/sim/sim';
import { emptyCommand, type Box, type Command, type GameState, type SimEvent } from '../src/sim/types';

// The bots roll dice (reaction times, dodges). Seed them so these tests always play out the same.
let seed = 1;
beforeEach(() => {
  seed = 1;
  vi.spyOn(Math, 'random').mockImplementation(() => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; });
});
afterEach(() => { vi.restoreAllMocks(); });

const T = (s: number) => secToTicks(s);
const idle = (): Command => ({ ...emptyCommand(), aimActive: true });

/** A Blitz duel in play on a custom floor: the bot (slot 0) at a, a still player (slot 1) at b. */
function duel(boxes: Box[], a: { x: number; z: number }, b: { x: number; z: number }): GameState {
  const g = createGame({ seed: 3, players: 2, rules: { mode: 'blitz', hp: 1, minutes: 5, map: 'range' } });
  g.arena = { ...g.arena, boxes, movers: undefined, moverBase: undefined, holes: undefined, powerSpots: undefined };
  for (let i = 0; i < T(config.countdownTime) + 1; i++) step(g, [idle(), idle()]);
  Object.assign(g.players[0], { x: a.x, z: a.z, invulnTicks: 0 });
  Object.assign(g.players[1], { x: b.x, z: b.z, invulnTicks: 0 });
  g.pickups = []; g.pickupClock = 1e9;
  return g;
}

function play(g: GameState, bot: BotBrain, ticks: number, other: () => Command = idle, until?: (e: SimEvent[]) => boolean) {
  const all: SimEvent[] = [];
  for (let i = 0; i < ticks && g.phase === 'playing'; i++) {
    step(g, [bot.think(g, 0), other()]);
    all.push(...g.events);
    if (until?.(g.events)) break;
  }
  return all;
}

describe('bot navigation', () => {
  it('finds the way around a wall instead of walking into it', () => {
    const g = duel([{ x: 0, z: -2, w: 1, d: 16, h: 1.6 }], { x: -3, z: 0 }, { x: 18, z: 11 });
    const grid = navGrid(g.arena);
    const flow = flowTo(grid, null, 3, 0);
    const s = steerAlong(grid, null, flow, -3, 0, 6)!;
    expect(s).not.toBeNull();
    expect(s.z).toBeGreaterThan(0.5); // heads for the open end of the wall (z > 6), not straight at it
  });

  it('goes around cover to pick up a power-up on the far side', () => {
    // The other player stands in the open behind it, protected, so the power-up is all it wants.
    const g = duel([{ x: 0, z: -2, w: 1, d: 16, h: 1.6 }], { x: -3, z: 0 }, { x: -18, z: 11 });
    g.players[1].invulnTicks = 1e6;
    g.pickups = [{ id: 99, kind: 'shield', x: 3, z: 0, life: 0, pad: false, cooldown: 0 }];
    const ev = play(g, new BotBrain('hard'), T(6), idle, (e) => e.some((x) => x.type === 'pickup'));
    expect(ev.some((e) => e.type === 'pickup' && e.player === 0 && e.kind === 'shield')).toBe(true);
  });
});

describe('bot power-ups', () => {
  it('lobs a grenade over a wall onto someone it cannot see', () => {
    // A tall wall right between them: no straight shot, but the grenade goes over.
    const g = duel([{ x: 0, z: 0, w: 1, d: 14, h: 2.4 }], { x: -5, z: 0 }, { x: 4, z: 0 });
    g.players[0].grenadeShots = 3;
    const ev = play(g, new BotBrain('hard'), T(6), idle, (e) => e.some((x) => x.type === 'eliminated'));
    expect(ev.some((e) => e.type === 'grenade' && e.player === 0)).toBe(true);
    expect(ev.some((e) => e.type === 'eliminated' && e.player === 1 && e.by === 0)).toBe(true);
    expect(ev.some((e) => e.type === 'shot' && e.player === 0)).toBe(false); // no wasted rifle shots into the wall
  });

  it('gets out from under an incoming grenade', () => {
    // The bot stands still in the open with a grenade already on its way down onto it.
    const g = duel([], { x: 0, z: 0 }, { x: -9, z: 0 });
    g.players[1].invulnTicks = 1e6; // nothing to shoot at: only the grenade matters
    g.grenades.push({ id: 500, owner: 1, ox: -9, oz: 0, tx: 0, tz: 0, ticks: T(0.8), total: T(0.8) });
    const ev = play(g, new BotBrain('hard'), T(1.2));
    const blast = ev.find((e) => e.type === 'blast');
    expect(blast && blast.type === 'blast' && blast.hits).toEqual([]);
    expect(g.players[0].hp).toBe(1);
  });

  it('banks a Ricochet off a wall at someone hiding behind cover', () => {
    // The target sits behind a block; the arena's top wall gives a clean bank.
    const g = duel([{ x: 0, z: 2, w: 1.2, d: 10, h: 1.6 }], { x: -6, z: 0 }, { x: 6, z: 0 });
    g.players[0].ricochetShots = 3;
    const ev = play(g, new BotBrain('hard'), T(5), idle, (e) => e.some((x) => x.type === 'eliminated'));
    const kill = ev.find((e) => e.type === 'shot' && e.hits.includes(1));
    expect(kill && kill.type === 'shot' && !!kill.bounce).toBe(true);
  });

  it('fires a Rail Gun through cover at someone it cannot see', () => {
    // A wall nearly across the floor: walking around it would take far longer than the shot.
    const g = duel([{ x: 0, z: 0, w: 1.2, d: 20, h: 1.6 }], { x: -7, z: 0 }, { x: 7, z: 0 });
    g.players[0].railshotShots = 1;
    const ev = play(g, new BotBrain('hard'), T(2.5), idle, (e) => e.some((x) => x.type === 'eliminated'));
    expect(ev.some((e) => e.type === 'kneel' && e.player === 0)).toBe(true);
    expect(ev.some((e) => e.type === 'shot' && e.railshot && e.hits.includes(1))).toBe(true);
  });
});

describe('bot hazards', () => {
  it('never walks into an enemy tripwire between it and its target', () => {
    const g = duel([], { x: -18, z: 0 }, { x: 18, z: 0 });
    // A wire across the whole floor at x = 0, strung by the other player.
    g.wires = [{ id: 50, owner: 1, ax: 0, az: -12.5, bx: 0, bz: 12.5, len: 25, grown: 25, life: 0, caught: 0 }];
    g.players[1].invulnTicks = 1e6; // so the bot has no reason to stop and shoot
    const ev = play(g, new BotBrain('hard'), T(8));
    expect(ev.some((e) => e.type === 'tripped')).toBe(false);
    expect(g.players[0].hp).toBeGreaterThan(0);
  });

  it('steps out of the line of a Rail Gun winding up at it', () => {
    let escaped = 0;
    for (let trial = 0; trial < 20; trial++) {
      const g = duel([], { x: 6, z: 0 }, { x: -6, z: 0 });
      // The other player kneels, charged, laser on the bot, and presses fire after a moment.
      Object.assign(g.players[1], { railshotShots: 1, stance: 'kneel', ads: true, adsTicks: 600, aim: 0 });
      const bot = new BotBrain('hard');
      let t = 0;
      play(g, bot, T(1.2), () => ({ ...idle(), aim: Math.atan2(g.players[0].z - g.players[1].z, g.players[0].x - g.players[1].x), ads: true, fire: t++ > 40 && t < 44 }));
      if (g.players[0].hp > 0) escaped++;
    }
    console.log('rail escapes', escaped);
    expect(escaped).toBeGreaterThanOrEqual(10);
  });

  it('keeps out of the way of highway traffic', () => {
    // Four bots, a full game on the Highway: nobody gets run over more than once or twice.
    const g = createGame({ seed: 21, players: 4, rules: { mode: 'blitz', hp: 1, minutes: 1.25, map: 'highway' } });
    const bots = [0, 1, 2, 3].map(() => new BotBrain('hard'));
    let runOver = 0;
    for (let t = 0; t < T(95) && g.phase !== 'matchEnd'; t++) {
      step(g, bots.map((b, i) => b.think(g, i)));
      for (const e of g.events) if (e.type === 'eliminated' && e.by === e.player) runOver++;
    }
    expect(runOver).toBeLessThanOrEqual(2);
  });
});

describe('bots with a Tripwire (aimed shots only since 2026-12-13)', () => {
  it('still strings a wire at a player it can see', () => {
    const g = duel([], { x: -8, z: 0 }, { x: 8, z: 0 });
    g.players[0].tripwireShots = 1;
    const bot = new BotBrain('hard');
    const ev = play(g, bot, T(8), idle, (e) => e.some((x) => x.type === 'tripwire'));
    expect(ev.some((e) => e.type === 'tripwire' && e.player === 0)).toBe(true);
  });

  it('still fences off a player hiding behind cover', () => {
    const g = duel([{ x: 0, z: 0, w: 2, d: 6, h: 2 }], { x: -8, z: 0 }, { x: 4, z: 0 });
    g.players[0].tripwireShots = 1;
    const bot = new BotBrain('hard');
    const ev = play(g, bot, T(10), idle, (e) => e.some((x) => x.type === 'tripwire'));
    expect(ev.some((e) => e.type === 'tripwire' && e.player === 0)).toBe(true);
  });
});
