import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { createGame, traceShot } from '../src/sim/sim';

/** Player 1 standing at the origin, a bullet along x that passes `off` meters to one side of them. */
function passBy(off: number, kneel = false) {
  const g = createGame({ seed: 1 });
  g.arena.boxes = [];
  const [a, b] = g.players;
  b.x = 0; b.z = 0; b.stance = kneel ? 'kneel' : 'normal';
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
