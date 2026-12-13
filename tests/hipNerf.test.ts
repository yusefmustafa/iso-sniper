import { describe, expect, it } from 'vitest';
import { config, type Config } from '../src/config';
import { aimThrough, createGame, step, traceShot } from '../src/sim/sim';
import { emptyCommand, type SimEvent } from '../src/sim/types';

/** Hipfire nerf candidates (yusef 2026-12-12): F2 'Hip hitbox' (Config.hipHitTrim) and 'Hip range' (Config.hipRange). */
function shoot(dist: number, cfg: Config, ads: boolean) {
  const g = createGame({ seed: 1 }, cfg);
  g.arena.boxes = [];
  g.phase = 'playing';
  const [a, b] = g.players;
  a.x = -dist; a.z = 0; a.invulnTicks = 0;
  b.x = 0; b.z = 0; b.invulnTicks = 0;
  const evs: SimEvent[] = [];
  for (let t = 0; t < 30; t++) {
    const aim = aimThrough(a.x, a.z, 0, 0);
    step(g, [{ ...emptyCommand(), aim, aimActive: true, aimDist: dist, ads, fire: t === 20 }, { ...emptyCommand(), aim: Math.PI }], cfg);
    evs.push(...g.events);
    a.x = -dist; a.z = 0; b.x = 0; b.z = 0;
  }
  const shot = evs.find((e) => e.type === 'shot') as { hit: number | null; aimed: boolean; toX: number } | undefined;
  expect(shot?.aimed).toBe(ads);
  return shot!;
}

describe('hipfire nerf candidates', () => {
  const still = { ...config, hipSpreadDeg: 0, powerups: 0 };

  it('Hip range: a hip shot fizzles out past it, an Aim shot does not', () => {
    expect(shoot(14, still, false).hit).toBe(1);
    const ranged = { ...still, hipRange: 10 };
    const hip = shoot(14, ranged, false);
    expect(hip.hit).toBe(null);
    expect(hip.toX).toBeLessThan(-3); // stopped in the air, short of the target
    expect(shoot(14, ranged, true).hit).toBe(1);
    expect(shoot(8, ranged, false).hit).toBe(1);
  });

  it('Hip hitbox: a negative beam trims the body a bullet hits', () => {
    const g = createGame({ seed: 1 });
    g.arena.boxes = [];
    const [, b] = g.players;
    b.x = 0; b.z = 0;
    expect(traceShot(g, 0, -8, 0.42, 1, 0, 0).hit).toBe(1);
    expect(traceShot(g, 0, -8, 0.42, 1, 0, -0.05).hit).toBe(null); // 0.40 m
    expect(traceShot(g, 0, -8, 0.38, 1, 0, -0.05).hit).toBe(1);
  });
});

describe('hip close-up floor (Config.hipMinWidth, 2026-12-13)', () => {
  it('opens the angle up close so the spread covers the floor width at the nearest enemy in front', async () => {
    const { hipSpreadAt } = await import('../src/sim/sim');
    const g = createGame({ seed: 1 });
    const [a, b] = g.players;
    a.x = 0; a.z = 0; a.aim = 0;
    const cfg = { ...config, hipSpreadDeg: 18, hipMinWidth: 2 };
    b.x = 3; b.z = 0;
    const deg = hipSpreadAt(g, a, cfg);
    expect(2 * 3 * Math.tan((deg / 2) * Math.PI / 180)).toBeCloseTo(2, 2);
    b.x = 12; expect(hipSpreadAt(g, a, cfg)).toBe(18); // far: the angle already covers more
    b.x = -3; expect(hipSpreadAt(g, a, cfg)).toBe(18); // behind you: no floor
    b.x = 3; expect(hipSpreadAt(g, a, { ...cfg, hipMinWidth: 0 })).toBe(18); // off
  });
});
