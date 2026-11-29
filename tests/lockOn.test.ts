import { describe, expect, it } from 'vitest';
import { LockOn } from '../src/input/lockOn';
import { aimThrough } from '../src/sim/sim';

const DEG = Math.PI / 180;
const P = (x: number, z: number, alive = true) => ({ x, z, alive });
const bearing = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(to.z - from.z, to.x - from.x);

describe('lock-on', () => {
  it('grabs a player the stick points roughly at, not one well off', () => {
    const me = P(0, 0), them = P(10, 0);
    expect(new LockOn().update(0, me, 25 * DEG, [me, them])).toBeCloseTo(aimThrough(0, 0, 10, 0));
    expect(new LockOn().update(0, me, 40 * DEG, [me, them])).toBeNull();
  });

  it('holds through stick wobble, lets go when pushed well away', () => {
    const me = P(0, 0), them = P(10, 0), l = new LockOn();
    l.update(0, me, 0, [me, them]);
    for (const a of [20, 45, -45, 10, 49]) expect(l.update(0, me, a * DEG, [me, them])).not.toBeNull();
    expect(l.update(0, me, 90 * DEG, [me, them])).toBeNull();
  });

  it('stays locked while I walk all the way around them with the thumb still (the video case)', () => {
    const them = P(0, 0), l = new LockOn();
    const stick = 0; // thumb held still, pointing +x
    let me = P(-10, 0);
    expect(l.update(0, me, stick, [me, them])).not.toBeNull();
    for (let deg = 180; deg <= 540; deg += 2) {
      me = P(Math.cos(deg * DEG) * 10, Math.sin(deg * DEG) * 10);
      const aim = l.update(0, me, stick, [me, them]);
      expect(aim).not.toBeNull();
      expect(Math.abs(Math.atan2(Math.sin(aim! - bearing(me, them)), Math.cos(aim! - bearing(me, them))))).toBeLessThan(5 * DEG);
    }
  });

  it('follows them after the stick is let go, as both move', () => {
    const l = new LockOn();
    let me = P(0, 0), them = P(10, 0);
    l.update(0, me, 0, [me, them]);
    for (let k = 0; k < 100; k++) {
      me = P(k * 0.05, Math.sin(k / 10) * 3); them = P(10 - k * 0.03, k * 0.08);
      expect(l.update(0, me, null, [me, them])).toBeCloseTo(aimThrough(me.x, me.z, them.x, them.z));
    }
  });

  it('holds still while they are down, and picks them up again when they respawn', () => {
    const me = P(0, 0), l = new LockOn();
    l.update(0, me, 0, [me, P(10, 0)]);
    expect(l.update(0, me, null, [me, P(10, 0, false)])).toBeNull();
    expect(l.target).toBe(1);
    expect(l.update(0, me, null, [me, P(-6, 3)])).toBeCloseTo(aimThrough(0, 0, -6, 3)); // respawned elsewhere
  });

  it('never grabs someone who is down', () => {
    const me = P(0, 0);
    expect(new LockOn().update(0, me, 0, [me, P(10, 0, false)])).toBeNull();
  });

  it('pointing at someone else while your target is down switches to them', () => {
    const me = P(0, 0), l = new LockOn();
    l.update(0, me, 0, [me, P(10, 0), P(0, 10)]);
    l.update(0, me, 90 * DEG, [me, P(10, 0, false), P(0, 10)]);
    expect(l.target).toBe(2);
  });

  it('free-for-all: no flicker between two players near each other; switches when clearly pointed at the other', () => {
    const me = P(0, 0), a = P(10, -1.5), b = P(10, 1.5), l = new LockOn(); // about 17° apart
    l.update(0, me, bearing(me, a), [me, a, b]);
    let switches = 0, last = l.target;
    for (let k = 0; k < 400; k++) {
      const wobble = Math.sin(k / 7) * 6 * DEG; // thumb wobbling around the middle between them
      l.update(0, me, wobble, [me, a, b]);
      if (l.target !== last) { switches++; last = l.target; }
    }
    expect(switches).toBe(0);
    l.update(0, me, bearing(me, b) + 2 * DEG, [me, a, b]);
    expect(l.target).toBe(2);
  });

  it('a tap with no stick keeps shooting at the locked player', () => {
    const me = P(0, 0), l = new LockOn();
    l.update(0, me, 0, [me, P(10, 0)]);
    expect(l.update(0, me, null, [me, P(10, 4)])).toBeCloseTo(aimThrough(0, 0, 10, 4));
  });
});

describe('lock-on edge cases', () => {
  it('keeps the lock when they brush right past you', () => {
    const l = new LockOn(), me = P(0, 0);
    l.update(0, me, 0, [me, P(10, 0)]);
    expect(l.update(0, me, null, [me, P(0.3, 0)])).toBeNull(); // too close this tick: no aim change
    expect(l.target).toBe(1);
    expect(l.update(0, me, null, [me, P(-5, 0)])).toBeCloseTo(aimThrough(0, 0, -5, 0)); // and back on them
  });
});
