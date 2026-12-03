import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { createGame, step, traceShot } from '../src/sim/sim';
import { createSandbox } from '../src/sim/sandbox';
import { hurtZombie, ZAct, ZOMBIE } from '../src/sim/zombies';
import { MANSION_WINDOWS } from '../src/sim/maps';
import { cloneState, hashState } from '../src/net/snapshot';
import { DEV_ONLY_MAPS, emptyCommand, MAP_IDS, type GameState } from '../src/sim/types';

const blitz = (players = 2) => {
  const g = createGame({ seed: 9, players, rules: { mode: 'blitz', hp: 3, minutes: 1.25, map: 'mansion' } });
  g.phase = 'playing';
  return g;
};
const idle = (g: GameState) => g.players.map(() => emptyCommand());
const run = (g: GameState, ticks: number, each?: () => void) => { for (let i = 0; i < ticks; i++) { each?.(); step(g, idle(g)); } };
const park = (g: GameState) => g.players.forEach((p, k) => { p.x = k ? 17 : -17; p.z = k ? 5 : -5; });

describe('the Haunted Manor', () => {
  it('is a map in every build', () => {
    expect(MAP_IDS).toContain('mansion');
    expect(DEV_ONLY_MAPS).not.toContain('mansion');
    expect(MANSION_WINDOWS.length).toBe(10);
  });

  it('zombies climb in through the windows, then walk at you slower than a walk', () => {
    const g = blitz();
    let climbed = 0, inside = 0;
    run(g, (ZOMBIE.first + ZOMBIE.every * 3 + ZOMBIE.climbTime) * config.tickRate, () => {
      park(g); g.players.forEach((p) => { p.invulnTicks = 30; });
      climbed += g.events.filter((e) => e.type === 'zombie' && e.what === 'climb').length;
      inside += g.events.filter((e) => e.type === 'zombie' && e.what === 'in').length;
    });
    expect(climbed).toBeGreaterThanOrEqual(3);
    expect(inside).toBeGreaterThanOrEqual(3);
    expect(ZOMBIE.speed).toBeLessThan(config.walkSpeed ?? 4.7);
  });

  it('bumping into one only shoves you; its swipe comes after a tell and takes 1 HP', () => {
    const g = createGame({ seed: 9, players: 2, rules: { mode: 'hp', hp: 3, minutes: 1.25, map: 'mansion' } as never });
    g.phase = 'playing';
    step(g, idle(g));
    const z = g.horde!.z[0], p = g.players[0], q = g.players[1];
    Object.assign(z, { on: 1, phase: 1, x: 0, z: 4, facing: 0, hp: 2, act: ZAct.Stagger, actTicks: 30 });
    p.x = 0.3; p.z = 4; p.invulnTicks = 0;
    q.x = 17; q.z = 5; q.invulnTicks = 999;
    g.horde!.next = 1e6;
    step(g, idle(g));
    expect(p.hp).toBe(3);
    expect(Math.hypot(p.x - z.x, p.z - z.z)).toBeGreaterThanOrEqual(ZOMBIE.body + config.playerRadius - 0.05);
    let clawAt = -1, hurtAt = -1;
    for (let i = 0; i < 4 * config.tickRate && hurtAt < 0; i++) {
      p.x = z.x + 1.1; p.z = z.z; q.invulnTicks = 999;
      step(g, idle(g));
      if (clawAt < 0 && g.events.some((e) => e.type === 'zombie' && e.what === 'claw')) clawAt = i;
      if (p.hp < 3) hurtAt = i;
    }
    expect(clawAt).toBeGreaterThanOrEqual(0);
    expect(hurtAt - clawAt).toBeGreaterThanOrEqual(Math.round(ZOMBIE.swipeWindup * config.tickRate) - 1);
    expect(p.hp).toBe(2);
  });

  it('one bullet puts one down, and they stop shots', () => {
    const g = blitz();
    step(g, idle(g));
    const z = g.horde!.z[2];
    Object.assign(z, { on: 1, phase: 1, x: 6, z: 3, hp: ZOMBIE.hp, act: ZAct.Stagger, actTicks: 999 });
    expect(traceShot(g, 0, 0, 3, 1, 0, 0).dist).toBeCloseTo(6 - ZOMBIE.body, 3);
    hurtZombie(g, config, 2, 1, 0, 3);
    expect(z.on).toBe(0);
    expect(traceShot(g, 0, 0, 3, 1, 0, 0).dist).toBeGreaterThan(8);
  });

  it('every peer computes the same horde (hash, clone), and it plays in Practice too', () => {
    const a = blitz(), b = blitz();
    run(a, 25 * config.tickRate); run(b, 25 * config.tickRate);
    expect(hashState(a)).toBe(hashState(b));
    const c = cloneState(a);
    run(a, 120); run(c, 120);
    expect(hashState(a)).toBe(hashState(c));
    expect(a.horde!.z.some((z) => z.on)).toBe(true);
    const s = createSandbox(3, config, true, 'mansion');
    run(s, 12 * config.tickRate);
    expect(s.horde!.z.some((z) => z.on)).toBe(true);
  });

  it('four bots play a whole Blitz game there and it still ends', async () => {
    const { BotBrain } = await import('../src/bot/brain');
    const g = createGame({ seed: 4, players: 4, rules: { mode: 'blitz', hp: 3, minutes: 1, map: 'mansion' } });
    const bots = ['normal', 'hard', 'normal', 'easy'].map((l) => new BotBrain(l as 'easy'));
    let climbed = 0;
    for (let i = 0; i < 100 * config.tickRate && g.phase !== 'matchEnd'; i++) {
      step(g, bots.map((b, k) => b.think(g, k)));
      climbed += g.events.filter((e) => e.type === 'zombie' && e.what === 'climb').length;
    }
    expect(g.phase).toBe('matchEnd');
    expect(climbed).toBeGreaterThan(3);
  });
});

