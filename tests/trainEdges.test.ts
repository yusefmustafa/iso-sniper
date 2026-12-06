import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { aimThrough, createGame, shotOrigin, traceShot } from '../src/sim/sim';

/** A shot from (ax, az) through the point (px, pz), with player 1 standing at (bx, bz). */
function shoot(map: string, ax: number, az: number, bx: number, bz: number, px = bx, pz = bz) {
  const g = createGame({ seed: 1, rules: { mode: 'blitz', hp: 1, minutes: 1, map } as never });
  const [a, b] = g.players;
  a.x = ax; a.z = az; b.x = bx; b.z = bz;
  const aim = aimThrough(ax, az, px, pz);
  const o = shotOrigin(ax, az, aim);
  return traceShot(g, a.id, o.x, o.z, Math.cos(aim), Math.sin(aim), 0, config);
}

describe('Bullet Train edges are open air', () => {
  // yusef 2026-12-05: both at the right end, one on each train; the laser stopped in the far train's side.
  // The cursor on the target's legs projects (at rifle height) a little past the arena's end, and the
  // invisible end wall stopped the shot ~7 m out, short of the far train.
  it('a shot past the end of the trains is not stopped by an invisible wall', () => {
    for (const s of [1, -1]) {
      const t = shoot('train', 18.6 * s, 4.5, 18.6 * s, -4.5, 19.75 * s, -3.33);
      expect(t.dist).toBeGreaterThan(30);
      const back = shoot('train', 18.6 * s, -4.5, 18.6 * s, 4.5, 19.75 * s, 5.68);
      expect(back.dist).toBeGreaterThan(30);
    }
  });

  it('the whole body is hittable at the very end, both ways and at both ends', () => {
    for (const s of [1, -1]) for (const off of [-0.44, 0, 0.44]) {
      expect(shoot('train', 18.6 * s, 4.5, 18.6 * s, -4.5, 18.6 * s + off, -4.5).hit).toBe(1);
      expect(shoot('train', 18.6 * s, -4.5, 18.6 * s, 4.5, 18.6 * s + off, 4.5).hit).toBe(1);
    }
  });

  it('cover still stops shots, and walled maps keep their walls', () => {
    // The equipment pod on the far train (x -7.2, z -4.4) between the two.
    expect(shoot('train', -7.2, 4.5, -7.2, -6.6).hit).toBe(null);
    // The Firing Range's walls still stop a shot.
    const g = createGame({ seed: 1, rules: { mode: 'blitz', hp: 1, minutes: 1, map: 'range' } as never });
    g.arena.boxes = []; g.players[1].z = 5;
    const t = traceShot(g, 0, 0, 0, 1, 0, 0, config);
    expect(t.dist).toBeCloseTo(g.arena.width / 2, 3);
  });
});
