import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { createGame, step, traceShot } from '../src/sim/sim';
import { emptyCommand, type SimEvent } from '../src/sim/types';

/** Player 1 standing at the origin, a bullet along x that passes `off` meters to one side of them. */
function passBy(off: number, kneel = false, shield = 0) {
  const g = createGame({ seed: 1 });
  g.arena.boxes = [];
  const [a, b] = g.players;
  b.x = 0; b.z = 0; b.stance = kneel ? 'kneel' : 'normal'; b.shield = shield;
  a.x = -8; a.z = off;
  return traceShot(g, 0, -8, off, 1, 0, 0).hit;
}

describe('bullet hitbox', () => {
  it('is a little wider than the body: 0.45 m standing, 0.35 m kneeling', () => {
    expect(config.playerRadius + config.shotHitPad).toBeCloseTo(0.45);
    expect(passBy(0.43)).toBe(1);
    expect(passBy(0.47)).toBe(null);
    expect(passBy(0.33, true)).toBe(1);
    expect(passBy(0.37, true)).toBe(null);
  });
});

describe('Shield bubble hitbox (yusef 2026-12-05: shooting the bubble breaks it)', () => {
  it('a shot that clips the bubble hits, even if it would miss the body', () => {
    expect(config.shieldRadius).toBeGreaterThan(config.playerRadius + config.shotHitPad);
    expect(passBy(0.7, false, 1)).toBe(1);
    expect(passBy(config.shieldRadius - 0.03, false, 1)).toBe(1);
    expect(passBy(config.shieldRadius - 0.03, true, 1)).toBe(1); // a kneel doesn't shrink the bubble
    expect(passBy(config.shieldRadius + 0.03, false, 1)).toBe(null);
    expect(passBy(0.7, false, 0)).toBe(null); // no Shield: the body only
  });

  it('breaks the Shield (no damage), then the body is the target again', () => {
    const g = createGame({ seed: 1 });
    g.arena.boxes = [];
    g.phase = 'playing';
    const [a, b] = g.players;
    b.x = 0; b.z = 0; b.shield = 1; b.invulnTicks = 0;
    a.x = -8; a.z = 0.7; a.invulnTicks = 0;
    const evs: SimEvent[] = [];
    let i = 0;
    for (let t = 0; t < 30; t++) {
      step(g, [{ ...emptyCommand(), aim: 0, ads: true, fire: i++ === 15 }, { ...emptyCommand(), aim: Math.PI }], config);
      evs.push(...g.events);
      b.x = 0; b.z = 0; // hold still (the break pushes)
    }
    expect(evs.some((e) => e.type === 'shieldBreak' && e.player === 1)).toBe(true);
    expect(b.hp).toBe(3);
    expect(b.shield).toBe(0);
    expect(passBy(0.7, false, 0)).toBe(null);
  });

  it('cover in front of the bubble still stops the shot', () => {
    const g = createGame({ seed: 1 });
    g.arena.boxes = [{ x: -3, z: 0, w: 0.4, d: 4, h: 2 } as (typeof g.arena.boxes)[number]];
    const [a, b] = g.players;
    b.x = 0; b.z = 0; b.shield = 1;
    a.x = -8; a.z = 0.7;
    expect(traceShot(g, 0, -8, 0.7, 1, 0, 0).hit).toBe(null);
  });
});