describe('Haunted Manor power-ups', () => {
  it('never spawn on their own: they only drop from killed zombies', async () => {
    const DROP_DRY = config.zombieDropDry;
    const g = blitz();
    run(g, 40 * config.tickRate, () => { park(g); g.players.forEach((p) => { p.invulnTicks = 30; }); });
    // Zombies are up by now; none of the floor's power-ups came from a spawn.
    expect(g.pickups.length).toBe(0);
    // Kill zombies one by one: a drop at least every DROP_DRY + 1 kills, where the zombie fell.
    let kills = 0, sinceDrop = 0, drops = 0;
    for (let n = 0; n < 40 && kills < 12; n++) {
      run(g, config.tickRate, () => { park(g); g.players.forEach((p) => { p.invulnTicks = 30; }); });
      g.pickups = [];
      const i = g.horde!.z.findIndex((z) => z.on && z.phase === 1);
      if (i < 0) continue;
      const z = g.horde!.z[i];
      hurtZombie(g, config, i, 99, 0, 0);
      kills++;
      if (g.pickups.length) {
        drops++; sinceDrop = 0;
        expect(Math.hypot(g.pickups[0].x - z.x, g.pickups[0].z - z.z)).toBeLessThan(0.1);
      } else expect(++sinceDrop).toBeLessThanOrEqual(DROP_DRY);
    }
    expect(kills).toBeGreaterThanOrEqual(8);
    expect(drops).toBeGreaterThan(0);
  });

  it('zombies are 15% faster again (2.66 m/s), still slower than a walk, and die in one shot', () => {
    expect(ZOMBIE.speed).toBeCloseTo(2.31 * 1.15, 2);
    expect(ZOMBIE.speed).toBeLessThan(config.walkSpeed ?? 4.7);
    expect(ZOMBIE.hp).toBe(1);
  });

  it('drop a power-up half the time, never 3 dry kills in a row', () => {
    expect(config.zombieDropChance).toBe(0.5);
    expect(config.zombieDropDry).toBe(2);
  });
});
